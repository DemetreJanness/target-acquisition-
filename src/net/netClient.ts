import type {
  AttachmentKind,
  CameraMode,
  Faction,
  InputIntent,
  MatchSnapshot,
  Vec2,
  Vec3,
} from '../sim/types';
import type {
  AccountProfile,
  ChatChannel,
  ChatMessage,
  ClientMessage,
  CreateRoomRequest,
  LeaderboardEntry,
  MatchStatsDelta,
  QuickMatchRequest,
  QuickMatchResponse,
  ServerListing,
  ServerMessage,
  TacticalCmdPayload,
  VoiceChannel,
  VoicePeerState,
  VoiceSignalMessage,
  VoiceSignalType,
} from './protocol';

export type { QuickMatchRequest, QuickMatchResponse };

export type NetConnectionStatus = 'offline' | 'connecting' | 'connected' | 'error';

export interface NetClientState {
  status: NetConnectionStatus;
  hostAddress: string; // auto-detected from window.location (e.g. host:8080 or deployed host)
  playerId: string | null;
  roomId: string | null;
  roomName: string | null;
  assignedUnitId: string | null;
  faction: Faction | null;
  isSpectator: boolean;
  playerCount: number;
  rttMs: number;
  serverTick: number;
  lastError: string | null;
  availableServers: ServerListing[];
  fetchingServers: boolean;
  // Online Google Account vs Ephemeral Guest state
  accountProfile: AccountProfile | null;
  isGuest: boolean;
  leaderboard: LeaderboardEntry[];
  googleClientId: string;
  fetchingLeaderboard: boolean;
  authError: string | null;
  newlyUnlockedAchievements: string[];
  // Live Team/All Chat & WebRTC Voice Peer state
  chatMessages: ChatMessage[];
  voicePeers: VoicePeerState[];
}

const SAVED_SUB_STORAGE_KEY = 'ta_google_account_sub';

function detectDefaultHostAddress(): string {
  if (typeof window !== 'undefined' && window.location && window.location.host) {
    if (window.location.port === '5173') {
      return `${window.location.hostname}:8080`;
    }
    return window.location.host;
  }
  return '127.0.0.1:8080';
}

