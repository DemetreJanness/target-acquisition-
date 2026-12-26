import type { WeaponId } from './weapons';

export type Faction = 'order' | 'outlaw' | 'neutral';

export type MoralTier = 'Rat' | 'Normie' | 'Enforcer';

export type CameraMode = 'topdown' | 'fps';

export type MatchPhase = 'planning' | 'live' | 'round_over';

export type HitZone = 'head' | 'body' | 'world';

export type ScenarioId =
  | 'heist_extract'
  | 'vip_escort'
  | 'tactical_raid'
  | 'hot_pursuit'
  | 'hostage_rescue'
  | 'bomb_defusal'
  | 'king_of_vault'
  | 'convoy_ambush';

export type ObjectiveType =
  | 'vault_bag'
  | 'vip_extract'
  | 'eliminate_hostiles'
  | 'vehicle_escape'
  | 'hostage_rescue'
  | 'bomb_defusal'
  | 'king_of_vault'
  | 'convoy_ambush';

export type AIState =
  | 'IDLE'
  | 'FOLLOW_WAYPOINT'
  | 'STACK_UP_DOOR'
  | 'BREACH_CLEAR'
  | 'HOLD_ANGLE'
  | 'ALERT_INVESTIGATE'
  | 'ENGAGE'
  | 'CARRY_OBJECTIVE'
  | 'PROTECT_CARRIER'
  | 'NORMIE_ROAM'
  | 'NORMIE_PANIC'
  | 'NORMIE_COWER'
  | 'NORMIE_FLEE'
  | 'DEAD';

export type AISkillTier = 'ROOKIE' | 'VETERAN' | 'OPERATIVE' | 'ELITE';

export type AITrait = 'STANDARD' | 'FLANKER' | 'OFF-ANGLE' | 'POINTMAN' | 'SHARPSHOOTER';

export type LocationArchetype = 'vault_bank' | 'dockside_warehouse' | 'penthouse_suite' | 'roadside_motel';

export type UnitStance = 'standing' | 'crouching' | 'sprinting' | 'airborne' | 'sliding' | 'vaulting';

export type UnitRole = 'commander' | 'rifleman' | 'breacher' | 'defender' | 'vip' | 'normie' | 'hostage';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'wall' | 'cover' | 'pillar' | 'van' | 'perimeter' | 'road_block' | 'soft_wall' | 'glass';
  blocksSight: boolean;
  blocksMovement: boolean;
  breached?: boolean;
  destructible?: boolean;
  hp?: number;
  maxHp?: number;
}

export type VehicleKind = 'getaway_van' | 'interceptor' | 'civilian_traffic';
export type VehicleSeat = 'driver' | 'gunner';

export interface VehicleState {
  id: string;
  label: string;
  kind: VehicleKind;
  faction: Faction;
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  speed: number;
  lateralSpeed: number;
  steerAngle: number;
  bodyRoll: number;
  bodyPitch: number;
  gear: number;
  rpm: number; // 0..1
  nitro: number; // 0..100
  boosting: boolean;
  drifting: boolean;
  spikePenaltyTimer: number;
  width: number;
  length: number;
  health: number;
  maxHealth: number;
  alive: boolean;
  sirenOn: boolean;
  hitFlashTimer: number;
  fireCooldown: number;
  loopWaypointIdx: number;
  // @pursuit
  airtime?: number;
  verticalVelocity?: number;
  jumpY?: number;
  jumpZ?: number;
  driftHoldTimer?: number;
  driftExitBoostTimer?: number;
  smokeBlindTimer?: number;
  humanDriverUnitId?: string | null;
}

export interface SpikeStripZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  triggered: boolean;
}

export interface EscapeHighwayZone {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// @pursuit
export type ChaseActName = 'CITY' | 'HIGHWAY' | 'TUNNEL' | 'BRIDGE FINALE';

export interface ChaseRoadblock {
  id: string;
  z: number;
  gapMinX: number;
  gapMaxX: number;
  leftCruiser: { x: number; z: number; yaw: number };
  rightCruiser: { x: number; z: number; yaw: number };
  spikeLane: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    triggered: boolean;
  };
  heatRequired: number;
  active: boolean;
}

