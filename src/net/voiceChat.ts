import type { Faction, UnitState, Vec3 } from '../sim/types';
import type { NetClient } from './netClient';
import type { VoiceChannel, VoicePeerState, VoiceSignalMessage } from './protocol';

export type { VoiceChannel };

export interface VoicePeerStatus {
  clientId: string;
  unitId: string | null;
  callsign: string;
  faction: Faction;
  channel: VoiceChannel;
  speaking: boolean;
  muted: boolean;
  distance?: number;
}

export interface LocalVoiceState {
  micEnabled: boolean;
  muted: boolean;
  pushToTalkHeld: boolean;
  channel: VoiceChannel;
  speaking: boolean;
  micError: string | null;
  listenOnly: boolean;
}

interface RemotePeerSession {
  clientId: string;
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
  remoteStream: MediaStream | null;
  anchorAudio: HTMLAudioElement | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  radioHighpass: BiquadFilterNode | null;
  radioLowpass: BiquadFilterNode | null;
  teamGain: GainNode | null;
  panner: PannerNode | null;
  proxGain: GainNode | null;
  localMuted: boolean;
  distance?: number;
  makingOffer: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

const PROX_REF_DISTANCE = 3;
const PROX_MAX_DISTANCE = 22;
const PROX_ROLLOFF = 1.6;
const SPEAK_RMS_THRESHOLD = 0.022;
const SPEAK_HOLDOVER_MS = 260;

/**
 * Zero-cost ($0) Browser WebRTC Mesh Voice Chat Engine:
 * - TEAM RADIO (`'team'`): audible ONLY to matching faction, routed through a 300Hz-3200Hz tactical bandpass filter.
 * - PROXIMITY ALL-TALK (`'proximity'`): audible to BOTH teams via Web Audio HRTF 3D PannerNode updated every frame.
 * - Gracefully degrades to listen-only mode if microphone permission is denied or no mic hardware is present.
 */
export class VoiceChatManager {
  public micEnabled = false;
  public micError: string | null = null;
  public muted = true;
  public pushToTalkHeld = false;
  public channel: VoiceChannel = 'team';
  public localSpeaking = false;
  public masterVolume = 0.8;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private localStream: MediaStream | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private analyserBuf: Uint8Array<ArrayBuffer> | null = null;
  private speakPollTimer: number | null = null;
  private lastVoiceDetectedMs = 0;

  private peers = new Map<string, RemotePeerSession>();
  private peerMeta = new Map<string, VoicePeerState>();
  private localFactionOverride: Faction | null = null;
  private lastSentStateKey = '';
  private changeListeners = new Set<() => void>();
  private unsubSignal: (() => void) | null = null;
  private unsubPeers: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly netClient: NetClient) {
    this.unsubSignal = this.netClient.onVoiceSignal((msg) => {
      void this.handleVoiceSignal(msg);
    });
    this.unsubPeers = this.netClient.onVoicePeersUpdate((peers) => {
      this.handleVoicePeersUpdate(peers);
    });

    if (this.netClient.state.voicePeers.length > 0) {
      this.handleVoicePeersUpdate(this.netClient.state.voicePeers);
    }
  }

  public onChange(cb: () => void): () => void {
    this.changeListeners.add(cb);
    return () => {
      this.changeListeners.delete(cb);
    };
  }

