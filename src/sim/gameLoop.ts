import {
  assignStackUpOrder,
  executeGoCodeForFaction,
  notifyAIOfSound,
  skillTierFromRating,
  updateUnitAI,
} from './ai';
import {
  findVaultableCoverAhead,
  forwardFromYawPitch,
  getDoorInteractionAABB,
  getUnitEyePos,
  hasLineOfSight,
  raycastAABB,
  raycastAimedSoftWall,
  raycastHitscan,
  resolveCircleWorldCollision,
  rightFromYaw,
} from './collision';
import { CQB_MAP } from './mapData';
import { assembleModularMap } from './modularMap';
import { MoralStandingComponent } from './moralStanding';
import { NavGrid } from './pathfinding';
import { getScenario } from './scenarios';
import { TournamentManager } from './tournament';
import {
  activateGetawayChase,
  createInitialChaseState,
  stepGetawayChase,
} from './vehicles';
import { getWeapon, type WeaponId } from './weapons';
import type {
  AABB,
  ActiveBullet,
  AITrait,
  AttachmentKind,
  AudioEvent,
  BombState,
  BreakerBoxState,
  C4ChargeEvent,
  CaptainOrder,
  ChaseState,
  DamageNumberEvent,
  DoorState,
  Faction,
  FinalKillReplay,
  FlashbangEvent,
  GetawayEventPayload,
  HostageStats,
  InputIntent,
  KillFeedEntry,
  KothState,
  LaserTripwireState,
  MapData,
  MatchPhase,
  MatchSnapshot,
  ObjectiveState,
  ProjectileEvent,
  ReconState,
  RosterByTeam,
  RoundSummary,
  ScenarioConfig,
  ScenarioId,
  SecurityCameraState,
  ShatterEvent,
  SmokeGrenadeEvent,
  SquadState,
  TacticalPing,
  TeamCaptains,
  TeamRosterEntry,
  UnitState,
  Vec2,
  Vec3,
  WeaponAttachments,
} from './types';

export const FIXED_DT = 1 / 60;
const PLAYER_WALK_SPEED = 4.35;
const PLAYER_SPRINT_SPEED = 6.15;
const PLAYER_CROUCH_SPEED = 2.55;
const REINFORCEMENT_DELAY = 12.0;  // Seconds after Alarm trips before exterior wave spawns

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Headless deterministic simulation engine (ZERO Three.js imports).
 * Runs on fixed 60 Hz steps and exposes clean MatchSnapshots so a Node.js
 * WebSocket authoritative server can wrap this exact class with minimal refactoring.
 */
export class TacticalSimulation {
  public map: MapData = CQB_MAP;
  public navGrid: NavGrid;
  public readonly moralStanding: MoralStandingComponent;
  public readonly tournament: TournamentManager;

  private tick = 0;
  private timeSeconds = 0;
  private phase: MatchPhase = 'planning';
  private planningTimer = 60;
  private readyPlayerIds: string[] = [];
  private humanPlayerIds: string[] = ['u_p_0'];
  private captainOrders: CaptainOrder[] = [];
  private captains: TeamCaptains = { order: null, outlaw: null };
  private roundTimeRemaining = 240;
  private roundOver = false;
  private winnerFaction: Faction | null = null;
  private winReason = '';

  private scenario: ScenarioConfig;
  private playerFaction: Faction = 'outlaw';
  private commanderId = 'u_p_0';
  private selectedUnitIds: string[] = [];

  private units: UnitState[] = [];
  private squads: SquadState[] = [];
  private doors: DoorState[] = [];
  private activeColliders: AABB[] = [];
  private objective!: ObjectiveState;
  private chase!: ChaseState;

  private recentProjectiles: ProjectileEvent[] = [];
  private activeBullets: ActiveBullet[] = [];
  private recentAudio: AudioEvent[] = [];
  private recentDamage: DamageNumberEvent[] = [];
  private killFeed: KillFeedEntry[] = [];
  private getawayEvent: GetawayEventPayload | null = null;
  private onGetawayCallbacks: Array<(payload: GetawayEventPayload) => void> = [];

  private goCodeActiveCount = 0;
  private goCodePulseTimer = 0;
  private contextualPrompt: string | null = null;
  private aimedDoorId: string | null = null;
  private aimedDoorLabel: string | null = null;
  private aimedDoorDist: number | null = null;
  private aimedPoint: Vec2 | null = null;
  private aimedSoftWallId: string | null = null;
  private blackoutTimer = 0;
  private spectatorCooldown = 0;
  private spectatorSpotlightOverride: Vec2 | null = null;
  private spectatorSpotlightTimer = 0;
  private normiesEscaped = 0;
  private normieCasualties = 0;
  private securedNormieIds = new Set<string>();
  private flashbangs: FlashbangEvent[] = [];
  private smokes: SmokeGrenadeEvent[] = [];
  private c4Events: C4ChargeEvent[] = [];
  private shatterEvents: ShatterEvent[] = [];
  private bombState: BombState | null = null;
  private bombBeepAccum = 0;
  private kothState: KothState | null = null;
  private roundSummary: RoundSummary | null = null;
  private readonly roundDamageByUnit = new Map<string, number>();
  private readonly roundHitsByUnit = new Map<string, { hits: number; headshots: number }>();
  private readonly unitKillTimestamps = new Map<string, number[]>();
  private roundCashEarned = 0;
  private securityCameras: SecurityCameraState[] = [];
  private laserTripwires: LaserTripwireState[] = [];
  private breakerBox: BreakerBoxState | null = null;
  private playerLastHurtTime = -999;
  private doubleOrNothingStreak = 0;
  private playerCash = 1600; // Starting CS economy bank so players can buy immediately or save for AWP!
  private ownedWeapons: WeaponId[] = ['pistol', 'carbine'];
  private equippedWeaponId: WeaponId = 'carbine';
  private playerAttachments: WeaponAttachments = {
    suppressor: false,
    extendedMag: false,
    flashlight: false,
  };
  private unlockedAttachments: AttachmentKind[] = [];
  private pings: TacticalPing[] = [];
  private reconState: ReconState = {
    active: false,
    mode: 'drone',
    dronePos: { x: 0, y: 0.25, z: 14 },
    droneYaw: 0,
    activeCamIdx: 0,
    taggedUnitIds: [],
  };
  private finalKillReplay: FinalKillReplay | null = null;
  private lastCombatKill: {
    shooterPos: Vec3;
    targetPos: Vec3;
    shooterCallsign: string;
    targetCallsign: string;
    weaponName: string;
    headshot: boolean;
  } | null = null;
  private alarmBeepAccum = 0;
  private playerHitMarker = { active: false, killed: false, headshot: false, timer: 0 };
  private lastDamageFrom: Vec2 | null = null;
  private lastDamageTick = -999;
  private lastHitKind: 'armor' | 'flesh' | 'head' | 'kill' | null = null;
  private lastHitTick = -999;
  private teamSwapNonce = 0;
  private getawayTransitionTimer = 0;
  private entrySlowMoTimer = 0;
  private killSpeedTimer = 0;

  private eventCounter = 0;
  private rand: () => number;
  // Persistent per-AI callsign skill rating (0..100) & Nemesis traits evolving across rounds
  private readonly aiSkillMemory = new Map<string, number>();
  private readonly aiTraitMemory = new Map<string, AITrait>();

  constructor(initialScenarioId: ScenarioId = 'heist_extract', seed = 19980821) {
    this.navGrid = new NavGrid(this.map);
    this.moralStanding = new MoralStandingComponent(0); // Everyone starts as Normie (0)
    this.tournament = new TournamentManager(initialScenarioId);
    this.scenario = getScenario(initialScenarioId);
    this.playerFaction = this.scenario.attackerFactionDefault;
    this.rand = createSeededRng(seed);
    this.resetRound(initialScenarioId, this.playerFaction);
  }

  /**
   * Event hook stub for M2 Hot Pursuit transition when extraction completes.
   */
  public onGetawayTriggered(cb: (payload: GetawayEventPayload) => void): void {
    this.onGetawayCallbacks.push(cb);
  }

  public setMap(nextMap: MapData): void {
    this.map = nextMap;
    this.navGrid = new NavGrid(this.map);
  }

  public loadMapSeed(seed: number): MapData {
    const nextMap = assembleModularMap(seed);
    this.setMap(nextMap);
    this.resetRound(this.scenario.id, this.playerFaction);
    return nextMap;
  }

  public resetRound(
    scenarioId: ScenarioId = this.scenario.id,
    factionOverride?: Faction
  ): void {
    this.scenario = getScenario(scenarioId);
    if (factionOverride) {
      if (factionOverride !== this.playerFaction) {
        this.teamSwapNonce++;
      }
      this.playerFaction = factionOverride;
    }

    this.tick = 0;
    this.timeSeconds = 0;
    const hotStartPhase =
      this.scenario.id === 'hot_pursuit' || this.scenario.id === 'convoy_ambush';
    this.phase = hotStartPhase ? 'live' : 'planning';
    this.planningTimer = hotStartPhase ? 0 : 60;
    this.readyPlayerIds = [];
    this.captainOrders = [];
    this.roundTimeRemaining = this.scenario.roundTimeSeconds;
    this.roundOver = false;
    this.winnerFaction = null;
    this.winReason = '';
    this.recentProjectiles = [];
    this.activeBullets = [];
    this.recentAudio = [];
    this.recentDamage = [];
    this.killFeed = [];
    this.getawayEvent = null;
    this.goCodeActiveCount = 0;
    this.goCodePulseTimer = 0;
    this.aimedDoorId = null;
    this.aimedDoorLabel = null;
    this.aimedDoorDist = null;
    this.aimedPoint = null;
    this.aimedSoftWallId = null;
    this.blackoutTimer = 0;
    this.spectatorCooldown = 0;
    this.spectatorSpotlightOverride = null;
    this.spectatorSpotlightTimer = 0;
    this.normiesEscaped = 0;
    this.normieCasualties = 0;
    this.securedNormieIds.clear();
    this.flashbangs = [];
    this.smokes = [];
    this.c4Events = [];
    this.shatterEvents = [];
    this.pings = [];
    this.finalKillReplay = null;
    this.lastCombatKill = null;
    this.bombBeepAccum = 0;
    this.roundSummary = null;
    this.roundDamageByUnit.clear();
    this.roundHitsByUnit.clear();
    this.unitKillTimestamps.clear();
    this.roundCashEarned = 0;
    this.alarmBeepAccum = 0;

    // Clone colliders first so dynamic defenses, doors, and spawns sanitize against live geometry
    this.activeColliders = this.map.colliders.map((c) => ({ ...c, breached: false }));
    this.navGrid.rebake(this.activeColliders);

    // Build doors from map single source of truth & sanitize stack/breach anchors clear of walls
    const sanitizeAnchor = (pt: Vec2): Vec2 =>
      resolveCircleWorldCollision(pt, 0.44, this.activeColliders, []);
    this.doors = this.map.doors.map((d) => ({
      ...d,
      stackAnchors: {
        sideA: [sanitizeAnchor(d.stackAnchors.sideA[0]), sanitizeAnchor(d.stackAnchors.sideA[1])],
        sideB: [sanitizeAnchor(d.stackAnchors.sideB[0]), sanitizeAnchor(d.stackAnchors.sideB[1])],
        breachInsideA: [
          sanitizeAnchor(d.stackAnchors.breachInsideA[0]),
          sanitizeAnchor(d.stackAnchors.breachInsideA[1]),
        ],
        breachInsideB: [
          sanitizeAnchor(d.stackAnchors.breachInsideB[0]),
          sanitizeAnchor(d.stackAnchors.breachInsideB[1]),
        ],
      },
      isOpen: false,
      openFraction: 0,
      breached: false,
    }));

    // Derive Enforcer Building Defenses dynamically per map (never clips inside walls across all 25 maps!)
    const fp = this.map.buildingFootprint;
    const midX = (fp.minX + fp.maxX) * 0.5;
    const midZ = (fp.minZ + fp.maxZ) * 0.5;
    const objX = this.map.objectiveSpawn.x;
    const objZ = this.map.objectiveSpawn.z;

    const cam1Pt = resolveCircleWorldCollision(
      { x: midX + (fp.maxX - fp.minX) * 0.16, z: midZ + (fp.maxZ - fp.minZ) * 0.2 },
      0.55,
      this.activeColliders,
      []
    );
    const cam2Pt = resolveCircleWorldCollision(
      { x: objX + (midX - objX) * 0.38, z: objZ + (midZ - objZ) * 0.38 },
      0.55,
      this.activeColliders,
      []
    );
    const cam1Yaw = Math.atan2(-(midX - cam1Pt.x), -(fp.maxZ - cam1Pt.z));
    const cam2Yaw = Math.atan2(-(objX - cam2Pt.x), -(objZ - cam2Pt.z));

    this.securityCameras = [
      {
        id: 'cam_lobby',
        position: { x: cam1Pt.x, y: 2.85, z: cam1Pt.z },
        yaw: cam1Yaw,
        sweepCenter: cam1Yaw,
        sweepRange: 0.65,
        alertProgress: 0,
        detectProgress: 0,
        alive: true,
      },
      {
        id: 'cam_vault_hall',
        position: { x: cam2Pt.x, y: 2.85, z: cam2Pt.z },
        yaw: cam2Yaw,
        sweepCenter: cam2Yaw,
        sweepRange: 0.7,
        alertProgress: 0,
        detectProgress: 0,
        alive: true,
      },
    ];

    // Place Laser Tripwires cleanly across up to 2 interior doorways at 0.95m height (crouch/slide under!)
    const interiorDoors = this.doors.filter((d) => !d.isExterior);
    const chosenLaserDoors = interiorDoors.slice(0, 2);
    this.laserTripwires = chosenLaserDoors.map((d, idx) => {
      const halfSpan = Math.max(0.65, d.width * 0.45);
      const start: Vec2 =
        d.axis === 'horizontal'
          ? { x: d.centerPos.x - halfSpan, z: d.centerPos.z }
          : { x: d.centerPos.x, z: d.centerPos.z - halfSpan };
      const end: Vec2 =
        d.axis === 'horizontal'
          ? { x: d.centerPos.x + halfSpan, z: d.centerPos.z }
          : { x: d.centerPos.x, z: d.centerPos.z + halfSpan };
      return {
        id: idx === 0 ? 'laser_hall_arch' : 'laser_vault_approach',
        start,
        end,
        y: 0.95,
        active: true,
        tripped: false,
      };
    });

    // Place interactive Security Breaker Box cleanly in the Security Office / side hall
    const breakerPt = resolveCircleWorldCollision(
      { x: midX + (fp.maxX - fp.minX) * 0.22, z: midZ + (fp.maxZ - fp.minZ) * 0.18 },
      0.55,
      this.activeColliders,
      []
    );
    this.breakerBox = {
      position: { x: breakerPt.x, y: 1.35, z: breakerPt.z },
      disabled: false,
      cooldown: 0,
    };

    this.playerHitMarker = { active: false, killed: false, headshot: false, timer: 0 };
    this.lastDamageFrom = null;
    this.lastDamageTick = -999;
    this.playerLastHurtTime = -999;
    this.lastHitKind = null;
    this.lastHitTick = -999;
    this.getawayTransitionTimer = 0;
    this.entrySlowMoTimer = 0;
    this.killSpeedTimer = 0;
    this.rand = createSeededRng(19980821 + this.tournament.getState().roundNumber * 7919);

    // Build objective state
    const hotStart =
      this.scenario.id === 'hot_pursuit' || this.scenario.id === 'convoy_ambush';
    this.objective = {
      type: this.scenario.objectiveType,
      position: { ...this.map.objectiveSpawn },
      carrierId: null,
      extracted: false,
      alarmTriggered: hotStart,
      alarmElapsed: 0,
      heatLevel: hotStart ? 2 : 0,
      reinforcementCountdown: hotStart ? 6.0 : 0,
      reinforcementsSpawned: false,
    };

    this.bombState =
      this.scenario.objectiveType === 'bomb_defusal'
        ? {
            planted: false,
            timer: 35,
            maxTimer: 35,
            defused: false,
            exploded: false,
            sitePos: { ...this.map.objectiveSpawn },
            planterId: null,
          }
        : null;

    this.kothState =
      this.scenario.objectiveType === 'king_of_vault'
        ? {
            orderScore: 0,
            outlawScore: 0,
            holder: null,
            zoneCenter: { x: this.map.objectiveSpawn.x, z: this.map.objectiveSpawn.z },
            radius: 4.5,
          }
        : null;

    const isConvoyMode = this.scenario.id === 'convoy_ambush';
    const chaseEscaperFaction: Faction = isConvoyMode ? 'order' : 'outlaw';
    this.chase = createInitialChaseState(
      this.map,
      hotStart,
      chaseEscaperFaction,
      this.playerFaction,
      isConvoyMode
    );

    // Spawn squads dynamically according to tournament's squadsPerFaction
    const squadsPerFaction = this.tournament.getSquadsPerFaction();
    const attackerFaction: Faction =
      this.scenario.id === 'hostage_rescue' || this.scenario.id === 'vip_escort'
        ? 'order'
        : 'outlaw';
    const defenderFaction: Faction = attackerFaction === 'order' ? 'outlaw' : 'order';

    this.units = [];
    this.squads = [];

    const attackerSquadNames =
      attackerFaction === 'order'
        ? ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT']
        : ['VIPER', 'COBRA', 'JACKAL', 'HYDRA', 'KRAIT', 'MAMBA'];
    const defenderSquadNames =
      defenderFaction === 'order'
        ? ['SENTINEL', 'WARDEN', 'AEGIS', 'PALADIN', 'VANGUARD', 'BASTION']
        : ['SYNDICATE', 'IRON', 'FANG', 'RAVEN', 'SCORPION', 'WRAITH'];

    // Spawn Attacking Squads
    let spawnCursor = 0;
    for (let s = 0; s < squadsPerFaction; s++) {
      const sqId = `sq_atk_${s}`;
      const sqName = attackerSquadNames[s] ?? `ATK-${s + 1}`;
      const memberIds: string[] = [];

      for (let m = 0; m < this.scenario.squadSize; m++) {
        const sp = this.map.attackerSpawns[spawnCursor % this.map.attackerSpawns.length];
        spawnCursor++;
        const isCommander = s === 0 && m === 0 && attackerFaction === this.playerFaction;
        const unitId = isCommander ? 'u_p_0' : `u_atk_${s}_${m}`;
        const callsign = isCommander
          ? `${sqName}-1 (YOU)`
          : `${sqName}-${m + 1}`;

        const u = this.createUnit({
          id: unitId,
          callsign,
          squadId: sqId,
          faction: attackerFaction,
          role: m === 0 ? 'commander' : m === 1 ? 'breacher' : 'rifleman',
          isPlayerControlled: isCommander,
          x: sp.x,
          z: sp.z,
          yaw: sp.yaw,
        });

        this.units.push(u);
        memberIds.push(unitId);
      }

      this.squads.push({
        id: sqId,
        name: sqName,
        faction: attackerFaction,
        commanderId: memberIds[0],
        memberIds,
        isAIControlled: s > 0 || attackerFaction !== this.playerFaction,
        goCodePending: false,
        goCodeSequence: 0,
      });
    }

    // Spawn Defending Squads
    let defCursor = 0;
    const defenderCountPerSquad = Math.max(3, this.scenario.squadSize);
    for (let s = 0; s < squadsPerFaction; s++) {
      const sqId = `sq_def_${s}`;
      const sqName = defenderSquadNames[s] ?? `DEF-${s + 1}`;
      const memberIds: string[] = [];

      // First defending squad gets 5 interior defenders on 1v1 so building feels tense and populated
      const count = squadsPerFaction === 1 && s === 0 ? 5 : defenderCountPerSquad;
      for (let m = 0; m < count; m++) {
        const sp = this.map.defenderSpawns[defCursor % this.map.defenderSpawns.length];
        defCursor++;
        const clearSp = resolveCircleWorldCollision(
          { x: sp.x, z: sp.z },
          0.42,
          this.activeColliders,
          this.doors
        );
        const isCommander = s === 0 && m === 0 && defenderFaction === this.playerFaction;
        const unitId = isCommander ? 'u_p_0' : `u_def_${s}_${m}`;
        const callsign = isCommander
          ? `${sqName}-1 (YOU)`
          : `${sqName}-${m + 1}`;
        const u = this.createUnit({
          id: unitId,
          callsign,
          squadId: sqId,
          faction: defenderFaction,
          role: isCommander ? 'commander' : 'defender',
          isPlayerControlled: isCommander,
          x: clearSp.x,
          z: clearSp.z,
          yaw: sp.yaw,
        });
        u.aiState = 'HOLD_ANGLE';
        u.holdPos = { x: clearSp.x, z: clearSp.z };
        u.holdYaw = sp.holdYaw ?? sp.yaw;
        this.units.push(u);
        memberIds.push(unitId);
      }

      this.squads.push({
        id: sqId,
        name: sqName,
        faction: defenderFaction,
        commanderId: memberIds[0],
        memberIds,
        isAIControlled: s > 0 || defenderFaction !== this.playerFaction,
        goCodePending: false,
        goCodeSequence: 0,
      });
    }

    // Select first AI squadmate in the player's actual squad individually by default
    this.commanderId = 'u_p_0';
    const playerSquad =
      this.squads.find((sq) => sq.memberIds.includes(this.commanderId)) ?? this.squads[0];
    const initialMates = playerSquad.memberIds.filter((id) => id !== this.commanderId);
    this.selectedUnitIds = initialMates[0] ? [initialMates[0]] : [];

    // Spawn Yellow/White VIP capsule in vip_escort scenario
    if (this.scenario.objectiveType === 'vip_extract') {
      const vip = this.createUnit({
        id: 'u_vip',
        callsign: 'VIP-NORMIE',
        squadId: 'sq_vip',
        faction: 'neutral',
        role: 'vip',
        isPlayerControlled: false,
        x: this.map.vipSpawn.x,
        z: this.map.vipSpawn.z,
        yaw: this.map.vipSpawn.yaw,
      });
      vip.ammo = 0;
      vip.reserveAmmo = 0;
      this.units.push(vip);
    }

    // Spawn 3 Normie Hostages in hostage_rescue scenario inside the interior vault/strongroom
    if (this.scenario.objectiveType === 'hostage_rescue') {
      const basePt = this.map.vipSpawn ?? {
        x: this.map.objectiveSpawn.x,
        z: this.map.objectiveSpawn.z,
        yaw: 0,
      };
      const offsets: Vec2[] = [
        { x: 0, z: 0 },
        { x: -1.15, z: 0.75 },
        { x: 1.15, z: 0.75 },
      ];
      for (let i = 0; i < offsets.length; i++) {
        const pos = resolveCircleWorldCollision(
          { x: basePt.x + offsets[i].x, z: basePt.z + offsets[i].z },
          0.38,
          this.activeColliders,
          this.doors
        );
        const h = this.createUnit({
          id: `u_hostage_${i}`,
          callsign: `HOSTAGE-${i + 1}`,
          squadId: 'sq_hostages',
          faction: 'neutral',
          role: 'hostage',
          isPlayerControlled: false,
          x: pos.x,
          z: pos.z,
          yaw: basePt.yaw,
        });
        h.ammo = 0;
        h.reserveAmmo = 0;
        h.aiState = 'NORMIE_COWER';
        h.crouching = true;
        h.hostageFollowingId = null;
        h.hostageRescued = false;
        this.units.push(h);
      }
    }

    // Spawn living-world ambient Normie NPCs (Yellow/White bystanders inside the building)
    const normiePts = this.map.normieSpawns ?? [
      { x: -4.5, z: 8.4, yaw: 0 },
      { x: -11.5, z: 4.6, yaw: 0 },
      { x: 11.5, z: 8.6, yaw: 0 },
      { x: 3.6, z: -0.2, yaw: 0 },
    ];
    for (let i = 0; i < normiePts.length; i++) {
      const sp = normiePts[i];
      const n = this.createUnit({
        id: `u_normie_${i}`,
        callsign: `NORMIE-${i + 1}`,
        squadId: 'sq_normies',
        faction: 'neutral',
        role: 'normie',
        isPlayerControlled: false,
        x: sp.x,
        z: sp.z,
        yaw: sp.yaw,
      });
      n.ammo = 0;
      n.reserveAmmo = 0;
      n.aiState = 'NORMIE_ROAM';
      n.holdPos = { x: sp.x, z: sp.z };
      this.units.push(n);
    }

    // Apply player's currently equipped weapon, attachments & active Reputation Perks on round start
    const cmd = this.getCommander();
    const activePerk = this.moralStanding.getActivePerk();
    if (cmd) {
      cmd.attachments = { ...this.playerAttachments };
      this.equipWeaponOnUnit(cmd, this.equippedWeaponId);
      cmd.flashbangs = Math.min(4, cmd.flashbangs + activePerk.bonusFlashbangs);
      cmd.smokes = Math.min(4, cmd.smokes + activePerk.bonusSmokes);
      cmd.c4Charges = Math.min(2, (cmd.c4Charges ?? 0) + activePerk.bonusC4);
      this.reconState = {
        active: false,
        mode: this.playerFaction === 'order' ? 'cctv' : 'drone',
        dronePos: { x: cmd.position.x, y: 0.25, z: cmd.position.z - 0.9 },
        droneYaw: cmd.yaw,
        activeCamIdx: 0,
        taggedUnitIds: [],
      };
    }
    if (activePerk.id === 'command_rep') {
      for (const u of this.units) {
        if (!u.isPlayerControlled && u.faction === this.playerFaction && u.role !== 'normie' && u.role !== 'vip' && u.role !== 'hostage') {
          u.aiSkillRating = Math.min(100, u.aiSkillRating + 10);
          u.aiSkillTier = skillTierFromRating(u.aiSkillRating);
        }
      }
    }

    // Sync human roster & team captains for Planning Ready-Up & Captain Orders
    const existingHumans = this.humanPlayerIds.filter((id) =>
      this.units.some((u) => u.id === id)
    );
    this.setHumanPlayers(existingHumans.length > 0 ? existingHumans : [this.commanderId]);
  }

