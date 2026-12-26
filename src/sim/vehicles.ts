import {
  angleDiff,
  forwardFromYawPitch,
  raycastAABB,
  rightFromYaw,
  yawFromDelta,
} from './collision';
import type {
  AABB,
  ChaseActName,
  ChaseBoostPad,
  ChaseChopperState,
  ChaseRamp,
  ChaseRoadSegment,
  ChaseRoadblock,
  ChaseState,
  Faction,
  InputIntent,
  MapData,
  SpikeStripZone,
  Vec2,
  Vec3,
  VehicleState,
} from './types';

// True Arcade Highway Pursuit tuning (m/s; 62 m/s ≈ 223 KM/H!)
const VAN_MAX_SPEED = 44.0;
const VAN_NOS_MAX_SPEED = 62.0;
const VAN_ACCEL = 24.0;
const VAN_NOS_ACCEL = 46.0;
const VAN_BRAKE = 38.0;
const VAN_REVERSE_MAX = 12.0;
const VAN_TURN_RATE = 2.05;

const INTERCEPTOR_MAX_SPEED = 47.0;
const INTERCEPTOR_ACCEL = 26.5;
const INTERCEPTOR_TURN_RATE = 2.95;

const BUSTED_RANGE = 8.4;
const BUSTED_MAX_SPEED = 4.2;
const BREAKOUT_GRACE_DIST = 22.0;

export const HIGHWAY_HALF_WIDTH = 24.0;

/**
 * Smooth sweeping 6-lane interstate centerline X(z) (±14m S-curves across the 850m run).
 * Stays straight (0) at start (z >= -60) and Escape Portal finale (z <= -800).
 */
export function getHighwayCenterX(z: number): number {
  if (z >= -60 || z <= -800) return 0;
  const t = (-60 - z) / 740;
  const env = Math.sin(Math.PI * t);
  return Math.sin(t * Math.PI * 3.0) * 14.0 * env;
}

/**
 * Highway forward tangent yaw (radians; 0 = North -Z) at coordinate z.
 */
export function getHighwayTangentYaw(z: number): number {
  const dx = getHighwayCenterX(z - 2.0) - getHighwayCenterX(z + 2.0);
  return Math.atan2(-dx, 4.0);
}

const TRAFFIC_LANES = [-18, -11, -4, 4, 11, 18];
const TRAFFIC_CAR_HALF_W = 1.25;
const TRAFFIC_SAFE_HALF_W = 1.9;

export interface ChaseStepResult {
  outcome: 'none' | 'escaped' | 'busted';
  reason: string;
  firedShots: Array<{
    shooterId: string;
    shooterFaction: Faction;
    origin: Vec3;
    end: Vec3;
    hitVehicleId: string | null;
    damage: number;
    destroyed: boolean;
  }>;
  gunnerHitFeedback: { hit: boolean; killed: boolean } | null;
  sirenPulse: boolean;
  nosJustTriggered: boolean;
  takedownTriggered: boolean;
  nearMissTriggered: boolean;
  spikeHitTriggered: boolean;
  jumpLandedTriggered?: boolean;
  comboCashBonus?: number;
}

const GRAVITY = 24.0;
const CINEMATIC_DURATION = 1.2;

function createSpikeStrips(): SpikeStripZone[] {
  const c1 = getHighwayCenterX(-215);
  const c2 = getHighwayCenterX(-475);
  return [
    { id: 'spike_1', minX: c1 - 15.0, maxX: c1 - 6.0, minZ: -216.5, maxZ: -213.5, triggered: false },
    { id: 'spike_2', minX: c2 + 6.0, maxX: c2 + 15.0, minZ: -476.5, maxZ: -473.5, triggered: false },
  ];
}

function createRoadblocks(): ChaseRoadblock[] {
  // Only 2 clean, wide-gap (11m) Heat 3/4 Police Roadblocks anchored to the curved highway centerline!
  const c1 = getHighwayCenterX(-340);
  const c2 = getHighwayCenterX(-600);
  return [
    {
      id: 'rb_hwy_1',
      z: -340,
      gapMinX: c1 - 5.5,
      gapMaxX: c1 + 5.5,
      leftCruiser: { x: c1 - 12.2, z: -340, yaw: 1.38 },
      rightCruiser: { x: c1 + 12.2, z: -340, yaw: -1.38 },
      spikeLane: { minX: c1 + 6.2, maxX: c1 + 17.0, minZ: -341.8, maxZ: -338.8, triggered: false },
      heatRequired: 3,
      active: false,
    },
    {
      id: 'rb_tunnel_2',
      z: -600,
      gapMinX: c2 - 5.5,
      gapMaxX: c2 + 5.5,
      leftCruiser: { x: c2 - 12.2, z: -600, yaw: 1.42 },
      rightCruiser: { x: c2 + 12.2, z: -600, yaw: -1.42 },
      spikeLane: { minX: c2 - 17.0, maxX: c2 - 6.2, minZ: -601.8, maxZ: -598.8, triggered: false },
      heatRequired: 4,
      active: false,
    },
  ];
}

function createRamps(): ChaseRamp[] {
  return [
    { id: 'ramp_city_1', x: getHighwayCenterX(-152) - 8.0, z: -152, width: 5.8, length: 11.5, height: 1.9, launchSpeedY: 11.0 },
    { id: 'ramp_hwy_2', x: getHighwayCenterX(-395) + 8.5, z: -395, width: 5.8, length: 11.5, height: 2.0, launchSpeedY: 11.8 },
    { id: 'ramp_tunnel_3', x: getHighwayCenterX(-645) - 8.0, z: -645, width: 5.8, length: 11.5, height: 2.0, launchSpeedY: 12.0 },
    { id: 'ramp_bridge_4', x: getHighwayCenterX(-795), z: -795, width: 6.8, length: 12.5, height: 2.4, launchSpeedY: 13.2 },
  ];
}

function createBoostPads(): ChaseBoostPad[] {
  // 4 Glowing Cyan Nitro Boost Pads along outer curve lines (+8 m/s surge + 25% NOS!)
  return [
    { id: 'boost_1', x: getHighwayCenterX(-185) + 12.5, z: -185, width: 4.8, length: 12.0, cooldown: 0 },
    { id: 'boost_2', x: getHighwayCenterX(-430) - 12.5, z: -430, width: 4.8, length: 12.0, cooldown: 0 },
    { id: 'boost_3', x: getHighwayCenterX(-545) + 12.0, z: -545, width: 4.8, length: 12.0, cooldown: 0 },
    { id: 'boost_4', x: getHighwayCenterX(-730) - 11.0, z: -730, width: 4.8, length: 12.0, cooldown: 0 },
  ];
}

function createRoadSegments(): ChaseRoadSegment[] {
  return [
    { id: 'seg_city', act: 'CITY', startZ: -16, endZ: -220, roadHalfWidth: HIGHWAY_HALF_WIDTH, themeColor: '#475569' },
    { id: 'seg_highway', act: 'HIGHWAY', startZ: -220, endZ: -460, roadHalfWidth: HIGHWAY_HALF_WIDTH, themeColor: '#334155' },
    { id: 'seg_tunnel', act: 'TUNNEL', startZ: -460, endZ: -680, roadHalfWidth: HIGHWAY_HALF_WIDTH, themeColor: '#1e293b' },
    { id: 'seg_bridge', act: 'BRIDGE FINALE', startZ: -680, endZ: -858, roadHalfWidth: HIGHWAY_HALF_WIDTH, themeColor: '#0f172a' },
  ];
}

function createInitialChopper(vanPos: Vec3): ChaseChopperState {
  return {
    active: false,
    pos: { x: vanPos.x + 8, y: 24, z: vanPos.z - 22 },
    spotlightTarget: { x: vanPos.x, z: vanPos.z - 14 },
    yaw: 0,
  };
}

export function createInitialChaseState(
  map: MapData,
  active: boolean,
  attackerFaction: Faction,
  playerFaction: Faction = attackerFaction,
  convoyMode = false
): ChaseState {
  const defenderFaction: Faction = attackerFaction === 'order' ? 'outlaw' : 'order';
  const vanPos = map.extractionZone.vanCenter;
  // In convoy_ambush: Enforcers ('order') haul the 420 HP Armored Vault Convoy while Rats ('outlaw') ambush & wreck it!
  const isPursuerDriver = convoyMode ? playerFaction === 'outlaw' : playerFaction === 'order';
  const playerChaseRole: 'getaway' | 'interceptor' = isPursuerDriver ? 'interceptor' : 'getaway';
  const playerVehicleId = isPursuerDriver ? 'veh_int_1' : 'veh_getaway';

  const vehicles: VehicleState[] = [];
  if (active) {
    const payload = createGetawayVan(
      vanPos.x,
      vanPos.z,
      0,
      convoyMode ? 'order' : attackerFaction
    );
    if (convoyMode) {
      payload.label = 'ARMORED VAULT CONVOY';
      payload.health = 420;
      payload.maxHealth = 420;
      payload.width = 2.65;
      payload.length = 5.4;
    }
    vehicles.push(payload);
    for (let i = 0; i < map.interceptorSpawns.length; i++) {
      const sp = map.interceptorSpawns[i];
      const spawnX = isPursuerDriver && i === 0 ? Math.min(18, vanPos.x - 4.5) : sp.x;
      const spawnZ = isPursuerDriver && i === 0 ? vanPos.z - 8.0 : sp.z;
      const pursuerFaction: Faction = convoyMode ? 'outlaw' : defenderFaction;
      const cop = createInterceptor(
        `veh_int_${i + 1}`,
        convoyMode ? `AMBUSH-${i + 1}` : `ENFORCER-${i + 1}`,
        spawnX,
        spawnZ,
        sp.yaw,
        pursuerFaction
      );
      if (isPursuerDriver && i === 0) {
        cop.health = 260;
        cop.maxHealth = 260;
        cop.nitro = 85;
      }
      vehicles.push(cop);
    }
    vehicles.push(...createCivilianTraffic(map));
  }

  const ez = map.escapeHighwayZone;
  const ezCx = (ez.minX + ez.maxX) / 2;
  const ezCz = (ez.minZ + ez.maxZ) / 2;

  return {
    active,
    seat: 'driver',
    bustedProgress: 0,
    escapeZone: { ...ez },
    vehicles,
    spikeStrips: createSpikeStrips(),
    distanceToEscape: Math.hypot(ezCx - vanPos.x, ezCz - vanPos.z),
    progressPercent: 0,
    heatLevel: convoyMode ? 3 : 1,
    takedowns: 0,
    nearMisses: 0,
    empLockProgress: 0,
    empShockTimer: 0,
    eventToast: active
      ? convoyMode
        ? isPursuerDriver
          ? 'CONVOY AMBUSH! RAM, EMP [F] & DISABLE THE 420 HP ARMORED VAULT CONVOY!'
          : 'PROTECT THE ARMORED CONVOY! REACH THE BRIDGE FINALE • [F] SMOKE SCREEN!'
        : isPursuerDriver
          ? 'PURSUIT INTERCEPT! [WASD] CHASE • [SHIFT] NOS • [F] EMP PULSE • STOP THE GETAWAY CAR!'
          : 'HOT PURSUIT! [WASD] DRIVE • [SHIFT] NOS • [SPACE] DRIFT • [F] SMOKE SCREEN'
      : null,
    eventToastTimer: active ? 4.5 : 0,
    sequenceBeat: 'BREAKOUT',
    spotlightPos: { x: vanPos.x, z: vanPos.z - 14 },
    heavySpawned: false,
    cameraShake: 0,
    roadblocks: createRoadblocks(),
    chopper: createInitialChopper(vanPos),
    ramps: createRamps(),
    comboScore: 0,
    comboMult: 1,
    comboTimer: 0,
    comboLabel: null,
    comboCashBonus: 0,
    cinematicTimer: 0,
    cinematicKind: null,
    cinematicTarget: null,
    actName: 'CITY',
    roadSegments: createRoadSegments(),
    roadblockWarning: false,
    chopperWarning: false,
    airtimeTotal: 0,
    playerVehicleId,
    playerChaseRole,
    slipstreamCharge: 0,
    countermeasureCooldown: 0,
    countermeasureLabel: isPursuerDriver ? 'EMP PULSE' : 'SMOKE SCREEN',
    rearSmokes: [],
    steerAngle: 0,
    driftExitBoostTimer: 0,
    boostPads: createBoostPads(),
  };
}

