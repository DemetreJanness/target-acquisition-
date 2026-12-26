import {
  angleDiff,
  getUnitEyePos,
  hasLineOfSight,
  isCircleClear,
  resolveCircleWorldCollision,
  yawFromDelta,
} from './collision';
import { computeSeparationVector, NavGrid } from './pathfinding';
import type {
  AABB,
  AISkillTier,
  BombState,
  DoorState,
  ExtractionZone,
  Faction,
  KothState,
  ObjectiveState,
  UnitState,
  Vec2,
  Vec3,
} from './types';

export type AITacticalRole = 'ANCHOR' | 'FLANKER' | 'ROAMER';

export type DefensivePlaybook =
  | 'VAULT_LOCKDOWN'
  | 'PERIMETER_PATROL'
  | 'AMBUSH_CROSSFIRE'
  | 'FLANK_TRAP';

const DEFENSIVE_PLAYBOOKS: readonly DefensivePlaybook[] = [
  'VAULT_LOCKDOWN',
  'PERIMETER_PATROL',
  'AMBUSH_CROSSFIRE',
  'FLANK_TRAP',
];

export interface AISmokeCloud {
  position: Vec3;
  radius: number;
  deployed?: boolean;
  active?: boolean;
  age?: number;
  duration?: number;
  remaining?: number;
  timer?: number;
}

export interface RadioCalloutEvent {
  id: string;
  tick: number;
  unitId: string;
  callsign: string;
  faction: Faction;
  role: AITacticalRole;
  text: string;
  position: Vec3;
}

export function skillTierFromRating(rating: number): AISkillTier {
  if (rating >= 83) return 'ELITE';
  if (rating >= 60) return 'OPERATIVE';
  if (rating >= 35) return 'VETERAN';
  return 'ROOKIE';
}

export interface AIContext {
  dt: number;
  tick: number;
  units: UnitState[];
  doors: DoorState[];
  colliders: AABB[];
  navGrid: NavGrid;
  objective: ObjectiveState;
  extractionZone: ExtractionZone;
  playerFaction: string;
  rand: () => number;
  onFireWeapon: (shooter: UnitState, aimYaw: number, aimPitch: number) => void;
  onBreachDoor: (door: DoorState, unit: UnitState) => void;
  onPickupObjective: (unit: UnitState) => void;
  onNormieEscaped?: (unit: UnitState) => void;
  /** Optional active smoke clouds blocking AI line-of-sight */
  smokes?: readonly AISmokeCloud[];
  /** Optional utility callbacks for AI throwing flashbangs / smoke grenades */
  onThrowFlashbang?: (unit: UnitState, targetPos?: Vec2) => boolean | void;
  onThrowSmoke?: (unit: UnitState, targetPos?: Vec2) => boolean | void;
  /** Optional callback for surfacing AI tactical radio callouts in HUD/comms */
  onRadioCallout?: (callout: RadioCalloutEvent) => void;
  /** Optional new-mode states & callbacks (bomb_defusal, king_of_vault) */
  bombState?: BombState | null;
  kothState?: KothState | null;
  onPlantBomb?: (unit: UnitState) => boolean | void;
  onDefuseBomb?: (unit: UnitState) => boolean | void;
}

const AI_VISION_RANGE = 24;
const AI_FOV_COS = Math.cos((75 * Math.PI) / 180); // 150 deg cone
const AI_WALK_SPEED = 2.65;
const AI_BREACH_SPEED = 3.35;
const AI_TURN_RATE = 7.2;

// Per-round deterministic AI comms/utility cooldown trackers (auto-cleared on round reset)
let lastCalloutTickSeen = -1;
let calloutSeq = 0;
const unitLastCalloutTick = new Map<string, number>();
const factionLastCalloutTick = new Map<string, number>();
const unitLastUtilityTick = new Map<string, number>();
const unitCoverTarget = new Map<string, Vec2>();
const manualHoldUnits = new Set<string>();
const doorStackSlotCursor = new Map<string, number>();
const unitLastSawEnemyTick = new Map<string, number>();
const unitTargetAcquiredTick = new Map<string, { targetId: string; tick: number }>();
interface SquadAssaultPlan {
  phase: 'APPROACH_STACK' | 'CLEAR_SECURE' | 'ESCORT_EXTRACT';
  entryDoorId: string | null;
  stackReadyTick: number;
  breached: boolean;
}

const unitPrevKills = new Map<string, number>();
const unitPrevAlive = new Map<string, boolean>();
const squadAssaultPlans = new Map<string, SquadAssaultPlan>();
const unitPatrolPauseTicks = new Map<string, number>();
const unitUnorderedSinceTick = new Map<string, number>();
const recentRadioCallouts: RadioCalloutEvent[] = [];
let activeDefensivePlaybook: DefensivePlaybook | null = null;

export function getActiveDefensivePlaybook(): DefensivePlaybook | null {
  return activeDefensivePlaybook;
}

export function getRecentRadioCallouts(): RadioCalloutEvent[] {
  return recentRadioCallouts;
}

export function clearRadioCallouts(): void {
  recentRadioCallouts.length = 0;
  unitLastCalloutTick.clear();
  factionLastCalloutTick.clear();
  unitLastUtilityTick.clear();
  unitCoverTarget.clear();
  manualHoldUnits.clear();
  doorStackSlotCursor.clear();
  unitLastSawEnemyTick.clear();
  unitTargetAcquiredTick.clear();
  unitPrevKills.clear();
  unitPrevAlive.clear();
  squadAssaultPlans.clear();
  unitPatrolPauseTicks.clear();
  unitUnorderedSinceTick.clear();
  activeDefensivePlaybook = null;
  calloutSeq = 0;
}

function isUnitHoldingManualOrder(unit: UnitState): boolean {
  const ext = unit as UnitState & { manualOrder?: boolean; hasManualOrder?: boolean };
  if (ext.manualOrder === false || ext.hasManualOrder === false) {
    manualHoldUnits.delete(unit.id);
    return false;
  }
  if (ext.manualOrder === true || ext.hasManualOrder === true) {
    manualHoldUnits.add(unit.id);
    return true;
  }
  return manualHoldUnits.has(unit.id);
}

/**
 * Assigns a deterministic tactical squad role (`ANCHOR`, `FLANKER`, `ROAMER`) to each combat unit
 * so squads split angles and flank through alternate corridors instead of conga-lining.
 */
export function getUnitTacticalRole(unit: UnitState): AITacticalRole {
  if (unit.aiTrait === 'FLANKER') return 'FLANKER';
  if (unit.aiTrait === 'OFF-ANGLE' || unit.aiTrait === 'SHARPSHOOTER') return 'ANCHOR';
  if (unit.aiTrait === 'POINTMAN') return 'ROAMER';
  const code = unit.id.charCodeAt(unit.id.length - 1) || 0;
  const mod = code % 3;
  if (mod === 1) return 'FLANKER';
  if (mod === 2) return 'ROAMER';
  return 'ANCHOR';
}

function emitRadioCallout(unit: UnitState, text: string, ctx: AIContext, force = false): void {
  if (ctx.tick < lastCalloutTickSeen || ctx.tick <= 2) {
    clearRadioCallouts();
  }
  lastCalloutTickSeen = ctx.tick;

  const prevUnit = unitLastCalloutTick.get(unit.id) ?? -999;
  const prevFaction = factionLastCalloutTick.get(unit.faction) ?? -999;
  if (!force && (ctx.tick - prevUnit < 330 || ctx.tick - prevFaction < 85)) {
    return;
  }

  unitLastCalloutTick.set(unit.id, ctx.tick);
  factionLastCalloutTick.set(unit.faction, ctx.tick);

  const ev: RadioCalloutEvent = {
    id: `rc_${ctx.tick}_${++calloutSeq}`,
    tick: ctx.tick,
    unitId: unit.id,
    callsign: unit.callsign,
    faction: unit.faction,
    role: getUnitTacticalRole(unit),
    text,
    position: { x: unit.position.x, y: unit.position.y, z: unit.position.z },
  };
  recentRadioCallouts.push(ev);
  if (recentRadioCallouts.length > 16) {
    recentRadioCallouts.shift();
  }
  ctx.onRadioCallout?.(ev);
}

/**
 * Checks whether a 3D line-of-sight ray passes through any active smoke cloud volume.
 */
export function isLineBlockedBySmoke(
  from: Vec3,
  to: Vec3,
  smokes?: readonly AISmokeCloud[]
): boolean {
  if (!smokes || smokes.length === 0) return false;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1.6 * 1.6) return false; // point-blank silhouettes still visible

  for (let i = 0; i < smokes.length; i++) {
    const s = smokes[i];
    if (s.deployed === false || s.active === false) continue;
    if (s.age !== undefined && s.duration !== undefined && s.age >= s.duration) continue;
    if (s.remaining !== undefined && s.remaining <= 0.15) continue;
    if (s.timer !== undefined && s.timer <= 0.15) continue;
    const rad = Math.max(1.0, s.radius * 0.92);
    const t = Math.max(
      0,
      Math.min(
        1,
        ((s.position.x - from.x) * dx +
          (s.position.y - from.y) * dy +
          (s.position.z - from.z) * dz) /
          lenSq
      )
    );
    const cx = from.x + dx * t;
    const cy = from.y + dy * t;
    const cz = from.z + dz * t;
    const distSq =
      (cx - s.position.x) * (cx - s.position.x) +
      (cy - s.position.y) * (cy - s.position.y) +
      (cz - s.position.z) * (cz - s.position.z);
    if (distSq < rad * rad) {
      return true;
    }
  }
  return false;
}

/**
 * Alerts nearby enemy defenders when gunfire or door breaches happen within noise radius.
 */
export function notifyAIOfSound(
  origin: Vec2,
  radius: number,
  sourceFaction: string,
  units: UnitState[],
  doors: DoorState[],
  navGrid: NavGrid
): void {
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.alive || u.isPlayerControlled) continue;

    // Normies (civilian world NPCs) react to ANY gunfire / breach noise: cower, panic, or flee away from threat
    if (u.role === 'normie') {
      const nd = Math.hypot(u.position.x - origin.x, u.position.z - origin.z);
      if (nd <= Math.min(radius, 22)) {
        const hash = u.id.charCodeAt(u.id.length - 1) % 20;
        if (u.aiState === 'NORMIE_ROAM') {
          u.investigatePos = { x: origin.x, z: origin.z };
          if (nd < 6.0 || hash < 8) {
            u.aiState = 'NORMIE_COWER';
            u.alertTimer = 9 + (hash % 6);
            u.path = [];
            u.pathIndex = 0;
          } else {
            u.aiState = 'NORMIE_PANIC';
            u.alertTimer = 0.42 + (hash % 5) * 0.09;
            u.path = [];
            u.pathIndex = 0;
          }
        } else if (u.aiState === 'NORMIE_COWER' && nd < 7.5 && radius >= 18) {
          // Loud breach or close firefight breaks a cowering Normie into fleeing for the exit!
          u.investigatePos = { x: origin.x, z: origin.z };
          u.aiState = 'NORMIE_PANIC';
          u.alertTimer = 0.35;
          u.path = [];
          u.pathIndex = 0;
        }
      }
      continue;
    }

    if (u.faction === sourceFaction || u.faction === 'neutral') continue;
    // Never interrupt manual player waypoints, door stacks, or active room breaches
    if (u.waypoints.length > 0 || u.aiState === 'STACK_UP_DOOR' || u.aiState === 'BREACH_CLEAR') continue;
    const dist = Math.hypot(u.position.x - origin.x, u.position.z - origin.z);
    if (dist > radius) continue;

    // Respect manual hold orders: turn to watch gunfire/breach without abandoning assigned post!
    if (isUnitHoldingManualOrder(u) && u.aiState === 'HOLD_ANGLE') {
      u.holdYaw = yawFromDelta(origin.x - u.position.x, origin.z - u.position.z);
      u.alertTimer = Math.max(u.alertTimer, 8.0);
      continue;
    }

    const role = getUnitTacticalRole(u);
    const isHighTier = u.aiSkillRating >= 60;
    const isFlankRole = role === 'FLANKER' || u.aiTrait === 'POINTMAN' || isHighTier;
    const isLoudBreach = radius >= 22;

    // ANCHOR defenders hold strong crossfire angles behind cover instead of running straight into the player's barrel
    if (role === 'ANCHOR' && u.aiState === 'HOLD_ANGLE') {
      u.holdYaw = yawFromDelta(origin.x - u.position.x, origin.z - u.position.z);
      u.alertTimer = Math.max(u.alertTimer, 8.0);
      continue;
    }

    // Alerted defenders turn/investigate or flank-reposition through alternate corridors
    if (u.aiState === 'HOLD_ANGLE' || u.aiState === 'IDLE' || (u.aiState === 'ALERT_INVESTIGATE' && isLoudBreach)) {
      let targetPos: Vec2 = { x: origin.x, z: origin.z };

      if (isFlankRole && dist > 3.2 && dist < 20) {
        // Compute a lateral flank angle offset AND steer around the direct midpoint choke so flankers take alternate doors!
        const dx = origin.x - u.position.x;
        const dz = origin.z - u.position.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const perpX = -dz / len;
        const perpZ = dx / len;
        const sideSign = u.id.charCodeAt(u.id.length - 1) % 2 === 0 ? 1 : -1;
        const lateralOffset = role === 'FLANKER' ? 3.8 : 2.9;
        const flankCandidate: Vec2 = {
          x: Math.max(-18.5, Math.min(18.5, origin.x + perpX * sideSign * lateralOffset)),
          z: Math.max(-18.5, Math.min(18.5, origin.z + perpZ * sideSign * lateralOffset)),
        };
        const directMid: Vec2 = {
          x: (u.position.x + origin.x) * 0.5,
          z: (u.position.z + origin.z) * 0.5,
        };
        const flankPath = navGrid.findFlankPath(
          { x: u.position.x, z: u.position.z },
          flankCandidate,
          doors,
          [directMid],
          4.0
        );
        if (flankPath.length > 1) {
          targetPos = flankCandidate;
          u.path = flankPath;
        } else {
          u.path = navGrid.findPath({ x: u.position.x, z: u.position.z }, targetPos, doors, false);
        }
      } else {
        u.path = navGrid.findPath({ x: u.position.x, z: u.position.z }, targetPos, doors, false);
      }

      u.aiState = 'ALERT_INVESTIGATE';
      u.investigatePos = targetPos;
      u.alertTimer = isLoudBreach ? 12.5 : 10.0;
      u.pathIndex = 0;
    } else if (u.aiState === 'ALERT_INVESTIGATE') {
      u.investigatePos = { x: origin.x, z: origin.z };
      u.alertTimer = 10.0;
    }
  }
}