  private emitChange(): void {
    for (const cb of this.changeListeners) {
      try {
        cb();
      } catch {
        // isolate UI listener errors
      }
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.audioCtx = new Ctor();
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.value = this.masterVolume;
        this.masterGain.connect(this.audioCtx.destination);
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public getLocalState(): LocalVoiceState {
    return {
      micEnabled: this.micEnabled,
      muted: this.muted,
      pushToTalkHeld: this.pushToTalkHeld,
      channel: this.channel,
      speaking: this.localSpeaking,
      micError: this.micError,
      listenOnly: !this.micEnabled,
    };
  }

  public getPeers(): VoicePeerStatus[] {
    const localClientId = this.netClient.state.playerId;
    const list: VoicePeerStatus[] = [];
    for (const meta of this.peerMeta.values()) {
      if (localClientId && meta.clientId === localClientId) continue;
      const session = this.peers.get(meta.clientId);
      list.push({
        clientId: meta.clientId,
        unitId: meta.unitId,
        callsign: meta.callsign,
        faction: meta.faction,
        channel: meta.channel,
        speaking: meta.speaking && meta.micActive,
        muted: session?.localMuted ?? false,
        distance: session?.distance,
      });
    }
    return list;
  }

  public setLocalFaction(faction: Faction | null): void {
    this.localFactionOverride = faction;
    this.refreshAllPeerRouting();
  }

  private getLocalFaction(): Faction | null {
    return this.localFactionOverride ?? this.netClient.state.faction ?? null;
  }

  public isTransmitting(): boolean {
    return this.micEnabled && (!this.muted || this.pushToTalkHeld);
  }

  /**
   * Requests microphone access with echo cancellation / noise suppression / AGC.
   * Never throws: on denial or missing hardware, stays cleanly in listen-only mode with `micError`.
   */
  public async enableMic(): Promise<boolean> {
    if (this.disposed) return false;
    this.ensureAudioContext();

    if (this.localStream && this.micEnabled) {
      this.muted = false;
      this.syncLocalTrackEnabled();
      this.broadcastLocalVoiceState();
      this.emitChange();
      return true;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.micEnabled = false;
      this.micError = 'Microphone unavailable (listen-only mode)';
      this.broadcastLocalVoiceState();
      this.emitChange();
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      if (this.disposed) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }

      this.localStream = stream;
      this.micEnabled = true;
      this.micError = null;
      this.muted = false;
      this.syncLocalTrackEnabled();
      this.setupLocalSpeakingDetector(stream);
      this.attachLocalTracksToAllPeers();
      this.broadcastLocalVoiceState();
      this.emitChange();
      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.micError = 'Mic permission denied — listen-only mode';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.micError = 'No microphone detected — listen-only mode';
      } else {
        this.micError = 'Mic unavailable — listen-only mode';
      }
      this.micEnabled = false;
      this.localSpeaking = false;
      this.broadcastLocalVoiceState();
      this.emitChange();
      return false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && !this.micEnabled) {
      void this.enableMic();
      return;
    }
    this.syncLocalTrackEnabled();
    if (!this.isTransmitting()) {
      this.localSpeaking = false;
    }
    this.broadcastLocalVoiceState();
    this.emitChange();
  }

  public toggleMute(): void {
    if (!this.micEnabled) {
      void this.enableMic();
    } else {
      this.setMuted(!this.muted);
    }
  }

  public setPushToTalkHeld(held: boolean): void {
    if (this.pushToTalkHeld === held) return;
    this.pushToTalkHeld = held;
    if (held && !this.micEnabled && !this.micError) {
      void this.enableMic().then((ok) => {
        if (ok) {
          // Keep muted = true after PTT auto-init so releasing PTT returns to silent
          this.muted = true;
          this.syncLocalTrackEnabled();
          this.broadcastLocalVoiceState();
          this.emitChange();
        }
      });
      return;
    }
    this.syncLocalTrackEnabled();
    if (!this.isTransmitting()) {
      this.localSpeaking = false;
    }
    this.broadcastLocalVoiceState();
    this.emitChange();
  }

  public setChannel(channel: VoiceChannel): void {
    if (this.channel === channel) return;
    this.channel = channel;
    this.broadcastLocalVoiceState();
    this.emitChange();
  }

  public toggleChannel(): VoiceChannel {
    const next: VoiceChannel = this.channel === 'team' ? 'proximity' : 'team';
    this.setChannel(next);
    return next;
  }