export interface ChaseChopperState {
  active: boolean;
  pos: Vec3;
  spotlightTarget: Vec2;
  yaw: number;
}

export interface ChaseRamp {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  launchSpeedY: number;
}

export interface ChaseRoadSegment {
  id: string;
  act: ChaseActName;
  startZ: number;
  endZ: number;
  roadHalfWidth: number;
  themeColor: string;
}

export interface ChaseBoostPad {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  cooldown: number;
}

export interface ChaseState {
  active: boolean;
  seat: VehicleSeat;
  bustedProgress: number; // 0..100
  escapeZone: EscapeHighwayZone;
  vehicles: VehicleState[];
  spikeStrips: SpikeStripZone[];
  distanceToEscape: number;
  progressPercent: number; // 0..100 along 850m highway run
  heatLevel: number; // 1..5 NFS Heat escalation
  takedowns: number;
  nearMisses: number;
  empLockProgress: number; // 0..100 when Enforcer locks EMP
  empShockTimer: number;
  eventToast: string | null;
  eventToastTimer: number;
  sequenceBeat: 'BREAKOUT' | 'ROADBLOCK_GAUNTLET' | 'CHOPPER_INTERCEPT' | 'FINAL_SPRINT';
  spotlightPos: Vec2;
  heavySpawned: boolean;
  cameraShake: number;
  // @pursuit
  roadblocks?: ChaseRoadblock[];
  chopper?: ChaseChopperState;
  ramps?: ChaseRamp[];
  comboScore?: number;
  comboMult?: number;
  comboTimer?: number;
  comboLabel?: string | null;
  comboCashBonus?: number;
  cinematicTimer?: number;
  cinematicKind?: 'takedown' | 'busted' | null;
  cinematicTarget?: Vec3 | null;
  actName?: ChaseActName;
  roadSegments?: ChaseRoadSegment[];
  roadblockWarning?: boolean;
  chopperWarning?: boolean;
  airtimeTotal?: number;
  playerVehicleId?: string;
  playerChaseRole?: 'getaway' | 'interceptor';
  slipstreamCharge?: number; // 0..1
  countermeasureCooldown?: number; // seconds
  countermeasureLabel?: string; // 'SMOKE SCREEN' | 'EMP PULSE'
  rearSmokes?: Vec3[];
  steerAngle?: number; // -1..+1 normalized steering for 3D cockpit wheel
  driftExitBoostTimer?: number;
  boostPads?: ChaseBoostPad[];
}

export interface Waypoint {
  id: string;
  x: number;
  z: number;
  kind: 'move' | 'stack_door' | 'breach_clear';
  doorId?: string;
  stackSide?: 'left' | 'right';
  holdForGoCode: boolean;
  reached: boolean;
}

export interface UnitState {
  id: string;
  callsign: string;
  squadId: string;
  faction: Faction;
  role: UnitRole;
  isPlayerControlled: boolean;
  alive: boolean;
  health: number;
  maxHealth: number;
  position: Vec3;
  velocity: Vec3;
  yaw: number;   // radians; 0 faces -Z (North), +PI/2 faces -X (West), -PI/2 faces +X (East)
  pitch: number; // radians; +up, -down
  radius: number;
  height: number;
  crouching: boolean;
  sprinting: boolean;
  grounded: boolean;
  stance: UnitStance;
  slideTimer: number;
  slideDir: Vec2;
  vaultTimer: number;
  vaultStart: Vec3;
  vaultEnd: Vec3;
  carryingObjective: boolean;

  // Evolving AI skill profile (scales dynamically when AI backfills open slots)
  aiSkillRating: number; // 0..100
  aiSkillTier: AISkillTier;
  aiTrait: AITrait;
  blindedTimer: number;
  flashbangs: number;
  smokes: number;
  c4Charges?: number;
  drones?: number;
  lean: number; // -1 (left) .. 0 (center) .. +1 (right)
  ads?: boolean;
  adsBlend?: number; // 0..1 smooth Right-Click ADS / zoom blend
  adrenalineTimer: number; // >0 grants 2x reload speed & movement boost (3 kills within 10s)
  hostageFollowingId?: string | null;
  hostageRescued?: boolean;