function isLikelyJwt(token: string): boolean {
  const parts = token.trim().split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

/**
 * WebSocket, Server Browser, Google Auth & Leaderboard client adapter.
 * - Auto-detects `wss://`+`https://` vs `ws://`+`http://` and host address
 * - Supports `?room=<roomId>` URL invite links & `getInviteLink()`
 * - Supports Google Account sign-in (persistent stats/ELO/achievements) vs Guest play (nothing saved)
 */
export class NetClient {
  private ws: WebSocket | null = null;
  private seq = 0;
  private pingTimer: number | null = null;
  private latestSnapshot: MatchSnapshot | null = null;
  private onMapSeedSync: ((seed: number) => void) | null = null;
  private onSnapshotAudio: ((snap: MatchSnapshot) => void) | null = null;
  private onStateChanged: (() => void) | null = null;
  private chatListeners = new Set<(msg: ChatMessage) => void>();
  private voiceSignalListeners = new Set<(signal: VoiceSignalMessage) => void>();
  private voicePeersListeners = new Set<(peers: VoicePeerState[]) => void>();
  private lastKnownSeed = 404;

  public state: NetClientState = {
    status: 'offline',
    hostAddress: detectDefaultHostAddress(),
    playerId: null,
    roomId: null,
    roomName: null,
    assignedUnitId: null,
    faction: null,
    isSpectator: false,
    playerCount: 1,
    rttMs: 0,
    serverTick: 0,
    lastError: null,
    availableServers: [],
    fetchingServers: false,
    accountProfile: null,
    isGuest: true,
    leaderboard: [],
    googleClientId: '',
    fetchingLeaderboard: false,
    authError: null,
    newlyUnlockedAchievements: [],
    chatMessages: [],
    voicePeers: [],
  };

  public setCallbacks(opts: {
    onMapSeedSync: (seed: number) => void;
    onSnapshotAudio: (snap: MatchSnapshot) => void;
    onStateChanged?: () => void;
  }): void {
    this.onMapSeedSync = opts.onMapSeedSync;
    this.onSnapshotAudio = opts.onSnapshotAudio;
    this.onStateChanged = opts.onStateChanged ?? null;
  }

  public setHostAddress(addr: string): void {
    const cleaned = addr
      .trim()
      .replace(/^https?:\/\//, '')
      .replace(/^wss?:\/\//, '')
      .replace(/\/+$/, '');
    if (cleaned) this.state.hostAddress = cleaned;
  }

  public getHttpBaseUrl(): string {
    const proto =
      typeof window !== 'undefined' && window.location?.protocol === 'https:' ? 'https:' : 'http:';
    return `${proto}//${this.state.hostAddress}`;
  }

  public getWsBaseUrl(): string {
    const proto =
      typeof window !== 'undefined' && window.location?.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${this.state.hostAddress}`;
  }

  /**
   * Reads `?room=<roomId>` from the current browser URL if present.
   */
  public getRoomIdFromUrl(): string | null {
    if (typeof window === 'undefined' || !window.location) return null;
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room')?.trim();
    return room && room.length > 0 ? room : null;
  }

  /**
   * Builds a shareable URL invite link for the active (or specified) room.
   */
  public getInviteLink(roomId?: string | null): string {
    const targetRoom = roomId ?? this.state.roomId;
    if (typeof window === 'undefined' || !window.location) {
      return targetRoom ? `?room=${encodeURIComponent(targetRoom)}` : '';
    }
    const url = new URL(window.location.href);
    if (targetRoom) {
      url.searchParams.set('room', targetRoom);
    } else {
      url.searchParams.delete('room');
    }
    return url.toString();
  }

  /**
   * Fetches public server configuration (`GET /api/config`), including `googleClientId`.
   */
  public async fetchConfig(): Promise<{ googleClientId: string; achievementCount: number }> {
    try {
      const res = await fetch(`${this.getHttpBaseUrl()}/api/config`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        googleClientId?: string;
        achievementCount?: number;
      };
      this.state.googleClientId = data.googleClientId ?? '';
      this.onStateChanged?.();
      return {
        googleClientId: this.state.googleClientId,
        achievementCount: data.achievementCount ?? 0,
      };
    } catch {
      return { googleClientId: this.state.googleClientId, achievementCount: 0 };
    }
  }

  /**
   * Signs in with a Google ID token (production) or a local dev Google name (when `GOOGLE_CLIENT_ID` is unset).
   * Persists stats, ELO, and achievements server-side ONLY for signed-in Google accounts.
   */
  public async signInWithGoogle(
    tokenOrDevName: string | { idToken?: string; devGoogleName?: string }
  ): Promise<AccountProfile | null> {
    this.state.authError = null;
    this.onStateChanged?.();

    let payload: { idToken?: string; devGoogleName?: string };
    if (typeof tokenOrDevName === 'string') {
      const trimmed = tokenOrDevName.trim();
      if (!trimmed) {
        this.state.authError = 'Please provide a Google token or display name.';
        this.onStateChanged?.();
        return null;
      }
      if (this.state.googleClientId || isLikelyJwt(trimmed)) {
        payload = { idToken: trimmed };
      } else {
        payload = { devGoogleName: trimmed };
      }
    } else {
      payload = tokenOrDevName;
    }

    try {
      const res = await fetch(`${this.getHttpBaseUrl()}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { profile?: AccountProfile; error?: string };
      if (!res.ok || !data.profile) {
        this.state.authError = data.error || `Sign-in failed (HTTP ${res.status})`;
        this.onStateChanged?.();
        return null;
      }

      this.state.accountProfile = data.profile;
      this.state.isGuest = false;
      this.state.authError = null;

      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(SAVED_SUB_STORAGE_KEY, data.profile.sub);
        }
      } catch {
        // Ignore storage quota errors
      }

      if (this.isConnected()) {
        this.send({
          type: 'auth',
          accountSub: data.profile.sub,
          name: data.profile.name,
        });
      }

      this.onStateChanged?.();
      void this.fetchLeaderboard();
      return data.profile;
    } catch {
      this.state.authError = `Auth server unreachable at ${this.state.hostAddress}`;
      this.onStateChanged?.();
      return null;
    }
  }

  /**
   * Switches to ephemeral Guest mode. Guests save NOTHING to disk and never appear on leaderboards.
   */
  public playAsGuest(): void {
    this.state.accountProfile = null;
    this.state.isGuest = true;
    this.state.authError = null;
    this.state.newlyUnlockedAchievements = [];

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(SAVED_SUB_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }

    if (this.isConnected()) {
      this.send({ type: 'auth', accountSub: null });
    }
    this.onStateChanged?.();
  }

  /**
   * Restores a previously signed-in Google account session if present in localStorage.
   */
  public async restoreSavedSession(): Promise<AccountProfile | null> {
    let savedSub: string | null = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        savedSub = window.localStorage.getItem(SAVED_SUB_STORAGE_KEY);
      }
    } catch {
      savedSub = null;
    }

    if (!savedSub) return null;

    try {
      const res = await fetch(
        `${this.getHttpBaseUrl()}/api/profile/${encodeURIComponent(savedSub)}`
      );
      if (!res.ok) {
        this.playAsGuest();
        return null;
      }
      const data = (await res.json()) as { profile?: AccountProfile };
      if (!data.profile) {
        this.playAsGuest();
        return null;
      }
      this.state.accountProfile = data.profile;
      this.state.isGuest = false;
      this.onStateChanged?.();
      return data.profile;
    } catch {
      return null;
    }
  }

  /**
   * Fetches the ranked leaderboard of logged-in Google accounts ONLY (`GET /api/leaderboard`).
   */
  public async fetchLeaderboard(limit = 50): Promise<LeaderboardEntry[]> {
    this.state.fetchingLeaderboard = true;
    this.onStateChanged?.();

    try {
      const res = await fetch(
        `${this.getHttpBaseUrl()}/api/leaderboard?limit=${encodeURIComponent(String(limit))}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { leaderboard?: LeaderboardEntry[] };
      this.state.leaderboard = data.leaderboard ?? [];
      this.state.fetchingLeaderboard = false;
      this.onStateChanged?.();
      return this.state.leaderboard;
    } catch {
      this.state.fetchingLeaderboard = false;
      this.onStateChanged?.();
      return this.state.leaderboard;
    }
  }

  /**
   * Records match stats ONLY when signed in with a Google account. Guests save NOTHING.
   */
  public async recordMatchStats(delta: MatchStatsDelta): Promise<AccountProfile | null> {
    if (this.state.isGuest || !this.state.accountProfile) {
      return null;
    }

    if (this.isConnected()) {
      this.send({ type: 'record_match', delta });
      return this.state.accountProfile;
    }

    try {
      const res = await fetch(`${this.getHttpBaseUrl()}/api/stats/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sub: this.state.accountProfile.sub, delta }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        profile?: AccountProfile;
        newlyUnlocked?: string[];
      };
      if (data.profile) {
        this.state.accountProfile = data.profile;
        if (Array.isArray(data.newlyUnlocked) && data.newlyUnlocked.length > 0) {
          this.state.newlyUnlockedAchievements = [
            ...this.state.newlyUnlockedAchievements,
            ...data.newlyUnlocked,
          ];
        }
        this.onStateChanged?.();
        return data.profile;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Fetches ONLY genuine live servers from the Host HTTP directory (`GET /api/servers`).
   * Never returns mock/fake fallback servers.
   */
  public async refreshServerList(): Promise<ServerListing[]> {
    this.state.fetchingServers = true;
    this.state.lastError = null;
    this.onStateChanged?.();

    const t0 = performance.now();
    try {
      const res = await fetch(`${this.getHttpBaseUrl()}/api/servers`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { rooms?: ServerListing[] };
      this.state.availableServers = Array.isArray(data.rooms) ? data.rooms : [];
      if (this.state.status !== 'connected') {
        this.state.rttMs = Math.max(1, Math.round(performance.now() - t0));
      }
      this.state.fetchingServers = false;
      this.onStateChanged?.();
      return this.state.availableServers;
    } catch {
      this.state.availableServers = [];
      this.state.fetchingServers = false;
      this.state.lastError = `Host unreachable at ${this.state.hostAddress} (run npm run server)`;
      this.onStateChanged?.();
      return [];
    }
  }

  public fetchServerList(): Promise<ServerListing[]> {
    return this.refreshServerList();
  }

  /**
   * 1-Click Online Quick Match (`POST /api/quickmatch`):
   * Joins the best active room with an open human slot, or automatically hosts a fresh live room.
   */
  public async quickMatch(opts?: QuickMatchRequest): Promise<QuickMatchResponse | null> {
    this.state.lastError = null;
    this.onStateChanged?.();

    const callsign =
      opts?.callsign?.trim() ||
      (!this.state.isGuest && this.state.accountProfile
        ? this.state.accountProfile.name
        : 'OPERATOR');

    try {
      const res = await fetch(`${this.getHttpBaseUrl()}/api/quickmatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferredScenario: opts?.preferredScenario,
          callsign,
          faction: opts?.faction,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as QuickMatchResponse;
      if (!data.roomId) throw new Error('Missing roomId');

      const preferredFaction =
        opts?.faction === 'order' || opts?.faction === 'outlaw' ? opts.faction : null;
      const accountSub = this.getActiveAccountSub();

      const onJoined = () => {
        this.send({ type: 'join_room', roomId: data.roomId, name: callsign, accountSub });
        if (preferredFaction) {
          this.send({ type: 'tactical_cmd', payload: { cmd: 'switch_team', faction: preferredFaction } });
        }
      };

      if (this.isConnected()) {
        onJoined();
      } else {
        this.openSocket(onJoined);
      }

      return data;
    } catch {
      this.state.lastError = `Quick Match failed: host unreachable at ${this.state.hostAddress}`;
      this.onStateChanged?.();
      return null;
    }
  }

  private getActiveAccountSub(): string | null {
    return this.state.isGuest ? null : (this.state.accountProfile?.sub ?? null);
  }

  /**
   * Connects to the server host and joins a specific room (or default room #1).
   */
  public joinServer(roomId?: string, playerName?: string): void {
    const resolvedName =
      playerName ??
      (!this.state.isGuest && this.state.accountProfile
        ? this.state.accountProfile.name
        : 'GUEST');
    const accountSub = this.getActiveAccountSub();

    if (this.isConnected() && roomId) {
      this.send({ type: 'join_room', roomId, name: resolvedName, accountSub });
      return;
    }
    this.openSocket(() => {
      if (roomId) {
        this.send({ type: 'join_room', roomId, name: resolvedName, accountSub });
      } else {
        this.send({ type: 'join', name: resolvedName, accountSub });
      }
    });
  }

  /**
   * Hosts a brand-new authoritative room on the server and joins it immediately.
   */
  public hostServer(config: CreateRoomRequest): void {
    const accountSub = this.getActiveAccountSub();
    if (this.isConnected()) {
      this.send({ type: 'create_room', config, accountSub });
      return;
    }
    this.openSocket(() => {
      this.send({ type: 'create_room', config, accountSub });
    });
  }

  private openSocket(onOpenAction: () => void): void {
    this.disconnect();
    this.state.status = 'connecting';
    this.state.lastError = null;
    this.onStateChanged?.();

    const wsUrl = this.getWsBaseUrl();
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.state.status = 'connected';
        onOpenAction();
        this.pingTimer = window.setInterval(() => {
          this.send({ type: 'ping', clientTime: performance.now() });
        }, 1500);
        this.onStateChanged?.();
      });

      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.handleServerMessage(msg);
        } catch {
          // Ignore malformed packet
        }
      });

      ws.addEventListener('error', () => {
        this.state.status = 'error';
        this.state.lastError = `Cannot reach ${wsUrl}`;
        this.onStateChanged?.();
      });

      ws.addEventListener('close', () => {
        if (this.pingTimer !== null) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.state.status !== 'error') {
          this.state.status = 'offline';
        }
        this.ws = null;
        this.latestSnapshot = null;
        this.state.roomId = null;
        this.state.roomName = null;
        this.state.voicePeers = [];
        this.emitVoicePeersUpdate();
        this.onStateChanged?.();
      });
    } catch {
      this.state.status = 'error';
      this.state.lastError = 'WebSocket initialization failed';
      this.onStateChanged?.();
    }
  }

  public disconnect(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.latestSnapshot = null;
    this.state.status = 'offline';
    this.state.playerId = null;
    this.state.roomId = null;
    this.state.roomName = null;
    this.state.assignedUnitId = null;
    this.state.isSpectator = false;
    this.state.playerCount = 1;
    this.state.voicePeers = [];
    this.state.chatMessages = [];
    this.emitVoicePeersUpdate();
    this.onStateChanged?.();
  }

  public isConnected(): boolean {
    return this.state.status === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  public getLatestSnapshot(): MatchSnapshot | null {
    return this.latestSnapshot;
  }

  public sendInput(mode: CameraMode, intent: InputIntent): void {
    if (!this.isConnected()) return;
    this.seq++;
    this.send({ type: 'input', seq: this.seq, mode, intent });
  }

  public sendTacticalCmd(payload: TacticalCmdPayload): void {
    if (!this.isConnected()) return;
    this.send({ type: 'tactical_cmd', payload });
  }

  public sendChat(channel: ChatChannel, text: string): void {
    const cleaned = text.trim().slice(0, 240);
    if (!cleaned || !this.isConnected()) return;
    this.send({ type: 'chat_send', channel, text: cleaned });
  }

  public sendVoiceState(
    micActive: boolean,
    channel: VoiceChannel,
    speaking: boolean
  ): void {
    if (!this.isConnected()) return;
    this.send({ type: 'voice_state', micActive, channel, speaking });
  }

  public sendVoiceSignal(
    toClientId: string,
    signalType: VoiceSignalType,
    payload: unknown
  ): void {
    if (!toClientId || !this.isConnected()) return;
    this.send({ type: 'voice_signal', toClientId, signalType, payload });
  }

  public sendReadyUp(ready: boolean): void {
    this.sendTacticalCmd({ cmd: 'ready_up', ready });
  }

  public sendCaptainOrder(
    targetUnitId: string | 'all',
    doorId: string | null,
    point: Vec2 | null
  ): void {
    this.sendTacticalCmd({ cmd: 'captain_order', targetUnitId, doorId, point });
  }

  public sendOrderResponse(response: 'roger' | 'declined'): void {
    this.sendTacticalCmd({ cmd: 'order_response', response });
  }

  public sendSwitchTeam(faction: Faction): void {
    this.sendTacticalCmd({ cmd: 'switch_team', faction });
  }

  public sendPing(kind?: 'enemy' | 'breach' | 'move', pos?: Vec3): void {
    this.sendTacticalCmd({ cmd: 'ping', kind, pos });
  }

  public sendToggleAttachment(kind: AttachmentKind): void {
    this.sendTacticalCmd({ cmd: 'toggle_attachment', kind });
  }

  public onChatMessage(cb: (msg: ChatMessage) => void): () => void {
    this.chatListeners.add(cb);
    return () => {
      this.chatListeners.delete(cb);
    };
  }

  public onVoiceSignal(cb: (signal: VoiceSignalMessage) => void): () => void {
    this.voiceSignalListeners.add(cb);
    return () => {
      this.voiceSignalListeners.delete(cb);
    };
  }

  public onVoicePeersUpdate(cb: (peers: VoicePeerState[]) => void): () => void {
    this.voicePeersListeners.add(cb);
    return () => {
      this.voicePeersListeners.delete(cb);
    };
  }

  public getVoicePeers(): VoicePeerState[] {
    return this.state.voicePeers;
  }

  public getChatMessages(): ChatMessage[] {
    return this.state.chatMessages;
  }

  private emitVoicePeersUpdate(): void {
    const snapshot = [...this.state.voicePeers];
    for (const cb of this.voicePeersListeners) {
      cb(snapshot);
    }
  }

  private send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleServerMessage(msg: ServerMessage): void {
    if (msg.type === 'room_list') {
      this.state.availableServers = msg.rooms;
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'auth_ack') {
      this.state.isGuest = msg.isGuest;
      this.state.accountProfile = msg.profile;
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'profile_update') {
      this.state.accountProfile = msg.profile;
      this.state.isGuest = false;
      if (msg.newlyUnlocked.length > 0) {
        this.state.newlyUnlockedAchievements = [
          ...this.state.newlyUnlockedAchievements,
          ...msg.newlyUnlocked,
        ];
      }
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'welcome') {
      this.state.playerId = msg.playerId;
      this.state.roomId = msg.roomId;
      this.state.roomName = msg.roomName;
      this.state.assignedUnitId = msg.assignedUnitId;
      this.state.faction = msg.faction;
      this.state.isSpectator = msg.isSpectator;
      if (msg.mapSeed !== this.lastKnownSeed) {
        this.lastKnownSeed = msg.mapSeed;
        this.onMapSeedSync?.(msg.mapSeed);
      }
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'chat_history') {
      this.state.chatMessages = Array.isArray(msg.messages) ? msg.messages.slice(-50) : [];
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'chat_msg') {
      const chatMsg: ChatMessage = {
        id: msg.id,
        senderClientId: msg.senderClientId,
        senderUnitId: msg.senderUnitId,
        senderCallsign: msg.senderCallsign,
        faction: msg.faction,
        channel: msg.channel,
        text: msg.text,
        ts: msg.ts,
      };
      this.state.chatMessages = [...this.state.chatMessages.slice(-49), chatMsg];
      for (const cb of this.chatListeners) {
        cb(chatMsg);
      }
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'voice_peers') {
      this.state.voicePeers = msg.peers;
      this.emitVoicePeersUpdate();
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'voice_state') {
      const idx = this.state.voicePeers.findIndex((p) => p.clientId === msg.peer.clientId);
      if (idx >= 0) {
        const next = [...this.state.voicePeers];
        next[idx] = msg.peer;
        this.state.voicePeers = next;
      } else {
        this.state.voicePeers = [...this.state.voicePeers, msg.peer];
      }
      this.emitVoicePeersUpdate();
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'voice_signal') {
      const sig: VoiceSignalMessage = {
        fromClientId: msg.fromClientId,
        toClientId: msg.toClientId,
        signalType: msg.signalType,
        payload: msg.payload,
      };
      for (const cb of this.voiceSignalListeners) {
        cb(sig);
      }
      return;
    }

    if (msg.type === 'pong') {
      this.state.rttMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
      return;
    }

    if (msg.type === 'error') {
      this.state.lastError = msg.message;
      this.onStateChanged?.();
      return;
    }

    if (msg.type === 'snapshot') {
      this.state.serverTick = msg.tick;
      this.state.playerCount = msg.playerCount;
      this.state.isSpectator = msg.isSpectator;
      this.state.assignedUnitId = msg.assignedUnitId;
      if (msg.faction) {
        this.state.faction = msg.faction;
      }

      if (msg.snapshot.mapSeed !== this.lastKnownSeed) {
        this.lastKnownSeed = msg.snapshot.mapSeed;
        this.onMapSeedSync?.(msg.snapshot.mapSeed);
      }

      this.latestSnapshot = msg.snapshot;
      if (msg.snapshot.recentAudio.length > 0) {
        this.onSnapshotAudio?.(msg.snapshot);
      }
    }
  }
}