export function activateGetawayChase(
  chase: ChaseState,
  map: MapData,
  attackerFaction: Faction,
  playerFaction: Faction = attackerFaction,
  convoyMode = false
): void {
  const defenderFaction: Faction = attackerFaction === 'order' ? 'outlaw' : 'order';
  const vanPos = map.extractionZone.vanCenter;
  const isPursuerDriver = convoyMode ? playerFaction === 'outlaw' : playerFaction === 'order';
  chase.active = true;
  chase.seat = 'driver';
  chase.bustedProgress = 0;
  chase.progressPercent = 0;
  chase.heatLevel = convoyMode ? 3 : 2;
  chase.takedowns = 0;
  chase.nearMisses = 0;
  chase.empLockProgress = 0;
  chase.empShockTimer = 0;
  chase.eventToast = convoyMode
    ? isPursuerDriver
      ? 'CONVOY AMBUSH LIVE! DISABLE THE 420 HP ARMORED CONVOY BEFORE BRIDGE FINALE!'
      : 'ARMORED CONVOY ESCORT LIVE! REACH THE ESCAPE PORTAL • [F] SMOKE SCREEN!'
    : isPursuerDriver
      ? 'INTERCEPTOR PURSUIT LIVE! RAM OR PIN THE GETAWAY CAR • [F] EMP PULSE!'
      : 'ACT 1: CITY BREAKOUT! [SHIFT] NOS • [SPACE] DRIFT • [F] SMOKE SCREEN!';
  chase.eventToastTimer = 4.5;
  chase.sequenceBeat = 'BREAKOUT';
  chase.spotlightPos = { x: vanPos.x, z: vanPos.z - 14 };
  chase.heavySpawned = false;
  chase.cameraShake = 0.12;
  chase.spikeStrips = createSpikeStrips();
  chase.roadblocks = createRoadblocks();
  chase.chopper = createInitialChopper(vanPos);
  chase.ramps = createRamps();
  chase.comboScore = 0;
  chase.comboMult = 1;
  chase.comboTimer = 0;
  chase.comboLabel = null;
  chase.comboCashBonus = 0;
  chase.cinematicTimer = 0;
  chase.cinematicKind = null;
  chase.cinematicTarget = null;
  chase.actName = 'CITY';
  chase.roadSegments = createRoadSegments();
  chase.roadblockWarning = false;
  chase.chopperWarning = false;
  chase.airtimeTotal = 0;
  chase.playerChaseRole = isPursuerDriver ? 'interceptor' : 'getaway';
  chase.playerVehicleId = isPursuerDriver ? 'veh_int_1' : 'veh_getaway';
  chase.slipstreamCharge = 0;
  chase.countermeasureCooldown = 0;
  chase.countermeasureLabel = isPursuerDriver ? 'EMP PULSE' : 'SMOKE SCREEN';
  chase.rearSmokes = [];
  chase.steerAngle = 0;
  chase.driftExitBoostTimer = 0;
  chase.boostPads = createBoostPads();
  const payload = createGetawayVan(
    vanPos.x,
    vanPos.z,
    0,
    convoyMode ? 'order' : attackerFaction
  );
  if (convoyMode) {
    payload.label = 'ARMORED VAULT CONVOY';
    payload.health = 420;
    payload.maxHealth = 420;
    payload.width = 2.65;
    payload.length = 5.4;
  }
  chase.vehicles = [
    payload,
    ...map.interceptorSpawns.map((sp, i) => {
      const spawnX = isPursuerDriver && i === 0 ? Math.min(18, vanPos.x - 4.5) : sp.x;
      const spawnZ = isPursuerDriver && i === 0 ? vanPos.z - 8.0 : sp.z;
      const pursuerFaction: Faction = convoyMode ? 'outlaw' : defenderFaction;
      const cop = createInterceptor(
        `veh_int_${i + 1}`,
        convoyMode ? `AMBUSH-${i + 1}` : `ENFORCER-${i + 1}`,
        spawnX,
        spawnZ,
        sp.yaw,
        pursuerFaction
      );
      if (isPursuerDriver && i === 0) {
        cop.health = 260;
        cop.maxHealth = 260;
        cop.nitro = 85;
      }
      return cop;
    }),
    ...createCivilianTraffic(map),
  ];
  const ez = map.escapeHighwayZone;
  chase.distanceToEscape = Math.hypot(
    (ez.minX + ez.maxX) / 2 - vanPos.x,
    (ez.minZ + ez.maxZ) / 2 - vanPos.z
  );
}

function trafficLaneBlocked(
  x: number,
  zFront: number,
  zBack: number,
  colliders: AABB[],
  halfW = TRAFFIC_CAR_HALF_W
): boolean {
  const roadCx = getHighwayCenterX((zFront + zBack) * 0.5);
  if (x - halfW < roadCx - (HIGHWAY_HALF_WIDTH - 1.5) || x + halfW > roadCx + (HIGHWAY_HALF_WIDTH - 1.5)) {
    return true;
  }
  for (const c of colliders) {
    if (c.id.startsWith('hwy_wall_')) continue;
    if (c.maxX < x - halfW || c.minX > x + halfW) continue;
    if (c.maxZ < zFront || c.minZ > zBack) continue;
    return true;
  }
  return false;
}

function pickClearTrafficLane(
  x: number,
  z: number,
  colliders: AABB[],
  lookAheadZ = 34,
  avoidX: number | null = null
): number {
  const roadCx = getHighwayCenterX(z - lookAheadZ * 0.4);
  const minLaneX = roadCx - (HIGHWAY_HALF_WIDTH - 3.5);
  const maxLaneX = roadCx + (HIGHWAY_HALF_WIDTH - 3.5);
  const isAvoided = (cx: number): boolean => avoidX !== null && Math.abs(cx - avoidX) < 3.0;
  if (
    x >= minLaneX &&
    x <= maxLaneX &&
    !isAvoided(x) &&
    !trafficLaneBlocked(x, z - lookAheadZ, z + 4.5, colliders, TRAFFIC_SAFE_HALF_W)
  ) {
    return x;
  }

  // Scan full curved 6-lane highway width in 2.0m steps sorted by proximity to current lane
  const candidates: number[] = [];
  for (let cx = minLaneX; cx <= maxLaneX; cx += 2.0) {
    candidates.push(cx);
  }
  candidates.sort((a, b) => Math.abs(a - x) - Math.abs(b - x));

  for (const cx of candidates) {
    if (isAvoided(cx)) continue;
    if (!trafficLaneBlocked(cx, z - lookAheadZ, z + 4.5, colliders, TRAFFIC_SAFE_HALF_W)) {
      return cx;
    }
  }

  for (const cx of candidates) {
    if (!trafficLaneBlocked(cx, z - 20, z + 3.5, colliders, TRAFFIC_CAR_HALF_W + 0.25)) {
      return cx;
    }
  }
  return Math.max(minLaneX, Math.min(maxLaneX, x));
}

function makeCivilianCar(index: number, x: number, z: number, speed: number): VehicleState {
  return {
    id: `veh_civ_${index + 1}`,
    label: `NORMIE COMMUTER ${index + 1}`,
    kind: 'civilian_traffic',
    faction: 'neutral',
    position: { x, y: 0, z },
    velocity: { x: 0, y: 0, z: -speed },
    yaw: 0,
    speed,
    lateralSpeed: 0,
    steerAngle: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    gear: 3,
    rpm: 0.45,
    nitro: 0,
    boosting: false,
    drifting: false,
    spikePenaltyTimer: 0,
    width: 2.0,
    length: 4.1,
    health: 90,
    maxHealth: 90,
    alive: true,
    sirenOn: false,
    hitFlashTimer: 0,
    fireCooldown: 0,
    loopWaypointIdx: 0,
    airtime: 0,
    verticalVelocity: 0,
    jumpY: 0,
    jumpZ: z,
  };
}

/** 10 live Normie commuter sedans cruising along the 850m curved 6-lane interstate. */
function createCivilianTraffic(_map: MapData): VehicleState[] {
  const cars: VehicleState[] = [];
  for (let i = 0; i < 10; i++) {
    const z = -65 - i * 74;
    const laneOffset = TRAFFIC_LANES[(i * 3 + 1) % TRAFFIC_LANES.length];
    const x = getHighwayCenterX(z) + laneOffset;
    cars.push(makeCivilianCar(i, x, z, 12 + (i % 4) * 2.2));
  }
  return cars;
}

function createGetawayVan(x: number, z: number, yaw: number, faction: Faction): VehicleState {
  return {
    id: 'veh_getaway',
    label: 'GETAWAY INTERCEPT VAN',
    kind: 'getaway_van',
    faction,
    position: { x, y: 0, z },
    velocity: { x: 0, y: 0, z: 0 },
    yaw,
    speed: 0,
    lateralSpeed: 0,
    steerAngle: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    gear: 1,
    rpm: 0.15,
    nitro: 75, // Start with 75% NOS ready for breakout!
    boosting: false,
    drifting: false,
    spikePenaltyTimer: 0,
    width: 2.25,
    length: 4.5,
    health: 280,
    maxHealth: 280,
    alive: true,
    sirenOn: false,
    hitFlashTimer: 0,
    fireCooldown: 0,
    loopWaypointIdx: 0,
    airtime: 0,
    verticalVelocity: 0,
    jumpY: 0,
    jumpZ: z,
  };
}

function addChaseCombo(
  chase: ChaseState,
  basePoints: number,
  label: string,
  bumpMult: boolean,
  timerSeconds = 4.6
): number {
  const curMult = chase.comboMult ?? 1;
  const nextMult = bumpMult ? Math.min(8, curMult + 1) : curMult;
  const pts = Math.round(basePoints * curMult);
  chase.comboScore = (chase.comboScore ?? 0) + pts;
  chase.comboMult = nextMult;
  chase.comboTimer = Math.max(chase.comboTimer ?? 0, timerSeconds);
  chase.comboLabel = label;
  chase.comboCashBonus = Math.round((chase.comboScore ?? 0) * 0.25);
  return pts;
}

