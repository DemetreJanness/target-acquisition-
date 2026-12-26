import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { ACHIEVEMENTS } from '../src/sim/achievements';
import {
  findVaultableCoverAhead,
  forwardFromYawPitch,
  raycastHitscan,
  resolveCircleWorldCollision,
  rightFromYaw,
} from '../src/sim/collision';
import { FIXED_DT, TacticalSimulation } from '../src/sim/gameLoop';
import { getScenario } from '../src/sim/scenarios';
import { applySecondaryVehicleInput } from '../src/sim/vehicles';
import { getWeapon } from '../src/sim/weapons';
import type {
  CameraMode,
  Faction,
  InputIntent,
  MatchSnapshot,
  ScenarioId,
  UnitState,
  Vec3,
} from '../src/sim/types';
import type {
  ChatChannel,
  ChatMessage,
  ClientMessage,
  CreateRoomRequest,
  MatchStatsDelta,
  QuickMatchRequest,
  ServerListing,
  ServerMessage,
  TacticalCmdPayload,
  VoiceChannel,
  VoicePeerState,
} from '../src/net/protocol';
import { AccountStore, verifyGoogleIdToken } from './accounts';

const PORT = Number(process.env.PORT || 8080);
const HOST = '0.0.0.0';
const TICK_RATE = 60;
const SNAPSHOT_EVERY_N_TICKS = 2; // 30 Hz authoritative snapshot broadcast
const REWIND_BUFFER_TICKS = 15;   // 250 ms hitscan lag-compensation history
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const accountStore = new AccountStore();

interface ConnectedClient {
  id: string;
  name: string;
  ws: WebSocket;
  accountSub: string | null; // null = ephemeral Guest (saves NOTHING)
  roomId: string | null;
  assignedUnitId: string | null;
  assignedVehicleId: string | null;
  faction: Faction;
  preferredFaction: 'order' | 'outlaw' | null;
  swappedTeamThisRound: boolean;
  isSpectator: boolean;
  lastSeq: number;
  mode: CameraMode;
  latestIntent: InputIntent;
  voiceMicActive: boolean;
  voiceChannel: VoiceChannel;
  voiceSpeaking: boolean;
}

interface RewindFrame {
  tick: number;
  positions: Map<string, { pos: Vec3; crouching: boolean; alive: boolean }>;
}

interface GameRoom {
  id: string;
  name: string;
  hostName: string;
  isOfficial: boolean;
  autoBalanceTeams: boolean;
  createdAt: number;
  emptySince: number | null;
  hadHumanPlayer: boolean;
  sim: TacticalSimulation;
  clients: Map<string, ConnectedClient>;
  chatHistory: ChatMessage[];
  rewindHistory: RewindFrame[];
  lastRoundOver: boolean;
}

const EMPTY_INTENT: InputIntent = {
  moveForward: 0,
  moveRight: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  crouch: false,
  crouchJustPressed: false,
  jumpPressed: false,
  handbrake: false,
  fireHeld: false,
  fireJustPressed: false,
  reloadPressed: false,
  interactPressed: false,
  squadOrderPressed: false,
  goCodePressed: false,
  regroupPressed: false,
  seatSwapPressed: false,
  flashbangPressed: false,
  smokePressed: false,
  c4Pressed: false,
  leanInput: 0,
  adsHeld: false,
  aimDoorId: null,
};

/**
 * Multi-Room Authoritative 60 Hz Node.js Game Server Host + Static Frontend + REST API.
 * - Binds HTTP + WebSocket to 0.0.0.0 on process.env.PORT || 8080
 * - Serves built Vite frontend from dist/ (with SPA fallback to dist/index.html)
 * - REST API:
 *     GET  /api/config       -> public config ({ googleClientId, achievementCount })
 *     POST /api/auth/google  -> verifies Google ID token / dev token, returns saved profile
 *     GET  /api/leaderboard  -> ranked logged-in accounts only (guests excluded)
 *     GET  /api/profile/:sub -> fetches a logged-in account profile
 *     POST /api/stats/record -> records match stats ONLY for signed-in Google accounts
 *     GET  /api/servers      -> lists active rooms
 *     POST /api/servers      -> spins up a new custom authoritative room
 */
const VALID_SCENARIO_IDS: readonly ScenarioId[] = [
  'heist_extract',
  'vip_escort',
  'tactical_raid',
  'hot_pursuit',
  'hostage_rescue',
  'bomb_defusal',
  'king_of_vault',
  'convoy_ambush',
];

function isValidScenarioId(id: unknown): id is ScenarioId {
  return typeof id === 'string' && (VALID_SCENARIO_IDS as readonly string[]).includes(id);
}

const rooms = new Map<string, GameRoom>();
const allClients = new Map<string, ConnectedClient>();
let roomCounter = 0;
let clientCounter = 0;
let chatCounter = 0;

function createRoom(cfg: CreateRoomRequest & { isOfficial?: boolean }): GameRoom {
  const id = `srv_${++roomCounter}`;
  const scenario = getScenario(cfg.scenarioId);
  const sim = new TacticalSimulation(cfg.scenarioId);
  sim.tournament.setSquadsPerFaction(
    Math.max(scenario.minSquadsPerFaction, Math.min(scenario.maxSquadsPerFaction, cfg.squadsPerFaction))
  );
  if (cfg.mapSeed !== 404) {
    sim.loadMapSeed(cfg.mapSeed);
  } else {
    sim.resetRound(cfg.scenarioId, scenario.attackerFactionDefault);
  }

  sim.onGetawayTriggered((payload) => {
    console.log(`[HOST][${id}][OnGetawayTriggered]`, JSON.stringify(payload));
  });

  const now = Date.now();
  const room: GameRoom = {
    id,
    name: cfg.name.trim().slice(0, 36) || `TACTICAL ROOM #${roomCounter}`,
    hostName: cfg.hostName.trim().slice(0, 20) || 'HOST',
    isOfficial: Boolean(cfg.isOfficial),
    autoBalanceTeams: cfg.autoBalanceTeams !== false,
    createdAt: now,
    emptySince: now,
    hadHumanPlayer: false,
    sim,
    clients: new Map(),
    chatHistory: [],
    rewindHistory: [],
    lastRoundOver: false,
  };

  rooms.set(id, room);
  console.log(
    `[HOST] Room created: ${room.id} "${room.name}" (${cfg.scenarioId}, seed #${sim.map.seed}, ${sim.tournament.getSquadsPerFaction()}v${sim.tournament.getSquadsPerFaction()})`
  );
  broadcastRoomList();
  return room;
}

const NEW_ROOM_GRACE_MS = 12_000;
const EMPTY_ROOM_PRUNE_MS = 10_000;

function getServerListings(): ServerListing[] {
  const now = Date.now();
  const list: ServerListing[] = [];
  for (const r of rooms.values()) {
    // Only advertise real active rooms with >= 1 human player (or freshly created within 12s before host joins)
    if (r.clients.size === 0 && (r.hadHumanPlayer || now - r.createdAt > NEW_ROOM_GRACE_MS)) {
      continue;
    }
    const snap = r.sim.getSnapshot();
    const activePlayers = Array.from(r.clients.values()).filter((c) => !c.isSpectator).length;
    const spectators = Array.from(r.clients.values()).filter((c) => c.isSpectator).length;
    const totalCombatants = snap.units.filter(
      (u) => u.faction === 'order' || u.faction === 'outlaw'
    ).length;
    list.push({
      id: r.id,
      name: r.name,
      hostName: r.hostName,
      scenarioId: snap.scenario.id,
      scenarioName: snap.scenario.name,
      mapName: snap.mapName,
      mapSeed: snap.mapSeed,
      squadsPerFaction: snap.tournament.squadsPerFaction,
      activePlayers,
      maxActivePlayers: Math.max(2, totalCombatants),
      spectators,
      totalConnected: r.clients.size,
      phase: snap.tournament.phase,
      chaseActive: snap.chase.active,
      isOfficial: r.isOfficial,
      autoBalanceTeams: r.autoBalanceTeams,
      createdAt: r.createdAt,
    });
  }
  return list.sort((a, b) => b.totalConnected - a.totalConnected || b.createdAt - a.createdAt);
}

