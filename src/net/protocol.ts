import type { PlayerAccountStats } from '../sim/achievements';
import type {
  AttachmentKind,
  CameraMode,
  Faction,
  InputIntent,
  MatchSnapshot,
  ScenarioId,
  TournamentPhase,
  Vec2,
  Vec3,
} from '../sim/types';
import type { WeaponId } from '../sim/weapons';

export type ChatChannel = 'team' | 'all';

export interface ChatMessage {
  id: string;
  senderClientId: string;
  senderUnitId: string | null;
  senderCallsign: string;
  faction: Faction;
  channel: ChatChannel;
  text: string;
  ts: number;
}

export type VoiceChannel = 'team' | 'proximity';
export type VoiceSignalType = 'offer' | 'answer' | 'ice';

export interface VoicePeerState {
  clientId: string;
  unitId: string | null;
  callsign: string;
  faction: Faction;
  micActive: boolean;
  channel: VoiceChannel;
  speaking: boolean;
}

export interface VoiceSignalMessage {
  fromClientId: string;
  toClientId: string;
  signalType: VoiceSignalType;
  payload: unknown;
}

export interface ServerListing {
  id: string;
  name: string;
  hostName: string;
  scenarioId: ScenarioId;
  scenarioName: string;
  mapName: string;
  mapSeed: number;
  squadsPerFaction: number;
  activePlayers: number;
  maxActivePlayers: number;
  spectators: number;
  totalConnected: number;
  phase: TournamentPhase;
  chaseActive: boolean;
  isOfficial: boolean;
  autoBalanceTeams?: boolean;
  createdAt: number;
}

export interface CreateRoomRequest {
  name: string;
  hostName: string;
  scenarioId: ScenarioId;
  squadsPerFaction: number;
  mapSeed: number;
  autoBalanceTeams?: boolean;
}

export interface QuickMatchRequest {
  preferredScenario?: ScenarioId;
  callsign?: string;
  faction?: Faction;
}

export interface QuickMatchResponse {
  roomId: string;
  created: boolean;
  room?: ServerListing;
}

export interface AccountProfile {
  sub: string;
  name: string;
  email: string;
  picture?: string;
  createdAt: string;
  lastLoginAt: string;
  elo: number;
  rankTier: string;
  rankColor: string;
  stats: PlayerAccountStats;
  unlockedAchievements: string[];
  achievementPoints: number;
  totalAchievements: number;
}

export interface LeaderboardEntry {
  rank: number;
  sub: string;
  name: string;
  picture?: string;
  elo: number;
  rankTier: string;
  rankColor: string;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  kd: number;
  achievementPoints: number;
  unlockedCount: number;
}

export type MatchStatsDelta = Partial<PlayerAccountStats> & {
  eloDelta?: number;
};

export type TacticalCmdPayload =
  | { cmd: 'select'; mode: 'all' | 'mate1' | 'mate2' | 'mate3' | 'unit'; unitId?: string }
  | { cmd: 'move_waypoint'; pos: Vec2; chainShift: boolean }
  | { cmd: 'stack_door'; doorId: string; chainShift: boolean }
  | { cmd: 'clear_paths' }
  | { cmd: 'go_code' }
  | { cmd: 'regroup' }
  | { cmd: 'reset' }
  | { cmd: 'swap_faction' }
  | { cmd: 'switch_team'; faction: Faction }
  | { cmd: 'ready_up'; ready: boolean }
  | {
      cmd: 'captain_order';
      targetUnitId: string | 'all';
      doorId: string | null;
      point: Vec2 | null;
    }
  | { cmd: 'order_response'; response: 'roger' | 'declined' }
  | { cmd: 'buy_weapon'; weaponId: WeaponId }
  | { cmd: 'buy_gear'; kind: 'armor' | 'flashbang' | 'smoke' | 'c4' }
  | { cmd: 'ping'; kind?: 'enemy' | 'breach' | 'move'; pos?: Vec3 }
  | { cmd: 'toggle_attachment'; kind: AttachmentKind }
  | { cmd: 'moral_shift'; delta: number; reason: string }
  | { cmd: 'map_seed'; seed: number }
  | { cmd: 'launch_scenario'; scenarioId: ScenarioId }
  | { cmd: 'vote'; scenarioId: ScenarioId }
  | { cmd: 'complete_round' }
  | {
      cmd: 'spectator_power';
      power: 'blackout' | 'toggle_door' | 'spotlight';
      targetPos?: Vec2;
      doorId?: string;
    };

export type ClientMessage =
  | { type: 'auth'; accountSub: string | null; name?: string }
  | { type: 'join'; name: string; roomId?: string; accountSub?: string | null }
  | { type: 'list_rooms' }
  | { type: 'create_room'; config: CreateRoomRequest; accountSub?: string | null }
  | { type: 'join_room'; roomId: string; name: string; accountSub?: string | null }
  | { type: 'input'; seq: number; mode: CameraMode; intent: InputIntent }
  | { type: 'tactical_cmd'; payload: TacticalCmdPayload }
  | { type: 'chat_send'; channel: ChatChannel; text: string }
  | { type: 'voice_state'; micActive: boolean; channel: VoiceChannel; speaking: boolean }
  | { type: 'voice_signal'; toClientId: string; signalType: VoiceSignalType; payload: unknown }
  | { type: 'record_match'; delta: MatchStatsDelta }
  | { type: 'ping'; clientTime: number };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      roomId: string;
      roomName: string;
      assignedUnitId: string | null;
      faction: Faction;
      isSpectator: boolean;
      mapSeed: number;
      serverTickRate: number;
      accountSub?: string | null;
    }
  | {
      type: 'auth_ack';
      accountSub: string | null;
      isGuest: boolean;
      profile: AccountProfile | null;
    }
  | {
      type: 'profile_update';
      profile: AccountProfile;
      newlyUnlocked: string[];
    }
  | {
      type: 'room_list';
      rooms: ServerListing[];
      serverTime: number;
    }
  | {
      type: 'chat_msg';
      id: string;
      senderClientId: string;
      senderUnitId: string | null;
      senderCallsign: string;
      faction: Faction;
      channel: ChatChannel;
      text: string;
      ts: number;
    }
  | {
      type: 'chat_history';
      messages: ChatMessage[];
    }
  | {
      type: 'voice_peers';
      peers: VoicePeerState[];
    }
  | {
      type: 'voice_state';
      peer: VoicePeerState;
    }
  | {
      type: 'voice_signal';
      fromClientId: string;
      toClientId: string;
      signalType: VoiceSignalType;
      payload: unknown;
    }
  | {
      type: 'snapshot';
      roomId: string;
      tick: number;
      serverTime: number;
      ackSeq: number;
      playerCount: number;
      isSpectator: boolean;
      assignedUnitId: string | null;
      faction?: Faction;
      snapshot: MatchSnapshot;
    }
  | {
      type: 'pong';
      clientTime: number;
      serverTime: number;
    }
  | {
      type: 'error';
      message: string;
    };