  // Weapon & Armor state
  weaponId: WeaponId;
  attachments?: WeaponAttachments;
  armor: number;
  maxArmor: number;
  ammo: number;
  magSize: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  fireCooldown: number;
  recoilPitch: number;
  recoilYaw: number;
  spreadRad: number;
  shotsFiredBurst: number;

  // AI & tactical orders
  aiState: AIState;
  waypoints: Waypoint[];
  path: Vec2[];
  pathIndex: number;
  hasManualOrder?: boolean;
  targetUnitId: string | null;
  stackedDoorId: string | null;
  stackSlotIndex: number;
  breachTargetPos: Vec2 | null;
  holdPos: Vec2;
  holdYaw: number;
  investigatePos: Vec2 | null;
  alertTimer: number;
  reactionTimer: number;
  burstTimer: number;
  burstPauseTimer: number;
  peekOffsetSign: number;
  lastSeenTargetPos: Vec2 | null;
  suppressionTimer: number;
  hitFlashTimer: number;
  kills: number;
}

export interface SquadState {
  id: string;
  name: string;
  faction: Faction;
  commanderId: string;
  memberIds: string[];
  isAIControlled: boolean;
  goCodePending: boolean;
  goCodeSequence: number;
}

export interface DoorState {
  id: string;
  label: string;
  hingePos: Vec2;
  centerPos: Vec2;
  width: number;
  height: number;
  thickness: number;
  /** Orientation of closed door panel: 'horizontal' runs along X, 'vertical' runs along Z */
  axis: 'horizontal' | 'vertical';
  /** +1 or -1 direction the leaf swings open */
  swingDir: 1 | -1;
  isOpen: boolean;
  openFraction: number; // 0 = closed, 1 = fully open (90 deg)
  breached: boolean;
  isExterior: boolean;
  doorMaterial?: 'glass' | 'wood' | 'metal';
  hp?: number;
  /** Stack-up anchor positions on both sides of the doorway */
  stackAnchors: {
    sideA: [Vec2, Vec2]; // South or West side (left/right of doorway)
    sideB: [Vec2, Vec2]; // North or East side (left/right of doorway)
    breachInsideA: [Vec2, Vec2]; // Fan-out positions when breaching from sideA into sideB
    breachInsideB: [Vec2, Vec2]; // Fan-out positions when breaching from sideB into sideA
  };
}

export interface ScenarioConfig {
  id: ScenarioId;
  name: string;
  subtitle: string;
  description: string;
  minSquadsPerFaction: number;
  maxSquadsPerFaction: number;
  defaultSquadsPerFaction: number;
  squadSize: number;
  roundTimeSeconds: number;
  objectiveType: ObjectiveType;
  chainsIntoHotPursuit: boolean;
  attackerFactionDefault: Faction;
}

export interface FlashbangEvent {
  id: string;
  position: Vec3;
  velocity: Vec3;
  fuseTimer: number;
  detonated: boolean;
  detonateAge: number;
  radius: number;
  throwerFaction: Faction;
}

export interface SmokeGrenadeEvent {
  id: string;
  position: Vec3;
  velocity: Vec3;
  fuseTimer: number;
  deployed: boolean;
  age: number;
  duration: number;
  radius: number;
  throwerFaction: Faction;
}

export interface C4ChargeEvent {
  id: string;
  position: Vec3;
  targetKind: 'door' | 'soft_wall';
  targetId: string;
  planterId: string;
  planterFaction: Faction;
  fuseTimer: number;
  fuseDuration: number;
  detonated: boolean;
  detonateAge: number;
  blastRadius: number;
}

export interface RoundSummary {
  winner: Faction;
  reason: string;
  mvpName: string;
  mvpKills: number;
  clutch: boolean;
  topDamage: number;
  topDamageName: string;
  headshotPct: number;
  cashEarned: number;
}