function sendMsg(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoomList(): void {
  const msg: ServerMessage = {
    type: 'room_list',
    rooms: getServerListings(),
    serverTime: Date.now(),
  };
  for (const c of allClients.values()) {
    sendMsg(c.ws, msg);
  }
}

function authenticateClientSocket(
  client: ConnectedClient,
  accountSub: string | null | undefined,
  requestedName?: string
): void {
  if (accountSub === undefined) return;

  if (typeof accountSub === 'string' && accountSub.trim().length > 0) {
    const profile = accountStore.getProfile(accountSub.trim());
    if (profile) {
      client.accountSub = profile.sub;
      client.name = (requestedName || profile.name).slice(0, 20) || client.name;
      sendMsg(client.ws, {
        type: 'auth_ack',
        accountSub: client.accountSub,
        isGuest: false,
        profile,
      });
      return;
    }
  }

  // Ephemeral Guest mode — saves NOTHING
  client.accountSub = null;
  if (requestedName) {
    client.name = requestedName.slice(0, 20) || client.name;
  }
  sendMsg(client.ws, {
    type: 'auth_ack',
    accountSub: null,
    isGuest: true,
    profile: null,
  });
}

function persistRoundStatsForSignedInClients(room: GameRoom, snap: MatchSnapshot): void {
  for (const client of room.clients.values()) {
    // Guests (accountSub === null) save NOTHING!
    if (client.accountSub === null) continue;

    const unit = client.assignedUnitId
      ? snap.units.find((u) => u.id === client.assignedUnitId) ?? null
      : null;
    const won =
      !client.isSpectator && snap.winnerFaction !== null && snap.winnerFaction === client.faction;
    const lost =
      !client.isSpectator && snap.winnerFaction !== null && snap.winnerFaction !== client.faction;

    const delta: MatchStatsDelta = {
      matchesPlayed: client.isSpectator ? 0 : 1,
      wins: won ? 1 : 0,
      losses: lost ? 1 : 0,
      roundsWon: won ? 1 : 0,
      eloDelta: won ? 25 : lost ? -15 : 0,
      kills: unit?.kills ?? 0,
      deaths: unit && !unit.alive ? 1 : 0,
      flawlessRounds: won && unit && unit.alive ? 1 : 0,
      enforcerRounds: !client.isSpectator && client.faction === 'order' ? 1 : 0,
      ratRounds: !client.isSpectator && client.faction === 'outlaw' ? 1 : 0,
      vaultBagsExtracted: won && snap.objective.extracted ? 1 : 0,
      highwayEscapes: won && snap.chase.active && snap.chase.progressPercent >= 100 ? 1 : 0,
      takedowns: client.isSpectator ? 0 : snap.chase.takedowns,
      nearMisses: client.isSpectator ? 0 : snap.chase.nearMisses,
      softWallsBreached: client.isSpectator ? 0 : snap.breachedWallIds.length,
      doorsBreached: client.isSpectator ? 0 : snap.doors.filter((d) => d.breached).length,
      camerasDestroyed: client.isSpectator
        ? 0
        : snap.securityCameras.filter((c) => !c.alive).length,
      lasersDisarmed: client.isSpectator
        ? 0
        : snap.laserTripwires.filter((l) => !l.active).length,
      normiesRescued: client.isSpectator ? 0 : snap.normieStats.escaped,
      normieCasualties: client.isSpectator ? 0 : snap.normieStats.casualties,
      cashEarned: client.isSpectator ? 0 : Math.max(0, snap.playerCash),
      doubleOrNothingBest: client.isSpectator ? 0 : snap.doubleOrNothingStreak,
      mapsPlayedCount: client.isSpectator ? 0 : 1,
      mapsWonCount: won ? 1 : 0,
    };

    const result = accountStore.recordMatchStats(client.accountSub, delta);
    if (result) {
      sendMsg(client.ws, {
        type: 'profile_update',
        profile: result.profile,
        newlyUnlocked: result.newlyUnlocked,
      });
    }
  }
}

function getClientCallsign(room: GameRoom, client: ConnectedClient): string {
  if (client.assignedUnitId) {
    const u = room.sim.getSnapshot().units.find((unit) => unit.id === client.assignedUnitId);
    if (u) return u.callsign;
  }
  return client.name;
}

function buildVoicePeerState(room: GameRoom, client: ConnectedClient): VoicePeerState {
  return {
    clientId: client.id,
    unitId: client.assignedUnitId,
    callsign: getClientCallsign(room, client),
    faction: client.faction,
    micActive: client.voiceMicActive,
    channel: client.voiceChannel,
    speaking: client.voiceSpeaking,
  };
}

function broadcastVoicePeers(room: GameRoom): void {
  const peers = Array.from(room.clients.values()).map((c) => buildVoicePeerState(room, c));
  const msg: ServerMessage = { type: 'voice_peers', peers };
  for (const c of room.clients.values()) {
    sendMsg(c.ws, msg);
  }
}

function assignSlotsForRoom(room: GameRoom): void {
  const snap = room.sim.getSnapshot();
  // Release all combatant slots back to AI before reassigning human players 1-for-1
  for (const u of snap.units) {
    if (u.faction === 'order' || u.faction === 'outlaw') {
      u.isPlayerControlled = false;
    }
  }

  // Order combatant units per team so primary commander is always slot 0 on playerFaction
  const sortTeamUnits = (faction: 'order' | 'outlaw'): UnitState[] => {
    const team = snap.units.filter((u) => u.faction === faction && u.alive);
    team.sort((a, b) => {
      if (a.id === snap.commanderId) return -1;
      if (b.id === snap.commanderId) return 1;
      return a.id.localeCompare(b.id);
    });
    return team;
  };

  const pools: Record<'order' | 'outlaw', UnitState[]> = {
    order: sortTeamUnits('order'),
    outlaw: sortTeamUnits('outlaw'),
  };
  const usedCounts: Record<'order' | 'outlaw', number> = { order: 0, outlaw: 0 };
  const captains: Record<'order' | 'outlaw', string | null> = { order: null, outlaw: null };
  const humanUnitIds: string[] = [];

  const defaultFirstFaction: 'order' | 'outlaw' =
    snap.playerFaction === 'order' ? 'order' : 'outlaw';
  const defaultSecondFaction: 'order' | 'outlaw' =
    defaultFirstFaction === 'order' ? 'outlaw' : 'order';

  const claimFrom = (faction: 'order' | 'outlaw'): UnitState | null => {
    const next = pools[faction].shift() ?? null;
    if (next) {
      usedCounts[faction]++;
    }
    return next;
  };

  for (const client of room.clients.values()) {
    let chosen: UnitState | null = null;

    if (client.preferredFaction) {
      chosen = claimFrom(client.preferredFaction);
      if (!chosen) {
        const other: 'order' | 'outlaw' =
          client.preferredFaction === 'order' ? 'outlaw' : 'order';
        chosen = claimFrom(other);
      }
    } else {
      // Auto-balance across both teams so all-human squads fill evenly, starting with primary faction
      const preferFirst =
        usedCounts[defaultFirstFaction] <= usedCounts[defaultSecondFaction];
      const firstPick = preferFirst ? defaultFirstFaction : defaultSecondFaction;
      const secondPick = preferFirst ? defaultSecondFaction : defaultFirstFaction;
      chosen = claimFrom(firstPick) ?? claimFrom(secondPick);
    }

    if (chosen && (chosen.faction === 'order' || chosen.faction === 'outlaw')) {
      client.assignedUnitId = chosen.id;
      client.faction = chosen.faction;
      client.isSpectator = false;
      chosen.isPlayerControlled = true;
      humanUnitIds.push(chosen.id);
      if (captains[chosen.faction] === null) {
        captains[chosen.faction] = chosen.id;
      }
    } else {
      client.assignedUnitId = null;
      client.faction = 'neutral';
      client.isSpectator = true;
    }
  }

  // Keep primary commander flagged player-controlled if room has 0 humans
  if (humanUnitIds.length === 0) {
    const primary = snap.units.find((u) => u.id === snap.commanderId);
    if (primary) primary.isPlayerControlled = true;
  }

  room.sim.setHumanPlayers(humanUnitIds);
  room.sim.setCaptain('order', captains.order);
  room.sim.setCaptain('outlaw', captains.outlaw);
  broadcastVoicePeers(room);
}

function removeClientFromCurrentRoom(client: ConnectedClient): void {
  if (!client.roomId) return;
  const prev = rooms.get(client.roomId);
  if (prev) {
    prev.clients.delete(client.id);
    assignSlotsForRoom(prev);
    if (prev.clients.size === 0) {
      prev.emptySince = Date.now();
    }
  }
  client.roomId = null;
  client.assignedUnitId = null;
  client.assignedVehicleId = null;
  client.preferredFaction = null;
  client.swappedTeamThisRound = false;
  client.isSpectator = true;
  client.voiceSpeaking = false;
}

function joinClientToRoom(client: ConnectedClient, roomId: string): void {
  const target = rooms.get(roomId) ?? rooms.values().next().value;
  if (!target) return;

  removeClientFromCurrentRoom(client);
  client.roomId = target.id;
  target.emptySince = null;
  target.hadHumanPlayer = true;
  target.clients.set(client.id, client);
  assignSlotsForRoom(target);

  sendMsg(client.ws, {
    type: 'welcome',
    playerId: client.id,
    roomId: target.id,
    roomName: target.name,
    assignedUnitId: client.assignedUnitId,
    faction: client.faction,
    isSpectator: client.isSpectator,
    mapSeed: target.sim.map.seed,
    serverTickRate: TICK_RATE,
    accountSub: client.accountSub,
  });

  // Deliver recent room chat history (filtered to 'all' + player's own faction)
  const visibleHistory = target.chatHistory.filter(
    (m) => m.channel === 'all' || m.faction === client.faction
  );
  sendMsg(client.ws, { type: 'chat_history', messages: visibleHistory });

  broadcastRoomList();
}

function clearEdgeTriggeredIntents(intent: InputIntent): void {
  intent.fireJustPressed = false;
  intent.reloadPressed = false;
  intent.interactPressed = false;
  intent.squadOrderPressed = false;
  intent.goCodePressed = false;
  intent.regroupPressed = false;
  intent.seatSwapPressed = false;
  intent.flashbangPressed = false;
  intent.smokePressed = false;
  intent.c4Pressed = false;
  intent.jumpPressed = false;
  intent.crouchJustPressed = false;
}

function syncAndStepSecondaryChaseVehicles(
  room: GameRoom,
  primaryClient: ConnectedClient | null,
  dt: number
): void {
  const snap = room.sim.getSnapshot();
  if (!snap.chase.active) {
    for (const c of room.clients.values()) {
      c.assignedVehicleId = null;
    }
    return;
  }

  const primaryVehId = snap.chase.playerVehicleId ?? 'veh_getaway';
  if (primaryClient) {
    primaryClient.assignedVehicleId = primaryVehId;
  }

  const claimed = new Set<string>([primaryVehId]);

  // Preserve valid existing vehicle assignments for secondary human players
  for (const c of room.clients.values()) {
    if (c === primaryClient || c.isSpectator || !c.assignedUnitId) {
      if (c !== primaryClient) c.assignedVehicleId = null;
      continue;
    }
    if (c.assignedVehicleId) {
      const existing = snap.chase.vehicles.find(
        (v) => v.id === c.assignedVehicleId && v.alive && !claimed.has(v.id)
      );
      if (existing) {
        claimed.add(existing.id);
      } else {
        c.assignedVehicleId = null;
      }
    }
  }

  // Assign opposing-team pursuit cars to any unassigned secondary human drivers:
  // Matches by vehicle faction first (handles both Hot Pursuit & Convoy Ambush cleanly!)
  for (const c of room.clients.values()) {
    if (c === primaryClient || c.isSpectator || !c.assignedUnitId || c.assignedVehicleId) continue;

    if (c.faction === 'order' || c.faction === 'outlaw') {
      const factionMatch = snap.chase.vehicles.find(
        (v) =>
          v.faction === c.faction &&
          (v.kind === 'getaway_van' || v.kind === 'interceptor') &&
          v.alive &&
          !claimed.has(v.id)
      );
      if (factionMatch) {
        c.assignedVehicleId = factionMatch.id;
        claimed.add(factionMatch.id);
      } else if (c.faction === 'order') {
        const freeInterceptor = snap.chase.vehicles.find(
          (v) => v.kind === 'interceptor' && v.alive && !claimed.has(v.id)
        );
        if (freeInterceptor) {
          c.assignedVehicleId = freeInterceptor.id;
          claimed.add(freeInterceptor.id);
        }
      } else if (c.faction === 'outlaw') {
        const freeGetaway = snap.chase.vehicles.find(
          (v) => v.kind === 'getaway_van' && v.alive && !claimed.has(v.id)
        );
        if (freeGetaway) {
          c.assignedVehicleId = freeGetaway.id;
          claimed.add(freeGetaway.id);
        }
      }
    }
  }

  // Step secondary human drivers BEFORE sim.step so stepGetawayChase honors humanDriverUnitId
  for (const c of room.clients.values()) {
    if (c === primaryClient || c.isSpectator || !c.assignedUnitId || !c.assignedVehicleId) continue;

    applySecondaryVehicleInput(
      snap.chase,
      room.sim.map,
      c.assignedUnitId,
      c.assignedVehicleId,
      c.latestIntent,
      dt
    );

    // Keep secondary driver's unit position/yaw synced with their vehicle for spatial voice & avatars
    const veh = snap.chase.vehicles.find((v) => v.id === c.assignedVehicleId);
    const unit = snap.units.find((u) => u.id === c.assignedUnitId);
    if (veh && unit) {
      unit.position.x = veh.position.x;
      unit.position.y = veh.position.y;
      unit.position.z = veh.position.z;
      unit.yaw = veh.yaw;
    }

    clearEdgeTriggeredIntents(c.latestIntent);
  }
}

function applySecondaryCommanderInput(room: GameRoom, client: ConnectedClient, dt: number): void {
  const snap = room.sim.getSnapshot();
  if (!client.assignedUnitId || client.assignedUnitId === snap.commanderId) return;
  const unit: UnitState | undefined = snap.units.find((u) => u.id === client.assignedUnitId);
  if (!unit || !unit.alive) {
    clearEdgeTriggeredIntents(client.latestIntent);
    return;
  }

  const intent = client.latestIntent;
  const breachedSet = new Set(snap.breachedWallIds);
  const activeCols = room.sim.map.colliders.filter((c) => !breachedSet.has(c.id));

  unit.yaw = intent.yaw;
  unit.pitch = Math.max(-1.42, Math.min(1.42, intent.pitch));
  unit.crouching = intent.crouch;
  unit.sprinting = intent.sprint && !intent.crouch && intent.moveForward > 0.1;

  // Smooth lean interpolation
  const targetLean = intent.leanInput ?? 0;
  unit.lean = (unit.lean ?? 0) + (targetLean - (unit.lean ?? 0)) * Math.min(1, dt * 12);

  // Cooldowns & reloading
  if (unit.fireCooldown > 0) unit.fireCooldown = Math.max(0, unit.fireCooldown - dt);
  if (unit.reloading) {
    unit.reloadTimer -= dt;
    if (unit.reloadTimer <= 0) {
      const needed = unit.magSize - unit.ammo;
      const take = Math.min(needed, unit.reserveAmmo);
      unit.ammo += take;
      unit.reserveAmmo -= take;
      unit.reloading = false;
      unit.reloadTimer = 0;
    }
  }

  if (client.mode === 'fps') {
    const fwd = forwardFromYawPitch(unit.yaw, 0);
    const right = rightFromYaw(unit.yaw);

    // Tactical slide trigger while sprinting
    if (intent.crouchJustPressed && unit.sprinting && unit.slideTimer <= 0 && unit.vaultTimer <= 0) {
      unit.slideTimer = 0.52;
      unit.slideDir = { x: fwd.x, z: fwd.z };
      unit.stance = 'sliding';
    }

    // Cover vault or jump
    if (intent.jumpPressed && unit.grounded && unit.vaultTimer <= 0) {
      const vault = findVaultableCoverAhead(unit.position, unit.yaw, unit.radius, activeCols, snap.doors);
      if (vault) {
        unit.vaultTimer = 0.34;
        unit.vaultStart = { ...unit.position };
        unit.vaultEnd = { x: vault.x, y: 0, z: vault.z };
        unit.stance = 'vaulting';
      } else {
        unit.velocity.y = 5.6;
        unit.grounded = false;
      }
    }

    if (unit.vaultTimer > 0) {
      unit.vaultTimer = Math.max(0, unit.vaultTimer - dt);
      const t = 1 - unit.vaultTimer / 0.34;
      unit.position.x = unit.vaultStart.x + (unit.vaultEnd.x - unit.vaultStart.x) * t;
      unit.position.z = unit.vaultStart.z + (unit.vaultEnd.z - unit.vaultStart.z) * t;
      unit.position.y = Math.sin(t * Math.PI) * 1.05;
      if (unit.vaultTimer <= 0) {
        unit.position.y = 0;
        unit.stance = 'standing';
      }
    } else {
      let mx = fwd.x * intent.moveForward + right.x * intent.moveRight;
      let mz = fwd.z * intent.moveForward + right.z * intent.moveRight;
      let speed = unit.crouching ? 2.55 : intent.sprint ? 6.15 : 4.35;

      if (unit.slideTimer > 0) {
        unit.slideTimer = Math.max(0, unit.slideTimer - dt);
        mx = unit.slideDir.x;
        mz = unit.slideDir.z;
        speed = 7.4 * (0.45 + 0.55 * (unit.slideTimer / 0.52));
        unit.crouching = true;
        if (unit.slideTimer <= 0) unit.stance = 'standing';
      } else {
        const mag = Math.hypot(mx, mz);
        if (mag > 1) {
          mx /= mag;
          mz /= mag;
        }
      }

      const next = resolveCircleWorldCollision(
        { x: unit.position.x + mx * speed * dt, z: unit.position.z + mz * speed * dt },
        unit.radius,
        activeCols,
        snap.doors
      );
      unit.velocity.x = (next.x - unit.position.x) / dt;
      unit.velocity.z = (next.z - unit.position.z) / dt;
      unit.position.x = next.x;
      unit.position.z = next.z;

      if (!unit.grounded) {
        unit.velocity.y -= 16.5 * dt;
        unit.position.y += unit.velocity.y * dt;
        if (unit.position.y <= 0) {
          unit.position.y = 0;
          unit.velocity.y = 0;
          unit.grounded = true;
        }
      }
    }

    // Manual reload
    if (intent.reloadPressed && !unit.reloading && unit.ammo < unit.magSize && unit.reserveAmmo > 0) {
      unit.reloading = true;
      unit.reloadTimer = unit.reloadDuration;
    }

    // Secondary commander firing (disabled during 60s planning phase)
    if (
      snap.phase !== 'planning' &&
      (intent.fireHeld || intent.fireJustPressed) &&
      !unit.reloading &&
      unit.fireCooldown <= 0
    ) {
      if (unit.ammo > 0) {
        const spec = getWeapon(unit.weaponId);
        unit.ammo = Math.max(0, unit.ammo - 1);
        unit.fireCooldown = spec.fireInterval;

        const eyeH = unit.crouching ? 1.05 : 1.52;
        const leanOff = (unit.lean ?? 0) * 0.42;
        const origin: Vec3 = {
          x: unit.position.x + right.x * leanOff,
          y: unit.position.y + eyeH,
          z: unit.position.z + right.z * leanOff,
        };

        const pellets = Math.max(1, spec.pellets);
        for (let p = 0; p < pellets; p++) {
          const pYaw = unit.yaw + (pellets > 1 ? (Math.random() - 0.5) * 2 * spec.pelletSpread : 0);
          const pPitch = unit.pitch + (pellets > 1 ? (Math.random() - 0.5) * 2 * spec.pelletSpread : 0);
          const dir = forwardFromYawPitch(pYaw, pPitch);
          const hit = raycastHitscan(origin, dir, 75, unit.id, activeCols, snap.doors, snap.units);

          if (spec.breachesDoorsAndSoftWalls && hit.distance < 4.5) {
            if (hit.doorId) {
              const d = snap.doors.find((dr) => dr.id === hit.doorId);
              if (d && !d.isOpen) {
                d.isOpen = true;
                d.breached = true;
              }
            } else if (hit.colliderId) {
              room.sim.breachSoftWall(hit.colliderId);
            }
          }

          if (hit.unitId) {
            const victim = snap.units.find((u) => u.id === hit.unitId);
            if (victim && victim.alive && victim.faction !== unit.faction) {
              const baseDmg = hit.hitZone === 'head' ? spec.headDamage : spec.bodyDamage;
              let dmg = baseDmg;
              if (hit.hitZone === 'body' && victim.armor > 0) {
                const absorbed = Math.min(victim.armor, Math.round(baseDmg * 0.45));
                victim.armor -= absorbed;
                dmg = baseDmg - absorbed;
              }
              victim.health = Math.max(0, victim.health - dmg);
              victim.hitFlashTimer = 0.16;
              if (victim.health <= 0) {
                victim.alive = false;
                victim.aiState = 'DEAD';
                if (victim.role !== 'normie' && victim.role !== 'vip' && victim.role !== 'hostage') {
                  unit.kills++;
                }
                if (victim.carryingObjective) {
                  victim.carryingObjective = false;
                }
              }
            }
          }
        }

        if (unit.ammo === 0 && unit.reserveAmmo > 0) {
          unit.reloading = true;
          unit.reloadTimer = unit.reloadDuration;
        }
      } else if (unit.reserveAmmo > 0) {
        unit.reloading = true;
        unit.reloadTimer = unit.reloadDuration;
      }
    }

    // Secondary commander C4 breaching charge
    if (intent.c4Pressed && snap.phase !== 'planning') {
      room.sim.triggerC4Breach(unit);
    }

    // Secondary commander interact: bomb plant/defuse, breach nearby soft wall, or open/close nearby door
    if (intent.interactPressed) {
      let handledBomb = false;
      if (snap.phase !== 'planning' && snap.bombState) {
        const site = snap.bombState.sitePos;
        const distToSite = Math.hypot(site.x - unit.position.x, site.z - unit.position.z);
        if (distToSite <= 2.6) {
          if (unit.faction === 'outlaw' && !snap.bombState.planted) {
            handledBomb = room.sim.plantBomb(unit);
          } else if (
            unit.faction === 'order' &&
            snap.bombState.planted &&
            !snap.bombState.defused &&
            !snap.bombState.exploded
          ) {
            handledBomb = room.sim.defuseBomb(unit);
          }
        }
      }

      if (!handledBomb) {
        const nearWall = activeCols.find((c) => {
          if (c.kind !== 'soft_wall') return false;
          const cx = (c.minX + c.maxX) / 2;
          const cz = (c.minZ + c.maxZ) / 2;
          return Math.hypot(cx - unit.position.x, cz - unit.position.z) < 2.4;
        });
        if (nearWall) {
          room.sim.breachSoftWall(nearWall.id);
        } else {
          let closestDoor = null;
          let closestDist = 2.6;
          for (const d of snap.doors) {
            const dist = Math.hypot(d.centerPos.x - unit.position.x, d.centerPos.z - unit.position.z);
            if (dist < closestDist) {
              closestDist = dist;
              closestDoor = d;
            }
          }
          if (closestDoor && !(snap.phase === 'planning' && closestDoor.isExterior)) {
            closestDoor.isOpen = !closestDoor.isOpen;
          }
        }
      }
    }
  }

  clearEdgeTriggeredIntents(intent);
}

function resetTeamSwapFlags(room: GameRoom): void {
  for (const c of room.clients.values()) {
    c.swappedTeamThisRound = false;
  }
}

function handleTacticalCommand(
  room: GameRoom,
  client: ConnectedClient,
  payload: TacticalCmdPayload
): void {
  const sim = room.sim;
  const snap = sim.getSnapshot();
  const isPrimary = !client.isSpectator && client.assignedUnitId === snap.commanderId;
  const isCaptain =
    !client.isSpectator &&
    client.assignedUnitId !== null &&
    (snap.captains.order === client.assignedUnitId ||
      snap.captains.outlaw === client.assignedUnitId);
  const isFriendlyCommander = !client.isSpectator && client.faction === snap.playerFaction;

  // Spectators / everyone may vote, trigger spectator powers, or switch team during planning
  if (payload.cmd === 'vote') {
    sim.tournament.castHumanVote(payload.scenarioId);
    return;
  }
  if (payload.cmd === 'spectator_power') {
    sim.applySpectatorPower(payload.power, {
      targetPos: payload.targetPos,
      doorId: payload.doorId,
    });
    if (client.accountSub !== null) {
      const res = accountStore.recordMatchStats(client.accountSub, {
        spectatorPowersUsed: 1,
      });
      if (res) {
        sendMsg(client.ws, {
          type: 'profile_update',
          profile: res.profile,
          newlyUnlocked: res.newlyUnlocked,
        });
      }
    }
    return;
  }

  // Team switching during 60s planning phase (once per round + optional autoBalanceTeams)
  if (payload.cmd === 'switch_team') {
    if (snap.phase !== 'planning') return;
    if (payload.faction !== 'order' && payload.faction !== 'outlaw') return;
    if (client.faction === payload.faction) return;

    if (client.swappedTeamThisRound) {
      sendMsg(client.ws, {
        type: 'error',
        message: 'You can only change teams once per round.',
      });
      return;
    }

    if (room.autoBalanceTeams) {
      const targetFaction = payload.faction;
      const otherFaction: 'order' | 'outlaw' = targetFaction === 'order' ? 'outlaw' : 'order';
      let targetHumans = 0;
      let otherHumans = 0;
      for (const c of room.clients.values()) {
        if (c.isSpectator || c.id === client.id) continue;
        if (c.faction === targetFaction) targetHumans++;
        else if (c.faction === otherFaction) otherHumans++;
      }
      // After moving client onto targetFaction: (targetHumans + 1) vs otherHumans
      if (targetHumans + 1 > otherHumans + 1) {
        sendMsg(client.ws, {
          type: 'error',
          message: 'Teams are auto-balanced — cannot stack.',
        });
        return;
      }
    }

    client.swappedTeamThisRound = true;
    client.preferredFaction = payload.faction;
    assignSlotsForRoom(room);
    broadcastRoomList();
    return;
  }

  // Planning Phase Ready-Up (every connected human player can ready up independently)
  if (payload.cmd === 'ready_up') {
    if (!client.assignedUnitId || client.isSpectator) return;
    sim.setPlayerReady(client.assignedUnitId, Boolean(payload.ready));
    return;
  }

  // Human Captain / Squad Orders (AI executes immediately; Human teammates receive voluntary CaptainOrder beacon)
  if (payload.cmd === 'captain_order') {
    if (!client.assignedUnitId || client.isSpectator) return;
    sim.issueOrderToUnit(
      client.assignedUnitId,
      payload.targetUnitId,
      payload.doorId,
      payload.point
    );
    return;
  }

  // Human Teammate voluntary response to a CaptainOrder ([Y] ROGER / [N] NEGATIVE)
  if (payload.cmd === 'order_response') {
    if (!client.assignedUnitId || client.isSpectator) return;
    sim.respondToCaptainOrder(client.assignedUnitId, payload.response);
    return;
  }

  // 1-Click 3D Tactical Ping (any active human player can ping for their team)
  if (payload.cmd === 'ping') {
    if (!client.assignedUnitId || client.isSpectator) return;
    sim.dropTacticalPing(client.assignedUnitId, payload.kind, payload.pos);
    return;
  }

  // Weapon Attachment Quick-Toggle (suppressor / extendedMag / flashlight)
  if (payload.cmd === 'toggle_attachment') {
    if (!client.assignedUnitId || client.isSpectator) return;
    sim.toggleAttachment(payload.kind, client.assignedUnitId);
    return;
  }

  // Squad orders gated to friendly squad commanders (opposing P2 cannot hijack P1's squad!)
  if (
    payload.cmd === 'select' ||
    payload.cmd === 'move_waypoint' ||
    payload.cmd === 'stack_door' ||
    payload.cmd === 'clear_paths' ||
    payload.cmd === 'go_code' ||
    payload.cmd === 'regroup'
  ) {
    if (!isFriendlyCommander) return;
    switch (payload.cmd) {
      case 'select':
        sim.selectUnits(payload.mode, payload.unitId);
        break;
      case 'move_waypoint':
        sim.issueMoveWaypoint(payload.pos, payload.chainShift, false);
        break;
      case 'stack_door':
        sim.issueDoorStackOrder(payload.doorId, payload.chainShift);
        break;
      case 'clear_paths':
        sim.clearSelectedPaths();
        break;
      case 'go_code':
        sim.triggerGoCode();
        break;
      case 'regroup':
        sim.issueRegroupOrder();
        break;
    }
    return;
  }

  // Planning Phase Map / Scenario Change (allowed for primary host or Team Captains during planning)
  if (payload.cmd === 'map_seed' || payload.cmd === 'launch_scenario') {
    if (!isPrimary && !(snap.phase === 'planning' && isCaptain)) return;
    if (payload.cmd === 'map_seed') {
      sim.loadMapSeed(payload.seed);
      room.lastRoundOver = false;
      resetTeamSwapFlags(room);
      assignSlotsForRoom(room);
      broadcastRoomList();
    } else {
      if (!isValidScenarioId(payload.scenarioId)) return;
      sim.tournament.selectScenarioImmediate(payload.scenarioId);
      const sc = getScenario(payload.scenarioId);
      sim.resetRound(payload.scenarioId, sc.attackerFactionDefault);
      room.lastRoundOver = false;
      resetTeamSwapFlags(room);
      assignSlotsForRoom(room);
      broadcastRoomList();
    }
    return;
  }

  // Room-admin & Buy Menu commands gated strictly to the primary/host commander
  if (!isPrimary) return;

  switch (payload.cmd) {
    case 'buy_weapon':
      sim.buyOrEquipWeapon(payload.weaponId);
      break;
    case 'buy_gear':
      sim.buyGear(payload.kind);
      break;
    case 'reset':
      sim.resetRound();
      room.lastRoundOver = false;
      resetTeamSwapFlags(room);
      assignSlotsForRoom(room);
      break;
    case 'swap_faction':
      sim.swapPlayerFaction();
      assignSlotsForRoom(room);
      break;
    case 'moral_shift':
      sim.adjustMoralStanding(payload.delta, payload.reason);
      break;
    case 'complete_round':
      sim.tournament.completeRound();
      broadcastRoomList();
      break;
  }
}

function readJsonBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 256 * 1024) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function resolvePublicBaseUrl(req: http.IncomingMessage): string {
  const rawProto = req.headers['x-forwarded-proto'];
  const protoCandidate = (Array.isArray(rawProto) ? rawProto[0] : rawProto || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = protoCandidate === 'https' ? 'https' : 'http';

  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`;
  const hostCandidate = (Array.isArray(rawHost) ? rawHost[0] : rawHost).split(',')[0].trim();
  // Strict allowlist for host[:port] so generated installer scripts can never be injected
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(hostCandidate)
    ? hostCandidate
    : `127.0.0.1:${PORT}`;

  return `${proto}://${safeHost}`;
}

function buildWindowsInstallerCmd(liveUrl: string): string {
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    'title Target Acquisition - Desktop App Installer',
    `set "GAME_URL=${liveUrl}"`,
    'echo.',
    'echo  ======================================================',
    'echo   TARGET ACQUISITION // Desktop App Installer',
    'echo  ======================================================',
    'echo   Server URL: %GAME_URL%',
    'echo   Creating Desktop shortcut (no admin rights needed)...',
    'echo.',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "' +
      "$url = $env:GAME_URL; " +
      "$desktop = [Environment]::GetFolderPath('Desktop'); " +
      "$lnkPath = Join-Path $desktop 'Target Acquisition.lnk'; " +
      "$candidates = @(" +
      "  (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\\Edge\\Application\\msedge.exe'), " +
      "  (Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe'), " +
      "  (Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe'), " +
      "  (Join-Path ${env:ProgramFiles(x86)} 'Google\\Chrome\\Application\\chrome.exe'), " +
      "  (Join-Path $env:LocalAppData 'Google\\Chrome\\Application\\chrome.exe')" +
      '); ' +
      "$browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1; " +
      "$ws = New-Object -ComObject WScript.Shell; " +
      "$sc = $ws.CreateShortcut($lnkPath); " +
      "if ($browser) { " +
      "  $sc.TargetPath = $browser; " +
      "  $sc.Arguments = ('--app=' + $url); " +
      "  $sc.IconLocation = ($browser + ',0'); " +
      "} else { " +
      "  $sc.TargetPath = $url; " +
      '} ' +
      "$sc.Description = 'Target Acquisition - Dual-Mode CQB & Hot Pursuit'; " +
      '$sc.Save(); ' +
      "if ($browser) { Start-Process -FilePath $browser -ArgumentList ('--app=' + $url) } else { Start-Process $url }" +
      '"',
    'echo.',
    'echo  Desktop shortcut "Target Acquisition" created and launched!',
    'timeout /t 2 /nobreak >nul',
    'exit /b 0',
  ];
  return lines.join('\r\n') + '\r\n';
}