function stepVehicleJumpRamps(
  van: VehicleState,
  chase: ChaseState,
  dt: number
): boolean {
  const ramps = chase.ramps ?? [];
  let jumpY = van.jumpY ?? 0;
  let velY = van.verticalVelocity ?? 0;
  let airtime = van.airtime ?? 0;
  let landed = false;

  const speedAbs = Math.abs(van.speed);
  let onRamp = false;

  if (velY <= 0.1 && airtime <= 0.01) {
    for (const r of ramps) {
      const halfW = r.width * 0.5 + 0.65;
      const halfL = r.length * 0.5;
      const zBack = r.z + halfL;
      const zFront = r.z - halfL;
      if (
        Math.abs(van.position.x - r.x) <= halfW &&
        van.position.z <= zBack &&
        van.position.z >= zFront - 1.5
      ) {
        onRamp = true;
        const frac = Math.max(0, Math.min(1, (zBack - van.position.z) / Math.max(1, r.length)));
        jumpY = Math.max(jumpY, frac * r.height);
        van.bodyPitch = Math.max(van.bodyPitch, 0.24);
        // Launch into real airtime at the upper lip of the ramp!
        if (frac >= 0.78 && speedAbs > 10.0) {
          const speedScale = Math.max(0.8, Math.min(1.35, speedAbs / 26.0));
          velY = r.launchSpeedY * speedScale;
          van.jumpZ = van.position.z;
          airtime = 0.02;
        }
        break;
      }
    }
  }

  if (velY > 0 || (jumpY > 0 && !onRamp)) {
    velY -= GRAVITY * dt;
    jumpY += velY * dt;
    airtime += dt;
    chase.airtimeTotal = (chase.airtimeTotal ?? 0) + dt;
    van.bodyPitch = Math.max(-0.22, Math.min(0.28, velY * 0.025));

    if (jumpY <= 0) {
      jumpY = 0;
      velY = 0;
      if (airtime >= 0.22) {
        landed = true;
        const pts = addChaseCombo(
          chase,
          Math.round(airtime * 550),
          'BIG AIR BONUS',
          true,
          4.8
        );
        van.nitro = Math.min(100, van.nitro + 18);
        chase.cameraShake = Math.min(0.6, chase.cameraShake + 0.26);
        chase.eventToast = `BIG AIR! ${airtime.toFixed(1)}s (+${pts} PTS • +18% NOS)`;
        chase.eventToastTimer = 2.4;
      }
      airtime = 0;
    }
  } else if (!onRamp) {
    jumpY = 0;
    velY = 0;
    airtime = 0;
  }

  van.jumpY = jumpY;
  van.verticalVelocity = velY;
  van.airtime = airtime;
  van.position.y = jumpY;
  return landed;
}

function createInterceptor(
  id: string,
  label: string,
  x: number,
  z: number,
  yaw: number,
  faction: Faction
): VehicleState {
  return {
    id,
    label,
    kind: 'interceptor',
    faction,
    position: { x, y: 0, z },
    velocity: { x: 0, y: 0, z: 0 },
    yaw,
    speed: 0,
    lateralSpeed: 0,
    steerAngle: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    gear: 1,
    rpm: 0.2,
    nitro: 50,
    boosting: false,
    drifting: false,
    spikePenaltyTimer: 0,
    width: 2.1,
    length: 4.25,
    health: 120,
    maxHealth: 120,
    alive: true,
    sirenOn: true,
    hitFlashTimer: 0,
    fireCooldown: 0.7,
    loopWaypointIdx: 0,
  };
}

function computeGearAndRpm(speedAbs: number): { gear: number; rpm: number } {
  const thresholds = [0, 8, 15, 22, 29, 36, 48];
  for (let g = 1; g <= 6; g++) {
    if (speedAbs <= thresholds[g] || g === 6) {
      const lo = thresholds[g - 1];
      const hi = thresholds[g];
      const frac = Math.max(0.18, Math.min(1, (speedAbs - lo) / Math.max(1, hi - lo)));
      return { gear: g, rpm: frac };
    }
  }
  return { gear: 6, rpm: 0.95 };
}

function buildSolidChaseColliders(chase: ChaseState, map: MapData): AABB[] {
  // Clean 6-lane curved interstate: compound building (mirrored if van bay is on West side) + only the 2 active Heat 3/4 Police Roadblocks
  const mirrored = map.extractionZone.vanCenter.x < 0;
  const solidColliders: AABB[] = mirrored
    ? [
        {
          id: 'veh_compound_core',
          minX: -11.2,
          maxX: 20.2,
          minY: 0,
          maxY: 3.2,
          minZ: -20.2,
          maxZ: 20.2,
          kind: 'wall',
          blocksSight: true,
          blocksMovement: true,
        },
        {
          id: 'veh_compound_sw',
          minX: -20.2,
          maxX: -11.2,
          minY: 0,
          maxY: 3.2,
          minZ: -11.2,
          maxZ: 20.2,
          kind: 'wall',
          blocksSight: true,
          blocksMovement: true,
        },
      ]
    : [
        {
          id: 'veh_compound_core',
          minX: -20.2,
          maxX: 11.2,
          minY: 0,
          maxY: 3.2,
          minZ: -20.2,
          maxZ: 20.2,
          kind: 'wall',
          blocksSight: true,
          blocksMovement: true,
        },
        {
          id: 'veh_compound_se',
          minX: 11.2,
          maxX: 20.2,
          minY: 0,
          maxY: 3.2,
          minZ: -11.2,
          maxZ: 20.2,
          kind: 'wall',
          blocksSight: true,
          blocksMovement: true,
        },
      ];

  for (const rb of chase.roadblocks ?? []) {
    if (!rb.active) continue;
    solidColliders.push(
      {
        id: `${rb.id}_left`,
        minX: rb.leftCruiser.x - 2.3,
        maxX: rb.leftCruiser.x + 2.3,
        minY: 0,
        maxY: 1.8,
        minZ: rb.leftCruiser.z - 1.25,
        maxZ: rb.leftCruiser.z + 1.25,
        kind: 'road_block',
        blocksSight: true,
        blocksMovement: true,
      },
      {
        id: `${rb.id}_right`,
        minX: rb.rightCruiser.x - 2.3,
        maxX: rb.rightCruiser.x + 2.3,
        minY: 0,
        maxY: 1.8,
        minZ: rb.rightCruiser.z - 1.25,
        maxZ: rb.rightCruiser.z + 1.25,
        kind: 'road_block',
        blocksSight: true,
        blocksMovement: true,
      }
    );
  }
  return solidColliders;
}

function triggerVehicleCountermeasure(
  chase: ChaseState,
  actor: VehicleState,
  getawayVan: VehicleState
): boolean {
  if ((chase.countermeasureCooldown ?? 0) > 0) return false;
  if (actor.kind === 'getaway_van') {
    // Rats Countermeasure: Rear Smoke Screen blinding close pursuit interceptors!
    const fwd = forwardFromYawPitch(actor.yaw, 0);
    const smokePos: Vec3 = {
      x: actor.position.x - fwd.x * 3.2,
      y: 0.7,
      z: actor.position.z - fwd.z * 3.2,
    };
    if (!chase.rearSmokes) chase.rearSmokes = [];
    chase.rearSmokes.push(smokePos);
    if (chase.rearSmokes.length > 6) chase.rearSmokes.shift();
    for (const v of chase.vehicles) {
      if (v.kind === 'interceptor' && v.alive) {
        const d = Math.hypot(v.position.x - smokePos.x, v.position.z - smokePos.z);
        if (d < 13.5) {
          v.smokeBlindTimer = 2.4;
          v.speed *= 0.65;
        }
      }
    }
    chase.countermeasureCooldown = 8.0;
    chase.eventToast = 'SMOKE SCREEN DEPLOYED! PURSUIT BLINDED!';
    chase.eventToastTimer = 2.2;
    return true;
  }

  // Enforcers Countermeasure: EMP Pulse Shockwave slowing the Rat Getaway Car!
  const distToVan = Math.hypot(
    getawayVan.position.x - actor.position.x,
    getawayVan.position.z - actor.position.z
  );
  if (distToVan <= 34.0) {
    chase.empShockTimer = 2.0;
    getawayVan.speed *= 0.6;
    chase.cameraShake = Math.min(0.45, chase.cameraShake + 0.22);
    chase.countermeasureCooldown = 8.0;
    chase.eventToast = 'EMP PULSE HIT! GETAWAY CAR SLOWED — CLOSE IN TO BUST!';
    chase.eventToastTimer = 2.4;
    return true;
  }
  chase.countermeasureCooldown = 2.0;
  chase.eventToast = 'EMP OUT OF RANGE — GET WITHIN 34m OF GETAWAY CAR!';
  chase.eventToastTimer = 1.8;
  return false;
}

/**
 * Allows multiplayer opposing-team humans (server/index.ts) to drive a Police Interceptor
 * or Getaway Car directly in the same live pursuit chase!
 */
export function applySecondaryVehicleInput(
  chase: ChaseState,
  map: MapData,
  unitId: string,
  vehicleId: string,
  intent: InputIntent,
  dt: number
): void {
  if (!chase.active) return;
  const target = chase.vehicles.find((v) => v.id === vehicleId && v.alive);
  if (!target) return;
  target.humanDriverUnitId = unitId;
  const solidColliders = buildSolidChaseColliders(chase, map);
  stepHumanDrivenNFS(target, intent, chase, solidColliders, dt, false);
  if (intent.squadOrderPressed) {
    const van = chase.vehicles.find((v) => v.kind === 'getaway_van');
    if (van) triggerVehicleCountermeasure(chase, target, van);
  }
}

/**
 * Steps the 4-Act Highway Pursuit Chase at fixed 60 Hz.
 */