export interface HostageStats {
  total: number;
  alive: number;
  rescued: number;
  following: number;
}

export interface ShatterEvent {
  id: string;
  colliderId: string;
  kind: 'glass' | 'cover';
  position: Vec3;
  size: Vec3;
  timestamp: number;
}

export interface BombState {
  planted: boolean;
  timer: number;
  maxTimer: number;
  defused: boolean;
  exploded: boolean;
  sitePos: Vec3;
  planterId?: string | null;
}

export interface KothState {
  orderScore: number; // 0..100
  outlawScore: number; // 0..100
  holder: Faction | 'contested' | null;
  zoneCenter: Vec2;
  radius: number;
}

export interface WeaponAttachments {
  suppressor: boolean;
  extendedMag: boolean;
  flashlight: boolean;
}

export type AttachmentKind = keyof WeaponAttachments;

export interface TacticalPing {
  id: string;
  faction: Faction;
  issuerCallsign: string;
  kind: 'enemy' | 'breach' | 'move';
  position: Vec3;
  age: number;
  duration: number;
}

export interface ReconState {
  active: boolean;
  mode: 'drone' | 'cctv';
  dronePos: Vec3;
  droneYaw: number;
  dronePitch?: number;
  activeCamIdx: number;
  taggedUnitIds: string[];
}

export interface FinalKillReplay {
  active: boolean;
  timer: number;
  duration: number;
  shooterPos: Vec3;
  targetPos: Vec3;
  shooterCallsign: string;
  targetCallsign: string;
  weaponName: string;
  headshot: boolean;
  reason: string;
}

export interface CaptainOrder {
  id: string;
  issuerId: string;
  issuerCallsign: string;
  faction: Faction;
  targetUnitId: string;
  kind: 'stack_door' | 'move_hold';
  label: string;
  position: Vec2;
  doorId?: string | null;
  status: 'pending' | 'roger' | 'declined';
  createdTick: number;
}

export interface TeamCaptains {
  order: string | null;
  outlaw: string | null;
}

export interface TeamRosterEntry {
  unitId: string;
  callsign: string;
  faction: Faction;
  isHuman: boolean;
  isCaptain: boolean;
  alive: boolean;
  ready: boolean;
}

export interface RosterByTeam {
  order: TeamRosterEntry[];
  outlaw: TeamRosterEntry[];
}

export interface ProjectileEvent {
  id: string;
  tick: number;
  shooterId: string;
  shooterFaction: Faction;
  origin: Vec3;
  end: Vec3;
  hitUnitId: string | null;
  hitZone: HitZone;
  damage: number;
  killed: boolean;
  wallBanged?: boolean;
  ricochet?: boolean;
  timestamp: number;
}

export interface ActiveBullet {
  id: string;
  shooterId: string;
  shooterFaction: Faction;
  weaponId: WeaponId;
  position: Vec3;
  prevPosition: Vec3;
  velocity: Vec3;
  speed: number;
  baseSpeed: number;
  damage: number;
  headDamage: number;
  penetrated: boolean;
  age: number;
  maxAge: number;
}

export interface AudioEvent {
  id: string;
  kind:
    | 'gunshot_player'
    | 'gunshot_ai'
    | 'hit_body'
    | 'hit_head'
    | 'kill_confirm'
    | 'door_open'
    | 'door_breach'
    | 'reload'
    | 'go_code'
    | 'alarm_pulse'
    | 'bag_pickup'
    | 'getaway_trigger'
    | 'wall_breach'
    | 'normie_panic'
    | 'flashbang_pop'
    | 'nos_boost'
    | 'takedown'
    | 'near_miss'
    | 'spike_hit';
  position: Vec3;
  intensity: number;
}

export interface KillFeedEntry {
  id: string;
  time: number;
  killerCallsign: string;
  killerFaction: Faction;
  victimCallsign: string;
  victimFaction: Faction;
  headshot: boolean;
}

export interface DamageNumberEvent {
  id: string;
  position: Vec3;
  amount: number;
  headshot: boolean;
  killed: boolean;
  timestamp: number;
}