function buildMacLinuxInstallerScript(liveUrl: string): string {
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `GAME_URL="${liveUrl}"`,
    'DESKTOP_DIR="${HOME}/Desktop"',
    'LAUNCHER="${DESKTOP_DIR}/Target Acquisition.command"',
    '',
    'echo "======================================================"',
    'echo " TARGET ACQUISITION // Desktop Launcher Installer"',
    'echo "======================================================"',
    'echo " Server URL: ${GAME_URL}"',
    '',
    'mkdir -p "${DESKTOP_DIR}"',
    'cat > "${LAUNCHER}" <<EOF',
    '#!/usr/bin/env bash',
    `URL="${liveUrl}"`,
    'if [[ "$OSTYPE" == "darwin"* ]]; then',
    '  if [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then',
    '    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --app="$URL" >/dev/null 2>&1 &',
    '  elif [ -x "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" ]; then',
    '    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" --app="$URL" >/dev/null 2>&1 &',
    '  else',
    '    open "$URL"',
    '  fi',
    'elif command -v google-chrome >/dev/null 2>&1; then',
    '  google-chrome --app="$URL" >/dev/null 2>&1 &',
    'elif command -v chromium >/dev/null 2>&1; then',
    '  chromium --app="$URL" >/dev/null 2>&1 &',
    'elif command -v xdg-open >/dev/null 2>&1; then',
    '  xdg-open "$URL" >/dev/null 2>&1 &',
    'else',
    '  echo "Open in browser: $URL"',
    'fi',
    'EOF',
    'chmod +x "${LAUNCHER}"',
    'echo "Created Desktop launcher: ${LAUNCHER}"',
    '"${LAUNCHER}"',
  ];
  return lines.join('\n') + '\n';
}

