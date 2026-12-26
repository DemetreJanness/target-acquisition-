import type { AudioEvent, MatchSnapshot } from '../sim/types';
import type { WeaponId } from '../sim/weapons';

/**
 * Zero-asset procedural Web Audio tactical + Need-for-Speed vehicle sound synthesizer.
 * Routes all combat and vehicle channels through a soft-limiting master compressor bus
 * for punchy, non-clipping weapon signatures, crisp headshot dinks, mechanical reloads,
 * and smooth RPM-reactive engine / tire drift / NOS turbo audio.
 */
export class TacticalAudio {
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private outputGain: GainNode | null = null;
  private masterVolume = 0.8;
  private noiseBuffer: AudioBuffer | null = null;
  private activeWeaponId: WeaponId = 'carbine';

  // Continuous vehicle audio graph
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private driftSrc: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  private nosSrc: AudioBufferSourceNode | null = null;
  private nosOsc: OscillatorNode | null = null;
  private nosGain: GainNode | null = null;

  // Dynamic tension music pulse state
  private musicPulseTimer = 0;
  private musicStep = 0;
  private lastMusicMood: 'menu' | 'stealth' | 'alarm' | 'chase' = 'menu';

  public muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Master dynamics compressor prevents clipping during intense firefights & NOS roars
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;

      const master = this.ctx.createGain();
      master.gain.value = this.masterVolume * 0.85;
      compressor.connect(master);
      master.connect(this.ctx.destination);
      this.outputGain = master;

      this.masterBus = this.ctx.createGain();
      this.masterBus.gain.value = 1.0;
      this.masterBus.connect(compressor);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMasterVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
    this.masterVolume = clamped;
    this.muted = clamped <= 0.001;
    if (this.outputGain && this.ctx) {
      this.outputGain.gain.setTargetAtTime(clamped * 0.85, this.ctx.currentTime, 0.02);
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private get out(): AudioNode | null {
    return this.masterBus ?? this.ctx?.destination ?? null;
  }

  public updateEngineAudio(snapshot: MatchSnapshot): void {
    // Track commander's equipped weapon so gunshot_player renders the exact weapon signature
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    if (cmd) {
      this.activeWeaponId = cmd.weaponId;
    }

    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (this.muted) {
      this.silenceVehicleNodes(now);
      return;
    }

    const van =
      snapshot.chase.active && !snapshot.roundOver
        ? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van' && v.alive)
        : null;

    if (!van) {
      this.silenceVehicleNodes(now);
      return;
    }

    this.ensureVehicleNodes();

    const speedRatio = Math.min(1, Math.abs(van.speed) / 42);
    const baseFreq = 46 + van.gear * 13 + van.rpm * 82 + (van.boosting ? 36 : 0);
    const filterCutoff = 210 + van.rpm * 440 + (van.boosting ? 320 : 0);

    this.engineOsc?.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.engineSubOsc?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.045);
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.05);
    const targetEngineGain = van.boosting ? 0.088 : 0.048 + speedRatio * 0.022;
    this.engineGain?.gain.setTargetAtTime(targetEngineGain, now, 0.06);

    // Smooth tire drift screech modulated by lateral slip
    const slipIntensity = van.drifting
      ? Math.min(1, 0.45 + Math.abs(van.lateralSpeed) * 0.08)
      : 0;
    const driftTargetGain = van.drifting ? 0.028 + slipIntensity * 0.036 : 0.0001;
    this.driftFilter?.frequency.setTargetAtTime(1750 + slipIntensity * 650, now, 0.05);
    this.driftGain?.gain.setTargetAtTime(driftTargetGain, now, 0.045);