export function stepGetawayChase(
  chase: ChaseState,
  intent: InputIntent,
  map: MapData,
  dt: number,
  tick: number,
  rand: () => number,
  gunnerAmmoState: {
    ammo: number;
    magSize: number;
    reserveAmmo: number;
    reloading: boolean;
    fireCooldown: number;
  },
  spotlightOverride: Vec2 | null = null
): ChaseStepResult {
  const result: ChaseStepResult = {
    outcome: 'none',
    reason: '',
    firedShots: [],
    gunnerHitFeedback: null,
    sirenPulse: tick % 85 === 0,
    nosJustTriggered: false,
    takedownTriggered: false,
    nearMissTriggered: false,
    spikeHitTriggered: false,
    jumpLandedTriggered: false,
    comboCashBonus: chase.comboCashBonus ?? 0,
  };

  if (!chase.active) return result;

  // 1.2s Takedown / Bust Slow-Mo Cinematic time dilation
  let simDt = dt;
  if ((chase.cinematicTimer ?? 0) > 0) {
    chase.cinematicTimer = Math.max(0, (chase.cinematicTimer ?? 0) - dt);
    simDt = dt * 0.28;
    if (chase.cinematicTimer <= 0) {
      chase.cinematicKind = null;
      chase.cinematicTarget = null;
    }
  }

  // Combo multiplier decay timer
  if ((chase.comboTimer ?? 0) > 0) {
    chase.comboTimer = Math.max(0, (chase.comboTimer ?? 0) - dt);
    if (chase.comboTimer <= 0) {
      chase.comboMult = 1;
      chase.comboLabel = null;
    }
  }

  if (chase.eventToastTimer > 0) {
    chase.eventToastTimer = Math.max(0, chase.eventToastTimer - dt);
    if (chase.eventToastTimer <= 0) chase.eventToast = null;
  }
  if (chase.empShockTimer > 0) {
    chase.empShockTimer = Math.max(0, chase.empShockTimer - simDt);
  }

  if (intent.seatSwapPressed) {
    chase.seat = chase.seat === 'driver' ? 'gunner' : 'driver';
    chase.eventToast =
      chase.seat === 'gunner'
        ? 'GUNNER SEAT — AI WHEELMAN ENGAGED!'
        : 'DRIVER SEAT — FULL CONTROL!';
    chase.eventToastTimer = 2.0;
  }

  const van = chase.vehicles.find((v) => v.kind === 'getaway_van');
  if (!van) return result;

  // Activate Heat 3+ Police Roadblocks (paired parked cruiser barriers + tight high-speed gap)
  const roadblocks = chase.roadblocks ?? [];
  let roadblockAheadWarning = false;
  for (const rb of roadblocks) {
    rb.active = chase.heatLevel >= rb.heatRequired;
    if (!rb.active) continue;
    const distAhead = van.position.z - rb.z;
    if (distAhead > -4 && distAhead < 85) {
      roadblockAheadWarning = true;
    }
  }
  chase.roadblockWarning = roadblockAheadWarning;
  const solidColliders = buildSolidChaseColliders(chase, map);

  if ((chase.countermeasureCooldown ?? 0) > 0) {
    chase.countermeasureCooldown = Math.max(0, (chase.countermeasureCooldown ?? 0) - dt);
  }

  for (const v of chase.vehicles) {
    if (v.hitFlashTimer > 0) v.hitFlashTimer = Math.max(0, v.hitFlashTimer - simDt);
    if (v.fireCooldown > 0) v.fireCooldown = Math.max(0, v.fireCooldown - simDt);
    if (v.spikePenaltyTimer > 0) v.spikePenaltyTimer = Math.max(0, v.spikePenaltyTimer - simDt);
    if ((v.driftExitBoostTimer ?? 0) > 0) {
      v.driftExitBoostTimer = Math.max(0, (v.driftExitBoostTimer ?? 0) - simDt);
    }
    if ((v.smokeBlindTimer ?? 0) > 0) {
      v.smokeBlindTimer = Math.max(0, (v.smokeBlindTimer ?? 0) - simDt);
    }
  }

  // Resolve primary player vehicle (Rat Getaway Car OR Enforcer Police Interceptor!)
  const playerRole: 'getaway' | 'interceptor' = chase.playerChaseRole ?? 'getaway';
  const playerVeh =
    (chase.playerVehicleId ? chase.vehicles.find((v) => v.id === chase.playerVehicleId) : undefined) ??
    van;
  const playerDrivesInterceptor = playerRole === 'interceptor' && playerVeh.id !== van.id;

  // Slipstream Drafting behind any living vehicle within 22m at > 22 m/s
  let drafting = false;
  if (Math.abs(playerVeh.speed) > 22.0) {
    const pFwd = forwardFromYawPitch(playerVeh.yaw, 0);
    const pRight = rightFromYaw(playerVeh.yaw);
    for (const other of chase.vehicles) {
      if (other.id === playerVeh.id || !other.alive) continue;
      const rx = other.position.x - playerVeh.position.x;
      const rz = other.position.z - playerVeh.position.z;
      const alongFwd = rx * pFwd.x + rz * pFwd.z;
      const alongRight = Math.abs(rx * pRight.x + rz * pRight.z);
      if (alongFwd > 2.5 && alongFwd <= 22.0 && alongRight <= 3.2) {
        drafting = true;
        break;
      }
    }
  }
  if (drafting) {
    chase.slipstreamCharge = Math.min(1, (chase.slipstreamCharge ?? 0) + simDt * 0.65);
    playerVeh.nitro = Math.min(100, playerVeh.nitro + 8.0 * simDt);
  } else {
    chase.slipstreamCharge = Math.max(0, (chase.slipstreamCharge ?? 0) - simDt * 0.45);
  }

  // Vehicle Countermeasure ([F] -> intent.squadOrderPressed)
  if (intent.squadOrderPressed && playerVeh.alive) {
    triggerVehicleCountermeasure(chase, playerVeh, van);
  }

  // Prune old rear smoke clouds far behind the chase
  if (chase.rearSmokes && chase.rearSmokes.length > 0) {
    chase.rearSmokes = chase.rearSmokes.filter((s) => Math.abs(s.z - van.position.z) < 110);
  }

  // 1. Update Primary Player Vehicle & Getaway Van
  const wasBoosting = playerVeh.boosting;
  if (playerDrivesInterceptor) {
    // Enforcer player drives Police Interceptor; AI Wheelman drives Rat Getaway Car (unless human Rat drives it)
    if (!van.humanDriverUnitId) {
      stepAIWheelmanVehicle(van, map.roadLoopWaypoints, solidColliders, chase, simDt, true);
    }
    if (chase.seat === 'driver') {
      stepHumanDrivenNFS(playerVeh, intent, chase, solidColliders, simDt, true);
    } else {
      stepInterceptorAI(playerVeh, van, chase.vehicles, solidColliders, simDt, 0, tick, Math.max(0, -16 - van.position.z));
    }
  } else if (chase.seat === 'driver') {
    stepHumanDrivenNFS(van, intent, chase, solidColliders, simDt, true);
  } else {
    stepAIWheelmanVehicle(van, map.roadLoopWaypoints, solidColliders, chase, simDt, false);
  }

  // Gunner 360-degree carbine fire from roof mount (works for BOTH Rat Getaway & Enforcer Interceptor!)
  if (chase.seat === 'gunner') {
    if (
      (intent.fireHeld || intent.fireJustPressed) &&
      !gunnerAmmoState.reloading &&
      gunnerAmmoState.fireCooldown <= 0 &&
      gunnerAmmoState.ammo > 0
    ) {
      gunnerAmmoState.ammo--;
      gunnerAmmoState.fireCooldown = 0.115;

      const origin: Vec3 = {
        x: playerVeh.position.x,
        y: 2.15 + (playerVeh.jumpY ?? 0),
        z: playerVeh.position.z,
      };
      const jitterYaw = (rand() - 0.5) * 0.024;
      const jitterPitch = (rand() - 0.5) * 0.02;
      const dir = forwardFromYawPitch(intent.yaw + jitterYaw, intent.pitch + jitterPitch);

      const shot = raycastVehicleShot(origin, dir, 105, playerVeh.id, solidColliders, chase.vehicles);
      let dmg = 0;
      let destroyed = false;
      const validTarget =
        shot.hitVehicle &&
        shot.hitVehicle.alive &&
        (playerDrivesInterceptor
          ? shot.hitVehicle.kind === 'getaway_van'
          : shot.hitVehicle.kind === 'interceptor');
      if (validTarget && shot.hitVehicle) {
        dmg = 28;
        shot.hitVehicle.health = Math.max(0, shot.hitVehicle.health - dmg);
        shot.hitVehicle.hitFlashTimer = 0.14;
        if (shot.hitVehicle.health <= 0) {
          shot.hitVehicle.alive = false;
          shot.hitVehicle.sirenOn = false;
          shot.hitVehicle.speed *= 0.2;
          destroyed = true;
          chase.takedowns++;
          playerVeh.nitro = Math.min(100, playerVeh.nitro + 40);
          const pts = addChaseCombo(chase, 600, 'TAKEDOWN STREAK', true, 5.0);
          chase.cinematicTimer = CINEMATIC_DURATION;
          chase.cinematicKind = 'takedown';
          chase.cinematicTarget = {
            x: shot.hitVehicle.position.x,
            y: 1.25,
            z: shot.hitVehicle.position.z,
          };
          chase.eventToast = playerDrivesInterceptor
            ? `GETAWAY DISABLED! +${pts} PTS`
            : `ENFORCER TAKEDOWN! +${pts} PTS (+40% NOS)`;
          chase.eventToastTimer = 2.6;
          result.takedownTriggered = true;
        }
        result.gunnerHitFeedback = { hit: true, killed: destroyed };
      }

      result.firedShots.push({
        shooterId: playerVeh.id,
        shooterFaction: playerVeh.faction,
        origin,
        end: shot.end,
        hitVehicleId: shot.hitVehicle ? shot.hitVehicle.id : null,
        damage: dmg,
        destroyed,
      });
    }
  }

  // Expose normalized steering angle (-1..+1) & drift-exit boost timer for 3D cockpit wheel & HUD
  chase.steerAngle = Math.max(-1, Math.min(1, playerVeh.steerAngle / 0.56));
  chase.driftExitBoostTimer = playerVeh.driftExitBoostTimer ?? 0;

  // Launch Ramps & Airtime Physics (for both player vehicle and getaway van)
  if (stepVehicleJumpRamps(playerVeh, chase, simDt)) {
    result.jumpLandedTriggered = true;
  }
  if (playerVeh.id !== van.id) {
    stepVehicleJumpRamps(van, chase, simDt);
  }

  // 4 Glowing Highway Boost Pads (+8 m/s instant surge + 25% NOS!)
  for (const pad of chase.boostPads ?? []) {
    if (pad.cooldown > 0) pad.cooldown = Math.max(0, pad.cooldown - simDt);
    if (
      pad.cooldown <= 0 &&
      Math.abs(playerVeh.position.x - pad.x) <= pad.width * 0.5 + 1.1 &&
      Math.abs(playerVeh.position.z - pad.z) <= pad.length * 0.5 + 1.2 &&
      (playerVeh.jumpY ?? 0) < 0.8
    ) {
      pad.cooldown = 3.0;
      const fwd = forwardFromYawPitch(playerVeh.yaw, 0);
      const nextSpd = Math.min(VAN_NOS_MAX_SPEED + 4.0, Math.abs(playerVeh.speed) + 8.0);
      playerVeh.speed = nextSpd;
      playerVeh.velocity.x = fwd.x * nextSpd;
      playerVeh.velocity.z = fwd.z * nextSpd;
      playerVeh.nitro = Math.min(100, playerVeh.nitro + 25);
      playerVeh.driftExitBoostTimer = Math.max(playerVeh.driftExitBoostTimer ?? 0, 0.85);
      chase.eventToast = 'NITRO BOOST PAD! +8 m/s SURGE • +25% NOS!';
      chase.eventToastTimer = 1.8;
      result.nosJustTriggered = true;
    }
  }

  // Sustained Drift Combo Accumulation
  if (playerVeh.drifting && (playerVeh.jumpY ?? 0) <= 0.1) {
    const driftPts = Math.round((130 + Math.abs(playerVeh.lateralSpeed) * 18) * (chase.comboMult ?? 1) * simDt);
    if (driftPts > 0) {
      chase.comboScore = (chase.comboScore ?? 0) + driftPts;
      chase.comboTimer = Math.max(chase.comboTimer ?? 0, 3.2);
      chase.comboLabel = chase.comboLabel ?? 'DRIFT COMBO';
      chase.comboCashBonus = Math.round((chase.comboScore ?? 0) * 0.25);
      if (tick % 75 === 0) {
        chase.comboMult = Math.min(8, (chase.comboMult ?? 1) + 1);
      }
    }
  }

  if (playerVeh.boosting && !wasBoosting) {
    result.nosJustTriggered = true;
  }

  // Spike Strip & Roadblock Spike-Lane Hazard Check (airborne vans jump cleanly over spikes!)
  const vanGroundedForSpikes = (van.jumpY ?? 0) < 0.4;
  if (vanGroundedForSpikes) {
    for (const sp of chase.spikeStrips) {
      if (
        !sp.triggered &&
        van.position.x >= sp.minX - 0.9 &&
        van.position.x <= sp.maxX + 0.9 &&
        van.position.z >= sp.minZ - 1.4 &&
        van.position.z <= sp.maxZ + 1.4
      ) {
        sp.triggered = true;
        van.spikePenaltyTimer = 2.4;
        van.speed *= 0.58;
        chase.cameraShake = 0.32;
        chase.eventToast = 'SPIKE STRIP HIT! TIRE DAMAGE — SPEED REDUCED!';
        chase.eventToastTimer = 2.6;
        result.spikeHitTriggered = true;
      }
    }
    for (const rb of roadblocks) {
      if (!rb.active || rb.spikeLane.triggered) continue;
      const sl = rb.spikeLane;
      if (
        van.position.x >= sl.minX - 0.9 &&
        van.position.x <= sl.maxX + 0.9 &&
        van.position.z >= sl.minZ - 1.4 &&
        van.position.z <= sl.maxZ + 1.4
      ) {
        sl.triggered = true;
        van.spikePenaltyTimer = 2.4;
        van.speed *= 0.56;
        chase.cameraShake = 0.34;
        chase.eventToast = 'ROADBLOCK SPIKE LANE HIT! HIT [SHIFT] NOS TO RECOVER!';
        chase.eventToastTimer = 2.6;
        result.spikeHitTriggered = true;
      }
    }
  }

  // 2. Update AI Enforcer Interceptor Cruisers (Aggressive side-by-side PIT/flank + EMP lock at Heat 4-5!)
  const currentRunDist = Math.max(0, -16 - van.position.z);
  let interceptorsClose = 0;
  let empLocking = false;
  for (let i = 0; i < chase.vehicles.length; i++) {
    const v = chase.vehicles[i];
    if (v.kind !== 'interceptor') continue;
    if (!v.alive) {
      v.speed *= Math.pow(0.08, simDt);
      v.position.x += v.velocity.x * simDt * 0.25;
      v.position.z += v.velocity.z * simDt * 0.25;
      continue;
    }

    const isHumanControlledInterceptor =
      (playerDrivesInterceptor && v.id === playerVeh.id) || v.humanDriverUnitId != null;

    if (!isHumanControlledInterceptor) {
      stepInterceptorAI(v, van, chase.vehicles, solidColliders, simDt, i, tick, currentRunDist);
      if ((v.smokeBlindTimer ?? 0) > 0) {
        v.speed *= Math.pow(0.55, simDt);
      }
    }

    const distToVan = Math.hypot(van.position.x - v.position.x, van.position.z - v.position.z);
    if (distToVan < BUSTED_RANGE) {
      interceptorsClose++;
    }
    if (!isHumanControlledInterceptor && chase.heatLevel >= 4 && distToVan < 19.0 && distToVan > 4.5) {
      empLocking = true;
    }

    if (
      !isHumanControlledInterceptor &&
      (v.smokeBlindTimer ?? 0) <= 0 &&
      currentRunDist >= BREAKOUT_GRACE_DIST &&
      distToVan < 30 &&
      distToVan > 5.0 &&
      v.fireCooldown <= 0
    ) {
      // Slightly higher Enforcer pressure when player leaves wheel to AI Wheelman in Gunner seat
      const gunnerPressure = chase.seat === 'gunner';
      v.fireCooldown = gunnerPressure ? 0.52 + rand() * 0.34 : 0.72 + rand() * 0.48;
      const origin: Vec3 = { x: v.position.x, y: 1.55, z: v.position.z };
      const dx = van.position.x - origin.x;
      const dy = 1.15 + (van.jumpY ?? 0) - origin.y;
      const dz = van.position.z - origin.z;
      const spread = gunnerPressure ? 0.08 : 0.11;
      const aimYaw = yawFromDelta(dx, dz) + (rand() - 0.5) * spread;
      const aimPitch = Math.atan2(dy, Math.max(1, distToVan)) + (rand() - 0.5) * 0.05;
      const dir = forwardFromYawPitch(aimYaw, aimPitch);
      const shot = raycastVehicleShot(origin, dir, 42, v.id, solidColliders, chase.vehicles);
      let dmg = 0;
      if (shot.hitVehicle && shot.hitVehicle.id === van.id) {
        dmg = gunnerPressure ? 12 : 8;
        van.health = Math.max(0, van.health - dmg);
        van.hitFlashTimer = 0.12;
      }
      result.firedShots.push({
        shooterId: v.id,
        shooterFaction: v.faction,
        origin,
        end: shot.end,
        hitVehicleId: shot.hitVehicle ? shot.hitVehicle.id : null,
        damage: dmg,
        destroyed: van.health <= 0,
      });
    }
  }

  // EMP Lock-On Escalation (Heat 4-5)
  if (empLocking) {
    chase.empLockProgress = Math.min(100, chase.empLockProgress + 28 * simDt);
    if (chase.empLockProgress >= 100) {
      chase.empLockProgress = 0;
      chase.empShockTimer = 1.6;
      van.speed *= 0.62;
      chase.cameraShake = 0.35;
      chase.eventToast = 'EMP HIT! ELECTRICAL SURGE — USE NOS TO RECOVER!';
      chase.eventToastTimer = 2.6;
      result.spikeHitTriggered = true;
    }
  } else {
    chase.empLockProgress = Math.max(0, chase.empLockProgress - 35 * simDt);
  }

  // 2b. Live Normie Commuter Traffic + High-Speed NEAR MISS detection (+15% NOS + Combo Multiplier!)
  const nearMiss = stepCivilianTraffic(chase, playerVeh, solidColliders, simDt, rand);
  if (nearMiss) {
    chase.nearMisses++;
    playerVeh.nitro = Math.min(100, playerVeh.nitro + 15);
    const pts = addChaseCombo(chase, 250, 'NEAR MISS CHAIN', true, 4.6);
    chase.eventToast = `NEAR MISS x${chase.comboMult ?? 1}! +${pts} PTS (+15% NOS)`;
    chase.eventToastTimer = 1.8;
    result.nearMissTriggered = true;
  }

  // 3. Vehicle-vs-Vehicle Collisions & High-Speed Ram TAKEDOWNS!
  const colRes = resolveVehicleCollisions(chase.vehicles, van, playerVeh);
  if (colRes.rammed) {
    chase.cameraShake = Math.min(0.6, chase.cameraShake + (colRes.pitNudge ? 0.16 : 0.22));
  }
  if (colRes.takedownLabel) {
    chase.takedowns++;
    playerVeh.nitro = Math.min(100, playerVeh.nitro + 45);
    chase.cameraShake = 0.36;
    const pts = addChaseCombo(chase, 700, 'TAKEDOWN STREAK', true, 5.0);
    chase.cinematicTimer = CINEMATIC_DURATION;
    chase.cinematicKind = 'takedown';
    chase.cinematicTarget = colRes.takedownTarget ?? {
      x: playerVeh.position.x,
      y: 1.25,
      z: playerVeh.position.z - 4,
    };
    chase.eventToast = `TAKEDOWN! ${colRes.takedownLabel} WRECKED (+$500 • +45% NOS • +${pts} PTS)`;
    chase.eventToastTimer = 2.8;
    result.takedownTriggered = true;
  }
  chase.cameraShake *= Math.exp(-dt * 6.5);
  if (chase.cameraShake < 0.005) chase.cameraShake = 0;

  // 3b. 4-Act Paced Escape Route (CITY -> HIGHWAY -> TUNNEL -> BRIDGE FINALE) & Heat 1->5 Escalation
  const runDist = Math.max(0, -16 - van.position.z);
  const totalRun = Math.max(1, -16 - chase.escapeZone.maxZ);
  chase.progressPercent = Math.max(0, Math.min(100, (runDist / totalRun) * 100));

  const prevAct: ChaseActName = chase.actName ?? 'CITY';
  let nextAct: ChaseActName = 'CITY';

  if (runDist < 204) {
    nextAct = 'CITY';
    chase.sequenceBeat = 'BREAKOUT';
    chase.heatLevel = Math.max(chase.heatLevel, 2);
  } else if (runDist < 444) {
    nextAct = 'HIGHWAY';
    chase.sequenceBeat = 'ROADBLOCK_GAUNTLET';
    chase.heatLevel = Math.max(chase.heatLevel, 3);
  } else if (runDist < 664) {
    nextAct = 'TUNNEL';
    chase.sequenceBeat = 'CHOPPER_INTERCEPT';
    chase.heatLevel = Math.max(chase.heatLevel, 4);
    if (!chase.heavySpawned) {
      chase.heavySpawned = true;
      const defFac: Faction = van.faction === 'order' ? 'outlaw' : 'order';
      const heavy = createInterceptor(
        'veh_heavy_swat',
        'SWAT HEAVY ENFORCER',
        van.position.x > 0 ? -9.0 : 9.0,
        van.position.z - 62,
        0,
        defFac
      );
      heavy.maxHealth = 190;
      heavy.health = 190;
      heavy.width = 2.45;
      heavy.length = 4.9;
      chase.vehicles.push(heavy);
      chase.eventToast = 'ACT 3: TUNNEL — HEAT 4 CHOPPER & SWAT HEAVY INBOUND!';
      chase.eventToastTimer = 3.2;
    }
  } else {
    nextAct = 'BRIDGE FINALE';
    chase.sequenceBeat = 'FINAL_SPRINT';
    chase.heatLevel = 5;
  }

  chase.actName = nextAct;
  if (nextAct !== prevAct && nextAct !== 'TUNNEL') {
    if (nextAct === 'HIGHWAY') {
      chase.eventToast = 'ACT 2: HIGHWAY — HEAT 3 POLICE ROADBLOCKS & SPIKE LANES AHEAD!';
      chase.eventToastTimer = 3.0;
    } else if (nextAct === 'BRIDGE FINALE') {
      chase.eventToast = 'ACT 4: BRIDGE FINALE — HIT THE MEGA-RAMP INTO THE ESCAPE TUNNEL!';
      chase.eventToastTimer = 3.2;
    }
  }

  // Heat 4+ Police Chopper + Sweeping Ground Spotlight (or Active Spectator override!)
  const sweepT = tick * 0.038;
  const spotTarget: Vec2 = spotlightOverride
    ? { x: spotlightOverride.x, z: spotlightOverride.z }
    : {
        x: van.position.x + Math.sin(sweepT) * 7.5,
        z: van.position.z - 14.0 + Math.cos(sweepT * 0.7) * 5.0,
      };
  chase.spotlightPos = spotTarget;

  const chopperActive = chase.heatLevel >= 4;
  chase.chopperWarning = chopperActive;
  if (!chase.chopper) {
    chase.chopper = createInitialChopper(van.position);
  }
  chase.chopper.active = chopperActive;
  const targetChopperX = van.position.x + Math.sin(sweepT * 0.55) * 9.5;
  const targetChopperY = 22.5 + Math.sin(sweepT * 0.9) * 1.4;
  const targetChopperZ = van.position.z - 18.0 + Math.cos(sweepT * 0.4) * 5.0;
  const chLerp = Math.min(1, simDt * 3.2);
  chase.chopper.pos.x += (targetChopperX - chase.chopper.pos.x) * chLerp;
  chase.chopper.pos.y += (targetChopperY - chase.chopper.pos.y) * chLerp;
  chase.chopper.pos.z += (targetChopperZ - chase.chopper.pos.z) * chLerp;
  chase.chopper.spotlightTarget = { x: spotTarget.x, z: spotTarget.z };
  chase.chopper.yaw = yawFromDelta(
    spotTarget.x - chase.chopper.pos.x,
    spotTarget.z - chase.chopper.pos.z
  );

  // 4. Busted Meter & Escape Tunnel Win/Loss (breakout grace prevents unfair instant-busted locks at start)
  if (runDist >= BREAKOUT_GRACE_DIST && interceptorsClose > 0 && Math.abs(van.speed) < BUSTED_MAX_SPEED) {
    chase.bustedProgress = Math.min(100, chase.bustedProgress + (16 + interceptorsClose * 10) * simDt);
  } else {
    chase.bustedProgress = Math.max(0, chase.bustedProgress - 26 * simDt);
  }

  const ez = chase.escapeZone;
  chase.distanceToEscape = Math.max(0, van.position.z - ez.maxZ);
  result.comboCashBonus = chase.comboCashBonus ?? 0;

  // Crossing the Escape Portal finish line (z <= ez.maxZ) across ANY lane ends the pursuit cleanly — never stuck at the end wall!
  if (van.position.z <= ez.maxZ) {
    const bonus = chase.comboCashBonus ?? 0;
    result.outcome = 'escaped';
    result.reason = `BRIDGE FINALE ESCAPE — ${chase.takedowns} TAKEDOWNS • ${chase.nearMisses} NEAR MISSES • +$${bonus} COMBO BONUS`;
  } else if (chase.bustedProgress >= 100) {
    chase.cinematicTimer = CINEMATIC_DURATION;
    chase.cinematicKind = 'busted';
    chase.cinematicTarget = { x: van.position.x, y: 1.2, z: van.position.z };
    result.outcome = 'busted';
    result.reason = 'BUSTED — GETAWAY VAN BOXED IN BY ENFORCER INTERCEPTORS';
  } else if (van.health <= 0) {
    van.alive = false;
    chase.cinematicTimer = CINEMATIC_DURATION;
    chase.cinematicKind = 'busted';
    chase.cinematicTarget = { x: van.position.x, y: 1.2, z: van.position.z };
    result.outcome = 'busted';
    result.reason = 'WRECKED — GETAWAY VAN DISABLED BY PURSUIT';
  }

  // Clear per-tick secondary human driver flags so disconnected drivers smoothly revert to AI
  for (const v of chase.vehicles) {
    v.humanDriverUnitId = null;
  }

  return result;
}