/**
 * Determines which side of a door a position is on ('A' = South/West, 'B' = North/East).
 */
export function getDoorSide(door: DoorState, pos: Vec2): 'A' | 'B' {
  if (door.isExterior) {
    const isOutside = Math.abs(pos.x) > 15.0 || Math.abs(pos.z) > 11.0;
    const exteriorSide: 'A' | 'B' =
      door.axis === 'horizontal'
        ? door.centerPos.z >= 0
          ? 'A'
          : 'B'
        : door.centerPos.x <= 0
        ? 'A'
        : 'B';
    if (isOutside) return exteriorSide;
    return exteriorSide === 'A' ? 'B' : 'A';
  }
  if (door.axis === 'horizontal') {
    return pos.z >= door.centerPos.z ? 'A' : 'B';
  }
  return pos.x <= door.centerPos.x ? 'A' : 'B';
}

/**
 * Orders a list of units to stack up left/right on a specific door.
 */
export function assignStackUpOrder(
  unitsToOrder: UnitState[],
  door: DoorState,
  doors: DoorState[],
  navGrid: NavGrid,
  append = false
): void {
  const startSlot = unitsToOrder.length === 1 ? (doorStackSlotCursor.get(door.id) ?? 0) : 0;

  for (let i = 0; i < unitsToOrder.length; i++) {
    const u = unitsToOrder[i];
    if (!u.alive || u.isPlayerControlled) continue;
    // Clear any previous stationary manual hold since unit now has a stack-up / breach order
    manualHoldUnits.delete(u.id);
    const side = getDoorSide(door, { x: u.position.x, z: u.position.z });
    const anchors = side === 'A' ? door.stackAnchors.sideA : door.stackAnchors.sideB;
    const slot = (startSlot + i) % 2;
    const row = Math.floor(i / 2);
    doorStackSlotCursor.set(door.id, (slot + 1) % 2);
    const baseAnchor = anchors[slot];
    // Stagger 3rd+ stacked units cleanly behind the front breach pair
    let anchor: Vec2 = { x: baseAnchor.x, z: baseAnchor.z };
    if (row > 0) {
      const outDirX = door.axis === 'vertical' ? (side === 'A' ? -1 : 1) : 0;
      const outDirZ = door.axis === 'horizontal' ? (side === 'A' ? 1 : -1) : 0;
      anchor = {
        x: baseAnchor.x + outDirX * (0.9 * row),
        z: baseAnchor.z + outDirZ * (0.9 * row),
      };
    }

    const wp = {
      id: `wp_${door.id}_${Date.now()}_${i}`,
      x: anchor.x,
      z: anchor.z,
      kind: 'stack_door' as const,
      doorId: door.id,
      stackSide: (slot === 0 ? 'left' : 'right') as 'left' | 'right',
      holdForGoCode: true,
      reached: false,
    };

    const computeStackPath = (): Vec2[] => {
      const stealthPath = navGrid.findPath({ x: u.position.x, z: u.position.z }, anchor, doors, true);
      if (stealthPath.length > 1 || Math.hypot(anchor.x - u.position.x, anchor.z - u.position.z) < 2.5) {
        return stealthPath;
      }
      return navGrid.findPath({ x: u.position.x, z: u.position.z }, anchor, doors, false);
    };

    if (!append) {
      u.waypoints = [wp];
      u.stackedDoorId = door.id;
      u.stackSlotIndex = slot;
      u.aiState = 'FOLLOW_WAYPOINT';
      u.path = computeStackPath();
      u.pathIndex = 0;
    } else {
      u.waypoints.push(wp);
      if (u.waypoints.length === 1) {
        u.stackedDoorId = door.id;
        u.stackSlotIndex = slot;
        u.aiState = 'FOLLOW_WAYPOINT';
        u.path = computeStackPath();
        u.pathIndex = 0;
      }
    }
  }
}

/**
 * Executes Go-Code (G): releases all held waypoints and triggers immediate Breach & Clear on stacked doors.
 */
export function executeGoCodeForFaction(
  faction: string,
  units: UnitState[],
  doors: DoorState[],
  navGrid: NavGrid,
  onBreachDoor: (door: DoorState, unit: UnitState) => void
): number {
  let affected = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.alive || u.isPlayerControlled || u.faction !== faction) continue;

    // Case 1: Stacked on a door -> breach immediately and fan out inside!
    if (u.aiState === 'STACK_UP_DOOR' && u.stackedDoorId) {
      const door = doors.find((d) => d.id === u.stackedDoorId);
      if (door) {
        if (!door.isOpen) {
          onBreachDoor(door, u);
        }
        const side = getDoorSide(door, { x: u.position.x, z: u.position.z });
        const fanTargets = side === 'A' ? door.stackAnchors.breachInsideA : door.stackAnchors.breachInsideB;
        const baseTarget = fanTargets[u.stackSlotIndex % 2];
        // POINTMAN pushes deeper into the room to seize space and draw crosshairs for teammates
        const target = computeBreachFanTarget(door, side, baseTarget, u.aiTrait === 'POINTMAN');
        u.breachTargetPos = { ...target };
        u.aiState = 'BREACH_CLEAR';
        u.alertTimer = 4.2;
        u.path = [
          { x: door.centerPos.x, z: door.centerPos.z },
          { x: target.x, z: target.z },
        ];
        u.pathIndex = 0;
        // Consume the stack waypoint if it was at index 0
        if (u.waypoints.length > 0 && u.waypoints[0].kind === 'stack_door') {
          u.waypoints.shift();
        }
        u.stackedDoorId = null;
        u.hasManualOrder = false;
        manualHoldUnits.delete(u.id);
        affected++;
        continue;
      }
    }

    // Case 2: Has held waypoints -> release hold flags so unit advances
    let released = false;
    for (const wp of u.waypoints) {
      if (wp.holdForGoCode) {
        wp.holdForGoCode = false;
        released = true;
      }
    }
    if (released && u.waypoints.length > 0) {
      const next = u.waypoints[0];
      u.aiState = 'FOLLOW_WAYPOINT';
      u.path = navGrid.findPath({ x: u.position.x, z: u.position.z }, { x: next.x, z: next.z }, doors, false);
      u.pathIndex = 0;
      affected++;
    }
  }

  return affected;
}

/**
 * Computes a crisp breach fan-out target inside the room, pushing POINTMAN units slightly deeper
 * along the entry vector to clear corners and open space for following teammates.
 */
function computeBreachFanTarget(
  door: DoorState,
  side: 'A' | 'B',
  baseTarget: Vec2,
  isPointman: boolean
): Vec2 {
  if (!isPointman) return { x: baseTarget.x, z: baseTarget.z };
  const inX = door.axis === 'vertical' ? (side === 'A' ? 1 : -1) : 0;
  const inZ = door.axis === 'horizontal' ? (side === 'A' ? -1 : 1) : 0;
  return {
    x: baseTarget.x + inX * 0.85,
    z: baseTarget.z + inZ * 0.85,
  };
}

/**
 * Finds the safest reachable exterior exit for a fleeing Normie on ANY map (standard or mirrored),
 * using actual exterior doors plus the open South courtyard when applicable.
 */
function pickNearestNormieExit(unit: UnitState, ctx: AIContext, skipIdx = 0): Vec2 {
  const candidates: Vec2[] = [];
  let hasSouthExteriorDoor = false;

  for (let i = 0; i < ctx.doors.length; i++) {
    const d = ctx.doors[i];
    if (!d.isExterior) continue;
    let ex = d.centerPos.x;
    let ez = d.centerPos.z;
    if (d.axis === 'horizontal') {
      const outSign = d.centerPos.z >= 0 ? 1 : -1;
      if (outSign > 0) hasSouthExteriorDoor = true;
      ez += outSign * 3.6;
    } else {
      const outSign = d.centerPos.x >= 0 ? 1 : -1;
      ex += outSign * 3.2;
    }
    candidates.push({
      x: Math.max(-18.5, Math.min(18.5, ex)),
      z: Math.max(-18.5, Math.min(18.5, ez)),
    });
  }

  // Open South courtyard fallback (e.g. Roadside Motel)
  if (!hasSouthExteriorDoor) {
    candidates.push({ x: 0, z: 16.5 });
  }
  if (candidates.length === 0) {
    return { x: 0, z: 16.5 };
  }

  const threat = unit.investigatePos;
  const scored = candidates
    .map((pt) => {
      let score = Math.hypot(pt.x - unit.position.x, pt.z - unit.position.z);
      if (threat) {
        const threatDist = Math.hypot(pt.x - threat.x, pt.z - threat.z);
        if (threatDist < 6.0) score += 8.0; // prefer exits away from gunfire/breach
      }
      return { pt, score };
    })
    .sort((a, b) => a.score - b.score);

  return scored[skipIdx % scored.length].pt;
}

/**
 * Living-world Normie civilian NPC behavior: roam calmly, cower in place, startle-panic briefly,
 * or flee cleanly to the nearest exterior exit on standard or mirrored maps without ever getting stuck.
 */
function updateNormieAI(unit: UnitState, ctx: AIContext): void {
  const dt = ctx.dt;

  if (unit.aiState === 'NORMIE_ROAM' || unit.aiState === 'IDLE') {
    unit.aiState = 'NORMIE_ROAM';
    unit.crouching = false;
    // Alarm anywhere in the compound startles calm Normies into panicking & fleeing
    if (ctx.objective.alarmTriggered) {
      unit.aiState = 'NORMIE_PANIC';
      unit.alertTimer = 0.38 + (unit.id.charCodeAt(unit.id.length - 1) % 4) * 0.1;
      unit.path = [];
      unit.pathIndex = 0;
      return;
    }
    // Light idle wander around the home position (validated clear of walls/desks)
    if (unit.path.length === 0 || unit.pathIndex >= unit.path.length) {
      if (ctx.tick % 240 === (unit.id.charCodeAt(unit.id.length - 1) * 13) % 240) {
        const ang = (ctx.tick * 0.017 + unit.id.charCodeAt(unit.id.length - 1)) % (Math.PI * 2);
        const goal: Vec2 = {
          x: unit.holdPos.x + Math.cos(ang) * 1.15,
          z: unit.holdPos.z + Math.sin(ang) * 1.15,
        };
        if (isCircleClear(goal.x, goal.z, 0.42, ctx.colliders, ctx.doors, false)) {
          unit.path = ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, goal, ctx.doors, false);
          unit.pathIndex = 0;
        }
      } else {
        unit.velocity.x = 0;
        unit.velocity.z = 0;
      }
    } else {
      steerAlongPath(unit, AI_WALK_SPEED * 0.35, ctx);
    }
    return;
  }

  if (unit.aiState === 'NORMIE_COWER') {
    unit.crouching = true;
    unit.velocity.x = 0;
    unit.velocity.z = 0;
    unit.alertTimer -= dt;
    // Alarm escalation eventually makes cowering civilians bolt for safety
    if (ctx.objective.alarmTriggered && unit.alertTimer < 6.0) {
      unit.crouching = false;
      unit.aiState = 'NORMIE_FLEE';
      unit.alertTimer = 36;
      unit.path = [];
      unit.pathIndex = 0;
      return;
    }
    if (unit.alertTimer <= 0) {
      unit.crouching = false;
      unit.aiState = 'NORMIE_ROAM';
    }
    return;
  }

  if (unit.aiState === 'NORMIE_PANIC') {
    unit.crouching = true;
    unit.velocity.x = 0;
    unit.velocity.z = 0;
    unit.alertTimer -= dt;
    if (unit.investigatePos) {
      // Turn away from the startling threat before bolting
      const awayYaw = yawFromDelta(
        unit.position.x - unit.investigatePos.x,
        unit.position.z - unit.investigatePos.z
      );
      turnToward(unit, awayYaw, AI_TURN_RATE * 1.1, dt);
    }
    if (unit.alertTimer <= 0) {
      unit.crouching = false;
      unit.aiState = 'NORMIE_FLEE';
      unit.alertTimer = 38;
      unit.stackSlotIndex = 0; // tracks fallback exit index if blocked
      const exitGoal = pickNearestNormieExit(unit, ctx, 0);
      unit.path = ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, exitGoal, ctx.doors, false);
      unit.pathIndex = 0;
    }
    return;
  }

  if (unit.aiState === 'NORMIE_FLEE') {
    unit.crouching = false;
    unit.alertTimer -= dt;
    openBlockingDoorIfNeeded(unit, null, ctx);

    const speedNow = Math.hypot(unit.velocity.x, unit.velocity.z);
    const stalled = ctx.tick % 36 === (unit.id.charCodeAt(unit.id.length - 1) % 36) && speedNow < 0.35;

    if (unit.path.length === 0 || unit.pathIndex >= unit.path.length || stalled) {
      if (stalled) {
        unit.stackSlotIndex = (unit.stackSlotIndex + 1) % 4;
      }
      const goal = pickNearestNormieExit(unit, ctx, unit.stackSlotIndex);
      unit.path = ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, goal, ctx.doors, false);
      unit.pathIndex = 0;
    }
    steerAlongPath(unit, AI_WALK_SPEED * 1.28, ctx);

    const outside =
      unit.position.z > 12.5 ||
      unit.position.z < -12.5 ||
      unit.position.x < -16.5 ||
      unit.position.x > 16.5;
    if (outside || unit.alertTimer <= 0) {
      // Evacuated safely (not a casualty)
      ctx.onNormieEscaped?.(unit);
      unit.alive = false;
      unit.aiState = 'DEAD';
      unit.health = 0;
      unit.position.y = -60; // evacuated off-stage (hidden from renderer, not a casualty)
      unit.velocity.x = 0;
      unit.velocity.z = 0;
    }
  }
}