    // Continuous NOS turbo jet whine + air whoosh while boosting
    if (this.nosGain && this.nosOsc) {
      this.nosOsc.frequency.setTargetAtTime(van.boosting ? 560 + van.rpm * 340 : 320, now, 0.08);
      this.nosGain.gain.setTargetAtTime(van.boosting ? 0.055 : 0.0001, now, 0.06);
    }
  }

  private silenceVehicleNodes(now: number): void {
    this.engineGain?.gain.setTargetAtTime(0.0001, now, 0.08);
    this.driftGain?.gain.setTargetAtTime(0.0001, now, 0.07);
    this.nosGain?.gain.setTargetAtTime(0.0001, now, 0.07);
  }

  private ensureVehicleNodes(): void {
    if (!this.ctx || !this.out) return;

    if (!this.engineOsc) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'triangle';

      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.65;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      lp.Q.value = 1.4;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      osc.connect(lp);
      subOsc.connect(subGain);
      subGain.connect(lp);
      lp.connect(gain);
      gain.connect(this.out);

      osc.start();
      subOsc.start();

      this.engineOsc = osc;
      this.engineSubOsc = subOsc;
      this.engineFilter = lp;
      this.engineGain = gain;
    }

    if (!this.driftSrc && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2050;
      bp.Q.value = 4.2;

      const dg = this.ctx.createGain();
      dg.gain.value = 0.0001;

      src.connect(bp);
      bp.connect(dg);
      dg.connect(this.out);
      src.start();

      this.driftSrc = src;
      this.driftFilter = bp;
      this.driftGain = dg;
    }

    if (!this.nosSrc && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1200;
      hp.Q.value = 0.9;

      const turbine = this.ctx.createOscillator();
      turbine.type = 'sine';
      turbine.frequency.value = 440;

      const turbineGain = this.ctx.createGain();
      turbineGain.gain.value = 0.25;

      const ng = this.ctx.createGain();
      ng.gain.value = 0.0001;

      src.connect(hp);
      hp.connect(ng);
      turbine.connect(turbineGain);
      turbineGain.connect(ng);
      ng.connect(this.out);

      src.start();
      turbine.start();

      this.nosSrc = src;
      this.nosOsc = turbine;
      this.nosGain = ng;
    }
  }

  public playEvents(events: AudioEvent[]): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.kind) {
        case 'gunshot_player':
          this.playPlayerWeaponShot(this.activeWeaponId);
          break;
        case 'gunshot_ai':
          this.playAiGunshot(ev.intensity);
          break;
        case 'hit_body':
          this.playBodyHit();
          break;
        case 'hit_head':
          this.playHeadshotCrunch();
          break;
        case 'kill_confirm':
          this.playKillConfirm();
          break;
        case 'door_open':
          this.playTone(185, 125, 0.11, 'triangle', 0.12);
          break;
        case 'door_breach':
          this.playNoiseBurst(0.32, 340, 0.7, 0.18, 'lowpass');
          this.playTone(150, 40, 0.16, 'triangle', 0.24);
          break;
        case 'reload':
          this.playReloadClack();
          break;
        case 'go_code':
          this.playTone(1250, 1650, 0.075, 'sine', 0.13);
          this.playTone(1650, 1980, 0.085, 'sine', 0.13, 0.085);
          break;
        case 'bag_pickup':
          this.playTone(440, 880, 0.15, 'triangle', 0.19);
          break;
        case 'alarm_pulse':
          this.playTone(760, 520, 0.24, 'sawtooth', 0.085);
          break;
        case 'getaway_trigger':
          this.playTone(520, 1040, 0.2, 'triangle', 0.2);
          this.playTone(780, 1320, 0.28, 'triangle', 0.2, 0.18);
          break;
        case 'wall_breach':
          this.playNoiseBurst(0.44, 240, 0.7, 0.28, 'lowpass');
          this.playNoiseBurst(0.24, 1400, 1.0, 0.16, 'bandpass');
          this.playTone(125, 34, 0.28, 'sawtooth', 0.26);
          break;
        case 'normie_panic':
          this.playTone(880, 620, 0.14, 'sine', 0.11);
          break;
        case 'flashbang_pop':
          this.playNoiseBurst(0.45, 1900, 0.7, 0.2, 'bandpass');
          this.playTone(3400, 2900, 0.42, 'sine', 0.075);
          break;
        case 'nos_boost':
          this.playNoiseBurst(0.18, 950, 0.9, 0.26, 'bandpass');
          this.playTone(240, 960, 0.26, 'sawtooth', 0.11);
          break;
        case 'takedown':
          this.playNoiseBurst(0.42, 260, 0.8, 0.24, 'lowpass');
          this.playTone(190, 640, 0.24, 'triangle', 0.21);
          break;
        case 'near_miss':
          this.playTone(680, 320, 0.15, 'sine', 0.14);
          break;
        case 'spike_hit':
          this.playNoiseBurst(0.32, 1500, 1.1, 0.15, 'bandpass');
          this.playTone(420, 115, 0.2, 'sawtooth', 0.15);
          break;
      }
    }
  }

  private playPlayerWeaponShot(weaponId: WeaponId): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const jitter = 0.96 + Math.random() * 0.08;

    switch (weaponId) {
      case 'pistol': {
        // Crisp, snappy 9mm crack + tight slide click
        this.playNoiseBurst(0.26, 1450 * jitter, 1.0, 0.08, 'bandpass');
        this.playNoiseBurst(0.14, 3400 * jitter, 0.8, 0.03, 'highpass');
        this.playTone(215 * jitter, 62, 0.055, 'triangle', 0.22);
        this.playMechanicalClack(0.032, 3400, 0.055);
        this.playShellClink(0.22);
        break;
      }
      case 'smg': {
        // Suppressed MP5-SD rapid CQB thwip + crisp mechanical bolt cycle
        this.playNoiseBurst(0.18, 1750 * jitter, 1.3, 0.052, 'bandpass');
        this.playTone(165 * jitter, 58, 0.045, 'triangle', 0.16);
        this.playTone(540 * jitter, 145, 0.032, 'square', 0.065);
        break;
      }
      case 'shotgun': {
        // Deep room-clearing 12ga blast + heavy sub-thump + shell/bolt clack
        this.playNoiseBurst(0.42, 520 * jitter, 0.7, 0.22, 'lowpass');
        this.playNoiseBurst(0.32, 1250 * jitter, 0.8, 0.14, 'bandpass');
        this.playTone(135 * jitter, 32, 0.18, 'sine', 0.36);
        this.playTone(180 * jitter, 46, 0.12, 'triangle', 0.22);
        this.playMechanicalClack(0.13, 2400, 0.1);
        this.playShellClink(0.32);
        break;
      }
      case 'sniper': {
        // Thunderous AWP cannon boom + supersonic whip crack + bolt-action cycle!
        this.playNoiseBurst(0.46, 420 * jitter, 0.65, 0.32, 'lowpass');
        this.playNoiseBurst(0.38, 1700 * jitter, 0.85, 0.24, 'bandpass');
        this.playNoiseBurst(0.22, 3200 * jitter, 0.7, 0.06, 'highpass');
        this.playTone(120 * jitter, 28, 0.28, 'sine', 0.42);
        this.playTone(195 * jitter, 38, 0.19, 'sawtooth', 0.18);
        // Tactile bolt-action pull & chamber clack
        this.playMechanicalClack(0.34, 2100, 0.11);
        this.playMechanicalClack(0.49, 2950, 0.12);
        this.playShellClink(0.56);
        break;
      }
      case 'carbine':
      default: {
        // Authoritative 5.56 tactical crack + balanced punch
        this.playNoiseBurst(0.3, 1020 * jitter, 0.85, 0.105, 'bandpass');
        this.playNoiseBurst(0.18, 2600 * jitter, 0.7, 0.035, 'highpass');
        this.playTone(178 * jitter, 46, 0.08, 'triangle', 0.25);
        this.playShellClink(0.24);
        break;
      }
    }
  }

  private playAiGunshot(intensity: number): void {
    const vol = Math.max(0.05, Math.min(0.2, 0.13 * intensity));
    const jitter = 0.88 + Math.random() * 0.24;
    this.playNoiseBurst(vol, 720 * jitter, 0.9, 0.095, 'bandpass');
    this.playTone(145 * jitter, 44, 0.065, 'triangle', vol * 0.75);
  }

  private playBodyHit(): void {
    // Tight flesh/armor thump + crisp hit-marker tick
    this.playTone(250, 105, 0.045, 'triangle', 0.15);
    this.playTick(1280, 0.04, 0.16);
  }

  private playHeadshotCrunch(): void {
    // High-impact CS-style helmet dink + crisp bone crunch
    this.playTick(2850, 0.085, 0.24);
    this.playTick(4120, 0.065, 0.14);
    this.playNoiseBurst(0.26, 2400, 1.5, 0.055, 'bandpass');
    this.playTone(340, 130, 0.05, 'triangle', 0.18);
  }

  private playKillConfirm(): void {
    // Crisp lethal confirmation crunch + ascending two-tone sting
    this.playNoiseBurst(0.18, 2200, 1.4, 0.045, 'bandpass');
    this.playTick(1950, 0.055, 0.22);
    this.playTone(1040, 1580, 0.105, 'triangle', 0.15);
  }

  private playReloadClack(): void {
    // 3-stage tactical mechanical reload: mag release -> mag seat -> bolt rack
    this.playMechanicalClack(0.0, 1650, 0.11);
    this.playTone(220, 130, 0.055, 'triangle', 0.11, 0.17);
    this.playMechanicalClack(0.18, 2300, 0.11);
    this.playMechanicalClack(0.36, 3100, 0.13);
  }

  private playMechanicalClack(delaySec: number, freqHz: number, volume: number): void {
    this.playNoiseBurst(volume, freqHz, 2.2, 0.026, 'bandpass', delaySec);
    this.playTick(freqHz * 0.65, 0.024, volume * 0.65, delaySec);
  }

  private playShellClink(delaySec: number): void {
    const freq = 5200 + Math.random() * 1400;
    this.playTick(freq, 0.022, 0.024, delaySec);
  }

  private playNoiseBurst(
    volume: number,
    cutoffHz: number,
    q: number,
    dur: number,
    filterType: BiquadFilterType,
    delaySec = 0
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.out) return;
    const start = this.ctx.currentTime + delaySec;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.Q.setValueAtTime(q, start);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), start);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);

    const maxOffset = Math.max(0, this.noiseBuffer.duration - dur - 0.05);
    const offset = Math.random() * maxOffset;
    src.start(start, offset, dur + 0.02);
  }

  /**
   * Juicy procedural hit-confirm cues:
   * - armor: sharp ceramic crunch
   * - flesh: crisp tactical hit tick
   * - head: clean high metallic dink
   * - kill: punchy low-end thud + crisp confirm chime
   */
  public playHitConfirm(kind: 'armor' | 'flesh' | 'head' | 'kill'): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (kind === 'armor') {
      this.playNoiseBurst(0.24, 2900, 3.2, 0.055, 'bandpass');
      this.playTone(1180, 620, 0.045, 'square', 0.12);
    } else if (kind === 'flesh') {
      this.playTone(760, 310, 0.04, 'triangle', 0.14);
      this.playNoiseBurst(0.12, 1600, 1.5, 0.035, 'bandpass');
    } else if (kind === 'head') {
      this.playTone(2550, 2150, 0.095, 'sine', 0.22);
      this.playTone(3820, 3100, 0.075, 'triangle', 0.14, 0.008);
      this.playNoiseBurst(0.18, 4200, 2.5, 0.045, 'highpass');
    } else if (kind === 'kill') {
      this.playTone(145, 44, 0.13, 'sine', 0.3);
      this.playTone(1920, 1480, 0.07, 'triangle', 0.16, 0.015);
      this.playTick(2680, 0.06, 0.12, 0.045);
    }
  }

  /**
   * Turbo blow-off valve flutter + crisp exhaust pop on gear upshift / NOS release.
   */
  public playGearShiftPop(isNos = false): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playNoiseBurst(isNos ? 0.2 : 0.13, isNos ? 2400 : 1850, 2.8, 0.085, 'bandpass');
    this.playNoiseBurst(isNos ? 0.16 : 0.1, 950, 2.0, 0.06, 'bandpass', 0.055);
    this.playTone(isNos ? 210 : 155, 62, 0.07, 'sawtooth', isNos ? 0.14 : 0.09);
  }

  /**
   * Subtle Police Interceptor siren yelp cue when driving an Enforcer cruiser.
   */
  public playSirenYelp(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone(690, 1460, 0.18, 'sawtooth', 0.055, 0);
    this.playTone(1460, 690, 0.2, 'sawtooth', 0.05, 0.18);
  }

  /**
   * 10-second round-start countdown audio cues:
   * - 10..4: subtle tactical pip
   * - 3..1: sharper tension double-tone
   * - 0: punchy GO / BREACH chord
   */
  public playCountdownTick(secondsLeft: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (secondsLeft <= 0) {
      this.playTone(135, 52, 0.18, 'sine', 0.28, 0);
      this.playTone(523.25, 523.25, 0.22, 'triangle', 0.16, 0);
      this.playTone(659.25, 659.25, 0.24, 'triangle', 0.15, 0.02);
      this.playTone(1046.5, 1046.5, 0.28, 'sine', 0.14, 0.04);
    } else if (secondsLeft <= 3) {
      this.playTone(980, 920, 0.09, 'triangle', 0.18, 0);
      this.playTick(1470, 0.06, 0.12, 0.03);
    } else {
      this.playTick(720, 0.045, 0.09, 0);
    }
  }

  /**
   * Crisp, subtle procedural UI hover cue.
   */
  public playUiHover(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTick(1380, 0.022, 0.032 * this.masterVolume, 0);
  }

  /**
   * Crisp tactile UI button click cue.
   */
  public playUiClick(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone(620, 940, 0.04, 'triangle', 0.075 * this.masterVolume, 0);
    this.playTick(1860, 0.026, 0.045 * this.masterVolume, 0.008);
  }

  /**
   * Rewarding two-tone shop / loadout purchase confirmation cue.
   */
  public playPurchaseConfirm(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone(587.33, 587.33, 0.085, 'triangle', 0.095 * this.masterVolume, 0);
    this.playTone(880, 1174.66, 0.13, 'triangle', 0.105 * this.masterVolume, 0.055);
    this.playTick(2350, 0.04, 0.05 * this.masterVolume, 0.06);
  }

  /**
   * Subtle dynamic tension music pulse:
   * - 'menu' / 'stealth': deep calm stealth drone pulse
   * - 'alarm': tense 115 BPM rhythmic pulse
   * - 'chase': driving 136 BPM pursuit bass pulse
   * Gently scaled by masterVolume * 0.22 so it never overpowers gunshots or voice chat.
   */
  public updateMusicMood(mood: 'menu' | 'stealth' | 'alarm' | 'chase', dt: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (mood !== this.lastMusicMood) {
      this.lastMusicMood = mood;
      this.musicPulseTimer = 0.08;
      this.musicStep = 0;
    }

    const clampedDt = Math.max(0, Math.min(0.1, dt));
    this.musicPulseTimer -= clampedDt;
    if (this.musicPulseTimer > 0) return;

    const musicScale = this.masterVolume * 0.22;
    if (musicScale <= 0.001) return;

    if (mood === 'chase') {
      // Driving 136 BPM pursuit bass pulse (eighth-note groove)
      const stepSec = 60 / 136 / 2;
      this.musicPulseTimer = stepSec;
      const bassPattern = [55, 55, 65.41, 55, 73.42, 65.41, 55, 82.41];
      const freq = bassPattern[this.musicStep % bassPattern.length];
      const isDownbeat = this.musicStep % 2 === 0;
      this.playTone(
        freq,
        freq * 0.94,
        isDownbeat ? 0.18 : 0.11,
        'sawtooth',
        (isDownbeat ? 0.18 : 0.11) * musicScale,
        0
      );
      if (isDownbeat) {
        this.playTone(freq * 0.5, freq * 0.45, 0.16, 'sine', 0.22 * musicScale, 0);
      } else {
        this.playTick(2400, 0.025, 0.045 * musicScale, 0);
      }
      this.musicStep = (this.musicStep + 1) % 8;
    } else if (mood === 'alarm') {
      // Tense 115 BPM rhythmic pulse
      const beatSec = 60 / 115;
      this.musicPulseTimer = beatSec * 0.5;
      const alarmPattern = [73.42, 73.42, 82.41, 69.3];
      const freq = alarmPattern[Math.floor(this.musicStep / 2) % alarmPattern.length];
      const isBeat = this.musicStep % 2 === 0;
      this.playTone(
        freq,
        freq * 0.96,
        isBeat ? 0.22 : 0.1,
        'triangle',
        (isBeat ? 0.18 : 0.09) * musicScale,
        0
      );
      if (!isBeat) {
        this.playTick(1120, 0.03, 0.04 * musicScale, 0);
      }
      this.musicStep = (this.musicStep + 1) % 8;
    } else {
      // 'menu' or 'stealth': deep calm stealth drone pulse
      this.musicPulseTimer = mood === 'menu' ? 2.4 : 1.9;
      const notes = mood === 'menu' ? [55, 65.41, 49, 61.74] : [55, 58.27, 55, 51.91];
      const freq = notes[this.musicStep % notes.length];
      this.playTone(freq, freq * 0.985, 1.35, 'sine', 0.16 * musicScale, 0);
      this.playTone(freq * 2, freq * 1.98, 0.95, 'triangle', 0.055 * musicScale, 0.08);
      this.musicStep = (this.musicStep + 1) % notes.length;
    }
  }

  private playTick(freq: number, dur: number, volume: number, delaySec = 0): void {
    if (!this.ctx || !this.out) return;
    const start = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), start);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    osc.connect(gain);
    gain.connect(this.out);
    osc.start(start);
    osc.stop(start + dur + 0.015);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    dur: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0
  ): void {
    if (!this.ctx || !this.out) return;
    const start = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), start + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), start);
    gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    osc.connect(gain);
    gain.connect(this.out);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }
}