  // ==================== 60s PLANNING PHASE, READY-UP & CAPTAIN ORDERS ====================

  public setHumanPlayers(humanUnitIds: string[]): void {
    const deduped: string[] = [];
    for (const id of humanUnitIds) {
      if (id && !deduped.includes(id)) {
        deduped.push(id);
      }
    }
    this.humanPlayerIds = deduped;
    this.readyPlayerIds = this.readyPlayerIds.filter((id) => this.humanPlayerIds.includes(id));

    // Recompute Team Captains (first connected human on each faction)
    let orderCap: string | null = null;
    let outlawCap: string | null = null;
    for (const id of this.humanPlayerIds) {
      const u = this.units.find((unit) => unit.id === id);
      if (!u) continue;
      if (u.faction === 'order' && !orderCap) orderCap = u.id;
      if (u.faction === 'outlaw' && !outlawCap) outlawCap = u.id;
    }
    this.captains = { order: orderCap, outlaw: outlawCap };

    if (
      this.phase === 'planning' &&
      this.humanPlayerIds.length > 0 &&
      this.humanPlayerIds.every((id) => this.readyPlayerIds.includes(id))
    ) {
      this.startRoundNow();
    }
  }

  public setCaptain(faction: 'order' | 'outlaw', unitId: string | null): void {
    this.captains[faction] = unitId;
  }

  public setPlayerReady(playerId: string, ready: boolean): void {
    if (this.phase !== 'planning') return;
    if (!this.humanPlayerIds.includes(playerId)) {
      this.humanPlayerIds.push(playerId);
    }
    if (ready) {
      if (!this.readyPlayerIds.includes(playerId)) {
        this.readyPlayerIds.push(playerId);
      }
      this.pushAudio('go_code', this.getCommander().position, 0.75);
    } else {
      this.readyPlayerIds = this.readyPlayerIds.filter((id) => id !== playerId);
      this.pushAudio('door_open', this.getCommander().position, 0.55);
    }

    if (
      this.humanPlayerIds.length > 0 &&
      this.humanPlayerIds.every((id) => this.readyPlayerIds.includes(id))
    ) {
      this.startRoundNow();
    }
  }

  public startRoundNow(): void {
    if (this.phase !== 'planning') return;
    this.phase = 'live';
    this.planningTimer = 0;
    this.reconState.active = false;
    this.pushAudio('getaway_trigger', this.getCommander().position, 0.9);
  }

  // ==================== WEAPON ATTACHMENTS, 3D PINGS & LIVE RECON ====================

  public toggleAttachment(
    kind: AttachmentKind,
    unitId?: string
  ): { ok: boolean; enabled: boolean; msg: string } {
    const unit = (unitId ? this.units.find((u) => u.id === unitId) : null) ?? this.getCommander();
    if (!unit || !unit.alive) return { ok: false, enabled: false, msg: 'Unit unavailable' };

    const isPrimaryCmd = unit.id === this.commanderId;
    if (isPrimaryCmd && !this.unlockedAttachments.includes(kind)) {
      const mult = this.moralStanding.getActivePerk().gearDiscountMult;
      const cost = Math.round(200 * mult);
      if (this.playerCash < cost) {
        return { ok: false, enabled: false, msg: `Need $${cost} to unlock ${kind}` };
      }
      this.playerCash -= cost;
      this.unlockedAttachments.push(kind);
    }

    if (!unit.attachments) {
      unit.attachments = { suppressor: false, extendedMag: false, flashlight: false };
    }
    const next = !unit.attachments[kind];
    unit.attachments[kind] = next;
    if (isPrimaryCmd) {
      this.playerAttachments[kind] = next;
    }

    if (kind === 'extendedMag') {
      const spec = getWeapon(unit.weaponId);
      const nextMag = next ? Math.round(spec.magSize * 1.4) : spec.magSize;
      const nextReserve = next ? Math.round(spec.reserveAmmo * 1.4) : spec.reserveAmmo;
      const bonus = Math.max(0, nextMag - unit.magSize);
      unit.magSize = nextMag;
      unit.ammo = Math.min(nextMag, unit.ammo + bonus);
      unit.reserveAmmo = Math.min(nextReserve, next ? unit.reserveAmmo + Math.round(spec.reserveAmmo * 0.4) : unit.reserveAmmo);
    }

    this.pushAudio('door_open', unit.position, 0.75);
    const label =
      kind === 'suppressor'
        ? 'Suppressor'
        : kind === 'extendedMag'
          ? 'Extended Mag'
          : 'Tactical Flashlight';
    return { ok: true, enabled: next, msg: `${label} ${next ? 'ON' : 'OFF'}` };
  }

  public dropTacticalPing(
    unitId: string,
    kindOverride?: TacticalPing['kind'],
    overridePos?: Vec3
  ): TacticalPing | null {
    const unit = this.units.find((u) => u.id === unitId) ?? this.getCommander();
    if (!unit || !unit.alive) return null;

    let kind: TacticalPing['kind'] = kindOverride ?? 'move';
    let pos: Vec3;

    if (overridePos) {
      pos = { ...overridePos };
    } else {
      const eye = this.getEffectiveEyePos(unit);
      const dir = forwardFromYawPitch(unit.yaw, unit.pitch);
      const hit = raycastHitscan(
        eye,
        dir,
        45,
        unit.id,
        this.activeColliders,
        this.doors,
        this.units
      );
      pos = { ...hit.point };
      if (!kindOverride) {
        if (hit.unitId) {
          const target = this.units.find((u) => u.id === hit.unitId);
          if (
            target &&
            target.alive &&
            target.faction !== unit.faction &&
            target.role !== 'normie' &&
            target.role !== 'vip' &&
            target.role !== 'hostage'
          ) {
            kind = 'enemy';
          }
        } else if (hit.doorId) {
          kind = 'breach';
        } else if (hit.colliderId) {
          const col = this.activeColliders.find((c) => c.id === hit.colliderId);
          if (col && (col.kind === 'soft_wall' || col.kind === 'glass')) {
            kind = 'breach';
          }
        }
      }
    }

    const ping: TacticalPing = {
      id: `ping_${++this.eventCounter}`,
      faction: unit.faction,
      issuerCallsign: unit.callsign,
      kind,
      position: pos,
      age: 0,
      duration: 6.5,
    };
    this.pings.push(ping);
    if (this.pings.length > 6) {
      this.pings.shift();
    }
    this.pushAudio('go_code', pos, kind === 'enemy' ? 0.9 : 0.65);
    return ping;
  }

  public toggleReconMode(): boolean {
    const cmd = this.getCommander();
    if (this.phase === 'planning') {
      this.reconState.active = !this.reconState.active;
      this.reconState.mode = this.playerFaction === 'order' ? 'cctv' : 'drone';
      if (this.reconState.active && this.reconState.mode === 'drone') {
        const fwd = forwardFromYawPitch(cmd.yaw, 0);
        if (Math.hypot(this.reconState.dronePos.x, this.reconState.dronePos.z) < 0.01) {
          this.reconState.dronePos = {
            x: cmd.position.x + fwd.x * 1.1,
            y: 0.35,
            z: cmd.position.z + fwd.z * 1.1,
          };
        }
        this.reconState.droneYaw = cmd.yaw;
      }
      this.pushAudio('go_code', cmd.position, 0.7);
      return this.reconState.active;
    }

    if (this.phase === 'live') {
      if (this.reconState.active) {
        this.reconState.active = false;
        this.pushAudio('go_code', cmd.position, 0.7);
        return false;
      }
      if (cmd && cmd.alive && !this.chase.active && (cmd.drones ?? 0) > 0) {
        this.reconState.active = true;
        this.reconState.mode = 'drone';
        const fwd = forwardFromYawPitch(cmd.yaw, 0);
        this.reconState.dronePos = {
          x: cmd.position.x + fwd.x * 1.1,
          y: Math.max(0.35, cmd.position.y + 0.45),
          z: cmd.position.z + fwd.z * 1.1,
        };
        this.reconState.droneYaw = cmd.yaw;
        this.pushAudio('go_code', cmd.position, 0.7);
        return true;
      }
    }

    this.reconState.active = false;
    return false;
  }

  public cycleCctvCamera(delta = 1): void {
    const aliveCams = this.securityCameras.filter((c) => c.alive);
    if (aliveCams.length === 0) return;
    const len = this.securityCameras.length;
    this.reconState.activeCamIdx = ((this.reconState.activeCamIdx + delta) % len + len) % len;
    this.pushAudio('door_open', this.securityCameras[this.reconState.activeCamIdx].position, 0.6);
  }

  public stepReconDrone(
    moveForward: number,
    moveRight: number,
    yaw: number,
    dt: number,
    verticalInput = 0,
    pitch = 0
  ): void {
    if (
      (this.phase !== 'planning' && this.phase !== 'live') ||
      !this.reconState.active ||
      this.reconState.mode !== 'drone'
    ) {
      return;
    }
    this.reconState.droneYaw = yaw;
    this.reconState.dronePitch = Math.max(-0.72, Math.min(0.72, pitch));
    const fwd = forwardFromYawPitch(yaw, 0);
    const right = rightFromYaw(yaw);
    let mx = fwd.x * moveForward + right.x * moveRight;
    let mz = fwd.z * moveForward + right.z * moveRight;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const speed = 6.2;
    const nextY = Math.max(
      0.35,
      Math.min(4.4, this.reconState.dronePos.y + verticalInput * 3.2 * dt)
    );
    const nextPos = resolveCircleWorldCollision(
      {
        x: this.reconState.dronePos.x + mx * speed * dt,
        z: this.reconState.dronePos.z + mz * speed * dt,
      },
      0.22,
      this.activeColliders,
      this.doors,
      nextY
    );
    this.reconState.dronePos.x = nextPos.x;
    this.reconState.dronePos.z = nextPos.z;
    this.reconState.dronePos.y = nextY;

    // Auto-tag visible enemy defenders within 14m of the recon drone
    const droneEye: Vec3 = { x: nextPos.x, y: nextY + 0.15, z: nextPos.z };
    for (const u of this.units) {
      if (
        !u.alive ||
        u.faction === this.playerFaction ||
        u.role === 'normie' ||
        u.role === 'vip' ||
        u.role === 'hostage'
      ) {
        continue;
      }
      if (this.reconState.taggedUnitIds.includes(u.id)) continue;
      const dist = Math.hypot(u.position.x - nextPos.x, u.position.z - nextPos.z);
      if (dist <= 14.0 && hasLineOfSight(droneEye, getUnitEyePos(u), this.activeColliders, this.doors)) {
        this.reconState.taggedUnitIds.push(u.id);
        this.pushAudio('hit_body', u.position, 0.75);
      }
    }
  }

  /**
   * Issues a tactical Stack-Up or Move-Hold order to a specific teammate or 'all':
   * - AI teammates execute the movement / door stack immediately.
   * - Human teammates NEVER have their movement hijacked — instead they receive a non-intrusive
   *   CaptainOrder (3D beacon + HUD banner) they can accept ([Y] ROGER), decline ([N]), or ignore!
   */
  public issueOrderToUnit(
    issuerId: string,
    targetUnitId: string | 'all',
    targetDoorId: string | null,
    targetPoint: Vec2 | null
  ): boolean {
    const issuer = this.units.find((u) => u.id === issuerId) ?? this.getCommander();
    if (!issuer || !issuer.alive) return false;

    const door = targetDoorId ? this.doors.find((d) => d.id === targetDoorId) ?? null : null;
    if (!door && !targetPoint) return false;

    const candidates =
      targetUnitId === 'all'
        ? this.units.filter(
            (u) =>
              u.alive &&
              u.faction === issuer.faction &&
              u.id !== issuer.id &&
              u.role !== 'normie' &&
              u.role !== 'vip' &&
              u.role !== 'hostage'
          )
        : this.units.filter(
            (u) =>
              u.alive &&
              u.faction === issuer.faction &&
              u.id === targetUnitId &&
              u.id !== issuer.id
          );

    if (candidates.length === 0) return false;

    const aiTargets = candidates.filter((u) => !u.isPlayerControlled);
    const humanTargets = candidates.filter((u) => u.isPlayerControlled);

    // 1. Dispatch AI teammates immediately
    if (aiTargets.length > 0) {
      if (door) {
        for (const u of aiTargets) {
          u.hasManualOrder = true;
        }
        assignStackUpOrder(aiTargets, door, this.doors, this.navGrid, false);
        const sq = this.squads.find((s) => s.id === issuer.squadId) ?? this.squads[0];
        if (sq) sq.goCodePending = true;
      } else if (targetPoint) {
        const offsets: Vec2[] = [
          { x: 0, z: 0 },
          { x: -0.95, z: 0.45 },
          { x: 0.95, z: 0.45 },
          { x: 0, z: 1.05 },
        ];
        for (let i = 0; i < aiTargets.length; i++) {
          const u = aiTargets[i];
          const off = aiTargets.length > 1 ? offsets[i % offsets.length] : { x: 0, z: 0 };
          const goal = resolveCircleWorldCollision(
            { x: targetPoint.x + off.x, z: targetPoint.z + off.z },
            u.radius + 0.08,
            this.activeColliders,
            this.doors
          );
          u.hasManualOrder = true;
          u.holdPos = { x: goal.x, z: goal.z };
          u.holdYaw = issuer.yaw;
          u.stackedDoorId = null;
          u.waypoints = [
            {
              id: `wp_ord_${++this.eventCounter}`,
              x: goal.x,
              z: goal.z,
              kind: 'move',
              holdForGoCode: false,
              reached: false,
            },
          ];
          u.aiState = 'FOLLOW_WAYPOINT';
          u.path = this.navGrid.findPath(
            { x: u.position.x, z: u.position.z },
            goal,
            this.doors,
            false
          );
          u.pathIndex = 0;
        }
      }
    }

    // 2. Dispatch voluntary Captain Orders to Human teammates (NEVER hijack human movement!)
    if (humanTargets.length > 0) {
      const orderPos: Vec2 = door
        ? { x: door.centerPos.x, z: door.centerPos.z }
        : { x: targetPoint!.x, z: targetPoint!.z };
      const kind: CaptainOrder['kind'] = door ? 'stack_door' : 'move_hold';
      const label = door ? `STACK UP → ${door.label}` : 'MOVE & HOLD POSITION';

      for (const h of humanTargets) {
        this.captainOrders = this.captainOrders.filter((o) => o.targetUnitId !== h.id);
        this.captainOrders.push({
          id: `cord_${++this.eventCounter}`,
          issuerId: issuer.id,
          issuerCallsign: issuer.callsign,
          faction: issuer.faction,
          targetUnitId: h.id,
          kind,
          label,
          position: { ...orderPos },
          doorId: door ? door.id : null,
          status: 'pending',
          createdTick: this.tick,
        });
      }
    }

    this.pushAudio('go_code', issuer.position, door ? 0.55 : 0.45);
    return true;
  }

  public respondToCaptainOrder(unitId: string, response: 'roger' | 'declined'): boolean {
    const order = this.captainOrders.find((o) => o.targetUnitId === unitId);
    if (!order) return false;
    order.status = response;
    const u = this.units.find((unit) => unit.id === unitId);
    this.pushAudio(response === 'roger' ? 'go_code' : 'door_open', (u ?? this.getCommander()).position, 0.7);
    return true;
  }

  /**
   * Contextual [F] / Hold-[F] Radial Wheel entry point:
   * targets overrideTargetUnitId if provided, otherwise currently selected squadmate(s).
   */
  public orderContextualSquad(
    overrideTargetUnitId?: string | 'all',
    overrideDoorId?: string | null,
    overridePoint?: Vec2 | null
  ): boolean {
    const targetId = overrideTargetUnitId ?? this.getSelectedUnitIdValue();
    const doorId = overrideDoorId !== undefined ? overrideDoorId : this.aimedDoorId;
    const point = overridePoint !== undefined ? overridePoint : this.aimedPoint;
    return this.issueOrderToUnit(this.commanderId, targetId, doorId, point);
  }

  // ==================== CS ECONOMY & BUY MENU API ====================

  public awardCash(amount: number): void {
    this.playerCash = Math.max(0, Math.min(16000, this.playerCash + amount));
    this.roundCashEarned += amount;
  }

  public buyOrEquipWeapon(weaponId: WeaponId): { ok: boolean; msg: string } {
    const spec = getWeapon(weaponId);
    const cmd = this.getCommander();
    if (!cmd || !cmd.alive) return { ok: false, msg: 'Commander down' };

    const discountMult = this.moralStanding.getActivePerk().gearDiscountMult;
    const effectivePrice = Math.round(spec.price * discountMult);
    if (!this.ownedWeapons.includes(weaponId)) {
      if (this.playerCash < effectivePrice) {
        return { ok: false, msg: `Need $${effectivePrice} (have $${this.playerCash})` };
      }
      this.playerCash -= effectivePrice;
      this.ownedWeapons.push(weaponId);
    }

    this.equippedWeaponId = weaponId;
    this.equipWeaponOnUnit(cmd, weaponId);
    this.pushAudio('reload', cmd.position, 0.9);
    return { ok: true, msg: `Equipped ${spec.name}` };
  }

  public buyGear(
    kind: 'armor' | 'flashbang' | 'smoke' | 'c4' | 'drone'
  ): { ok: boolean; msg: string } {
    const cmd = this.getCommander();
    if (!cmd || !cmd.alive) return { ok: false, msg: 'Commander down' };
    const mult = this.moralStanding.getActivePerk().gearDiscountMult;

    if (kind === 'armor') {
      const cost = Math.round(650 * mult);
      if (cmd.armor >= cmd.maxArmor) return { ok: false, msg: 'Armor full' };
      if (this.playerCash < cost) return { ok: false, msg: `Need $${cost} for Kevlar` };
      this.playerCash -= cost;
      cmd.armor = cmd.maxArmor;
      this.pushAudio('go_code', cmd.position, 0.7);
      return { ok: true, msg: 'Kevlar Armor equipped (+50 AP)' };
    }

    if (kind === 'flashbang') {
      const cost = Math.round(300 * mult);
      if (cmd.flashbangs >= 4) return { ok: false, msg: 'Max flashbangs (4)' };
      if (this.playerCash < cost) return { ok: false, msg: `Need $${cost} for Flashbang x2` };
      this.playerCash -= cost;
      cmd.flashbangs = Math.min(4, cmd.flashbangs + 2);
      this.pushAudio('door_open', cmd.position, 0.7);
      return { ok: true, msg: '+2 Flashbangs purchased' };
    }

    if (kind === 'smoke') {
      const cost = Math.round(250 * mult);
      if (cmd.smokes >= 4) return { ok: false, msg: 'Max smokes (4)' };
      if (this.playerCash < cost) return { ok: false, msg: `Need $${cost} for Smoke x2` };
      this.playerCash -= cost;
      cmd.smokes = Math.min(4, cmd.smokes + 2);
      this.pushAudio('door_open', cmd.position, 0.7);
      return { ok: true, msg: '+2 Smoke Grenades purchased' };
    }

    if (kind === 'c4') {
      const cost = Math.round(350 * mult);
      const curC4 = cmd.c4Charges ?? 0;
      if (curC4 >= 2) return { ok: false, msg: 'Max C4 charges (2)' };
      if (this.playerCash < cost) return { ok: false, msg: `Need $${cost} for C4 Breach Charge` };
      this.playerCash -= cost;
      cmd.c4Charges = Math.min(2, curC4 + 1);
      this.pushAudio('go_code', cmd.position, 0.75);
      return { ok: true, msg: '+1 C4 Breach Charge purchased' };
    }

    if (kind === 'drone') {
      const cost = Math.round(400 * mult);
      const teamHasDrone = this.units.some(
        (u) => u.faction === cmd.faction && (u.drones ?? 0) > 0
      );
      if (teamHasDrone) return { ok: false, msg: 'TEAM DRONE LIMIT (1/1)' };
      if (this.playerCash < cost) return { ok: false, msg: `Need $${cost} for Recon Drone` };
      this.playerCash -= cost;
      cmd.drones = 1;
      this.pushAudio('go_code', cmd.position, 0.75);
      return { ok: true, msg: 'Recon Drone purchased ([V] to deploy live)' };
    }
    return { ok: false, msg: 'Unknown gear' };
  }