function serveStaticFrontend(
  pathname: string,
  method: string | undefined,
  res: http.ServerResponse
): boolean {
  if (!fs.existsSync(DIST_DIR)) return false;

  const decodedPath = (() => {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  })();

  const relPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relPath);

  // Prevent directory traversal outside dist/
  if (!resolved.startsWith(DIST_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }

  let fileToServe: string | null = null;
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    fileToServe = resolved;
  } else {
    // SPA fallback to dist/index.html for client-side routes & ?room= links
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml) && fs.statSync(indexHtml).isFile()) {
      fileToServe = indexHtml;
    }
  }

  if (!fileToServe) return false;

  const ext = path.extname(fileToServe).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    fileToServe.includes(`${path.sep}assets${path.sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  if (method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(fileToServe).pipe(res);
  return true;
}

// Start with 0 rooms — only real player-hosted rooms with connected humans are listed.

// Unified HTTP (Static Frontend + REST API) + WebSocket (Real-time Simulation Host) server
const httpServer = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  // --- Health Check (Render / Fly.io / Koyeb / Docker) ---
  if (pathname === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
    const payload = {
      ok: true,
      rooms: rooms.size,
      uptime: Math.floor(process.uptime()),
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
    return;
  }

  // --- Public Config ---
  if (pathname === '/api/config' && req.method === 'GET') {
    sendJson(res, 200, {
      googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      achievementCount: ACHIEVEMENTS.length,
    });
    return;
  }

  // --- 1-Click Desktop App Installers (Windows .cmd & macOS/Linux .command) ---
  if (pathname === '/api/download-installer' && req.method === 'GET') {
    const liveUrl = resolvePublicBaseUrl(req);
    const script = buildWindowsInstallerCmd(liveUrl);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="Install-Target-Acquisition.cmd"',
      'Cache-Control': 'no-store',
    });
    res.end(script);
    return;
  }

  if (pathname === '/api/download-installer-mac' && req.method === 'GET') {
    const liveUrl = resolvePublicBaseUrl(req);
    const script = buildMacLinuxInstallerScript(liveUrl);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="Install-Target-Acquisition.command"',
      'Cache-Control': 'no-store',
    });
    res.end(script);
    return;
  }

  // --- Google Auth Sign-In (signed-in accounts only; guests never touch disk) ---
  if (pathname === '/api/auth/google' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const parsed = JSON.parse(body || '{}') as {
        idToken?: string;
        devGoogleName?: string;
      };

      const tokenInput =
        typeof parsed.idToken === 'string' && parsed.idToken.trim().length > 0
          ? parsed.idToken
          : typeof parsed.devGoogleName === 'string' && parsed.devGoogleName.trim().length > 0
            ? { devGoogleName: parsed.devGoogleName }
            : '';

      const user = await verifyGoogleIdToken(tokenInput);
      if (!user) {
        sendJson(res, 401, { error: 'Invalid or expired Google ID token' });
        return;
      }

      const profile = accountStore.loginGoogle(user);
      sendJson(res, 200, { profile });
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON payload for Google authentication' });
    }
    return;
  }

  // --- Ranked Leaderboard (signed-in Google accounts ONLY) ---
  if (pathname === '/api/leaderboard' && req.method === 'GET') {
    const limitParam = Number(parsedUrl.searchParams.get('limit') || 50);
    const limit = Number.isFinite(limitParam) ? limitParam : 50;
    sendJson(res, 200, {
      leaderboard: accountStore.getLeaderboard(limit),
      totalAchievements: ACHIEVEMENTS.length,
    });
    return;
  }

  // --- Player Profile Lookup ---
  if (pathname.startsWith('/api/profile/') && req.method === 'GET') {
    const rawSub = pathname.slice('/api/profile/'.length);
    const sub = decodeURIComponent(rawSub).trim();
    const profile = sub ? accountStore.getProfile(sub) : null;
    if (!profile) {
      sendJson(res, 404, { error: 'Profile not found' });
      return;
    }
    sendJson(res, 200, { profile });
    return;
  }

  // --- Record Match Stats (signed-in Google accounts ONLY; guests rejected) ---
  if (pathname === '/api/stats/record' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const parsed = JSON.parse(body || '{}') as {
        sub?: string | null;
        delta?: MatchStatsDelta;
      };
      if (!parsed.sub || typeof parsed.sub !== 'string') {
        sendJson(res, 403, { error: 'Guests cannot save progress. Sign in with Google.' });
        return;
      }
      const result = accountStore.recordMatchStats(parsed.sub, parsed.delta ?? {});
      if (!result) {
        sendJson(res, 403, { error: 'Unknown account; progress not saved.' });
        return;
      }
      sendJson(res, 200, result);
    } catch {
      sendJson(res, 400, { error: 'Invalid match stats payload' });
    }
    return;
  }

  // --- 1-Click Online Quick Match ---
  if (pathname === '/api/quickmatch' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const reqData = JSON.parse(body || '{}') as QuickMatchRequest;
      const preferredScenario = isValidScenarioId(reqData.preferredScenario)
        ? reqData.preferredScenario
        : undefined;
      const callsign =
        typeof reqData.callsign === 'string' && reqData.callsign.trim().length > 0
          ? reqData.callsign.trim().slice(0, 20)
          : 'OPERATOR';

      const listings = getServerListings();
      const candidates = listings
        .map((listing) => {
          const room = rooms.get(listing.id);
          if (!room) return null;
          const snap = room.sim.getSnapshot();
          if (listing.activePlayers >= listing.maxActivePlayers) return null;
          if (snap.phase === 'round_over') return null;
          let score = 0;
          if (preferredScenario && listing.scenarioId === preferredScenario) score += 100;
          if (snap.phase === 'planning') score += 40;
          else if (snap.phase === 'live') score += 20;
          score += listing.activePlayers * 10;
          return { listing, score };
        })
        .filter((x): x is { listing: ServerListing; score: number } => x !== null)
        .sort((a, b) => b.score - a.score);

      if (candidates.length > 0) {
        const best = candidates[0].listing;
        sendJson(res, 200, { roomId: best.id, created: false, room: best });
        return;
      }

      const room = createRoom({
        name: `${callsign}'S QUICK MATCH`,
        hostName: callsign,
        scenarioId: preferredScenario ?? 'heist_extract',
        squadsPerFaction: 1,
        mapSeed: 404,
      });
      const listing = getServerListings().find((r) => r.id === room.id);
      sendJson(res, 201, { roomId: room.id, created: true, room: listing });
    } catch {
      sendJson(res, 400, { error: 'Invalid quickmatch request JSON' });
    }
    return;
  }

  // --- Server Browser Directory ---
  if (pathname === '/api/servers' && req.method === 'GET') {
    sendJson(res, 200, { rooms: getServerListings(), serverTime: Date.now() });
    return;
  }

  if (pathname === '/api/servers' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cfg = JSON.parse(body) as Partial<CreateRoomRequest>;
      const scenarioId: ScenarioId = isValidScenarioId(cfg.scenarioId)
        ? cfg.scenarioId
        : 'heist_extract';
      const room = createRoom({
        name: cfg.name || `CUSTOM SERVER #${roomCounter + 1}`,
        hostName: cfg.hostName || 'PLAYER HOST',
        scenarioId,
        squadsPerFaction: Number(cfg.squadsPerFaction) || 1,
        mapSeed: Number(cfg.mapSeed) || 404,
        autoBalanceTeams: cfg.autoBalanceTeams !== false,
      });
      sendJson(res, 201, { room: getServerListings().find((r) => r.id === room.id) });
    } catch {
      sendJson(res, 400, { error: 'Invalid server configuration JSON' });
    }
    return;
  }

  // --- Static Frontend (dist/) + SPA Fallback ---
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (serveStaticFrontend(pathname, req.method, res)) {
      return;
    }
  }

  sendJson(res, 200, {
    status: 'ok',
    activeServers: rooms.size,
    onlineClients: allClients.size,
    distServed: fs.existsSync(DIST_DIR),
  });
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', (ws) => {
  const id = `net_p_${++clientCounter}`;
  const client: ConnectedClient = {
    id,
    name: `OPERATOR_${clientCounter}`,
    ws,
    accountSub: null, // Ephemeral Guest by default until authenticated
    roomId: null,
    assignedUnitId: null,
    assignedVehicleId: null,
    faction: 'neutral',
    preferredFaction: null,
    swappedTeamThisRound: false,
    isSpectator: true,
    lastSeq: 0,
    mode: 'topdown',
    latestIntent: { ...EMPTY_INTENT },
    voiceMicActive: false,
    voiceChannel: 'team',
    voiceSpeaking: false,
  };
  allClients.set(id, client);

  // Immediately push live server directory on connect
  sendMsg(ws, { type: 'room_list', rooms: getServerListings(), serverTime: Date.now() });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as ClientMessage;

      if (msg.type === 'ping') {
        sendMsg(ws, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
      } else if (msg.type === 'auth') {
        authenticateClientSocket(client, msg.accountSub, msg.name);
      } else if (msg.type === 'list_rooms') {
        sendMsg(ws, { type: 'room_list', rooms: getServerListings(), serverTime: Date.now() });
      } else if (msg.type === 'join') {
        authenticateClientSocket(client, msg.accountSub, msg.name);
        client.name = msg.name.slice(0, 20) || client.name;
        const targetRoomId = msg.roomId ?? rooms.keys().next().value;
        if (targetRoomId && rooms.has(targetRoomId)) {
          joinClientToRoom(client, targetRoomId);
        } else {
          const room = createRoom({
            name: `${client.name}'S LIVE ROOM`,
            hostName: client.name,
            scenarioId: 'heist_extract',
            squadsPerFaction: 1,
            mapSeed: 404,
          });
          joinClientToRoom(client, room.id);
        }
      } else if (msg.type === 'join_room') {
        authenticateClientSocket(client, msg.accountSub, msg.name);
        client.name = msg.name.slice(0, 20) || client.name;
        joinClientToRoom(client, msg.roomId);
      } else if (msg.type === 'create_room') {
        authenticateClientSocket(client, msg.accountSub, msg.config.hostName);
        const room = createRoom({
          ...msg.config,
          hostName: msg.config.hostName || client.name,
        });
        joinClientToRoom(client, room.id);
      } else if (msg.type === 'record_match') {
        // ONLY save stats/ELO/achievements when signed in (accountSub !== null). Guests save NOTHING!
        if (client.accountSub !== null) {
          const result = accountStore.recordMatchStats(client.accountSub, msg.delta);
          if (result) {
            sendMsg(ws, {
              type: 'profile_update',
              profile: result.profile,
              newlyUnlocked: result.newlyUnlocked,
            });
          }
        }
      } else if (msg.type === 'input') {
        client.lastSeq = msg.seq;
        client.mode = msg.mode;
        client.latestIntent = {
          ...msg.intent,
          fireJustPressed: client.latestIntent.fireJustPressed || msg.intent.fireJustPressed,
          reloadPressed: client.latestIntent.reloadPressed || msg.intent.reloadPressed,
          interactPressed: client.latestIntent.interactPressed || msg.intent.interactPressed,
          squadOrderPressed: client.latestIntent.squadOrderPressed || msg.intent.squadOrderPressed,
          goCodePressed: client.latestIntent.goCodePressed || msg.intent.goCodePressed,
          regroupPressed: client.latestIntent.regroupPressed || msg.intent.regroupPressed,
          seatSwapPressed: client.latestIntent.seatSwapPressed || msg.intent.seatSwapPressed,
          flashbangPressed: client.latestIntent.flashbangPressed || msg.intent.flashbangPressed,
          smokePressed: Boolean(client.latestIntent.smokePressed || msg.intent.smokePressed),
          c4Pressed: Boolean(client.latestIntent.c4Pressed || msg.intent.c4Pressed),
          jumpPressed: client.latestIntent.jumpPressed || msg.intent.jumpPressed,
          crouchJustPressed:
            client.latestIntent.crouchJustPressed || msg.intent.crouchJustPressed,
        };
      } else if (msg.type === 'tactical_cmd') {
        if (client.roomId) {
          const room = rooms.get(client.roomId);
          if (room) {
            handleTacticalCommand(room, client, msg.payload);
          }
        }
      } else if (msg.type === 'chat_send') {
        if (client.roomId) {
          const room = rooms.get(client.roomId);
          const text = String(msg.text ?? '').trim().slice(0, 240);
          if (room && text.length > 0) {
            const channel: ChatChannel = msg.channel === 'all' ? 'all' : 'team';
            const chatEntry: ChatMessage = {
              id: `chat_${++chatCounter}`,
              senderClientId: client.id,
              senderUnitId: client.assignedUnitId,
              senderCallsign: getClientCallsign(room, client),
              faction: client.faction,
              channel,
              text,
              ts: Date.now(),
            };
            room.chatHistory.push(chatEntry);
            if (room.chatHistory.length > 20) {
              room.chatHistory.shift();
            }
            const chatPacket: ServerMessage = {
              type: 'chat_msg',
              ...chatEntry,
            };
            for (const peer of room.clients.values()) {
              if (channel === 'all' || peer.faction === client.faction) {
                sendMsg(peer.ws, chatPacket);
              }
            }
          }
        }
      } else if (msg.type === 'voice_state') {
        if (client.roomId) {
          const room = rooms.get(client.roomId);
          if (room) {
            client.voiceMicActive = Boolean(msg.micActive);
            client.voiceChannel = msg.channel === 'proximity' ? 'proximity' : 'team';
            client.voiceSpeaking = Boolean(msg.speaking);
            const peerState = buildVoicePeerState(room, client);
            for (const peer of room.clients.values()) {
              sendMsg(peer.ws, { type: 'voice_state', peer: peerState });
            }
          }
        }
      } else if (msg.type === 'voice_signal') {
        if (client.roomId && typeof msg.toClientId === 'string') {
          const room = rooms.get(client.roomId);
          const target = room?.clients.get(msg.toClientId);
          if (target && target.id !== client.id) {
            sendMsg(target.ws, {
              type: 'voice_signal',
              fromClientId: client.id,
              toClientId: target.id,
              signalType: msg.signalType,
              payload: msg.payload,
            });
          }
        }
      }
    } catch {
      // Ignore malformed message
    }
  });

  ws.on('close', () => {
    removeClientFromCurrentRoom(client);
    allClients.delete(id);
    broadcastRoomList();
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log(
    `[TARGET ACQUISITION HOST] Online Multi-Room 60Hz Server listening on http://${HOST}:${PORT} (Frontend dist/ + WS + /api/*)`
  );
});