/**
 * True Need-for-Speed arcade-sim handling:
 * - Velocity decomposed into forwardSpeed + lateralSpeed (real tire slip angle!)
 * - Handbrake Drift (`Space`) loosens rear lateral grip, boosts yaw turn-in, and recharges NOS!
 * - Nitrous Boost (`Shift`) surges acceleration & top speed up to ~160 KM/H!
 * - Suspension bodyRoll & bodyPitch for responsive physical car feel.
 */
function stepHumanDrivenNFS(
  v: VehicleState,
  intent: InputIntent,
  chase: ChaseState,
  colliders: AABB[],
  dt: number,
  isPrimaryPlayer = true
): void {
  const throttle = intent.moveForward;
  const steerInput = -intent.moveRight; // +1 left (A -> -X), -1 right (D -> +X)

  const wasBoosting = v.boosting;
  const empAffectsThis = v.kind === 'getaway_van' && chase.empShockTimer > 0;
  const wantsNos = intent.sprint && v.nitro > 1 && throttle > 0.1 && !empAffectsThis;
  const driftExitActive = (v.driftExitBoostTimer ?? 0) > 0;
  v.boosting = wantsNos || driftExitActive;
  if (wantsNos) {
    v.nitro = Math.max(0, v.nitro - 23 * dt);
  }

  // Decompose current 2D velocity into car's local forward & right axes
  const fwd = forwardFromYawPitch(v.yaw, 0);
  const right = rightFromYaw(v.yaw);
  let fwdSpeed = v.velocity.x * fwd.x + v.velocity.z * fwd.z;
  let latSpeed = v.velocity.x * right.x + v.velocity.z * right.z;

  const spikeMult = v.spikePenaltyTimer > 0 ? 0.62 : 1.0;
  const empMult = empAffectsThis ? 0.68 : 1.0;
  const slipstreamBonus = isPrimaryPlayer ? (chase.slipstreamCharge ?? 0) * 4.5 : 0;
  const driftExitSpeedBonus = driftExitActive ? 5.0 : 0;
  const maxSpd =
    ((wantsNos ? VAN_NOS_MAX_SPEED : VAN_MAX_SPEED) + slipstreamBonus + driftExitSpeedBonus) *
    spikeMult *
    empMult;
  const lowEndTorque = wantsNos && fwdSpeed < 24 ? 1.2 : 1.0;
  const accel =
    ((wantsNos ? VAN_NOS_ACCEL : VAN_ACCEL) + (driftExitActive ? 12.0 : 0)) *
    lowEndTorque *
    spikeMult *
    empMult;

  // Instant NOS ignition torque kick for punchy Need-for-Speed boost launch!
  if (wantsNos && !wasBoosting && fwdSpeed >= -1.0) {
    fwdSpeed = Math.min(maxSpd, fwdSpeed + 3.2 * spikeMult * empMult);
  }

  let targetPitch = 0;
  if (throttle > 0.1) {
    fwdSpeed = Math.min(maxSpd, fwdSpeed + accel * throttle * dt);
    targetPitch = wantsNos ? 0.062 : 0.03; // rear squat under power
  } else if (throttle < -0.1) {
    if (fwdSpeed > 0.6) {
      fwdSpeed = Math.max(0, fwdSpeed - VAN_BRAKE * dt);
      targetPitch = -0.048; // nose dive under braking
    } else {
      fwdSpeed = Math.max(-VAN_REVERSE_MAX, fwdSpeed + VAN_ACCEL * 0.72 * throttle * dt);
    }
  } else {
    fwdSpeed *= Math.pow(0.58, dt);
    if (Math.abs(fwdSpeed) < 0.08) fwdSpeed = 0;
  }

  // Subtle high-speed cruising NOS trickle so players always build momentum on straights
  if (!wantsNos && Math.abs(fwdSpeed) > 22.0) {
    v.nitro = Math.min(100, v.nitro + 2.2 * dt);
  }

  // Pre-turn world velocity for true tire slip-angle re-projection
  const preWorldVx = fwd.x * fwdSpeed + right.x * latSpeed;
  const preWorldVz = fwd.z * fwdSpeed + right.z * latSpeed;

  // Progressive, planted steering with speed-sensitive stability & crisp self-centering
  const speedRatio = Math.min(1, Math.abs(fwdSpeed) / 5.5);
  const highSpeedSteerScale = 1 - Math.min(0.32, Math.max(0, (Math.abs(fwdSpeed) - 18) / 48));
  const reverseSign = fwdSpeed >= -0.05 ? 1 : -1;
  const handbraking = intent.handbrake && Math.abs(fwdSpeed) > 6.5;
  const counterSteering = Math.abs(latSpeed) > 1.4 && steerInput * latSpeed < -0.12;
  const inDrift = handbraking || (v.drifting && Math.abs(latSpeed) > 1.9 && Math.abs(fwdSpeed) > 8.0);

  const targetSteer = steerInput * (counterSteering ? 0.56 : 0.52) * highSpeedSteerScale;
  const steerLerpRate = Math.abs(steerInput) < 0.05 ? 14.0 : counterSteering ? 13.0 : 8.5;
  v.steerAngle += (targetSteer - v.steerAngle) * (1 - Math.exp(-steerLerpRate * dt));

  const turnMult = handbraking
    ? 1.42
    : counterSteering
      ? 1.26
      : inDrift
        ? 1.15
        : wantsNos
          ? 0.86
          : 1.0;
  const yawDelta = v.steerAngle * VAN_TURN_RATE * turnMult * speedRatio * reverseSign * dt;
  v.yaw += yawDelta;

  // Strong self-aligning caster stability when releasing steer/handbrake so the car snaps cleanly straight
  if (!handbraking && Math.abs(steerInput) < 0.08 && Math.abs(latSpeed) > 0.5 && fwdSpeed > 5.0) {
    v.yaw -= Math.sign(latSpeed) * Math.min(Math.abs(latSpeed) * 0.11, 1.05) * dt;
  }

  // Gentle auto-straightening lane assist along the curved interstate tangent when A/D is released and not drifting
  if (!handbraking && !v.drifting && Math.abs(steerInput) < 0.05 && fwdSpeed > 6.0) {
    const roadYaw = getHighwayTangentYaw(v.position.z);
    const headingErr = angleDiff(roadYaw, v.yaw);
    if (Math.abs(headingErr) < 0.72) {
      v.yaw -= headingErr * (1 - Math.exp(-3.2 * dt));
    }
  }

  // Re-project pre-turn world velocity onto new heading (planted grip vs controllable drift slip)
  const newFwd = forwardFromYawPitch(v.yaw, 0);
  const newRight = rightFromYaw(v.yaw);
  const rawProjFwd = preWorldVx * newFwd.x + preWorldVz * newFwd.z;
  const rawProjLat = preWorldVx * newRight.x + preWorldVz * newRight.z;
  const slipTransfer = handbraking ? 0.88 : counterSteering ? 0.18 : inDrift ? 0.52 : 0.22;
  let projFwd = fwdSpeed + (rawProjFwd - fwdSpeed) * slipTransfer;
  let projLat = latSpeed + (rawProjLat - latSpeed) * slipTransfer;

  // Smooth power-slide tail kick on handbrake without killing forward momentum
  if (handbraking) {
    projFwd *= Math.pow(0.9, dt);
    projLat += steerInput * Math.abs(projFwd) * 0.22 * dt;
  }

  // Planted lateral grip: smooth controlled slide on Space, instant straight snap on release/counter-steer
  const gripDamp = handbraking ? 2.9 : counterSteering ? 12.5 : inDrift ? 5.2 : 14.0;
  const prevLatAbs = Math.abs(projLat);
  projLat *= Math.exp(-gripDamp * dt);

  // Counter-steer exit drive boost: snapping out of a curve converts scrubbed slip into forward drive
  if (counterSteering && throttle > 0.1 && projFwd > 6.0) {
    const scrubbedLat = Math.max(0, prevLatAbs - Math.abs(projLat));
    projFwd = Math.min(maxSpd, projFwd + scrubbedLat * 0.28);
  }

  // Tighter controllable max slip angle so the car stays planted and never spins wildly
  const maxLatSlip = Math.min(9.5, Math.max(3.5, Math.abs(projFwd) * 0.34));
  if (Math.abs(projLat) > maxLatSlip) {
    projLat = Math.sign(projLat) * maxLatSlip;
  }

  v.drifting = Math.abs(projLat) > 2.0 && Math.abs(projFwd) > 7.5;
  if (v.drifting && handbraking) {
    v.driftHoldTimer = (v.driftHoldTimer ?? 0) + dt;
  } else {
    // Drift Exit Boost: releasing Space after a clean >= 0.7s drift triggers a 1.2s turbo exit burst!
    if (!handbraking && (v.driftHoldTimer ?? 0) >= 0.7 && projFwd > 10.0) {
      v.driftExitBoostTimer = 1.2;
      projFwd = Math.min(maxSpd + 4.0, projFwd + 2.4);
      if (isPrimaryPlayer) {
        chase.eventToast = 'DRIFT EXIT TURBO BOOST!';
        chase.eventToastTimer = 1.4;
      }
    }
    v.driftHoldTimer = 0;
  }
  if (v.drifting && !wantsNos) {
    const driftCharge = 15 + Math.min(14, Math.abs(projLat) * 1.6);
    v.nitro = Math.min(100, v.nitro + driftCharge * dt);
  }

  v.speed = projFwd;
  v.lateralSpeed = projLat;

  // Subtle planted chassis suspension roll & pitch (no wild wobble!)
  const latG = Math.max(-1, Math.min(1, projLat / 10));
  const targetRoll = Math.max(
    -0.09,
    Math.min(0.09, -steerInput * speedRatio * 0.045 - latG * 0.055)
  );
  v.bodyRoll += (targetRoll - v.bodyRoll) * (1 - Math.exp(-10 * dt));
  v.bodyPitch += (targetPitch - v.bodyPitch) * (1 - Math.exp(-10 * dt));

  const gr = computeGearAndRpm(Math.abs(projFwd));
  v.gear = gr.gear;
  v.rpm = gr.rpm;

  const vx = newFwd.x * projFwd + newRight.x * projLat;
  const vz = newFwd.z * projFwd + newRight.z * projLat;
  advanceVehicleVelocityWithCollision(v, vx, vz, colliders, dt);
}