  private equipWeaponOnUnit(u: UnitState, weaponId: WeaponId): void {
    const spec = getWeapon(weaponId);
    const hasExt = Boolean(u.attachments?.extendedMag);
    u.weaponId = weaponId;
    u.magSize = hasExt ? Math.round(spec.magSize * 1.4) : spec.magSize;
    u.ammo = u.magSize;
    u.reserveAmmo = hasExt ? Math.round(spec.reserveAmmo * 1.4) : spec.reserveAmmo;
    u.reloadDuration = spec.reloadDuration;
    u.reloading = false;
    u.reloadTimer = 0;
    u.fireCooldown = 0;
  }

  /**
   * "Double or Nothing" Multi-Location Escalation:
   * Preserves surviving player squad HP, jumps to a fresh procedural location,
   * raises starting Heat & bot skill, and multiplies Moral Standing stakes!
   */
  public startDoubleOrNothing(): MapData {
    const survivingHp = new Map<string, number>();
    for (const u of this.units) {
      if (u.faction === this.playerFaction && u.alive) {
        survivingHp.set(u.id, Math.max(25, Math.round(u.health)));
      }
    }

    this.doubleOrNothingStreak += 1;
    const locations = [404, 101, 207, 512, 777];
    const nextSeed = locations[this.doubleOrNothingStreak % locations.length];
    const nextMap = assembleModularMap(nextSeed);
    this.setMap(nextMap);
    this.resetRound('heist_extract', this.playerFaction);

    // Carry over squad HP and escalate starting Heat & AI Nemesis skill!
    for (const u of this.units) {
      if (u.faction === this.playerFaction && survivingHp.has(u.id)) {
        u.health = survivingHp.get(u.id)!;
      } else if (!u.isPlayerControlled && u.role !== 'normie' && u.role !== 'vip') {
        u.aiSkillRating = Math.min(100, u.aiSkillRating + this.doubleOrNothingStreak * 10);
        u.aiSkillTier = skillTierFromRating(u.aiSkillRating);
      }
    }
    this.objective.heatLevel = Math.min(3, this.doubleOrNothingStreak);
    return nextMap;
  }

  private getEffectiveEyePos(unit: UnitState): Vec3 {
    const base = getUnitEyePos(unit);
    const lean = Number.isFinite(unit.lean) ? unit.lean : 0;
    if (Math.abs(lean) < 0.01) return base;
    const right = rightFromYaw(unit.yaw);
    const offset = lean * 0.42;
    const resolved = resolveCircleWorldCollision(
      { x: base.x + right.x * offset, z: base.z + right.z * offset },
      0.16,
      this.activeColliders,
      this.doors,
      unit.position.y
    );
    return {
      x: resolved.x,
      y: base.y - Math.abs(lean) * 0.06,
      z: resolved.z,
    };
  }

  public isLineBlockedBySmoke(from: Vec3, to: Vec3): boolean {
    if (this.smokes.length === 0) return false;
    const segDx = to.x - from.x;
    const segDz = to.z - from.z;
    const segLenSq = segDx * segDx + segDz * segDz;
    for (let i = 0; i < this.smokes.length; i++) {
      const s = this.smokes[i];
      if (!s.deployed) continue;
      let t = 0;
      if (segLenSq > 1e-6) {
        t = Math.max(
          0,
          Math.min(1, ((s.position.x - from.x) * segDx + (s.position.z - from.z) * segDz) / segLenSq)
        );
      }
      const cx = from.x + segDx * t;
      const cz = from.z + segDz * t;
      const dx = s.position.x - cx;
      const dz = s.position.z - cz;
      if (dx * dx + dz * dz <= s.radius * s.radius) {
        return true;
      }
    }
    return false;
  }

  public throwFlashbang(thrower: UnitState): boolean {
    if (!thrower.alive || thrower.flashbangs <= 0) return false;
    thrower.flashbangs--;
    const eye = this.getEffectiveEyePos(thrower);
    const dir = forwardFromYawPitch(thrower.yaw, Math.max(-0.35, thrower.pitch + 0.16));
    this.flashbangs.push({
      id: `fb_${++this.eventCounter}`,
      position: { x: eye.x + dir.x * 0.4, y: eye.y - 0.1, z: eye.z + dir.z * 0.4 },
      velocity: { x: dir.x * 11.5, y: dir.y * 11.5 + 2.4, z: dir.z * 11.5 },
      fuseTimer: 1.05,
      detonated: false,
      detonateAge: 0,
      radius: 7.5,
      throwerFaction: thrower.faction,
    });
    this.pushAudio('door_open', eye, 0.7);
    return true;
  }

  public triggerC4Breach(unit: UnitState): boolean {
    if (this.phase === 'planning' || !unit.alive || (unit.c4Charges ?? 0) <= 0) return false;
    const eye = this.getEffectiveEyePos(unit);
    const dir = forwardFromYawPitch(unit.yaw, unit.pitch);

    // Priority 1: Aimed unbreached soft wall within 3.0m
    const softWall = raycastAimedSoftWall(eye, dir, 3.0, this.activeColliders, this.doors);
    if (softWall && !this.c4Events.some((c) => !c.detonated && c.targetId === softWall.id)) {
      unit.c4Charges = Math.max(0, (unit.c4Charges ?? 0) - 1);
      this.c4Events.push({
        id: `c4_${++this.eventCounter}`,
        position: {
          x: (softWall.minX + softWall.maxX) * 0.5,
          y: 1.25,
          z: (softWall.minZ + softWall.maxZ) * 0.5,
        },
        targetKind: 'soft_wall',
        targetId: softWall.id,
        planterId: unit.id,
        planterFaction: unit.faction,
        fuseTimer: 1.4,
        fuseDuration: 1.4,
        detonated: false,
        detonateAge: 0,
        blastRadius: 4.5,
      });
      this.pushAudio('go_code', unit.position, 0.9);
      return true;
    }

    // Priority 2: Aimed closed door within 3.0m
    const aimRes = this.getAimedDoorAndPoint(eye, dir);
    if (
      aimRes.door &&
      !aimRes.door.isOpen &&
      (aimRes.doorDist ?? 99) <= 3.0 &&
      !this.c4Events.some((c) => !c.detonated && c.targetId === aimRes.door!.id)
    ) {
      const door = aimRes.door;
      unit.c4Charges = Math.max(0, (unit.c4Charges ?? 0) - 1);
      this.c4Events.push({
        id: `c4_${++this.eventCounter}`,
        position: { x: door.centerPos.x, y: 1.2, z: door.centerPos.z },
        targetKind: 'door',
        targetId: door.id,
        planterId: unit.id,
        planterFaction: unit.faction,
        fuseTimer: 1.4,
        fuseDuration: 1.4,
        detonated: false,
        detonateAge: 0,
        blastRadius: 4.5,
      });
      this.pushAudio('go_code', unit.position, 0.9);
      return true;
    }

    return false;
  }

  public throwSmokeGrenade(thrower: UnitState): boolean {
    if (!thrower.alive || thrower.smokes <= 0) return false;
    thrower.smokes--;
    const eye = this.getEffectiveEyePos(thrower);
    const dir = forwardFromYawPitch(thrower.yaw, Math.max(-0.35, thrower.pitch + 0.15));
    this.smokes.push({
      id: `smk_${++this.eventCounter}`,
      position: { x: eye.x + dir.x * 0.4, y: eye.y - 0.1, z: eye.z + dir.z * 0.4 },
      velocity: { x: dir.x * 10.8, y: dir.y * 10.8 + 2.1, z: dir.z * 10.8 },
      fuseTimer: 0.85,
      deployed: false,
      age: 0,
      duration: 12.0,
      radius: 3.6,
      throwerFaction: thrower.faction,
    });
    this.pushAudio('door_open', eye, 0.65);
    return true;
  }

  private getOrInitTrait(callsign: string, role: UnitState['role']): AITrait {
    const existing = this.aiTraitMemory.get(callsign);
    if (existing) return existing;
    if (role === 'breacher') return 'POINTMAN';
    const traits: AITrait[] = ['STANDARD', 'FLANKER', 'OFF-ANGLE', 'SHARPSHOOTER'];
    const pick = traits[callsign.charCodeAt(callsign.length - 1) % traits.length];
    this.aiTraitMemory.set(callsign, pick);
    return pick;
  }

  private getOrInitSkillRating(callsign: string, seedBias: number): number {
    const existing = this.aiSkillMemory.get(callsign);
    if (existing !== undefined) return existing;
    // Start AI bots at varied baseline tiers (Rookie..Veteran) so they evolve over matches
    const initial = Math.round(28 + (seedBias % 34));
    this.aiSkillMemory.set(callsign, initial);
    return initial;
  }

  private evolveAISkillsAtRoundEnd(winner: Faction): void {
    for (const u of this.units) {
      if (u.isPlayerControlled || u.role === 'vip' || u.role === 'normie' || u.role === 'hostage') continue;
      const prev = this.aiSkillMemory.get(u.callsign) ?? u.aiSkillRating;
      let delta = u.kills * 8;
      if (u.faction === winner) delta += 6;
      if (u.alive) delta += 4;
      if (!u.alive && u.kills === 0) delta += 3; // Adaptive learning even when eliminated!
      const next = Math.max(15, Math.min(100, prev + delta));
      this.aiSkillMemory.set(u.callsign, next);
      u.aiSkillRating = next;
      u.aiSkillTier = skillTierFromRating(next);

      // Evolve Nemesis AI trait based on round performance!
      if (u.kills >= 2) {
        this.aiTraitMemory.set(u.callsign, 'SHARPSHOOTER');
      } else if (u.role === 'breacher' && u.alive) {
        this.aiTraitMemory.set(u.callsign, 'POINTMAN');
      } else if (!u.alive && u.aiTrait === 'STANDARD') {
        this.aiTraitMemory.set(u.callsign, 'OFF-ANGLE');
      } else if (u.faction === winner && u.aiTrait === 'STANDARD') {
        this.aiTraitMemory.set(u.callsign, 'FLANKER');
      }
      u.aiTrait = this.aiTraitMemory.get(u.callsign) ?? u.aiTrait;
    }
  }

  private createUnit(params: {
    id: string;
    callsign: string;
    squadId: string;
    faction: Faction;
    role: UnitState['role'];
    isPlayerControlled: boolean;
    x: number;
    z: number;
    yaw: number;
  }): UnitState {
    const rating = params.isPlayerControlled
      ? 100
      : this.getOrInitSkillRating(
          params.callsign,
          params.callsign.charCodeAt(0) + params.callsign.charCodeAt(params.callsign.length - 1) * 7
        );
    return {
      id: params.id,
      callsign: params.callsign,
      squadId: params.squadId,
      faction: params.faction,
      role: params.role,
      isPlayerControlled: params.isPlayerControlled,
      alive: true,
      health: 100,
      maxHealth: 100,
      position: { x: params.x, y: 0, z: params.z },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: params.yaw,
      pitch: 0,
      radius: params.isPlayerControlled ? 0.35 : 0.41,
      height: 1.75,
      crouching: false,
      sprinting: false,
      grounded: true,
      stance: 'standing',
      slideTimer: 0,
      slideDir: { x: 0, z: -1 },
      vaultTimer: 0,
      vaultStart: { x: params.x, y: 0, z: params.z },
      vaultEnd: { x: params.x, y: 0, z: params.z },
      carryingObjective: false,
      aiSkillRating: rating,
      aiSkillTier: skillTierFromRating(rating),
      aiTrait: params.isPlayerControlled ? 'STANDARD' : this.getOrInitTrait(params.callsign, params.role),
      blindedTimer: 0,
      flashbangs: params.isPlayerControlled || params.role === 'breacher' ? 2 : 0,
      smokes: params.isPlayerControlled || params.role === 'breacher' ? 2 : 0,
      c4Charges: params.isPlayerControlled || params.role === 'breacher' ? 1 : 0,
      lean: 0,
      ads: false,
      adsBlend: 0,
      adrenalineTimer: 0,
      hostageFollowingId: null,
      hostageRescued: false,

      weaponId: 'carbine',
      attachments: { suppressor: false, extendedMag: false, flashlight: false },
      armor: params.isPlayerControlled ? 75 : params.role === 'defender' ? 25 : 0,
      maxArmor: params.isPlayerControlled ? 75 : 50,
      ammo: 30,
      magSize: 30,
      reserveAmmo: 120,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: 1.85,
      fireCooldown: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      spreadRad: 0.004,
      shotsFiredBurst: 0,

      aiState: 'IDLE',
      waypoints: [],
      path: [],
      pathIndex: 0,
      hasManualOrder: false,
      targetUnitId: null,
      stackedDoorId: null,
      stackSlotIndex: 0,
      breachTargetPos: null,
      holdPos: { x: params.x, z: params.z },
      holdYaw: params.yaw,
      investigatePos: null,
      alertTimer: 0,
      reactionTimer: 0,
      burstTimer: 0,
      burstPauseTimer: 0,
      peekOffsetSign: 1,
      lastSeenTargetPos: null,
      suppressionTimer: 0,
      hitFlashTimer: 0,
      kills: 0,
    };
  }

  public getCommander(): UnitState {
    return this.units.find((u) => u.id === this.commanderId) ?? this.units[0];
  }

  // ==================== TACTICAL PLANNING API (TOP-DOWN & FPS) ====================

  public selectUnits(mode: 'all' | 'mate1' | 'mate2' | 'mate3' | 'unit', unitId?: string): void {
    const playerSquad = this.squads[0];
    if (!playerSquad) return;
    const mates = playerSquad.memberIds.filter((id) => id !== this.commanderId);

    if (mode === 'all') {
      this.selectedUnitIds = [...mates];
    } else if (mode === 'mate1') {
      this.selectedUnitIds = mates[0] ? [mates[0]] : [];
    } else if (mode === 'mate2') {
      this.selectedUnitIds = mates[1] ? [mates[1]] : [];
    } else if (mode === 'mate3') {
      this.selectedUnitIds = mates[2] ? [mates[2]] : [];
    } else if (mode === 'unit' && unitId) {
      const target = this.units.find((u) => u.id === unitId && u.faction === this.playerFaction);
      if (target && !target.isPlayerControlled) {
        this.selectedUnitIds = [target.id];
      }
    }
  }

  public selectUnit(id: string | 'all'): void {
    if (id === 'all') {
      this.selectUnits('all');
    } else {
      this.selectUnits('unit', id);
    }
  }

  /**
   * Slot-based squadmate selection: 0 = 'all', 1 = 1st AI mate, 2 = 2nd AI mate, 3 = 3rd AI mate.
   */
  public selectSquadmateBySlot(slot: number): void {
    const playerSquad = this.squads[0];
    if (!playerSquad) return;
    const mates = playerSquad.memberIds.filter((id) => id !== this.commanderId);
    if (slot === 0) {
      this.selectedUnitIds = [...mates];
      return;
    }
    const idx = slot - 1;
    if (idx >= 0 && idx < mates.length) {
      this.selectedUnitIds = [mates[idx]];
    }
  }

  /**
   * Cycles selection cleanly through living individual AI squadmates (1 -> 2 -> ... -> ALL -> 1).
   */
  public cycleSelectedSquadmate(): void {
    const playerSquad = this.squads[0];
    if (!playerSquad) return;
    const livingMates = playerSquad.memberIds.filter((id) => {
      if (id === this.commanderId) return false;
      const u = this.units.find((unit) => unit.id === id);
      return Boolean(u && u.alive);
    });
    if (livingMates.length === 0) {
      this.selectedUnitIds = [];
      return;
    }
    if (livingMates.length === 1) {
      this.selectedUnitIds = [livingMates[0]];
      return;
    }
    const isAllSelected =
      this.selectedUnitIds.length >= livingMates.length &&
      livingMates.every((id) => this.selectedUnitIds.includes(id));
    if (isAllSelected) {
      this.selectedUnitIds = [livingMates[0]];
      return;
    }
    const curIdx = livingMates.findIndex((id) => this.selectedUnitIds.includes(id));
    if (curIdx < 0) {
      this.selectedUnitIds = [livingMates[0]];
    } else if (curIdx + 1 < livingMates.length) {
      this.selectedUnitIds = [livingMates[curIdx + 1]];
    } else {
      this.selectedUnitIds = [...livingMates];
    }
  }

  private getSelectedUnitIdValue(): string | 'all' {
    const playerSquad = this.squads[0];
    if (!playerSquad) return 'all';
    const mates = playerSquad.memberIds.filter((id) => id !== this.commanderId);
    if (mates.length === 0) return 'all';
    if (this.selectedUnitIds.length === 1) return this.selectedUnitIds[0];
    if (this.selectedUnitIds.length >= mates.length) return 'all';
    return this.selectedUnitIds[0] ?? 'all';
  }

  public issueMoveWaypoint(worldPos: Vec2, chainShift: boolean, holdForGoCode = false): void {
    const targets = this.getSelectedAIUnits();
    if (targets.length === 0) return;

    // Fan formation offsets so multiple selected squadmates never target the exact same point
    const offsets: Vec2[] = [
      { x: 0, z: 0 },
      { x: -0.95, z: 0.45 },
      { x: 0.95, z: 0.45 },
      { x: 0, z: 1.05 },
    ];

    const cmd = this.getCommander();
    for (let i = 0; i < targets.length; i++) {
      const u = targets[i];
      const off = targets.length > 1 ? offsets[i % offsets.length] : { x: 0, z: 0 };
      const goal = resolveCircleWorldCollision(
        { x: worldPos.x + off.x, z: worldPos.z + off.z },
        u.radius + 0.08,
        this.activeColliders,
        this.doors
      );

      const wp = {
        id: `wp_${++this.eventCounter}`,
        x: goal.x,
        z: goal.z,
        kind: 'move' as const,
        holdForGoCode,
        reached: false,
      };

      u.hasManualOrder = true;
      u.holdPos = { x: goal.x, z: goal.z };
      if (cmd) u.holdYaw = cmd.yaw;

      if (!chainShift) {
        u.waypoints = [wp];
        u.stackedDoorId = null;
        if (!holdForGoCode) {
          u.aiState = 'FOLLOW_WAYPOINT';
          u.path = this.navGrid.findPath({ x: u.position.x, z: u.position.z }, goal, this.doors, false);
          u.pathIndex = 0;
        } else {
          u.aiState = 'IDLE';
          u.path = [];
        }
      } else {
        u.waypoints.push(wp);
        if (u.waypoints.length === 1 && !holdForGoCode) {
          u.aiState = 'FOLLOW_WAYPOINT';
          u.path = this.navGrid.findPath({ x: u.position.x, z: u.position.z }, goal, this.doors, false);
          u.pathIndex = 0;
        }
      }
    }
  }

  public issueDoorStackOrder(doorId: string, chainShift: boolean): void {
    const door = this.doors.find((d) => d.id === doorId);
    if (!door) return;
    const targets = this.getSelectedAIUnits();
    if (targets.length === 0) return;

    for (const u of targets) {
      u.hasManualOrder = true;
    }
    assignStackUpOrder(targets, door, this.doors, this.navGrid, chainShift);
    this.squads[0].goCodePending = true;
  }

  public clearSelectedPaths(): void {
    const targets = this.getSelectedAIUnits();
    for (const u of targets) {
      u.waypoints = [];
      u.path = [];
      u.pathIndex = 0;
      u.stackedDoorId = null;
      u.hasManualOrder = false;
      if (u.alive) u.aiState = 'IDLE';
    }
  }

  public triggerGoCode(): void {
    if (this.phase === 'planning') return;
    for (const u of this.units) {
      if (u.alive && u.faction === this.playerFaction && u.stackedDoorId) {
        u.hasManualOrder = false;
      }
    }
    const affected = executeGoCodeForFaction(
      this.playerFaction,
      this.units,
      this.doors,
      this.navGrid,
      (door, unit) => this.breachDoor(door, unit)
    );
    this.goCodeActiveCount++;
    this.goCodePulseTimer = 1.4;
    this.squads[0].goCodePending = false;
    this.squads[0].goCodeSequence++;
    const cmd = this.getCommander();
    if (affected > 0 && this.humanPlayerIds.length <= 1) {
      this.entrySlowMoTimer = 0.65;
    }
    this.pushAudio('go_code', cmd.position, affected > 0 ? 1.0 : 0.6);
  }

  public issueRegroupOrder(): void {
    const cmd = this.getCommander();
    if (!cmd.alive) return;
    const mates = this.units.filter(
      (u) => u.alive && u.squadId === cmd.squadId && !u.isPlayerControlled
    );
    const right = rightFromYaw(cmd.yaw);
    const fwd = forwardFromYawPitch(cmd.yaw, 0);

    for (let i = 0; i < mates.length; i++) {
      const m = mates[i];
      const side = i % 2 === 0 ? -1.3 : 1.3;
      const back = -1.6 - Math.floor(i / 2) * 1.0;
      const target = resolveCircleWorldCollision(
        {
          x: cmd.position.x + right.x * side + fwd.x * back,
          z: cmd.position.z + right.z * side + fwd.z * back,
        },
        m.radius + 0.1,
        this.activeColliders,
        this.doors
      );
      m.hasManualOrder = false;
      m.stackedDoorId = null;
      m.waypoints = [
        {
          id: `wp_regroup_${++this.eventCounter}`,
          x: target.x,
          z: target.z,
          kind: 'move',
          holdForGoCode: false,
          reached: false,
        },
      ];
      m.aiState = 'FOLLOW_WAYPOINT';
      m.path = this.navGrid.findPath({ x: m.position.x, z: m.position.z }, target, this.doors, false);
      m.pathIndex = 0;
    }
    this.pushAudio('go_code', cmd.position, 0.55);
  }

  public adjustMoralStanding(delta: number, reason: string): void {
    this.moralStanding.applyShift(delta, reason, this.tick);
  }

  public swapPlayerFaction(): void {
    const next: Faction = this.playerFaction === 'order' ? 'outlaw' : 'order';
    this.resetRound(this.scenario.id, next);
  }

  private getSelectedAIUnits(): UnitState[] {
    const list = this.units.filter(
      (u) => u.alive && !u.isPlayerControlled && this.selectedUnitIds.includes(u.id)
    );
    if (list.length > 0) return list;
    // Fallback to first living player squadmate if selected unit went down
    const fallback = this.units.find(
      (u) => u.alive && !u.isPlayerControlled && u.squadId === this.squads[0]?.id
    );
    if (fallback) {
      this.selectedUnitIds = [fallback.id];
      return [fallback];
    }
    return [];
  }