/**
 * Main AI tick update for a single non-player unit.
 */
export function updateUnitAI(unit: UnitState, ctx: AIContext): void {
  if (!unit.alive) {
    unit.aiState = 'DEAD';
    unit.velocity.x = 0;
    unit.velocity.z = 0;
    return;
  }

  if (unit.isPlayerControlled) return;

  if (unit.role === 'normie') {
    updateNormieAI(unit, ctx);
    return;
  }

  // VIP & Hostages have dedicated escort logic
  if (unit.role === 'vip') {
    updateVipAI(unit, ctx);
    return;
  }
  if (unit.role === 'hostage') {
    return;
  }

  // Blinded by tactical flashbang -> disoriented, crouched, unable to track or fire!
  if (unit.blindedTimer > 0) {
    unit.blindedTimer = Math.max(0, unit.blindedTimer - ctx.dt);
    unit.crouching = true;
    unit.velocity.x = 0;
    unit.velocity.z = 0;
    unit.targetUnitId = null;
    return;
  }

  // Reload automatically when mag is empty
  if (unit.ammo <= 0 && !unit.reloading && unit.reserveAmmo > 0) {
    unit.reloading = true;
    unit.reloadTimer = unit.reloadDuration;
    emitRadioCallout(unit, 'Reloading!', ctx);
  }

  // Reset per-round trackers cleanly on round start & pick a fresh Defensive Playbook for this round!
  if (ctx.tick < lastCalloutTickSeen || ctx.tick <= 2) {
    clearRadioCallouts();
    lastCalloutTickSeen = ctx.tick;
  }
  if (activeDefensivePlaybook === null) {
    const pickIdx = Math.floor(ctx.rand() * DEFENSIVE_PLAYBOOKS.length) % DEFENSIVE_PLAYBOOKS.length;
    activeDefensivePlaybook = DEFENSIVE_PLAYBOOKS[pickIdx];
  }

  // Living squad reactivity: kill confirmations & teammate casualty callouts
  const prevKills = unitPrevKills.get(unit.id);
  if (prevKills !== undefined && unit.kills > prevKills) {
    emitRadioCallout(unit, 'Target down!', ctx);
  }
  unitPrevKills.set(unit.id, unit.kills);
  unitPrevAlive.set(unit.id, true);

  for (let i = 0; i < ctx.units.length; i++) {
    const ally = ctx.units[i];
    if (ally.id === unit.id || ally.faction !== unit.faction || ally.role === 'normie' || ally.role === 'hostage') {
      continue;
    }
    const wasAlive = unitPrevAlive.get(ally.id);
    if (wasAlive === true && !ally.alive) {
      unitPrevAlive.set(ally.id, false);
      const dAlly = Math.hypot(ally.position.x - unit.position.x, ally.position.z - unit.position.z);
      if (dAlly < 18.0) {
        emitRadioCallout(unit, 'Man down!', ctx);
      }
    } else if (wasAlive === undefined) {
      unitPrevAlive.set(ally.id, ally.alive);
    }
  }

  // 1. Perception: scan for visible hostiles in LOS (respects smoke clouds; realistic human reaction delay)
  const hadTarget = unit.targetUnitId !== null;
  const visibleEnemy = findBestVisibleEnemy(unit, ctx);
  const skillNorm = Math.max(0, Math.min(1, unit.aiSkillRating / 100));
  const tacticalRole = getUnitTacticalRole(unit);

  if (visibleEnemy) {
    const prevTargetId = unit.targetUnitId;
    unit.targetUnitId = visibleEnemy.id;
    unit.lastSeenTargetPos = { x: visibleEnemy.position.x, z: visibleEnemy.position.z };
    unitLastSawEnemyTick.set(unit.id, ctx.tick);
    if (!hadTarget || prevTargetId !== visibleEnemy.id) {
      unitTargetAcquiredTick.set(unit.id, { targetId: visibleEnemy.id, tick: ctx.tick });
    }
    if (visibleEnemy.blindedTimer > 0.35) {
      emitRadioCallout(unit, 'Target stunned!', ctx);
    } else if (!hadTarget) {
      emitRadioCallout(unit, 'Contact front!', ctx);
    }
    if (!hadTarget) {
      // Only trigger initial human reaction delay on FRESH acquisition (never re-arm once counted down,
      // and don't reset from scratch if LOS just flickered during an active firefight!)
      if (unit.aiState !== 'ENGAGE' && unit.suppressionTimer <= 0) {
        const baseReact = 0.28 - skillNorm * 0.15;
        unit.reactionTimer = Math.max(0.12, Math.min(0.30, baseReact + (ctx.rand() - 0.4) * 0.06));
      }
    }
    // Keep a brief combat-memory window so brief LOS flickers don't re-apply full cold reaction delay
    unit.suppressionTimer = 1.6;
  } else {
    if (unit.targetUnitId) {
      unit.targetUnitId = null;
    }
    unit.reactionTimer = Math.max(0, unit.reactionTimer - ctx.dt);
    unit.suppressionTimer = Math.max(0, unit.suppressionTimer - ctx.dt);
  }

  // 2. State machine execution: ALL NPCs can autonomously defend, protect carriers, or execute 3-phase tactical assaults!
  const isFriendlyToPlayer = unit.faction === ctx.playerFaction;
  const commanderAlive = ctx.units.some((u) => u.isPlayerControlled && u.alive);
  const hasManualHold = isUnitHoldingManualOrder(unit);

  // Track how long an un-ordered player squadmate has been without manual orders (>4.5s -> run tactical mission!)
  if (hasManualHold || unit.waypoints.length > 0) {
    unitUnorderedSinceTick.delete(unit.id);
  } else if (!unitUnorderedSinceTick.has(unit.id)) {
    unitUnorderedSinceTick.set(unit.id, ctx.tick);
  }
  const unorderedTicks = ctx.tick - (unitUnorderedSinceTick.get(unit.id) ?? ctx.tick);

  // Autonomous 3-Phase Tactical Objective Assault for AI-controlled attacking squads
  // (works for enemy Rat squads when player defends, friendly 2nd/3rd squads, sq_atk_0 if commander is down,
  // AND un-ordered sq_atk_0 teammates after 4.5s so they keep the mission moving while still yielding instantly to player orders!)
  const squadHasHuman = ctx.units.some(
    (u) => u.alive && u.isPlayerControlled && u.squadId === unit.squadId
  );
  const isAutonomousAttackSquad =
    !hasManualHold &&
    unit.waypoints.length === 0 &&
    unit.aiState !== 'ENGAGE' &&
    unit.aiState !== 'BREACH_CLEAR' &&
    unit.squadId.startsWith('sq_atk_') &&
    (!squadHasHuman || unorderedTicks >= 270);

  if (isAutonomousAttackSquad) {
    const handled = updateAutonomousAttackSquad(unit, tacticalRole, ctx);
    if (handled) {
      // Still allow reactive perception/engagement on next lines if enemy is visible!
      if (!visibleEnemy) return;
    }
  }

  // Autonomous NPC Protect Carrier: when ANY same-faction teammate carries the Vault Bag, free teammates escort & protect them!
  const carrierUnit = ctx.objective.carrierId
    ? ctx.units.find((u) => u.id === ctx.objective.carrierId && u.alive)
    : null;
  if (
    carrierUnit &&
    carrierUnit.faction === unit.faction &&
    carrierUnit.id !== unit.id &&
    !hasManualHold &&
    unit.waypoints.length === 0 &&
    unit.aiState !== 'STACK_UP_DOOR' &&
    unit.aiState !== 'BREACH_CLEAR' &&
    unit.aiState !== 'ENGAGE'
  ) {
    unit.aiState = 'PROTECT_CARRIER';
  }

  // Autonomous NPC Objective Carrier: AI-commanded attacking squads (or teammates if player commander is down)
  // push to grab the Vault Bag and extract to the Getaway Bay!
  if (
    isFriendlyToPlayer &&
    !hasManualHold &&
    !isAutonomousAttackSquad &&
    (unit.squadId !== 'sq_atk_0' || !commanderAlive) &&
    (ctx.objective.type === 'vault_bag' || ctx.objective.type === 'vehicle_escape') &&
    !ctx.objective.extracted &&
    (ctx.objective.carrierId === null || ctx.objective.carrierId === unit.id) &&
    unit.waypoints.length === 0 &&
    unit.aiState !== 'STACK_UP_DOOR' &&
    unit.aiState !== 'BREACH_CLEAR' &&
    unit.aiState !== 'ENGAGE'
  ) {
    unit.aiState = 'CARRY_OBJECTIVE';
  }

  // Bomb Defusal Tactics: Rats plant & defend the bomb; Enforcers rotate aggressively to defuse once planted!
  if (
    ctx.objective.type === 'bomb_defusal' &&
    ctx.bombState &&
    !ctx.bombState.defused &&
    !ctx.bombState.exploded &&
    !hasManualHold &&
    unit.waypoints.length === 0 &&
    unit.aiState !== 'ENGAGE' &&
    unit.aiState !== 'BREACH_CLEAR'
  ) {
    const site: Vec2 = { x: ctx.bombState.sitePos.x, z: ctx.bombState.sitePos.z };
    const distSite = Math.hypot(site.x - unit.position.x, site.z - unit.position.z);

    if (unit.faction === 'outlaw') {
      if (!ctx.bombState.planted) {
        // Attacking Rats: plant when in range, or push tactically toward bomb site
        if (distSite <= 2.35 && !visibleEnemy && ctx.onPlantBomb) {
          const ok = ctx.onPlantBomb(unit);
          if (ok !== false) {
            emitRadioCallout(unit, 'Bomb planted!', ctx);
          }
        } else if (
          (!isFriendlyToPlayer || unit.squadId !== 'sq_atk_0' || !commanderAlive) &&
          (unit.aiState === 'IDLE' || unit.aiState === 'HOLD_ANGLE') &&
          ctx.tick % 45 === (unit.id.charCodeAt(unit.id.length - 1) % 45)
        ) {
          unit.aiState = 'ALERT_INVESTIGATE';
          unit.investigatePos = site;
          unit.alertTimer = 12.0;
          unit.path =
            tacticalRole === 'FLANKER'
              ? ctx.navGrid.findFlankPath(
                  { x: unit.position.x, z: unit.position.z },
                  site,
                  ctx.doors,
                  collectTeammateChokes(unit, site, ctx),
                  4.0
                )
              : ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, site, ctx.doors, false);
          unit.pathIndex = 0;
        }
      } else if (distSite > 7.5 && (unit.aiState === 'IDLE' || unit.aiState === 'HOLD_ANGLE')) {
        // Post-plant defense: Rats take cover angles around the planted bomb
        const guardSpot = findBestCoverPosition(unit, site, ctx) ?? site;
        unit.aiState = 'ALERT_INVESTIGATE';
        unit.investigatePos = guardSpot;
        unit.alertTimer = 10.0;
        unit.path = ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, guardSpot, ctx.doors, false);
        unit.pathIndex = 0;
      }
    } else if (unit.faction === 'order' && ctx.bombState.planted) {
      // Defending Enforcers: rotate aggressively to defuse the planted bomb!
      if (distSite <= 2.35 && !visibleEnemy && ctx.onDefuseBomb) {
        ctx.onDefuseBomb(unit);
      } else if (ctx.tick % 45 === (unit.id.charCodeAt(unit.id.length - 1) % 45)) {
        emitRadioCallout(unit, 'Bomb planted! Moving to defuse!', ctx);
        unit.aiState = 'ALERT_INVESTIGATE';
        unit.investigatePos = site;
        unit.alertTimer = 14.0;
        unit.path =
          tacticalRole === 'FLANKER'
            ? ctx.navGrid.findFlankPath(
                { x: unit.position.x, z: unit.position.z },
                site,
                ctx.doors,
                collectTeammateChokes(unit, site, ctx),
                4.0
              )
            : ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, site, ctx.doors, false);
        unit.pathIndex = 0;
      }
    }
  }

  // King of the Vault Tactics: both Enforcer & Rat squads push cover angles around the central Vault Zone!
  if (
    ctx.objective.type === 'king_of_vault' &&
    ctx.kothState &&
    !hasManualHold &&
    unit.waypoints.length === 0 &&
    unit.aiState !== 'ENGAGE' &&
    unit.aiState !== 'BREACH_CLEAR' &&
    (!isFriendlyToPlayer || unit.squadId !== 'sq_atk_0' || !commanderAlive) &&
    ctx.tick % 50 === (unit.id.charCodeAt(unit.id.length - 1) % 50)
  ) {
    const zc = ctx.kothState.zoneCenter;
    const rad = Math.max(2.5, ctx.kothState.radius);
    const distZone = Math.hypot(zc.x - unit.position.x, zc.z - unit.position.z);
    const needToPush = ctx.kothState.holder !== unit.faction || distZone > rad + 1.0;

    if (needToPush && (unit.aiState === 'IDLE' || unit.aiState === 'HOLD_ANGLE')) {
      const spreadAng = ((unit.id.charCodeAt(unit.id.length - 1) || 0) % 6) * (Math.PI / 3);
      const rawZonePt: Vec2 = {
        x: zc.x + Math.cos(spreadAng) * (rad * 0.58),
        z: zc.z + Math.sin(spreadAng) * (rad * 0.58),
      };
      const zoneGoal = isCircleClear(rawZonePt.x, rawZonePt.z, 0.42, ctx.colliders, ctx.doors, true)
        ? rawZonePt
        : zc;
      emitRadioCallout(unit, 'Securing the Vault!', ctx);
      unit.aiState = 'ALERT_INVESTIGATE';
      unit.investigatePos = zoneGoal;
      unit.alertTimer = 11.0;
      unit.path =
        tacticalRole === 'FLANKER'
          ? ctx.navGrid.findFlankPath(
              { x: unit.position.x, z: unit.position.z },
              zoneGoal,
              ctx.doors,
              collectTeammateChokes(unit, zoneGoal, ctx),
              4.0
            )
          : ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, zoneGoal, ctx.doors, false);
      unit.pathIndex = 0;
    }
  }

  // Smarter hostage_rescue Defender Rotation: when any hostage is being escorted by an Enforcer,
  // Rat defenders split between locking down the Extraction corridor (ANCHOR), pinching via alternate
  // doors (FLANKER), and intercepting the escort directly (ROAMER)!
  if (
    !isFriendlyToPlayer &&
    ctx.objective.type === 'hostage_rescue' &&
    unit.aiState !== 'ENGAGE' &&
    ctx.tick % 55 === (unit.id.charCodeAt(unit.id.length - 1) % 55)
  ) {
    const escortedHostage = ctx.units.find(
      (u) => u.alive && u.role === 'hostage' && !u.hostageRescued && Boolean(u.hostageFollowingId)
    );
    if (escortedHostage) {
      const escort = ctx.units.find((u) => u.id === escortedHostage.hostageFollowingId && u.alive);
      const escortPos: Vec2 = escort
        ? { x: escort.position.x, z: escort.position.z }
        : { x: escortedHostage.position.x, z: escortedHostage.position.z };
      const ez = ctx.extractionZone;
      const extractionLockPt: Vec2 = {
        x: Math.max(-13.5, Math.min(13.5, (ez.minX + ez.maxX) * 0.5)),
        z: Math.max(-10.2, Math.min(10.2, (ez.minZ + ez.maxZ) * 0.5 + 4.8)),
      };

      let goal: Vec2 = escortPos;
      if (tacticalRole === 'ANCHOR') {
        goal = extractionLockPt;
        emitRadioCallout(unit, 'Locking down extraction!', ctx);
      } else if (tacticalRole === 'FLANKER') {
        emitRadioCallout(unit, unit.peekOffsetSign >= 0 ? 'Flanking left!' : 'Flanking right!', ctx);
      } else {
        emitRadioCallout(unit, 'Hostage is moving!', ctx);
      }

      unit.aiState = 'ALERT_INVESTIGATE';
      unit.investigatePos = goal;
      unit.alertTimer = 12.0;
      unit.path =
        tacticalRole === 'FLANKER'
          ? ctx.navGrid.findFlankPath(
              { x: unit.position.x, z: unit.position.z },
              goal,
              ctx.doors,
              collectTeammateChokes(unit, goal, ctx),
              4.2
            )
          : ctx.navGrid.findPath(
              { x: unit.position.x, z: unit.position.z },
              goal,
              ctx.doors,
              false
            );
      unit.pathIndex = 0;
    }
  }

  // Role-spread Alarm response for enemy defenders (prevents all 5 defenders dogpiling onto 1 coordinate!)
  if (
    !isFriendlyToPlayer &&
    ctx.objective.alarmTriggered &&
    unit.aiState !== 'ENGAGE' &&
    ctx.tick % 60 === (unit.id.charCodeAt(unit.id.length - 1) % 60)
  ) {
    const carrier = ctx.objective.carrierId
      ? ctx.units.find((u) => u.id === ctx.objective.carrierId && u.alive)
      : null;

    if (carrier) {
      // Vault Bag is moving -> spread intercept across carrier, flank cut-off, and extraction guard!
      emitRadioCallout(unit, 'Vault bag is moving!', ctx);
      let interceptGoal: Vec2;
      if (tacticalRole === 'ANCHOR') {
        const ez = ctx.extractionZone;
        interceptGoal = {
          x: (ez.minX + ez.maxX) * 0.5,
          z: Math.max(-10.2, (ez.minZ + ez.maxZ) * 0.5 + 4.5),
        };
      } else {
        const spreadIdx = (unit.id.charCodeAt(unit.id.length - 1) || 0) % 4;
        const spreadAng = (spreadIdx * Math.PI) / 2;
        interceptGoal = {
          x: carrier.position.x + Math.cos(spreadAng) * 2.2,
          z: carrier.position.z + Math.sin(spreadAng) * 2.2,
        };
      }
      unit.aiState = 'ALERT_INVESTIGATE';
      unit.investigatePos = interceptGoal;
      unit.alertTimer = 14;
      unit.path =
        tacticalRole === 'FLANKER'
          ? ctx.navGrid.findFlankPath(
              { x: unit.position.x, z: unit.position.z },
              interceptGoal,
              ctx.doors,
              collectTeammateChokes(unit, interceptGoal, ctx),
              4.2
            )
          : ctx.navGrid.findPath(
              { x: unit.position.x, z: unit.position.z },
              interceptGoal,
              ctx.doors,
              false
            );
      unit.pathIndex = 0;
    } else if (unit.aiState === 'HOLD_ANGLE' || unit.aiState === 'IDLE') {
      // Alarm tripped before Vault Bag is grabbed:
      // ANCHOR holds their assigned defensive angle (no dogpile!), ROAMER hunts open breach/attacker zone, FLANKER pinches!
      if (tacticalRole === 'ANCHOR') {
        // Stay anchored in assigned room, orienting toward the objective or nearest open doorway
        const openDoor = ctx.doors.find((d) => d.isOpen);
        const watchPt = openDoor ? openDoor.centerPos : { x: ctx.objective.position.x, z: ctx.objective.position.z };
        unit.holdYaw = yawFromDelta(watchPt.x - unit.position.x, watchPt.z - unit.position.z);
      } else {
        const openDoors = ctx.doors.filter((d) => d.isOpen);
        const attackers = ctx.units.filter((u) => u.alive && u.faction !== unit.faction && u.faction !== 'neutral');
        let huntTarget: Vec2 | null = null;
        if (openDoors.length > 0 && tacticalRole === 'ROAMER') {
          const d = openDoors[(unit.id.charCodeAt(unit.id.length - 1) || 0) % openDoors.length];
          huntTarget = d.stackAnchors.breachInsideA[0];
        } else if (attackers.length > 0) {
          const pickAtk = attackers[(unit.id.charCodeAt(unit.id.length - 1) || 0) % attackers.length];
          const sideSign = (unit.id.charCodeAt(unit.id.length - 1) || 0) % 2 === 0 ? 1 : -1;
          huntTarget = {
            x: Math.max(-14, Math.min(14, pickAtk.position.x + sideSign * 3.2)),
            z: Math.max(-10, Math.min(10, pickAtk.position.z)),
          };
        }
        if (huntTarget) {
          unit.aiState = 'ALERT_INVESTIGATE';
          unit.investigatePos = huntTarget;
          unit.alertTimer = 11;
          unit.path =
            tacticalRole === 'FLANKER'
              ? ctx.navGrid.findFlankPath(
                  { x: unit.position.x, z: unit.position.z },
                  huntTarget,
                  ctx.doors,
                  collectTeammateChokes(unit, huntTarget, ctx),
                  4.2
                )
              : ctx.navGrid.findPath(
                  { x: unit.position.x, z: unit.position.z },
                  huntTarget,
                  ctx.doors,
                  false
                );
          unit.pathIndex = 0;
        }
      }
    }
  }

  // Engage if enemy visible and reaction window elapsed
  if (visibleEnemy) {
    const dx = visibleEnemy.position.x - unit.position.x;
    const dz = visibleEnemy.position.z - unit.position.z;
    const aimYaw = yawFromDelta(dx, dz);
    const alertBoost = unit.alertTimer > 0 || unit.hitFlashTimer > 0 ? 0.45 : 0;
    const turnMult = 1.85 + skillNorm * 0.55 + alertBoost + (unit.aiTrait === 'POINTMAN' ? 0.2 : 0);
    turnToward(unit, aimYaw, AI_TURN_RATE * turnMult, ctx.dt);

    if (unit.reactionTimer > 0) {
      unit.reactionTimer = Math.max(0, unit.reactionTimer - ctx.dt);
    }
    if (unit.reactionTimer <= 0) {
      // Friendly units mid-BREACH_CLEAR keep pushing into room while firing so they don't clog doorways!
      if (unit.aiState !== 'BREACH_CLEAR') {
        unit.aiState = 'ENGAGE';
      }
      fireBurstAtTarget(unit, visibleEnemy, ctx);
    }
  } else {
    // Suppressive Fire & Pinning: when an enemy ducks behind cover or around a doorway within the last 2.2s,
    // ANCHOR / heavy / LMG bots fire a controlled 2-3 round suppressive burst toward lastSeenTargetPos while FLANKERs wrap!
    const lastSawTick = unitLastSawEnemyTick.get(unit.id) ?? -999;
    const recentlySaw = ctx.tick - lastSawTick > 0 && ctx.tick - lastSawTick <= 132;
    const isSuppressorRole =
      tacticalRole === 'ANCHOR' ||
      (unit.weaponId as string) === 'lmg' ||
      unit.aiSkillRating >= 60;
    if (
      recentlySaw &&
      unit.lastSeenTargetPos &&
      isSuppressorRole &&
      !unit.reloading &&
      unit.ammo > 3 &&
      unit.aiState !== 'STACK_UP_DOOR' &&
      unit.aiState !== 'BREACH_CLEAR'
    ) {
      const supDist = Math.hypot(
        unit.lastSeenTargetPos.x - unit.position.x,
        unit.lastSeenTargetPos.z - unit.position.z
      );
      if (
        supDist >= 2.5 &&
        supDist <= 18.0 &&
        !hasFriendlyNearPoint(unit, unit.lastSeenTargetPos, 2.4, ctx.units)
      ) {
        const supYaw = yawFromDelta(
          unit.lastSeenTargetPos.x - unit.position.x,
          unit.lastSeenTargetPos.z - unit.position.z
        );
        turnToward(unit, supYaw, AI_TURN_RATE * 1.4, ctx.dt);
        // Ensure no immediate solid wall right in front of muzzle (<1.8m)
        const eye = getUnitEyePos({ ...unit, crouching: false });
        const probePt: Vec3 = {
          x: eye.x + ((unit.lastSeenTargetPos.x - eye.x) / supDist) * 1.8,
          y: eye.y,
          z: eye.z + ((unit.lastSeenTargetPos.z - eye.z) / supDist) * 1.8,
        };
        if (hasLineOfSight(eye, probePt, ctx.colliders, ctx.doors)) {
          unit.crouching = false;
          fireSuppressiveBurst(unit, unit.lastSeenTargetPos, ctx);
        }
      }
    }
  }
  if (!visibleEnemy && unit.aiState === 'ENGAGE') {
    unitCoverTarget.delete(unit.id);
    // Lost sight -> resume waypoints (friendly) or flank/push last seen (enemy)
    if (isFriendlyToPlayer && unit.waypoints.length > 0) {
      unit.aiState = 'FOLLOW_WAYPOINT';
    } else if (unit.lastSeenTargetPos && !isFriendlyToPlayer) {
      unit.aiState = 'ALERT_INVESTIGATE';
      let pursuePos: Vec2 = { ...unit.lastSeenTargetPos };
      const isFlankerOrHighTier =
        tacticalRole === 'FLANKER' || unit.aiSkillRating >= 60;
      if (isFlankerOrHighTier) {
        const dx = pursuePos.x - unit.position.x;
        const dz = pursuePos.z - unit.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 2.5) {
          const perpX = -dz / dist;
          const perpZ = dx / dist;
          const offset = tacticalRole === 'FLANKER' ? 3.2 : 2.2;
          const cand: Vec2 = {
            x: pursuePos.x + perpX * unit.peekOffsetSign * offset,
            z: pursuePos.z + perpZ * unit.peekOffsetSign * offset,
          };
          if (isCircleClear(cand.x, cand.z, 0.42, ctx.colliders, ctx.doors, true)) {
            pursuePos = cand;
          }
        }
        const avoid = collectTeammateChokes(unit, pursuePos, ctx);
        unit.path = ctx.navGrid.findFlankPath(
          { x: unit.position.x, z: unit.position.z },
          pursuePos,
          ctx.doors,
          avoid,
          4.0
        );
        emitRadioCallout(
          unit,
          unit.peekOffsetSign >= 0 ? 'Flanking left!' : 'Flanking right!',
          ctx
        );
      } else {
        unit.path = ctx.navGrid.findPath(
          { x: unit.position.x, z: unit.position.z },
          pursuePos,
          ctx.doors,
          false
        );
      }
      unit.investigatePos = pursuePos;
      unit.alertTimer = 7.5;
      unit.pathIndex = 0;
    } else {
      unit.aiState = isFriendlyToPlayer && !hasManualHold ? 'IDLE' : 'HOLD_ANGLE';
    }
  }

  switch (unit.aiState) {
    case 'IDLE': {
      unit.crouching = false;
      if (unit.waypoints.length > 0) {
        unit.velocity.x = 0;
        unit.velocity.z = 0;
        const wp = unit.waypoints[0];
        if (!wp.holdForGoCode || wp.kind === 'stack_door') {
          unit.aiState = 'FOLLOW_WAYPOINT';
          unit.path = ctx.navGrid.findPath(
            { x: unit.position.x, z: unit.position.z },
            { x: wp.x, z: wp.z },
            ctx.doors,
            false
          );
          unit.pathIndex = 0;
        }
        break;
      }

      // Cover-to-Cover Bounding Overwatch: un-ordered friendly squadmates advance deliberately with the commander,
      // snapping to nearby cover/corners while an overwatch partner holds security on the doorway/flank!
      // (Never pull back squadmates that are holding a manual point-and-direct position!)
      if (isFriendlyToPlayer && !hasManualHold) {
        const commander = ctx.units.find((m) => m.isPlayerControlled && m.alive);
        if (commander) {
          const distCmd = Math.hypot(
            commander.position.x - unit.position.x,
            commander.position.z - unit.position.z
          );
          const teamThreat = ctx.units.find(
            (m) => m.alive && m.faction === unit.faction && m.lastSeenTargetPos !== null
          )?.lastSeenTargetPos;
          const teamCombat = ctx.objective.alarmTriggered || teamThreat !== undefined;

          // Bounding overwatch: if a teammate is already mid-bound nearby, ANCHOR holds security on the threat/flank!
          const teammateBounding = ctx.units.some(
            (m) =>
              m.alive &&
              !m.isPlayerControlled &&
              m.id !== unit.id &&
              m.faction === unit.faction &&
              Math.hypot(m.velocity.x, m.velocity.z) > 0.75
          );
          const shouldHoldOverwatch =
            teamCombat &&
            tacticalRole === 'ANCHOR' &&
            teammateBounding &&
            distCmd < 9.0 &&
            distCmd > 2.2;

          if (shouldHoldOverwatch) {
            unit.velocity.x = 0;
            unit.velocity.z = 0;
            const watchPt: Vec2 = teamThreat ?? {
              x: commander.position.x - Math.sin(commander.yaw) * 6.0,
              z: commander.position.z - Math.cos(commander.yaw) * 6.0,
            };
            turnToward(unit, yawFromDelta(watchPt.x - unit.position.x, watchPt.z - unit.position.z), AI_TURN_RATE * 0.85, ctx.dt);
            emitRadioCallout(
              unit,
              (ctx.tick >> 7) % 2 === 0 ? 'Covering your six!' : 'Covering!',
              ctx
            );
            break;
          }

          const followDistThreshold = teamCombat ? 3.8 : 5.4;
          if (distCmd > followDistThreshold) {
            // In stealth (before combat/alarm), NEVER kick open closed exterior doors ahead of the player!
            if (teamCombat) {
              openBlockingDoorIfNeeded(unit, null, ctx);
            }
            if (
              unit.path.length === 0 ||
              unit.pathIndex >= unit.path.length ||
              ctx.tick % 36 === (unit.id.charCodeAt(unit.id.length - 1) % 36)
            ) {
              const slotSign = unit.id.charCodeAt(unit.id.length - 1) % 2 === 0 ? 1 : -1;
              const rightX = Math.cos(commander.yaw);
              const rightZ = -Math.sin(commander.yaw);
              const backX = Math.sin(commander.yaw);
              const backZ = Math.cos(commander.yaw);
              const backDist = teamCombat ? 1.9 : 2.5;
              const rawGoal: Vec2 = {
                x: Math.max(-18.5, Math.min(18.5, commander.position.x + rightX * slotSign * 2.1 + backX * backDist)),
                z: Math.max(-18.5, Math.min(18.5, commander.position.z + rightZ * slotSign * 2.1 + backZ * backDist)),
              };
              // Prefer snapping to nearby cover relative to threat / forward direction instead of open hallway center!
              const lookThreat: Vec2 = teamThreat ?? {
                x: commander.position.x - Math.sin(commander.yaw) * 8.0,
                z: commander.position.z - Math.cos(commander.yaw) * 8.0,
              };
              const coverNearCmd = findBestCoverPosition(
                { ...unit, position: { x: rawGoal.x, y: 0, z: rawGoal.z } },
                lookThreat,
                ctx
              );
              const chosenGoal =
                coverNearCmd && Math.hypot(coverNearCmd.x - commander.position.x, coverNearCmd.z - commander.position.z) < 5.5
                  ? coverNearCmd
                  : isCircleClear(rawGoal.x, rawGoal.z, 0.4, ctx.colliders, ctx.doors, true)
                  ? rawGoal
                  : { x: commander.position.x, z: commander.position.z };

              unit.path =
                tacticalRole === 'FLANKER' && teamThreat
                  ? ctx.navGrid.findFlankPath(
                      { x: unit.position.x, z: unit.position.z },
                      chosenGoal,
                      ctx.doors,
                      collectTeammateChokes(unit, chosenGoal, ctx),
                      3.6
                    )
                  : ctx.navGrid.findPath(
                      { x: unit.position.x, z: unit.position.z },
                      chosenGoal,
                      ctx.doors,
                      !teamCombat
                    );
              unit.pathIndex = 0;
            }
            // Deliberate tactical CQB bounding speed (quiet stealth pace before combat, weapon up)
            steerAlongPath(unit, AI_WALK_SPEED * (teamCombat ? 0.86 : 0.76), ctx);
            break;
          } else {
            // Holding tactical security near commander -> slice doorways / rear security cleanly
            const watchPt: Vec2 = teamThreat ?? {
              x: commander.position.x - Math.sin(commander.yaw) * 6.0,
              z: commander.position.z - Math.cos(commander.yaw) * 6.0,
            };
            turnToward(unit, yawFromDelta(watchPt.x - unit.position.x, watchPt.z - unit.position.z), AI_TURN_RATE * 0.65, ctx.dt);
          }
        }
      }

      unit.velocity.x = 0;
      unit.velocity.z = 0;
      break;
    }

    case 'FOLLOW_WAYPOINT': {
      if (unit.waypoints.length === 0) {
        unit.aiState = 'IDLE';
        unit.velocity.x = 0;
        unit.velocity.z = 0;
        break;
      }

      const wp = unit.waypoints[0];
      if (wp.id.startsWith('wp_regroup_')) {
        manualHoldUnits.delete(unit.id);
      }

      // Auto-open unlocked doors along normal movement paths unless this waypoint specifically stacks on that door
      openBlockingDoorIfNeeded(unit, wp.kind === 'stack_door' ? wp.doorId ?? null : null, ctx);

      if (unit.path.length === 0) {
        const avoidClosed = wp.kind === 'stack_door';
        const p = ctx.navGrid.findPath(
          { x: unit.position.x, z: unit.position.z },
          { x: wp.x, z: wp.z },
          ctx.doors,
          avoidClosed
        );
        unit.path =
          avoidClosed && p.length <= 1 && Math.hypot(wp.x - unit.position.x, wp.z - unit.position.z) > 2.5
            ? ctx.navGrid.findPath(
                { x: unit.position.x, z: unit.position.z },
                { x: wp.x, z: wp.z },
                ctx.doors,
                false
              )
            : p;
        unit.pathIndex = 0;
      }

      const arrived = steerAlongPath(unit, AI_WALK_SPEED, ctx);
      if (arrived) {
        if (wp.kind === 'stack_door' && wp.doorId) {
          unit.stackedDoorId = wp.doorId;
          if (wp.holdForGoCode) {
            unit.aiState = 'STACK_UP_DOOR';
            unit.velocity.x = 0;
            unit.velocity.z = 0;
          } else {
            // Go-Code already released -> breach right away!
            const door = ctx.doors.find((d) => d.id === wp.doorId);
            if (door) {
              if (!door.isOpen) ctx.onBreachDoor(door, unit);
              emitRadioCallout(unit, 'Breaching!', ctx);
              const side = getDoorSide(door, { x: unit.position.x, z: unit.position.z });
              const fan = side === 'A' ? door.stackAnchors.breachInsideA : door.stackAnchors.breachInsideB;
              const rawTarget = computeBreachFanTarget(
                door,
                side,
                fan[unit.stackSlotIndex % 2],
                unit.aiTrait === 'POINTMAN'
              );
              const safeTarget = resolveClearBreachPoint(rawTarget, door.centerPos, ctx.colliders);
              unit.breachTargetPos = { ...safeTarget };
              unit.aiState = 'BREACH_CLEAR';
              unit.alertTimer = 4.2;
              unit.path = [
                { x: door.centerPos.x, z: door.centerPos.z },
                { x: safeTarget.x, z: safeTarget.z },
              ];
              unit.pathIndex = 0;
            }
            unit.waypoints.shift();
          }
        } else {
          unit.waypoints.shift();
          if (unit.waypoints.length > 0) {
            const next = unit.waypoints[0];
            if (next.holdForGoCode && next.kind !== 'stack_door') {
              unit.aiState = 'IDLE';
              unit.path = [];
            } else {
              unit.path = ctx.navGrid.findPath(
                { x: unit.position.x, z: unit.position.z },
                { x: next.x, z: next.z },
                ctx.doors,
                false
              );
              unit.pathIndex = 0;
            }
          } else {
            if (wp.id.startsWith('wp_regroup_')) {
              // Regroup complete -> clear manual hold and resume bounding with commander
              manualHoldUnits.delete(unit.id);
              unit.aiState = 'IDLE';
              unit.path = [];
            } else {
              // Manual Move/Hold order complete -> lock onto assigned position & cover angle until Regroup or new order!
              manualHoldUnits.add(unit.id);
              unit.aiState = 'HOLD_ANGLE';
              unit.holdPos = { x: unit.position.x, z: unit.position.z };
              unit.holdYaw = unit.yaw;
              unit.alertTimer = 999;
              unit.path = [];
              emitRadioCallout(unit, 'Holding angle!', ctx);
            }
          }
        }
      }
      break;
    }

    case 'STACK_UP_DOOR': {
      unit.velocity.x = 0;
      unit.velocity.z = 0;
      unit.crouching = true;
      const door = ctx.doors.find((d) => d.id === unit.stackedDoorId);
      if (door) {
        const dx = door.centerPos.x - unit.position.x;
        const dz = door.centerPos.z - unit.position.z;
        turnToward(unit, yawFromDelta(dx, dz), AI_TURN_RATE, ctx.dt);
      }
      break;
    }

    case 'BREACH_CLEAR': {
      unit.crouching = false;
      unit.alertTimer -= ctx.dt;
      openBlockingDoorIfNeeded(unit, null, ctx);
      // Ensure final breach target is clear even on legacy static maps
      if (unit.path.length > 0 && unit.pathIndex === unit.path.length - 1) {
        const lastPt = unit.path[unit.pathIndex];
        if (!isCircleClear(lastPt.x, lastPt.z, 0.38, ctx.colliders, [], true)) {
          const safePt = resolveClearBreachPoint(lastPt, unit.position, ctx.colliders);
          unit.path[unit.pathIndex] = safePt;
          unit.breachTargetPos = { ...safePt };
        }
      }
      const breachSpd =
        unit.aiTrait === 'POINTMAN'
          ? AI_BREACH_SPEED * 1.22
          : unit.aiSkillRating >= 60
          ? AI_BREACH_SPEED * 1.08
          : AI_BREACH_SPEED;
      const arrived = steerAlongPath(unit, breachSpd, ctx);
      const nearGoal =
        unit.breachTargetPos !== null &&
        Math.hypot(unit.breachTargetPos.x - unit.position.x, unit.breachTargetPos.z - unit.position.z) < 1.15;
      const timedOut = unit.alertTimer <= 0 || (nearGoal && unit.alertTimer < 2.2 && Math.hypot(unit.velocity.x, unit.velocity.z) < 0.35);

      if (arrived || timedOut) {
        unit.breachTargetPos = null;
        if (unit.waypoints.length > 0) {
          const next = unit.waypoints[0];
          unit.aiState = 'FOLLOW_WAYPOINT';
          unit.path = ctx.navGrid.findPath(
            { x: unit.position.x, z: unit.position.z },
            { x: next.x, z: next.z },
            ctx.doors,
            false
          );
          unit.pathIndex = 0;
        } else {
          // Fan-out complete -> announce room clear & lock cross-sector angle facing into the cleared room!
          emitRadioCallout(unit, 'Room clear!', ctx);
          const sectorOffset = unit.stackSlotIndex % 2 === 0 ? 0.28 : -0.28;
          unit.aiState = 'HOLD_ANGLE';
          unit.holdPos = { x: unit.position.x, z: unit.position.z };
          unit.holdYaw = unit.yaw + sectorOffset;
          unit.alertTimer = 2.6; // brief sector security hold before bounding forward with squad
        }
      }
      break;
    }

    case 'HOLD_ANGLE': {
      unit.velocity.x = 0;
      unit.velocity.z = 0;
      // Stay standing near waist-high cover so AI eye height (1.56m) clears 1.12m desks to spot & shoot targets!
      unit.crouching = unit.aiTrait === 'OFF-ANGLE' && !isNearHalfCover(unit.position, ctx.colliders);
      // Subtle scanning sweep on hold yaw so defenders watch doorways naturally
      const sweep = Math.sin(ctx.tick * 0.015 + unit.id.charCodeAt(unit.id.length - 1)) * 0.24;
      turnToward(unit, unit.holdYaw + sweep, AI_TURN_RATE * 0.55, ctx.dt);

      // Friendly squadmates do NOT stay frozen passively after breach-clear:
      // once their brief security hold expires, they bound forward toward active squad threats or follow the commander!
      // However, squadmates holding an explicit manual Move/Hold order stay put until Regroup ([Q]) or a new order.
      if (isFriendlyToPlayer && unit.waypoints.length === 0 && !hasManualHold) {
        if (unit.alertTimer > 0) {
          unit.alertTimer -= ctx.dt;
        } else if (ctx.tick % 45 === (unit.id.charCodeAt(unit.id.length - 1) % 45)) {
          const teamThreat = ctx.units.find(
            (m) => m.alive && m.faction === unit.faction && m.lastSeenTargetPos !== null
          )?.lastSeenTargetPos;
          const commander = ctx.units.find((m) => m.isPlayerControlled && m.alive);
          let advanceGoal: Vec2 | null = null;

          if (teamThreat) {
            const dThreat = Math.hypot(teamThreat.x - unit.position.x, teamThreat.z - unit.position.z);
            if (dThreat > 3.2 && dThreat < 18.0) {
              advanceGoal = { x: teamThreat.x, z: teamThreat.z };
            }
          }
          if (!advanceGoal && commander) {
            const dCmd = Math.hypot(commander.position.x - unit.position.x, commander.position.z - unit.position.z);
            if (dCmd > 5.8) {
              const slotSign = unit.stackSlotIndex % 2 === 0 ? -1.6 : 1.6;
              advanceGoal = {
                x: Math.max(-18, Math.min(18, commander.position.x + slotSign)),
                z: Math.max(-18, Math.min(18, commander.position.z + 1.2)),
              };
            }
          }
          if (!advanceGoal && ctx.objective.type === 'vault_bag' && !ctx.objective.extracted) {
            const dObj = Math.hypot(ctx.objective.position.x - unit.position.x, ctx.objective.position.z - unit.position.z);
            if (dObj > 4.5 && dObj < 20.0) {
              advanceGoal = { x: ctx.objective.position.x, z: ctx.objective.position.z };
            }
          }

          if (advanceGoal) {
            unit.aiState = 'ALERT_INVESTIGATE';
            unit.investigatePos = advanceGoal;
            unit.alertTimer = 7.0;
            unit.path =
              tacticalRole === 'FLANKER'
                ? ctx.navGrid.findFlankPath(
                    { x: unit.position.x, z: unit.position.z },
                    advanceGoal,
                    ctx.doors,
                    collectTeammateChokes(unit, advanceGoal, ctx),
                    3.8
                  )
                : ctx.navGrid.findPath(
                    { x: unit.position.x, z: unit.position.z },
                    advanceGoal,
                    ctx.doors,
                    false
                  );
            unit.pathIndex = 0;
            emitRadioCallout(unit, 'Moving up!', ctx);
            break;
          }
        }
      }

      // Stealth-First Calm Patrol Loops & Playbook-Driven Rotation for Defending Cops (Before Alarm!)
      if (!isFriendlyToPlayer && !ctx.objective.alarmTriggered && ctx.doors.length > 0 && ctx.tick > 120) {
        const pb = activeDefensivePlaybook ?? 'PERIMETER_PATROL';
        const shouldPatrol =
          pb === 'PERIMETER_PATROL'
            ? tacticalRole !== 'ANCHOR' || (unit.id.charCodeAt(unit.id.length - 1) % 2 === 0)
            : pb === 'FLANK_TRAP'
            ? tacticalRole === 'FLANKER' || tacticalRole === 'ROAMER'
            : pb === 'VAULT_LOCKDOWN'
            ? tacticalRole === 'ROAMER'
            : tacticalRole === 'ROAMER' && unit.aiTrait !== 'OFF-ANGLE'; // AMBUSH_CROSSFIRE mostly holds off-angles

        if (shouldPatrol) {
          const pauseUntil = unitPatrolPauseTicks.get(unit.id) ?? 0;
          if (ctx.tick >= pauseUntil) {
            const hash = unit.id.charCodeAt(unit.id.length - 1) || 0;
            // Pause 2.5 - 4.2s (150..252 ticks) between calm patrol legs
            unitPatrolPauseTicks.set(unit.id, ctx.tick + 150 + ((hash * 29 + ctx.tick) % 102));

            const interiorDoors = ctx.doors.filter((d) => !d.isExterior);
            const outerDoors = ctx.doors.filter((d) => d.isExterior && d.id !== 'door_rear');
            const pool =
              pb === 'PERIMETER_PATROL' && outerDoors.length > 0
                ? [...outerDoors, ...interiorDoors]
                : interiorDoors.length > 0
                ? interiorDoors
                : ctx.doors;

            const pick = pool[(Math.floor(ctx.tick / 180) + hash) % pool.length];
            if (pick) {
              const roamTarget = pick.isExterior ? pick.stackAnchors.breachInsideA[0] : pick.stackAnchors.sideA[0];
              if (
                pb !== 'VAULT_LOCKDOWN' ||
                Math.hypot(roamTarget.x - ctx.objective.position.x, roamTarget.z - ctx.objective.position.z) < 11.5
              ) {
                unit.aiState = 'ALERT_INVESTIGATE';
                unit.investigatePos = { x: roamTarget.x, z: roamTarget.z };
                unit.alertTimer = 0; // 0 marks calm un-alerted patrol (slow walk!)
                unit.path = ctx.navGrid.findPath(
                  { x: unit.position.x, z: unit.position.z },
                  roamTarget,
                  ctx.doors,
                  false
                );
                unit.pathIndex = 0;
              }
            }
          }
        }
      }
      break;
    }

    case 'ALERT_INVESTIGATE': {
      unit.crouching = false;
      const isCalmPatrol =
        !isFriendlyToPlayer &&
        !ctx.objective.alarmTriggered &&
        unit.alertTimer <= 0 &&
        unit.lastSeenTargetPos === null;
      if (!isCalmPatrol) {
        unit.alertTimer -= ctx.dt;
      }
      openBlockingDoorIfNeeded(unit, null, ctx);

      // Tactical flashbang entry when pushing a known enemy angle / choke point
      if (!isCalmPatrol && unit.lastSeenTargetPos && unit.flashbangs > 0 && ctx.onThrowFlashbang) {
        const distTarget = Math.hypot(
          unit.lastSeenTargetPos.x - unit.position.x,
          unit.lastSeenTargetPos.z - unit.position.z
        );
        if (
          distTarget >= 4.2 &&
          distTarget <= 11.5 &&
          canUseTacticalUtility(unit, ctx.tick) &&
          !hasFriendlyNearPoint(unit, unit.lastSeenTargetPos, 4.4, ctx.units)
        ) {
          unit.yaw = yawFromDelta(
            unit.lastSeenTargetPos.x - unit.position.x,
            unit.lastSeenTargetPos.z - unit.position.z
          );
          const thrown = ctx.onThrowFlashbang(unit, unit.lastSeenTargetPos);
          if (thrown !== false) {
            markTacticalUtilityUsed(unit, ctx.tick);
            emitRadioCallout(unit, 'Flash out!', ctx);
          }
        }
      }

      const isSoundCreep =
        !isCalmPatrol &&
        !ctx.objective.alarmTriggered &&
        unit.lastSeenTargetPos === null &&
        unit.alertTimer > 0;
      if (isSoundCreep && ctx.tick % 90 === (unit.id.charCodeAt(unit.id.length - 1) % 90)) {
        emitRadioCallout(unit, 'Checking movement...', ctx);
      }

      const invSpeed = isCalmPatrol
        ? AI_WALK_SPEED * 0.54 // calm, unhurried patrol walk before alarm
        : isSoundCreep
        ? AI_WALK_SPEED * 0.68 // measured tactical creep to pie doorways/corners on sound alert
        : tacticalRole === 'FLANKER' || unit.aiSkillRating >= 60
        ? AI_WALK_SPEED * 0.96
        : AI_WALK_SPEED * 0.88;
      const arrived = steerAlongPath(unit, invSpeed, ctx);
      if (arrived || (!isCalmPatrol && unit.alertTimer <= 0)) {
        unit.aiState = 'HOLD_ANGLE';
        unit.holdPos = { x: unit.position.x, z: unit.position.z };
        unit.holdYaw = unit.yaw;
        unit.investigatePos = null;
        unit.path = [];
      }
      break;
    }

    case 'ENGAGE': {
      // Active cover usage (retreat behind cover when injured <45% HP or reloading), smoke utility,
      // cover crouch-peeks, and wall-aware tactical strafe during firefights!
      if (visibleEnemy) {
        const isHighTier = unit.aiSkillRating >= 60;
        const criticalHp = unit.health < unit.maxHealth * 0.35;
        const injured = unit.health < unit.maxHealth * 0.45;
        const needsCover = injured || unit.reloading;
        const threatPos: Vec2 = { x: visibleEnemy.position.x, z: visibleEnemy.position.z };
        const shieldedNow = isShieldedByCover(unit.position, threatPos, ctx);
        const nearCover = isNearHalfCover(unit.position, ctx.colliders);

        // Smart Self-Preservation (<35% HP): instead of suicidally re-peeking the same angle,
        // fall back to a deeper cover spot or healthy teammate to reload & hold a tight crossfire!
        if (criticalHp && !shieldedNow) {
          const fallbackAlly = ctx.units.find(
            (m) =>
              m.alive &&
              m.id !== unit.id &&
              m.faction === unit.faction &&
              m.health >= m.maxHealth * 0.5 &&
              Math.hypot(m.position.x - threatPos.x, m.position.z - threatPos.z) >
                Math.hypot(unit.position.x - threatPos.x, unit.position.z - threatPos.z) + 1.5
          );
          const deepCover = findBestCoverPosition(unit, threatPos, ctx);
          const fallbackGoal: Vec2 | null =
            deepCover ?? (fallbackAlly ? { x: fallbackAlly.position.x, z: fallbackAlly.position.z } : null);
          if (fallbackGoal) {
            emitRadioCallout(unit, 'Falling back!', ctx);
            unit.aiState = 'ALERT_INVESTIGATE';
            unit.investigatePos = fallbackGoal;
            unit.alertTimer = 4.5;
            unit.path = ctx.navGrid.findPath(
              { x: unit.position.x, z: unit.position.z },
              fallbackGoal,
              ctx.doors,
              false
            );
            unit.pathIndex = 0;
            unit.crouching = false;
            break;
          }
        }

        // Pop defensive smoke when caught injured in open ground under fire!
        if (
          injured &&
          !shieldedNow &&
          ctx.onThrowSmoke &&
          (unit.smokes ?? 1) > 0 &&
          canUseTacticalUtility(unit, ctx.tick)
        ) {
          const mid: Vec2 = {
            x: (unit.position.x + threatPos.x) * 0.5,
            z: (unit.position.z + threatPos.z) * 0.5,
          };
          unit.yaw = yawFromDelta(mid.x - unit.position.x, mid.z - unit.position.z);
          const thrown = ctx.onThrowSmoke(unit, mid);
          if (thrown !== false) {
            markTacticalUtilityUsed(unit, ctx.tick);
            emitRadioCallout(unit, 'Smoke out!', ctx);
          }
        }

        // Active cover seeking: injured/reloading units ALWAYS retreat to cover, and healthy bots caught
        // in the open slide tactically into nearby cover (<4.8m) instead of standing exposed in hallways!
        const wantsTacticalCover = needsCover || (!nearCover && !shieldedNow && (tacticalRole === 'ANCHOR' || isHighTier));
        if (wantsTacticalCover && !shieldedNow) {
          let coverSpot = unitCoverTarget.get(unit.id) ?? null;
          if (!coverSpot || ctx.tick % 30 === 0) {
            const candidateCover = findBestCoverPosition(unit, threatPos, ctx);
            const maxSlideDist = needsCover ? 7.8 : 4.8;
            if (
              candidateCover &&
              Math.hypot(candidateCover.x - unit.position.x, candidateCover.z - unit.position.z) <= maxSlideDist
            ) {
              coverSpot = candidateCover;
              unitCoverTarget.set(unit.id, coverSpot);
              emitRadioCallout(unit, needsCover ? 'Taking cover!' : 'Holding angle!', ctx);
            } else {
              coverSpot = null;
              unitCoverTarget.delete(unit.id);
            }
          }
          if (coverSpot) {
            const cdx = coverSpot.x - unit.position.x;
            const cdz = coverSpot.z - unit.position.z;
            const cdist = Math.hypot(cdx, cdz);
            if (cdist > 0.38) {
              // Stand to return suppressive fire while moving to cover unless actively reloading!
              unit.crouching = unit.reloading;
              const retreatSpd = needsCover ? AI_WALK_SPEED * 1.02 : AI_WALK_SPEED * 0.85;
              const sep = computeSeparationVector(unit, ctx.units);
              const mx = (cdx / cdist) * retreatSpd + sep.x * 1.1;
              const mz = (cdz / cdist) * retreatSpd + sep.z * 1.1;
              const resolved = resolveCircleWorldCollision(
                { x: unit.position.x + mx * ctx.dt, z: unit.position.z + mz * ctx.dt },
                unit.radius,
                ctx.colliders,
                ctx.doors
              );
              unit.velocity.x = (resolved.x - unit.position.x) / ctx.dt;
              unit.velocity.z = (resolved.z - unit.position.z) / ctx.dt;
              unit.position.x = resolved.x;
              unit.position.z = resolved.z;
              break;
            } else {
              // Arrived behind cover -> duck only while reloading or between bursts, stand cleanly to shoot!
              unit.crouching = unit.reloading || unit.burstPauseTimer > 0.15;
              unit.velocity.x = 0;
              unit.velocity.z = 0;
              break;
            }
          }
        } else {
          unitCoverTarget.delete(unit.id);
        }

        // Always STAND UP to shoot over waist-high cover when actively bursting;
        // only crouch behind cover while reloading or during burst-pause dips!
        if (unit.reloading) {
          unit.crouching = true;
        } else if (unit.burstPauseTimer > 0.15) {
          unit.crouching = nearCover || isHighTier || tacticalRole === 'ANCHOR' || unit.aiTrait === 'OFF-ANGLE';
        } else {
          unit.crouching = false;
        }

        const dist = Math.hypot(
          visibleEnemy.position.x - unit.position.x,
          visibleEnemy.position.z - unit.position.z
        );
        // Grounded, realistic tactical peek strafe (0.55-0.85 m/s in open, 0.35 m/s behind cover — zero twitchy crab-strafing!)
        const strafeBase = nearCover ? 0.35 : dist < 4.5 ? 0.85 : isHighTier ? 0.72 : 0.58;
        const strafeSpeed =
          tacticalRole === 'FLANKER' && !nearCover
            ? Math.min(0.85, strafeBase * 1.15)
            : unit.aiTrait === 'SHARPSHOOTER' || tacticalRole === 'ANCHOR'
            ? strafeBase * 0.75
            : strafeBase;
        const sideYaw = unit.yaw + (Math.PI / 2) * unit.peekOffsetSign;
        const vx = -Math.sin(sideYaw) * strafeSpeed;
        const vz = -Math.cos(sideYaw) * strafeSpeed;

        const sep = computeSeparationVector(unit, ctx.units);
        const desiredStepX = (vx + sep.x * 1.4) * ctx.dt;
        const desiredStepZ = (vz + sep.z * 1.4) * ctx.dt;
        const nextX = unit.position.x + desiredStepX;
        const nextZ = unit.position.z + desiredStepZ;
        const resolved = resolveCircleWorldCollision(
          { x: nextX, z: nextZ },
          unit.radius,
          ctx.colliders,
          ctx.doors
        );
        const actualMove = Math.hypot(resolved.x - unit.position.x, resolved.z - unit.position.z);
        const desiredMove = Math.hypot(desiredStepX, desiredStepZ);
        if (desiredMove > 0.005 && actualMove < desiredMove * 0.35) {
          // Hit a wall while strafing -> immediately reverse peek direction!
          unit.peekOffsetSign *= -1;
        }
        unit.velocity.x = (resolved.x - unit.position.x) / ctx.dt;
        unit.velocity.z = (resolved.z - unit.position.z) / ctx.dt;
        unit.position.x = resolved.x;
        unit.position.z = resolved.z;
      }
      break;
    }

    case 'CARRY_OBJECTIVE': {
      openBlockingDoorIfNeeded(unit, null, ctx);
      const ez = ctx.extractionZone;
      let goal: Vec2 =
        ctx.objective.carrierId === unit.id
          ? { x: (ez.minX + ez.maxX) / 2, z: (ez.minZ + ez.maxZ) / 2 }
          : { x: ctx.objective.position.x, z: ctx.objective.position.z };

      if (ctx.objective.type === 'hostage_rescue' && ctx.objective.carrierId !== unit.id) {
        const unrescued = ctx.units.find((h) => h.alive && h.role === 'hostage' && !h.hostageRescued);
        if (unrescued) {
          goal = { x: unrescued.position.x, z: unrescued.position.z };
        }
      }

      if (ctx.tick % 35 === (unit.id.charCodeAt(unit.id.length - 1) % 35) || unit.path.length === 0) {
        unit.path =
          tacticalRole === 'FLANKER' && !unit.carryingObjective
            ? ctx.navGrid.findFlankPath(
                { x: unit.position.x, z: unit.position.z },
                goal,
                ctx.doors,
                collectTeammateChokes(unit, goal, ctx),
                3.8
              )
            : ctx.navGrid.findPath(
                { x: unit.position.x, z: unit.position.z },
                goal,
                ctx.doors,
                false
              );
        unit.pathIndex = 0;
      }

      steerAlongPath(unit, AI_WALK_SPEED * (unit.carryingObjective ? 0.85 : 0.92), ctx);

      if (
        (ctx.objective.type === 'vault_bag' || ctx.objective.type === 'vehicle_escape') &&
        ctx.objective.carrierId === null
      ) {
        const distBag = Math.hypot(
          ctx.objective.position.x - unit.position.x,
          ctx.objective.position.z - unit.position.z
        );
        if (distBag < 1.8) {
          ctx.onPickupObjective(unit);
        }
      }
      break;
    }

    case 'PROTECT_CARRIER': {
      const carrier = ctx.objective.carrierId
        ? ctx.units.find((u) => u.id === ctx.objective.carrierId && u.alive)
        : null;
      if (!carrier) {
        unit.aiState = 'HOLD_ANGLE';
        break;
      }
      openBlockingDoorIfNeeded(unit, null, ctx);
      const dist = Math.hypot(
        carrier.position.x - unit.position.x,
        carrier.position.z - unit.position.z
      );
      if (dist > 2.6) {
        if (ctx.tick % 28 === 0 || unit.path.length === 0) {
          unit.path = ctx.navGrid.findPath(
            { x: unit.position.x, z: unit.position.z },
            { x: carrier.position.x, z: carrier.position.z },
            ctx.doors,
            false
          );
          unit.pathIndex = 0;
        }
        steerAlongPath(unit, AI_WALK_SPEED * 1.04, ctx);
      } else {
        // Guard carrier's rear/flank angles
        unit.velocity.x = 0;
        unit.velocity.z = 0;
        turnToward(unit, carrier.yaw + Math.PI, AI_TURN_RATE * 0.65, ctx.dt);
      }
      break;
    }
  }
}

