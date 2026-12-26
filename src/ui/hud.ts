import * as THREE from 'three';
import type { RadialWheelState } from '../input/inputManager';
import { formatKeyLabel, loadSettings, type GameSettings } from '../input/keybinds';
import type { NetClientState } from '../net/netClient';
import type { ChatChannel, ChatMessage, CreateRoomRequest, ServerListing } from '../net/protocol';
import type { LocalVoiceState, VoicePeerStatus } from '../net/voiceChat';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_CATEGORY_LABELS,
  computeAchievementPoints,
  getRankTier,
  RARITY_COLORS,
  type AchievementCategory,
} from '../sim/achievements';
import { getRecentRadioCallouts } from '../sim/ai';
import type { TacticalSimulation } from '../sim/gameLoop';
import { MAP_CATALOG } from '../sim/modularMap';
import { getScenario } from '../sim/scenarios';
import type { AttachmentKind, CameraMode, Faction, MatchSnapshot, ScenarioId } from '../sim/types';
import { getWeapon, WEAPON_LIST, type WeaponId } from '../sim/weapons';
import { getIconSvg, getWeaponSilhouetteSvg } from './uiIcons';

export interface HudCallbacks {
  onToggleMode: () => void;
  onResetRound: () => void;
  onLaunchScenario: (id: ScenarioId) => void;
  onToggleTournament: () => void;
  onCycleMapSeed: () => void;
  onSetMapSeed: (seed: number) => void;
  onToggleServerBrowser: () => void;
  onRefreshServers: () => void;
  onJoinServer: (roomId: string, playerName: string) => void;
  onHostServer: (cfg: CreateRoomRequest) => void;
  onDisconnectServer: () => void;
  onSetHostAddress: (addr: string) => void;
  onSpectatorPower: (power: 'blackout' | 'toggle_door') => void;
  onGhostRehearsal: () => void;
  onDoubleOrNothing: () => void;
  onToggleBuyMenu: () => void;
  onToggleCreator: () => void;
  onToggleRanks: () => void;
  onToggleGuide: () => void;
  onToggleInstall: () => void;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
  onOpenKeybinds: () => void;
  onTriggerPwaInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onSignInGoogle: (tokenOrName: string) => void;
  onPlayAsGuest: () => void;
  onRefreshLeaderboard: () => void;
  onGetInviteLink: (roomId?: string | null) => string;
  onBuyWeapon: (id: WeaponId) => void;
  onBuyGear: (kind: 'armor' | 'flashbang' | 'smoke' | 'c4' | 'drone') => void;
  onToggleAttachment: (kind: AttachmentKind) => void;
  onToggleRecon: () => void;
  onSelectUnits: (mode: 'all' | 'mate1' | 'mate2' | 'unit', unitId?: string) => void;
  onGoCode: () => void;
  onRegroup: () => void;
  onClearPaths: () => void;
  onSwapFaction: () => void;
  onAdjustMoral: (delta: number, reason: string) => void;
  onTournamentVote: (scenarioId: ScenarioId) => void;
  onCompleteRound: () => void;
  onReadyUp: (ready: boolean) => void;
  onSwitchTeam: (faction: Faction) => void;
  onCaptainOrderResponse: (response: 'roger' | 'declined') => void;
  onToggleMic: () => void;
  onToggleVoiceChannel: () => void;
  onSendChat: (channel: ChatChannel, text: string) => void;
  onPointerLockRequest: () => void;
}

/**
 * Minimal, razor-sharp tactical HUD & overlays:
 * - Top-Down Planning Overlay (squad selector 1/2/3/0, Go-Code indicator, clickable callsign labels, room tags, numbered waypoint badges)
 * - First-Person HUD (dynamic tactical crosshair, hit-marker X, ammo/mag, HP, stance, Vault Bag status, contextual door prompt)
 * - Optional [F3] Debug & Match Telemetry Strip (Faction/Spectator role, Scenario, Heat/Alarm, OnGetawayTriggered log, timer)
 * - Tournament Queue & Mode Vote Overlay (FIFO queue, no-back-to-back rotation, dynamic squadsPerFaction, 3 clickable vote cards)
 */
export class TacticalHUD {
  private readonly root: HTMLElement;
  private settings: GameSettings = loadSettings();
  private debugTelemetryVisible = false;
  private debugCollapsed = false;
  private tournamentVisible = false;
  private serverBrowserVisible = false;
  private buyMenuVisible = false;
  private ranksVisible = false;
  private installVisible = false;
  private lastBuyMenuSig = '';
  private lastRanksSig = '';
  private lastInstallSig = '';
  private pwaCanPrompt = false;
  private pwaInstalled = false;
  private pwaFeedback = '';
  private gameLinkCopiedText = '';
  private ranksTab: 'leaderboard' | 'achievements' = 'leaderboard';
  private achFilterCat: 'ALL' | AchievementCategory = 'ALL';
  private achFilterStatus: 'all' | 'unlocked' | 'locked' = 'all';
  private achSearch = '';
  private inviteCopiedText = '';
  private gsiScriptRequested = false;
  private browserTab: 'servers' | 'host' = 'servers';
  private browserFilterMode: 'all' | ScenarioId = 'all';
  private browserSearch = '';
  private browserSort: 'players' | 'name' | 'mode' = 'players';
  private browserSelectedRoomId: string | null = null;
  private lastTournamentSig = '';
  private lastRoundOverSig = '';
  private lastBrowserSig = '';
  private lastTopStripSig = '';
  private lastScoreboardSig = '';
  private lastSquadRosterSig = '';
  private lastPlanningSig = '';
  private lastCaptainOrderSig = '';
  private lastRadialSig = '';
  private lastCommsSig = '';
  private lastCtxControlsSig = '';
  private lastReconSig = '';
  private reconStartMs = 0;
  private lastKillCamSig = '';
  private lastCountdownPhase: MatchSnapshot['phase'] = 'planning';
  private lastCountdownSec = -1;
  private breachBurstUntilMs = 0;
  private lastRoleKey = '';
  private roleBannerUntilMs = 0;
  private chatOpen = false;
  private chatChannel: ChatChannel = 'team';
  private lastTopDownBarSig = '';
  private lastKillFeedSig = '';
  private lastWeaponHudSig = '';
  private lastVitalsHudSig = '';
  private lastPromptStr = '';

  // Cached structural elements
  private readonly worldLabelsEl: HTMLDivElement;
  private readonly scoreboardEl: HTMLDivElement;
  private readonly minimapDockEl: HTMLDivElement;
  private readonly minimapFrameEl: HTMLDivElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D | null;
  private readonly minimapLabelEl: HTMLDivElement;
  private readonly topStripEl: HTMLDivElement;
  private readonly squadRosterEl: HTMLDivElement;
  private readonly planningBarEl: HTMLDivElement;
  private readonly captainOrderEl: HTMLDivElement;
  private readonly radialEl: HTMLDivElement;
  private readonly commsDockEl: HTMLDivElement;
  private readonly roleBannerEl: HTMLDivElement;
  private readonly ctxControlsEl: HTMLDivElement;
  private readonly reconOverlayEl: HTMLDivElement;
  private readonly killCamEl: HTMLDivElement;
  private readonly countdownEl: HTMLDivElement;
  private readonly fpsLayerEl: HTMLDivElement;
  private readonly awpScopeEl: HTMLDivElement;
  private readonly topDownBarEl: HTMLDivElement;
  private readonly killFeedEl: HTMLDivElement;
  private readonly chaseBannerEl: HTMLDivElement;
  private readonly roundEndEl: HTMLDivElement;
  private readonly tournamentEl: HTMLDivElement;
  private readonly serverBrowserEl: HTMLDivElement;
  private readonly buyMenuEl: HTMLDivElement;
  private readonly ranksEl: HTMLDivElement;
  private readonly installEl: HTMLDivElement;
  private readonly nfsSpeedoEl: HTMLDivElement;
  private readonly flashOverlayEl: HTMLDivElement;

  // Dynamic FPS sub-elements
  private readonly crosshairWrapEl: HTMLDivElement;
  private readonly crossTop: HTMLDivElement;
  private readonly crossBot: HTMLDivElement;
  private readonly crossLeft: HTMLDivElement;
  private readonly crossRight: HTMLDivElement;
  private readonly hitMarkerEl: HTMLDivElement;
  private readonly dmgArcEl: HTMLDivElement;
  private readonly lockHintEl: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly hpSegsEl: HTMLDivElement;
  private readonly hpValEl: HTMLSpanElement;
  private readonly armorFillEl: HTMLDivElement;
  private readonly armorValEl: HTMLSpanElement;
  private readonly cashValEl: HTMLSpanElement;
  private readonly stanceIconEl: HTMLDivElement;
  private readonly leanEl: HTMLSpanElement;
  private readonly adsEl: HTMLSpanElement;
  private readonly adrenalineEl: HTMLDivElement;
  private readonly bagBadgeEl: HTMLDivElement;
  private readonly weaponSilEl: HTMLDivElement;
  private readonly ammoValEl: HTMLSpanElement;
  private readonly ammoResEl: HTMLSpanElement;
  private readonly bulletPipsEl: HTMLDivElement;
  private readonly gearRowEl: HTMLDivElement;
  private readonly reloadBarEl: HTMLDivElement;
  private readonly reloadFillEl: HTMLDivElement;