  /**
   * True 28m Line-of-Sight door & floor/cover aiming for FPS tactical squad orders.
   * Ignores the aimed door itself so closed doors across courtyards/lobbies can be targeted cleanly,
   * while checking LOS against walls and other closed doors.
   */
  private getAimedDoorAndPoint(
    eye: Vec3,
    aimDir: Vec3
  ): { door: DoorState | null; doorDist: number | null; aimedPoint: Vec2 | null } {
    const maxRange = 28.0;

    // 1. Distance to nearest blocking wall/cover collider
    let wallDist = maxRange;
    for (let i = 0; i < this.activeColliders.length; i++) {
      const c = this.activeColliders[i];
      if (!c.blocksSight && !c.blocksMovement) continue;
      const t = raycastAABB(eye, aimDir, c, wallDist);
      if (t !== null && t < wallDist) {
        wallDist = t;
      }
    }

    // 2. Find nearest door intersected by aim ray within LOS (ignoring candidate door itself)
    let bestDoor: DoorState | null = null;
    let bestDoorDist = wallDist + 0.35;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const box = getDoorInteractionAABB(d);
      const t = raycastAABB(eye, aimDir, box, Math.min(maxRange, bestDoorDist));
      if (t !== null && t < bestDoorDist) {
        const hitPt: Vec3 = {
          x: eye.x + aimDir.x * Math.max(0.05, t - 0.15),
          y: Math.max(0.25, Math.min(d.height - 0.1, eye.y + aimDir.y * t)),
          z: eye.z + aimDir.z * Math.max(0.05, t - 0.15),
        };
        const otherDoors = this.doors.filter((od) => od.id !== d.id);
        if (hasLineOfSight(eye, hitPt, this.activeColliders, otherDoors)) {
          bestDoorDist = t;
          bestDoor = d;
        }
      }
    }

    if (bestDoor) {
      return {
        door: bestDoor,
        doorDist: Math.round(bestDoorDist * 10) / 10,
        aimedPoint: null,
      };
    }

    // 3. No door aimed -> compute walkable floor/cover LOS point up to 28m for [F] Move & Hold
    let floorDist = maxRange + 1;
    if (aimDir.y < -0.02) {
      const tf = -eye.y / aimDir.y;
      if (tf >= 0.8 && tf <= maxRange) {
        floorDist = tf;
      }
    }

    const hitWallBeforeFloor = wallDist < floorDist && wallDist < maxRange;
    const hitT = hitWallBeforeFloor ? Math.max(0.8, wallDist - 0.55) : floorDist;
    if (hitT <= maxRange) {
      const rawPt: Vec2 = {
        x: eye.x + aimDir.x * hitT,
        z: eye.z + aimDir.z * hitT,
      };
      const safePt = resolveCircleWorldCollision(
        rawPt,
        0.42,
        this.activeColliders,
        this.doors
      );
      return {
        door: null,
        doorDist: null,
        aimedPoint: {
          x: Math.round(safePt.x * 100) / 100,
          z: Math.round(safePt.z * 100) / 100,
        },
      };
    }