// Fixed 60 Hz authoritative loop stepping all active rooms that have connected players
let lastTickMs = Date.now();
let accum = 0;

const tickInterval = setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.1, (now - lastTickMs) / 1000);
  lastTickMs = now;
  accum += dt;

  // Auto-delete empty rooms 10s after last player leaves (or 12s after creation if nobody joined)
  let pruned = false;
  for (const [rid, room] of rooms.entries()) {
    if (room.clients.size === 0) {
      const idleSince = room.emptySince ?? room.createdAt;
      const timeoutMs = room.hadHumanPlayer ? EMPTY_ROOM_PRUNE_MS : NEW_ROOM_GRACE_MS;
      if (now - idleSince >= timeoutMs) {
        rooms.delete(rid);
        pruned = true;
      }
    }
  }
  if (pruned) {
    broadcastRoomList();
  }

  while (accum >= FIXED_DT) {
    for (const room of rooms.values()) {
      if (room.clients.size === 0) continue;

      let primaryClient: ConnectedClient | null = null;
      const cmdId = room.sim.getSnapshot().commanderId;
      for (const c of room.clients.values()) {
        if (c.assignedUnitId === cmdId) {
          primaryClient = c;
          break;
        }
      }

      // Step secondary human pursuit drivers BEFORE room.sim.step so AI yields control of their cars
      syncAndStepSecondaryChaseVehicles(room, primaryClient, FIXED_DT);

      const intent = primaryClient ? primaryClient.latestIntent : EMPTY_INTENT;
      const mode: CameraMode = primaryClient ? primaryClient.mode : 'topdown';
      room.sim.step(intent, mode);

      if (primaryClient) {
        clearEdgeTriggeredIntents(primaryClient.latestIntent);
      }

      const postSnap = room.sim.getSnapshot();
      if (!postSnap.chase.active) {
        for (const c of room.clients.values()) {
          if (c !== primaryClient && !c.isSpectator) {
            applySecondaryCommanderInput(room, c, FIXED_DT);
          }
        }
      }

      const snap = room.sim.getSnapshot();

      // Persist round stats ONLY on roundOver rising edge and ONLY for signed-in Google accounts
      if (snap.roundOver && !room.lastRoundOver) {
        room.lastRoundOver = true;
        persistRoundStatsForSignedInClients(room, snap);
      } else if (!snap.roundOver && room.lastRoundOver) {
        room.lastRoundOver = false;
        resetTeamSwapFlags(room);
      }

      const posMap = new Map<string, { pos: Vec3; crouching: boolean; alive: boolean }>();
      for (const u of snap.units) {
        posMap.set(u.id, { pos: { ...u.position }, crouching: u.crouching, alive: u.alive });
      }
      room.rewindHistory.push({ tick: snap.tick, positions: posMap });
      if (room.rewindHistory.length > REWIND_BUFFER_TICKS) {
        room.rewindHistory.shift();
      }

      const urgent =
        snap.recentAudio.length > 0 ||
        snap.recentProjectiles.length > 0 ||
        Boolean(snap.getawayEvent?.triggered);

      if (snap.tick % SNAPSHOT_EVERY_N_TICKS === 0 || urgent) {
        for (const c of room.clients.values()) {
          let clientSnap: MatchSnapshot = snap;
          if (snap.chase.active && c.assignedVehicleId) {
            const veh = snap.chase.vehicles.find((v) => v.id === c.assignedVehicleId);
            const isConvoy = snap.scenario.id === 'convoy_ambush';
            const role: 'getaway' | 'interceptor' = veh
              ? veh.kind === 'getaway_van'
                ? 'getaway'
                : 'interceptor'
              : isConvoy
                ? c.faction === 'order'
                  ? 'getaway'
                  : 'interceptor'
                : c.faction === 'order'
                  ? 'interceptor'
                  : 'getaway';
            clientSnap = {
              ...snap,
              playerFaction: c.faction !== 'neutral' ? c.faction : snap.playerFaction,
              commanderId: c.assignedUnitId ?? snap.commanderId,
              chase: {
                ...snap.chase,
                playerVehicleId: c.assignedVehicleId,
                playerChaseRole: role,
                countermeasureLabel: role === 'getaway' ? 'SMOKE SCREEN' : 'EMP PULSE',
                steerAngle: veh
                  ? Math.max(-1, Math.min(1, veh.steerAngle / 0.56))
                  : snap.chase.steerAngle,
                driftExitBoostTimer: veh
                  ? (veh.driftExitBoostTimer ?? 0)
                  : snap.chase.driftExitBoostTimer,
              },
            };
          }

          sendMsg(c.ws, {
            type: 'snapshot',
            roomId: room.id,
            tick: snap.tick,
            serverTime: now,
            ackSeq: c.lastSeq,
            playerCount: room.clients.size,
            isSpectator: c.isSpectator,
            assignedUnitId: c.assignedUnitId,
            faction: c.faction,
            snapshot: clientSnap,
          });
        }
      }
    }
    accum -= FIXED_DT;
  }
}, 1000 / TICK_RATE);

function shutdown(signal: string): void {
  console.log(`[TARGET ACQUISITION HOST] Received ${signal}, shutting down cleanly...`);
  clearInterval(tickInterval);
  wss.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