  private readonly tempVec = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    private readonly sim: TacticalSimulation,
    private readonly callbacks: HudCallbacks
  ) {
    this.root = container;
    this.root.innerHTML = '';

    // 1. Projected 3D->2D world labels (callsigns, rooms, waypoints, floating damage)
    this.worldLabelsEl = document.createElement('div');
    this.worldLabelsEl.className = 'world-labels-layer';
    this.root.appendChild(this.worldLabelsEl);

    // 2a. Top-Center Minimal Visual Scoreboard
    this.scoreboardEl = document.createElement('div');
    this.scoreboardEl.className = 'aaa-scoreboard';
    this.root.appendChild(this.scoreboardEl);

    // 2b. Top-Left Live Tactical Minimap + Icon Corner Controls
    this.minimapDockEl = document.createElement('div');
    this.minimapDockEl.className = 'aaa-minimap-dock';
    this.minimapDockEl.innerHTML = `
      <div class="aaa-minimap-toprow">
        <div class="aaa-minimap-frame ${this.settings.showMinimap ? '' : 'hidden'}">
          <canvas class="aaa-minimap-canvas" width="148" height="148"></canvas>
          <div class="aaa-minimap-label">TACTICAL RADAR</div>
        </div>
        <div class="aaa-corner-btns">
          <button class="aaa-icon-btn" data-corner="menu" title="Main Menu [ESC]">${getIconSvg('menu', 16)}</button>
          <button class="aaa-icon-btn" data-corner="settings" title="Settings &amp; Keybinds">${getIconSvg('settings', 16)}</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.minimapDockEl);
    this.minimapFrameEl = this.minimapDockEl.querySelector('.aaa-minimap-frame')!;
    this.minimapCanvas = this.minimapDockEl.querySelector('.aaa-minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapLabelEl = this.minimapDockEl.querySelector('.aaa-minimap-label')!;
    this.minimapDockEl.querySelector('[data-corner="menu"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenMenu();
    });
    this.minimapDockEl.querySelector('[data-corner="settings"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenSettings();
    });

    // 2c. Optional [F3] Debug & Telemetry Strip (hidden by default for crisp visual HUD!)
    this.topStripEl = document.createElement('div');
    this.topStripEl.className = 'match-strip debug-f3-panel hidden';
    this.root.appendChild(this.topStripEl);

    // 2d. Visual Squad Roster & Order Strip (FPS + Top-Down, above bottom-left vitals)
    this.squadRosterEl = document.createElement('div');
    this.squadRosterEl.className = 'aaa-squad-roster';
    this.root.appendChild(this.squadRosterEl);

    // 2e. 60-Second Planning Phase & Ready-Up Banner (non-blocking)
    this.planningBarEl = document.createElement('div');
    this.planningBarEl.className = 'aaa-planning-bar hidden';
    this.root.appendChild(this.planningBarEl);

    // 2f. Human Captain Order Banner (top-right voluntary order card)
    this.captainOrderEl = document.createElement('div');
    this.captainOrderEl.className = 'aaa-captain-order hidden';
    this.root.appendChild(this.captainOrderEl);

    // 2g. Hold-[F] Radial Squad Command Wheel
    this.radialEl = document.createElement('div');
    this.radialEl.className = 'aaa-radial-overlay hidden';
    this.root.appendChild(this.radialEl);

    // 2h. Voice Chat & Team/All Text Comms Dock
    this.commsDockEl = document.createElement('div');
    this.commsDockEl.className = 'aaa-comms-dock';
    this.root.appendChild(this.commsDockEl);

    // 2i. Tactical Role Transition & Getaway Initiated Banner
    this.roleBannerEl = document.createElement('div');
    this.roleBannerEl.className = 'aaa-role-banner hidden';
    this.root.appendChild(this.roleBannerEl);

    // 2j. Smart Contextual Controls Strip (shows only 4-5 relevant keycaps)
    this.ctxControlsEl = document.createElement('div');
    this.ctxControlsEl.className = 'aaa-ctx-controls';
    this.root.appendChild(this.ctxControlsEl);

    // 2k. Live Recon Drone / CCTV Scanline Overlay
    this.reconOverlayEl = document.createElement('div');
    this.reconOverlayEl.className = 'aaa-recon-overlay hidden';
    this.root.appendChild(this.reconOverlayEl);

    // 2l. Cinematic Final Kill Cam Letterbox Overlay
    this.killCamEl = document.createElement('div');
    this.killCamEl.className = 'aaa-killcam-overlay hidden';
    this.root.appendChild(this.killCamEl);

    // 2m. Big 10-Second Round-Start Countdown Overlay
    this.countdownEl = document.createElement('div');
    this.countdownEl.className = 'aaa-countdown-overlay hidden';
    this.root.appendChild(this.countdownEl);

    // 3. Top-right Kill Feed
    this.killFeedEl = document.createElement('div');
    this.killFeedEl.className = 'kill-feed';
    this.root.appendChild(this.killFeedEl);

    // 4a. Tactical AWP Scope Overlay (visible when sniper ADS > 0.55)
    this.awpScopeEl = document.createElement('div');
    this.awpScopeEl.className = 'awp-scope-overlay hidden';
    this.awpScopeEl.innerHTML = `
      <div class="awp-scope-ring">
        <div class="awp-line-h"></div>
        <div class="awp-line-v"></div>
        <div class="awp-mil-ticks-h"></div>
        <div class="awp-mil-ticks-v"></div>
        <div class="awp-center-dot"></div>
        <div class="awp-range-tag">AWP 3.4x // MIL-DOT</div>
      </div>
    `;
    this.root.appendChild(this.awpScopeEl);

    // 4b. Visual AAA FPS HUD Layer
    this.fpsLayerEl = document.createElement('div');
    this.fpsLayerEl.className = 'fps-hud-layer';
    this.fpsLayerEl.innerHTML = `
      <div class="crosshair-wrap">
        <div class="ch-line ch-top"></div>
        <div class="ch-line ch-bot"></div>
        <div class="ch-line ch-left"></div>
        <div class="ch-line ch-right"></div>
        <div class="ch-dot"></div>
        <div class="hit-marker"></div>
      </div>
      <div class="dmg-arc-wrap"><div class="dmg-arc-wedge"></div></div>
      <div class="adrenaline-banner hidden">⚡ ADRENALINE RUSH ⚡</div>
      <div class="lock-hint">CLICK VIEWPORT TO LOCK AIM &nbsp;•&nbsp; RMB: ZOOM / ADS &nbsp;•&nbsp; [TAB] TOP-DOWN</div>
      <div class="context-prompt hidden"></div>
      <div class="fps-bottom-left">
        <div class="bag-badge hidden">${getIconSvg('vaultBag', 13)} VAULT BAG — EXTRACT NE</div>
        <div class="aaa-vitals-card">
          <div class="aaa-vitals-top">
            <span class="aaa-hp-icon">${getIconSvg('healthCross', 18)}</span>
            <span class="aaa-hp-big hp-val">100</span>
            <div class="aaa-stance-icon" title="Stance">${getIconSvg('stanceStand', 16)}</div>
            <span class="lean-pill hidden">LEAN</span>
            <span class="ads-pill hidden">ADS</span>
            <span class="aaa-cash-badge">$1,600</span>
          </div>
          <div class="aaa-seg-bar"></div>
          <div class="aaa-armor-row">
            <span class="aaa-armor-icon">${getIconSvg('armorShield', 14)}</span>
            <div class="aaa-armor-track"><div class="aaa-armor-fill" style="width:0%"></div></div>
            <span class="aaa-armor-num">0</span>
          </div>
        </div>
      </div>
      <div class="fps-bottom-right">
        <div class="aaa-weapon-card">
          <div class="aaa-weapon-top">
            <div class="aaa-weapon-sil"></div>
            <div class="aaa-ammo-block">
              <span class="aaa-ammo-cur ammo-val">30</span>
              <span class="aaa-ammo-slash">/</span>
              <span class="aaa-ammo-res ammo-res">120</span>
            </div>
          </div>
          <div class="aaa-bullet-pips"></div>
          <div class="aaa-gear-row"></div>
          <div class="reload-bar hidden"><div class="reload-fill"></div></div>
        </div>
      </div>
    `;
    this.root.appendChild(this.fpsLayerEl);

    this.crosshairWrapEl = this.fpsLayerEl.querySelector('.crosshair-wrap')!;
    this.crossTop = this.fpsLayerEl.querySelector('.ch-top')!;
    this.crossBot = this.fpsLayerEl.querySelector('.ch-bot')!;
    this.crossLeft = this.fpsLayerEl.querySelector('.ch-left')!;
    this.crossRight = this.fpsLayerEl.querySelector('.ch-right')!;
    this.hitMarkerEl = this.fpsLayerEl.querySelector('.hit-marker')!;
    this.dmgArcEl = this.fpsLayerEl.querySelector('.dmg-arc-wrap')!;
    this.lockHintEl = this.fpsLayerEl.querySelector('.lock-hint')!;
    this.promptEl = this.fpsLayerEl.querySelector('.context-prompt')!;
    this.hpSegsEl = this.fpsLayerEl.querySelector('.aaa-seg-bar')!;
    this.hpValEl = this.fpsLayerEl.querySelector('.hp-val')!;
    this.armorFillEl = this.fpsLayerEl.querySelector('.aaa-armor-fill')!;
    this.armorValEl = this.fpsLayerEl.querySelector('.aaa-armor-num')!;
    this.cashValEl = this.fpsLayerEl.querySelector('.aaa-cash-badge')!;
    this.stanceIconEl = this.fpsLayerEl.querySelector('.aaa-stance-icon')!;
    this.leanEl = this.fpsLayerEl.querySelector('.lean-pill')!;
    this.adsEl = this.fpsLayerEl.querySelector('.ads-pill')!;
    this.adrenalineEl = this.fpsLayerEl.querySelector('.adrenaline-banner')!;
    this.bagBadgeEl = this.fpsLayerEl.querySelector('.bag-badge')!;
    this.weaponSilEl = this.fpsLayerEl.querySelector('.aaa-weapon-sil')!;
    this.ammoValEl = this.fpsLayerEl.querySelector('.ammo-val')!;
    this.ammoResEl = this.fpsLayerEl.querySelector('.ammo-res')!;
    this.bulletPipsEl = this.fpsLayerEl.querySelector('.aaa-bullet-pips')!;
    this.gearRowEl = this.fpsLayerEl.querySelector('.aaa-gear-row')!;
    this.reloadBarEl = this.fpsLayerEl.querySelector('.reload-bar')!;
    this.reloadFillEl = this.fpsLayerEl.querySelector('.reload-fill')!;
    this.applyCrosshairColor();

    this.lockHintEl.addEventListener('click', () => this.callbacks.onPointerLockRequest());

    // 5. Top-Down Planning Bottom Bar
    this.topDownBarEl = document.createElement('div');
    this.topDownBarEl.className = 'topdown-bar';
    this.root.appendChild(this.topDownBarEl);

    // 5b. M2 Hot Pursuit Telemetry Bar (visible during live Getaway Chase)
    this.chaseBannerEl = document.createElement('div');
    this.chaseBannerEl.className = 'chase-hud hidden';
    this.root.appendChild(this.chaseBannerEl);

    // 6. Round End Banner
    this.roundEndEl = document.createElement('div');
    this.roundEndEl.className = 'round-end-overlay hidden';
    this.root.appendChild(this.roundEndEl);

    // 7. Tournament Queue & Mode Vote Overlay
    this.tournamentEl = document.createElement('div');
    this.tournamentEl.className = 'tournament-overlay hidden';
    this.root.appendChild(this.tournamentEl);

    // 8. Old-School Matchmaking Server Browser & Host Overlay ([B])
    this.serverBrowserEl = document.createElement('div');
    this.serverBrowserEl.className = 'server-browser-overlay hidden';
    this.root.appendChild(this.serverBrowserEl);

    // 8b. Tactical Buy Menu Overlay ([U])
    this.buyMenuEl = document.createElement('div');
    this.buyMenuEl.className = 'tournament-overlay hidden';
    this.root.appendChild(this.buyMenuEl);

    // 8b2. Profile, Ranked Leaderboard & 420+ Achievements Overlay ([L])
    this.ranksEl = document.createElement('div');
    this.ranksEl.className = 'server-browser-overlay hidden';
    this.root.appendChild(this.ranksEl);

    // 8b3. Home Page Installer & PWA Modal ([INSTALL])
    this.installEl = document.createElement('div');
    this.installEl.className = 'server-browser-overlay hidden';
    this.root.appendChild(this.installEl);

    // 8c. Pursuit Speedometer / Tachometer / Gear / NOS Card
    this.nfsSpeedoEl = document.createElement('div');
    this.nfsSpeedoEl.className = 'pursuit-speedo hidden';
    this.root.appendChild(this.nfsSpeedoEl);

    // 9. Flashbang Whiteout Overlay
    this.flashOverlayEl = document.createElement('div');
    this.flashOverlayEl.className = 'flash-blind-overlay';
    this.root.appendChild(this.flashOverlayEl);
  }

  public setTournamentVisible(visible: boolean): void {
    this.tournamentVisible = visible;
    this.tournamentEl.classList.toggle('hidden', !visible);
    this.lastTournamentSig = '';
  }

  public isTournamentVisible(): boolean {
    return this.tournamentVisible;
  }

  public setServerBrowserVisible(visible: boolean): void {
    this.serverBrowserVisible = visible;
    this.serverBrowserEl.classList.toggle('hidden', !visible);
    this.lastBrowserSig = '';
  }

  public isServerBrowserVisible(): boolean {
    return this.serverBrowserVisible;
  }

  public setBuyMenuVisible(visible: boolean): void {
    this.buyMenuVisible = visible;
    this.buyMenuEl.classList.toggle('hidden', !visible);
    this.lastBuyMenuSig = '';
  }

  public isBuyMenuVisible(): boolean {
    return this.buyMenuVisible;
  }

  public setRanksVisible(visible: boolean): void {
    this.ranksVisible = visible;
    this.ranksEl.classList.toggle('hidden', !visible);
    this.lastRanksSig = '';
  }

  public isRanksVisible(): boolean {
    return this.ranksVisible;
  }

  public forceRanksRefresh(): void {
    this.lastRanksSig = '';
  }

  public setInstallVisible(visible: boolean): void {
    this.installVisible = visible;
    this.installEl.classList.toggle('hidden', !visible);
    this.lastInstallSig = '';
  }

  public isInstallVisible(): boolean {
    return this.installVisible;
  }

  public setInstallState(state: { canPrompt: boolean; installed: boolean }): void {
    this.pwaCanPrompt = state.canPrompt;
    this.pwaInstalled = state.installed;
    this.lastInstallSig = '';
    this.lastTopStripSig = '';
  }

  public setMenuOpen(open: boolean): void {
    this.root.classList.toggle('hidden', open);
  }

  public toggleDebugTelemetry(): void {
    this.debugTelemetryVisible = !this.debugTelemetryVisible;
    this.topStripEl.classList.toggle('hidden', !this.debugTelemetryVisible);
    this.lastTopStripSig = '';
  }

  public isChatOpen(): boolean {
    return this.chatOpen;
  }

  public openChatInput(): void {
    this.chatOpen = true;
    this.lastCommsSig = '';
    window.setTimeout(() => {
      const inp = this.commsDockEl.querySelector('#hud-chat-input') as HTMLInputElement | null;
      inp?.focus();
    }, 0);
  }

  public closeChatInput(): void {
    this.chatOpen = false;
    this.lastCommsSig = '';
  }

  private getRadialWedges(snapshot: MatchSnapshot): Array<{
    targetId: string | 'all';
    label: string;
    sub: string;
    isHuman: boolean;
    hpPct: number;
  }> {
    const teammates = snapshot.units.filter(
      (u) =>
        u.alive &&
        u.faction === snapshot.playerFaction &&
        u.id !== snapshot.commanderId &&
        u.role !== 'normie' &&
        u.role !== 'vip' &&
        u.role !== 'hostage'
    );
    const items: Array<{
      targetId: string | 'all';
      label: string;
      sub: string;
      isHuman: boolean;
      hpPct: number;
    }> = teammates.map((u) => ({
      targetId: u.id,
      label: u.callsign.replace(' (YOU)', ''),
      sub: u.isPlayerControlled ? 'HUMAN' : 'AI',
      isHuman: u.isPlayerControlled,
      hpPct: Math.max(0, Math.min(100, Math.round((u.health / Math.max(1, u.maxHealth)) * 100))),
    }));
    items.push({
      targetId: 'all',
      label: 'ALL SQUAD',
      sub: `${teammates.length} UNITS`,
      isHuman: false,
      hpPct: 100,
    });
    return items;
  }

  public resolveRadialTarget(
    snapshot: MatchSnapshot,
    cursorX: number,
    cursorY: number
  ): string | 'all' | 'cancel' {
    const dist = Math.hypot(cursorX, cursorY);
    if (dist < 36) return 'cancel';
    const wedges = this.getRadialWedges(snapshot);
    if (wedges.length === 0) return 'cancel';
    // Angle starting at top (-PI/2) going clockwise 0..2PI
    let ang = Math.atan2(cursorY, cursorX) + Math.PI / 2;
    if (ang < 0) ang += Math.PI * 2;
    const slice = (Math.PI * 2) / wedges.length;
    const idx = Math.floor(((ang + slice / 2) % (Math.PI * 2)) / slice) % wedges.length;
    return wedges[idx].targetId;
  }

  public updateRadialWheel(snapshot: MatchSnapshot, radial: RadialWheelState): void {
    if (!radial.open || snapshot.roundOver || snapshot.chase.active) {
      if (!this.radialEl.classList.contains('hidden')) {
        this.radialEl.classList.add('hidden');
        this.lastRadialSig = '';
      }
      return;
    }
    this.radialEl.classList.remove('hidden');

    const wedges = this.getRadialWedges(snapshot);
    const hovered = this.resolveRadialTarget(snapshot, radial.cursorX, radial.cursorY);
    const targetTitle = radial.lockedDoorLabel
      ? `STACK ON ${radial.lockedDoorLabel}`
      : radial.lockedPoint
        ? 'MOVE & HOLD POSITION'
        : 'SQUAD COMMAND';

    const cx = 170;
    const cy = 170;
    const innerR = 48;
    const outerR = 148;
    const slice = (Math.PI * 2) / Math.max(1, wedges.length);

    const sig = `${targetTitle}|${hovered}|${wedges.map((w) => `${w.targetId}:${w.hpPct}:${w.isHuman}`).join(',')}`;
    if (sig !== this.lastRadialSig) {
      this.lastRadialSig = sig;
      const pathsHtml = wedges
        .map((w, i) => {
          const startA = -Math.PI / 2 + i * slice - slice / 2;
          const endA = startA + slice;
          const midA = (startA + endA) / 2;
          const gap = 0.035;
          const a0 = startA + gap;
          const a1 = endA - gap;
          const x1 = cx + Math.cos(a0) * outerR;
          const y1 = cy + Math.sin(a0) * outerR;
          const x2 = cx + Math.cos(a1) * outerR;
          const y2 = cy + Math.sin(a1) * outerR;
          const x3 = cx + Math.cos(a1) * innerR;
          const y3 = cy + Math.sin(a1) * innerR;
          const x4 = cx + Math.cos(a0) * innerR;
          const y4 = cy + Math.sin(a0) * innerR;
          const largeArc = a1 - a0 > Math.PI ? 1 : 0;
          const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x3.toFixed(1)} ${y3.toFixed(1)} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;

          const isHot = hovered === w.targetId;
          const fill = isHot
            ? w.targetId === 'all'
              ? 'rgba(234, 179, 8, 0.42)'
              : 'rgba(14, 165, 233, 0.44)'
            : 'rgba(15, 23, 42, 0.86)';
          const stroke = isHot
            ? w.targetId === 'all'
              ? '#facc15'
              : '#38bdf8'
            : 'rgba(148, 163, 184, 0.35)';

          const lx = cx + Math.cos(midA) * 98;
          const ly = cy + Math.sin(midA) * 98;
          const tagColor = w.isHuman ? '#4ade80' : w.targetId === 'all' ? '#facc15' : '#7dd3fc';

          return `
            <path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${isHot ? 2.5 : 1.2}" />
            <text x="${lx.toFixed(1)}" y="${(ly - 5).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="900" font-family="inherit">${this.escapeHtml(w.label)}</text>
            <text x="${lx.toFixed(1)}" y="${(ly + 9).toFixed(1)}" text-anchor="middle" fill="${tagColor}" font-size="9" font-weight="800" font-family="inherit">[${this.escapeHtml(w.sub)}] ${w.targetId === 'all' ? '' : `${w.hpPct}%`}</text>
          `;
        })
        .join('');

      const isCancel = hovered === 'cancel';
      this.radialEl.innerHTML = `
        <div class="aaa-radial-head">HOLD [F] RADIAL — ${this.escapeHtml(targetTitle)}</div>
        <div class="aaa-radial-stage">
          <svg class="aaa-radial-svg" viewBox="0 0 340 340">
            ${pathsHtml}
            <circle cx="${cx}" cy="${cy}" r="${innerR - 4}" fill="${isCancel ? 'rgba(220,38,38,0.42)' : 'rgba(9,14,26,0.92)'}" stroke="${isCancel ? '#f87171' : 'rgba(148,163,184,0.45)'}" stroke-width="1.8" />
            <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="${isCancel ? '#fecaca' : '#94a3b8'}" font-size="11" font-weight="900" font-family="inherit">CANCEL</text>
          </svg>
          <div class="aaa-radial-cursor" style="left:${(cx + radial.cursorX).toFixed(1)}px;top:${(cy + radial.cursorY).toFixed(1)}px;"></div>
        </div>
        <div class="aaa-radial-foot">SWIPE MOUSE TO SELECT TEAMMATE • RELEASE [F] TO ISSUE ORDER</div>
      `;
    } else {
      const curDot = this.radialEl.querySelector('.aaa-radial-cursor') as HTMLElement | null;
      if (curDot) {
        curDot.style.left = `${(cx + radial.cursorX).toFixed(1)}px`;
        curDot.style.top = `${(cy + radial.cursorY).toFixed(1)}px`;
      }
    }
  }

  public updateComms(
    voiceLocal: LocalVoiceState,
    voicePeers: VoicePeerStatus[],
    chatMessages: ChatMessage[]
  ): void {
    const now = Date.now();
    // Don't clobber DOM while typing in chat input; just update floating lines
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && activeEl.id === 'hud-chat-input') {
      const logEl = this.commsDockEl.querySelector('#hud-chat-log');
      if (logEl) {
        logEl.innerHTML = this.renderChatLogHtml(chatMessages, now, true);
        logEl.scrollTop = logEl.scrollHeight;
      }
      return;
    }

    const visibleMessages = this.chatOpen
      ? chatMessages.slice(-8)
      : chatMessages.filter((m) => now - m.ts < 10500).slice(-6);

    const activeSpeakers = [
      ...(voiceLocal.speaking
        ? [{ label: 'YOU', channel: voiceLocal.channel }]
        : []),
      ...voicePeers
        .filter((p) => p.speaking && !p.muted)
        .map((p) => ({ label: p.callsign, channel: p.channel })),
    ];

    const fadeBucket = Math.floor(now / 1000);
    const sig = JSON.stringify({
      open: this.chatOpen,
      ch: this.chatChannel,
      mic: voiceLocal.micEnabled,
      mut: voiceLocal.muted,
      ptt: voiceLocal.pushToTalkHeld,
      vch: voiceLocal.channel,
      err: voiceLocal.micError ?? '',
      lo: voiceLocal.listenOnly,
      spk: activeSpeakers.map((s) => `${s.label}:${s.channel}`),
      msg: visibleMessages.map((m) => `${m.id}:${now - m.ts > 8000 ? 1 : 0}`),
      fb: visibleMessages.length > 0 && !this.chatOpen ? fadeBucket : 0,
    });
    if (sig === this.lastCommsSig) return;
    this.lastCommsSig = sig;

    const micLive = voiceLocal.micEnabled && !voiceLocal.muted;
    const micLabel = voiceLocal.listenOnly
      ? 'LISTEN ONLY'
      : micLive
        ? voiceLocal.pushToTalkHeld
          ? 'PTT LIVE'
          : 'MIC LIVE'
        : 'MIC MUTED';

    const kb = this.settings.keybinds;
    const micKey = formatKeyLabel(kb.voiceMute);
    const chanKey = formatKeyLabel(kb.voiceChannel);
    const chatKey = formatKeyLabel(kb.textChat);
    const pttKey = formatKeyLabel(kb.pushToTalk);
    this.commsDockEl.innerHTML = `
      ${
        activeSpeakers.length > 0
          ? `<div class="aaa-speaking-chips">
              ${activeSpeakers
                .map(
                  (s) => `
                <span class="aaa-speak-chip ${s.channel === 'proximity' ? 'prox' : ''}">
                  ${getIconSvg('volume', 11)} ${this.escapeHtml(s.label)} [${s.channel === 'proximity' ? 'PROX' : 'TEAM'}]
                </span>`
                )
                .join('')}
            </div>`
          : ''
      }
      <div class="aaa-chat-overlay">
        <div class="aaa-chat-float-list" id="hud-chat-log">${this.renderChatLogHtml(chatMessages, now, this.chatOpen)}</div>
        <div class="aaa-chat-input-bar ${this.chatOpen ? '' : 'hidden'}">
          <button class="mini-btn ${this.chatChannel === 'team' ? 'active' : ''}" data-chat-chan="toggle" title="Switch channel (Tab)">
            ${this.chatChannel === 'team' ? 'TEAM' : 'ALL'}
          </button>
          <input class="aaa-chat-input" id="hud-chat-input" placeholder="Say to ${this.chatChannel.toUpperCase()}... (Tab: toggle • Enter: send • Esc: close)" maxlength="140" />
        </div>
      </div>
      <div class="aaa-comms-pill">
        <button class="aaa-comms-btn ${micLive ? 'mic-live' : 'mic-muted'}" data-comms="mic" title="${this.escapeHtml(voiceLocal.micError || `Toggle Microphone [${micKey}] • Hold [${pttKey}] PTT`)}">
          ${getIconSvg('volume', 12)} [${micKey}] ${micLabel}
        </button>
        <button class="aaa-comms-btn ${voiceLocal.channel === 'proximity' ? 'chan-prox' : 'chan-team'}" data-comms="channel" title="Switch Voice Channel [${chanKey}]">
          [${chanKey}] ${voiceLocal.channel === 'proximity' ? '🔊 PROXIMITY ALL' : '📻 TEAM RADIO'}
        </button>
        <button class="aaa-comms-btn" data-comms="chat" title="Chat [${chatKey}]">
          [${chatKey}] CHAT
        </button>
      </div>
    `;

    const logEl = this.commsDockEl.querySelector('#hud-chat-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;

    this.commsDockEl.querySelector('[data-comms="mic"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleMic();
    });
    this.commsDockEl.querySelector('[data-comms="channel"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleVoiceChannel();
    });
    this.commsDockEl.querySelector('[data-comms="chat"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.chatOpen = !this.chatOpen;
      this.lastCommsSig = '';
      if (this.chatOpen) this.openChatInput();
    });
    this.commsDockEl.querySelector('[data-chat-chan]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.chatChannel = this.chatChannel === 'team' ? 'all' : 'team';
      this.lastCommsSig = '';
      this.openChatInput();
    });

    const sendNow = (): void => {
      const inp = this.commsDockEl.querySelector('#hud-chat-input') as HTMLInputElement | null;
      const text = inp?.value.trim() ?? '';
      if (text) {
        this.callbacks.onSendChat(this.chatChannel, text);
        if (inp) inp.value = '';
      }
      inp?.blur();
      this.chatOpen = false;
      this.lastCommsSig = '';
    };

    const chatInput = this.commsDockEl.querySelector('#hud-chat-input') as HTMLInputElement | null;
    chatInput?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') {
        e.preventDefault();
        this.chatChannel = this.chatChannel === 'team' ? 'all' : 'team';
        this.lastCommsSig = '';
        this.openChatInput();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        sendNow();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        chatInput.blur();
        this.chatOpen = false;
        this.lastCommsSig = '';
      }
    });
  }

  private renderChatLogHtml(chatMessages: ChatMessage[], now: number, showAllRecent: boolean): string {
    const items = showAllRecent
      ? chatMessages.slice(-8)
      : chatMessages.filter((m) => now - m.ts < 10500).slice(-6);
    if (items.length === 0) return '';
    return items
      .map((m) => {
        const fading = !showAllRecent && now - m.ts > 8000;
        return `
      <div class="aaa-chat-float-line ${m.channel} ${fading ? 'fading' : ''}">
        <span class="aaa-chat-chan ${m.channel}">${m.channel.toUpperCase()}</span>
        <strong class="${m.faction === 'order' ? 'c-order' : 'c-outlaw'}">${this.escapeHtml(m.senderCallsign)}:</strong>
        <span>${this.escapeHtml(m.text)}</span>
      </div>`;
      })
      .join('');
  }

  public applySettings(next: GameSettings): void {
    this.settings = next;
    this.minimapFrameEl.classList.toggle('hidden', !next.showMinimap);
    this.applyCrosshairColor();
    this.lastWeaponHudSig = '';
    this.lastCtxControlsSig = '';
    this.lastPlanningSig = '';
    this.lastSquadRosterSig = '';
    this.lastCommsSig = '';
  }

  private applyCrosshairColor(): void {
    const col = this.settings.crosshairColor || '#22c55e';
    this.crossTop.style.background = col;
    this.crossBot.style.background = col;
    this.crossLeft.style.background = col;
    this.crossRight.style.background = col;
  }

  public forceBrowserRefresh(): void {
    this.lastBrowserSig = '';
  }

  public update(
    snapshot: MatchSnapshot,
    mode: CameraMode,
    camera: THREE.Camera,
    pointerLocked: boolean,
    viewportW: number,
    viewportH: number,
    netState: NetClientState,
    chaseCamMode: 'cockpit' | 'chase' = 'cockpit'
  ): void {
    this.root.classList.toggle('fac-tint-order', snapshot.playerFaction === 'order');
    this.root.classList.toggle('fac-tint-outlaw', snapshot.playerFaction === 'outlaw');
    this.renderScoreboard(snapshot, netState);
    this.renderRoleBanner(snapshot);
    this.renderPlanningBar(snapshot);
    this.renderCountdown(snapshot);
    this.renderReconOverlay(snapshot);
    this.renderCaptainOrderBanner(snapshot);
    this.renderSquadRoster(snapshot, mode);
    this.renderContextualControls(snapshot, mode);
    if (this.settings.showMinimap) {
      this.renderMinimap(snapshot);
    }
    if (this.debugTelemetryVisible) {
      this.renderTopStrip(snapshot, mode, netState);
    }
    this.renderKillFeed(snapshot);
    this.renderWorldLabels(snapshot, mode, camera, viewportW, viewportH);

    const gunnerChase = snapshot.chase.active && snapshot.chase.seat === 'gunner';
    if (mode === 'fps' || gunnerChase) {
      this.fpsLayerEl.classList.remove('hidden');
      this.topDownBarEl.classList.add('hidden');
      this.renderFpsHud(snapshot, pointerLocked);
    } else {
      this.fpsLayerEl.classList.add('hidden');
      this.awpScopeEl.classList.add('hidden');
      // Hide foot-squad waypoint bar during active Highway Vehicle Chase (zero HUD overlap!)
      this.topDownBarEl.classList.toggle('hidden', snapshot.chase.active);
      if (!snapshot.chase.active) {
        this.renderTopDownBar(snapshot);
      }
    }

    this.renderFinalKillCam(snapshot);
    this.renderRoundEnd(snapshot);
    this.renderChaseHud(snapshot, chaseCamMode);

    // Flashbang blind whiteout screen
    const blindAlpha = Math.min(0.94, snapshot.playerBlindedTimer / 1.8);
    this.flashOverlayEl.style.opacity = blindAlpha > 0.01 ? blindAlpha.toFixed(2) : '0';

    if (this.tournamentVisible) {
      this.renderTournamentOverlay(snapshot);
    }
    if (this.serverBrowserVisible) {
      this.renderServerBrowser(netState);
    }
    if (this.buyMenuVisible) {
      this.renderBuyMenu(snapshot);
    }
    if (this.ranksVisible) {
      this.renderRanksOverlay(netState);
    }
    if (this.installVisible) {
      this.renderInstallModal(netState);
    }
  }

  private renderScoreboard(snapshot: MatchSnapshot, netState: NetClientState): void {
    const mins = Math.floor(snapshot.roundTimeRemaining / 60);
    const secs = Math.floor(snapshot.roundTimeRemaining % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const orderUnits = snapshot.units.filter(
      (u) => u.faction === 'order' && u.role !== 'normie' && u.role !== 'vip' && u.role !== 'hostage'
    );
    const outlawUnits = snapshot.units.filter(
      (u) => u.faction === 'outlaw' && u.role !== 'normie' && u.role !== 'vip' && u.role !== 'hostage'
    );
    const orderAlive = orderUnits.filter((u) => u.alive).length;
    const outlawAlive = outlawUnits.filter((u) => u.alive).length;
    const alarm = snapshot.objective.alarmTriggered && !snapshot.objective.extracted;

    let objIcon = getIconSvg('vaultBag', 12);
    let objText = 'VAULT BAG';
    let objCls = '';
    if (netState.isSpectator) {
      objIcon = getIconSvg('radar', 12);
      objText = 'SPECTATOR';
    } else if (snapshot.chase.active) {
      objIcon = getIconSvg('steeringWheel', 12);
      objText = `${snapshot.chase.actName ?? 'PURSUIT'} • HEAT ${snapshot.chase.heatLevel}`;
      objCls = 'hot';
    } else if (snapshot.scenario.id === 'hostage_rescue') {
      objIcon = getIconSvg('hostage', 12);
      objText = `HOSTAGES ${snapshot.hostageStats.rescued}/${snapshot.hostageStats.total}`;
      objCls = snapshot.hostageStats.following > 0 ? 'ok' : '';
    } else if (snapshot.objective.extracted) {
      objText = 'EXTRACTED';
      objCls = 'ok';
    } else if (snapshot.objective.carrierId) {
      objText = alarm ? 'BAG MOVING • ALARM' : 'BAG SECURED';
      objCls = alarm ? 'hot' : 'ok';
    } else if (alarm) {
      objText = `ALARM • HEAT ${snapshot.objective.heatLevel}`;
      objCls = 'hot';
    }

    const bs = snapshot.bombState;
    const ks = snapshot.kothState;
    let modeWidgetHtml = '';
    let modeSig = '';
    if (snapshot.scenario.id === 'bomb_defusal' && bs) {
      const bSecs = Math.max(0, Math.ceil(bs.timer));
      const bStr = `00:${String(bSecs).padStart(2, '0')}`;
      modeSig = `bomb:${bs.planted}:${bStr}:${bs.defused}:${bs.exploded}`;
      if (bs.planted && !bs.defused && !bs.exploded) {
        modeWidgetHtml = `<div class="aaa-mode-widget bomb-live">💣 BOMB PLANTED — ${bStr}</div>`;
      } else {
        modeWidgetHtml = `<div class="aaa-mode-widget">BOMB DEFUSAL — ${bs.defused ? 'DEFUSED' : 'PLANT AT VAULT SITE [E]'}</div>`;
      }
    } else if (snapshot.scenario.id === 'king_of_vault' && ks) {
      const oPct = Math.round(ks.orderScore);
      const rPct = Math.round(ks.outlawScore);
      const hLbl =
        ks.holder === 'contested'
          ? 'CONTESTED'
          : ks.holder === 'order'
            ? 'ENFORCERS HOLD'
            : ks.holder === 'outlaw'
              ? 'RATS HOLD'
              : 'NEUTRAL';
      modeSig = `koth:${oPct}:${rPct}:${hLbl}`;
      modeWidgetHtml = `
        <div class="aaa-mode-widget">
          <div class="aaa-koth-bar">
            <span style="color:#60a5fa;">${oPct}%</span>
            <div class="aaa-koth-track">
              <div class="aaa-koth-order" style="width:${Math.min(100, oPct)}%"></div>
              <div class="aaa-koth-outlaw" style="width:${Math.min(100, rPct)}%"></div>
            </div>
            <span style="color:#f87171;">${rPct}%</span>
          </div>
          <span style="font-size:9.5px;color:#facc15;">${hLbl}</span>
        </div>`;
    }

    const sig = `${timeStr}|${orderAlive}/${orderUnits.length}|${outlawAlive}/${outlawUnits.length}|${alarm}|${objText}|${objCls}|${netState.isSpectator}|${modeSig}`;
    if (sig === this.lastScoreboardSig) return;
    this.lastScoreboardSig = sig;

    const orderPips = orderUnits
      .map((u) => `<span class="aaa-sb-pip order ${u.alive ? 'alive' : 'dead'}"></span>`)
      .join('');
    const outlawPips = outlawUnits
      .map((u) => `<span class="aaa-sb-pip outlaw ${u.alive ? 'alive' : 'dead'}"></span>`)
      .join('');

    this.scoreboardEl.innerHTML = `
      <div class="aaa-sb-bar">
        <div class="aaa-sb-team order">
          <span class="aaa-sb-emblem order">${getIconSvg('enforcerShield', 20)}</span>
          <div class="aaa-sb-pips">${orderPips}</div>
        </div>
        <div class="aaa-sb-timer ${alarm ? 'alarm' : ''}">${timeStr}</div>
        <div class="aaa-sb-team outlaw">
          <span class="aaa-sb-emblem outlaw">${getIconSvg('ratEmblem', 20)}</span>
          <div class="aaa-sb-pips">${outlawPips}</div>
        </div>
      </div>
      ${modeWidgetHtml || `<div class="aaa-sb-obj-pill ${objCls}">${objIcon} <span>${this.escapeHtml(objText)}</span></div>`}
    `;
  }

  private renderRoleBanner(snapshot: MatchSnapshot): void {
    const now = performance.now();
    if (snapshot.roundOver) {
      this.roleBannerEl.classList.add('hidden');
      return;
    }

    if ((snapshot.getawayTransitionTimer ?? 0) > 0.05) {
      const isInt = snapshot.chase.playerChaseRole === 'interceptor';
      this.roleBannerEl.className = 'aaa-role-banner getaway';
      this.roleBannerEl.innerHTML = `
        <div class="aaa-role-headline">GETAWAY INITIATED</div>
        <div class="aaa-role-sub">${isInt ? 'POLICE INTERCEPTOR — BUST THE GETAWAY CAR' : 'GETAWAY DRIVER — REACH THE ESCAPE TUNNEL'}</div>
      `;
      return;
    }

    const roleKey = `${snapshot.scenario.id}|${snapshot.mapSeed}|${snapshot.playerFaction}|${snapshot.teamSwapNonce ?? 0}`;
    if (roleKey !== this.lastRoleKey) {
      this.lastRoleKey = roleKey;
      this.roleBannerUntilMs = now + 2500;
      const headline =
        snapshot.playerRoleHeadline ||
        (snapshot.playerFaction === 'order' ? 'ENFORCERS — DEFEND THE VAULT' : 'RATS — STEAL VAULT BAG & ESCAPE');
      const sub = snapshot.playerRoleObjective || snapshot.scenario.name;
      this.roleBannerEl.className = `aaa-role-banner ${snapshot.playerFaction}`;
      this.roleBannerEl.innerHTML = `
        <div class="aaa-role-headline">${this.escapeHtml(headline)}</div>
        <div class="aaa-role-sub">${this.escapeHtml(sub)}</div>
      `;
    }

    if (now > this.roleBannerUntilMs) {
      this.roleBannerEl.classList.add('hidden');
    }
  }

  private renderPlanningBar(snapshot: MatchSnapshot): void {
    if (snapshot.phase !== 'planning' || snapshot.roundOver) {
      if (!this.planningBarEl.classList.contains('hidden')) {
        this.planningBarEl.classList.add('hidden');
        this.lastPlanningSig = '';
      }
      return;
    }
    this.planningBarEl.classList.remove('hidden');

    const secs = Math.max(0, Math.ceil(snapshot.planningTimer));
    const tStr = `00:${String(secs).padStart(2, '0')}`;
    const humans = snapshot.humanPlayerIds.length || 1;
    const readyCount = snapshot.readyPlayerIds.length;
    const amReady = snapshot.readyPlayerIds.includes(snapshot.commanderId);
    const reconActive = Boolean(snapshot.reconState?.active);
    const kb = this.settings.keybinds;
    const readyKey = formatKeyLabel(kb.readyUp);
    const reconKey = formatKeyLabel(kb.reconToggle);
    const sig = `${tStr}|${readyCount}/${humans}|${amReady}|${snapshot.playerFaction}|${reconActive}|${readyKey}|${reconKey}`;
    if (sig === this.lastPlanningSig) return;
    this.lastPlanningSig = sig;

    const reconLabel =
      snapshot.playerFaction === 'order'
        ? reconActive
          ? `EXIT CCTV [${reconKey}]`
          : `VIEW CCTV FEEDS [${reconKey}]`
        : reconActive
          ? `EXIT DRONE [${reconKey}]`
          : `LAUNCH RECON DRONE [${reconKey}]`;

    this.planningBarEl.innerHTML = `
      <div class="aaa-plan-top">
        <span class="aaa-plan-kicker">PLANNING PHASE</span>
        <span class="aaa-plan-timer">${tStr}</span>
        <span class="aaa-plan-ready-count">READY: ${readyCount} / ${humans}</span>
      </div>
      <div class="aaa-plan-actions">
        <button class="aaa-ready-btn ${amReady ? 'is-ready' : ''}" data-plan="ready" data-tooltip="Mark ready to start round immediately">
          ${amReady ? `✓ READY — WAITING [${readyKey}]` : `✓ READY UP [${readyKey}]`}
        </button>
        <button class="aaa-plan-team-btn ${reconActive ? 'order active' : ''}" data-plan="recon" data-tooltip="Scout enemies before the round starts">
          ${getIconSvg('radar', 12)} ${reconLabel}
        </button>
        <button class="aaa-plan-team-btn order ${snapshot.playerFaction === 'order' ? 'active' : ''}" data-plan-team="order">
          ${getIconSvg('enforcerShield', 12)} ENFORCERS
        </button>
        <button class="aaa-plan-team-btn outlaw ${snapshot.playerFaction === 'outlaw' ? 'active' : ''}" data-plan-team="outlaw">
          ${getIconSvg('ratEmblem', 12)} RATS
        </button>
        <button class="aaa-plan-team-btn" data-plan="keybinds" data-tooltip="Customize all keyboard controls">
          ${getIconSvg('keyboard', 12)} KEYBINDS
        </button>
      </div>
      <div class="aaa-plan-hint">Plan [${formatKeyLabel(kb.toggleView)}] • Recon [${reconKey}] • Buy [${formatKeyLabel(kb.buyMenu)}] • Ready up [${readyKey}] to breach!</div>
    `;

    this.planningBarEl.querySelector('[data-plan="ready"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onReadyUp(!amReady);
    });
    this.planningBarEl.querySelector('[data-plan="recon"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleRecon();
    });
    this.planningBarEl.querySelector('[data-plan="keybinds"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenKeybinds();
    });
    this.planningBarEl.querySelectorAll('[data-plan-team]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fac = (btn as HTMLElement).dataset.planTeam as Faction;
        if (fac === 'order' || fac === 'outlaw') {
          this.callbacks.onSwitchTeam(fac);
        }
      });
    });
  }

  private renderCountdown(snapshot: MatchSnapshot): void {
    const now = performance.now();
    if (this.lastCountdownPhase === 'planning' && snapshot.phase === 'live') {
      this.breachBurstUntilMs = now + 900;
      this.lastCountdownSec = 0;
      this.countdownEl.classList.remove('hidden');
      this.countdownEl.innerHTML = `
        <div class="aaa-cd-label">WEAPONS HOT</div>
        <div class="aaa-cd-num cd-go">BREACH!</div>
      `;
    }
    this.lastCountdownPhase = snapshot.phase;

    if (snapshot.roundOver) {
      this.countdownEl.classList.add('hidden');
      this.lastCountdownSec = -1;
      return;
    }

    if (snapshot.phase === 'planning' && snapshot.planningTimer <= 10 && snapshot.planningTimer > 0) {
      const sec = Math.ceil(snapshot.planningTimer);
      this.countdownEl.classList.remove('hidden');
      if (sec !== this.lastCountdownSec) {
        this.lastCountdownSec = sec;
        const cls = sec >= 6 ? 'cd-ice' : sec >= 4 ? 'cd-amber' : 'cd-red';
        this.countdownEl.innerHTML = `
          <div class="aaa-cd-label">BREACH IN</div>
          <div class="aaa-cd-num ${cls}">${sec}</div>
        `;
      }
      return;
    }

    if (now < this.breachBurstUntilMs) {
      this.countdownEl.classList.remove('hidden');
      return;
    }

    if (!this.countdownEl.classList.contains('hidden')) {
      this.countdownEl.classList.add('hidden');
      this.lastCountdownSec = -1;
    }
  }

  private renderReconOverlay(snapshot: MatchSnapshot): void {
    const rs = snapshot.reconState;
    if (!rs || !rs.active || snapshot.roundOver) {
      if (!this.reconOverlayEl.classList.contains('hidden')) {
        this.reconOverlayEl.classList.add('hidden');
        this.lastReconSig = '';
        this.reconStartMs = 0;
      }
      return;
    }
    this.reconOverlayEl.classList.remove('hidden');
    const now = performance.now();
    if (this.reconStartMs === 0) this.reconStartMs = now;
    const elapsedSec = (now - this.reconStartMs) / 1000;
    const batPct = Math.max(8, Math.round(100 - (elapsedSec / 60) * 100));
    const batColor = batPct > 50 ? '#22c55e' : batPct > 25 ? '#eab308' : '#ef4444';
    const altStr = (rs.dronePos?.y ?? 0.35).toFixed(1);
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const dist = cmd
      ? Math.hypot((rs.dronePos?.x ?? 0) - cmd.position.x, (rs.dronePos?.z ?? 0) - cmd.position.z)
      : 0;
    const sigPct = Math.max(68, Math.min(99, Math.round(99 - dist * 0.65)));

    const sig = `${rs.mode}|${rs.activeCamIdx}|${rs.taggedUnitIds.length}|${batPct}|${altStr}|${sigPct}`;
    if (sig === this.lastReconSig) return;
    this.lastReconSig = sig;

    const text =
      rs.mode === 'cctv'
        ? `LIVE CCTV FEED #${rs.activeCamIdx + 1} • [Q]/[E] CYCLE CAM • [V] EXIT • TAGGED: ${rs.taggedUnitIds.length}`
        : `FPV RECON DRONE • WASD + LMB/RMB • [V] EXIT • TAGGED: ${rs.taggedUnitIds.length}`;
    this.reconOverlayEl.innerHTML = `
      <div class="aaa-fpv-corner tl"></div>
      <div class="aaa-fpv-corner tr"></div>
      <div class="aaa-fpv-corner bl"></div>
      <div class="aaa-fpv-corner br"></div>
      <div class="aaa-recon-badge">${getIconSvg('radar', 13)} <span>${text}</span></div>
      <div class="aaa-fpv-tele">
        <span>BAT <span class="aaa-fpv-bat-bar"><span class="aaa-fpv-bat-fill" style="width:${batPct}%;background:${batColor};"></span></span> ${batPct}%</span>
        <span>ALT ${altStr}m</span>
        <span>SIG ${sigPct}%</span>
      </div>
    `;
  }

  private renderContextualControls(snapshot: MatchSnapshot, mode: CameraMode): void {
    // Keep live on-foot combat viewport ultra-clean: only show contextual strip during Planning, Recon, or Driving!
    if (
      snapshot.roundOver ||
      (snapshot.phase === 'live' && !snapshot.chase.active && !snapshot.reconState?.active) ||
      (mode === 'topdown' && !snapshot.chase.active && !snapshot.reconState?.active)
    ) {
      this.ctxControlsEl.classList.add('hidden');
      return;
    }
    this.ctxControlsEl.classList.remove('hidden');
    const rs = snapshot.reconState;
    const kb = this.settings.keybinds;
    let items: Array<[string, string]>;
    if (rs?.active && !snapshot.roundOver) {
      items =
        rs.mode === 'cctv'
          ? [
              [`${formatKeyLabel(kb.regroup)}/${formatKeyLabel(kb.interact)}`, 'Cycle Cam'],
              [formatKeyLabel(kb.reconToggle), 'Exit CCTV'],
              ...(snapshot.phase === 'planning' ? [[formatKeyLabel(kb.readyUp), 'Ready Up'] as [string, string]] : []),
            ]
          : [
              ['WASD', 'Fly Drone'],
              ['LMB/RMB', 'Up/Down'],
              [formatKeyLabel(kb.reconToggle), 'Exit Drone'],
              ...(snapshot.phase === 'planning' ? [[formatKeyLabel(kb.readyUp), 'Ready Up'] as [string, string]] : []),
            ];
    } else if (snapshot.phase === 'planning') {
      items = [
        [formatKeyLabel(kb.readyUp), 'Ready'],
        [formatKeyLabel(kb.toggleView), 'Plan'],
        [formatKeyLabel(kb.reconToggle), snapshot.playerFaction === 'order' ? 'CCTV' : 'Drone'],
        [formatKeyLabel(kb.buyMenu), 'Buy'],
        [formatKeyLabel(kb.voiceChannel), 'Voice'],
      ];
    } else if (snapshot.chase.active) {
      items = [
        [formatKeyLabel(kb.sprint), 'NOS'],
        [formatKeyLabel(kb.jumpVault), 'Drift'],
        [formatKeyLabel(kb.squadOrder), snapshot.chase.countermeasureLabel ?? 'Countermeasure'],
        [formatKeyLabel(kb.chaseCam), 'Cam'],
        [formatKeyLabel(kb.seatSwap), 'Gunner'],
      ];
    } else if (mode === 'topdown') {
      items = [
        ['LMB', 'Select'],
        ['RMB', 'Move/Stack'],
        [formatKeyLabel(kb.goCode), 'Go-Code'],
        [formatKeyLabel(kb.ping), 'Ping'],
        [formatKeyLabel(kb.toggleView), 'FPS'],
      ];
    } else {
      items = [
        ['RMB', 'Zoom'],
        [formatKeyLabel(kb.squadOrder), 'Hold Wheel'],
        [formatKeyLabel(kb.ping), 'Ping'],
        [formatKeyLabel(kb.smoke), 'Smoke'],
        [formatKeyLabel(kb.c4Breach), 'C4'],
        [formatKeyLabel(kb.flashlight), 'Light'],
      ];
    }

    const sig = items.map(([k, v]) => `${k}:${v}`).join('|');
    if (sig === this.lastCtxControlsSig) return;
    this.lastCtxControlsSig = sig;

    this.ctxControlsEl.innerHTML = items
      .map(
        ([k, v]) =>
          `<span class="aaa-ctx-item"><span class="aaa-keycap">${this.escapeHtml(k)}</span><span>${this.escapeHtml(v)}</span></span>`
      )
      .join('');
  }

  private renderFinalKillCam(snapshot: MatchSnapshot): void {
    const fk = snapshot.finalKillReplay;
    if (!fk || !fk.active) {
      if (!this.killCamEl.classList.contains('hidden')) {
        this.killCamEl.classList.add('hidden');
        this.lastKillCamSig = '';
      }
      return;
    }
    this.killCamEl.classList.remove('hidden');
    const secStr = fk.timer.toFixed(1);
    const sig = `${fk.shooterCallsign}|${fk.targetCallsign}|${fk.weaponName}|${secStr}`;
    if (sig === this.lastKillCamSig) return;
    this.lastKillCamSig = sig;

    this.killCamEl.innerHTML = `
      <div class="aaa-killcam-bar">
        <span class="aaa-killcam-kicker">★ FINAL KILL CAM</span>
        <span class="aaa-killcam-title">${this.escapeHtml(fk.shooterCallsign)} eliminated ${this.escapeHtml(fk.targetCallsign)} • ${this.escapeHtml(fk.weaponName)}${fk.headshot ? ' [HEADSHOT]' : ''}</span>
      </div>
      <div class="aaa-killcam-bar bottom">
        <span class="aaa-killcam-sub">${this.escapeHtml(fk.reason)} • MATCH SUMMARY IN ${secStr}s</span>
      </div>
    `;
  }

  private renderCaptainOrderBanner(snapshot: MatchSnapshot): void {
    const order = snapshot.captainOrders.find(
      (o) => o.targetUnitId === snapshot.commanderId && o.status === 'pending'
    );
    if (!order || snapshot.roundOver) {
      if (!this.captainOrderEl.classList.contains('hidden')) {
        this.captainOrderEl.classList.add('hidden');
        this.lastCaptainOrderSig = '';
      }
      return;
    }
    this.captainOrderEl.classList.remove('hidden');

    const sig = `${order.id}|${order.label}|${order.status}`;
    if (sig === this.lastCaptainOrderSig) return;
    this.lastCaptainOrderSig = sig;

    this.captainOrderEl.innerHTML = `
      <div class="aaa-cap-kicker">★ CAPTAIN ${this.escapeHtml(order.issuerCallsign)} ORDERS YOU</div>
      <div class="aaa-cap-body">${this.escapeHtml(order.label)}</div>
      <div class="aaa-cap-sub">Voluntary tactical suggestion — follow the 3D beacon or respond below.</div>
      <div class="aaa-cap-actions">
        <button class="re-btn emerald" data-cap-resp="roger" style="padding:4px 10px;">[Y] ROGER</button>
        <button class="re-btn" data-cap-resp="declined" style="padding:4px 10px;">[N] IGNORE</button>
      </div>
    `;

    this.captainOrderEl.querySelectorAll('[data-cap-resp]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const resp = (btn as HTMLElement).dataset.capResp as 'roger' | 'declined';
        this.callbacks.onCaptainOrderResponse(resp);
      });
    });
  }

  private renderMinimap(snapshot: MatchSnapshot): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const size = 148;
    const half = size / 2;
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const centerX = cmd ? cmd.position.x : 0;
    const centerZ = cmd ? cmd.position.z : 0;
    const scale = snapshot.chase.active ? 1.8 : 4.2;

    const toX = (wx: number) => half + (wx - centerX) * scale;
    const toY = (wz: number) => half + (wz - centerZ) * scale;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(7, 11, 22, 0.92)';
    ctx.fillRect(0, 0, size, size);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 24; i < size; i += 24) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }

    // Extraction Zone
    const ez = snapshot.extractionZone;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.8)';
    ctx.lineWidth = 1;
    const ex1 = toX(ez.minX);
    const ey1 = toY(ez.minZ);
    ctx.fillRect(ex1, ey1, (ez.maxX - ez.minX) * scale, (ez.maxZ - ez.minZ) * scale);
    ctx.strokeRect(ex1, ey1, (ez.maxX - ez.minX) * scale, (ez.maxZ - ez.minZ) * scale);

    // Colliders (walls & cover)
    const breachedSet = new Set(snapshot.breachedWallIds);
    for (const c of this.sim.map.colliders) {
      if (breachedSet.has(c.id)) continue;
      const x = toX(c.minX);
      const y = toY(c.minZ);
      const w = Math.max(1.5, (c.maxX - c.minX) * scale);
      const h = Math.max(1.5, (c.maxZ - c.minZ) * scale);
      if (x + w < 0 || x > size || y + h < 0 || y > size) continue;
      ctx.fillStyle =
        c.kind === 'soft_wall'
          ? 'rgba(148, 163, 184, 0.65)'
          : c.kind === 'cover'
            ? 'rgba(71, 85, 105, 0.7)'
            : 'rgba(203, 213, 225, 0.55)';
      ctx.fillRect(x, y, w, h);
    }

    // Orange breach doors (exterior & objective doors highlighted clearly!)
    for (const d of snapshot.doors) {
      if (d.isOpen || d.breached) continue;
      const dx = toX(d.centerPos.x);
      const dy = toY(d.centerPos.z);
      const isExt = d.isExterior;
      ctx.fillStyle = isExt ? '#fb923c' : '#f97316';
      const w = d.axis === 'horizontal' ? (isExt ? 8 : 6) : 3;
      const h = d.axis === 'vertical' ? (isExt ? 8 : 6) : 3;
      ctx.fillRect(dx - w / 2, dy - h / 2, w, h);
      if (isExt) {
        ctx.strokeStyle = '#fed7aa';
        ctx.lineWidth = 1;
        ctx.strokeRect(dx - w / 2, dy - h / 2, w, h);
      }
    }

    // Glowing dashed GPS Breadcrumb Line from player to active objective
    const primaryObj = this.getPrimaryObjectiveTarget(snapshot);
    if (primaryObj && cmd) {
      const px = toX(cmd.position.x);
      const py = toY(cmd.position.z);
      const tx = toX(primaryObj.x);
      const ty = toY(primaryObj.z);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle =
        primaryObj.color === 'gold'
          ? 'rgba(250, 204, 21, 0.85)'
          : primaryObj.color === 'red'
            ? 'rgba(248, 113, 113, 0.85)'
            : 'rgba(74, 222, 128, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = primaryObj.color === 'gold' ? '#facc15' : '#22c55e';
      ctx.beginPath();
      ctx.arc(tx, ty, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (!snapshot.objective.extracted && !snapshot.objective.carrierId) {
      const ox = toX(snapshot.objective.position.x);
      const oy = toY(snapshot.objective.position.z);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(ox, oy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Units (teammates, hostages/normies, visible/firing hostiles)
    const shooterIds = new Set(snapshot.recentProjectiles.map((p) => p.shooterId));
    for (const u of snapshot.units) {
      if (!u.alive) continue;
      const ux = toX(u.position.x);
      const uy = toY(u.position.z);
      if (ux < -6 || ux > size + 6 || uy < -6 || uy > size + 6) continue;

      if (u.id === snapshot.commanderId) {
        // Player facing cone
        const fx = -Math.sin(u.yaw);
        const fz = -Math.cos(u.yaw);
        const ang = Math.atan2(fz, fx);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.beginPath();
        ctx.moveTo(ux, uy);
        ctx.arc(ux, uy, 24, ang - 0.52, ang + 0.52);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(ux, uy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (u.faction === snapshot.playerFaction) {
        ctx.fillStyle = u.faction === 'order' ? '#3b82f6' : '#f97316';
        ctx.beginPath();
        ctx.arc(ux, uy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.role === 'hostage' || u.role === 'normie' || u.role === 'vip') {
        ctx.fillStyle = u.role === 'hostage' ? '#facc15' : 'rgba(234, 179, 8, 0.65)';
        ctx.beginPath();
        ctx.arc(ux, uy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Hostile: always show when firing, alerted/alarmed, or within close radar range
        const dx = u.position.x - centerX;
        const dz = u.position.z - centerZ;
        const close = dx * dx + dz * dz < 16 * 16;
        if (shooterIds.has(u.id) || close || snapshot.objective.alarmTriggered) {
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(ux, uy, 3.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    this.minimapLabelEl.textContent = snapshot.mapName.split('//')[1]?.trim() ?? snapshot.mapName;
  }

  private getPrimaryObjectiveTarget(snapshot: MatchSnapshot): {
    label: string;
    x: number;
    y: number;
    z: number;
    color: 'green' | 'gold' | 'cyan' | 'red';
    pulse: boolean;
  } | null {
    if (snapshot.roundOver) return null;
    if (snapshot.chase.active) {
      const hwy = snapshot.chase.escapeZone;
      return {
        label: 'ESCAPE TUNNEL',
        x: (hwy.minX + hwy.maxX) / 2,
        y: 3.4,
        z: hwy.maxZ,
        color: 'green',
        pulse: true,
      };
    }
    const ez = snapshot.extractionZone;
    const ezX = (ez.minX + ez.maxX) / 2;
    const ezZ = (ez.minZ + ez.maxZ) / 2;
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const refX = cmd?.position.x ?? 0;
    const refZ = cmd?.position.z ?? 0;

    if (snapshot.scenario.id === 'bomb_defusal' && snapshot.bombState) {
      const bs = snapshot.bombState;
      return {
        label: bs.planted
          ? snapshot.playerFaction === 'order'
            ? 'DEFUSE BOMB'
            : 'DEFEND BOMB'
          : 'BOMB SITE',
        x: bs.sitePos.x,
        y: 1.6,
        z: bs.sitePos.z,
        color: bs.planted ? 'red' : 'gold',
        pulse: bs.planted,
      };
    }

    if (snapshot.scenario.id === 'king_of_vault' && snapshot.kothState) {
      const ks = snapshot.kothState;
      return {
        label: 'VAULT ZONE',
        x: ks.zoneCenter.x,
        y: 1.8,
        z: ks.zoneCenter.z,
        color: ks.holder === 'contested' ? 'gold' : 'cyan',
        pulse: ks.holder === 'contested',
      };
    }

    if (snapshot.scenario.id === 'hostage_rescue') {
      if (snapshot.hostageStats.following > 0) {
        return { label: 'EXTRACTION', x: ezX, y: 1.9, z: ezZ, color: 'green', pulse: true };
      }
      let best: { x: number; z: number; d2: number } | null = null;
      for (const u of snapshot.units) {
        if (u.role === 'hostage' && u.alive && !u.hostageRescued) {
          const d2 = (u.position.x - refX) ** 2 + (u.position.z - refZ) ** 2;
          if (!best || d2 < best.d2) best = { x: u.position.x, z: u.position.z, d2 };
        }
      }
      if (best) {
        return { label: 'HOSTAGES', x: best.x, y: 1.9, z: best.z, color: 'gold', pulse: false };
      }
      return { label: 'EXTRACTION', x: ezX, y: 1.9, z: ezZ, color: 'green', pulse: true };
    }

    if (snapshot.scenario.id === 'tactical_raid') {
      let best: { x: number; z: number; d2: number } | null = null;
      for (const u of snapshot.units) {
        if (
          u.alive &&
          u.faction !== snapshot.playerFaction &&
          u.role !== 'normie' &&
          u.role !== 'vip' &&
          u.role !== 'hostage'
        ) {
          const d2 = (u.position.x - refX) ** 2 + (u.position.z - refZ) ** 2;
          if (!best || d2 < best.d2) best = { x: u.position.x, z: u.position.z, d2 };
        }
      }
      if (best) {
        return { label: 'ELIMINATE TARGET', x: best.x, y: 1.9, z: best.z, color: 'red', pulse: false };
      }
      return null;
    }

    if (snapshot.objective.carrierId) {
      return { label: 'EXTRACTION', x: ezX, y: 1.9, z: ezZ, color: 'green', pulse: true };
    }
    if (!snapshot.objective.extracted) {
      return {
        label: 'VAULT BAG',
        x: snapshot.objective.position.x,
        y: 1.4,
        z: snapshot.objective.position.z,
        color: 'green',
        pulse: false,
      };
    }
    return null;
  }

  private getSelectedSquadLabel(snapshot: MatchSnapshot): string {
    const sq =
      snapshot.squads.find((s) => s.memberIds.includes(snapshot.commanderId)) ??
      snapshot.squads[0];
    const mates = sq
      ? sq.memberIds
          .filter((id) => id !== snapshot.commanderId)
          .map((id) => snapshot.units.find((u) => u.id === id))
          .filter((u): u is NonNullable<typeof u> => Boolean(u))
      : [];
    const selectedAlive = mates.filter(
      (m) => m.alive && snapshot.selectedUnitIds.includes(m.id)
    );
    if (selectedAlive.length === 1) return selectedAlive[0].callsign;
    if (selectedAlive.length > 1 || snapshot.selectedUnitId === 'all') return 'ALL SQUAD';
    const firstAlive = mates.find((m) => m.alive);
    return firstAlive ? firstAlive.callsign : 'SQUAD';
  }

  private renderSquadRoster(snapshot: MatchSnapshot, mode: CameraMode): void {
    if (snapshot.chase.active || snapshot.roundOver) {
      this.squadRosterEl.classList.add('hidden');
      return;
    }
    const sq =
      snapshot.squads.find((s) => s.memberIds.includes(snapshot.commanderId)) ??
      snapshot.squads[0];
    const mates = sq
      ? sq.memberIds
          .filter((id) => id !== snapshot.commanderId)
          .map((id) => snapshot.units.find((u) => u.id === id))
          .filter((u): u is NonNullable<typeof u> => Boolean(u))
      : [];
    if (mates.length === 0) {
      this.squadRosterEl.classList.add('hidden');
      return;
    }
    this.squadRosterEl.classList.remove('hidden');

    const aliveMates = mates.filter((m) => m.alive);
    const allSelected =
      aliveMates.length > 0 &&
      (snapshot.selectedUnitId === 'all' ||
        aliveMates.every((m) => snapshot.selectedUnitIds.includes(m.id)));
    const stackedCount = snapshot.units.filter(
      (u) => u.alive && u.faction === snapshot.playerFaction && u.aiState === 'STACK_UP_DOOR'
    ).length;
    const selectedLabel = this.getSelectedSquadLabel(snapshot);
    const showMoveHint =
      mode === 'fps' && !snapshot.aimedDoorId && Boolean(snapshot.aimedPoint);
    const kb = this.settings.keybinds;

    const sig = `${mode}|${snapshot.selectedUnitId ?? ''}|${snapshot.selectedUnitIds.join(',')}|${stackedCount}|${showMoveHint}|${kb.squadOrder}|${kb.goCode}|${mates
      .map((m) => `${m.id}:${m.alive}:${Math.ceil(m.health)}:${m.aiState}:${Boolean(m.hasManualOrder)}`)
      .join('|')}`;
    if (sig === this.lastSquadRosterSig) return;
    this.lastSquadRosterSig = sig;

    const cardsHtml = mates
      .map((m, idx) => {
        const isSel = !allSelected && snapshot.selectedUnitIds.includes(m.id);
        let badgeText = 'READY';
        let badgeCls = 'ready';
        if (!m.alive) {
          badgeText = 'DOWN';
          badgeCls = 'down';
        } else if (m.aiState === 'STACK_UP_DOOR') {
          badgeText = 'STACKED';
          badgeCls = 'stacked';
        } else if (m.aiState === 'ENGAGE') {
          badgeText = 'ENGAGING';
          badgeCls = 'engaging';
        } else if (m.aiState === 'FOLLOW_WAYPOINT' || m.aiState === 'BREACH_CLEAR') {
          badgeText = 'MOVING';
          badgeCls = 'moving';
        } else if (m.hasManualOrder || m.aiState === 'HOLD_ANGLE') {
          badgeText = 'HOLDING';
          badgeCls = 'holding';
        }
        const hpPct = Math.max(0, Math.min(100, (m.health / Math.max(1, m.maxHealth)) * 100));
        const hpColor = hpPct > 60 ? '#22c55e' : hpPct > 30 ? '#eab308' : '#ef4444';
        return `
          <button class="aaa-sq-card ${isSel || allSelected ? 'selected' : ''} ${!m.alive ? 'dead' : ''}" data-sq-uid="${m.id}">
            <span class="aaa-keycap">${idx + 1}</span>
            <div class="aaa-sq-info">
              <div class="aaa-sq-top">
                <span class="aaa-sq-name">${this.escapeHtml(m.callsign)}</span>
                <span class="aaa-sq-state ${badgeCls}">${badgeText}</span>
              </div>
              <div class="aaa-sq-hp-track">
                <div class="aaa-sq-hp-fill" style="width:${hpPct.toFixed(0)}%;background:${hpColor};"></div>
              </div>
            </div>
          </button>`;
      })
      .join('');

    this.squadRosterEl.innerHTML = `
      ${
        stackedCount > 0
          ? `<button class="aaa-gocode-pill" data-sq-go="1">
              <span class="aaa-keycap">${formatKeyLabel(kb.goCode)}</span>
              <span>GO-CODE — BREACH (${stackedCount} STACKED)</span>
            </button>`
          : ''
      }
      <div class="aaa-squad-cards">${cardsHtml}</div>
      <div class="aaa-sq-footer">
        <button class="aaa-sq-all-btn ${allSelected ? 'selected' : ''}" data-sq-all="1">
          <span class="aaa-keycap">0</span> ALL
        </button>
        ${
          showMoveHint
            ? `<span class="aaa-sq-hint">[${formatKeyLabel(kb.squadOrder)}] MOVE ${this.escapeHtml(selectedLabel)}</span>`
            : `<span class="aaa-sq-hint">MMB: CYCLE • [${formatKeyLabel(kb.regroup)}] REGROUP</span>`
        }
      </div>
    `;

    this.squadRosterEl.querySelectorAll('[data-sq-uid]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const uid = (btn as HTMLElement).dataset.sqUid;
        if (uid) this.callbacks.onSelectUnits('unit', uid);
      });
    });
    this.squadRosterEl.querySelector('[data-sq-all]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSelectUnits('all');
    });
    this.squadRosterEl.querySelector('[data-sq-go]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onGoCode();
    });
  }

  private renderTopStrip(snapshot: MatchSnapshot, mode: CameraMode, netState: NetClientState): void {
    const mins = Math.floor(snapshot.roundTimeRemaining / 60);
    const secs = Math.floor(snapshot.roundTimeRemaining % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const roleLabel = netState.isSpectator
      ? 'SPECTATOR'
      : snapshot.playerFaction === 'order'
        ? 'ENFORCER'
        : 'RAT';
    const facClass = netState.isSpectator
      ? 'badge-calm'
      : snapshot.playerFaction === 'order'
        ? 'fac-order'
        : 'fac-outlaw';
    const alarmActive = snapshot.objective.alarmTriggered && !snapshot.objective.extracted;
    const getaway = snapshot.getawayEvent;

    const heatStr = alarmActive
      ? snapshot.objective.reinforcementsSpawned
        ? `HEAT ${snapshot.objective.heatLevel} • QRF ACTIVE`
        : `ALARM ON • QRF ${Math.ceil(snapshot.objective.reinforcementCountdown)}s`
      : snapshot.objective.extracted
        ? 'EXTRACTED'
        : 'HEAT 0 • STEALTH';

    // Never clobber topStripEl while the user is actively interacting with the 25-map dropdown
    const activeMapSelect = this.topStripEl.querySelector('#hud-map-select');
    if (activeMapSelect && document.activeElement === activeMapSelect) return;

    const ns = snapshot.normieStats;
    const hs = snapshot.hostageStats;
    const blackoutActive = snapshot.blackoutTimer > 0;
    const specCd = Math.ceil(snapshot.spectatorCooldown);
    const sig = `${mode}|${snapshot.scenario.id}|${timeStr}|${this.debugCollapsed}|${snapshot.mapSeed}|${roleLabel}|${snapshot.tournament.squadsPerFaction}|${heatStr}|${getaway?.triggered}|${netState.status}|${netState.roomName}|${netState.playerCount}|${netState.rttMs}|${netState.isSpectator}|${ns.alive}/${ns.total}/${ns.panicked}/${ns.escaped}/${ns.casualties}|${hs.rescued}/${hs.following}/${hs.alive}|${blackoutActive ? Math.ceil(snapshot.blackoutTimer) : 0}|${specCd}|${snapshot.playerCash}|${snapshot.doubleOrNothingStreak}`;
    if (sig === this.lastTopStripSig) return;
    this.lastTopStripSig = sig;
    const hasCatalogSeed = MAP_CATALOG.some((m) => m.seed === snapshot.mapSeed);

    this.topStripEl.innerHTML = `
      <div class="strip-header">
        <button class="strip-btn" data-act="menu">≡ MENU</button>
        <span class="mode-pill ${mode === 'topdown' ? 'mode-td' : 'mode-fps'}">${mode === 'topdown' ? 'TOP-DOWN PLAN' : 'FPS COMMANDER'}</span>
        <span class="scenario-title">${snapshot.scenario.name}</span>
        <span class="timer-pill">${timeStr}</span>
        <button class="strip-btn" data-act="mode">[TAB]</button>
        <button class="strip-btn" data-act="buy">[U] BUY $${snapshot.playerCash}</button>
        <button class="strip-btn" data-act="creator">[K] CREATOR</button>
        <button class="strip-btn" data-act="ranks">[L] RANKS</button>
        <button class="strip-btn" data-act="servers">[B] SERVERS</button>
        <button class="strip-btn" data-act="tourney">[T] QUEUE</button>
        <button class="strip-btn" data-act="guide">[?] GUIDE</button>
        <button class="strip-btn install-strip-btn" data-act="install">[INSTALL]</button>
        <button class="strip-btn" data-act="reset">[F5] RESET</button>
        <button class="strip-btn" data-act="collapse">${this.debugCollapsed ? '▼' : '▲'}</button>
      </div>
      ${
        this.debugCollapsed
          ? ''
          : `
      <div class="strip-body">
        <div class="tele-row">
          <span class="tele-key">NET</span>
          <span class="badge ${netState.status === 'connected' ? 'fac-order' : netState.status === 'error' ? 'fac-outlaw' : 'badge-calm'}">
            ${
              netState.status === 'connected'
                ? `${netState.roomName ?? 'ONLINE'} • ${netState.playerCount}P • ${netState.rttMs}ms${netState.isSpectator ? ' (SPEC)' : ''}`
                : netState.status === 'connecting'
                  ? 'CONNECTING...'
                  : netState.status === 'error'
                    ? 'HOST OFFLINE'
                    : 'SOLO LOCAL (60Hz)'
            }
          </span>
          <button class="mini-btn ${netState.status === 'connected' ? 'active' : ''}" data-act="servers">
            [B] BROWSER
          </button>
        </div>
        <div class="tele-row">
          <span class="tele-key">MAP</span>
          <select id="hud-map-select" class="sb-select" title="Jump to any of the ${MAP_CATALOG.length} CQB locations" style="padding:1px 4px;font-size:10px;max-width:205px;height:20px;">
            ${
              !hasCatalogSeed
                ? `<option value="${snapshot.mapSeed}" selected>CUSTOM #${snapshot.mapSeed} — ${snapshot.mapName}</option>`
                : ''
            }
            ${MAP_CATALOG.map(
              (m) =>
                `<option value="${m.seed}" ${m.seed === snapshot.mapSeed ? 'selected' : ''}>${m.code} ${m.name} (#${m.seed})</option>`
            ).join('')}
          </select>
          <button class="mini-btn" data-act="new-seed">[M] NEXT</button>
        </div>
        <div class="tele-row">
          <span class="tele-key">ROLE</span>
          <span class="badge ${facClass}">${roleLabel}</span>
          <button class="mini-btn" data-act="swap-fac">[P] SWAP</button>
          <span class="tele-key" style="margin-left:8px;">SCALE</span>
          <span class="tele-val">${snapshot.tournament.squadsPerFaction}v${snapshot.tournament.squadsPerFaction}</span>
          ${snapshot.doubleOrNothingStreak > 0 ? `<span class="badge badge-alarm">STREAK x${snapshot.doubleOrNothingStreak + 1}</span>` : ''}
        </div>
        <div class="tele-row">
          <span class="tele-key">NORMIES</span>
          <span class="badge tier-normie">ALIVE ${ns.alive}/${ns.total}${ns.panicked > 0 ? ` • PANIC ${ns.panicked}` : ''}${ns.escaped > 0 ? ` • ESC ${ns.escaped}` : ''}</span>
          ${ns.casualties > 0 ? `<span class="badge badge-alarm">CASUALTIES ${ns.casualties}</span>` : ''}
          ${blackoutActive ? `<span class="badge badge-alarm">BLACKOUT ${Math.ceil(snapshot.blackoutTimer)}s</span>` : ''}
        </div>
        ${
          snapshot.scenario.id === 'hostage_rescue'
            ? `<div class="tele-row">
                <span class="tele-key">HOSTAGES</span>
                <span class="badge fac-order">RESCUED ${hs.rescued}/${hs.total} • ESCORTING ${hs.following} • ALIVE ${hs.alive}</span>
              </div>`
            : ''
        }
        <div class="tele-row">
          <span class="tele-key">TACTICAL</span>
          <button class="mini-btn" data-act="spec-blackout" ${specCd > 0 ? 'disabled' : ''}>BLACKOUT 5s${specCd > 0 ? ` (${specCd}s)` : ''}</button>
          <button class="mini-btn" data-act="spec-door" ${specCd > 0 ? 'disabled' : ''}>POP DOOR</button>
        </div>
        <div class="tele-row">
          <span class="tele-key">HEAT</span>
          <span class="badge ${alarmActive ? 'badge-alarm' : 'badge-calm'}">${heatStr}</span>
        </div>
        <div class="tele-row">
          <span class="tele-key">GETAWAY</span>
          <span class="tele-val ${getaway?.triggered ? 'getaway-fired' : 'muted'}">
            ${
              getaway?.triggered
                ? `OnGetawayTriggered FIRED (${getaway.carrierCallsign} -> ${getaway.nextScenarioId ?? 'DONE'})`
                : 'STANDBY (Extract Bag in NE Bay)'
            }
          </span>
        </div>
      </div>`
      }
    `;

    this.topStripEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = (btn as HTMLButtonElement).dataset.act;
        if (act === 'menu') this.callbacks.onOpenMenu();
        else if (act === 'mode') this.callbacks.onToggleMode();
        else if (act === 'buy') this.callbacks.onToggleBuyMenu();
        else if (act === 'creator') this.callbacks.onToggleCreator();
        else if (act === 'ranks') this.callbacks.onToggleRanks();
        else if (act === 'guide') this.callbacks.onToggleGuide();
        else if (act === 'install') this.callbacks.onToggleInstall();
        else if (act === 'servers') this.callbacks.onToggleServerBrowser();
        else if (act === 'tourney') this.callbacks.onToggleTournament();
        else if (act === 'reset') this.callbacks.onResetRound();
        else if (act === 'collapse') {
          this.debugCollapsed = !this.debugCollapsed;
          this.lastTopStripSig = '';
        }
        else if (act === 'swap-fac') this.callbacks.onSwapFaction();
        else if (act === 'new-seed') this.callbacks.onCycleMapSeed();
        else if (act === 'spec-blackout') this.callbacks.onSpectatorPower('blackout');
        else if (act === 'spec-door') this.callbacks.onSpectatorPower('toggle_door');
      });
    });

    const mapSelectEl = this.topStripEl.querySelector('#hud-map-select') as HTMLSelectElement | null;
    if (mapSelectEl) {
      mapSelectEl.addEventListener('mousedown', (e) => e.stopPropagation());
      mapSelectEl.addEventListener('click', (e) => e.stopPropagation());
      mapSelectEl.addEventListener('change', (e) => {
        e.stopPropagation();
        const nextSeed = Number(mapSelectEl.value);
        mapSelectEl.blur();
        if (!Number.isNaN(nextSeed)) {
          this.lastTopStripSig = '';
          this.callbacks.onSetMapSeed(nextSeed);
        }
      });
    }
  }

  private renderFpsHud(snapshot: MatchSnapshot, pointerLocked: boolean): void {
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    if (!cmd) return;

    const adsBlend = Number.isFinite(snapshot.playerAdsBlend)
      ? (snapshot.playerAdsBlend as number)
      : (cmd.adsBlend ?? 0);
    const isSniperScoped = cmd.weaponId === 'sniper' && adsBlend > 0.55;

    // AWP Tactical Scope Overlay vs Dynamic Tactical Crosshair
    this.awpScopeEl.classList.toggle('hidden', !isSniperScoped);
    this.crosshairWrapEl.classList.toggle('hidden', isSniperScoped);

    if (!isSniperScoped) {
      const adsTighten = 1 - 0.65 * adsBlend;
      const gap = Math.max(2, Math.round((5 + cmd.spreadRad * 460) * adsTighten));
      const len = adsBlend > 0.25 ? 8 : 10;
      this.crossTop.style.transform = `translate(-50%, ${-(gap + len)}px)`;
      this.crossBot.style.transform = `translate(-50%, ${gap}px)`;
      this.crossLeft.style.transform = `translate(${-(gap + len)}px, -50%)`;
      this.crossRight.style.transform = `translate(${gap}px, -50%)`;
    }

    // Hit marker X (distinct armor / flesh / headshot / kill styling!)
    const hm = snapshot.playerHitMarker;
    const hitKind = snapshot.lastHitKind;
    this.hitMarkerEl.classList.toggle('active', hm.active);
    this.hitMarkerEl.classList.toggle('kill', hm.killed || hitKind === 'kill');
    this.hitMarkerEl.classList.toggle('headshot', !hm.killed && (hm.headshot || hitKind === 'head'));
    this.hitMarkerEl.classList.toggle('armor', !hm.killed && !hm.headshot && hitKind === 'armor');
    this.hitMarkerEl.classList.toggle('flesh', !hm.killed && !hm.headshot && hitKind === 'flesh');

    // Directional Red Damage Indicator Arc pointing toward lastDamageFrom
    const dmgAgeTicks = snapshot.tick - (snapshot.lastDamageTick ?? -9999);
    if (snapshot.lastDamageFrom && dmgAgeTicks >= 0 && dmgAgeTicks <= 48) {
      const dx = snapshot.lastDamageFrom.x - cmd.position.x;
      const dz = snapshot.lastDamageFrom.z - cmd.position.z;
      const fx = -Math.sin(cmd.yaw);
      const fz = -Math.cos(cmd.yaw);
      const rx = Math.cos(cmd.yaw);
      const rz = -Math.sin(cmd.yaw);
      const fwdDot = dx * fx + dz * fz;
      const rightDot = dx * rx + dz * rz;
      const angleDeg = (Math.atan2(rightDot, fwdDot) * 180) / Math.PI;
      const alpha = Math.max(0, 1 - dmgAgeTicks / 48);
      this.dmgArcEl.style.opacity = alpha.toFixed(2);
      this.dmgArcEl.style.transform = `translate(-50%, -50%) rotate(${angleDeg.toFixed(1)}deg)`;
    } else {
      this.dmgArcEl.style.opacity = '0';
    }

    this.lockHintEl.classList.toggle('hidden', pointerLocked || snapshot.roundOver);

    // Clean Center-Bottom Contextual Keycap Prompt (with 28m LOS Door-Stacking support!)
    const kbPrompt = this.settings.keybinds;
    let promptHtml = '';
    let promptSig = '';
    if (snapshot.aimedDoorId) {
      const selName = this.getSelectedSquadLabel(snapshot);
      const doorLbl = snapshot.aimedDoorLabel ?? 'DOOR';
      const canOpen = (snapshot.aimedDoorDist ?? 99) <= 2.6;
      promptSig = `door|${snapshot.aimedDoorId}|${selName}|${doorLbl}|${canOpen}|${kbPrompt.squadOrder}|${kbPrompt.interact}`;
      promptHtml = `<span class="aaa-keycap">${formatKeyLabel(kbPrompt.squadOrder)}</span><span>STACK ${this.escapeHtml(selName)} → ${this.escapeHtml(doorLbl)}</span>${
        canOpen
          ? `<span style="opacity:0.45;">•</span><span class="aaa-keycap">${formatKeyLabel(kbPrompt.interact)}</span><span>OPEN</span>`
          : ''
      }`;
    } else if (snapshot.contextualPrompt) {
      promptSig = `ctx|${snapshot.contextualPrompt}`;
      const m = snapshot.contextualPrompt.match(/^\[([^\]]+)\]\s*(.*)$/);
      promptHtml = m
        ? `<span class="aaa-keycap">${this.escapeHtml(m[1])}</span><span>${this.escapeHtml(m[2])}</span>`
        : `<span>${this.escapeHtml(snapshot.contextualPrompt)}</span>`;
    }

    if (promptSig) {
      if (promptSig !== this.lastPromptStr) {
        this.lastPromptStr = promptSig;
        this.promptEl.innerHTML = promptHtml;
      }
      this.promptEl.classList.remove('hidden');
    } else {
      this.lastPromptStr = '';
      this.promptEl.classList.add('hidden');
    }

    // Visual Bottom-Left Vitals Card (10-segment HP bar, Armor bar, Stance SVG, Cash)
    const hpNum = Math.ceil(cmd.health);
    const armorNum = Math.ceil(cmd.armor);
    const armorPct = Math.max(0, Math.min(100, (cmd.armor / Math.max(1, cmd.maxArmor)) * 100));
    const stanceKey =
      cmd.stance === 'sliding'
        ? 'stanceSlide'
        : cmd.stance === 'crouching'
          ? 'stanceCrouch'
          : 'stanceStand';
    const vitSig = `${hpNum}|${armorNum}|${stanceKey}|${snapshot.playerCash}`;
    if (vitSig !== this.lastVitalsHudSig) {
      this.lastVitalsHudSig = vitSig;
      this.hpValEl.textContent = `${hpNum}`;
      const filledSegs = Math.ceil((Math.max(0, cmd.health) / Math.max(1, cmd.maxHealth)) * 10);
      const segCls = hpNum > 60 ? 'filled-ok' : hpNum > 30 ? 'filled-warn' : 'filled-low';
      let segHtml = '';
      for (let i = 0; i < 10; i++) {
        segHtml += `<div class="aaa-seg-cell ${i < filledSegs ? segCls : ''}"></div>`;
      }
      this.hpSegsEl.innerHTML = segHtml;
      this.armorFillEl.style.width = `${armorPct.toFixed(0)}%`;
      this.armorValEl.textContent = `${armorNum}`;
      this.cashValEl.textContent = `$${snapshot.playerCash.toLocaleString()}`;
      this.stanceIconEl.innerHTML = getIconSvg(stanceKey, 16);
      this.stanceIconEl.title = cmd.stance.toUpperCase();
    }

    const leanVal = snapshot.playerLean ?? 0;
    if (Math.abs(leanVal) > 0.15) {
      this.leanEl.textContent = leanVal < 0 ? '◀ L' : 'R ▶';
      this.leanEl.classList.remove('hidden');
    } else {
      this.leanEl.classList.add('hidden');
    }

    if (adsBlend > 0.25) {
      this.adsEl.textContent = isSniperScoped ? '3.4x' : 'ADS';
      this.adsEl.classList.remove('hidden');
    } else {
      this.adsEl.classList.add('hidden');
    }

    const adr = snapshot.playerAdrenalineTimer ?? 0;
    if (adr > 0.05) {
      this.adrenalineEl.textContent = `⚡ ADRENALINE (${adr.toFixed(1)}s) — 2x RELOAD & SPEED ⚡`;
      this.adrenalineEl.classList.remove('hidden');
    } else {
      this.adrenalineEl.classList.add('hidden');
    }

    this.bagBadgeEl.classList.toggle('hidden', !cmd.carryingObjective);

    // Visual Bottom-Right Weapon Silhouette, Giant Ammo, Bullet Pips & Gear Slots
    const kb = this.settings.keybinds;
    const c4Count = snapshot.playerC4 ?? 0;
    const wepSig = `${cmd.weaponId}|${cmd.ammo}|${cmd.reserveAmmo}|${cmd.magSize}|${cmd.flashbangs}|${snapshot.playerSmokes}|${c4Count}|${kb.flashbang}|${kb.smoke}|${kb.buyMenu}`;
    if (wepSig !== this.lastWeaponHudSig) {
      this.lastWeaponHudSig = wepSig;
      const isLow = cmd.ammo <= Math.max(2, Math.floor(cmd.magSize * 0.2));
      this.weaponSilEl.innerHTML = getWeaponSilhouetteSvg(cmd.weaponId, 114, 36);
      this.weaponSilEl.title = getWeapon(cmd.weaponId).name;
      this.ammoValEl.textContent = `${cmd.ammo}`;
      this.ammoValEl.classList.toggle('low', isLow);
      this.ammoResEl.textContent = `${cmd.reserveAmmo}`;

      const pipCount = Math.min(20, Math.max(5, cmd.magSize));
      const filledPips = Math.ceil((cmd.ammo / Math.max(1, cmd.magSize)) * pipCount);
      let pipHtml = '';
      for (let i = 0; i < pipCount; i++) {
        pipHtml += `<span class="aaa-bullet-pip ${i < filledPips ? (isLow ? 'loaded low' : 'loaded') : ''}"></span>`;
      }
      this.bulletPipsEl.innerHTML = pipHtml;

      this.gearRowEl.innerHTML = `
        <span class="aaa-gear-slot ${cmd.flashbangs === 0 ? 'empty' : ''}" title="Flashbang">
          ${getIconSvg('flashbang', 13)}
          <span class="aaa-keycap">${formatKeyLabel(kb.flashbang)}</span>
          <span>${cmd.flashbangs}</span>
        </span>
        <span class="aaa-gear-slot ${snapshot.playerSmokes === 0 ? 'empty' : ''}" title="Smoke Grenade">
          ${getIconSvg('smokeGrenade', 13)}
          <span class="aaa-keycap">${formatKeyLabel(kb.smoke)}</span>
          <span>${snapshot.playerSmokes}</span>
        </span>
        <span class="aaa-gear-slot ${c4Count === 0 ? 'empty' : ''}" title="C4 Breach Charge [${formatKeyLabel(kb.c4Breach)}]">
          ${getIconSvg('c4', 13)}
          <span class="aaa-keycap">${formatKeyLabel(kb.c4Breach)}</span>
          <span>${c4Count}</span>
        </span>
        <span class="aaa-gear-slot" title="Buy Menu">
          <span class="aaa-keycap">${formatKeyLabel(kb.buyMenu)}</span>
          <span>SHOP</span>
        </span>
      `;
    }

    if (cmd.reloading) {
      this.reloadBarEl.classList.remove('hidden');
      const pct = Math.min(100, ((cmd.reloadDuration - cmd.reloadTimer) / cmd.reloadDuration) * 100);
      this.reloadFillEl.style.width = `${pct}%`;
    } else {
      this.reloadBarEl.classList.add('hidden');
    }
  }

  private renderTopDownBar(snapshot: MatchSnapshot): void {
    const sq = snapshot.squads[0];
    const mates = sq
      ? sq.memberIds
          .filter((id) => id !== snapshot.commanderId)
          .map((id) => snapshot.units.find((u) => u.id === id))
          .filter((u): u is NonNullable<typeof u> => Boolean(u))
      : [];

    const allSelected =
      mates.length > 0 && mates.every((m) => snapshot.selectedUnitIds.includes(m.id));
    const stackedCount = snapshot.units.filter(
      (u) => u.alive && u.faction === snapshot.playerFaction && u.aiState === 'STACK_UP_DOOR'
    ).length;
    const goReady = stackedCount > 0 || sq?.goCodePending;
    const tdSig = `${snapshot.selectedUnitIds.join(',')}|${stackedCount}|${Boolean(goReady)}|${snapshot.goCodePulseTimer > 0}|${mates.map((m) => `${m.id}:${m.alive}:${m.aiState}`).join('|')}`;
    if (tdSig === this.lastTopDownBarSig) return;
    this.lastTopDownBarSig = tdSig;

    this.topDownBarEl.innerHTML = `
      <div class="td-section">
        ${mates
          .map(
            (m, i) => `
          <button class="td-btn ${!allSelected && snapshot.selectedUnitIds.includes(m.id) ? 'selected' : ''} ${!m.alive ? 'dead' : ''}" data-sel-uid="${m.id}">
            [${i + 1}] ${m.callsign} <span class="ai-chip">${m.alive ? m.aiState.replace('_', ' ') : 'KIA'}</span>
          </button>`
          )
          .join('')}
        <button class="td-btn ${allSelected ? 'selected' : ''}" data-sel="all">[0] ALL SQUAD</button>
      </div>
      <div class="td-section">
        <button class="td-btn go-btn ${goReady ? 'go-armed' : ''} ${snapshot.goCodePulseTimer > 0 ? 'go-fired' : ''}" data-cmd="gocode">
          [G] GO-CODE ${stackedCount > 0 ? `(${stackedCount} STACKED)` : ''}
        </button>
        <button class="td-btn" data-cmd="rehearse">[H] GHOST REHEARSE</button>
        <button class="td-btn" data-cmd="regroup">[Q] REGROUP</button>
        <button class="td-btn" data-cmd="clear">[C] CLEAR PATH</button>
      </div>
      <div class="td-hint">
        LMB: Select Unit &nbsp;|&nbsp; RMB Floor: Move &nbsp;|&nbsp; RMB Orange Door: Stack Up &nbsp;|&nbsp; Shift+RMB: Chain Path &nbsp;|&nbsp; WASD/Wheel: Pan/Zoom &nbsp;|&nbsp; TAB: FPS
      </div>
    `;

    this.topDownBarEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const el = btn as HTMLButtonElement;
        if (el.dataset.selUid) this.callbacks.onSelectUnits('unit', el.dataset.selUid);
        else if (el.dataset.sel === 'all') this.callbacks.onSelectUnits('all');
        else if (el.dataset.sel === 'mate1') this.callbacks.onSelectUnits('mate1');
        else if (el.dataset.sel === 'mate2') this.callbacks.onSelectUnits('mate2');
        else if (el.dataset.cmd === 'gocode') this.callbacks.onGoCode();
        else if (el.dataset.cmd === 'rehearse') this.callbacks.onGhostRehearsal();
        else if (el.dataset.cmd === 'regroup') this.callbacks.onRegroup();
        else if (el.dataset.cmd === 'clear') this.callbacks.onClearPaths();
      });
    });
  }

  private renderWorldLabels(
    snapshot: MatchSnapshot,
    mode: CameraMode,
    camera: THREE.Camera,
    w: number,
    h: number
  ): void {
    const fragments: string[] = [];

    const project = (x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } => {
      this.tempVec.set(x, y, z).project(camera);
      const visible = this.tempVec.z >= -1 && this.tempVec.z <= 1;
      return {
        sx: (this.tempVec.x * 0.5 + 0.5) * w,
        sy: (-this.tempVec.y * 0.5 + 0.5) * h,
        visible,
      };
    };

    // Room blueprint labels & numbered waypoint badges in Top-Down mode
    if (mode === 'topdown') {
      for (const room of this.sim.map.roomLabels) {
        const p = project(room.x, 0.1, room.z);
        if (!p.visible) continue;
        fragments.push(
          `<div class="room-label" style="left:${p.sx.toFixed(1)}px;top:${p.sy.toFixed(1)}px">${room.name}</div>`
        );
      }

      // Extraction Bay & Highway Escape Zone tags
      const ez = snapshot.extractionZone;
      const ezP = project((ez.minX + ez.maxX) / 2, 0.2, (ez.minZ + ez.maxZ) / 2);
      if (ezP.visible) {
        fragments.push(
          `<div class="extract-label" style="left:${ezP.sx.toFixed(1)}px;top:${ezP.sy.toFixed(1)}px">EXTRACTION BAY</div>`
        );
      }

      const hwy = snapshot.chase.escapeZone;
      const hwyP = project((hwy.minX + hwy.maxX) / 2, 0.3, (hwy.minZ + hwy.maxZ) / 2);
      if (hwyP.visible) {
        fragments.push(
          `<div class="extract-label" style="left:${hwyP.sx.toFixed(1)}px;top:${hwyP.sy.toFixed(1)}px">HIGHWAY ESCAPE EXIT</div>`
        );
      }

      // Clickable callsign tags for all living friendly units (and VIP) + waypoint node numbers
      for (const u of snapshot.units) {
        if (!u.alive) continue;
        const isFriendly = u.faction === snapshot.playerFaction;
        const isSelected = snapshot.selectedUnitIds.includes(u.id);
        const p = project(u.position.x, 2.05, u.position.z);
        if (p.visible) {
          const cls =
            u.faction === 'order'
              ? 'tag-order'
              : u.faction === 'outlaw'
                ? 'tag-outlaw'
                : 'tag-vip';
          const traitStr = u.aiTrait !== 'STANDARD' ? `•${u.aiTrait}` : '';
          const skillTag =
            !u.isPlayerControlled && u.role !== 'vip' && u.role !== 'normie'
              ? `[${u.aiSkillTier}${traitStr}]`
              : '';
          const stateStr = u.blindedTimer > 0
            ? 'BLINDED!'
            : u.isPlayerControlled
              ? 'CMDR'
              : u.aiState === 'STACK_UP_DOOR'
                ? 'STACKED [G]'
                : u.aiState === 'BREACH_CLEAR'
                  ? 'BREACH'
                  : u.aiState === 'PROTECT_CARRIER'
                    ? 'PROTECT'
                    : u.aiState === 'CARRY_OBJECTIVE'
                      ? 'CARRIER'
                      : u.aiState === 'ENGAGE'
                        ? 'ENGAGE'
                        : '';
          fragments.push(
            `<button class="callsign-tag ${cls} ${isSelected ? 'selected' : ''}" data-uid="${u.id}" style="left:${p.sx.toFixed(1)}px;top:${p.sy.toFixed(1)}px">
              ${u.callsign} ${skillTag}${stateStr ? ` <em>${stateStr}</em>` : ''}
              <span class="mini-hp"><i style="width:${Math.max(0, u.health)}%"></i></span>
            </button>`
          );
        }

        if (isFriendly && !u.isPlayerControlled) {
          for (let wi = 0; wi < u.waypoints.length; wi++) {
            const wp = u.waypoints[wi];
            const wpP = project(wp.x, 0.25, wp.z);
            if (!wpP.visible) continue;
            const icon = wp.kind === 'stack_door' ? '◇' : `${wi + 1}`;
            fragments.push(
              `<div class="wp-badge ${wp.kind === 'stack_door' ? 'wp-breach' : ''}" style="left:${wpP.sx.toFixed(1)}px;top:${wpP.sy.toFixed(1)}px">${icon}</div>`
            );
          }
        }
      }
    }

    // 3D-Projected Floating Objective Waypoint Marker (clamps cleanly to screen edges with directional chevron!)
    const renderWaypointMarker = (wp: {
      label: string;
      x: number;
      y: number;
      z: number;
      color: 'green' | 'gold' | 'cyan' | 'red';
      pulse: boolean;
    }): void => {
      const refUnit = snapshot.chase.active
        ? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van')
        : snapshot.units.find((u) => u.id === snapshot.commanderId);
      const rx = refUnit ? refUnit.position.x : 0;
      const rz = refUnit ? refUnit.position.z : 0;
      const distM = Math.round(Math.hypot(wp.x - rx, wp.z - rz));

      this.tempVec.set(wp.x, wp.y, wp.z).project(camera);
      const behind = this.tempVec.z > 1;
      let sx = (this.tempVec.x * 0.5 + 0.5) * w;
      let sy = (-this.tempVec.y * 0.5 + 0.5) * h;

      if (behind) {
        sx = w - sx;
        sy = h - 72;
      }

      const padX = 56;
      const padTop = 74;
      const padBot = 92;
      const offScreen =
        behind || sx < padX || sx > w - padX || sy < padTop || sy > h - padBot;
      const cx = Math.max(padX, Math.min(w - padX, sx));
      const cy = Math.max(padTop, Math.min(h - padBot, sy));

      let chevron = '';
      if (offScreen) {
        if (cx <= padX + 2) chevron = '◀ ';
        else if (cx >= w - padX - 2) chevron = ' ▶';
        else if (cy <= padTop + 2) chevron = '▲ ';
        else chevron = '▼ ';
      }

      const text =
        chevron === ' ▶'
          ? `${wp.label} • ${distM}m${chevron}`
          : `${chevron}${wp.label} • ${distM}m`;

      fragments.push(
        `<div class="aaa-obj-waypoint ${wp.color} ${wp.pulse ? 'pulse' : ''}" style="left:${cx.toFixed(1)}px;top:${cy.toFixed(1)}px">
          <div class="aaa-obj-diamond"></div>
          <div class="aaa-obj-wp-label">${this.escapeHtml(text)}</div>
        </div>`
      );
    };

    const primaryWp = this.getPrimaryObjectiveTarget(snapshot);
    if (primaryWp) {
      renderWaypointMarker(primaryWp);
    }

    // In Hot Pursuit, also project a PASS GAP marker on the nearest upcoming Heat 3+ roadblock!
    if (snapshot.chase.active && snapshot.chase.roadblocks && snapshot.chase.roadblocks.length > 0) {
      const van = snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van');
      if (van) {
        let nearestRb: { x: number; z: number; dist: number } | null = null;
        for (const rb of snapshot.chase.roadblocks) {
          if (!rb.active) continue;
          const distAhead = van.position.z - rb.z;
          if (distAhead > 4 && distAhead < 170) {
            if (!nearestRb || distAhead < nearestRb.dist) {
              nearestRb = {
                x: (rb.gapMinX + rb.gapMaxX) / 2,
                z: rb.z,
                dist: distAhead,
              };
            }
          }
        }
        if (nearestRb) {
          renderWaypointMarker({
            label: 'PASS GAP',
            x: nearestRb.x,
            y: 1.6,
            z: nearestRb.z,
            color: 'cyan',
            pulse: true,
          });
        }
      }
    }

    // Floating 3D Tactical Ping Labels (ENEMY / BREACH / WATCH)
    if (snapshot.pings && snapshot.pings.length > 0) {
      for (const ping of snapshot.pings) {
        const p = project(ping.position.x, ping.position.y + 0.85, ping.position.z);
        if (!p.visible) continue;
        const lbl =
          ping.kind === 'enemy'
            ? `⚠ ENEMY • ${ping.issuerCallsign}`
            : ping.kind === 'breach'
              ? `⚡ BREACH • ${ping.issuerCallsign}`
              : `◎ WATCH • ${ping.issuerCallsign}`;
        fragments.push(
          `<div class="aaa-ping-tag ${ping.kind}" style="left:${p.sx.toFixed(1)}px;top:${p.sy.toFixed(1)}px">${this.escapeHtml(lbl)}</div>`
        );
      }
    }

    // Floating damage numbers in BOTH modes
    for (const dmg of snapshot.recentDamage) {
      const age = snapshot.timeSeconds - dmg.timestamp;
      const p = project(dmg.position.x, dmg.position.y + age * 0.9, dmg.position.z);
      if (!p.visible) continue;
      const alpha = Math.max(0, 1 - age / 0.85);
      fragments.push(
        `<div class="dmg-tag ${dmg.headshot ? 'dmg-hs' : ''} ${dmg.killed ? 'dmg-kill' : ''}" style="left:${p.sx.toFixed(1)}px;top:${p.sy.toFixed(1)}px;opacity:${alpha.toFixed(2)}">
          ${dmg.headshot ? 'HS ' : ''}-${dmg.amount}
        </div>`
      );
    }

    this.worldLabelsEl.innerHTML = fragments.join('');

    if (mode === 'topdown') {
      this.worldLabelsEl.querySelectorAll('.callsign-tag').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const uid = (btn as HTMLElement).dataset.uid;
          if (uid) this.callbacks.onSelectUnits('unit', uid);
        });
      });
    }
  }

  private renderKillFeed(snapshot: MatchSnapshot): void {
    const recentCallouts = getRecentRadioCallouts()
      .filter((c) => snapshot.tick >= c.tick && snapshot.tick - c.tick <= 360)
      .slice(-3);

    const kfSig = `${snapshot.killFeed.map((k) => `${k.killerCallsign}:${k.victimCallsign}:${k.headshot}`).join('|')}##${recentCallouts.map((c) => c.id).join(',')}`;
    if (kfSig === this.lastKillFeedSig) return;
    this.lastKillFeedSig = kfSig;

    if (snapshot.killFeed.length === 0 && recentCallouts.length === 0) {
      this.killFeedEl.innerHTML = '';
      return;
    }

    const killsHtml = snapshot.killFeed
      .map(
        (k) => `
      <div class="kf-item">
        <span class="${k.killerFaction === 'order' ? 'c-order' : 'c-outlaw'}">${this.escapeHtml(k.killerCallsign)}</span>
        <span class="kf-icon">${k.headshot ? '[HS ✕]' : '[✕]'}</span>
        <span class="${k.victimFaction === 'order' ? 'c-order' : k.victimFaction === 'outlaw' ? 'c-outlaw' : 'c-vip'}">${this.escapeHtml(k.victimCallsign)}</span>
      </div>`
      )
      .join('');

    const calloutsHtml = recentCallouts
      .map(
        (c) => `
      <div class="kf-item kf-callout">
        <span class="kf-radio-tag">RADIO</span>
        <span class="${c.faction === 'order' ? 'c-order' : 'c-outlaw'}">${this.escapeHtml(c.callsign)}</span>
        <span>"${this.escapeHtml(c.text)}"</span>
      </div>`
      )
      .join('');

    this.killFeedEl.innerHTML = killsHtml + calloutsHtml;
  }

  private renderChaseHud(
    snapshot: MatchSnapshot,
    chaseCamMode: 'cockpit' | 'chase' = 'cockpit'
  ): void {
    if (!snapshot.chase.active || snapshot.roundOver) {
      this.chaseBannerEl.classList.add('hidden');
      this.nfsSpeedoEl.classList.add('hidden');
      return;
    }
    this.chaseBannerEl.classList.remove('hidden');
    this.nfsSpeedoEl.classList.remove('hidden');
    const van = snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van');
    const playerVeh =
      snapshot.chase.vehicles.find((v) => v.id === snapshot.chase.playerVehicleId) ?? van;
    const isInterceptor = snapshot.chase.playerChaseRole === 'interceptor';
    const speedKmh = playerVeh ? Math.round(Math.abs(playerVeh.speed) * 3.6) : 0;
    const myHpPct = playerVeh ? Math.max(0, Math.round((playerVeh.health / playerVeh.maxHealth) * 100)) : 0;
    const vanHpPct = van ? Math.max(0, Math.round((van.health / van.maxHealth) * 100)) : 0;
    const activeInterceptors = snapshot.chase.vehicles.filter(
      (v) => v.kind === 'interceptor' && v.alive
    ).length;
    const heatStars = '★'.repeat(snapshot.chase.heatLevel) + '☆'.repeat(Math.max(0, 5 - snapshot.chase.heatLevel));
    const actName = snapshot.chase.actName ?? snapshot.chase.sequenceBeat.replace('_', ' ');
    const comboScore = Math.round(snapshot.chase.comboScore ?? 0);
    const comboMult = snapshot.chase.comboMult ?? 1;
    const comboLabel = snapshot.chase.comboLabel ?? 'COMBO';
    const comboCash = Math.round(snapshot.chase.comboCashBonus ?? 0);
    const showChopperAlert = Boolean(snapshot.chase.chopperWarning || snapshot.chase.chopper?.active);
    const showRoadblockAlert = Boolean(snapshot.chase.roadblockWarning);
    const airtime = playerVeh?.airtime ?? 0;
    const slipPct = Math.round((snapshot.chase.slipstreamCharge ?? 0) * 100);
    const cmCd = Math.ceil(snapshot.chase.countermeasureCooldown ?? 0);
    const cmLabel = snapshot.chase.countermeasureLabel ?? (isInterceptor ? 'EMP PULSE' : 'SMOKE SCREEN');

    this.chaseBannerEl.innerHTML = `
      ${snapshot.chase.eventToast ? `<div class="pursuit-toast">${snapshot.chase.eventToast}</div>` : ''}
      <div class="chase-row">
        <span class="chase-role-pill ${isInterceptor ? 'interceptor' : 'getaway'}">
          ${isInterceptor ? 'POLICE INTERCEPTOR' : 'GETAWAY DRIVER'}
        </span>
        <span class="badge badge-alarm">HEAT ${snapshot.chase.heatLevel} ${heatStars}</span>
        ${
          !isInterceptor
            ? `<span class="chase-pill ${snapshot.chase.seat === 'driver' ? 'seat-drv' : 'seat-gun'}">
                [V] ${snapshot.chase.seat.toUpperCase()}
              </span>`
            : ''
        }
        <span class="chase-cm-pill ${cmCd > 0 ? 'cooling' : ''}">[F] ${this.escapeHtml(cmLabel)}${cmCd > 0 ? ` (${cmCd}s)` : ''}</span>
        <span class="chase-stat">[C] ${chaseCamMode === 'cockpit' ? 'COCKPIT' : 'CHASE CAM'}</span>
        <span class="chase-stat">${isInterceptor ? `TARGET HP ${vanHpPct}%` : `ARMOR ${myHpPct}%`}</span>
        <span class="chase-stat">${isInterceptor ? `CRUISERS: ${activeInterceptors}` : `PURSUERS: ${activeInterceptors}`}</span>
        <span class="chase-stat accent">EXIT: ${Math.round(snapshot.chase.distanceToEscape)}m</span>
      </div>
      ${
        showRoadblockAlert || showChopperAlert || airtime > 0.12
          ? `<div class="chase-alerts-row">
              ${showRoadblockAlert ? `<span class="chase-alert-pill">⚠ ROADBLOCK &amp; SPIKES AHEAD!</span>` : ''}
              ${showChopperAlert ? `<span class="chase-alert-pill chopper">🚁 POLICE CHOPPER SPOTLIGHT</span>` : ''}
              ${airtime > 0.12 ? `<span class="chase-alert-pill chopper">🚀 BIG AIR ${airtime.toFixed(1)}s</span>` : ''}
            </div>`
          : ''
      }
      ${
        slipPct > 5
          ? `<div class="busted-wrap" style="color:#38bdf8;">
              <span>SLIPSTREAM DRAFT (${slipPct}%)</span>
              <div class="busted-bar"><div class="busted-fill" style="width:${slipPct}%;background:#38bdf8;"></div></div>
            </div>`
          : ''
      }
      ${
        comboScore > 0
          ? `<div class="chase-combo-strip">
              <span>${this.escapeHtml(comboLabel)}</span>
              <strong>${comboScore} PTS</strong>
              <span class="chase-combo-mult">x${comboMult}</span>
              ${comboCash > 0 ? `<span style="color:#4ade80;">+$${comboCash}</span>` : ''}
            </div>`
          : ''
      }
      <div class="busted-wrap" style="color:#4ade80;">
        <span>ACT: ${this.escapeHtml(actName)} — HIGHWAY ESCAPE (${Math.round(snapshot.chase.progressPercent)}%)</span>
        <div class="busted-bar"><div class="busted-fill" style="width:${snapshot.chase.progressPercent.toFixed(1)}%;background:#22c55e;"></div></div>
      </div>
      ${
        snapshot.chase.empLockProgress > 2
          ? `<div class="busted-wrap" style="color:#38bdf8;">
              <span>EMP LOCK-ON WARNING (${Math.round(snapshot.chase.empLockProgress)}%) — HIT [SHIFT] NOS!</span>
              <div class="busted-bar"><div class="busted-fill" style="width:${snapshot.chase.empLockProgress.toFixed(1)}%;background:#38bdf8;"></div></div>
            </div>`
          : ''
      }
      ${
        snapshot.chase.bustedProgress > 1 || isInterceptor
          ? `<div class="busted-wrap">
              <span>${isInterceptor ? `BUST TARGET METER (${Math.round(snapshot.chase.bustedProgress)}%)` : `BUSTED WARNING (${Math.round(snapshot.chase.bustedProgress)}%)`}</span>
              <div class="busted-bar"><div class="busted-fill" style="width:${snapshot.chase.bustedProgress.toFixed(1)}%"></div></div>
            </div>`
          : ''
      }
    `;

    // Pursuit Speedometer / Gear / RPM / NOS Boost Card
    if (playerVeh) {
      this.nfsSpeedoEl.innerHTML = `
        <div class="pursuit-spd-top">
          <div class="pursuit-kmh">${speedKmh}<span>KM/H</span></div>
          <div class="pursuit-gear">G${playerVeh.gear}</div>
        </div>
        <div class="pursuit-bar-label">RPM ${playerVeh.drifting ? '<strong style="color:#facc15;">• DRIFTING!</strong>' : ''}</div>
        <div class="busted-bar"><div class="busted-fill" style="width:${Math.round(playerVeh.rpm * 100)}%;background:${playerVeh.rpm > 0.85 ? '#ef4444' : '#facc15'};"></div></div>
        <div class="pursuit-bar-label" style="margin-top:6px;color:#38bdf8;">[SHIFT] NOS ${Math.round(playerVeh.nitro)}% ${playerVeh.boosting ? '⚡ BOOST!' : ''}</div>
        <div class="busted-bar"><div class="busted-fill" style="width:${Math.round(playerVeh.nitro)}%;background:#38bdf8;"></div></div>
      `;
    }
  }

  private renderBuyMenu(snapshot: MatchSnapshot): void {
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const atts = snapshot.playerAttachments ?? { suppressor: false, extendedMag: false, flashlight: false };
    const unlockedAtts = snapshot.unlockedAttachments ?? [];
    const sig = `${snapshot.playerCash}|${cmd?.weaponId}|${cmd?.armor}|${cmd?.flashbangs}|${snapshot.playerSmokes}|${snapshot.playerC4 ?? 0}|${snapshot.playerDrones ?? 0}|${snapshot.ownedWeapons.join(',')}|${snapshot.activePerkLabel ?? ''}|${atts.suppressor}:${atts.extendedMag}:${atts.flashlight}|${unlockedAtts.join(',')}`;
    if (sig === this.lastBuyMenuSig) return;
    this.lastBuyMenuSig = sig;
    const perkLabel = snapshot.activePerkLabel ?? 'CLEAN RECORD';
    const perkDesc = snapshot.activePerkDesc ?? '';
    const perkCls = snapshot.bountyActive
      ? 'bounty'
      : perkLabel.includes('COMMAND')
        ? 'command'
        : perkLabel.includes('INFAMY')
          ? 'infamy'
          : '';
    const perkIcon = snapshot.bountyActive
      ? '⚠ '
      : perkLabel.includes('COMMAND')
        ? '★ '
        : perkLabel.includes('INFAMY')
          ? '☠ '
          : '';

    this.buyMenuEl.innerHTML = `
      <div class="tourney-panel" style="width:820px;">
        <div class="tourney-header">
          <div>
            <div class="tourney-kicker">TACTICAL ARMORY &amp; LOADOUT ECONOMY (8 WEAPONS)</div>
            <h2 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span>BUY MENU — CASH: <span style="color:#4ade80;">$${snapshot.playerCash}</span></span>
              <span class="aaa-perk-chip ${perkCls}" title="${this.escapeHtml(perkDesc)}">${perkIcon}${this.escapeHtml(perkLabel)}</span>
            </h2>
            ${perkDesc ? `<div style="font-size:10px;color:#94a3b8;margin-top:2px;">${this.escapeHtml(perkDesc)}</div>` : ''}
          </div>
          <button class="re-btn" data-buy-close>CLOSE [U]</button>
        </div>

        <div class="buy-grid">
          ${WEAPON_LIST.map((w) => {
            const owned = snapshot.ownedWeapons.includes(w.id);
            const equipped = cmd?.weaponId === w.id;
            const canAfford = owned || snapshot.playerCash >= w.price;
            return `
            <button class="buy-card ${equipped ? 'equipped' : ''} ${!canAfford ? 'locked' : ''}" data-buy-weapon="${w.id}">
              <div class="bc-top">
                <span class="bc-cat">${w.category}</span>
                <span class="bc-price">${equipped ? 'EQUIPPED' : owned ? 'OWNED' : `$${w.price}`}</span>
              </div>
              <div style="margin:3px 0;color:#e2e8f0;opacity:0.9;">${getWeaponSilhouetteSvg(w.id, 96, 30)}</div>
              <div class="bc-name">${w.name}</div>
              <div class="bc-desc">${w.description}</div>
              <div class="bc-stats">DMG: ${w.bodyDamage}/${w.headDamage} • MAG: ${w.magSize}${w.pellets > 1 ? ` (${w.pellets}x)` : ''}</div>
            </button>`;
          }).join('')}
        </div>

        <div class="buy-gear-row" style="flex-wrap:wrap;">
          <button class="re-btn primary" data-buy-gear="armor" data-tooltip="Absorbs 45% of body damage">BUY KEVLAR (+50 AP) — $650 (${cmd ? Math.ceil(cmd.armor) : 0})</button>
          <button class="re-btn emerald" data-buy-gear="flashbang" data-tooltip="Blinds nearby enemies for 2.4s">BUY FLASH x2 — $300 (${cmd?.flashbangs ?? 0}/4)</button>
          <button class="re-btn" data-buy-gear="smoke" data-tooltip="Volumetric smoke cloud blocking AI &amp; camera sightlines">BUY SMOKE x2 — $250 (${snapshot.playerSmokes}/4)</button>
          <button class="re-btn" data-buy-gear="c4" data-tooltip="1.4s blast charge shattering doors/walls &amp; stunning far side" style="border-color:#f97316;color:#fed7aa;">BUY C4 CHARGE [4] — $350 (${snapshot.playerC4 ?? 0}/2)</button>
          <button class="re-btn" data-buy-gear="drone" data-tooltip="Deployable live Recon Drone — fly with WASD + LMB/RMB up/down" style="border-color:#38bdf8;color:#bae6fd;">BUY RECON DRONE [${formatKeyLabel(this.settings.keybinds.reconToggle)}] — $400 (${snapshot.playerDrones ?? 0}/1)</button>
        </div>

        <div class="aaa-att-row">
          <span class="aaa-att-label">ATTACHMENTS:</span>
          <button class="aaa-att-btn ${atts.suppressor ? 'active' : ''}" data-buy-att="suppressor" data-tooltip="60% quieter shots &amp; tighter recoil ($200 unlock, free toggle)">
            ${atts.suppressor ? '✓ ' : ''}SUPPRESSOR ${unlockedAtts.includes('suppressor') ? (atts.suppressor ? '[ON]' : '[OFF]') : '($200)'}
          </button>
          <button class="aaa-att-btn ${atts.extendedMag ? 'active' : ''}" data-buy-att="extendedMag" data-tooltip="+40% magazine &amp; reserve ammo capacity ($200 unlock, free toggle)">
            ${atts.extendedMag ? '✓ ' : ''}EXTENDED MAG ${unlockedAtts.includes('extendedMag') ? (atts.extendedMag ? '[ON]' : '[OFF]') : '($200)'}
          </button>
          <button class="aaa-att-btn ${atts.flashlight ? 'active' : ''}" data-buy-att="flashlight" data-tooltip="3D tactical barrel spotlight for dark rooms — quick toggle [N]">
            ${atts.flashlight ? '✓ ' : ''}FLASHLIGHT [N] ${unlockedAtts.includes('flashlight') ? (atts.flashlight ? '[ON]' : '[OFF]') : '($200)'}
          </button>
        </div>
        <div class="t-log" style="margin-top:10px;">
          EARN CASH: Kill +$300 (+$150 HS) • Vault Bag +$500 • Takedown +$400 • Near Miss +$100 • Secure Normie +$250 • Camera/Laser +$150 • Round Win +$1,500 • Fine for shooting Normies -$500
        </div>
      </div>
    `;

    this.buyMenuEl.querySelector('[data-buy-close]')?.addEventListener('click', () => {
      this.callbacks.onToggleBuyMenu();
    });
    this.buyMenuEl.querySelectorAll('[data-buy-weapon]').forEach((el) =>
      el.addEventListener('click', () => {
        const wid = (el as HTMLElement).dataset.buyWeapon as WeaponId;
        this.callbacks.onBuyWeapon(wid);
        this.lastBuyMenuSig = '';
      })
    );
    this.buyMenuEl.querySelectorAll('[data-buy-gear]').forEach((el) =>
      el.addEventListener('click', () => {
        const g = (el as HTMLElement).dataset.buyGear as 'armor' | 'flashbang' | 'smoke' | 'c4' | 'drone';
        this.callbacks.onBuyGear(g);
        this.lastBuyMenuSig = '';
      })
    );
    this.buyMenuEl.querySelectorAll('[data-buy-att]').forEach((el) =>
      el.addEventListener('click', () => {
        const a = (el as HTMLElement).dataset.buyAtt as AttachmentKind;
        this.callbacks.onToggleAttachment(a);
        this.lastBuyMenuSig = '';
      })
    );
  }

  private renderRoundEnd(snapshot: MatchSnapshot): void {
    if (!snapshot.roundOver || snapshot.finalKillReplay?.active) {
      this.roundEndEl.classList.add('hidden');
      this.lastRoundOverSig = '';
      return;
    }

    const sig = `${snapshot.winnerFaction}|${snapshot.winReason}|${snapshot.getawayEvent?.triggered}|${snapshot.roundSummary?.mvpName}|${snapshot.roundSummary?.cashEarned}`;
    if (sig === this.lastRoundOverSig) return;
    this.lastRoundOverSig = sig;
    this.roundEndEl.classList.remove('hidden');

    const winCls = snapshot.winnerFaction === 'order' ? 'c-order' : 'c-outlaw';
    const winLabel =
      snapshot.winnerFaction === 'order'
        ? 'ENFORCERS'
        : snapshot.winnerFaction === 'outlaw'
          ? 'RATS'
          : 'DRAW';
    const gw = snapshot.getawayEvent;
    const rs = snapshot.roundSummary;

    this.roundEndEl.innerHTML = `
      <div class="round-end-card">
        <div class="re-kicker">ROUND COMPLETE — MATCH SUMMARY</div>
        <h2 class="${winCls}">${winLabel} VICTORY</h2>
        <p class="re-reason">${this.escapeHtml(rs?.reason ?? snapshot.winReason)}</p>
        ${
          rs
            ? `<div class="re-summary-grid">
                <div class="re-stat-box">
                  <div class="re-stat-label">ROUND MVP</div>
                  <div class="re-stat-val">
                    ${this.escapeHtml(rs.mvpName)} <span style="font-size:11px;color:#94a3b8;">(${rs.mvpKills}K)</span>
                    ${rs.clutch ? '<span class="re-clutch-pill">CLUTCH!</span>' : ''}
                  </div>
                </div>
                <div class="re-stat-box">
                  <div class="re-stat-label">TOP DAMAGE</div>
                  <div class="re-stat-val">${rs.topDamage} <span style="font-size:11px;color:#94a3b8;">(${this.escapeHtml(rs.topDamageName)})</span></div>
                </div>
                <div class="re-stat-box">
                  <div class="re-stat-label">HEADSHOT ACCURACY</div>
                  <div class="re-stat-val" style="color:#facc15;">${rs.headshotPct}%</div>
                </div>
                <div class="re-stat-box">
                  <div class="re-stat-label">CASH EARNED</div>
                  <div class="re-stat-val" style="color:#4ade80;">+$${rs.cashEarned}</div>
                </div>
              </div>`
            : ''
        }
        ${
          gw?.triggered
            ? `<div class="re-getaway-box">
                <strong>OnGetawayTriggered() PAYLOAD:</strong><br/>
                Carrier: ${gw.carrierCallsign} | Survivors: ${gw.survivors.join(', ')} | Heat: ${gw.heatLevel} | Time: ${gw.roundElapsedSeconds}s
              </div>`
            : ''
        }
        <div class="re-actions">
          ${
            snapshot.winnerFaction === snapshot.playerFaction
              ? `<button class="re-btn emerald" data-re="double-nothing">DOUBLE OR NOTHING → NEXT LOCATION (x${snapshot.doubleOrNothingStreak + 2} STAKES)</button>`
              : ''
          }
          <button class="re-btn primary" data-re="next-queue">NEXT ROUND / QUEUE</button>
          ${
            gw?.nextScenarioId
              ? `<button class="re-btn emerald" data-re="hot-pursuit">CHAIN → M2 HOT PURSUIT</button>`
              : ''
          }
          <button class="re-btn" data-re="reset">INSTANT REPLAY [F5]</button>
          <button class="re-btn" data-re="menu">MAIN MENU [ESC]</button>
        </div>
      </div>
    `;

    this.roundEndEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = (btn as HTMLButtonElement).dataset.re;
        if (act === 'reset') {
          this.callbacks.onResetRound();
        } else if (act === 'double-nothing') {
          this.callbacks.onDoubleOrNothing();
        } else if (act === 'hot-pursuit') {
          this.callbacks.onLaunchScenario('hot_pursuit');
        } else if (act === 'menu') {
          this.callbacks.onOpenMenu();
        } else if (act === 'next-queue') {
          this.callbacks.onCompleteRound();
          this.callbacks.onToggleTournament();
        }
      });
    });
  }

  private renderTournamentOverlay(snapshot: MatchSnapshot): void {
    const t = snapshot.tournament;
    const sc = getScenario(t.activeScenarioId);
    const sig = JSON.stringify({
      phase: t.phase,
      round: t.roundNumber,
      cycle: t.cycleNumber,
      sc: t.activeScenarioId,
      spf: t.squadsPerFaction,
      q: t.waitingQueue,
      played: t.playedThisCycle,
      last: t.lastRoundPlayers,
      cd: Math.ceil(t.voteCountdown),
      hv: t.humanVote,
      votes: t.voteOptions.map((o) => o.votes),
      log: t.rotationLog[0],
    });
    if (sig === this.lastTournamentSig) return;
    this.lastTournamentSig = sig;

    const findPlayer = (id: string) => t.connectedPlayers.find((p) => p.id === id);

    this.tournamentEl.innerHTML = `
      <div class="tourney-panel">
        <div class="tourney-header">
          <div>
            <div class="tourney-kicker">SERVER-READY LOBBY ROTATION & TOURNAMENT QUEUE</div>
            <h2>CYCLE ${t.cycleNumber} • ROUND ${t.roundNumber} — <span class="accent">${t.phase.replace(/_/g, ' ')}</span></h2>
          </div>
          <button class="re-btn" data-tact="close">CLOSE [T]</button>
        </div>

        <div class="tourney-grid">
          <div class="t-card">
            <div class="t-card-title">ACTIVE MATCH ROSTER (${t.squadsPerFaction}v${t.squadsPerFaction} DYNAMIC SCALE)</div>
            <div class="scale-controls">
              <span>Squads / Faction (${sc.minSquadsPerFaction}..${sc.maxSquadsPerFaction}):</span>
              ${[1, 2, 3, 4, 5, 6]
                .map(
                  (n) => `
                <button class="mini-btn ${t.squadsPerFaction === n ? 'active' : ''}" data-scale="${n}" ${
                  n < sc.minSquadsPerFaction || n > sc.maxSquadsPerFaction ? 'disabled' : ''
                }>${n}v${n}</button>`
                )
                .join('')}
            </div>
            <div class="roster-list">
              ${t.activeRoster
                .map(
                  (s) => `
                <div class="roster-slot ${s.faction === 'order' ? 'slot-order' : 'slot-outlaw'}">
                  <span class="slot-sq">${s.squadName} (${s.faction === 'order' ? 'ENFORCERS' : 'RATS'})</span>
                  <span class="slot-player ${s.isAI ? 'slot-ai' : ''}">${s.playerName}</span>
                </div>`
                )
                .join('')}
            </div>
          </div>

          <div class="t-card">
            <div class="t-card-title">
              FIFO WAITING QUEUE (${t.playedThisCycle.length}/${t.connectedPlayers.length} PLAYED CYCLE)
            </div>
            <div class="queue-list">
              ${t.waitingQueue
                .map((pid, idx) => {
                  const p = findPlayer(pid);
                  if (!p) return '';
                  const playedLast = t.lastRoundPlayers.includes(pid);
                  const playedCycle = t.playedThisCycle.includes(pid);
                  return `
                  <div class="queue-item">
                    <span class="q-pos">#${idx + 1}</span>
                    <span class="q-name ${p.isHuman ? 'accent' : ''}">${p.name}</span>
                    <span class="q-tags">
                      ${playedLast ? '<em class="q-lock">LAST ROUND (NO B2B)</em>' : '<em class="q-elig">ELIGIBLE</em>'}
                      ${playedCycle ? '<em class="q-done">PLAYED</em>' : ''}
                    </span>
                  </div>`;
                })
                .join('')}
            </div>
            <div class="queue-actions">
              <button class="mini-btn" data-tact="add-p">+ ADD PLAYER</button>
              <button class="mini-btn" data-tact="rem-p">- REMOVE PLAYER</button>
              <button class="mini-btn active" data-tact="sim-round">SIMULATE ROUND END → ROTATE</button>
              <button class="mini-btn" data-tact="force-vote">START MODE VOTE (15s)</button>
            </div>
          </div>
        </div>

        ${
          t.phase === 'TOURNAMENT_VOTE'
            ? `
        <div class="vote-section">
          <div class="vote-header">
            <span>TOURNAMENT MODE VOTE — EVERYONE PLAYED CYCLE ${t.cycleNumber}!</span>
            <span class="vote-timer">${Math.ceil(t.voteCountdown)}s</span>
          </div>
          <div class="vote-cards">
            ${t.voteOptions
              .map(
                (opt) => `
              <button class="vote-card ${t.humanVote === opt.scenarioId ? 'voted' : ''}" data-vote="${opt.scenarioId}">
                <div class="vc-name">${opt.name}</div>
                <div class="vc-sub">${opt.subtitle}</div>
                <div class="vc-meta">Scale: ${opt.squadsPerFaction}v${opt.squadsPerFaction} &nbsp;•&nbsp; Votes: <strong>${opt.votes}</strong></div>
              </button>`
              )
              .join('')}
          </div>
          <div style="margin-top:10px;display:flex;justify-content:flex-end;">
            <button class="re-btn primary" data-tact="finalize-vote">LOCK VOTE & LAUNCH WINNER NOW</button>
          </div>
        </div>`
            : `
        <div class="scenario-quick-row">
          <span class="tele-key">QUICK LAUNCH SCENARIO:</span>
          <button class="mini-btn ${t.activeScenarioId === 'heist_extract' ? 'active' : ''}" data-launch="heist_extract">HEIST</button>
          <button class="mini-btn ${t.activeScenarioId === 'bomb_defusal' ? 'active' : ''}" data-launch="bomb_defusal">BOMB DEFUSAL</button>
          <button class="mini-btn ${t.activeScenarioId === 'king_of_vault' ? 'active' : ''}" data-launch="king_of_vault">KING OF VAULT</button>
          <button class="mini-btn ${t.activeScenarioId === 'hostage_rescue' ? 'active' : ''}" data-launch="hostage_rescue">HOSTAGE</button>
          <button class="mini-btn ${t.activeScenarioId === 'hot_pursuit' ? 'active' : ''}" data-launch="hot_pursuit">HOT PURSUIT</button>
          <button class="mini-btn ${t.activeScenarioId === 'convoy_ambush' ? 'active' : ''}" data-launch="convoy_ambush">CONVOY</button>
          <button class="mini-btn ${t.activeScenarioId === 'tactical_raid' ? 'active' : ''}" data-launch="tactical_raid">RAID</button>
          <button class="mini-btn ${t.activeScenarioId === 'vip_escort' ? 'active' : ''}" data-launch="vip_escort">VIP</button>
          <button class="re-btn primary" style="margin-left:auto;" data-tact="apply-play">APPLY ROSTER & PLAY ROUND</button>
        </div>`
        }

        <div class="t-log">
          ${t.rotationLog.map((line) => `<div>› ${line}</div>`).join('')}
        </div>
      </div>
    `;

    this.tournamentEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const el = btn as HTMLButtonElement;
        if (el.dataset.tact === 'close') {
          this.callbacks.onToggleTournament();
        } else if (el.dataset.tact === 'add-p') {
          this.sim.tournament.addSimulatedPlayer();
        } else if (el.dataset.tact === 'rem-p') {
          this.sim.tournament.removeLastSimulatedPlayer();
        } else if (el.dataset.tact === 'sim-round') {
          this.callbacks.onCompleteRound();
        } else if (el.dataset.tact === 'force-vote') {
          this.sim.tournament.startTournamentVote();
        } else if (el.dataset.tact === 'finalize-vote') {
          const winner = this.sim.tournament.finalizeVote();
          this.callbacks.onLaunchScenario(winner);
          this.callbacks.onToggleTournament();
        } else if (el.dataset.tact === 'apply-play') {
          this.sim.tournament.startActiveMatch();
          this.callbacks.onResetRound();
          this.callbacks.onToggleTournament();
        } else if (el.dataset.scale) {
          this.sim.tournament.setSquadsPerFaction(Number(el.dataset.scale));
        } else if (el.dataset.vote) {
          this.callbacks.onTournamentVote(el.dataset.vote as ScenarioId);
        } else if (el.dataset.launch) {
          this.callbacks.onLaunchScenario(el.dataset.launch as ScenarioId);
          this.callbacks.onToggleTournament();
        }
        this.lastTournamentSig = '';
      });
    });
  }

  /**
   * Dedicated Server Browser & Host Panel.
   * Lists every active authoritative room on the host with live player/spectator counts,
   * scenario mode, modular map seed, ping, sorting/filtering, 1-click Join, and Host New Server.
   */
  private renderServerBrowser(net: NetClientState): void {
    // Never clobber DOM while user is typing in Server Browser search or host address inputs
    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.id === 'sb-search' || activeEl.id === 'sb-host-addr')
    ) {
      return;
    }

    const sig = JSON.stringify({
      tab: this.browserTab,
      f: this.browserFilterMode,
      sort: this.browserSort,
      sel: this.browserSelectedRoomId,
      st: net.status,
      rid: net.roomId,
      err: net.lastError,
      fetch: net.fetchingServers,
      host: net.hostAddress,
      rtt: net.rttMs,
      inv: this.inviteCopiedText,
      rooms: net.availableServers.map((r) => [
        r.id,
        r.name,
        r.scenarioId,
        r.mapSeed,
        r.totalConnected,
        r.activePlayers,
        r.spectators,
        r.chaseActive,
      ]),
    });
    if (sig === this.lastBrowserSig) return;
    this.lastBrowserSig = sig;

    const totalPlayers = net.availableServers.reduce((sum, r) => sum + r.totalConnected, 0);
    let filtered: ServerListing[] = net.availableServers.filter((r) => {
      if (this.browserFilterMode !== 'all' && r.scenarioId !== this.browserFilterMode) return false;
      if (this.browserSearch.trim()) {
        const q = this.browserSearch.trim().toLowerCase();
        if (
          !r.name.toLowerCase().includes(q) &&
          !r.mapName.toLowerCase().includes(q) &&
          !r.scenarioName.toLowerCase().includes(q) &&
          !r.hostName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    filtered = [...filtered].sort((a, b) => {
      if (this.browserSort === 'name') return a.name.localeCompare(b.name);
      if (this.browserSort === 'mode') return a.scenarioName.localeCompare(b.scenarioName);
      return b.totalConnected - a.totalConnected || Number(b.isOfficial) - Number(a.isOfficial);
    });

    if (!this.browserSelectedRoomId && filtered.length > 0) {
      this.browserSelectedRoomId = filtered[0].id;
    }

    const pingMs = net.rttMs || 2;
    const pingCls = pingMs < 45 ? 'ping-good' : pingMs < 110 ? 'ping-mid' : 'ping-bad';

    this.serverBrowserEl.innerHTML = `
      <div class="sb-window">
        <div class="sb-titlebar">
          <div class="sb-title">
            <span class="sb-dot"></span>
            TARGET ACQUISITION // SERVER BROWSER &amp; DEDICATED HOST
          </div>
          <button class="sb-close" data-sb="close">✕ CLOSE [B]</button>
        </div>

        <div class="sb-tabs">
          <button class="sb-tab ${this.browserTab === 'servers' ? 'active' : ''}" data-sb-tab="servers">
            INTERNET / ACTIVE SERVERS (${net.availableServers.length})
          </button>
          <button class="sb-tab ${this.browserTab === 'host' ? 'active' : ''}" data-sb-tab="host">
            + HOST NEW SERVER
          </button>
          <div class="sb-host-bar">
            <label>MASTER HOST:</label>
            <input class="sb-input sb-host-input" id="sb-host-addr" value="${net.hostAddress}" />
            <button class="mini-btn" data-sb="refresh">${net.fetchingServers ? 'SCANNING...' : 'REFRESH'}</button>
          </div>
        </div>

        ${
          net.lastError
            ? `<div class="sb-error">${net.lastError}</div>`
            : ''
        }

        ${
          this.browserTab === 'servers'
            ? `
          <div class="sb-filters">
            <input class="sb-input" id="sb-search" placeholder="Filter by server name, host, or map seed..." value="${this.browserSearch}" />
            <select class="sb-select" id="sb-mode-filter">
              <option value="all" ${this.browserFilterMode === 'all' ? 'selected' : ''}>ALL MODES</option>
              <option value="heist_extract" ${this.browserFilterMode === 'heist_extract' ? 'selected' : ''}>HEIST &amp; EXTRACT</option>
              <option value="bomb_defusal" ${this.browserFilterMode === 'bomb_defusal' ? 'selected' : ''}>BOMB DEFUSAL</option>
              <option value="king_of_vault" ${this.browserFilterMode === 'king_of_vault' ? 'selected' : ''}>KING OF THE VAULT</option>
              <option value="hostage_rescue" ${this.browserFilterMode === 'hostage_rescue' ? 'selected' : ''}>HOSTAGE RESCUE</option>
              <option value="hot_pursuit" ${this.browserFilterMode === 'hot_pursuit' ? 'selected' : ''}>HOT PURSUIT</option>
              <option value="convoy_ambush" ${this.browserFilterMode === 'convoy_ambush' ? 'selected' : ''}>CONVOY AMBUSH</option>
              <option value="tactical_raid" ${this.browserFilterMode === 'tactical_raid' ? 'selected' : ''}>TACTICAL RAID</option>
              <option value="vip_escort" ${this.browserFilterMode === 'vip_escort' ? 'selected' : ''}>VIP ESCORT</option>
            </select>
            <span class="sb-summary" id="sb-count-summary">${filtered.length} Active Servers &nbsp;•&nbsp; ${totalPlayers} Online</span>
          </div>

          <div class="sb-table-wrap">
            <table class="sb-table">
              <thead>
                <tr>
                  <th style="width:34px;">TAG</th>
                  <th class="sortable" data-sort="name">SERVER NAME ${this.browserSort === 'name' ? '▾' : ''}</th>
                  <th class="sortable" data-sort="mode">MODE ${this.browserSort === 'mode' ? '▾' : ''}</th>
                  <th>MAP / SEED</th>
                  <th>SCALE</th>
                  <th class="sortable" data-sort="players">PLAYERS ${this.browserSort === 'players' ? '▾' : ''}</th>
                  <th>STATUS</th>
                  <th>PING</th>
                  <th style="width:82px;">ACTION</th>
                </tr>
              </thead>
              <tbody id="sb-server-tbody">
                ${
                  filtered.length === 0
                    ? `<tr><td colspan="9">
                        <div class="sb-empty-card">
                          <div class="sb-empty-icon">${getIconSvg('servers', 24)}</div>
                          <div class="sb-empty-title">NO ACTIVE SERVERS ONLINE</div>
                          <div class="sb-empty-sub">Start a live match room right now and send the 1-click invite link to friends!</div>
                          <button class="re-btn emerald" data-sb-tab="host">+ HOST LIVE MATCH</button>
                        </div>
                      </td></tr>`
                    : filtered
                        .map((r) => {
                          const isCurrent = net.status === 'connected' && net.roomId === r.id;
                          const isSel = this.browserSelectedRoomId === r.id;
                          return `
                          <tr class="sb-row ${isSel ? 'selected' : ''} ${isCurrent ? 'current' : ''}" data-room-row="${r.id}">
                            <td>${r.isOfficial ? '<span class="sb-tag-off">OFF</span>' : '<span class="sb-tag-usr">USR</span>'}</td>
                            <td class="sb-srv-name">
                              ${r.name}
                              <span class="sb-host-sub">by ${r.hostName}</span>
                              <span class="badge ${r.autoBalanceTeams === false ? 'badge-calm' : 'fac-order'}" style="margin-left:5px;font-size:8.5px;padding:1px 4px;">
                                ${r.autoBalanceTeams === false ? 'FREE TEAMS' : 'BALANCED'}
                              </span>
                            </td>
                            <td>${r.scenarioName}</td>
                            <td>#${r.mapSeed} <span class="sb-host-sub">${r.mapName.split('//')[1]?.trim() ?? ''}</span></td>
                            <td>${r.squadsPerFaction}v${r.squadsPerFaction}</td>
                            <td><strong>${r.activePlayers}/${r.maxActivePlayers}</strong>${r.spectators > 0 ? ` <span class="sb-spec">+${r.spectators}S</span>` : ''}</td>
                            <td>${r.chaseActive ? '<span class="sb-chase">CHASE</span>' : '<span class="sb-live">LIVE</span>'}</td>
                            <td class="${pingCls}">${pingMs}ms</td>
                            <td>
                              ${
                                isCurrent
                                  ? `<button class="mini-btn" data-sb="disconnect">LEAVE</button>`
                                  : `<button class="mini-btn active" data-join-room="${r.id}">JOIN</button>`
                              }
                            </td>
                          </tr>`;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>
          `
            : `
          <div class="sb-host-form">
            <div class="sb-form-grid">
              <div class="sb-field">
                <label>SERVER NAME</label>
                <input class="sb-input" id="host-srv-name" value="TAC-OPS // CQB SERVER" maxlength="36" />
              </div>
              <div class="sb-field">
                <label>HOST CALLSIGN</label>
                <input class="sb-input" id="host-player-name" value="ALPHA_HOST" maxlength="20" />
              </div>
              <div class="sb-field">
                <label>SCENARIO / MODE</label>
                <select class="sb-select" id="host-scenario">
                  <option value="heist_extract">HEIST &amp; EXTRACT (CQB → Hot Pursuit Chain)</option>
                  <option value="bomb_defusal">BOMB DEFUSAL (35s Vault Site Plant / Defuse)</option>
                  <option value="king_of_vault">KING OF THE VAULT (Zone Control 0–100)</option>
                  <option value="hostage_rescue">HOSTAGE RESCUE (Escort 3 Hostages)</option>
                  <option value="hot_pursuit">HOT PURSUIT (Highway Chase • up to 6v6)</option>
                  <option value="convoy_ambush">CONVOY AMBUSH (420 HP Armored Convoy)</option>
                  <option value="tactical_raid">TACTICAL RAID (CQB Elimination)</option>
                  <option value="vip_escort">VIP ESCORT (Protect HVT)</option>
                </select>
              </div>
              <div class="sb-field">
                <label>DYNAMIC SQUAD SCALE (squadsPerFaction)</label>
                <select class="sb-select" id="host-scale">
                  <option value="1">1v1 Squads (Compact)</option>
                  <option value="2">2v2 Squads (Standard)</option>
                  <option value="3">3v3 Squads (Full Compound)</option>
                  <option value="4">4v4 Squads (Pursuit Convoy)</option>
                  <option value="6">6v6 Squads (Max Scale)</option>
                </select>
              </div>
              <div class="sb-field">
                <label>MODULAR MAP SEED (${MAP_CATALOG.length} LOCATIONS)</label>
                <select class="sb-select" id="host-seed">
                  ${MAP_CATALOG.map(
                    (m) => `<option value="${m.seed}">${m.code} #${m.seed} — ${m.name} (${m.subtitle})</option>`
                  ).join('')}
                  <option value="random">RANDOMIZE LOCATION &amp; SEED</option>
                </select>
              </div>
              <div class="sb-field" style="justify-content:flex-end;">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:11px;color:#e2e8f0;padding:6px 0;">
                  <input type="checkbox" id="host-auto-balance" checked style="width:15px;height:15px;accent-color:#38bdf8;" />
                  <span>AUTO-BALANCE TEAMS (Prevents Team Stacking)</span>
                </label>
              </div>
            </div>
            <div class="sb-host-actions">
              <button class="re-btn emerald" data-sb="launch-host">LAUNCH &amp; PUBLISH TO SERVER LIST</button>
            </div>
          </div>
          `
        }

        <div class="sb-footer">
          <div class="sb-foot-status">
            STATUS:
            <strong>${
              net.status === 'connected'
                ? `CONNECTED TO "${net.roomName}" (${net.playerCount}P • ${net.isSpectator ? 'TOP-DOWN SPECTATOR' : 'ACTIVE COMMANDER'})`
                : 'SOLO OFFLINE (LOCAL 60Hz)'
            }</strong>
          </div>
          <div class="sb-foot-actions">
            <button class="re-btn" data-sb="install-app">INSTALL DESKTOP APP</button>
            <button class="re-btn" data-sb="copy-invite">
              ${this.inviteCopiedText || 'COPY INVITE LINK'}
            </button>
            ${
              net.status === 'connected'
                ? `<button class="re-btn" data-sb="disconnect">DISCONNECT TO SOLO</button>`
                : this.browserSelectedRoomId && this.browserTab === 'servers'
                  ? `<button class="re-btn primary" data-join-room="${this.browserSelectedRoomId}">CONNECT TO SELECTED</button>`
                  : ''
            }
          </div>
        </div>
      </div>
    `;

    // Bind interactive controls
    this.serverBrowserEl.querySelectorAll('[data-sb="close"]').forEach((el) =>
      el.addEventListener('click', () => this.callbacks.onToggleServerBrowser())
    );
    this.serverBrowserEl.querySelectorAll('[data-sb-tab]').forEach((el) =>
      el.addEventListener('click', () => {
        this.browserTab = (el as HTMLElement).dataset.sbTab as 'servers' | 'host';
        this.lastBrowserSig = '';
      })
    );
    this.serverBrowserEl.querySelectorAll('[data-sb="refresh"]').forEach((el) =>
      el.addEventListener('click', () => {
        const addrInput = this.serverBrowserEl.querySelector('#sb-host-addr') as HTMLInputElement | null;
        if (addrInput) this.callbacks.onSetHostAddress(addrInput.value);
        this.callbacks.onRefreshServers();
      })
    );
    this.serverBrowserEl.querySelectorAll('[data-sb="disconnect"]').forEach((el) =>
      el.addEventListener('click', () => this.callbacks.onDisconnectServer())
    );
    this.serverBrowserEl.querySelector('[data-sb="install-app"]')?.addEventListener('click', () => {
      this.callbacks.onToggleInstall();
    });
    this.serverBrowserEl.querySelector('[data-sb="copy-invite"]')?.addEventListener('click', () => {
      const targetRoom = net.roomId ?? this.browserSelectedRoomId;
      const link = this.callbacks.onGetInviteLink(targetRoom);
      if (link && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(link).catch(() => {});
      }
      this.inviteCopiedText = targetRoom ? '✓ INVITE COPIED!' : '✓ URL COPIED!';
      this.lastBrowserSig = '';
      window.setTimeout(() => {
        this.inviteCopiedText = '';
        this.lastBrowserSig = '';
      }, 2200);
    });

    const searchEl = this.serverBrowserEl.querySelector('#sb-search') as HTMLInputElement | null;
    searchEl?.addEventListener('input', () => {
      this.browserSearch = searchEl.value;
      const tbody = this.serverBrowserEl.querySelector('#sb-server-tbody');
      const summary = this.serverBrowserEl.querySelector('#sb-count-summary');
      const q = this.browserSearch.trim().toLowerCase();
      const nextFiltered = net.availableServers
        .filter((r) => {
          if (this.browserFilterMode !== 'all' && r.scenarioId !== this.browserFilterMode) return false;
          if (!q) return true;
          return (
            r.name.toLowerCase().includes(q) ||
            r.mapName.toLowerCase().includes(q) ||
            r.scenarioName.toLowerCase().includes(q) ||
            r.hostName.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => {
          if (this.browserSort === 'name') return a.name.localeCompare(b.name);
          if (this.browserSort === 'mode') return a.scenarioName.localeCompare(b.scenarioName);
          return b.totalConnected - a.totalConnected || Number(b.isOfficial) - Number(a.isOfficial);
        });
      if (summary) {
        summary.innerHTML = `${nextFiltered.length} Active Servers &nbsp;•&nbsp; ${totalPlayers} Online`;
      }
      if (tbody) {
        tbody.innerHTML =
          nextFiltered.length === 0
            ? `<tr><td colspan="9" class="sb-empty">No active servers match "${this.escapeHtml(this.browserSearch)}".</td></tr>`
            : nextFiltered
                .map((r) => {
                  const isCurrent = net.status === 'connected' && net.roomId === r.id;
                  const isSel = this.browserSelectedRoomId === r.id;
                  return `
                  <tr class="sb-row ${isSel ? 'selected' : ''} ${isCurrent ? 'current' : ''}" data-room-row="${r.id}">
                    <td>${r.isOfficial ? '<span class="sb-tag-off">OFF</span>' : '<span class="sb-tag-usr">USR</span>'}</td>
                    <td class="sb-srv-name">${r.name} <span class="sb-host-sub">by ${r.hostName}</span></td>
                    <td>${r.scenarioName}</td>
                    <td>#${r.mapSeed} <span class="sb-host-sub">${r.mapName.split('//')[1]?.trim() ?? ''}</span></td>
                    <td>${r.squadsPerFaction}v${r.squadsPerFaction}</td>
                    <td><strong>${r.activePlayers}/${r.maxActivePlayers}</strong>${r.spectators > 0 ? ` <span class="sb-spec">+${r.spectators}S</span>` : ''}</td>
                    <td>${r.chaseActive ? '<span class="sb-chase">CHASE</span>' : '<span class="sb-live">LIVE</span>'}</td>
                    <td class="${pingCls}">${pingMs}ms</td>
                    <td>
                      ${
                        isCurrent
                          ? `<button class="mini-btn" data-sb="disconnect">LEAVE</button>`
                          : `<button class="mini-btn active" data-join-room="${r.id}">JOIN</button>`
                      }
                    </td>
                  </tr>`;
                })
                .join('');
        tbody.querySelectorAll('[data-join-room]').forEach((btn) =>
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const rid = (btn as HTMLElement).dataset.joinRoom;
            if (rid) {
              this.callbacks.onJoinServer(rid, 'YOU');
              this.callbacks.onToggleServerBrowser();
            }
          })
        );
      }
    });

    const modeEl = this.serverBrowserEl.querySelector('#sb-mode-filter') as HTMLSelectElement | null;
    modeEl?.addEventListener('change', () => {
      this.browserFilterMode = modeEl.value as 'all' | ScenarioId;
      this.lastBrowserSig = '';
    });

    this.serverBrowserEl.querySelectorAll('[data-sort]').forEach((th) =>
      th.addEventListener('click', () => {
        this.browserSort = (th as HTMLElement).dataset.sort as 'players' | 'name' | 'mode';
        this.lastBrowserSig = '';
      })
    );

    this.serverBrowserEl.querySelectorAll('[data-room-row]').forEach((tr) => {
      tr.addEventListener('click', () => {
        this.browserSelectedRoomId = (tr as HTMLElement).dataset.roomRow ?? null;
        this.lastBrowserSig = '';
      });
      tr.addEventListener('dblclick', () => {
        const rid = (tr as HTMLElement).dataset.roomRow;
        if (rid) {
          this.callbacks.onJoinServer(rid, 'YOU');
          this.callbacks.onToggleServerBrowser();
        }
      });
    });

    this.serverBrowserEl.querySelectorAll('[data-join-room]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rid = (btn as HTMLElement).dataset.joinRoom;
        if (rid) {
          this.callbacks.onJoinServer(rid, 'YOU');
          this.callbacks.onToggleServerBrowser();
        }
      })
    );

    this.serverBrowserEl.querySelector('[data-sb="launch-host"]')?.addEventListener('click', () => {
      const addrInput = this.serverBrowserEl.querySelector('#sb-host-addr') as HTMLInputElement | null;
      if (addrInput) this.callbacks.onSetHostAddress(addrInput.value);

      const name =
        (this.serverBrowserEl.querySelector('#host-srv-name') as HTMLInputElement | null)?.value ||
        'CUSTOM TAC SERVER';
      const hostName =
        (this.serverBrowserEl.querySelector('#host-player-name') as HTMLInputElement | null)?.value ||
        'HOST';
      const scenarioId = ((
        this.serverBrowserEl.querySelector('#host-scenario') as HTMLSelectElement | null
      )?.value || 'heist_extract') as ScenarioId;
      const squadsPerFaction = Number(
        (this.serverBrowserEl.querySelector('#host-scale') as HTMLSelectElement | null)?.value || 1
      );
      const seedRaw =
        (this.serverBrowserEl.querySelector('#host-seed') as HTMLSelectElement | null)?.value || '404';
      const mapSeed =
        seedRaw === 'random'
          ? MAP_CATALOG[Math.floor(Math.random() * MAP_CATALOG.length)].seed
          : Number(seedRaw) || 404;
      const autoBalanceTeams =
        (this.serverBrowserEl.querySelector('#host-auto-balance') as HTMLInputElement | null)
          ?.checked ?? true;

      this.callbacks.onHostServer({
        name,
        hostName,
        scenarioId,
        squadsPerFaction,
        mapSeed,
        autoBalanceTeams,
      });
      this.browserTab = 'servers';
      this.callbacks.onToggleServerBrowser();
    });
  }

  /**
   * [L] Profile, Ranked Leaderboard & 420+ Achievements Overlay.
   * - Signed-in Google accounts persist ELO, stats & achievements and appear on the Ranked Leaderboard.
   * - Guest mode saves NOTHING and is clearly excluded from the leaderboard.
   */
  private renderRanksOverlay(net: NetClientState): void {
    const profile = net.accountProfile;
    const isSignedIn = !net.isGuest && Boolean(profile);
    const unlockedIds = profile?.unlockedAchievements ?? [];
    const sig = JSON.stringify({
      tab: this.ranksTab,
      cat: this.achFilterCat,
      st: this.achFilterStatus,
      signed: isSignedIn,
      sub: profile?.sub ?? '',
      elo: profile?.elo ?? 0,
      pts: profile?.achievementPoints ?? 0,
      uLen: unlockedIds.length,
      cid: net.googleClientId,
      err: net.authError,
      fetch: net.fetchingLeaderboard,
      lb: net.leaderboard.map((e) => [e.sub, e.elo, e.wins, e.achievementPoints, e.unlockedCount]),
    });
    if (sig === this.lastRanksSig) return;
    this.lastRanksSig = sig;

    const unlockedSet = new Set<string>(unlockedIds);
    const totalAch = ACHIEVEMENTS.length;
    const totalPts = profile?.achievementPoints ?? computeAchievementPoints(unlockedIds);
    const tierInfo = profile ? getRankTier(profile.elo) : null;

    this.ranksEl.innerHTML = `
      <div class="sb-window" style="width:min(980px,95vw);">
        <div class="sb-titlebar">
          <div class="sb-title">
            <span class="sb-dot"></span>
            PROFILE, RANKED LADDER &amp; ${totalAch} ACHIEVEMENTS
          </div>
          <button class="sb-close" data-rk="close">✕ CLOSE [L]</button>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;background:rgba(15,23,42,0.92);border-bottom:1px solid #334155;">
          ${
            isSignedIn && profile && tierInfo
              ? `
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span class="badge" style="background:${tierInfo.color};color:#020617;font-weight:800;">${tierInfo.tier}</span>
              <strong style="color:#f8fafc;font-size:13px;">${this.escapeHtml(profile.name)}</strong>
              <span style="color:#94a3b8;font-size:11px;">${this.escapeHtml(profile.email)}</span>
              <span class="badge fac-order">ELO ${profile.elo}</span>
              <span class="badge badge-calm">W/L ${profile.stats.wins}/${profile.stats.losses}</span>
              <span class="badge" style="background:#166534;color:#bbf7d0;">ACHIEVEMENTS ${unlockedSet.size}/${totalAch} (${totalPts} PTS)</span>
            </div>
            <button class="mini-btn" data-rk="guest">SWITCH TO GUEST (NOTHING SAVED)</button>
            `
              : `
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="badge badge-alarm">PLAYING AS GUEST — NOTHING SAVED</span>
              <span style="color:#94a3b8;font-size:11px;">Sign in with Google to save ELO, stats, rank &amp; ${totalAch} achievements. Guests are excluded from leaderboards.</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${
                net.googleClientId
                  ? `<div id="gsi-btn-slot"></div>`
                  : `
                <input class="sb-input" id="dev-google-name" placeholder="Google Display Name" value="OPERATIVE" maxlength="24" style="width:165px;padding:4px 8px;" />
                <button class="re-btn emerald" data-rk="dev-google" style="padding:5px 10px;">SIGN IN WITH GOOGLE (LOCAL DEV)</button>
                `
              }
            </div>
            `
          }
        </div>

        ${net.authError ? `<div class="sb-error">${this.escapeHtml(net.authError)}</div>` : ''}

        <div class="sb-tabs">
          <button class="sb-tab ${this.ranksTab === 'leaderboard' ? 'active' : ''}" data-rk-tab="leaderboard">
            RANKED LEADERBOARD (${net.leaderboard.length})
          </button>
          <button class="sb-tab ${this.ranksTab === 'achievements' ? 'active' : ''}" data-rk-tab="achievements">
            ACHIEVEMENTS (${unlockedSet.size} / ${totalAch} • ${totalPts} PTS)
          </button>
          <div class="sb-host-bar">
            <button class="mini-btn" data-rk="refresh">${net.fetchingLeaderboard ? 'LOADING...' : 'REFRESH'}</button>
          </div>
        </div>

        ${
          this.ranksTab === 'leaderboard'
            ? `
          <div class="sb-table-wrap" style="max-height:52vh;overflow-y:auto;">
            <table class="sb-table">
              <thead>
                <tr>
                  <th style="width:44px;">#</th>
                  <th>PLAYER (GOOGLE ACCOUNTS ONLY)</th>
                  <th>RANK TIER</th>
                  <th>ELO</th>
                  <th>W / L</th>
                  <th>K / D</th>
                  <th>ACHIEVEMENT PTS</th>
                  <th>UNLOCKED</th>
                </tr>
              </thead>
              <tbody>
                ${
                  net.leaderboard.length === 0
                    ? `<tr><td colspan="8" class="sb-empty">No signed-in accounts on the Ranked Leaderboard yet. Sign in with Google above and finish a round — Guests are never saved!</td></tr>`
                    : net.leaderboard
                        .map((entry) => {
                          const t = getRankTier(entry.elo);
                          const isMe = profile?.sub === entry.sub;
                          return `
                          <tr class="sb-row ${isMe ? 'current' : ''}">
                            <td><strong>#${entry.rank}</strong></td>
                            <td class="sb-srv-name">${this.escapeHtml(entry.name)}${isMe ? ' <span class="sb-tag-off">YOU</span>' : ''}</td>
                            <td><span class="badge" style="background:${t.color};color:#020617;font-weight:800;">${t.tier}</span></td>
                            <td><strong>${entry.elo}</strong></td>
                            <td>${entry.wins}W / ${entry.losses}L</td>
                            <td>${entry.kd.toFixed(2)} <span class="sb-host-sub">(${entry.kills}/${entry.deaths})</span></td>
                            <td style="color:#facc15;font-weight:700;">${entry.achievementPoints} PTS</td>
                            <td>${entry.unlockedCount} / ${totalAch}</td>
                          </tr>`;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>
          `
            : `
          <div class="sb-filters">
            <input class="sb-input" id="ach-search" placeholder="Search ${totalAch} achievements by title or description..." value="${this.escapeHtml(this.achSearch)}" />
            <select class="sb-select" id="ach-cat-filter">
              <option value="ALL" ${this.achFilterCat === 'ALL' ? 'selected' : ''}>ALL CATEGORIES (${totalAch})</option>
              ${ACHIEVEMENT_CATEGORIES.map(
                (cat) =>
                  `<option value="${cat}" ${this.achFilterCat === cat ? 'selected' : ''}>${ACHIEVEMENT_CATEGORY_LABELS[cat]}</option>`
              ).join('')}
            </select>
            <select class="sb-select" id="ach-status-filter">
              <option value="all" ${this.achFilterStatus === 'all' ? 'selected' : ''}>ALL STATUS</option>
              <option value="unlocked" ${this.achFilterStatus === 'unlocked' ? 'selected' : ''}>UNLOCKED (${unlockedSet.size})</option>
              <option value="locked" ${this.achFilterStatus === 'locked' ? 'selected' : ''}>LOCKED (${totalAch - unlockedSet.size})</option>
            </select>
            <span class="sb-summary" id="ach-count-summary">UNLOCKED ${unlockedSet.size}/${totalAch} • ${totalPts} PTS</span>
          </div>
          <div id="ach-list-body" style="max-height:48vh;overflow-y:auto;padding:8px 12px;display:grid;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:8px;">
            ${this.renderAchievementCardsHtml(unlockedSet)}
          </div>
          `
        }

        <div class="sb-footer">
          <div class="sb-foot-status">
            ACCOUNT: <strong>${isSignedIn && profile ? `${this.escapeHtml(profile.name)} (GOOGLE SAVED)` : 'EPHEMERAL GUEST (NO PROGRESS SAVED)'}</strong>
          </div>
          <div class="sb-foot-actions">
            <button class="re-btn" data-rk="close">CLOSE [L]</button>
          </div>
        </div>
      </div>
    `;

    // Bind events
    this.ranksEl.querySelectorAll('[data-rk="close"]').forEach((el) =>
      el.addEventListener('click', () => this.callbacks.onToggleRanks())
    );
    this.ranksEl.querySelectorAll('[data-rk-tab]').forEach((el) =>
      el.addEventListener('click', () => {
        this.ranksTab = (el as HTMLElement).dataset.rkTab as 'leaderboard' | 'achievements';
        this.lastRanksSig = '';
      })
    );
    this.ranksEl.querySelector('[data-rk="refresh"]')?.addEventListener('click', () => {
      this.callbacks.onRefreshLeaderboard();
    });
    this.ranksEl.querySelector('[data-rk="guest"]')?.addEventListener('click', () => {
      this.callbacks.onPlayAsGuest();
      this.lastRanksSig = '';
    });
    this.ranksEl.querySelector('[data-rk="dev-google"]')?.addEventListener('click', () => {
      const nameInput = this.ranksEl.querySelector('#dev-google-name') as HTMLInputElement | null;
      const devName = nameInput?.value.trim() || 'OPERATIVE';
      this.callbacks.onSignInGoogle(devName);
    });

    if (!isSignedIn && net.googleClientId) {
      this.mountGoogleSignInButton(net.googleClientId);
    }

    const achSearchEl = this.ranksEl.querySelector('#ach-search') as HTMLInputElement | null;
    achSearchEl?.addEventListener('input', () => {
      this.achSearch = achSearchEl.value;
      const listEl = this.ranksEl.querySelector('#ach-list-body');
      if (listEl) {
        listEl.innerHTML = this.renderAchievementCardsHtml(unlockedSet);
      }
    });

    const achCatEl = this.ranksEl.querySelector('#ach-cat-filter') as HTMLSelectElement | null;
    achCatEl?.addEventListener('change', () => {
      this.achFilterCat = achCatEl.value as 'ALL' | AchievementCategory;
      this.lastRanksSig = '';
    });

    const achStatusEl = this.ranksEl.querySelector('#ach-status-filter') as HTMLSelectElement | null;
    achStatusEl?.addEventListener('change', () => {
      this.achFilterStatus = achStatusEl.value as 'all' | 'unlocked' | 'locked';
      this.lastRanksSig = '';
    });
  }

  private renderAchievementCardsHtml(unlockedSet: Set<string>): string {
    const q = this.achSearch.trim().toLowerCase();
    const filtered = ACHIEVEMENTS.filter((a) => {
      if (this.achFilterCat !== 'ALL' && a.category !== this.achFilterCat) return false;
      const isUnlocked = unlockedSet.has(a.id);
      if (this.achFilterStatus === 'unlocked' && !isUnlocked) return false;
      if (this.achFilterStatus === 'locked' && isUnlocked) return false;
      if (q) {
        if (
          !a.title.toLowerCase().includes(q) &&
          !a.description.toLowerCase().includes(q) &&
          !ACHIEVEMENT_CATEGORY_LABELS[a.category].toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    if (filtered.length === 0) {
      return `<div style="grid-column:1/-1;text-align:center;color:#94a3b8;padding:24px;font-size:12px;">No achievements match your current filter.</div>`;
    }

    return filtered
      .map((a) => {
        const unlocked = unlockedSet.has(a.id);
        const rarityColor = RARITY_COLORS[a.rarity];
        return `
        <div style="background:${unlocked ? 'rgba(22,101,52,0.28)' : 'rgba(15,23,42,0.75)'};border:1px solid ${unlocked ? '#4ade80' : '#334155'};border-left:3px solid ${rarityColor};border-radius:4px;padding:8px 10px;opacity:${unlocked ? '1' : '0.76'};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
            <span style="font-size:9px;font-weight:800;color:${rarityColor};letter-spacing:0.06em;">${a.rarity} • ${ACHIEVEMENT_CATEGORY_LABELS[a.category].toUpperCase()}</span>
            <span style="font-size:10px;font-weight:800;color:${unlocked ? '#4ade80' : '#facc15'};">${unlocked ? '✓ UNLOCKED' : `+${a.points} PTS`}</span>
          </div>
          <div style="font-size:12px;font-weight:800;color:#f8fafc;margin-bottom:2px;">${this.escapeHtml(a.title)}</div>
          <div style="font-size:10px;color:#cbd5e1;">${this.escapeHtml(a.description)}</div>
        </div>`;
      })
      .join('');
  }

  private mountGoogleSignInButton(clientId: string): void {
    const slot = this.ranksEl.querySelector('#gsi-btn-slot') as HTMLElement | null;
    if (!slot || !clientId) return;

    type GsiWindow = Window & {
      google?: {
        accounts?: {
          id?: {
            initialize: (cfg: { client_id: string; callback: (resp: { credential?: string }) => void }) => void;
            renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
          };
        };
      };
    };

    const tryRender = (): boolean => {
      const gsi = (window as GsiWindow).google?.accounts?.id;
      if (!gsi) return false;
      slot.innerHTML = '';
      gsi.initialize({
        client_id: clientId,
        callback: (resp) => {
          if (resp.credential) {
            this.callbacks.onSignInGoogle(resp.credential);
          }
        },
      });
      gsi.renderButton(slot, { theme: 'filled_black', size: 'medium', text: 'signin_with' });
      return true;
    };

    if (tryRender()) return;

    if (!this.gsiScriptRequested && typeof document !== 'undefined') {
      this.gsiScriptRequested = true;
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        this.lastRanksSig = '';
      };
      document.head.appendChild(script);
    }
  }

  private renderInstallModal(net: NetClientState): void {
    const sig = JSON.stringify({
      canPrompt: this.pwaCanPrompt,
      installed: this.pwaInstalled,
      fb: this.pwaFeedback,
      copied: this.gameLinkCopiedText,
      host: net.hostAddress,
    });
    if (sig === this.lastInstallSig) return;
    this.lastInstallSig = sig;

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : `http://${net.hostAddress}`;
    const apiBase =
      typeof window !== 'undefined' && window.location?.port === '5173'
        ? `http://${net.hostAddress}`
        : '';

    this.installEl.innerHTML = `
      <div class="sb-window install-modal">
        <div class="sb-titlebar">
          <div class="sb-title">
            <span class="sb-dot"></span>
            INSTALL TARGET ACQUISITION
          </div>
          <button class="sb-close" data-inst="close">✕ CLOSE</button>
        </div>

        <div class="install-body">
          <div class="install-lead">
            Launch Target Acquisition as a standalone desktop app (zero admin rights, always up to date) or share the live online game link with friends.
            ${this.pwaInstalled ? '<span class="badge fac-order" style="margin-left:6px;">✓ INSTALLED AS APP</span>' : ''}
          </div>

          <div class="install-actions">
            <button class="re-btn primary install-link-btn" data-inst="pwa">
              ${
                this.pwaInstalled
                  ? '✓ WEB APP ALREADY INSTALLED'
                  : this.pwaCanPrompt
                    ? '⚡ 1-CLICK WEB APP INSTALL'
                    : '⚡ 1-CLICK WEB APP INSTALL (PWA)'
              }
            </button>
            ${
              this.pwaFeedback
                ? `<div class="install-tip">${this.escapeHtml(this.pwaFeedback)}</div>`
                : !this.pwaCanPrompt && !this.pwaInstalled
                  ? `<div class="install-tip">Tip: Click the browser address-bar Install icon (⊕) or use the 1-click Windows Desktop Installer below.</div>`
                  : ''
            }

            <a
              class="re-btn emerald install-link-btn"
              href="${apiBase}/api/download-installer"
              download="Install-Target-Acquisition.cmd"
            >
              ⬇ DOWNLOAD WINDOWS DESKTOP INSTALLER (.CMD)
            </a>

            <a
              class="re-btn install-link-btn"
              href="${apiBase}/api/download-installer-mac"
              download="Install-Target-Acquisition.command"
            >
              ⬇ DOWNLOAD macOS / LINUX LAUNCHER (.COMMAND)
            </a>
          </div>

          <div class="install-share">
            <div class="install-share-label">ONLINE GAME LINK (SEND TO FRIENDS)</div>
            <div class="install-url-row">
              <input class="sb-input install-url-input" readonly value="${this.escapeHtml(origin)}" />
              <button class="re-btn" data-inst="copy-url">
                ${this.gameLinkCopiedText || 'COPY ONLINE GAME LINK'}
              </button>
            </div>
          </div>
        </div>

        <div class="sb-footer">
          <div class="sb-foot-status">MODE: <strong>STANDALONE PWA / DESKTOP SHORTCUT</strong></div>
          <div class="sb-foot-actions">
            <button class="re-btn" data-inst="close">CLOSE</button>
          </div>
        </div>
      </div>
    `;

    this.installEl.querySelectorAll('[data-inst="close"]').forEach((el) =>
      el.addEventListener('click', () => this.callbacks.onToggleInstall())
    );

    this.installEl.querySelector('[data-inst="pwa"]')?.addEventListener('click', () => {
      void this.callbacks.onTriggerPwaInstall().then((outcome) => {
        if (outcome === 'accepted') {
          this.pwaFeedback = 'App install accepted! Target Acquisition is being added to your desktop.';
        } else if (outcome === 'dismissed') {
          this.pwaFeedback = 'Install dismissed — you can retry anytime or use the Windows Desktop Installer below.';
        } else {
          this.pwaFeedback =
            'Native prompt unavailable in this browser state — use the address-bar Install icon (⊕) or the Windows Desktop Installer below.';
        }
        this.lastInstallSig = '';
      });
    });

    this.installEl.querySelector('[data-inst="copy-url"]')?.addEventListener('click', () => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(origin).catch(() => {});
      }
      this.gameLinkCopiedText = '✓ COPIED!';
      this.lastInstallSig = '';
      window.setTimeout(() => {
        this.gameLinkCopiedText = '';
        this.lastInstallSig = '';
      }, 2200);
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