export interface ObjectiveState {
  type: ObjectiveType;
  position: Vec3;
  carrierId: string | null;
  extracted: boolean;
  alarmTriggered: boolean;
  alarmElapsed: number;
  heatLevel: number; // 0..3
  reinforcementCountdown: number;
  reinforcementsSpawned: boolean;
}

export interface ExtractionZone {
  id: string;
  label: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  vanCenter: Vec3;
}

export interface GetawayEventPayload {
  triggered: boolean;
  timestamp: number;
  scenarioId: ScenarioId;
  nextScenarioId: ScenarioId | null;
  extractingFaction: Faction;
  carrierCallsign: string;
  survivors: string[];
  heatLevel: number;
  roundElapsedSeconds: number;
}

export interface MoralShiftRecord {
  tick: number;
  delta: number;
  reason: string;
  newScore: number;
  newTier: MoralTier;
}

export interface MoralStandingSnapshot {
  score: number;
  tier: MoralTier;
  probationActive: boolean;
  probationTimer: number;
  unlockedRoles: string[];
  recentShifts: MoralShiftRecord[];
}

export interface LobbyPlayer {
  id: string;
  name: string;
  isHuman: boolean;
  factionPreference: Faction | 'any';
  moralTier: MoralTier;
  roundsPlayed: number;
}

export interface MatchSlotAssignment {
  slotIndex: number;
  faction: Faction;
  squadName: string;
  playerId: string | null;
  playerName: string;
  isAI: boolean;
}

export interface VoteOption {
  scenarioId: ScenarioId;
  name: string;
  subtitle: string;
  squadsPerFaction: number;
  votes: number;
  voters: string[];
}

export type TournamentPhase = 'IN_MATCH' | 'BETWEEN_ROUND_QUEUE' | 'TOURNAMENT_VOTE';

export interface TournamentState {
  phase: TournamentPhase;
  roundNumber: number;
  cycleNumber: number;
  activeScenarioId: ScenarioId;
  squadsPerFaction: number;
  connectedPlayers: LobbyPlayer[];
  waitingQueue: string[];        // FIFO player IDs
  activeRoster: MatchSlotAssignment[];
  playedThisCycle: string[];
  lastRoundPlayers: string[];
  voteCountdown: number;
  voteOptions: VoteOption[];
  humanVote: ScenarioId | null;
  rotationLog: string[];
}

export interface RoomLabel {
  id: string;
  name: string;
  x: number;
  z: number;
}

export interface SpawnPoint {
  x: number;
  z: number;
  yaw: number;
  holdYaw?: number;
}

export interface MapData {
  name: string;
  seed: number;
  archetype: LocationArchetype;
  variantName: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  roadBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  buildingFootprint: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: AABB[];
  roadColliders: AABB[];
  doors: Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'>[];
  objectiveSpawn: Vec3;
  extractionZone: ExtractionZone;
  escapeHighwayZone: EscapeHighwayZone;
  roadLoopWaypoints: Vec2[];
  interceptorSpawns: SpawnPoint[];
  attackerSpawns: SpawnPoint[];
  defenderSpawns: SpawnPoint[];
  reinforcementSpawns: SpawnPoint[];
  vipSpawn: SpawnPoint;
  normieSpawns?: SpawnPoint[];
  roomLabels: RoomLabel[];
}

export interface InputIntent {
  moveForward: number; // -1..1
  moveRight: number;   // -1..1
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  crouchJustPressed: boolean;
  jumpPressed: boolean;
  handbrake: boolean;
  fireHeld: boolean;
  fireJustPressed: boolean;
  adsHeld?: boolean;
  reloadPressed: boolean;
  interactPressed: boolean;
  squadOrderPressed: boolean;
  goCodePressed: boolean;
  regroupPressed: boolean;
  seatSwapPressed: boolean;
  flashbangPressed: boolean;
  smokePressed?: boolean;
  c4Pressed?: boolean;
  leanInput?: -1 | 0 | 1;
  aimDoorId: string | null;
}