/**
 * Coordinates a disciplined 3-phase tactical assault for AI-controlled attacking squads:
 * Phase 1 (APPROACH_STACK): move cover-to-cover to an exterior door, stack up briefly (1.2s), pop utility, breach cleanly.
 * Phase 2 (CLEAR_SECURE): advance room-by-room with role-split overwatch/flanking to secure Vault Bag / Hostages / hostiles.
 * Phase 3 (ESCORT_EXTRACT): carrier moves deliberately to Extraction while squadmates run PROTECT_CARRIER.
 */
function updateAutonomousAttackSquad(
  unit: UnitState,
  tacticalRole: AITacticalRole,
  ctx: AIContext
): boolean {
  const squadMembers = ctx.units.filter((u) => u.alive && u.squadId === unit.squadId);
  if (squadMembers.length === 0) return false;
  const memberIdx = Math.max(0, squadMembers.findIndex((m) => m.id === unit.id));

  let plan = squadAssaultPlans.get(unit.squadId);
  if (!plan) {
    // Pick an exterior entry door, spreading multiple attacking squads across different doors!
    const extDoors = ctx.doors.filter((d) => d.isExterior && d.id !== 'door_rear');
    const squadNum = parseInt(unit.squadId.replace(/\D/g, ''), 10) || 0;
    const chosenDoor = extDoors.length > 0 ? extDoors[squadNum % extDoors.length] : ctx.doors[0] ?? null;
    plan = {
      phase: chosenDoor && !chosenDoor.isOpen ? 'APPROACH_STACK' : 'CLEAR_SECURE',
      entryDoorId: chosenDoor?.id ?? null,
      stackReadyTick: -1,
      breached: !chosenDoor || chosenDoor.isOpen,
    };
    squadAssaultPlans.set(unit.squadId, plan);
  }

  // Phase 3 trigger: someone on our faction is carrying the objective -> Escort & Extract!
  const friendlyCarrier = ctx.objective.carrierId
    ? ctx.units.find((u) => u.id === ctx.objective.carrierId && u.alive && u.faction === unit.faction)
    : null;
  if (friendlyCarrier) {
    plan.phase = 'ESCORT_EXTRACT';
    if (friendlyCarrier.id === unit.id) {
      unit.aiState = 'CARRY_OBJECTIVE';
    } else {
      unit.aiState = 'PROTECT_CARRIER';
    }
    return false; // let standard CARRY_OBJECTIVE / PROTECT_CARRIER state execute
  }

  // Phase 1: Approach & Stack on Exterior Entry Door (1.2s tactical stack -> pop flash/smoke -> breach!)
  if (plan.phase === 'APPROACH_STACK' && plan.entryDoorId) {
    const door = ctx.doors.find((d) => d.id === plan!.entryDoorId);
    if (!door || door.isOpen) {
      plan.breached = true;
      plan.phase = 'CLEAR_SECURE';
    } else {
      const side = getDoorSide(door, { x: unit.position.x, z: unit.position.z });
      const anchors = side === 'A' ? door.stackAnchors.sideA : door.stackAnchors.sideB;
      const slot = memberIdx % 2;
      const anchor = anchors[slot];
      const distAnchor = Math.hypot(anchor.x - unit.position.x, anchor.z - unit.position.z);

      if (distAnchor > 0.95) {
        unit.crouching = false;
        unit.aiState = 'FOLLOW_WAYPOINT';
        if (unit.path.length === 0 || unit.pathIndex >= unit.path.length || ctx.tick % 40 === 0) {
          const stealth = ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, anchor, ctx.doors, true);
          unit.path =
            stealth.length > 1 || distAnchor < 2.5
              ? stealth
              : ctx.navGrid.findPath({ x: unit.position.x, z: unit.position.z }, anchor, ctx.doors, false);
          unit.pathIndex = 0;
        }
        steerAlongPath(unit, AI_WALK_SPEED * 0.9, ctx);
        return true;
      }

      // Arrived at stack anchor -> brief 1.2s (72 tick) tactical stack before synchronized breach!
      unit.aiState = 'STACK_UP_DOOR';
      unit.stackedDoorId = door.id;
      unit.stackSlotIndex = slot;
      unit.velocity.x = 0;
      unit.velocity.z = 0;
      unit.crouching = true;
      turnToward(
        unit,
        yawFromDelta(door.centerPos.x - unit.position.x, door.centerPos.z - unit.position.z),
        AI_TURN_RATE,
        ctx.dt
      );

      if (plan.stackReadyTick < 0) {
        plan.stackReadyTick = ctx.tick;
      }
      const allStacked = squadMembers.every(
        (m) => m.aiState === 'STACK_UP_DOOR' && m.stackedDoorId === door.id
      );
      if ((allStacked && ctx.tick - plan.stackReadyTick >= 36) || ctx.tick - plan.stackReadyTick >= 72) {
        // Pop tactical flashbang or smoke into doorway if available, then breach!
        const fanTargets = side === 'A' ? door.stackAnchors.breachInsideA : door.stackAnchors.breachInsideB;
        if (unit.flashbangs > 0 && ctx.onThrowFlashbang && canUseTacticalUtility(unit, ctx.tick)) {
          const thrown = ctx.onThrowFlashbang(unit, fanTargets[0]);
          if (thrown !== false) {
            markTacticalUtilityUsed(unit, ctx.tick);
            emitRadioCallout(unit, 'Flash out!', ctx);
          }
        } else if ((unit.smokes ?? 0) > 0 && ctx.onThrowSmoke && canUseTacticalUtility(unit, ctx.tick)) {
          const thrown = ctx.onThrowSmoke(unit, fanTargets[0]);
          if (thrown !== false) {
            markTacticalUtilityUsed(unit, ctx.tick);
            emitRadioCallout(unit, 'Smoke out!', ctx);
          }
        }
        ctx.onBreachDoor(door, unit);
        emitRadioCallout(unit, 'Breaching!', ctx);
        plan.breached = true;
        plan.phase = 'CLEAR_SECURE';

        for (let i = 0; i < squadMembers.length; i++) {
          const m = squadMembers[i];
          const mSlot = i % 2;
          const target = resolveClearBreachPoint(
            computeBreachFanTarget(door, side, fanTargets[mSlot], m.aiTrait === 'POINTMAN'),
            door.centerPos,
            ctx.colliders
          );
          m.breachTargetPos = { ...target };
          m.aiState = 'BREACH_CLEAR';
          m.alertTimer = 4.2;
          m.stackedDoorId = null;
          m.path = [
            { x: door.centerPos.x, z: door.centerPos.z },
            { x: target.x, z: target.z },
          ];
          m.pathIndex = 0;
        }
        return true;
      }
      return true;
    }
  }

  // Phase 2: Clear & Secure objective using role-split bounding overwatch
  if (plan.phase === 'CLEAR_SECURE') {
    if (
      (ctx.objective.type === 'vault_bag' ||
        ctx.objective.type === 'vehicle_escape' ||
        ctx.objective.type === 'hostage_rescue' ||
        ctx.objective.type === 'bomb_defusal' ||
        ctx.objective.type === 'king_of_vault') &&
      !ctx.objective.extracted
    ) {
      // Designated lead / FLANKER pushes to secure Vault Bag / Hostages while ANCHOR bounds behind in overwatch
      if (tacticalRole === 'ANCHOR' && squadMembers.length > 1 && memberIdx > 0) {
        const lead = squadMembers[0];
        const distLead = Math.hypot(lead.position.x - unit.position.x, lead.position.z - unit.position.z);
        if (distLead < 4.5 && Math.hypot(lead.velocity.x, lead.velocity.z) > 0.6) {
          unit.velocity.x = 0;
          unit.velocity.z = 0;
          unit.crouching = false;
          turnToward(unit, lead.yaw, AI_TURN_RATE * 0.75, ctx.dt);
          emitRadioCallout(unit, 'Covering!', ctx);
          return true;
        }
      }
      unit.aiState = 'CARRY_OBJECTIVE';
      return false;
    }

    // Eliminate Hostiles: push toward nearest living enemy with role-split flanking
    const nearestHostile = ctx.units.find(
      (o) => o.alive && o.faction !== unit.faction && o.faction !== 'neutral'
    );
    if (nearestHostile && (unit.aiState === 'IDLE' || unit.aiState === 'HOLD_ANGLE')) {
      const targetPos: Vec2 = { x: nearestHostile.position.x, z: nearestHostile.position.z };
      unit.aiState = 'ALERT_INVESTIGATE';
      unit.investigatePos = targetPos;
      unit.alertTimer = 10.0;
      unit.path =
        tacticalRole === 'FLANKER'
          ? ctx.navGrid.findFlankPath(
              { x: unit.position.x, z: unit.position.z },
              targetPos,
              ctx.doors,
              collectTeammateChokes(unit, targetPos, ctx),
              4.0
            )
          : ctx.navGrid.findPath(
              { x: unit.position.x, z: unit.position.z },
              targetPos,
              ctx.doors,
              false
            );
      unit.pathIndex = 0;
      return false;
    }
  }

  return false;
}