function stepAIWheelmanVehicle(
  v: VehicleState,
  _waypoints: Vec2[],
  colliders: AABB[],
  chase: ChaseState,
  dt: number,
  evasiveChase = false
): void {
  // Dynamically follow the curved 6-lane interstate northbound toward the Escape Portal so the AI NEVER turns around or gets stuck!
  const lookZ = Math.max(chase.escapeZone.maxZ - 8.0, v.position.z - 34.0);
  let targetX = getHighwayCenterX(lookZ);
  let targetZ = lookZ;

  // Thread cleanly through any active Police Roadblock gap ahead
  for (const rb of chase.roadblocks ?? []) {
    if (!rb.active) continue;
    const distAhead = v.position.z - rb.z;
    if (distAhead > -3.0 && distAhead < 75.0) {
      targetX = (rb.gapMinX + rb.gapMaxX) * 0.5;
      targetZ = Math.min(v.position.z - 12.0, rb.z - 6.0);
      break;
    }
  }

  // Dodge slow commuter traffic directly ahead
  for (const other of chase.vehicles) {
    if (other.id === v.id || !other.alive || other.kind !== 'civilian_traffic') continue;
    const dzAhead = v.position.z - other.position.z;
    if (dzAhead > 1.0 && dzAhead < 24.0 && Math.abs(other.position.x - v.position.x) < 3.1) {
      const roadCx = getHighwayCenterX(other.position.z);
      targetX = other.position.x >= roadCx ? other.position.x - 4.8 : other.position.x + 4.8;
      break;
    }
  }

  const dx = targetX - v.position.x;
  const dz = targetZ - v.position.z;
  const desiredYaw = yawFromDelta(dx, dz);
  const diff = angleDiff(v.yaw, desiredYaw);
  const turn = Math.max(-1, Math.min(1, diff * 2.1));
  v.steerAngle = turn * 0.52;
  v.boosting = false;
  v.drifting = Math.abs(diff) > 0.45 && v.speed > 14;

  // When an Enforcer player is chasing an AI Rat Getaway Car, drive briskly for an exciting pursuit!
  const spikeMult = v.spikePenaltyTimer > 0 ? 0.62 : 1.0;
  const empMult = chase.empShockTimer > 0 ? 0.68 : 1.0;
  const straightSpeed = evasiveChase ? 32.0 : 22.5;
  const cornerSpeed = evasiveChase ? 21.0 : 14.5;
  const baseTargetSpeed = Math.abs(diff) > 0.65 ? cornerSpeed : straightSpeed;
  const targetSpeed = baseTargetSpeed * spikeMult * empMult;
  if (v.speed < targetSpeed) {
    v.speed = Math.min(targetSpeed, v.speed + VAN_ACCEL * 0.78 * dt);
  } else {
    v.speed = Math.max(targetSpeed, v.speed - VAN_BRAKE * 0.65 * dt);
  }

  v.yaw += turn * VAN_TURN_RATE * Math.min(1, Math.max(0.35, Math.abs(v.speed) / 4.0)) * dt;
  const gr = computeGearAndRpm(Math.abs(v.speed));
  v.gear = gr.gear;
  v.rpm = gr.rpm;
  v.bodyRoll += (-turn * 0.07 - v.bodyRoll) * Math.min(1, dt * 8);

  const fwd = forwardFromYawPitch(v.yaw, 0);
  advanceVehicleVelocityWithCollision(v, fwd.x * v.speed, fwd.z * v.speed, colliders, dt);
}