export interface MatchSnapshot {
  tick: number;
  timeSeconds: number;
  phase: MatchPhase;
  planningTimer: number;
  readyPlayerIds: string[];
  humanPlayerIds: string[];
  captainOrders: CaptainOrder[];
  captains: TeamCaptains;
  rosterByTeam: RosterByTeam;
  roundTimeRemaining: number;
  roundOver: boolean;
  winnerFaction: Faction | null;
  winReason: string;
  scenario: ScenarioConfig;
  mapName: string;
  mapSeed: number;
  playerFaction: Faction;
  commanderId: string;
  selectedUnitIds: string[];
  selectedUnitId?: string | 'all';
  units: UnitState[];
  squads: SquadState[];
  doors: DoorState[];
  objective: ObjectiveState;
  extractionZone: ExtractionZone;
  chase: ChaseState;
  moralStanding: MoralStandingSnapshot;
  tournament: TournamentState;
  recentProjectiles: ProjectileEvent[];
  activeBullets: ActiveBullet[];
  recentAudio: AudioEvent[];
  recentDamage: DamageNumberEvent[];
  killFeed: KillFeedEntry[];
  getawayEvent: GetawayEventPayload | null;
  goCodeActiveCount: number;
  goCodePulseTimer: number;
  contextualPrompt: string | null;
  aimedDoorId: string | null;
  aimedDoorLabel?: string | null;
  aimedDoorDist?: number | null;
  aimedPoint?: Vec2 | null;
  playerHitMarker: { active: boolean; killed: boolean; headshot: boolean; timer: number };
  lastDamageFrom: Vec2 | null;
  lastDamageTick: number;
  lastHitKind: 'armor' | 'flesh' | 'head' | 'kill' | null;
  lastHitTick: number;
  playerRoleHeadline: string;
  playerRoleObjective: string;
  activePerkLabel: string;
  activePerkDesc: string;
  bountyActive?: boolean;
  teamSwapNonce: number;
  getawayTransitionTimer: number;
  entrySlowMoTimer?: number;
  timeScale?: number;
  breachedWallIds: string[];
  shatterEvents: ShatterEvent[];
  colliderDamage: Record<string, { hp: number; maxHp: number }>;
  bombState?: BombState | null;
  kothState?: KothState | null;
  aimedSoftWallId: string | null;
  blackoutTimer: number;
  spectatorCooldown: number;
  normieStats: NormieStats;
  flashbangs: FlashbangEvent[];
  smokes: SmokeGrenadeEvent[];
  c4Events: C4ChargeEvent[];
  playerBlindedTimer: number;
  playerLean: number;
  playerAds?: boolean;
  playerAdsBlend?: number;
  playerAdrenalineTimer: number;
  playerSmokes: number;
  playerC4: number;
  playerDrones?: number;
  roundSummary: RoundSummary | null;
  hostageStats: HostageStats;
  doubleOrNothingStreak: number;
  playerCash: number;
  ownedWeapons: WeaponId[];
  playerAttachments: WeaponAttachments;
  unlockedAttachments: AttachmentKind[];
  pings: TacticalPing[];
  reconState: ReconState;
  finalKillReplay: FinalKillReplay | null;
  securityCameras: SecurityCameraState[];
  laserTripwires: LaserTripwireState[];
  breakerBox?: BreakerBoxState | null;
}

export interface BreakerBoxState {
  position: Vec3;
  disabled: boolean;
  cooldown: number;
}

export interface SecurityCameraState {
  id: string;
  position: Vec3;
  yaw: number;
  sweepCenter: number;
  sweepRange: number;
  alertProgress: number; // 0..100
  detectProgress?: number; // 0..1 normalized 2.2s lock-on progress (cyan -> amber -> crimson)
  alive: boolean;
}

export interface LaserTripwireState {
  id: string;
  start: Vec2;
  end: Vec2;
  y: number;
  active: boolean;
  tripped: boolean;
}

export interface NormieStats {
  total: number;
  alive: number;
  panicked: number;
  escaped: number;
  casualties: number;
}