function updateVipAI(unit: UnitState, ctx: AIContext): void {
  const commander = ctx.units.find((u) => u.isPlayerControlled && u.alive);
  if (!commander) return;
  const dist = Math.hypot(
    commander.position.x - unit.position.x,
    commander.position.z - unit.position.z
  );
  // Once commander gets close to the VIP, VIP follows them to extraction!
  if (dist < 4.5 || unit.aiState === 'CARRY_OBJECTIVE') {
    unit.aiState = 'CARRY_OBJECTIVE';
    if (dist > 2.0) {
      if (ctx.tick % 20 === 0 || unit.path.length === 0) {
        unit.path = ctx.navGrid.findPath(
          { x: unit.position.x, z: unit.position.z },
          { x: commander.position.x, z: commander.position.z },
          ctx.doors,
          false
        );
        unit.pathIndex = 0;
      }
      openBlockingDoorIfNeeded(unit, null, ctx);
      steerAlongPath(unit, AI_WALK_SPEED * 0.92, ctx);
    } else {
      unit.velocity.x = 0;
      unit.velocity.z = 0;
      unit.crouching = commander.crouching;
    }
  } else {
    unit.crouching = true;
    unit.velocity.x = 0;
    unit.velocity.z = 0;
  }
}

function findBestVisibleEnemy(unit: UnitState, ctx: AIContext): UnitState | null {
  const eye = getUnitEyePos(unit);
  const fwdX = -Math.sin(unit.yaw);
  const fwdZ = -Math.cos(unit.yaw);

  let best: UnitState | null = null;
  let bestDist = AI_VISION_RANGE;

  for (let i = 0; i < ctx.units.length; i++) {
    const other = ctx.units[i];
    if (!other.alive || other.id === unit.id) continue;
    if (other.faction === unit.faction || other.faction === 'neutral') continue;

    const dx = other.position.x - unit.position.x;
    const dz = other.position.z - unit.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > bestDist || dist < 0.01) continue;

    // 360 awareness at point-blank (6.0m normally, 10.0m when alerted/alarm active), otherwise 150-deg FOV cone
    const sense360Dist = unit.alertTimer > 0 || ctx.objective.alarmTriggered ? 10.0 : 6.0;
    if (dist > sense360Dist) {
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot < AI_FOV_COS) continue;
    }

    const targetEye = getUnitEyePos(other);
    const targetChest = { x: other.position.x, y: other.crouching ? 0.72 : 1.15, z: other.position.z };
    if (
      isLineBlockedBySmoke(eye, targetEye, ctx.smokes) &&
      isLineBlockedBySmoke(eye, targetChest, ctx.smokes)
    ) {
      continue;
    }
    if (
      hasLineOfSight(eye, targetEye, ctx.colliders, ctx.doors) ||
      hasLineOfSight(eye, targetChest, ctx.colliders, ctx.doors)
    ) {
      bestDist = dist;
      best = other;
    }
  }

  return best;
}