    return { door: null, doorDist: null, aimedPoint: null };
  }

  /**
   * Blows open a soft (drywall) interior wall mid-round, dynamically rebaking NavGrid walkability,
   * alerting nearby defenders, and startling nearby Normies.
   */
  public plantBomb(unit: UnitState): boolean {
    if (
      this.phase !== 'live' ||
      !this.bombState ||
      this.bombState.planted ||
      !unit.alive ||
      unit.faction !== 'outlaw'
    ) {
      return false;
    }
    const dist = Math.hypot(
      unit.position.x - this.bombState.sitePos.x,
      unit.position.z - this.bombState.sitePos.z
    );
    if (dist > 2.8) return false;
    this.bombState.planted = true;
    this.bombState.timer = this.bombState.maxTimer;
    this.bombState.planterId = unit.id;
    this.objective.alarmTriggered = true;
    this.objective.heatLevel = Math.max(2, this.objective.heatLevel);
    this.pushAudio('bag_pickup', this.bombState.sitePos, 1.0);
    this.pushAudio('alarm_pulse', this.bombState.sitePos, 0.9);
    if (unit.isPlayerControlled) {
      this.awardCash(300);
    }
    notifyAIOfSound(
      { x: this.bombState.sitePos.x, z: this.bombState.sitePos.z },
      60,
      unit.faction,
      this.units,
      this.doors,
      this.navGrid
    );
    return true;
  }

  public defuseBomb(unit: UnitState): boolean {
    if (
      this.phase !== 'live' ||
      !this.bombState ||
      !this.bombState.planted ||
      this.bombState.defused ||
      this.bombState.exploded ||
      !unit.alive ||
      unit.faction !== 'order'
    ) {
      return false;
    }
    const dist = Math.hypot(
      unit.position.x - this.bombState.sitePos.x,
      unit.position.z - this.bombState.sitePos.z
    );
    if (dist > 2.8) return false;
    this.bombState.defused = true;
    this.pushAudio('getaway_trigger', this.bombState.sitePos, 1.0);
    if (unit.isPlayerControlled) {
      this.awardCash(400);
      this.moralStanding.applyShift(+15, 'Defused Vault Bomb', this.tick);
    }
    this.finishRound('order', 'BOMB DEFUSED — ENFORCERS WIN');
    return true;
  }

  private damageDestructibleCollider(col: AABB, amount: number): boolean {
    if (!col.destructible || col.breached) return false;
    const maxHp = col.maxHp ?? (col.kind === 'glass' ? 25 : 150);
    const curHp = col.hp ?? maxHp;
    col.maxHp = maxHp;
    col.hp = Math.max(0, curHp - amount);
    if (col.hp <= 0) {
      col.breached = true;
      this.navGrid.rebake(this.activeColliders);
      const center = {
        x: (col.minX + col.maxX) * 0.5,
        y: (col.minY + col.maxY) * 0.5,
        z: (col.minZ + col.maxZ) * 0.5,
      };
      this.shatterEvents.push({
        id: `shat_${++this.eventCounter}`,
        colliderId: col.id,
        kind: col.kind === 'glass' ? 'glass' : 'cover',
        position: center,
        size: {
          x: Math.max(0.12, col.maxX - col.minX),
          y: Math.max(0.12, col.maxY - col.minY),
          z: Math.max(0.12, col.maxZ - col.minZ),
        },
        timestamp: this.timeSeconds,
      });
      this.pushAudio(col.kind === 'glass' ? 'spike_hit' : 'door_breach', center, 0.9);
      return true;
    }
    return false;
  }

  public breachSoftWall(wallId: string): boolean {
    if (this.phase === 'planning') return false;
    const col = this.activeColliders.find((c) => c.id === wallId && c.kind === 'soft_wall' && !c.breached);
    if (!col) return false;
    col.breached = true;
    this.navGrid.rebake(this.activeColliders);
    const center = {
      x: (col.minX + col.maxX) / 2,
      y: 1.4,
      z: (col.minZ + col.maxZ) / 2,
    };
    this.pushAudio('wall_breach', center, 1.0);
    notifyAIOfSound(
      { x: center.x, z: center.z },
      24.0,
      this.playerFaction,
      this.units,
      this.doors,
      this.navGrid
    );
    return true;
  }

  /**
   * Active Spectator Tactical Powers: waiting players in Top-Down view can trigger room blackouts,
   * pop/jam doors remotely, or steer the Pursuit Chopper Spotlight during Highway Chases.
   */
  public applySpectatorPower(
    power: 'blackout' | 'toggle_door' | 'spotlight',
    opts?: { targetPos?: Vec2; doorId?: string }
  ): boolean {
    if (power === 'spotlight' && opts?.targetPos) {
      this.spectatorSpotlightOverride = { x: opts.targetPos.x, z: opts.targetPos.z };
      this.spectatorSpotlightTimer = 3.5;
      return true;
    }
    if (this.spectatorCooldown > 0) return false;

    if (power === 'blackout') {
      this.blackoutTimer = 5.0;
      this.spectatorCooldown = 6.0;
      this.pushAudio('go_code', this.getCommander().position, 0.9);
      return true;
    }
    if (power === 'toggle_door') {
      const target =
        (opts?.doorId ? this.doors.find((d) => d.id === opts.doorId) : null) ??
        this.doors.find((d) => !d.isOpen) ??
        this.doors[0];
      if (!target) return false;
      target.isOpen = !target.isOpen;
      this.spectatorCooldown = 4.0;
      this.pushAudio('door_open', { x: target.centerPos.x, y: 1.2, z: target.centerPos.z }, 0.95);
      return true;
    }
    return false;
  }

  // ==================== FIXED 60Hz SIMULATION STEP ====================

  public step(intent: InputIntent, mode: 'topdown' | 'fps'): void {
    if (this.entrySlowMoTimer > 0) {
      this.entrySlowMoTimer = Math.max(0, this.entrySlowMoTimer - FIXED_DT);
    }
    const timeScale =
      this.entrySlowMoTimer > 0 && this.humanPlayerIds.length <= 1 ? 0.48 : 1.0;
    const dt = FIXED_DT * timeScale;
    this.tick++;
    this.timeSeconds += dt;

    // Clear per-tick transient audio & expire old visual tracer/damage events
    this.recentAudio = [];
    this.recentProjectiles = this.recentProjectiles.filter(
      (p) => this.timeSeconds - p.timestamp < 0.16
    );
    this.recentDamage = this.recentDamage.filter((d) => this.timeSeconds - d.timestamp < 0.85);
    this.shatterEvents = this.shatterEvents.filter((s) => this.timeSeconds - s.timestamp < 0.85);

    if (this.goCodePulseTimer > 0) {
      this.goCodePulseTimer = Math.max(0, this.goCodePulseTimer - dt);
    }
    if (this.blackoutTimer > 0) {
      this.blackoutTimer = Math.max(0, this.blackoutTimer - dt);
    }
    if (this.spectatorCooldown > 0) {
      this.spectatorCooldown = Math.max(0, this.spectatorCooldown - dt);
    }
    if (this.spectatorSpotlightTimer > 0) {
      this.spectatorSpotlightTimer = Math.max(0, this.spectatorSpotlightTimer - dt);
      if (this.spectatorSpotlightTimer <= 0) {
        this.spectatorSpotlightOverride = null;
      }
    }
    if (this.playerHitMarker.timer > 0) {
      this.playerHitMarker.timer = Math.max(0, this.playerHitMarker.timer - dt);
      if (this.playerHitMarker.timer <= 0) {
        this.playerHitMarker.active = false;
      }
    }
    if (this.getawayTransitionTimer > 0) {
      this.getawayTransitionTimer = Math.max(0, this.getawayTransitionTimer - dt);
    }
    if (this.killSpeedTimer > 0) {
      this.killSpeedTimer = Math.max(0, this.killSpeedTimer - dt);
    }

    // Out-of-Combat Tactical Recovery: after 4.5s without taking damage, human player HP regenerates (+10 HP/s) up to 75 HP
    const regenCmd = this.getCommander();
    if (
      this.phase === 'live' &&
      !this.roundOver &&
      regenCmd &&
      regenCmd.alive &&
      regenCmd.health < 75 &&
      this.timeSeconds - this.playerLastHurtTime >= 4.5
    ) {
      regenCmd.health = Math.min(75, regenCmd.health + 10.0 * dt);
    }

    // Age & expire 3D Tactical Pings (6.5s)
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].age += FIXED_DT;
      if (this.pings[i].age >= this.pings[i].duration) {
        this.pings.splice(i, 1);
      }
    }

    // Tick Final Kill Slow-Mo Replay timer (3.6s) even while roundOver is true!
    if (this.finalKillReplay && this.finalKillReplay.active) {
      this.finalKillReplay.timer = Math.max(0, this.finalKillReplay.timer - FIXED_DT);
      if (this.finalKillReplay.timer <= 0) {
        this.finalKillReplay.active = false;
      }
    }

    // Step Moral Standing probation drift
    this.moralStanding.step(dt);

    // Step Tournament vote countdown if active
    const votedScenario = this.tournament.step(dt);
    if (votedScenario) {
      this.resetRound(votedScenario, getScenario(votedScenario).attackerFactionDefault);
      return;
    }

    // Update doors smooth swing interpolation
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const target = d.isOpen ? 1 : 0;
      const speed = d.breached ? 6.5 : 4.2;
      if (d.openFraction < target) {
        d.openFraction = Math.min(1, d.openFraction + speed * dt);
      } else if (d.openFraction > target) {
        d.openFraction = Math.max(0, d.openFraction - speed * dt);
      }
    }

    if (this.roundOver) return;

    // 60-Second Pre-Round Planning Phase countdown (match clock & combat paused until 'live')
    if (this.phase === 'planning') {
      this.planningTimer = Math.max(0, this.planningTimer - dt);
      if (this.planningTimer <= 0) {
        this.startRoundNow();
      }
    }

    // Round timer (only counts down once 'live')
    if (this.phase === 'live') {
      this.roundTimeRemaining = Math.max(0, this.roundTimeRemaining - dt);
      if (this.roundTimeRemaining <= 0) {
        if (this.scenario.objectiveType === 'hostage_rescue') {
          this.finishRound('outlaw', 'ROUND TIMER EXPIRED — RATS HELD HOSTAGES');
        } else {
          const defFaction: Faction = this.playerFaction === 'order' ? 'outlaw' : 'order';
          this.finishRound(defFaction, 'ROUND TIMER EXPIRED — DEFENDERS HELD COMPOUND');
        }
        return;
      }
    }

    // Update weapon timers, adrenaline killstreak & hit flashes on all units
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.fireCooldown > 0) u.fireCooldown = Math.max(0, u.fireCooldown - dt);
      if (u.hitFlashTimer > 0) u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
      if (u.adrenalineTimer > 0) u.adrenalineTimer = Math.max(0, u.adrenalineTimer - dt);
      // Crisp recoil recovery & clean reset between bursts
      u.recoilPitch *= Math.pow(0.0002, dt);
      u.recoilYaw *= Math.pow(0.0002, dt);
      if (Math.abs(u.recoilPitch) < 0.0008) u.recoilPitch = 0;
      if (Math.abs(u.recoilYaw) < 0.0008) u.recoilYaw = 0;
      if (u.fireCooldown <= 0) {
        u.shotsFiredBurst = Math.max(0, u.shotsFiredBurst - dt * 15);
      }
      if (u.reloading) {
        const reloadMult = u.adrenalineTimer > 0 ? 2.0 : 1.0;
        u.reloadTimer -= dt * reloadMult;
        if (u.reloadTimer <= 0) {
          const needed = u.magSize - u.ammo;
          const take = Math.min(needed, u.reserveAmmo);
          u.ammo += take;
          u.reserveAmmo -= take;
          u.reloading = false;
          u.reloadTimer = 0;
        }
      }
    }

    if (this.chase.active) {
      this.stepChasePhase(intent, dt);
      return;
    }

    // Global tactical hotkeys (work identically in Top-Down AND FPS)
    if (intent.goCodePressed && this.phase === 'live') {
      this.triggerGoCode();
    }
    if (intent.regroupPressed) {
      this.issueRegroupOrder();
    }

    // Update player commander unit
    this.updatePlayerCommander(intent, mode, dt);

    // During 'planning', players can move around staging, buy gear, plot Top-Down waypoints/stack-ups,
    // and issue Captain Orders while AI units hold staging & exterior doors stay locked!
    if (this.phase === 'planning') {
      return;
    }

    // Update all AI units
    const aiCtx = {
      dt,
      tick: this.tick,
      units: this.units,
      doors: this.doors,
      colliders: this.activeColliders,
      navGrid: this.navGrid,
      objective: this.objective,
      extractionZone: this.map.extractionZone,
      playerFaction: this.playerFaction,
      rand: this.rand,
      smokes: this.smokes,
      bombState: this.bombState,
      kothState: this.kothState,
      onFireWeapon: (shooter: UnitState, aimYaw: number, aimPitch: number) =>
        this.fireHitscanShot(shooter, aimYaw, aimPitch),
      onBreachDoor: (door: DoorState, unit: UnitState) => this.breachDoor(door, unit),
      onPickupObjective: (unit: UnitState) => this.pickupObjective(unit),
      onPlantBomb: (unit: UnitState) => this.plantBomb(unit),
      onDefuseBomb: (unit: UnitState) => this.defuseBomb(unit),
      onThrowSmoke: (unit: UnitState) => this.throwSmokeGrenade(unit),
      onThrowFlashbang: (unit: UnitState) => this.throwFlashbang(unit),
      onNormieEscaped: (normie: UnitState) => {
        this.normiesEscaped++;
        if (!this.objective.alarmTriggered && !this.objective.extracted) {
          // First fleeing Normie raises stealth tension (Heat 1 warning); 2+ escapes trip full QRF Alarm!
          if (this.normiesEscaped < 2) {
            this.objective.heatLevel = Math.max(1, this.objective.heatLevel);
            this.pushAudio('normie_panic', normie.position, 0.85);
            return;
          }
          this.objective.alarmTriggered = true;
          this.objective.heatLevel = 2;
          this.objective.reinforcementCountdown = 10.0;
          this.alarmBeepAccum = 1.6;
          this.pushAudio('alarm_pulse', normie.position, 1.0);
          notifyAIOfSound(
            { x: normie.position.x, z: normie.position.z },
            60,
            this.playerFaction,
            this.units,
            this.doors,
            this.navGrid
          );
        }
      },
    };

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.isPlayerControlled && u.role !== 'hostage') {
        updateUnitAI(u, aiCtx);
      }
    }

    // Update flashbangs, smokes, C4 breaching charges & physical ballistic bullets
    this.stepActiveBullets(dt);
    this.updateFlashbangs(dt);
    this.updateSmokes(dt);
    this.updateC4Charges(dt);

    // Update Hostage Rescue escort following & extraction
    if (this.scenario.objectiveType === 'hostage_rescue') {
      this.updateHostages(dt);
    }

    // Update Enforcer building defenses (Security Cameras & Laser Tripwires)
    this.updateEnforcerDefenses(dt);

    // Update Objective, Alarm/Heat Escalation, Reinforcements, and Extraction Win/Loss
    this.updateObjectiveAndWinConditions(dt);
  }

  private disableSecurityGrid(actor: UnitState): void {
    if (!this.breakerBox || this.breakerBox.disabled) return;
    this.breakerBox.disabled = true;
    this.breakerBox.cooldown = 25.0;
    for (const cam of this.securityCameras) {
      cam.alertProgress = 0;
      cam.detectProgress = 0;
    }
    this.pushAudio('door_breach', this.breakerBox.position, 0.9);
    if (actor.isPlayerControlled) {
      this.awardCash(300);
      this.playerHitMarker = { active: true, killed: true, headshot: false, timer: 0.25 };
      this.lastHitKind = 'kill';
      this.lastHitTick = this.tick;
    }
  }

  private updateEnforcerDefenses(dt: number): void {
    // Security Breaker Box shutdown: disables ALL cameras & lasers for 25s!
    if (this.breakerBox?.disabled) {
      this.breakerBox.cooldown = Math.max(0, this.breakerBox.cooldown - dt);
      if (this.breakerBox.cooldown <= 0) {
        this.breakerBox.disabled = false;
      }
      return;
    }
    // 1. Security Cameras sweep and detect attackers (Rats) in cone -> trips Alarm!
    for (const cam of this.securityCameras) {
      if (!cam.alive) continue;
      cam.yaw = cam.sweepCenter + Math.sin(this.timeSeconds * 0.95) * cam.sweepRange;

      let spotted = false;
      const fwdX = -Math.sin(cam.yaw);
      const fwdZ = -Math.cos(cam.yaw);
      for (const u of this.units) {
        if (!u.alive || u.faction !== this.playerFaction || this.playerFaction === 'order') continue;
        const dx = u.position.x - cam.position.x;
        const dz = u.position.z - cam.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 11.5 || dist < 0.2) continue;
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        if (dot < 0.72) continue; // ~88 deg camera FOV
        if (
          hasLineOfSight(cam.position, getUnitEyePos(u), this.activeColliders, this.doors) &&
          !this.isLineBlockedBySmoke(cam.position, getUnitEyePos(u))
        ) {
          spotted = true;
          break;
        }
      }

      if (spotted) {
        const prevProgress = cam.alertProgress;
        // Generous 3.5s amber warning lock-on window before tripping full alarm!
        cam.alertProgress = Math.min(100, cam.alertProgress + (100 / 3.5) * dt);
        cam.detectProgress = Math.min(1, cam.alertProgress / 100);
        // Periodic amber warning beep at 15%, 45%, 75% so player hears lock-on & can shoot camera
        if (
          (prevProgress < 15 && cam.alertProgress >= 15) ||
          (prevProgress < 45 && cam.alertProgress >= 45) ||
          (prevProgress < 75 && cam.alertProgress >= 75)
        ) {
          this.pushAudio('alarm_pulse', cam.position, 0.45);
        }
        if (cam.alertProgress >= 100 && !this.objective.alarmTriggered) {
          this.objective.alarmTriggered = true;
          this.objective.heatLevel = Math.max(2, this.objective.heatLevel);
          this.objective.reinforcementCountdown = 10.0;
          this.pushAudio('alarm_pulse', cam.position, 1.0);
          notifyAIOfSound(
            { x: cam.position.x, z: cam.position.z },
            60,
            this.playerFaction,
            this.units,
            this.doors,
            this.navGrid
          );
        }
      } else {
        cam.alertProgress = Math.max(0, cam.alertProgress - 45 * dt);
        cam.detectProgress = Math.min(1, cam.alertProgress / 100);
      }
    }

    // 2. Laser Tripwires: upright attackers crossing beam trip Alarm + take 15 shock; crouch/slide slips under!
    for (const laser of this.laserTripwires) {
      if (!laser.active || laser.tripped) continue;
      const segDx = laser.end.x - laser.start.x;
      const segDz = laser.end.z - laser.start.z;
      const segLenSq = segDx * segDx + segDz * segDz || 1;

      for (const u of this.units) {
        if (!u.alive || u.faction !== this.playerFaction || this.playerFaction === 'order') continue;
        // Crouching or sliding passes cleanly UNDER the y=0.88m laser beam!
        if (u.crouching || u.stance === 'sliding') continue;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((u.position.x - laser.start.x) * segDx + (u.position.z - laser.start.z) * segDz) /
              segLenSq
          )
        );
        const cx = laser.start.x + segDx * t;
        const cz = laser.start.z + segDz * t;
        const d = Math.hypot(u.position.x - cx, u.position.z - cz);
        if (d < u.radius + 0.12) {
          laser.tripped = true;
          laser.active = false;
          u.health = Math.max(1, u.health - 15);
          u.hitFlashTimer = 0.25;
          this.pushAudio('alarm_pulse', u.position, 1.0);
          if (!this.objective.alarmTriggered) {
            this.objective.alarmTriggered = true;
            this.objective.heatLevel = Math.max(2, this.objective.heatLevel);
            this.objective.reinforcementCountdown = 10.0;
          }
          notifyAIOfSound(
            { x: cx, z: cz },
            60,
            this.playerFaction,
            this.units,
            this.doors,
            this.navGrid
          );
          break;
        }
      }
    }
  }

  private updateFlashbangs(dt: number): void {
    for (let i = this.flashbangs.length - 1; i >= 0; i--) {
      const fb = this.flashbangs[i];
      if (fb.detonated) {
        fb.detonateAge += dt;
        if (fb.detonateAge > 0.45) {
          this.flashbangs.splice(i, 1);
        }
        continue;
      }

      fb.velocity.y -= 18.0 * dt;
      const nx = fb.position.x + fb.velocity.x * dt;
      const nz = fb.position.z + fb.velocity.z * dt;
      const resolved = resolveCircleWorldCollision(
        { x: nx, z: nz },
        0.16,
        this.activeColliders,
        this.doors,
        fb.position.y
      );
      if (Math.hypot(resolved.x - nx, resolved.z - nz) > 0.01) {
        fb.velocity.x *= -0.45;
        fb.velocity.z *= -0.45;
      }
      fb.position.x = resolved.x;
      fb.position.z = resolved.z;
      fb.position.y += fb.velocity.y * dt;
      if (fb.position.y <= 0.14) {
        fb.position.y = 0.14;
        fb.velocity.y = Math.abs(fb.velocity.y) > 1.2 ? -fb.velocity.y * 0.38 : 0;
        fb.velocity.x *= 0.72;
        fb.velocity.z *= 0.72;
      }

      fb.fuseTimer -= dt;
      if (fb.fuseTimer <= 0) {
        fb.detonated = true;
        fb.detonateAge = 0;
        this.pushAudio('flashbang_pop', fb.position, 1.0);
        notifyAIOfSound(
          { x: fb.position.x, z: fb.position.z },
          24.0,
          fb.throwerFaction,
          this.units,
          this.doors,
          this.navGrid
        );

        // Blind any unit within radius with clean LOS (threshold breach flashes never self-blind the breaching squad!)
        const isBreachFlash = fb.id.startsWith('fb_breach_');
        for (const u of this.units) {
          if (!u.alive || u.role === 'normie' || u.role === 'hostage') continue;
          if (isBreachFlash && u.faction === fb.throwerFaction) continue;
          const dist = Math.hypot(u.position.x - fb.position.x, u.position.z - fb.position.z);
          if (dist > fb.radius) continue;
          const eye = getUnitEyePos(u);
          if (hasLineOfSight(fb.position, eye, this.activeColliders, this.doors)) {
            // Friendly thrower gets shorter self-blind; enemies get full 3.2s blind!
            const dur = u.faction === fb.throwerFaction ? 1.1 : 3.2;
            u.blindedTimer = Math.max(u.blindedTimer, dur);
          }
        }
      }
    }
  }

  private updateSmokes(dt: number): void {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      if (s.deployed) {
        s.age += dt;
        if (s.age >= s.duration) {
          this.smokes.splice(i, 1);
        }
        continue;
      }

      s.velocity.y -= 18.0 * dt;
      const nx = s.position.x + s.velocity.x * dt;
      const nz = s.position.z + s.velocity.z * dt;
      const resolved = resolveCircleWorldCollision(
        { x: nx, z: nz },
        0.16,
        this.activeColliders,
        this.doors,
        s.position.y
      );
      if (Math.hypot(resolved.x - nx, resolved.z - nz) > 0.01) {
        s.velocity.x *= -0.4;
        s.velocity.z *= -0.4;
      }
      s.position.x = resolved.x;
      s.position.z = resolved.z;
      s.position.y += s.velocity.y * dt;
      if (s.position.y <= 0.14) {
        s.position.y = 0.14;
        s.velocity.y = Math.abs(s.velocity.y) > 1.0 ? -s.velocity.y * 0.35 : 0;
        s.velocity.x *= 0.68;
        s.velocity.z *= 0.68;
      }

      s.fuseTimer -= dt;
      if (s.fuseTimer <= 0) {
        s.deployed = true;
        s.age = 0;
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.velocity.z = 0;
        this.pushAudio('near_miss', s.position, 0.9);
        notifyAIOfSound(
          { x: s.position.x, z: s.position.z },
          14.0,
          s.throwerFaction,
          this.units,
          this.doors,
          this.navGrid
        );
      }
    }
  }

  private updateC4Charges(dt: number): void {
    for (let i = this.c4Events.length - 1; i >= 0; i--) {
      const c4 = this.c4Events[i];
      if (c4.detonated) {
        c4.detonateAge += dt;
        if (c4.detonateAge >= 0.65) {
          this.c4Events.splice(i, 1);
        }
        continue;
      }

      const prevFuse = c4.fuseTimer;
      c4.fuseTimer -= dt;
      if ((prevFuse > 0.9 && c4.fuseTimer <= 0.9) || (prevFuse > 0.4 && c4.fuseTimer <= 0.4)) {
        this.pushAudio('alarm_pulse', c4.position, 0.55);
      }

      if (c4.fuseTimer <= 0) {
        c4.detonated = true;
        c4.detonateAge = 0;

        // Shatter door or soft wall & rebake NavGrid
        if (c4.targetKind === 'soft_wall') {
          this.breachSoftWall(c4.targetId);
        } else {
          const door = this.doors.find((d) => d.id === c4.targetId);
          if (door) {
            door.isOpen = true;
            door.openFraction = 1;
            door.breached = true;
          }
          this.pushAudio('wall_breach', c4.position, 1.0);
        }

        // C4 blast instantly shatters any destructible glass or cover within blastRadius!
        for (const col of this.activeColliders) {
          if (!col.destructible || col.breached) continue;
          const cx = (col.minX + col.maxX) * 0.5;
          const cz = (col.minZ + col.maxZ) * 0.5;
          if (Math.hypot(cx - c4.position.x, cz - c4.position.z) <= c4.blastRadius) {
            this.damageDestructibleCollider(col, 999);
          }
        }

        notifyAIOfSound(
          { x: c4.position.x, z: c4.position.z },
          32.0,
          c4.planterFaction,
          this.units,
          this.doors,
          this.navGrid
        );

        const planter = this.units.find((u) => u.id === c4.planterId);
        const cmd = this.getCommander();
        if (
          this.humanPlayerIds.length <= 1 &&
          cmd &&
          Math.hypot(cmd.position.x - c4.position.x, cmd.position.z - c4.position.z) <= 8.0
        ) {
          this.entrySlowMoTimer = 0.65;
        }
        // Concuss & deal up to 85 blast damage to enemies within 4.5m!
        for (const victim of this.units) {
          if (!victim.alive || victim.faction === c4.planterFaction) continue;
          if (victim.role === 'normie' || victim.role === 'vip' || victim.role === 'hostage') continue;
          const dist = Math.hypot(
            victim.position.x - c4.position.x,
            victim.position.z - c4.position.z
          );
          if (dist > c4.blastRadius) continue;

          const falloff = Math.max(0.4, 1 - (dist / c4.blastRadius) * 0.6);
          const dmg = Math.round(85 * falloff);
          victim.health = Math.max(0, victim.health - dmg);
          victim.hitFlashTimer = 0.24;
          victim.blindedTimer = Math.max(victim.blindedTimer, 2.4);

          if (planter) {
            this.roundDamageByUnit.set(
              planter.id,
              (this.roundDamageByUnit.get(planter.id) ?? 0) + dmg
            );
          }

          let killed = false;
          if (victim.health <= 0) {
            victim.alive = false;
            victim.aiState = 'DEAD';
            killed = true;
            if (victim.carryingObjective) this.dropObjective(victim);
            if (planter) {
              planter.kills++;
              const killWindow = this.unitKillTimestamps.get(planter.id) ?? [];
              killWindow.push(this.timeSeconds);
              const recent = killWindow.filter((t) => this.timeSeconds - t <= 10.0);
              if (recent.length >= 3) {
                planter.adrenalineTimer = 8.0;
                this.unitKillTimestamps.set(planter.id, []);
                this.pushAudio('getaway_trigger', planter.position, 0.95);
                if (planter.isPlayerControlled) this.awardCash(200);
              } else {
                this.unitKillTimestamps.set(planter.id, recent);
              }
              this.killFeed.unshift({
                id: `kf_${++this.eventCounter}`,
                time: this.timeSeconds,
                killerCallsign: planter.callsign,
                killerFaction: planter.faction,
                victimCallsign: victim.callsign,
                victimFaction: victim.faction,
                headshot: false,
              });
              if (this.killFeed.length > 6) this.killFeed.length = 6;
              if (planter.isPlayerControlled) {
                this.awardCash(350);
              }
            }
          }

          this.recentDamage.push({
            id: `dmg_${++this.eventCounter}`,
            position: { x: victim.position.x, y: 1.4, z: victim.position.z },
            amount: dmg,
            headshot: false,
            killed,
            timestamp: this.timeSeconds,
          });

          if (planter?.isPlayerControlled) {
            this.playerHitMarker = {
              active: true,
              killed,
              headshot: false,
              timer: killed ? 0.3 : 0.18,
            };
            this.pushAudio(killed ? 'kill_confirm' : 'hit_body', victim.position, 1.0);
          }
        }
      }
    }
  }

  private updateHostages(dt: number): void {
    const ez = this.map.extractionZone;
    for (const h of this.units) {
      if (h.role !== 'hostage' || !h.alive || h.hostageRescued) continue;

      if (!h.hostageFollowingId) {
        h.velocity.x = 0;
        h.velocity.z = 0;
        h.crouching = true;
        h.stance = 'crouching';
        h.aiState = 'NORMIE_COWER';
        continue;
      }

      const leader = this.units.find((u) => u.id === h.hostageFollowingId && u.alive);
      if (!leader) {
        h.hostageFollowingId = null;
        h.crouching = true;
        h.stance = 'crouching';
        h.aiState = 'NORMIE_COWER';
        continue;
      }

      h.crouching = false;
      h.stance = 'standing';
      h.aiState = 'FOLLOW_WAYPOINT';

      const dx = leader.position.x - h.position.x;
      const dz = leader.position.z - h.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 1.35) {
        // Re-plan path occasionally when leader is farther away or behind walls
        if (dist > 2.4 && (h.path.length === 0 || this.tick % 20 === 0)) {
          h.path = this.navGrid.findPath(
            { x: h.position.x, z: h.position.z },
            { x: leader.position.x, z: leader.position.z },
            this.doors,
            false
          );
          h.pathIndex = 0;
        }
        let tx = leader.position.x;
        let tz = leader.position.z;
        if (h.path.length > 0 && h.pathIndex < h.path.length) {
          const wp = h.path[h.pathIndex];
          if (Math.hypot(wp.x - h.position.x, wp.z - h.position.z) < 0.55) {
            h.pathIndex++;
          }
          if (h.pathIndex < h.path.length) {
            tx = h.path[h.pathIndex].x;
            tz = h.path[h.pathIndex].z;
          }
        }
        const mdx = tx - h.position.x;
        const mdz = tz - h.position.z;
        const mLen = Math.hypot(mdx, mdz) || 1;
        const speed = 4.15;
        const nextPos = resolveCircleWorldCollision(
          { x: h.position.x + (mdx / mLen) * speed * dt, z: h.position.z + (mdz / mLen) * speed * dt },
          h.radius,
          this.activeColliders,
          this.doors
        );
        h.velocity.x = (nextPos.x - h.position.x) / dt;
        h.velocity.z = (nextPos.z - h.position.z) / dt;
        h.position.x = nextPos.x;
        h.position.z = nextPos.z;
        h.yaw = Math.atan2(-mdx, -mdz);
      } else {
        h.velocity.x = 0;
        h.velocity.z = 0;
      }

      // Check Extraction Bay rescue!
      if (
        h.position.x >= ez.minX &&
        h.position.x <= ez.maxX &&
        h.position.z >= ez.minZ &&
        h.position.z <= ez.maxZ
      ) {
        h.hostageRescued = true;
        h.hostageFollowingId = null;
        h.velocity.x = 0;
        h.velocity.z = 0;
        h.aiState = 'IDLE';
        this.pushAudio('bag_pickup', h.position, 1.0);
        if (this.playerFaction === 'order') {
          this.awardCash(400);
          this.moralStanding.applyShift(+12, `Rescued ${h.callsign}`, this.tick);
        }
      }
    }
  }

  private updatePlayerCommander(intent: InputIntent, mode: 'topdown' | 'fps', dt: number): void {
    const cmd = this.getCommander();
    if (!cmd.alive) {
      cmd.ads = false;
      cmd.adsBlend = 0;
      this.reconState.active = false;
      this.contextualPrompt = 'COMMANDER DOWN — PRESS [F5] TO RESET OR [TAB] FOR OVERVIEW';
      this.aimedDoorId = null;
      return;
    }

    if (mode === 'fps') {
      // Live Planning & Live-Bought Recon Mode (Recon Drone / CCTV cameras)
      if ((this.phase === 'planning' || this.phase === 'live') && this.reconState.active) {
        cmd.velocity.x = 0;
        cmd.velocity.z = 0;
        cmd.sprinting = false;
        cmd.crouching = true;
        cmd.ads = false;
        if (this.reconState.mode === 'drone') {
          const verticalInput = (intent.fireHeld ? 1 : 0) - (intent.adsHeld ? 1 : 0);
          this.stepReconDrone(
            intent.moveForward,
            intent.moveRight,
            intent.yaw,
            dt,
            verticalInput,
            intent.pitch
          );
          this.contextualPrompt = 'RECON DRONE LIVE — [WASD] FLY  |  [LMB/RMB] UP/DOWN  |  [V] EXIT DRONE';
        } else {
          if (intent.interactPressed) this.cycleCctvCamera(1);
          if (intent.regroupPressed) this.cycleCctvCamera(-1);
          const cam = this.securityCameras[this.reconState.activeCamIdx];
          if (cam && cam.alive) {
            for (const u of this.units) {
              if (!u.alive || u.faction === this.playerFaction || u.role === 'normie' || u.role === 'vip' || u.role === 'hostage') continue;
              if (this.reconState.taggedUnitIds.includes(u.id)) continue;
              if (
                Math.hypot(u.position.x - cam.position.x, u.position.z - cam.position.z) <= 16.0 &&
                hasLineOfSight(cam.position, getUnitEyePos(u), this.activeColliders, this.doors)
              ) {
                this.reconState.taggedUnitIds.push(u.id);
              }
            }
          }
          this.contextualPrompt = `CCTV CAM #${this.reconState.activeCamIdx + 1} — [Q]/[E] SWITCH CAM  |  [V] EXIT CCTV  |  [F4] READY UP`;
        }
        return;
      }

      cmd.yaw = intent.yaw;
      cmd.pitch = Math.max(-1.42, Math.min(1.42, intent.pitch));

      const fwd = forwardFromYawPitch(cmd.yaw, 0);
      const right = rightFromYaw(cmd.yaw);

      // 1. Active Cover Vault arc (smooth 0.34s hop cleanly over waist-high cover!)
      if (cmd.vaultTimer > 0) {
        cmd.vaultTimer = Math.max(0, cmd.vaultTimer - dt);
        const t = 1 - cmd.vaultTimer / 0.34;
        cmd.position.x = cmd.vaultStart.x + (cmd.vaultEnd.x - cmd.vaultStart.x) * t;
        cmd.position.z = cmd.vaultStart.z + (cmd.vaultEnd.z - cmd.vaultStart.z) * t;
        cmd.position.y = Math.sin(t * Math.PI) * 1.12;
        cmd.grounded = cmd.vaultTimer <= 0;
        cmd.crouching = false;
        cmd.sprinting = false;
        cmd.stance = 'vaulting';
        if (cmd.vaultTimer <= 0) {
          cmd.position.y = 0;
          cmd.grounded = true;
        }
      } else {
        // Trigger Cover Vault OR Jump on Space!
        if (intent.jumpPressed && cmd.grounded) {
          const vaultEnd =
            intent.moveForward > -0.1
              ? findVaultableCoverAhead(
                  cmd.position,
                  cmd.yaw,
                  cmd.radius,
                  this.activeColliders,
                  this.doors
                )
              : null;
          if (vaultEnd) {
            cmd.vaultStart = { ...cmd.position };
            cmd.vaultEnd = vaultEnd;
            cmd.vaultTimer = 0.34;
            cmd.slideTimer = 0;
            cmd.grounded = false;
            cmd.stance = 'vaulting';
            this.pushAudio('door_open', cmd.position, 0.7);
          } else {
            // Crisp vertical jump!
            cmd.velocity.y = 6.9;
            cmd.grounded = false;
            cmd.slideTimer = 0;
            cmd.stance = 'airborne';
          }
        }

        if (cmd.vaultTimer <= 0) {
          // Trigger Tactical Slide when pressing Crouch (Ctrl/C) while sprinting!
          if (
            intent.crouchJustPressed &&
            cmd.grounded &&
            cmd.slideTimer <= 0 &&
            intent.sprint &&
            intent.moveForward > 0.2
          ) {
            cmd.slideTimer = 0.52;
            const sx = fwd.x * intent.moveForward + right.x * intent.moveRight;
            const sz = fwd.z * intent.moveForward + right.z * intent.moveRight;
            const sl = Math.hypot(sx, sz) || 1;
            cmd.slideDir = { x: sx / sl, z: sz / sl };
            this.pushAudio('door_open', cmd.position, 0.55);
          }

          // Vertical gravity physics
          if (!cmd.grounded) {
            cmd.velocity.y -= 22.0 * dt;
            cmd.position.y += cmd.velocity.y * dt;
            if (cmd.position.y <= 0) {
              cmd.position.y = 0;
              cmd.velocity.y = 0;
              cmd.grounded = true;
            }
          }

          // Horizontal movement (Slide vs Sprint vs Walk vs Crouch)
          if (cmd.slideTimer > 0) {
            cmd.slideTimer = Math.max(0, cmd.slideTimer - dt);
            const slideSpeed = 3.8 + (cmd.slideTimer / 0.52) * 5.2; // Punchy 9.0 m/s burst tapering down
            cmd.crouching = true;
            cmd.sprinting = false;
            cmd.height = 1.02;
            cmd.stance = 'sliding';
            const nextPos = resolveCircleWorldCollision(
              {
                x: cmd.position.x + cmd.slideDir.x * slideSpeed * dt,
                z: cmd.position.z + cmd.slideDir.z * slideSpeed * dt,
              },
              cmd.radius,
              this.activeColliders,
              this.doors,
              cmd.position.y
            );
            cmd.velocity.x = (nextPos.x - cmd.position.x) / dt;
            cmd.velocity.z = (nextPos.z - cmd.position.z) / dt;
            cmd.position.x = nextPos.x;
            cmd.position.z = nextPos.z;
          } else {
            cmd.crouching = intent.crouch && cmd.grounded;
            cmd.height = cmd.crouching ? 1.15 : 1.75;
            cmd.sprinting =
              intent.sprint &&
              !cmd.crouching &&
              intent.moveForward > 0.2 &&
              !intent.fireHeld &&
              !intent.adsHeld &&
              cmd.grounded;
            cmd.stance = !cmd.grounded
              ? 'airborne'
              : cmd.crouching
                ? 'crouching'
                : cmd.sprinting
                  ? 'sprinting'
                  : 'standing';

            // Update Right-Click ADS / Tactical Zoom state before speed & spread calculations
            const adsCanHold =
              !cmd.sprinting && cmd.slideTimer <= 0 && cmd.vaultTimer <= 0 && !cmd.reloading;
            const adsActive = Boolean(intent.adsHeld) && adsCanHold;
            cmd.ads = adsActive;
            const prevAdsBlend = Number.isFinite(cmd.adsBlend) ? (cmd.adsBlend as number) : 0;
            const adsInRate = cmd.weaponId === 'sniper' ? 5.2 : 7.5;
            cmd.adsBlend = adsActive
              ? Math.min(1, prevAdsBlend + dt * adsInRate)
              : Math.max(0, prevAdsBlend - dt * 9.0);

            const baseSpeed = cmd.crouching
              ? PLAYER_CROUCH_SPEED
              : cmd.sprinting
                ? PLAYER_SPRINT_SPEED
                : PLAYER_WALK_SPEED;
            const adrenalineMult = cmd.adrenalineTimer > 0 ? 1.14 : 1.0;
            const killBurstMult = this.killSpeedTimer > 0 ? 1.12 : 1.0;
            const adsSpeedMult = 1 - 0.25 * cmd.adsBlend;
            const weaponMoveMult = getWeapon(cmd.weaponId).moveSpeedMult ?? 1.0;
            const bagCarryMult = this.moralStanding.getActivePerk().bagCarrySpeedMult;
            const speed =
              (cmd.carryingObjective ? baseSpeed * bagCarryMult : baseSpeed) *
              adrenalineMult *
              killBurstMult *
              adsSpeedMult *
              weaponMoveMult;

            let mx = fwd.x * intent.moveForward + right.x * intent.moveRight;
            let mz = fwd.z * intent.moveForward + right.z * intent.moveRight;
            const mLen = Math.hypot(mx, mz);
            if (mLen > 1) {
              mx /= mLen;
              mz /= mLen;
            }

            // Snappy FPS ground acceleration + instant counter-strafe stop on key release (zero floaty drift!)
            let vx = cmd.velocity.x;
            let vz = cmd.velocity.z;
            if (mLen < 0.01) {
              if (cmd.grounded) {
                vx = 0;
                vz = 0;
              } else {
                vx *= Math.pow(0.25, dt);
                vz *= Math.pow(0.25, dt);
              }
            } else {
              const targetVx = mx * speed;
              const targetVz = mz * speed;
              const accel = cmd.grounded ? 26.0 : 10.0;
              const blend = Math.min(1, accel * dt);
              vx += (targetVx - vx) * blend;
              vz += (targetVz - vz) * blend;
            }

            const nextPos = resolveCircleWorldCollision(
              { x: cmd.position.x + vx * dt, z: cmd.position.z + vz * dt },
              cmd.radius,
              this.activeColliders,
              this.doors,
              cmd.position.y
            );

            cmd.velocity.x = mLen < 0.01 && cmd.grounded ? 0 : (nextPos.x - cmd.position.x) / dt;
            cmd.velocity.z = mLen < 0.01 && cmd.grounded ? 0 : (nextPos.z - cmd.position.z) / dt;
            cmd.position.x = nextPos.x;
            cmd.position.z = nextPos.z;
          }
        }
      }

      // Ensure ADS smoothly cancels during slide or vault frames
      if (cmd.slideTimer > 0 || cmd.vaultTimer > 0) {
        cmd.ads = false;
        const prevAdsBlend = Number.isFinite(cmd.adsBlend) ? (cmd.adsBlend as number) : 0;
        cmd.adsBlend = Math.max(0, prevAdsBlend - dt * 9.0);
      }

      // Dynamic CS-style weapon spread based on equipped WeaponSpec + ADS tightening
      const wSpec = getWeapon(cmd.weaponId);
      const adsBlend = Number.isFinite(cmd.adsBlend) ? (cmd.adsBlend as number) : 0;
      const moveSpeed = Math.hypot(cmd.velocity.x, cmd.velocity.z);
      const baseSpread = cmd.crouching ? wSpec.baseSpread * 0.55 : wSpec.baseSpread;
      const airSpread = !cmd.grounded ? 0.024 : 0;
      const moveSpread = (moveSpeed / PLAYER_SPRINT_SPEED) * 0.022 * wSpec.moveSpreadMult;
      const burstSpread = Math.min(0.028, cmd.shotsFiredBurst * 0.0045);
      const rawSpread = baseSpread + moveSpread + burstSpread + airSpread;
      cmd.spreadRad = adsBlend > 0.1 ? rawSpread * (1 - 0.6 * adsBlend) : rawSpread;

      if (cmd.blindedTimer > 0) {
        cmd.blindedTimer = Math.max(0, cmd.blindedTimer - dt);
      }

      // Smooth Tactical Lean Left/Right (-1..+1); cancels during sprint/slide/vault/airborne (guarded against NaN)
      if (!Number.isFinite(cmd.lean)) cmd.lean = 0;
      const canLean =
        cmd.grounded && !cmd.sprinting && cmd.slideTimer <= 0 && cmd.vaultTimer <= 0;
      const rawLean = Number.isFinite(intent.leanInput) ? (intent.leanInput as number) : 0;
      const targetLean = canLean ? Math.max(-1, Math.min(1, rawLean)) : 0;
      const leanDelta = targetLean - cmd.lean;
      const leanStep = 10.0 * dt;
      if (Math.abs(leanDelta) <= leanStep) {
        cmd.lean = targetLean;
      } else {
        cmd.lean += Math.sign(leanDelta) * leanStep;
      }

      const isPlanning = this.phase === 'planning';

      // [X] Throw Tactical Flashbang (disabled during Planning Phase)
      if (!isPlanning && intent.flashbangPressed && cmd.flashbangs > 0) {
        this.throwFlashbang(cmd);
      }

      // [H] Throw Tactical Smoke Grenade (disabled during Planning Phase)
      if (!isPlanning && intent.smokePressed && cmd.smokes > 0) {
        this.throwSmokeGrenade(cmd);
      }

      // [4] Plant Tactical C4 Breaching Charge on aimed soft wall or closed door within 3.0m
      if (!isPlanning && intent.c4Pressed && (cmd.c4Charges ?? 0) > 0) {
        this.triggerC4Breach(cmd);
      }

      // Reload
      if (intent.reloadPressed && !cmd.reloading && cmd.ammo < cmd.magSize && cmd.reserveAmmo > 0) {
        cmd.reloading = true;
        cmd.reloadTimer = cmd.reloadDuration;
        this.pushAudio('reload', cmd.position, 0.85);
      }

      // Fire weapon (disabled during Planning Phase)
      if (!isPlanning && (intent.fireHeld || intent.fireJustPressed) && !cmd.reloading && cmd.fireCooldown <= 0) {
        if (cmd.ammo > 0) {
          const jitterYaw = (this.rand() - 0.5) * 2 * cmd.spreadRad;
          const jitterPitch = (this.rand() - 0.5) * 2 * cmd.spreadRad;
          this.fireHitscanShot(
            cmd,
            cmd.yaw + cmd.recoilYaw + jitterYaw,
            cmd.pitch + cmd.recoilPitch + jitterPitch
          );
          cmd.shotsFiredBurst = Math.min(8, cmd.shotsFiredBurst + 1);
          // Crisp controllable vertical recoil kick scaled by equipped weapon, ADS & suppressor
          const adsRecoilMult = adsBlend > 0.1 ? 1 - 0.35 * adsBlend : 1.0;
          const supRecoilMult = cmd.attachments?.suppressor ? 0.88 : 1.0;
          const rKick = wSpec.recoilPitch * adsRecoilMult * supRecoilMult;
          cmd.recoilPitch = Math.min(0.11, cmd.recoilPitch + (cmd.crouching ? rKick * 0.72 : rKick));
          cmd.recoilYaw += (this.rand() - 0.5) * 0.009 * adsRecoilMult * supRecoilMult;
        } else if (cmd.reserveAmmo > 0) {
          cmd.reloading = true;
          cmd.reloadTimer = cmd.reloadDuration;
          this.pushAudio('reload', cmd.position, 0.85);
        }
      }

      // Contextual Long-Range (28m LOS) Door, Floor Point, Soft Wall, Hostage, Normie & Objective detection
      const eye = this.getEffectiveEyePos(cmd);
      const aimDir = forwardFromYawPitch(cmd.yaw, cmd.pitch);
      const aimResult = this.getAimedDoorAndPoint(eye, aimDir);
      const aimedDoor = aimResult.door;
      this.aimedDoorId = aimedDoor ? aimedDoor.id : null;
      this.aimedDoorLabel = aimedDoor ? aimedDoor.label : null;
      this.aimedDoorDist = aimResult.doorDist;
      this.aimedPoint = aimResult.aimedPoint;
      const canManuallyToggleDoor = aimedDoor !== null && (aimResult.doorDist ?? 99) <= 2.6;

      const aimedSoftWall = raycastAimedSoftWall(eye, aimDir, 3.2, this.activeColliders, this.doors);
      this.aimedSoftWallId = aimedSoftWall ? aimedSoftWall.id : null;

      let nearbyHostage: UnitState | undefined;
      if (this.scenario.objectiveType === 'hostage_rescue' && this.playerFaction === 'order') {
        let bestUnfollowed: UnitState | undefined;
        let bestUnfollowedDist = 2.6;
        let bestFollowed: UnitState | undefined;
        let bestFollowedDist = 2.6;
        for (const u of this.units) {
          if (!u.alive || u.role !== 'hostage' || u.hostageRescued) continue;
          const d = Math.hypot(u.position.x - cmd.position.x, u.position.z - cmd.position.z);
          if (d >= 2.6) continue;
          if (!u.hostageFollowingId) {
            if (d < bestUnfollowedDist) {
              bestUnfollowedDist = d;
              bestUnfollowed = u;
            }
          } else if (d < bestFollowedDist) {
            bestFollowedDist = d;
            bestFollowed = u;
          }
        }
        nearbyHostage = bestUnfollowed ?? bestFollowed;
      }

      const nearbyNormie = this.units.find(
        (u) =>
          u.alive &&
          u.role === 'normie' &&
          Math.hypot(u.position.x - cmd.position.x, u.position.z - cmd.position.z) < 2.4
      );

      const distToBag = Math.hypot(
        this.objective.position.x - cmd.position.x,
        this.objective.position.z - cmd.position.z
      );
      const canGrabBag =
        (this.objective.type === 'vault_bag' ||
          this.objective.type === 'vehicle_escape' ||
          (this.objective.type === 'hostage_rescue' && this.playerFaction === 'outlaw')) &&
        !this.objective.extracted &&
        this.objective.carrierId === null &&
        distToBag < 2.2;

      const vaultPrompt =
        cmd.grounded &&
        findVaultableCoverAhead(cmd.position, cmd.yaw, cmd.radius, this.activeColliders, this.doors) !==
          null;

      const nearbyLaser = this.laserTripwires.find((l) => {
        if (!l.active) return false;
        const dStart = Math.hypot(l.start.x - cmd.position.x, l.start.z - cmd.position.z);
        const dEnd = Math.hypot(l.end.x - cmd.position.x, l.end.z - cmd.position.z);
        const dMid = Math.hypot(
          (l.start.x + l.end.x) / 2 - cmd.position.x,
          (l.start.z + l.end.z) / 2 - cmd.position.z
        );
        return Math.min(dStart, dEnd, dMid) < 2.4;
      });

      const selectedTargets = this.getSelectedAIUnits();
      const selectedLabel =
        selectedTargets.length > 1
          ? 'SQUAD'
          : selectedTargets[0]?.callsign ?? 'SQUAD';

      const canPlantBomb =
        this.bombState !== null &&
        !this.bombState.planted &&
        this.playerFaction === 'outlaw' &&
        Math.hypot(
          this.bombState.sitePos.x - cmd.position.x,
          this.bombState.sitePos.z - cmd.position.z
        ) < 2.6;

      const canDefuseBomb =
        this.bombState !== null &&
        this.bombState.planted &&
        !this.bombState.defused &&
        !this.bombState.exploded &&
        this.playerFaction === 'order' &&
        Math.hypot(
          this.bombState.sitePos.x - cmd.position.x,
          this.bombState.sitePos.z - cmd.position.z
        ) < 2.6;

      const nearBreakerBox =
        this.breakerBox !== null &&
        !this.breakerBox.disabled &&
        Math.hypot(
          this.breakerBox.position.x - cmd.position.x,
          this.breakerBox.position.z - cmd.position.z
        ) < 2.6;

      if (canDefuseBomb) {
        this.contextualPrompt = `[E] DEFUSE BOMB (${Math.ceil(this.bombState!.timer)}s LEFT)`;
      } else if (canPlantBomb) {
        this.contextualPrompt = '[E] PLANT 35s BOMB AT VAULT SITE (+$300)';
      } else if (nearBreakerBox && !isPlanning) {
        this.contextualPrompt = '[E] DISABLE SECURITY BREAKER BOX (25s GRID SHUTDOWN +$300)';
      } else if (nearbyHostage) {
        this.contextualPrompt =
          nearbyHostage.hostageFollowingId === cmd.id
            ? `[E] HOLD ${nearbyHostage.callsign} HERE  |  ESCORT TO EXTRACTION BAY`
            : `[E] ESCORT ${nearbyHostage.callsign} TO EXTRACTION BAY (+$400)`;
      } else if (canGrabBag) {
        this.contextualPrompt = '[E] GRAB VAULT BAG (TRIPS ALARM)';
      } else if (nearbyLaser) {
        this.contextualPrompt = '[E] DISARM LASER TRIPWIRE (+$150)  |  OR CROUCH/SLIDE UNDER';
      } else if (aimedSoftWall) {
        this.contextualPrompt =
          !isPlanning && (cmd.c4Charges ?? 0) > 0
            ? '[E] BREACH SOFT WALL  |  [4] PLANT C4 CHARGE'
            : '[E] BREACH SOFT WALL (BLOWS 2m OPENING)';
      } else if (nearbyNormie) {
        this.contextualPrompt =
          this.playerFaction === 'order'
            ? this.securedNormieIds.has(nearbyNormie.id)
              ? `${nearbyNormie.callsign} SECURED`
              : `[E] SECURE ${nearbyNormie.callsign} (+8 ENFORCER MORAL)`
            : `[E] INTIMIDATE ${nearbyNormie.callsign} DOWN (DELAY ALARM)`;
      } else if (cmd.carryingObjective && canManuallyToggleDoor && aimedDoor) {
        this.contextualPrompt = `[E] ${aimedDoor.isOpen ? 'CLOSE' : 'OPEN'} ${aimedDoor.label}  |  [F] STACK ${selectedLabel}  |  [G] GO-CODE`;
      } else if (cmd.carryingObjective) {
        this.contextualPrompt = '[E] DROP VAULT BAG  |  SPRINT TO GREEN EXTRACTION BAY';
      } else if (canManuallyToggleDoor && aimedDoor) {
        if (isPlanning && aimedDoor.isExterior) {
          this.contextualPrompt = `LOCKED DURING PLANNING — [F] PLAN STACK ${selectedLabel}  |  [F4] READY UP`;
        } else {
          this.contextualPrompt = `[E] ${aimedDoor.isOpen ? 'CLOSE' : 'OPEN'} ${aimedDoor.label}  |  [F] STACK ${selectedLabel}  |  [G] GO-CODE`;
        }
      } else if (aimedDoor) {
        this.contextualPrompt = `[F] STACK ${selectedLabel} → ${aimedDoor.label} (${Math.round(aimResult.doorDist ?? 0)}m)  |  ${isPlanning ? '[F4] READY UP' : '[G] GO-CODE'}`;
      } else if (vaultPrompt) {
        this.contextualPrompt = '[SPACE] VAULT COVER';
      } else {
        this.contextualPrompt = null;
      }

      // [E] Interact: Bomb Plant/Defuse, Hostage Escort, Vault Bag, Soft Wall Breach, Normie Secure/Intimidate, or Close-Range Door (<= 2.6m)
      if (intent.interactPressed) {
        if (canDefuseBomb && !isPlanning) {
          this.defuseBomb(cmd);
        } else if (canPlantBomb && !isPlanning) {
          this.plantBomb(cmd);
        } else if (nearBreakerBox && !isPlanning) {
          this.disableSecurityGrid(cmd);
        } else if (nearbyHostage && !isPlanning) {
          nearbyHostage.hostageFollowingId =
            nearbyHostage.hostageFollowingId === cmd.id ? null : cmd.id;
          nearbyHostage.crouching = nearbyHostage.hostageFollowingId === null;
          this.pushAudio('go_code', nearbyHostage.position, 0.85);
        } else if (canGrabBag && !isPlanning) {
          this.pickupObjective(cmd);
        } else if (nearbyLaser && !isPlanning) {
          nearbyLaser.active = false;
          this.awardCash(150);
          this.pushAudio('go_code', cmd.position, 0.8);
        } else if (aimedSoftWall && !isPlanning) {
          this.breachSoftWall(aimedSoftWall.id);
        } else if (nearbyNormie && !isPlanning) {
          nearbyNormie.aiState = 'NORMIE_COWER';
          nearbyNormie.crouching = true;
          nearbyNormie.alertTimer = 18.0;
          nearbyNormie.path = [];
          this.pushAudio('normie_panic', nearbyNormie.position, 0.8);
          if (this.playerFaction === 'order' && !this.securedNormieIds.has(nearbyNormie.id)) {
            this.securedNormieIds.add(nearbyNormie.id);
            this.awardCash(250);
            this.moralStanding.applyShift(+8, `Secured ${nearbyNormie.callsign}`, this.tick);
          }
        } else if (canManuallyToggleDoor && aimedDoor) {
          if (!(isPlanning && aimedDoor.isExterior)) {
            this.toggleDoorManual(aimedDoor, cmd);
          }
        } else if (cmd.carryingObjective) {
          this.dropObjective(cmd);
        }
      }

      // [F] Point-and-Direct Squad Command: Stack ONLY selected squadmate(s) on aimed door (up to 28m LOS),
      // OR Move & Hold Angle at aimed floor/cover point (works for both AI & Human teammates)!
      if (intent.squadOrderPressed) {
        this.orderContextualSquad();
      }
    } else {
      // In Top-Down mode, commander stands still holding position (never resets or teleports!)
      cmd.velocity.x = 0;
      cmd.velocity.z = 0;
      cmd.sprinting = false;
      cmd.ads = false;
      cmd.adsBlend = 0;
      this.contextualPrompt = null;
      this.aimedDoorId = null;
      this.aimedDoorLabel = null;
      this.aimedDoorDist = null;
      this.aimedPoint = null;
      this.aimedSoftWallId = null;
    }
  }

  private fireHitscanShot(shooter: UnitState, aimYaw: number, aimPitch: number): void {
    const spec = getWeapon(shooter.weaponId);
    shooter.ammo = Math.max(0, shooter.ammo - 1);
    shooter.fireCooldown = shooter.isPlayerControlled ? spec.fireInterval : 0.16;

    const origin = this.getEffectiveEyePos(shooter);
    const pelletCount = shooter.isPlayerControlled ? spec.pellets : 1;
    const baseBodyDmg = shooter.attachments?.suppressor
      ? Math.max(1, Math.round(spec.bodyDamage * 0.95))
      : spec.bodyDamage;

    for (let p = 0; p < pelletCount; p++) {
      const pYaw = aimYaw + (pelletCount > 1 ? (this.rand() - 0.5) * 2 * spec.pelletSpread : 0);
      const pPitch = aimPitch + (pelletCount > 1 ? (this.rand() - 0.5) * 2 * spec.pelletSpread : 0);
      const dir = forwardFromYawPitch(pYaw, pPitch);
      const speed = spec.muzzleVelocity || 160;

      this.activeBullets.push({
        id: `bul_${++this.eventCounter}`,
        shooterId: shooter.id,
        shooterFaction: shooter.faction,
        weaponId: shooter.weaponId,
        position: { ...origin },
        prevPosition: { ...origin },
        velocity: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
        speed,
        baseSpeed: speed,
        damage: baseBodyDmg,
        headDamage: spec.headDamage,
        penetrated: false,
        age: 0,
        maxAge: 1.25,
      });
    }

    this.pushAudio(
      shooter.isPlayerControlled ? 'gunshot_player' : 'gunshot_ai',
      shooter.position,
      shooter.isPlayerControlled ? 1.0 : 0.88
    );

    const gunfireNoiseRadius = shooter.attachments?.suppressor ? 18.5 * 0.4 : 18.5;
    notifyAIOfSound(
      { x: shooter.position.x, z: shooter.position.z },
      gunfireNoiseRadius,
      shooter.faction,
      this.units,
      this.doors,
      this.navGrid
    );
  }

  private stepActiveBullets(dt: number): void {
    for (let i = this.activeBullets.length - 1; i >= 0; i--) {
      const b = this.activeBullets[i];
      b.age += dt;
      if (b.age >= b.maxAge || b.speed < 12) {
        this.activeBullets.splice(i, 1);
        continue;
      }

      const shooter = this.units.find((u) => u.id === b.shooterId);
      const spec = getWeapon(b.weaponId);

      // Subtle ballistic gravity drop (-4.5 m/s²)
      b.velocity.y -= 4.5 * dt;
      b.prevPosition = { ...b.position };

      const dx = b.velocity.x * dt;
      const dy = b.velocity.y * dt;
      const dz = b.velocity.z * dt;
      const segLen = Math.hypot(dx, dy, dz);
      if (segLen < 1e-4) {
        this.activeBullets.splice(i, 1);
        continue;
      }
      const dir: Vec3 = { x: dx / segLen, y: dy / segLen, z: dz / segLen };
      const origin = b.prevPosition;

      const hit = raycastHitscan(
        origin,
        dir,
        segLen,
        b.shooterId,
        this.activeColliders,
        this.doors,
        this.units
      );

      // Forgiving 0.85m ray-to-point hitbox for shooting cameras, laser emitters & breaker box!
      const rayHitsPoint = (px: number, py: number, pz: number, hitRad = 0.85): boolean => {
        const pdx = px - origin.x;
        const pdy = py - origin.y;
        const pdz = pz - origin.z;
        const proj = pdx * dir.x + pdy * dir.y + pdz * dir.z;
        if (proj < -0.1 || proj > Math.min(segLen, hit.distance) + 0.35) return false;
        const perpSq = pdx * pdx + pdy * pdy + pdz * pdz - proj * proj;
        return perpSq <= hitRad * hitRad;
      };

      if (shooter) {
        if (this.breakerBox && !this.breakerBox.disabled) {
          const bp = this.breakerBox.position;
          if (rayHitsPoint(bp.x, bp.y, bp.z, 0.85)) {
            this.disableSecurityGrid(shooter);
          }
        }
        for (const cam of this.securityCameras) {
          if (!cam.alive) continue;
          if (rayHitsPoint(cam.position.x, cam.position.y, cam.position.z, 0.85)) {
            cam.alive = false;
            cam.alertProgress = 0;
            cam.detectProgress = 0;
            if (shooter.isPlayerControlled) {
              this.awardCash(200);
              this.playerHitMarker = { active: true, killed: true, headshot: false, timer: 0.24 };
              this.lastHitKind = 'kill';
              this.lastHitTick = this.tick;
              this.pushAudio('hit_body', cam.position, 1.0);
            }
          }
        }
        for (const laser of this.laserTripwires) {
          if (!laser.active) continue;
          for (const ep of [laser.start, laser.end]) {
            if (rayHitsPoint(ep.x, laser.y, ep.z, 0.85)) {
              laser.active = false;
              if (shooter.isPlayerControlled) {
                this.awardCash(200);
                this.playerHitMarker = { active: true, killed: true, headshot: false, timer: 0.24 };
                this.lastHitKind = 'kill';
                this.lastHitTick = this.tick;
                this.pushAudio('hit_body', { x: ep.x, y: laser.y, z: ep.z }, 1.0);
              }
              break;
            }
          }
        }
      }

      if (!hit.hit) {
        b.position = { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz };
        if (b.position.y <= 0.02) {
          this.activeBullets.splice(i, 1);
        }
        continue;
      }

      // Breacher Shotgun blasts open closed orange doors & soft drywall walls at close range!
      if (shooter && spec.breachesDoorsAndSoftWalls && b.age * b.baseSpeed < 4.8) {
        if (hit.doorId) {
          const d = this.doors.find((dr) => dr.id === hit.doorId);
          if (d && !d.isOpen) this.breachDoor(d, shooter);
        } else if (hit.colliderId) {
          this.breachSoftWall(hit.colliderId);
        }
      }

      // Destructible Glass: shatters in 1-2 hits & bullet flies straight through!
      if (!hit.unitId && hit.colliderId) {
        const hitCol = this.activeColliders.find(
          (c) => c.id === hit.colliderId && c.destructible && !c.breached
        );
        if (hitCol) {
          const hitDmg = hitCol.kind === 'glass' ? Math.max(25, b.damage) : b.damage;
          const shattered = this.damageDestructibleCollider(hitCol, hitDmg);
          if (shattered && hitCol.kind === 'glass') {
            b.position = {
              x: hit.point.x + dir.x * 0.22,
              y: hit.point.y + dir.y * 0.22,
              z: hit.point.z + dir.z * 0.22,
            };
            continue;
          }
        }
      }

      // Door Material Ballistics: Glass (shatters in 25 HP), Metal (bulletproof except sniper/lmg), Wood (wall-bang)
      let forcedRicochet = false;
      if (!hit.unitId && hit.doorId) {
        const hitDoor = this.doors.find((d) => d.id === hit.doorId);
        if (hitDoor && hitDoor.doorMaterial === 'glass') {
          hitDoor.hp = (hitDoor.hp ?? 25) - b.damage;
          if (hitDoor.hp <= 0) {
            hitDoor.isOpen = true;
            hitDoor.openFraction = 1;
            hitDoor.breached = true;
            this.shatterEvents.push({
              id: `shat_door_${++this.eventCounter}`,
              colliderId: hitDoor.id,
              position: { x: hitDoor.centerPos.x, y: hitDoor.height * 0.5, z: hitDoor.centerPos.z },
              size: {
                x: hitDoor.axis === 'horizontal' ? hitDoor.width : hitDoor.thickness,
                y: hitDoor.height,
                z: hitDoor.axis === 'horizontal' ? hitDoor.thickness : hitDoor.width,
              },
              kind: 'glass',
              timestamp: this.timeSeconds,
            });
            this.pushAudio('door_breach', { x: hitDoor.centerPos.x, y: 1.2, z: hitDoor.centerPos.z }, 0.9);
          }
          // Bullet passes cleanly through glass door
          b.speed *= 0.85;
          b.damage = Math.max(1, Math.round(b.damage * 0.85));
          b.headDamage = Math.max(1, Math.round(b.headDamage * 0.85));
          b.velocity = { x: dir.x * b.speed, y: dir.y * b.speed, z: dir.z * b.speed };
          b.position = {
            x: hit.point.x + dir.x * 0.25,
            y: hit.point.y + dir.y * 0.25,
            z: hit.point.z + dir.z * 0.25,
          };
          continue;
        } else if (hitDoor && hitDoor.doorMaterial === 'metal') {
          if (!b.penetrated && (b.weaponId === 'sniper' || b.weaponId === 'lmg')) {
            b.penetrated = true;
            b.speed *= 0.35;
            b.damage = Math.max(1, Math.round(b.damage * 0.18));
            b.headDamage = Math.max(1, Math.round(b.headDamage * 0.18));
            const curYaw = Math.atan2(-dir.x, -dir.z) + (this.rand() - 0.5) * 0.11;
            const curPitch =
              Math.asin(Math.max(-0.99, Math.min(0.99, dir.y))) + (this.rand() - 0.5) * 0.11;
            const newDir = forwardFromYawPitch(curYaw, curPitch);
            b.velocity = { x: newDir.x * b.speed, y: newDir.y * b.speed, z: newDir.z * b.speed };
            b.position = {
              x: hit.point.x + newDir.x * 0.48,
              y: hit.point.y + newDir.y * 0.48,
              z: hit.point.z + newDir.z * 0.48,
            };
            this.recentProjectiles.push({
              id: `proj_${++this.eventCounter}`,
              tick: this.tick,
              shooterId: b.shooterId,
              shooterFaction: b.shooterFaction,
              origin,
              end: hit.point,
              hitUnitId: null,
              hitZone: 'world',
              damage: 0,
              killed: false,
              wallBanged: true,
              timestamp: this.timeSeconds,
            });
            continue;
          } else {
            forcedRicochet = true;
          }
        }
      }

      // Balanced Wall-Bang Penetration: cuts speed by 50%, tumbles ±0.055 rad, drops damage sharply!
      if (!forcedRicochet && !hit.unitId && !b.penetrated && spec.penetratesSoftCover) {
        const hitSoftWall = hit.colliderId
          ? this.activeColliders.find((c) => c.id === hit.colliderId && c.kind === 'soft_wall')
          : null;
        const hitDoor = hit.doorId
          ? this.doors.find((d) => d.id === hit.doorId && d.doorMaterial !== 'metal' && d.doorMaterial !== 'glass')
          : null;
        if (hitSoftWall || hitDoor) {
          const penMult = spec.penetrationDamageMult || 0.24;
          b.penetrated = true;
          b.speed *= 0.5;
          b.damage = Math.max(1, Math.round(b.damage * penMult));
          b.headDamage = Math.max(1, Math.round(b.headDamage * penMult));

          // Tumble / deflect direction slightly (±0.055 rad)
          const curYaw = Math.atan2(-dir.x, -dir.z) + (this.rand() - 0.5) * 0.11;
          const curPitch = Math.asin(Math.max(-0.99, Math.min(0.99, dir.y))) + (this.rand() - 0.5) * 0.11;
          const newDir = forwardFromYawPitch(curYaw, curPitch);
          b.velocity = { x: newDir.x * b.speed, y: newDir.y * b.speed, z: newDir.z * b.speed };
          b.position = {
            x: hit.point.x + newDir.x * 0.48,
            y: hit.point.y + newDir.y * 0.48,
            z: hit.point.z + newDir.z * 0.48,
          };
          this.recentProjectiles.push({
            id: `proj_${++this.eventCounter}`,
            tick: this.tick,
            shooterId: b.shooterId,
            shooterFaction: b.shooterFaction,
            origin,
            end: hit.point,
            hitUnitId: null,
            hitZone: 'world',
            damage: 0,
            killed: false,
            wallBanged: true,
            timestamp: this.timeSeconds,
          });
          continue;
        }
      }

      // Unit Hit Resolution
      let damage = 0;
      let killed = false;
      if (hit.unitId && shooter) {
        const victim = this.units.find((u) => u.id === hit.unitId);
        if (victim && victim.alive && !victim.hostageRescued && victim.faction !== shooter.faction) {
          let rawDmg = hit.hitZone === 'head' ? b.headDamage : b.damage;
          if (!shooter.isPlayerControlled && victim.isPlayerControlled) {
            if (hit.hitZone === 'head') {
              rawDmg = Math.min(b.headDamage, Math.round(b.damage * 1.35));
            }
            rawDmg = Math.min(28, Math.max(1, Math.round(rawDmg * 0.38)));
          }
          let absorbed = 0;
          if (hit.hitZone === 'body' && victim.armor > 0) {
            absorbed = Math.min(victim.armor, Math.round(rawDmg * 0.45));
            victim.armor -= absorbed;
            damage = rawDmg - absorbed;
          } else {
            damage = rawDmg;
          }
          victim.health = Math.max(0, victim.health - damage);
          victim.hitFlashTimer = 0.16;

          if (victim.isPlayerControlled) {
            this.lastDamageFrom = { x: shooter.position.x, z: shooter.position.z };
            this.lastDamageTick = this.tick;
            this.playerLastHurtTime = this.timeSeconds;
          }

          const isCivilian =
            victim.role === 'normie' || victim.role === 'vip' || victim.role === 'hostage';

          if (!isCivilian) {
            this.roundDamageByUnit.set(
              shooter.id,
              (this.roundDamageByUnit.get(shooter.id) ?? 0) + damage
            );
            const hsRec = this.roundHitsByUnit.get(shooter.id) ?? { hits: 0, headshots: 0 };
            hsRec.hits++;
            if (hit.hitZone === 'head') hsRec.headshots++;
            this.roundHitsByUnit.set(shooter.id, hsRec);
          } else if (victim.role === 'hostage' && shooter.isPlayerControlled && victim.health > 0) {
            this.awardCash(-250);
            this.moralStanding.setBountyActive(true);
            this.moralStanding.applyShift(-12, `Injured Hostage (${victim.callsign})`, this.tick);
          }

          if (!victim.isPlayerControlled && !isCivilian && victim.health > 0) {
            victim.lastSeenTargetPos = { x: shooter.position.x, z: shooter.position.z };
            victim.investigatePos = { x: shooter.position.x, z: shooter.position.z };
            victim.targetUnitId = shooter.id;
            victim.holdYaw = Math.atan2(
              -(shooter.position.x - victim.position.x),
              -(shooter.position.z - victim.position.z)
            );
            victim.alertTimer = Math.max(victim.alertTimer, 10.0);
            victim.reactionTimer = Math.min(
              victim.reactionTimer > 0 ? victim.reactionTimer : 0.18,
              0.18
            );
            if (victim.aiState === 'IDLE' || victim.aiState === 'HOLD_ANGLE') {
              victim.aiState = 'ALERT_INVESTIGATE';
            }
          }

          if (victim.health <= 0) {
            victim.alive = false;
            victim.aiState = 'DEAD';
            victim.hostageFollowingId = null;
            killed = true;
            if (!isCivilian) {
              shooter.kills++;
              this.lastCombatKill = {
                shooterPos: { x: shooter.position.x, y: shooter.position.y + 1.5, z: shooter.position.z },
                targetPos: { x: victim.position.x, y: victim.position.y + 1.2, z: victim.position.z },
                shooterCallsign: shooter.callsign,
                targetCallsign: victim.callsign,
                weaponName: spec.name,
                headshot: hit.hitZone === 'head',
              };
              const killWindow = this.unitKillTimestamps.get(shooter.id) ?? [];
              killWindow.push(this.timeSeconds);
              const recent = killWindow.filter((t) => this.timeSeconds - t <= 10.0);
              if (recent.length >= 3) {
                shooter.adrenalineTimer = 8.0;
                this.unitKillTimestamps.set(shooter.id, []);
                this.pushAudio('getaway_trigger', shooter.position, 0.95);
                if (shooter.isPlayerControlled) this.awardCash(200);
              } else {
                this.unitKillTimestamps.set(shooter.id, recent);
              }
            }
            if (victim.carryingObjective) this.dropObjective(victim);
            this.killFeed.unshift({
              id: `kf_${++this.eventCounter}`,
              time: this.timeSeconds,
              killerCallsign: shooter.callsign,
              killerFaction: shooter.faction,
              victimCallsign: victim.callsign,
              victimFaction: victim.faction,
              headshot: hit.hitZone === 'head',
            });
            if (this.killFeed.length > 6) this.killFeed.length = 6;
            if (victim.role === 'normie' || victim.role === 'hostage') {
              this.normieCasualties++;
            }
            if (shooter.isPlayerControlled) {
              if (victim.role === 'hostage') {
                this.awardCash(-600);
                this.moralStanding.setBountyActive(true);
                this.moralStanding.applyShift(-25, `Hostage Casualty (${victim.callsign})`, this.tick);
              } else if (victim.role === 'vip') {
                this.awardCash(-500);
                this.moralStanding.setBountyActive(true);
                this.moralStanding.applyShift(-25, 'Neutralized VIP', this.tick);
              } else if (victim.role === 'normie') {
                this.awardCash(-500);
                this.moralStanding.setBountyActive(true);
                this.moralStanding.applyShift(-20, `Normie Bystander Casualty (${victim.callsign})`, this.tick);
              } else if (this.playerFaction === 'order') {
                this.awardCash((hit.hitZone === 'head' ? 450 : 300) + 100);
                this.killSpeedTimer = 1.6;
                this.moralStanding.applyShift(+4, `Neutralized Rat (${victim.callsign})`, this.tick);
              } else {
                this.awardCash((hit.hitZone === 'head' ? 450 : 300) + 100);
                this.killSpeedTimer = 1.6;
                this.moralStanding.applyShift(-4, `Downed Enforcer (${victim.callsign})`, this.tick);
              }
            }
          }

          this.recentDamage.push({
            id: `dmg_${++this.eventCounter}`,
            position: { x: hit.point.x, y: hit.point.y + 0.25, z: hit.point.z },
            amount: damage,
            headshot: hit.hitZone === 'head',
            killed,
            timestamp: this.timeSeconds,
          });

          if (shooter.isPlayerControlled) {
            this.playerHitMarker = {
              active: true,
              killed,
              headshot: hit.hitZone === 'head',
              timer: killed ? 0.28 : 0.16,
            };
            this.lastHitKind = killed
              ? 'kill'
              : hit.hitZone === 'head'
                ? 'head'
                : absorbed > 0
                  ? 'armor'
                  : 'flesh';
            this.lastHitTick = this.tick;
            this.pushAudio(
              killed ? 'kill_confirm' : hit.hitZone === 'head' ? 'hit_head' : 'hit_body',
              hit.point,
              1.0
            );
          }
        }
      }

      const isShallowRicochet =
        forcedRicochet || (!hit.unitId && (Math.abs(dir.x) < 0.28 || Math.abs(dir.z) < 0.28));

      this.recentProjectiles.push({
        id: `proj_${++this.eventCounter}`,
        tick: this.tick,
        shooterId: b.shooterId,
        shooterFaction: b.shooterFaction,
        origin,
        end: hit.point,
        hitUnitId: hit.unitId,
        hitZone: hit.hitZone,
        damage,
        killed,
        wallBanged: b.penetrated,
        ricochet: isShallowRicochet,
        timestamp: this.timeSeconds,
      });

      this.activeBullets.splice(i, 1);
    }
  }

  private toggleDoorManual(door: DoorState, unit: UnitState): void {
    if (this.phase === 'planning' && door.isExterior) return;
    door.isOpen = !door.isOpen;
    this.pushAudio('door_open', { x: door.centerPos.x, y: 1.2, z: door.centerPos.z }, 0.8);
    notifyAIOfSound(door.centerPos, 8.0, unit.faction, this.units, this.doors, this.navGrid);
  }

  private breachDoor(door: DoorState, unit: UnitState): void {
    if (this.phase === 'planning' && door.isExterior) return;
    door.isOpen = true;
    door.breached = true;
    this.pushAudio('door_breach', { x: door.centerPos.x, y: 1.2, z: door.centerPos.z }, 1.0);
    notifyAIOfSound(door.centerPos, 14.0, unit.faction, this.units, this.doors, this.navGrid);

    // Breachers automatically toss a threshold flashbang deeper into the room on Go-Code!
    if (unit.role === 'breacher' && unit.flashbangs > 0) {
      unit.flashbangs--;
      const dirX = Math.sign(door.centerPos.x - unit.position.x);
      const dirZ = Math.sign(door.centerPos.z - unit.position.z);
      this.flashbangs.push({
        id: `fb_breach_${++this.eventCounter}`,
        position: {
          x: door.centerPos.x + dirX * 2.0,
          y: 0.7,
          z: door.centerPos.z + dirZ * 2.0,
        },
        velocity: { x: dirX * 3.8, y: 1.4, z: dirZ * 3.8 },
        fuseTimer: 0.42,
        detonated: false,
        detonateAge: 0,
        radius: 6.8,
        throwerFaction: unit.faction,
      });
    }
  }

  private pickupObjective(unit: UnitState): void {
    unit.carryingObjective = true;
    this.objective.carrierId = unit.id;
    this.pushAudio('bag_pickup', unit.position, 1.0);

    // Immediately trip Alarm & Heat Escalation!
    if (!this.objective.alarmTriggered) {
      this.objective.alarmTriggered = true;
      this.objective.heatLevel = 2;
      this.objective.reinforcementCountdown = REINFORCEMENT_DELAY;
      this.alarmBeepAccum = 1.6;
      this.pushAudio('alarm_pulse', this.objective.position, 1.0);

      // Alert every living defender immediately
      notifyAIOfSound(
        { x: unit.position.x, z: unit.position.z },
        60,
        unit.faction,
        this.units,
        this.doors,
        this.navGrid
      );
    }
  }

  private dropObjective(unit: UnitState): void {
    unit.carryingObjective = false;
    if (this.objective.carrierId === unit.id) {
      this.objective.carrierId = null;
      this.objective.position = { x: unit.position.x, y: 0.45, z: unit.position.z };
    }
  }

  private updateObjectiveAndWinConditions(dt: number): void {
    // Keep Vault Bag snapped visibly to carrier's back
    if (this.objective.carrierId) {
      const carrier = this.units.find((u) => u.id === this.objective.carrierId && u.alive);
      if (carrier) {
        const fwd = forwardFromYawPitch(carrier.yaw, 0);
        this.objective.position = {
          x: carrier.position.x - fwd.x * 0.34,
          y: carrier.crouching ? 0.72 : 1.08,
          z: carrier.position.z - fwd.z * 0.34,
        };

        // Check Extraction Bay arrival!
        const ez = this.map.extractionZone;
        if (
          carrier.position.x >= ez.minX &&
          carrier.position.x <= ez.maxX &&
          carrier.position.z >= ez.minZ &&
          carrier.position.z <= ez.maxZ
        ) {
          this.triggerExtractionWin(carrier);
          return;
        }
      } else {
        this.objective.carrierId = null;
      }
    }

    // Bomb Defusal countdown & win/loss checks
    if (this.scenario.objectiveType === 'bomb_defusal' && this.bombState) {
      if (this.bombState.planted && !this.bombState.defused && !this.bombState.exploded) {
        this.bombState.timer = Math.max(0, this.bombState.timer - dt);
        const beepInterval = this.bombState.timer < 8 ? 0.35 : this.bombState.timer < 18 ? 0.7 : 1.25;
        this.bombBeepAccum += dt;
        if (this.bombBeepAccum >= beepInterval) {
          this.bombBeepAccum = 0;
          this.pushAudio('alarm_pulse', this.bombState.sitePos, 0.7);
        }
        if (this.bombState.timer <= 0) {
          this.bombState.exploded = true;
          this.pushAudio('wall_breach', this.bombState.sitePos, 1.0);
          this.finishRound('outlaw', 'BOMB DETONATED — VAULT BREACHED');
          return;
        }
      }
      const ratsAlive = this.units.filter((u) => u.faction === 'outlaw' && u.alive).length;
      const enfAlive = this.units.filter((u) => u.faction === 'order' && u.alive).length;
      if (ratsAlive === 0 && !this.bombState.planted) {
        this.finishRound('order', 'ALL RATS ELIMINATED BEFORE PLANT — ENFORCERS WIN');
        return;
      }
      if (enfAlive === 0) {
        this.finishRound('outlaw', 'ALL ENFORCERS ELIMINATED — RATS WIN');
        return;
      }
    }

    // King of the Vault zone control tug-of-war (first to 100 wins!)
    if (this.scenario.objectiveType === 'king_of_vault' && this.kothState) {
      const zc = this.kothState.zoneCenter;
      const rSq = this.kothState.radius * this.kothState.radius;
      let orderIn = 0;
      let outlawIn = 0;
      for (const u of this.units) {
        if (!u.alive || u.role === 'normie' || u.role === 'vip' || u.role === 'hostage') continue;
        const dx = u.position.x - zc.x;
        const dz = u.position.z - zc.z;
        if (dx * dx + dz * dz <= rSq) {
          if (u.faction === 'order') orderIn++;
          else if (u.faction === 'outlaw') outlawIn++;
        }
      }
      if (orderIn > 0 && outlawIn > 0) {
        this.kothState.holder = 'contested';
      } else if (orderIn > 0) {
        this.kothState.holder = 'order';
        this.kothState.orderScore = Math.min(100, this.kothState.orderScore + 6.0 * dt);
        if (this.kothState.orderScore >= 100) {
          this.finishRound('order', 'ENFORCERS CAPTURED THE VAULT (100%)');
          return;
        }
      } else if (outlawIn > 0) {
        this.kothState.holder = 'outlaw';
        this.kothState.outlawScore = Math.min(100, this.kothState.outlawScore + 6.0 * dt);
        if (this.kothState.outlawScore >= 100) {
          this.finishRound('outlaw', 'RATS CAPTURED THE VAULT (100%)');
          return;
        }
      } else {
        this.kothState.holder = null;
      }
    }

    // Hostage Rescue win/loss checks
    if (this.scenario.objectiveType === 'hostage_rescue') {
      const hostages = this.units.filter((u) => u.role === 'hostage');
      const aliveHostages = hostages.filter((h) => h.alive).length;
      const rescuedHostages = hostages.filter((h) => h.alive && h.hostageRescued).length;

      if (rescuedHostages > 0 && rescuedHostages === aliveHostages) {
        this.moralStanding.applyShift(+18, 'Hostage Rescue Complete', this.tick);
        this.finishRound('order', `ALL ${rescuedHostages} LIVING HOSTAGES RESCUED — ENFORCERS WIN`);
        return;
      }
      if (aliveHostages === 0) {
        this.finishRound('outlaw', 'ALL HOSTAGES LOST — RESCUE FAILED');
        return;
      }
    }

    // VIP Escort extraction check
    if (this.scenario.objectiveType === 'vip_extract') {
      const vip = this.units.find((u) => u.role === 'vip');
      if (vip && vip.alive) {
        const ez = this.map.extractionZone;
        if (
          vip.position.x >= ez.minX &&
          vip.position.x <= ez.maxX &&
          vip.position.z >= ez.minZ &&
          vip.position.z <= ez.maxZ
        ) {
          this.triggerExtractionWin(vip);
          return;
        }
      } else if (vip && !vip.alive) {
        const defFaction: Faction = this.playerFaction === 'order' ? 'outlaw' : 'order';
        this.finishRound(defFaction, 'VIP ELIMINATED — ESCORT FAILED');
        return;
      }
    }

    // Alarm / Heat escalation & reinforcement wave
    if (this.objective.alarmTriggered && !this.objective.extracted) {
      this.objective.alarmElapsed += dt;
      this.alarmBeepAccum += dt;
      if (this.alarmBeepAccum >= 2.2) {
        this.alarmBeepAccum = 0;
        this.pushAudio('alarm_pulse', this.objective.position, 0.75);
      }

      if (!this.objective.reinforcementsSpawned && this.objective.reinforcementCountdown > 0) {
        this.objective.reinforcementCountdown = Math.max(
          0,
          this.objective.reinforcementCountdown - dt
        );
        if (this.objective.reinforcementCountdown <= 0) {
          this.spawnReinforcementWave();
        }
      }
    }

    // Check elimination conditions
    const defFaction: Faction = this.playerFaction === 'order' ? 'outlaw' : 'order';
    const attackersAlive = this.units.filter((u) => u.faction === this.playerFaction && u.alive).length;
    const defendersAlive = this.units.filter((u) => u.faction === defFaction && u.alive).length;

    if (attackersAlive === 0) {
      this.finishRound(defFaction, 'ATTACKING SQUAD ELIMINATED');
    } else if (defendersAlive === 0 && this.scenario.objectiveType === 'eliminate_hostiles') {
      this.moralStanding.applyShift(
        this.playerFaction === 'order' ? +15 : -12,
        'Tactical Raid Cleared',
        this.tick
      );
      this.finishRound(this.playerFaction, 'ALL HOSTILES NEUTRALIZED — COMPOUND SECURE');
    }
  }

  private spawnReinforcementWave(): void {
    this.objective.reinforcementsSpawned = true;
    this.objective.heatLevel = 3;
    const defFaction: Faction = this.playerFaction === 'order' ? 'outlaw' : 'order';

    for (let i = 0; i < this.map.reinforcementSpawns.length; i++) {
      const sp = this.map.reinforcementSpawns[i];
      const u = this.createUnit({
        id: `u_reinf_${i}_${this.tick}`,
        callsign: `QRF-${i + 1}`,
        squadId: 'sq_reinf',
        faction: defFaction,
        role: 'defender',
        isPlayerControlled: false,
        x: sp.x,
        z: sp.z,
        yaw: sp.yaw,
      });
      u.aiState = 'ALERT_INVESTIGATE';
      u.investigatePos = { x: this.objective.position.x, z: this.objective.position.z };
      u.alertTimer = 25;
      u.path = this.navGrid.findPath(
        { x: sp.x, z: sp.z },
        u.investigatePos,
        this.doors,
        false
      );
      u.pathIndex = 0;
      this.units.push(u);
    }
    this.pushAudio('alarm_pulse', this.objective.position, 1.0);
  }

  private triggerExtractionWin(carrier: UnitState): void {
    this.objective.extracted = true;
    this.pushAudio('getaway_trigger', this.map.extractionZone.vanCenter, 1.0);

    // Moral Standing shift based on faction
    if (this.playerFaction === 'outlaw') {
      this.moralStanding.applyShift(-18, 'Vault Heist Extracted (Getaway)', this.tick);
    } else {
      this.moralStanding.applyShift(+18, 'High-Value Asset Secured', this.tick);
    }

    const survivors = this.units
      .filter((u) => u.faction === this.playerFaction && u.alive)
      .map((u) => u.callsign);

    const payload: GetawayEventPayload = {
      triggered: true,
      timestamp: this.timeSeconds,
      scenarioId: this.scenario.id,
      nextScenarioId: this.scenario.chainsIntoHotPursuit ? 'hot_pursuit' : null,
      extractingFaction: this.playerFaction,
      carrierCallsign: carrier.callsign,
      survivors,
      heatLevel: Math.max(1, this.objective.heatLevel),
      roundElapsedSeconds: Math.round(this.timeSeconds * 10) / 10,
    };

    this.getawayEvent = payload;
    for (const cb of this.onGetawayCallbacks) {
      cb(payload);
    }

    // Chain directly into live Getaway Vehicle & Hot Pursuit phase with 1.6s dramatic transition cue!
    if (this.scenario.chainsIntoHotPursuit) {
      activateGetawayChase(this.chase, this.map, 'outlaw', this.playerFaction, false);
      this.getawayTransitionTimer = 1.6;
      this.contextualPrompt =
        this.playerFaction === 'order'
          ? 'INTERCEPT LIVE! [WASD] DRIVE  |  [SHIFT] NOS  |  [F] EMP PULSE  |  [C] COCKPIT/CHASE CAM'
          : 'GETAWAY LIVE! [WASD] DRIVE  |  [SHIFT] NOS  |  [F] SMOKE SCREEN  |  [C] COCKPIT/CHASE CAM';
      return;
    }

    this.finishRound(
      this.playerFaction,
      `EXTRACTION COMPLETE — OnGetawayTriggered FIRED (MISSION SUCCESS)`
    );
  }

  private stepChasePhase(intent: InputIntent, dt: number): void {
    const cmd = this.getCommander();
    if (intent.reloadPressed && !cmd.reloading && cmd.ammo < cmd.magSize && cmd.reserveAmmo > 0) {
      cmd.reloading = true;
      cmd.reloadTimer = cmd.reloadDuration;
      this.pushAudio('reload', cmd.position, 0.85);
    }

    // Right-Click ADS / Zoom in Hot Pursuit Gunner seat
    const gunnerAdsActive =
      this.chase.seat === 'gunner' && Boolean(intent.adsHeld) && !cmd.reloading;
    cmd.ads = gunnerAdsActive;
    const prevAdsBlend = Number.isFinite(cmd.adsBlend) ? (cmd.adsBlend as number) : 0;
    const adsInRate = cmd.weaponId === 'sniper' ? 5.2 : 7.5;
    cmd.adsBlend = gunnerAdsActive
      ? Math.min(1, prevAdsBlend + dt * adsInRate)
      : Math.max(0, prevAdsBlend - dt * 9.0);

    const res = stepGetawayChase(
      this.chase,
      intent,
      this.map,
      dt,
      this.tick,
      this.rand,
      cmd,
      this.spectatorSpotlightOverride
    );

    const van = this.chase.vehicles.find((v) => v.kind === 'getaway_van');
    const playerVehId = (this.chase as { playerVehicleId?: string }).playerVehicleId;
    const playerVeh =
      (playerVehId ? this.chase.vehicles.find((v) => v.id === playerVehId) : null) ?? van;
    if (playerVeh) {
      // Keep commander & living squadmates synchronized inside the player's active chase vehicle
      cmd.position.x = playerVeh.position.x;
      cmd.position.z = playerVeh.position.z;
      cmd.yaw = this.chase.seat === 'gunner' ? intent.yaw : playerVeh.yaw;
      cmd.pitch = this.chase.seat === 'gunner' ? intent.pitch : 0;
      for (const u of this.units) {
        if (u.alive && u.faction === this.playerFaction && !u.isPlayerControlled) {
          u.position.x = playerVeh.position.x;
          u.position.z = playerVeh.position.z;
          u.yaw = playerVeh.yaw;
        }
      }
    }

    for (const shot of res.firedShots) {
      this.recentProjectiles.push({
        id: `cproj_${++this.eventCounter}`,
        tick: this.tick,
        shooterId: shot.shooterId,
        shooterFaction: shot.shooterFaction,
        origin: shot.origin,
        end: shot.end,
        hitUnitId: shot.hitVehicleId,
        hitZone: shot.hitVehicleId ? 'body' : 'world',
        damage: shot.damage,
        killed: shot.destroyed,
        timestamp: this.timeSeconds,
      });
      this.pushAudio(
        shot.shooterId === 'veh_getaway' ? 'gunshot_player' : 'gunshot_ai',
        shot.origin,
        0.9
      );
      if (shot.damage > 0) {
        this.recentDamage.push({
          id: `cdmg_${++this.eventCounter}`,
          position: { x: shot.end.x, y: shot.end.y + 0.5, z: shot.end.z },
          amount: shot.damage,
          headshot: false,
          killed: shot.destroyed,
          timestamp: this.timeSeconds,
        });
      }
      if (shot.destroyed && shot.hitVehicleId) {
        this.killFeed.unshift({
          id: `ckf_${++this.eventCounter}`,
          time: this.timeSeconds,
          killerCallsign: cmd.callsign,
          killerFaction: this.playerFaction,
          victimCallsign: shot.hitVehicleId.toUpperCase(),
          victimFaction: this.playerFaction === 'order' ? 'outlaw' : 'order',
          headshot: false,
        });
        if (this.killFeed.length > 6) this.killFeed.length = 6;
      }
    }

    if (res.gunnerHitFeedback?.hit) {
      this.playerHitMarker = {
        active: true,
        killed: res.gunnerHitFeedback.killed,
        headshot: false,
        timer: res.gunnerHitFeedback.killed ? 0.28 : 0.16,
      };
      this.lastHitKind = res.gunnerHitFeedback.killed ? 'kill' : 'armor';
      this.lastHitTick = this.tick;
      this.pushAudio(
        res.gunnerHitFeedback.killed ? 'kill_confirm' : 'hit_body',
        cmd.position,
        1.0
      );
    }

    if (res.sirenPulse && van) {
      this.pushAudio('alarm_pulse', van.position, 0.55);
    }
    if (res.nosJustTriggered && van) {
      this.pushAudio('nos_boost', van.position, 1.0);
    }
    if (res.takedownTriggered && van) {
      this.awardCash(400);
      this.pushAudio('takedown', van.position, 1.0);
    }
    if (res.nearMissTriggered && van) {
      this.awardCash(100);
      this.pushAudio('near_miss', van.position, 0.85);
    }
    if (res.spikeHitTriggered && van) {
      this.pushAudio('spike_hit', van.position, 1.0);
    }
    if (res.jumpLandedTriggered && van) {
      this.pushAudio('door_breach', van.position, 0.85);
    }

    let interceptorTargetHint = '';
    if (this.chase.playerChaseRole === 'interceptor' && van && playerVeh && playerVeh.id !== van.id) {
      const dz = Math.round(playerVeh.position.z - van.position.z);
      interceptorTargetHint =
        dz >= 0 ? ` • TARGET ${dz}m AHEAD` : ` • TARGET ${Math.abs(dz)}m BEHIND`;
    }

    this.contextualPrompt =
      this.chase.seat === 'driver'
        ? this.chase.playerChaseRole === 'interceptor'
          ? `[INTERCEPTOR] WASD DRIVE • [SHIFT] NOS • [F] EMP PULSE • [C] CAM${interceptorTargetHint} • ESCAPE ${Math.round(this.chase.distanceToEscape)}m`
          : `[DRIVER] WASD DRIVE • [SHIFT] NOS • [SPACE] DRIFT • [F] SMOKE • [C] CAM • ${Math.round(this.chase.distanceToEscape)}m`
        : `[GUNNER - AI WHEELMAN] AIM & SHOOT • [R] RELOAD • [V] TAKE WHEEL • ${Math.round(this.chase.distanceToEscape)}m`;

    const escapeWinner: Faction = van?.faction ?? 'outlaw';
    const interceptWinner: Faction = escapeWinner === 'order' ? 'outlaw' : 'order';

    if (res.outcome === 'escaped') {
      if (res.comboCashBonus && res.comboCashBonus > 0) {
        this.awardCash(res.comboCashBonus);
      }
      this.moralStanding.applyShift(
        this.playerFaction === 'outlaw' ? -15 : +15,
        'Hot Pursuit Highway Escape',
        this.tick
      );
      this.pushAudio('getaway_trigger', cmd.position, 1.0);
      this.finishRound(escapeWinner, res.reason);
    } else if (res.outcome === 'busted') {
      this.moralStanding.applyShift(+10, 'Intercepted in Pursuit', this.tick);
      this.finishRound(interceptWinner, res.reason);
    }
  }

  private finishRound(winner: Faction, reason: string): void {
    this.roundOver = true;
    this.phase = 'round_over';
    this.winnerFaction = winner;
    this.winReason = reason;
    // Round Win / Loss Cash Payout + Outlaw Infamy Heist Bonus!
    const perk = this.moralStanding.getActivePerk();
    const heistBonus =
      winner === this.playerFaction && this.playerFaction === 'outlaw' ? perk.heistWinCashBonus : 0;
    this.awardCash((winner === this.playerFaction ? 1500 : 800) + heistBonus);

    // Compute Round-End MVP, Clutch, Top Damage & Headshot % Summary
    const combatants = this.units.filter(
      (u) => u.role !== 'normie' && u.role !== 'vip' && u.role !== 'hostage'
    );
    let mvpUnit = this.getCommander();
    let bestMvpScore = -1;
    let topDamage = 0;
    let topDamageName = mvpUnit?.callsign ?? 'COMMANDER';

    for (const u of combatants) {
      const dmg = this.roundDamageByUnit.get(u.id) ?? 0;
      if (dmg > topDamage) {
        topDamage = dmg;
        topDamageName = u.callsign;
      }
      const mvpScore = u.kills * 1000 + dmg + (u.faction === winner ? 250 : 0);
      if (mvpScore > bestMvpScore) {
        bestMvpScore = mvpScore;
        mvpUnit = u;
      }
    }

    const winningTotal = combatants.filter((u) => u.faction === winner).length;
    const winningAlive = combatants.filter((u) => u.faction === winner && u.alive).length;
    const clutch = winningTotal > 1 && winningAlive === 1;

    const cmdHits = this.roundHitsByUnit.get(this.commanderId);
    let totalHits = cmdHits?.hits ?? 0;
    let totalHs = cmdHits?.headshots ?? 0;
    if (totalHits === 0) {
      for (const rec of this.roundHitsByUnit.values()) {
        totalHits += rec.hits;
        totalHs += rec.headshots;
      }
    }
    const headshotPct = totalHits > 0 ? Math.round((totalHs / totalHits) * 100) : 0;

    this.roundSummary = {
      winner,
      reason,
      mvpName: mvpUnit?.callsign ?? 'COMMANDER',
      mvpKills: mvpUnit?.kills ?? 0,
      clutch,
      topDamage: Math.round(topDamage),
      topDamageName,
      headshotPct,
      cashEarned: Math.round(this.roundCashEarned),
    };

    // Record 3.6s Final Kill / Decisive Play Replay snapshot for cinematic round-end cam
    const cmdEnd = this.getCommander();
    if (this.lastCombatKill) {
      this.finalKillReplay = {
        active: true,
        timer: 3.6,
        duration: 3.6,
        shooterPos: { ...this.lastCombatKill.shooterPos },
        targetPos: { ...this.lastCombatKill.targetPos },
        shooterCallsign: this.lastCombatKill.shooterCallsign,
        targetCallsign: this.lastCombatKill.targetCallsign,
        weaponName: this.lastCombatKill.weaponName,
        headshot: this.lastCombatKill.headshot,
        reason,
      };
    } else if (cmdEnd) {
      this.finalKillReplay = {
        active: true,
        timer: 3.6,
        duration: 3.6,
        shooterPos: { x: cmdEnd.position.x, y: cmdEnd.position.y + 1.6, z: cmdEnd.position.z },
        targetPos: { ...this.objective.position },
        shooterCallsign: cmdEnd.callsign,
        targetCallsign: winner === 'order' ? 'ENFORCERS' : 'RATS',
        weaponName: getWeapon(cmdEnd.weaponId).name,
        headshot: false,
        reason,
      };
    }

    this.evolveAISkillsAtRoundEnd(winner);
  }

  private pushAudio(kind: AudioEvent['kind'], position: { x: number; y: number; z: number }, intensity: number): void {
    this.recentAudio.push({
      id: `aud_${++this.eventCounter}`,
      kind,
      position: { ...position },
      intensity,
    });
  }

  private computePlayerRoleIdentity(): { headline: string; objective: string } {
    const isOrder = this.playerFaction === 'order';
    if (this.scenario.objectiveType === 'convoy_ambush') {
      return isOrder
        ? {
            headline: 'ENFORCERS — ESCORT THE ARMORED CONVOY',
            objective: 'Protect the Vault Payload Convoy all the way to the Bridge Finale.',
          }
        : {
            headline: 'RATS — AMBUSH THE ARMORED CONVOY',
            objective: 'Disable the armored Enforcer Convoy on the 4-Act highway before it escapes!',
          };
    }
    if (this.scenario.objectiveType === 'bomb_defusal') {
      return isOrder
        ? {
            headline: 'ENFORCERS — PREVENT OR DEFUSE BOMB',
            objective: 'Eliminate the Rats before plant or defuse the live Vault charge [E].',
          }
        : {
            headline: 'RATS — PLANT BOMB AT VAULT SITE',
            objective: 'Infiltrate the Vault, plant the 35s charge [E] & defend until detonation.',
          };
    }
    if (this.scenario.objectiveType === 'king_of_vault') {
      return isOrder
        ? {
            headline: 'ENFORCERS — CAPTURE THE VAULT',
            objective: 'Hold the central Vault Zone uncontested to reach 100% control.',
          }
        : {
            headline: 'RATS — CAPTURE THE VAULT',
            objective: 'Contest and hold the central Vault Zone uncontested to reach 100% control.',
          };
    }
    if (this.chase.active) {
      return isOrder
        ? {
            headline: 'ENFORCERS — INTERCEPT THE GETAWAY',
            objective: 'Ram, EMP [F], or pin the Rat Getaway Car before it reaches the Escape Tunnel.',
          }
        : {
            headline: 'RATS — OUTRUN THE ENFORCERS',
            objective: 'Use NOS [Shift], draft traffic, drop Smoke [F] & reach the Escape Tunnel.',
          };
    }
    if (this.scenario.objectiveType === 'hostage_rescue') {
      return isOrder
        ? {
            headline: 'ENFORCERS — RESCUE THE HOSTAGES',
            objective: 'Press [E] to lead all living hostages safely to the Extraction Bay.',
          }
        : {
            headline: 'RATS — HOLD THE HOSTAGES',
            objective: 'Hold the compound until timer expiry or extract the Vault Bag.',
          };
    }
    if (this.scenario.objectiveType === 'vip_extract') {
      return isOrder
        ? {
            headline: 'ENFORCERS — ESCORT THE VIP',
            objective: 'Clear the interior corridor and escort the VIP to the Extraction Bay.',
          }
        : {
            headline: 'RATS — INTERCEPT THE VIP',
            objective: 'Stop the Enforcers from reaching the Extraction Bay.',
          };
    }
    if (this.scenario.objectiveType === 'eliminate_hostiles') {
      return isOrder
        ? {
            headline: 'ENFORCERS — CLEAR THE COMPOUND',
            objective: 'Coordinate breaches and neutralize all hostile Rats.',
          }
        : {
            headline: 'RATS — HOLD THE COMPOUND',
            objective: 'Defend the building and eliminate all attacking Enforcers.',
          };
    }
    return isOrder
      ? {
          headline: 'ENFORCERS — DEFEND THE VAULT',
          objective: 'Protect the Vault Bag, secure Normies & stop the heist.',
        }
      : {
          headline: 'RATS — STEAL VAULT BAG & ESCAPE',
          objective: 'Breach the vault, grab the Bag [E] & extract to launch the Getaway.',
        };
  }

  public getSnapshot(): MatchSnapshot {
    const normies = this.units.filter((u) => u.role === 'normie');
    const normieStats = {
      total: normies.length,
      alive: normies.filter((u) => u.alive).length,
      panicked: normies.filter(
        (u) => u.alive && (u.aiState === 'NORMIE_FLEE' || u.aiState === 'NORMIE_COWER' || u.aiState === 'NORMIE_PANIC')
      ).length,
      escaped: this.normiesEscaped,
      casualties: this.normieCasualties,
    };

    const hostages = this.units.filter((u) => u.role === 'hostage');
    const hostageStats: HostageStats = {
      total: hostages.length,
      alive: hostages.filter((h) => h.alive).length,
      rescued: hostages.filter((h) => h.alive && h.hostageRescued).length,
      following: hostages.filter((h) => h.alive && !h.hostageRescued && Boolean(h.hostageFollowingId)).length,
    };
    const cmd = this.getCommander();

    const buildRoster = (faction: 'order' | 'outlaw'): TeamRosterEntry[] =>
      this.units
        .filter(
          (u) =>
            u.faction === faction &&
            u.role !== 'normie' &&
            u.role !== 'vip' &&
            u.role !== 'hostage'
        )
        .map((u) => ({
          unitId: u.id,
          callsign: u.callsign,
          faction: u.faction,
          isHuman: u.isPlayerControlled || this.humanPlayerIds.includes(u.id),
          isCaptain: this.captains[faction] === u.id,
          alive: u.alive,
          ready: this.readyPlayerIds.includes(u.id),
        }));

    const rosterByTeam: RosterByTeam = {
      order: buildRoster('order'),
      outlaw: buildRoster('outlaw'),
    };

    const roleIdentity = this.computePlayerRoleIdentity();
    const activePerk = this.moralStanding.getActivePerk();
    const activeTimeScale =
      this.entrySlowMoTimer > 0 && this.humanPlayerIds.length <= 1 ? 0.48 : 1.0;

    const colliderDamage: Record<string, { hp: number; maxHp: number }> = {};
    for (const c of this.activeColliders) {
      if (c.destructible && !c.breached && c.hp !== undefined && c.maxHp !== undefined && c.hp < c.maxHp) {
        colliderDamage[c.id] = { hp: c.hp, maxHp: c.maxHp };
      }
    }

    return {
      tick: this.tick,
      timeSeconds: this.timeSeconds,
      phase: this.phase,
      planningTimer: this.planningTimer,
      readyPlayerIds: [...this.readyPlayerIds],
      humanPlayerIds: [...this.humanPlayerIds],
      captainOrders: this.captainOrders.map((o) => ({ ...o, position: { ...o.position } })),
      captains: { ...this.captains },
      rosterByTeam,
      roundTimeRemaining: this.roundTimeRemaining,
      roundOver: this.roundOver,
      winnerFaction: this.winnerFaction,
      winReason: this.winReason,
      scenario: this.scenario,
      mapName: this.map.name,
      mapSeed: this.map.seed,
      playerFaction: this.playerFaction,
      commanderId: this.commanderId,
      selectedUnitIds: [...this.selectedUnitIds],
      selectedUnitId: this.getSelectedUnitIdValue(),
      units: this.units,
      squads: this.squads,
      doors: this.doors,
      objective: this.objective,
      extractionZone: this.map.extractionZone,
      chase: this.chase,
      moralStanding: this.moralStanding.getSnapshot(),
      tournament: this.tournament.getState(),
      recentProjectiles: this.recentProjectiles,
      activeBullets: this.activeBullets.map((b) => ({
        ...b,
        position: { ...b.position },
        prevPosition: { ...b.prevPosition },
        velocity: { ...b.velocity },
      })),
      recentAudio: this.recentAudio,
      recentDamage: this.recentDamage,
      killFeed: this.killFeed,
      getawayEvent: this.getawayEvent,
      goCodeActiveCount: this.goCodeActiveCount,
      goCodePulseTimer: this.goCodePulseTimer,
      contextualPrompt: this.contextualPrompt,
      aimedDoorId: this.aimedDoorId,
      aimedDoorLabel: this.aimedDoorLabel,
      aimedDoorDist: this.aimedDoorDist,
      aimedPoint: this.aimedPoint ? { ...this.aimedPoint } : null,
      playerHitMarker: { ...this.playerHitMarker },
      lastDamageFrom: this.lastDamageFrom ? { ...this.lastDamageFrom } : null,
      lastDamageTick: this.lastDamageTick,
      lastHitKind: this.lastHitKind,
      lastHitTick: this.lastHitTick,
      playerRoleHeadline: roleIdentity.headline,
      playerRoleObjective: roleIdentity.objective,
      activePerkLabel: activePerk.label,
      activePerkDesc: activePerk.desc,
      bountyActive: activePerk.bountyActive,
      teamSwapNonce: this.teamSwapNonce,
      getawayTransitionTimer: this.getawayTransitionTimer,
      entrySlowMoTimer: this.entrySlowMoTimer,
      timeScale: activeTimeScale,
      breachedWallIds: this.activeColliders.filter((c) => c.breached).map((c) => c.id),
      shatterEvents: this.shatterEvents.map((s) => ({ ...s, position: { ...s.position }, size: { ...s.size } })),
      colliderDamage,
      bombState: this.bombState ? { ...this.bombState, sitePos: { ...this.bombState.sitePos } } : null,
      kothState: this.kothState ? { ...this.kothState, zoneCenter: { ...this.kothState.zoneCenter } } : null,
      aimedSoftWallId: this.aimedSoftWallId,
      blackoutTimer: this.blackoutTimer,
      spectatorCooldown: this.spectatorCooldown,
      normieStats,
      flashbangs: this.flashbangs,
      smokes: this.smokes,
      c4Events: this.c4Events.map((c) => ({ ...c, position: { ...c.position } })),
      playerBlindedTimer: cmd.blindedTimer,
      playerLean: cmd.lean,
      playerAds: Boolean(cmd.ads),
      playerAdsBlend: Number.isFinite(cmd.adsBlend) ? (cmd.adsBlend as number) : 0,
      playerAdrenalineTimer: cmd.adrenalineTimer,
      playerSmokes: cmd.smokes,
      playerC4: cmd.c4Charges ?? 0,
      playerDrones: cmd.drones ?? 0,
      roundSummary: this.roundSummary ? { ...this.roundSummary } : null,
      hostageStats,
      doubleOrNothingStreak: this.doubleOrNothingStreak,
      playerCash: this.playerCash,
      ownedWeapons: [...this.ownedWeapons],
      playerAttachments: { ...this.playerAttachments },
      unlockedAttachments: [...this.unlockedAttachments],
      pings: this.pings.map((p) => ({ ...p, position: { ...p.position } })),
      reconState: {
        ...this.reconState,
        dronePos: { ...this.reconState.dronePos },
        taggedUnitIds: [...this.reconState.taggedUnitIds],
      },
      finalKillReplay: this.finalKillReplay
        ? {
            ...this.finalKillReplay,
            shooterPos: { ...this.finalKillReplay.shooterPos },
            targetPos: { ...this.finalKillReplay.targetPos },
          }
        : null,
      securityCameras: this.securityCameras,
      laserTripwires: this.laserTripwires,
      breakerBox: this.breakerBox
        ? { ...this.breakerBox, position: { ...this.breakerBox.position } }
        : null,
    };
  }
}