  public setMasterVolume(vol: number): void {
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.8;
    this.masterVolume = clamped;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(clamped, this.audioCtx.currentTime, 0.02);
    }
  }

  public setPeerMuted(clientId: string, muted: boolean): void {
    const session = this.peers.get(clientId);
    if (!session) return;
    session.localMuted = muted;
    this.applyPeerAudioRouting(session);
    this.emitChange();
  }

  /**
   * Updates Web Audio 3D listener orientation and HRTF PannerNode positions for all remote peers.
   * Call once per frame from the render loop.
   */
  public updateSpatialPositions(
    listenerPos: Vec3,
    listenerYaw: number,
    units: UnitState[]
  ): void {
    if (this.disposed) return;

    // Auto-sync local faction from assigned commander unit if available
    const assignedId = this.netClient.state.assignedUnitId;
    if (assignedId) {
      const myUnit = units.find((u) => u.id === assignedId);
      if (myUnit && this.localFactionOverride !== myUnit.faction) {
        this.localFactionOverride = myUnit.faction;
        this.refreshAllPeerRouting();
      }
    }

    const ctx = this.audioCtx;
    if (ctx && ctx.state === 'running') {
      const now = ctx.currentTime;
      const listener = ctx.listener;
      const fwdX = -Math.sin(listenerYaw);
      const fwdZ = -Math.cos(listenerYaw);

      if (listener.positionX) {
        listener.positionX.setTargetAtTime(listenerPos.x, now, 0.02);
        listener.positionY.setTargetAtTime(listenerPos.y + 1.5, now, 0.02);
        listener.positionZ.setTargetAtTime(listenerPos.z, now, 0.02);
        listener.forwardX.setTargetAtTime(fwdX, now, 0.02);
        listener.forwardY.setTargetAtTime(0, now, 0.02);
        listener.forwardZ.setTargetAtTime(fwdZ, now, 0.02);
        listener.upX.setTargetAtTime(0, now, 0.02);
        listener.upY.setTargetAtTime(1, now, 0.02);
        listener.upZ.setTargetAtTime(0, now, 0.02);
      } else if (typeof listener.setPosition === 'function') {
        listener.setPosition(listenerPos.x, listenerPos.y + 1.5, listenerPos.z);
        listener.setOrientation(fwdX, 0, fwdZ, 0, 1, 0);
      }
    }

    for (const [clientId, session] of this.peers.entries()) {
      const meta = this.peerMeta.get(clientId);
      const unit = meta?.unitId ? units.find((u) => u.id === meta.unitId) : undefined;
      if (unit) {
        const dx = unit.position.x - listenerPos.x;
        const dy = unit.position.y - listenerPos.y;
        const dz = unit.position.z - listenerPos.z;
        session.distance = Math.hypot(dx, dy, dz);

        if (session.panner && ctx) {
          const now = ctx.currentTime;
          if (session.panner.positionX) {
            session.panner.positionX.setTargetAtTime(unit.position.x, now, 0.03);
            session.panner.positionY.setTargetAtTime(unit.position.y + 1.5, now, 0.03);
            session.panner.positionZ.setTargetAtTime(unit.position.z, now, 0.03);
          } else {
            session.panner.setPosition(unit.position.x, unit.position.y + 1.5, unit.position.z);
          }
        }
      } else {
        session.distance = undefined;
      }
      this.applyPeerAudioRouting(session);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.unsubSignal) {
      this.unsubSignal();
      this.unsubSignal = null;
    }
    if (this.unsubPeers) {
      this.unsubPeers();
      this.unsubPeers = null;
    }
    if (this.speakPollTimer !== null) {
      window.clearInterval(this.speakPollTimer);
      this.speakPollTimer = null;
    }
    for (const clientId of Array.from(this.peers.keys())) {
      this.teardownPeer(clientId);
    }
    this.peerMeta.clear();

    if (this.localSource) {
      try {
        this.localSource.disconnect();
      } catch {
        // ignore
      }
      this.localSource = null;
    }
    this.localAnalyser = null;
    this.analyserBuf = null;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }
    this.micEnabled = false;
    this.localSpeaking = false;

    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
      this.masterGain = null;
    }
    this.changeListeners.clear();
  }

  private syncLocalTrackEnabled(): void {
    if (!this.localStream) return;
    const enabled = this.isTransmitting();
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = enabled;
    }
  }

  private setupLocalSpeakingDetector(stream: MediaStream): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      if (this.localSource) {
        this.localSource.disconnect();
      }
      this.localSource = ctx.createMediaStreamSource(stream);
      this.localAnalyser = ctx.createAnalyser();
      this.localAnalyser.fftSize = 256;
      this.localAnalyser.smoothingTimeConstant = 0.45;
      this.localSource.connect(this.localAnalyser);
      this.analyserBuf = new Uint8Array(new ArrayBuffer(this.localAnalyser.fftSize));

      if (this.speakPollTimer !== null) {
        window.clearInterval(this.speakPollTimer);
      }
      this.speakPollTimer = window.setInterval(() => {
        this.pollLocalSpeakingLevel();
      }, 90);
    } catch {
      // Non-fatal: voice still streams without RMS meter
    }
  }

  private pollLocalSpeakingLevel(): void {
    if (this.disposed) return;
    const transmitting = this.isTransmitting();
    let nextSpeaking = false;

    if (transmitting && this.localAnalyser && this.analyserBuf) {
      this.localAnalyser.getByteTimeDomainData(this.analyserBuf);
      let sumSq = 0;
      for (let i = 0; i < this.analyserBuf.length; i++) {
        const norm = (this.analyserBuf[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / this.analyserBuf.length);
      const now = performance.now();
      if (rms >= SPEAK_RMS_THRESHOLD) {
        this.lastVoiceDetectedMs = now;
        nextSpeaking = true;
      } else if (now - this.lastVoiceDetectedMs <= SPEAK_HOLDOVER_MS) {
        nextSpeaking = true;
      }
    }

    if (nextSpeaking !== this.localSpeaking) {
      this.localSpeaking = nextSpeaking;
      this.broadcastLocalVoiceState();
      this.emitChange();
    }
  }

  private broadcastLocalVoiceState(): void {
    if (!this.netClient.isConnected()) return;
    const micActive = this.isTransmitting();
    const speaking = micActive && this.localSpeaking;
    const key = `${micActive ? 1 : 0}|${this.channel}|${speaking ? 1 : 0}`;
    if (key === this.lastSentStateKey) return;
    this.lastSentStateKey = key;
    this.netClient.sendVoiceState(micActive, this.channel, speaking);
  }

  private handleVoicePeersUpdate(peers: VoicePeerState[]): void {
    if (this.disposed) return;
    const localClientId = this.netClient.state.playerId;
    const activeIds = new Set<string>();

    for (const p of peers) {
      this.peerMeta.set(p.clientId, p);
      if (localClientId && p.clientId === localClientId) continue;
      activeIds.add(p.clientId);

      const existing = this.peers.get(p.clientId);
      if (!existing) {
        const session = this.createPeerSession(p.clientId);
        // Deterministic glare-free initiator: lower clientId sends the initial offer
        if (session && localClientId && localClientId < p.clientId) {
          void this.createAndSendOffer(session);
        }
      } else {
        this.applyPeerAudioRouting(existing);
      }
    }

    for (const clientId of Array.from(this.peers.keys())) {
      if (!activeIds.has(clientId)) {
        this.teardownPeer(clientId);
        this.peerMeta.delete(clientId);
      }
    }

    // Re-sync our current voice state whenever roster updates (so newcomers see our channel/mic state)
    this.lastSentStateKey = '';
    this.broadcastLocalVoiceState();
    this.emitChange();
  }

  private createPeerSession(remoteClientId: string): RemotePeerSession | null {
    if (typeof RTCPeerConnection === 'undefined') return null;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const session: RemotePeerSession = {
      clientId: remoteClientId,
      pc,
      pendingIce: [],
      remoteStream: null,
      anchorAudio: null,
      sourceNode: null,
      radioHighpass: null,
      radioLowpass: null,
      teamGain: null,
      panner: null,
      proxGain: null,
      localMuted: false,
      makingOffer: false,
    };

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      // Listen-only mode still receives remote audio tracks cleanly!
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      } catch {
        // Fallback if addTransceiver unsupported
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.disposed) {
        this.netClient.sendVoiceSignal(remoteClientId, 'ice', ev.candidate.toJSON());
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.attachRemoteStream(session, stream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (this.peers.get(remoteClientId) === session) {
          this.teardownPeer(remoteClientId);
        }
      }
    };

    this.peers.set(remoteClientId, session);
    return session;
  }

  private attachLocalTracksToAllPeers(): void {
    if (!this.localStream) return;
    const tracks = this.localStream.getAudioTracks();
    if (tracks.length === 0) return;

    for (const session of this.peers.values()) {
      const existingSenders = session.pc.getSenders();
      let changed = false;
      for (const track of tracks) {
        const audioSender = existingSenders.find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          void audioSender.replaceTrack(track).catch(() => {});
        } else {
          session.pc.addTrack(track, this.localStream);
          changed = true;
        }
      }
      if (changed) {
        void this.createAndSendOffer(session);
      }
    }
  }

  private async createAndSendOffer(session: RemotePeerSession): Promise<void> {
    if (this.disposed || session.makingOffer) return;
    session.makingOffer = true;
    try {
      const offer = await session.pc.createOffer({ offerToReceiveAudio: true });
      if (this.disposed) return;
      await session.pc.setLocalDescription(offer);
      this.netClient.sendVoiceSignal(session.clientId, 'offer', session.pc.localDescription);
    } catch {
      // Ignore transient signaling race
    } finally {
      session.makingOffer = false;
    }
  }

  private async handleVoiceSignal(msg: VoiceSignalMessage): Promise<void> {
    if (this.disposed) return;
    const fromId = msg.fromClientId;
    if (!fromId || fromId === this.netClient.state.playerId) return;

    let session = this.peers.get(fromId);
    if (!session) {
      const created = this.createPeerSession(fromId);
      if (!created) return;
      session = created;
    }

    try {
      if (msg.signalType === 'offer') {
        const desc = msg.payload as RTCSessionDescriptionInit;
        if (session.pc.signalingState !== 'stable') {
          // Polite peer rollback on simultaneous offer glare
          const localId = this.netClient.state.playerId ?? '';
          if (localId > fromId) {
            await session.pc.setLocalDescription({ type: 'rollback' });
          } else {
            return;
          }
        }
        await session.pc.setRemoteDescription(new RTCSessionDescription(desc));
        await this.flushPendingIce(session);
        const answer = await session.pc.createAnswer();
        await session.pc.setLocalDescription(answer);
        this.netClient.sendVoiceSignal(fromId, 'answer', session.pc.localDescription);
      } else if (msg.signalType === 'answer') {
        const desc = msg.payload as RTCSessionDescriptionInit;
        if (session.pc.signalingState === 'have-local-offer') {
          await session.pc.setRemoteDescription(new RTCSessionDescription(desc));
          await this.flushPendingIce(session);
        }
      } else if (msg.signalType === 'ice') {
        const cand = msg.payload as RTCIceCandidateInit;
        if (session.pc.remoteDescription) {
          await session.pc.addIceCandidate(new RTCIceCandidate(cand));
        } else {
          session.pendingIce.push(cand);
        }
      }
    } catch {
      // Ignore malformed/stale remote signaling payloads
    }
  }

  private async flushPendingIce(session: RemotePeerSession): Promise<void> {
    while (session.pendingIce.length > 0) {
      const cand = session.pendingIce.shift();
      if (!cand) continue;
      try {
        await session.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale candidate
      }
    }
  }

  private attachRemoteStream(session: RemotePeerSession, stream: MediaStream): void {
    if (this.disposed) return;
    session.remoteStream = stream;

    // Chromium requires a muted <audio> anchor element so remote WebRTC streams pump into Web Audio API
    if (typeof document !== 'undefined') {
      if (!session.anchorAudio) {
        const el = document.createElement('audio');
        el.autoplay = true;
        el.muted = true;
        el.setAttribute('playsinline', 'true');
        session.anchorAudio = el;
      }
      session.anchorAudio.srcObject = stream;
      void session.anchorAudio.play().catch(() => {});
    }

    const ctx = this.ensureAudioContext();
    if (!ctx || !this.masterGain) return;

    this.disconnectPeerAudioNodes(session);

    try {
      const source = ctx.createMediaStreamSource(stream);

      // Branch 1: Team Tactical Radio (300Hz-3200Hz bandpass filter, audible ONLY to matching faction)
      const radioHighpass = ctx.createBiquadFilter();
      radioHighpass.type = 'highpass';
      radioHighpass.frequency.value = 300;
      radioHighpass.Q.value = 0.7;

      const radioLowpass = ctx.createBiquadFilter();
      radioLowpass.type = 'lowpass';
      radioLowpass.frequency.value = 3200;
      radioLowpass.Q.value = 0.7;

      const teamGain = ctx.createGain();
      teamGain.gain.value = 0;

      source.connect(radioHighpass);
      radioHighpass.connect(radioLowpass);
      radioLowpass.connect(teamGain);
      teamGain.connect(this.masterGain);

      // Branch 2: 3D Spatial Proximity All-Talk (HRTF PannerNode, audible to BOTH teams!)
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = PROX_REF_DISTANCE;
      panner.maxDistance = PROX_MAX_DISTANCE;
      panner.rolloffFactor = PROX_ROLLOFF;

      const proxGain = ctx.createGain();
      proxGain.gain.value = 0;

      source.connect(panner);
      panner.connect(proxGain);
      proxGain.connect(this.masterGain);

      session.sourceNode = source;
      session.radioHighpass = radioHighpass;
      session.radioLowpass = radioLowpass;
      session.teamGain = teamGain;
      session.panner = panner;
      session.proxGain = proxGain;

      this.applyPeerAudioRouting(session);
    } catch {
      // Fallback: unmute anchorAudio only if Web Audio graph creation fails
    }
  }

  private refreshAllPeerRouting(): void {
    for (const session of this.peers.values()) {
      this.applyPeerAudioRouting(session);
    }
  }

  private applyPeerAudioRouting(session: RemotePeerSession): void {
    const ctx = this.audioCtx;
    if (!ctx || !session.teamGain || !session.proxGain) return;

    const meta = this.peerMeta.get(session.clientId);
    const localFaction = this.getLocalFaction();
    const now = ctx.currentTime;

    if (!meta || session.localMuted || !meta.micActive) {
      session.teamGain.gain.setTargetAtTime(0, now, 0.03);
      session.proxGain.gain.setTargetAtTime(0, now, 0.03);
      return;
    }

    if (meta.channel === 'team') {
      // Team Radio: audible ONLY if remote.faction === local.faction!
      const sameTeam = localFaction !== null && meta.faction === localFaction;
      session.teamGain.gain.setTargetAtTime(sameTeam ? 1.0 : 0.0, now, 0.03);
      session.proxGain.gain.setTargetAtTime(0.0, now, 0.03);
    } else {
      // Proximity All-Talk: audible to BOTH teams, smoothly cut off beyond maxDistance + 2m
      const inRange = session.distance === undefined || session.distance <= PROX_MAX_DISTANCE + 2;
      session.teamGain.gain.setTargetAtTime(0.0, now, 0.03);
      session.proxGain.gain.setTargetAtTime(inRange ? 1.0 : 0.0, now, 0.03);
    }
  }

  private disconnectPeerAudioNodes(session: RemotePeerSession): void {
    const nodes = [
      session.sourceNode,
      session.radioHighpass,
      session.radioLowpass,
      session.teamGain,
      session.panner,
      session.proxGain,
    ];
    for (const n of nodes) {
      if (!n) continue;
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    session.sourceNode = null;
    session.radioHighpass = null;
    session.radioLowpass = null;
    session.teamGain = null;
    session.panner = null;
    session.proxGain = null;
  }

  private teardownPeer(clientId: string): void {
    const session = this.peers.get(clientId);
    if (!session) return;
    this.peers.delete(clientId);
    this.disconnectPeerAudioNodes(session);
    if (session.anchorAudio) {
      session.anchorAudio.pause();
      session.anchorAudio.srcObject = null;
      session.anchorAudio = null;
    }
    try {
      session.pc.onicecandidate = null;
      session.pc.ontrack = null;
      session.pc.onconnectionstatechange = null;
      session.pc.close();
    } catch {
      // ignore
    }
  }
}