function fireBurstAtTarget(unit: UnitState, target: UnitState, ctx: AIContext): void {
  if (unit.reloading || unit.ammo <= 0) return;

  if (unit.burstPauseTimer > 0) {
    unit.burstPauseTimer = Math.max(0, unit.burstPauseTimer - ctx.dt);
    return;
  }

  if (unit.burstTimer <= 0) {
    // Start a lively 3-5 round tactical burst
    const skillNorm = Math.max(0, Math.min(1, unit.aiSkillRating / 100));
    unit.burstTimer = 0.38 + ctx.rand() * (0.24 - skillNorm * 0.04);
    unit.peekOffsetSign = ctx.rand() > 0.5 ? 1 : -1;
  }

  unit.burstTimer -= ctx.dt;
  if (unit.burstTimer <= 0) {
    const skillNorm = Math.max(0, Math.min(1, unit.aiSkillRating / 100));
    unit.burstPauseTimer = Math.max(0.20, 0.36 - skillNorm * 0.10 + ctx.rand() * 0.14);
    return;
  }

  if (unit.fireCooldown > 0) return;

  const eye = getUnitEyePos(unit);
  const precisionBias = unit.aiTrait === 'SHARPSHOOTER' || unit.aiSkillRating >= 83 ? 0.06 : 0;
  const aimY = (target.crouching ? 0.85 : 1.28) + precisionBias;
  const dx = target.position.x - eye.x;
  const dy = aimY - eye.y;
  const dz = target.position.z - eye.z;
  const horiz = Math.hypot(dx, dz);

  const exactYaw = yawFromDelta(dx, dz);
  const exactPitch = Math.atan2(dy, Math.max(0.1, horiz));

  // Realistic angular inaccuracy scaled by evolving AI skill tier & Nemesis trait;
  // widen first acquisition burst (<= 0.65s) by 1.85x vs human players so peeking cracks warning tracers
  // instead of insta-deleting the player, while keeping AI-vs-AI firefights sharp!
  const skillNorm = Math.max(0, Math.min(1, unit.aiSkillRating / 100));
  const traitMult = unit.aiTrait === 'SHARPSHOOTER' ? 0.72 : 1.0;
  const acq = unitTargetAcquiredTick.get(unit.id);
  const isFirstBurstVsHuman =
    target.isPlayerControlled &&
    acq !== undefined &&
    acq.targetId === target.id &&
    (ctx.tick - acq.tick) * ctx.dt <= 0.65;
  const acquisitionMult = isFirstBurstVsHuman ? 1.85 : 1.0;
  const spread = (0.082 - skillNorm * 0.054) * traitMult * acquisitionMult;
  const jitterYaw = (ctx.rand() - 0.5) * 2 * spread;
  const jitterPitch = (ctx.rand() - 0.5) * 2 * (spread * 0.65);

  ctx.onFireWeapon(unit, exactYaw + jitterYaw, exactPitch + jitterPitch);
}