function stepInterceptorAI(
  v: VehicleState,
  targetVan: VehicleState,
  allVehicles: VehicleState[],
  colliders: AABB[],
  dt: number,
  index: number,
  tick: number,
  runDist: number
): void {
  const vanFwd = forwardFromYawPitch(targetVan.yaw, 0);
  const vanRight = rightFromYaw(targetVan.yaw);
  const side = index % 2 === 0 ? -1 : 1;

  // Breakout staging: cruise northbound ahead of the exit ramp until player leaves the bay
  if (runDist < BREAKOUT_GRACE_DIST) {
    const stageTargetX = side < 0 ? -10.5 : 12.5;
    const stageTargetZ = Math.min(v.position.z - 18, targetVan.position.z - 26);
    const dx = stageTargetX - v.position.x;
    const dz = stageTargetZ - v.position.z;
    const desiredYaw = yawFromDelta(dx, dz);
    const diff = angleDiff(v.yaw, desiredYaw);
    const turn = Math.max(-1, Math.min(1, diff * 1.8));
    v.steerAngle = turn * 0.45;
    v.boosting = false;
    v.drifting = false;
    const stageSpeed = 14.5 + (index % 2) * 2.0;
    if (v.speed < stageSpeed) v.speed = Math.min(stageSpeed, v.speed + INTERCEPTOR_ACCEL * 0.7 * dt);
    else v.speed = Math.max(stageSpeed, v.speed - VAN_BRAKE * 0.4 * dt);
    v.yaw += turn * INTERCEPTOR_TURN_RATE * 0.8 * Math.min(1, Math.abs(v.speed) / 3.5) * dt;
    const newFwd = forwardFromYawPitch(v.yaw, 0);
    advanceVehicleVelocityWithCollision(v, newFwd.x * v.speed, newFwd.z * v.speed, colliders, dt);
    return;
  }

  const relX = v.position.x - targetVan.position.x;
  const relZ = v.position.z - targetVan.position.z;
  const alongFwd = relX * vanFwd.x + relZ * vanFwd.z;
  const distToVan = Math.hypot(relX, relZ);

  // Side-by-side PIT / Flank / Rolling Roadblock target selection
  const pitWave = Math.sin(tick * 0.032 + index * 2.1);
  let fwdTarget: number;
  let latTarget: number;
  let desiredSpeed: number;

  const rubberBandBoost = distToVan > 46 ? 1.28 : distToVan > 24 ? 1.14 : 1.0;
  v.boosting = distToVan > 36;

  if (alongFwd > -10.0 && alongFwd < 7.5 && distToVan < 24.0) {
    // Phase B: Side-by-side Flank & periodic PIT nudge into van's rear quarter!
    const executePit = pitWave > 0.35 && Math.abs(targetVan.speed) > 10.0;
    fwdTarget = executePit ? -1.6 : 0.6;
    latTarget = executePit ? side * 1.65 : side * 3.85;
    desiredSpeed = Math.max(16.0, Math.abs(targetVan.speed) + (executePit ? 3.8 : 2.6));
  } else if (alongFwd >= 7.5 && distToVan < 38.0) {
    // Phase C: Rolling roadblock / flank weave ahead of the van
    fwdTarget = 10.0;
    latTarget = side * 2.5;
    desiredSpeed = Math.max(14.5, Math.abs(targetVan.speed) * 0.92);
  } else {
    // Phase A: Aggressive rubber-band catch-up into flank lane
    const leadDist = Math.min(14.0, Math.abs(targetVan.speed) * 0.42);
    fwdTarget = leadDist - 3.0;
    latTarget = side * 3.9;
    desiredSpeed = INTERCEPTOR_MAX_SPEED * rubberBandBoost;
  }

  const aimX = Math.max(
    -20.0,
    Math.min(20.0, targetVan.position.x + vanFwd.x * fwdTarget + vanRight.x * latTarget)
  );
  const aimZ = targetVan.position.z + vanFwd.z * fwdTarget + vanRight.z * latTarget;

  let dx = aimX - v.position.x;
  let dz = aimZ - v.position.z;

  // Apply interceptor-to-interceptor separation BEFORE computing desiredYaw so cruisers flank cleanly
  for (const other of allVehicles) {
    if (other.id === v.id || !other.alive || other.kind !== 'interceptor') continue;
    const ox = v.position.x - other.position.x;
    const oz = v.position.z - other.position.z;
    const od = Math.hypot(ox, oz);
    if (od < 5.5 && od > 0.01) {
      const repulse = ((5.5 - od) / 5.5) * 9.0;
      dx += (ox / od) * repulse;
      dz += (oz / od) * repulse;
    }
  }

  const fwd = forwardFromYawPitch(v.yaw, 0);
  const probeOrigin: Vec3 = { x: v.position.x, y: 1.0, z: v.position.z };
  let blockedFront = false;
  for (const c of colliders) {
    const t = raycastAABB(probeOrigin, fwd, c, 12.5);
    if (t !== null) {
      blockedFront = true;
      break;
    }
  }

  let desiredYaw = yawFromDelta(dx, dz);
  if (blockedFront) {
    const leftDir = forwardFromYawPitch(v.yaw + 0.58, 0);
    const rightDir = forwardFromYawPitch(v.yaw - 0.58, 0);
    let leftHit = 16;
    let rightHit = 16;
    for (const c of colliders) {
      const tl = raycastAABB(probeOrigin, leftDir, c, 16);
      const tr = raycastAABB(probeOrigin, rightDir, c, 16);
      if (tl !== null && tl < leftHit) leftHit = tl;
      if (tr !== null && tr < rightHit) rightHit = tr;
    }
    desiredYaw = v.yaw + (leftHit >= rightHit ? 0.92 : -0.92);
  }

  const diff = angleDiff(v.yaw, desiredYaw);
  const turn = Math.max(-1, Math.min(1, diff * 2.2));
  v.steerAngle = turn * 0.55;
  v.drifting = Math.abs(diff) > 0.42 && v.speed > 16;

  const targetSpeed = blockedFront ? Math.min(desiredSpeed, 15.0) : desiredSpeed;

  if (v.speed < targetSpeed) {
    v.speed = Math.min(targetSpeed, v.speed + INTERCEPTOR_ACCEL * rubberBandBoost * dt);
  } else {
    v.speed = Math.max(targetSpeed, v.speed - VAN_BRAKE * 0.7 * dt);
  }

  v.yaw += turn * INTERCEPTOR_TURN_RATE * Math.min(1, Math.abs(v.speed) / 3.5) * dt;
  v.bodyRoll += (-turn * 0.08 - v.bodyRoll) * Math.min(1, dt * 8);
  const gr = computeGearAndRpm(Math.abs(v.speed));
  v.gear = gr.gear;
  v.rpm = gr.rpm;
  const newFwd = forwardFromYawPitch(v.yaw, 0);
  advanceVehicleVelocityWithCollision(v, newFwd.x * v.speed, newFwd.z * v.speed, colliders, dt);
}