/**
 * Fires a controlled 2-3 round suppressive burst toward a recently seen enemy cover/doorway position
 * to pin hostiles while FLANKER teammates wrap around alternate routes.
 */
function fireSuppressiveBurst(unit: UnitState, targetPos: Vec2, ctx: AIContext): void {
  if (unit.reloading || unit.ammo <= 2) return;

  if (unit.burstPauseTimer > 0) {
    unit.burstPauseTimer = Math.max(0, unit.burstPauseTimer - ctx.dt);
    return;
  }

  if (unit.burstTimer <= 0) {
    unit.burstTimer = 0.24 + ctx.rand() * 0.14;
    emitRadioCallout(unit, 'Suppressing!', ctx);
  }

  unit.burstTimer -= ctx.dt;
  if (unit.burstTimer <= 0) {
    unit.burstPauseTimer = 0.45 + ctx.rand() * 0.25;
    return;
  }

  if (unit.fireCooldown > 0) return;

  const eye = getUnitEyePos(unit);
  const dx = targetPos.x - eye.x;
  const dy = 1.18 - eye.y;
  const dz = targetPos.z - eye.z;
  const horiz = Math.hypot(dx, dz);

  const exactYaw = yawFromDelta(dx, dz);
  const exactPitch = Math.atan2(dy, Math.max(0.1, horiz));
  const spread = 0.055;
  const jitterYaw = (ctx.rand() - 0.5) * 2 * spread;
  const jitterPitch = (ctx.rand() - 0.5) * 2 * (spread * 0.55);

  ctx.onFireWeapon(unit, exactYaw + jitterYaw, exactPitch + jitterPitch);
}