function stepCivilianTraffic(
  chase: ChaseState,
  van: VehicleState,
  colliders: AABB[],
  dt: number,
  rand: () => number
): boolean {
  let nearMissTriggered = false;
  for (const car of chase.vehicles) {
    if (car.kind !== 'civilian_traffic') continue;
    if (!car.alive) {
      car.speed *= Math.pow(0.1, dt);
      car.position.z -= car.speed * dt;
      continue;
    }

    const carNum = parseInt(car.id.replace('veh_civ_', ''), 10) || 1;
    let cruise = 12.5 + (carNum % 4) * 2.2;

    const aheadRoadblockFar = trafficLaneBlocked(
      car.position.x,
      car.position.z - 34,
      car.position.z - 1.0,
      colliders,
      TRAFFIC_SAFE_HALF_W
    );
    const aheadRoadblockNear = trafficLaneBlocked(
      car.position.x,
      car.position.z - 10.5,
      car.position.z - 0.5,
      colliders,
      TRAFFIC_CAR_HALF_W + 0.35
    );

    let vehicleAheadX: number | null = null;
    let vehicleAheadSpeed = cruise;
    for (const other of chase.vehicles) {
      if (other.id === car.id || !other.alive) continue;
      if (
        Math.abs(other.position.x - car.position.x) < 2.6 &&
        other.position.z < car.position.z &&
        car.position.z - other.position.z < 14.0
      ) {
        vehicleAheadX = other.position.x;
        vehicleAheadSpeed = Math.min(vehicleAheadSpeed, Math.abs(other.speed));
      }
    }

    let latVel = 0;
    if (aheadRoadblockFar || vehicleAheadX !== null) {
      const targetX = pickClearTrafficLane(
        car.position.x,
        car.position.z,
        colliders,
        36,
        vehicleAheadX
      );
      const dx = targetX - car.position.x;
      if (Math.abs(dx) > 0.08) {
        latVel = Math.max(-9.5, Math.min(9.5, dx * 3.6));
      }
      if (aheadRoadblockNear) {
        // Slow down briefly while sliding around an immediate barrier so it never wedges
        cruise = Math.abs(dx) > 0.4 ? 3.5 : 0;
      } else if (vehicleAheadX !== null) {
        cruise = Math.max(6.5, vehicleAheadSpeed - 0.5);
      } else {
        cruise *= 0.85;
      }
    }

    if (car.speed < cruise) car.speed = Math.min(cruise, car.speed + 7.5 * dt);
    else car.speed = Math.max(cruise, car.speed - 18.0 * dt);

    // Advance with curved highway lane follow + collider push-out so traffic NEVER wedges
    const roadSlopeX =
      (getHighwayCenterX(car.position.z - car.speed * dt) - getHighwayCenterX(car.position.z)) /
      Math.max(0.001, dt);
    const totalLatVel = latVel + roadSlopeX;
    advanceVehicleVelocityWithCollision(car, totalLatVel, -car.speed, colliders, dt);

    // Smooth visual lane-change + curve-following yaw
    const targetYaw = Math.max(-0.4, Math.min(0.4, Math.atan2(-totalLatVel, Math.max(4.0, car.speed))));
    car.yaw += (targetYaw - car.yaw) * Math.min(1, dt * 8);

    // High-speed NEAR MISS detection (van blasts past commuter within 4.2m without crashing!)
    if (car.fireCooldown <= 0 && Math.abs(van.speed) > 16.0) {
      const d = Math.hypot(van.position.x - car.position.x, van.position.z - car.position.z);
      if (d < 4.2 && d > 2.25) {
        car.fireCooldown = 4.0; // reuse cooldown so each pass counts once
        nearMissTriggered = true;
      }
    }

    // Wrap passed traffic cars ahead down the 850m curved interstate
    if (car.position.z > van.position.z + 55 && van.position.z > -700) {
      const laneOffset = TRAFFIC_LANES[Math.floor(rand() * TRAFFIC_LANES.length)];
      const nz = van.position.z - 150 - rand() * 55;
      car.position.z = nz;
      car.position.x = pickClearTrafficLane(getHighwayCenterX(nz) + laneOffset, nz, colliders, 38);
      car.yaw = getHighwayTangentYaw(nz);
      car.speed = 12.5 + rand() * 5;
      car.alive = true;
      car.health = car.maxHealth;
    }
  }
  return nearMissTriggered;
}

function advanceVehicleVelocityWithCollision(
  v: VehicleState,
  vx: number,
  vz: number,
  colliders: AABB[],
  dt: number
): void {
  let nx = v.position.x + vx * dt;
  let nz = v.position.z + vz * dt;
  const r = v.width * 0.56;

  let hitWall = false;
  let pushNormX = 0;
  let pushNormZ = 0;
  for (let iter = 0; iter < 2; iter++) {
    for (const box of colliders) {
      const cx = Math.max(box.minX, Math.min(nx, box.maxX));
      const cz = Math.max(box.minZ, Math.min(nz, box.maxZ));
      const dx = nx - cx;
      const dz = nz - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < r * r) {
        hitWall = true;
        if (dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const invX = dx / d;
          const invZ = dz / d;
          nx += invX * (r - d);
          nz += invZ * (r - d);
          pushNormX += invX;
          pushNormZ += invZ;
        } else {
          nz -= r;
          pushNormZ -= 1;
        }
      }
    }
  }

  // Smooth curved Wall-Ride Guardrails along getHighwayCenterX(nz) ± HIGHWAY_HALF_WIDTH (retains 90% speed, zero dead-stops!)
  if (nz < -22.0) {
    const roadCx = getHighwayCenterX(nz);
    const minRailX = roadCx - (HIGHWAY_HALF_WIDTH - r);
    const maxRailX = roadCx + (HIGHWAY_HALF_WIDTH - r);
    if (nx < minRailX) {
      nx = minRailX;
      hitWall = true;
      pushNormX += 1;
    } else if (nx > maxRailX) {
      nx = maxRailX;
      hitWall = true;
      pushNormX -= 1;
    }
  }
  if (nz < -862.0) {
    nz = -862.0;
    hitWall = true;
    pushNormZ += 1;
  }

  if (hitWall) {
    // Smooth rail-glide deflection: strip only the velocity pushing INTO the barrier, retaining 90%+ forward speed!
    const nLen = Math.hypot(pushNormX, pushNormZ);
    if (nLen > 1e-4) {
      const ux = pushNormX / nLen;
      const uz = pushNormZ / nLen;
      const intoWall = vx * ux + vz * uz;
      if (intoWall < 0) {
        vx -= ux * intoWall;
        vz -= uz * intoWall;
      }
    }
    v.speed *= 0.94;
    v.lateralSpeed *= 0.25;
    v.velocity.x = vx * 0.94;
    v.velocity.z = vz * 0.94;
  } else {
    v.velocity.x = (nx - v.position.x) / dt;
    v.velocity.z = (nz - v.position.z) / dt;
  }

  v.position.x = nx;
  v.position.z = nz;
}

function resolveVehicleCollisions(
  vehicles: VehicleState[],
  van: VehicleState,
  playerVeh: VehicleState = van
): { rammed: boolean; pitNudge: boolean; takedownLabel: string | null; takedownTarget: Vec3 | null } {
  let rammed = false;
  let pitNudge = false;
  let takedownLabel: string | null = null;
  let takedownTarget: Vec3 | null = null;
  const vanRight = rightFromYaw(van.yaw);
  const playerIsInterceptor = playerVeh.kind === 'interceptor';

  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const a = vehicles[i];
      const b = vehicles[j];
      // Airborne vehicles clear ground traffic cleanly!
      if (Math.abs((a.jumpY ?? 0) - (b.jumpY ?? 0)) > 1.35) continue;
      const minD = (a.width + b.width) * 0.6;
      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      const d = Math.hypot(dx, dz);
      if (d < minD && d > 1e-4) {
        const involvesPlayer = a.id === playerVeh.id || b.id === playerVeh.id;
        if (involvesPlayer) {
          rammed = true;
        }
        // Soft, weighted separation so grazing traffic nudges cleanly instead of pinballing the player across lanes
        const totalPush = (minD - d) * 0.38;
        const nx = dx / d;
        const nz = dz / d;
        const aWeight = a.id === playerVeh.id ? 0.32 : b.id === playerVeh.id ? 0.68 : 0.5;
        const bWeight = 1 - aWeight;
        a.position.x -= nx * totalPush * aWeight;
        a.position.z -= nz * totalPush * aWeight;
        b.position.x += nx * totalPush * bWeight;
        b.position.z += nz * totalPush * bWeight;

        // High-speed Ram Takedown: Getaway Car slamming Interceptor OR Enforcer Player slamming Getaway Car!
        const impactSpeed = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.z - b.velocity.z);
        if (playerIsInterceptor && ((a.id === playerVeh.id && b.id === van.id) || (b.id === playerVeh.id && a.id === van.id))) {
          if (playerVeh.boosting || impactSpeed > 11.0) {
            const ramDmg = playerVeh.boosting ? 55 : 30;
            van.health = Math.max(0, van.health - ramDmg);
            van.hitFlashTimer = 0.2;
            van.speed *= 0.82;
            if (van.health <= 0) {
              van.alive = false;
              takedownLabel = van.label;
              takedownTarget = { x: van.position.x, y: 1.25, z: van.position.z };
            }
          }
        } else if (a.id === van.id && b.kind === 'interceptor' && b.alive) {
          if (van.boosting || impactSpeed > 13.5) {
            const ramDmg = van.boosting ? 80 : 45;
            b.health = Math.max(0, b.health - ramDmg);
            b.hitFlashTimer = 0.2;
            if (b.health <= 0) {
              b.alive = false;
              b.sirenOn = false;
              takedownLabel = b.label;
              takedownTarget = { x: b.position.x, y: 1.25, z: b.position.z };
            }
          } else if (Math.abs(van.speed) > 10.0) {
            // Smooth counter-steerable side PIT nudge (never violent spinout)
            const latDir = -(nx * vanRight.x + nz * vanRight.z);
            const kick = Math.sign(latDir || 1) * 1.45;
            const nextLat = Math.max(-3.8, Math.min(3.8, van.lateralSpeed + kick));
            const applied = nextLat - van.lateralSpeed;
            van.lateralSpeed = nextLat;
            van.velocity.x += vanRight.x * applied;
            van.velocity.z += vanRight.z * applied;
            pitNudge = true;
          }
        } else if (b.id === van.id && a.kind === 'interceptor' && a.alive) {
          if (van.boosting || impactSpeed > 13.5) {
            const ramDmg = van.boosting ? 80 : 45;
            a.health = Math.max(0, a.health - ramDmg);
            a.hitFlashTimer = 0.2;
            if (a.health <= 0) {
              a.alive = false;
              a.sirenOn = false;
              takedownLabel = a.label;
              takedownTarget = { x: a.position.x, y: 1.25, z: a.position.z };
            }
          } else if (Math.abs(van.speed) > 10.0) {
            const latDir = nx * vanRight.x + nz * vanRight.z;
            const kick = Math.sign(latDir || 1) * 1.45;
            const nextLat = Math.max(-3.8, Math.min(3.8, van.lateralSpeed + kick));
            const applied = nextLat - van.lateralSpeed;
            van.lateralSpeed = nextLat;
            van.velocity.x += vanRight.x * applied;
            van.velocity.z += vanRight.z * applied;
            pitNudge = true;
          }
        }

        // Preserve smooth forward momentum on glancing contact
        a.speed *= a.id === van.id && van.boosting ? 0.96 : 0.92;
        b.speed *= b.id === van.id && van.boosting ? 0.96 : 0.92;
      }
    }
  }
  return { rammed, pitNudge, takedownLabel, takedownTarget };
}

function raycastVehicleShot(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  shooterVehicleId: string,
  colliders: AABB[],
  vehicles: VehicleState[]
): { end: Vec3; hitVehicle: VehicleState | null } {
  let closest = maxDist;
  let hitVehicle: VehicleState | null = null;

  for (const c of colliders) {
    const t = raycastAABB(origin, dir, c, closest);
    if (t !== null && t < closest) closest = t;
  }

  for (const v of vehicles) {
    if (v.id === shooterVehicleId) continue;
    const half = Math.max(v.width, v.length) * 0.45;
    const box: AABB = {
      id: v.id,
      minX: v.position.x - half,
      maxX: v.position.x + half,
      minY: 0.1,
      maxY: 2.0,
      minZ: v.position.z - half,
      maxZ: v.position.z + half,
      kind: 'van',
      blocksSight: true,
      blocksMovement: true,
    };
    const t = raycastAABB(origin, dir, box, closest);
    if (t !== null && t < closest) {
      closest = t;
      hitVehicle = v;
    }
  }

  return {
    end: {
      x: origin.x + dir.x * closest,
      y: origin.y + dir.y * closest,
      z: origin.z + dir.z * closest,
    },
    hitVehicle,
  };
}