function openBlockingDoorIfNeeded(
  unit: UnitState,
  excludedDoorId: string | null,
  ctx: AIContext
): void {
  for (let i = 0; i < ctx.doors.length; i++) {
    const door = ctx.doors[i];
    if (door.isOpen || door.id === excludedDoorId) continue;
    const dist = Math.hypot(door.centerPos.x - unit.position.x, door.centerPos.z - unit.position.z);
    if (dist < 1.55) {
      ctx.onBreachDoor(door, unit);
    }
  }
}

function steerAlongPath(unit: UnitState, speed: number, ctx: AIContext): boolean {
  if (unit.pathIndex >= unit.path.length) {
    unit.velocity.x = 0;
    unit.velocity.z = 0;
    return true;
  }

  const target = unit.path[unit.pathIndex];
  const dx = target.x - unit.position.x;
  const dz = target.z - unit.position.z;
  const dist = Math.hypot(dx, dz);

  if (dist < 0.32) {
    unit.pathIndex++;
    if (unit.pathIndex >= unit.path.length) {
      unit.velocity.x = 0;
      unit.velocity.z = 0;
      return true;
    }
    return false;
  }

  const dirX = dx / dist;
  const dirZ = dz / dist;

  // Blend in steering separation so squadmates never merge into a single point or jam doorframes
  const sep = computeSeparationVector(unit, ctx.units);
  let moveX = dirX + sep.x * 0.72;
  let moveZ = dirZ + sep.z * 0.72;
  const mag = Math.hypot(moveX, moveZ);
  if (mag > 1e-4) {
    moveX /= mag;
    moveZ /= mag;
  }

  const stepDist = Math.min(speed * ctx.dt, dist + 0.05);
  const desiredX = unit.position.x + moveX * stepDist;
  const desiredZ = unit.position.z + moveZ * stepDist;

  const resolved = resolveCircleWorldCollision(
    { x: desiredX, z: desiredZ },
    unit.radius,
    ctx.colliders,
    ctx.doors
  );

  unit.velocity.x = (resolved.x - unit.position.x) / ctx.dt;
  unit.velocity.z = (resolved.z - unit.position.z) / ctx.dt;
  unit.position.x = resolved.x;
  unit.position.z = resolved.z;

  // Face movement direction unless engaging a visible hostile
  if (!unit.targetUnitId) {
    turnToward(unit, yawFromDelta(dirX, dirZ), AI_TURN_RATE, ctx.dt);
  }
  return false;
}

function canUseTacticalUtility(unit: UnitState, tick: number): boolean {
  const prev = unitLastUtilityTick.get(unit.id) ?? -999;
  return tick - prev >= 540; // ~9s cooldown per bot
}

function markTacticalUtilityUsed(unit: UnitState, tick: number): void {
  unitLastUtilityTick.set(unit.id, tick);
}

function hasFriendlyNearPoint(
  unit: UnitState,
  pt: Vec2,
  radius: number,
  units: UnitState[]
): boolean {
  const rSq = radius * radius;
  for (let i = 0; i < units.length; i++) {
    const o = units[i];
    if (!o.alive || o.faction !== unit.faction) continue;
    const dx = o.position.x - pt.x;
    const dz = o.position.z - pt.z;
    if (dx * dx + dz * dz < rSq) return true;
  }
  return false;
}

function collectTeammateChokes(unit: UnitState, goal: Vec2, ctx: AIContext): Vec2[] {
  const avoid: Vec2[] = [
    {
      x: (unit.position.x + goal.x) * 0.5,
      z: (unit.position.z + goal.z) * 0.5,
    },
  ];
  for (let i = 0; i < ctx.units.length; i++) {
    const o = ctx.units[i];
    if (!o.alive || o.id === unit.id || o.faction !== unit.faction) continue;
    const dGoal = Math.hypot(o.position.x - goal.x, o.position.z - goal.z);
    if (dGoal > 2.2 && dGoal < 12.0) {
      avoid.push({ x: o.position.x, z: o.position.z });
      if (avoid.length >= 3) break;
    }
  }
  return avoid;
}

function isShieldedByCover(pos: Vec2, threatPos: Vec2, ctx: AIContext): boolean {
  const threatEye: Vec3 = { x: threatPos.x, y: 1.52, z: threatPos.z };
  const crouchedEye: Vec3 = { x: pos.x, y: 0.96, z: pos.z };
  return !hasLineOfSight(threatEye, crouchedEye, ctx.colliders, ctx.doors);
}

/**
 * Evaluates nearby map cover blocks & pillars to find the closest clear position
 * that shields a crouched unit from `threatPos` while enabling peek-and-burst fire.
 */
function findBestCoverPosition(unit: UnitState, threatPos: Vec2, ctx: AIContext): Vec2 | null {
  let bestPos: Vec2 | null = null;
  let bestScore = Infinity;
  const maxSearchDist = 7.8;

  for (let i = 0; i < ctx.colliders.length; i++) {
    const c = ctx.colliders[i];
    if (c.breached || (c.kind !== 'cover' && c.kind !== 'pillar')) continue;
    const cx = (c.minX + c.maxX) * 0.5;
    const cz = (c.minZ + c.maxZ) * 0.5;
    const distUnit = Math.hypot(cx - unit.position.x, cz - unit.position.z);
    if (distUnit > maxSearchDist) continue;

    // Direction away from threat through cover center
    const awayX = cx - threatPos.x;
    const awayZ = cz - threatPos.z;
    const awayLen = Math.hypot(awayX, awayZ);
    if (awayLen < 1.2) continue;

    const halfW = (c.maxX - c.minX) * 0.5;
    const halfD = (c.maxZ - c.minZ) * 0.5;
    const pad = unit.radius + 0.36;

    let candX = cx;
    let candZ = cz;
    if (Math.abs(awayX) / Math.max(0.2, halfW) >= Math.abs(awayZ) / Math.max(0.2, halfD)) {
      candX = awayX >= 0 ? c.maxX + pad : c.minX - pad;
      candZ = Math.max(c.minZ, Math.min(c.maxZ, unit.position.z));
    } else {
      candZ = awayZ >= 0 ? c.maxZ + pad : c.minZ - pad;
      candX = Math.max(c.minX, Math.min(c.maxX, unit.position.x));
    }

    if (!isCircleClear(candX, candZ, unit.radius + 0.06, ctx.colliders, ctx.doors, false)) {
      continue;
    }
    const candidate: Vec2 = { x: candX, z: candZ };
    if (!isShieldedByCover(candidate, threatPos, ctx)) continue;

    const moveDist = Math.hypot(candX - unit.position.x, candZ - unit.position.z);
    const halfCoverBonus = c.kind === 'cover' ? -1.1 : 0; // prefer vaultable/peekable half-cover
    const score = moveDist + halfCoverBonus;
    if (score < bestScore) {
      bestScore = score;
      bestPos = candidate;
    }
  }

  return bestPos;
}

function isNearHalfCover(pos: Vec2, colliders: AABB[]): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind !== 'cover' || c.breached || c.maxY > 1.38) continue;
    const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    if (dx * dx + dz * dz < 1.55 * 1.55) return true;
  }
  return false;
}

function resolveClearBreachPoint(desired: Vec2, fallback: Vec2, colliders: AABB[]): Vec2 {
  if (isCircleClear(desired.x, desired.z, 0.38, colliders, [], true)) return desired;
  for (const t of [0.25, 0.5, 0.72]) {
    const x = desired.x + (fallback.x - desired.x) * t;
    const z = desired.z + (fallback.z - desired.z) * t;
    if (isCircleClear(x, z, 0.38, colliders, [], true)) return { x, z };
  }
  return resolveCircleWorldCollision(desired, 0.4, colliders, []);
}

function turnToward(unit: UnitState, targetYaw: number, rate: number, dt: number): void {
  const diff = angleDiff(unit.yaw, targetYaw);
  const maxStep = rate * dt;
  if (Math.abs(diff) <= maxStep) {
    unit.yaw = targetYaw;
  } else {
    unit.yaw += Math.sign(diff) * maxStep;
  }
}
