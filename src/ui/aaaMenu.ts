import './aaaTheme.css';
import type { GraphicsQuality } from '../render/lighting';
import { MAP_CATALOG, type MapCatalogEntry } from '../sim/modularMap';
import type { Faction, MatchSnapshot, ScenarioId } from '../sim/types';
import { getIconSvg, renderMapBlueprintSvg } from './uiIcons';

export interface AAAMenuOnlineStatus {
  connected: boolean;
  roomName?: string | null;
  playerCount?: number;
  serverCount?: number;
  rttMs?: number;
  inviteLink?: string;
}

export interface AAAMenuAccountInfo {
  signedIn: boolean;
  displayName?: string;
  rankTier?: string;
  elo?: number;
  achievementCount?: number;
  totalAchievements?: number;
}

export interface AAAMenuCallbacks {
  onDeploy: () => void;
  onQuickMatch?: () => void;
  onOpenServers: () => void;
  onOpenCreator: () => void;
  onOpenLeaderboard: () => void;
  onOpenGuide: () => void;
  onOpenSettings?: () => void;
  onSelectMap: (seed: number) => void;
  onSelectFaction: (faction: Faction) => void;
  onInstallPWA: () => void;
  canInstallPWA: () => boolean;
  isAppInstalled: () => boolean;
  onSetGraphicsQuality?: (q: GraphicsQuality) => void;
  getGraphicsQuality?: () => GraphicsQuality;
  onSelectScenario?: (id: ScenarioId) => void;
}

/**
 * Full-screen AAA Tactical Shooter Main Menu & Pause Lobby overlay
 * rendered directly over the live 3D greybox canvas.
 */
export class AAAMenu {
  private readonly overlayEl: HTMLDivElement;
  private open = true;
  private hasDeployedOnce = false;
  private activeHomeTab: 'play' | 'custom' = 'play';
  private mapFilter = '';
  private copyFeedbackTimer = 0;
  private copiedInvite = false;
  private quickMatchConnecting = false;
  private quickMatchTimer = 0;

  private lastSnapshot: MatchSnapshot | null = null;
  private lastOnline: AAAMenuOnlineStatus = { connected: false, serverCount: 0 };
  private lastAccount: AAAMenuAccountInfo = { signedIn: false };
  private lastRenderSig = '';

  constructor(
    container: HTMLElement,
    private readonly callbacks: AAAMenuCallbacks
  ) {
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'aaa-menu-overlay';
    container.appendChild(this.overlayEl);
    this.render();
  }

  public setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    if (!open) {
      this.hasDeployedOnce = true;
    }
    this.overlayEl.classList.toggle('hidden', !open);
    if (open) {
      this.lastRenderSig = '';
      this.render();
    }
  }

  public isOpen(): boolean {
    return this.open;
  }

  public toggle(): void {
    this.setOpen(!this.open);
  }

  public update(
    snapshot: MatchSnapshot,
    onlineStatus: AAAMenuOnlineStatus,
    accountInfo: AAAMenuAccountInfo
  ): void {
    this.lastSnapshot = snapshot;
    this.lastOnline = onlineStatus;
    this.lastAccount = accountInfo;

    if (onlineStatus.connected && this.quickMatchConnecting) {
      this.quickMatchConnecting = false;
      if (this.quickMatchTimer) {
        window.clearTimeout(this.quickMatchTimer);
        this.quickMatchTimer = 0;
      }
    }

    if (!this.open) return;

    const sig = [
      this.hasDeployedOnce ? '1' : '0',
      this.activeHomeTab,
      this.quickMatchConnecting ? '1' : '0',
      snapshot.mapSeed,
      snapshot.mapName,
      snapshot.scenario.id,
      snapshot.playerFaction,
      snapshot.playerCash,
      snapshot.activePerkLabel ?? '',
      onlineStatus.connected ? '1' : '0',
      onlineStatus.roomName ?? '',
      onlineStatus.playerCount ?? 0,
      onlineStatus.serverCount ?? 0,
      accountInfo.signedIn ? '1' : '0',
      accountInfo.displayName ?? '',
      accountInfo.rankTier ?? '',
      accountInfo.elo ?? 0,
      this.callbacks.canInstallPWA() ? '1' : '0',
      this.callbacks.isAppInstalled() ? '1' : '0',
      this.callbacks.getGraphicsQuality?.() ?? 'medium',
      this.copiedInvite ? '1' : '0',
    ].join('|');

    // Never clobber DOM while user is typing in the map search input
    const activeEl = document.activeElement;
    if (activeEl && activeEl.classList.contains('aaa-menu-map-search')) {
      return;
    }

    if (sig !== this.lastRenderSig) {
      this.lastRenderSig = sig;
      this.render();
    }
  }

  private getFilteredMaps(): MapCatalogEntry[] {
    const q = this.mapFilter.trim().toLowerCase();
    if (!q) return MAP_CATALOG;
    return MAP_CATALOG.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        m.subtitle.toLowerCase().includes(q)
    );
  }

  private render(): void {
    const snap = this.lastSnapshot;
    const online = this.lastOnline;
    const acct = this.lastAccount;

    const activeSeed = snap?.mapSeed ?? MAP_CATALOG[0].seed;
    const activeMap =
      MAP_CATALOG.find((m) => m.seed === activeSeed) ?? MAP_CATALOG[0];
    const activeFaction: Faction = snap?.playerFaction ?? 'outlaw';

    const canPWA = this.callbacks.canInstallPWA();
    const isInstalled = this.callbacks.isAppInstalled();
    const gfxQuality: GraphicsQuality = this.callbacks.getGraphicsQuality?.() ?? 'medium';
    const filteredMaps = this.getFilteredMaps();

    this.overlayEl.innerHTML = `
      <header class="aaa-menu-nav">
        <div class="aaa-menu-brand">
          <div class="aaa-menu-emblem">⌖</div>
          <div>
            <div class="aaa-menu-brand-title">TARGET <span>//</span> ACQUISITION <span class="aaa-version-badge">v1.0</span></div>
            <div class="aaa-menu-brand-sub">DUAL-MODE CQB TACTICAL &amp; HOT PURSUIT</div>
          </div>
        </div>

        <nav class="aaa-menu-tabs">
          <button class="aaa-menu-tab ${this.activeHomeTab === 'play' ? 'active' : ''}" data-aaa-tab="play" data-tooltip="Quick Play landing screen">${getIconSvg('play', 13)} PLAY</button>
          <button class="aaa-menu-tab ${this.activeHomeTab === 'custom' ? 'active' : ''}" data-aaa-tab="custom" data-tooltip="Choose from 30 maps &amp; 8 game modes">${getIconSvg('radar', 13)} CUSTOM MATCH</button>
          <button class="aaa-menu-tab" data-aaa="servers" data-tooltip="Browse live multiplayer rooms or host your own">${getIconSvg('servers', 13)} SERVERS</button>
          <button class="aaa-menu-tab" data-aaa="creator" data-tooltip="Customize Enforcer &amp; Rat faces, gear &amp; weapon camos">${getIconSvg('operator', 13)} OPERATOR</button>
          <button class="aaa-menu-tab" data-aaa="ranks" data-tooltip="View Ranked Leaderboard &amp; 536 Achievements">${getIconSvg('trophy', 13)} RANKS</button>
          <button class="aaa-menu-tab" data-aaa="settings" data-tooltip="Rebind controls, aim sensitivity, FOV, audio &amp; graphics">${getIconSvg('settings', 13)} CONTROLS</button>
          <button class="aaa-menu-tab install-accent" data-aaa="install-pwa" data-tooltip="Install standalone desktop app or share game link">
            ${getIconSvg('download', 13)} ${isInstalled ? 'INSTALLED' : 'INSTALL'}
          </button>
        </nav>

        <div class="aaa-menu-nav-right">
          <div class="aaa-gfx-bar" title="Graphics Quality (Saved automatically)">
            <span class="aaa-gfx-label">GFX</span>
            <button class="aaa-gfx-btn ${gfxQuality === 'low' ? 'active' : ''}" data-aaa-gfx="low">LOW</button>
            <button class="aaa-gfx-btn ${gfxQuality === 'medium' ? 'active' : ''}" data-aaa-gfx="medium">MED</button>
            <button class="aaa-gfx-btn ${gfxQuality === 'high' ? 'active' : ''}" data-aaa-gfx="high">HIGH</button>
          </div>
          <div class="aaa-menu-live-pill">
            <span class="aaa-menu-dot ${online.connected ? '' : 'local'}"></span>
            ${
              online.connected
                ? `${online.roomName ?? 'ONLINE'} • ${online.playerCount ?? 1}P`
                : `${online.serverCount ?? 0} LIVE SERVERS`
            }
          </div>
          <button class="aaa-menu-account-pill" data-aaa="ranks" title="Open Profile & Ranks">
            <span>${acct.signedIn ? (acct.displayName ?? 'OPERATOR') : 'GUEST'}</span>
            <span class="aaa-menu-rank-chip">${acct.signedIn ? (acct.rankTier ?? 'BRONZE') : 'UNSAVED'}</span>
          </button>
        </div>
      </header>

      <main class="aaa-menu-grid">
        <section class="aaa-menu-left">
          <div class="aaa-menu-cta-row">
            <button class="aaa-menu-deploy-btn" data-aaa="deploy" style="flex:1.25;">
              <span>${getIconSvg('play', 17)} ${this.hasDeployedOnce ? 'RESUME MATCH' : 'PLAY NOW'}</span>
              <small>${activeMap.code} • ${activeMap.name} • ${snap?.scenario.name ?? 'HEIST EXTRACT'}</small>
            </button>
            <button class="aaa-menu-deploy-btn" data-aaa="quickmatch" ${this.quickMatchConnecting ? 'disabled' : ''} style="background:linear-gradient(135deg,#0284c7,#2563eb);border-color:#7dd3fc;">
              <span>${this.quickMatchConnecting ? '⏳ CONNECTING...' : '⚡ PLAY ONLINE'}</span>
              <small>${this.quickMatchConnecting ? 'JOINING LIVE SERVER' : '1-CLICK LIVE MATCH'}</small>
            </button>
          </div>

          <div class="aaa-menu-card">
            <div class="aaa-menu-card-head">
              <span class="aaa-menu-kicker">CHOOSE YOUR SIDE</span>
              <span style="font-size:10px;color:${activeFaction === 'order' ? '#60a5fa' : '#f87171'};font-weight:800;">
                ${activeFaction === 'order' ? 'ENFORCERS (BLUE)' : 'RATS (RED)'}
              </span>
            </div>
            <div class="aaa-menu-faction-split">
              <button class="aaa-menu-fac-btn order ${activeFaction === 'order' ? 'active' : ''}" data-aaa-fac="order">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="color:#60a5fa;display:flex;">${getIconSvg('enforcerShield', 24)}</span>
                  <div>
                    <strong>ENFORCERS</strong>
                    <span>Defend • Rescue • Intercept</span>
                  </div>
                </div>
              </button>
              <button class="aaa-menu-fac-btn outlaw ${activeFaction === 'outlaw' ? 'active' : ''}" data-aaa-fac="outlaw">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="color:#f87171;display:flex;">${getIconSvg('ratEmblem', 24)}</span>
                  <div>
                    <strong>RATS</strong>
                    <span>Heist • Breach • Escape</span>
                  </div>
                </div>
              </button>
            </div>
          </div>

          ${
            this.activeHomeTab === 'custom'
              ? `
          <div class="aaa-menu-card">
            <div class="aaa-menu-card-head">
              <span class="aaa-menu-kicker">8 GAME MODES</span>
              <span style="font-size:10px;color:#facc15;font-weight:800;">${snap?.scenario.name ?? 'HEIST EXTRACT'}</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;">
              ${(
                [
                  ['heist_extract', 'HEIST'],
                  ['bomb_defusal', 'BOMB DEFUSAL'],
                  ['king_of_vault', 'KING OF VAULT'],
                  ['hostage_rescue', 'HOSTAGE'],
                  ['hot_pursuit', 'HOT PURSUIT'],
                  ['convoy_ambush', 'CONVOY AMBUSH'],
                  ['tactical_raid', 'RAID'],
                  ['vip_escort', 'VIP'],
                ] as const
              )
                .map(
                  ([sid, lbl]) =>
                    `<button class="mini-btn ${(snap?.scenario.id ?? 'heist_extract') === sid ? 'active' : ''}" data-aaa-scenario="${sid}">${lbl}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="aaa-menu-card">
            <div class="aaa-menu-card-head">
              <span class="aaa-menu-kicker">${MAP_CATALOG.length}-MAP BLUEPRINT SELECTOR</span>
              <span style="font-size:10px;color:#38bdf8;font-weight:800;">${filteredMaps.length} / ${MAP_CATALOG.length} LOCATIONS</span>
            </div>
            <input
              type="text"
              class="aaa-menu-map-search"
              placeholder="Filter ${MAP_CATALOG.length} maps (e.g. Vault, Skybridge, Chalet, Bunker)..."
              value="${this.escapeAttr(this.mapFilter)}"
            />
            <div class="aaa-menu-map-list">
              ${filteredMaps
                .map(
                  (m) => `
                <button class="aaa-menu-map-item ${m.seed === activeSeed ? 'active' : ''}" data-aaa-seed="${m.seed}">
                  <div class="aaa-map-thumb">${renderMapBlueprintSvg(m.seed, { width: 48, height: 48 })}</div>
                  <div class="aaa-map-meta">
                    <span class="aaa-menu-map-code">${m.code} • #${m.seed}</span>
                    <span class="aaa-menu-map-name">${m.name}</span>
                    <span class="aaa-menu-map-sub">${m.subtitle}</span>
                  </div>
                </button>`
                )
                .join('')}
            </div>
          </div>`
              : `
          <div class="aaa-menu-card aaa-menu-installer">
            <div class="aaa-menu-card-head" style="margin-bottom:4px;">
              <span class="aaa-menu-installer-title">${getIconSvg('download', 13)} INSTALL OR SHARE</span>
              <button class="mini-btn" data-aaa-tab="custom">30 MAPS &amp; 8 MODES →</button>
            </div>
            <div class="aaa-menu-installer-btns">
              <button class="aaa-menu-inst-btn primary" data-aaa="install-pwa">
                ${getIconSvg('download', 12)} ${isInstalled ? 'INSTALLED' : canPWA ? '1-CLICK APP' : 'INSTALL APP'}
              </button>
              <a class="aaa-menu-inst-btn" href="/api/download-installer" download="Install-Target-Acquisition.cmd">
                ${getIconSvg('windows', 12)} WINDOWS
              </a>
              <a class="aaa-menu-inst-btn" href="/api/download-installer-mac" download="Install-Target-Acquisition.command">
                ${getIconSvg('apple', 12)} MAC/LINUX
              </a>
              <button class="aaa-menu-inst-btn" data-aaa="copy-invite">
                ${getIconSvg('copy', 12)} ${this.copiedInvite ? 'COPIED!' : 'INVITE'}
              </button>
            </div>
          </div>`
          }
        </section>

        <div class="aaa-menu-center-spacer"></div>

        <aside class="aaa-menu-dossier">
          <div class="aaa-menu-card">
            <div class="aaa-menu-card-head">
              <span class="aaa-menu-kicker">MISSION DOSSIER</span>
              <span style="font-size:10px;color:#facc15;font-weight:800;">${activeMap.code}</span>
            </div>
            <div class="aaa-menu-dossier-map">${snap?.mapName ?? activeMap.name}</div>
            <div class="aaa-menu-dossier-scenario">${snap?.scenario.name ?? 'HEIST EXTRACT'} — ${activeMap.subtitle}</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;">
              ${(
                [
                  ['heist_extract', 'HEIST'],
                  ['bomb_defusal', 'BOMB DEFUSAL'],
                  ['king_of_vault', 'KING OF VAULT'],
                  ['hostage_rescue', 'HOSTAGE'],
                  ['hot_pursuit', 'HOT PURSUIT'],
                  ['convoy_ambush', 'CONVOY AMBUSH'],
                  ['tactical_raid', 'RAID'],
                  ['vip_escort', 'VIP'],
                ] as const
              )
                .map(
                  ([sid, lbl]) =>
                    `<button class="mini-btn ${(snap?.scenario.id ?? 'heist_extract') === sid ? 'active' : ''}" data-aaa-scenario="${sid}">${lbl}</button>`
                )
                .join('')}
            </div>

            <div class="aaa-menu-stat-row">
              <span class="aaa-menu-stat-key">STATUS</span>
              <span style="color:${online.connected ? '#4ade80' : '#facc15'};font-weight:800;">
                ${online.connected ? `ONLINE (${online.rttMs ?? 0}ms)` : 'SOLO LOCAL 60Hz'}
              </span>
            </div>
            <div class="aaa-menu-stat-row">
              <span class="aaa-menu-stat-key">ARMORY CASH</span>
              <span style="color:#4ade80;font-weight:800;">$${snap?.playerCash ?? 1600}</span>
            </div>
            <div class="aaa-menu-stat-row">
              <span class="aaa-menu-stat-key">ROLE</span>
              <span style="color:${activeFaction === 'order' ? '#60a5fa' : '#f87171'};font-weight:900;">
                ${activeFaction === 'order' ? 'ENFORCER' : 'RAT'}
              </span>
            </div>
            <div class="aaa-menu-stat-row" title="${this.escapeAttr(snap?.activePerkDesc ?? '')}">
              <span class="aaa-menu-stat-key">ACTIVE PERK</span>
              <span class="aaa-perk-chip ${
                snap?.bountyActive
                  ? 'bounty'
                  : (snap?.activePerkLabel ?? '').includes('COMMAND')
                    ? 'command'
                    : (snap?.activePerkLabel ?? '').includes('INFAMY')
                      ? 'infamy'
                      : ''
              }">
                ${
                  snap?.bountyActive
                    ? '⚠ '
                    : (snap?.activePerkLabel ?? '').includes('COMMAND')
                      ? '★ '
                      : (snap?.activePerkLabel ?? '').includes('INFAMY')
                        ? '☠ '
                        : ''
                }${snap?.activePerkLabel ?? 'CLEAN RECORD'}
              </span>
            </div>
          </div>

          <div class="aaa-menu-card">
            <div class="aaa-menu-card-head">
              <span class="aaa-menu-kicker">TACTICAL CONTROLS</span>
              <button class="mini-btn" data-aaa="guide">FULL GUIDE [F1]</button>
            </div>
            <div class="aaa-menu-keys-grid">
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">TAB</span> Dual-Mode Swap</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">WASD</span> Move / Pan</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">Z/V</span> Tactical Lean</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">H/X</span> Smoke / Flash</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">G</span> Squad Go-Code</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">U</span> Buy Menu</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">B</span> Online Servers</div>
              <div class="aaa-menu-key-row"><span class="aaa-menu-kbd">ESC</span> Toggle Menu</div>
            </div>
            <div class="aaa-menu-footer-tip">
              Tip: Press <strong>TAB</strong> anytime to switch between Top-Down Squad Plan &amp; First-Person Shooter!
            </div>
          </div>
        </aside>
      </main>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.overlayEl.querySelectorAll('[data-aaa-tab]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const tab = (el as HTMLElement).dataset.aaaTab;
        if (tab === 'play' || tab === 'custom') {
          this.activeHomeTab = tab;
          this.lastRenderSig = '';
          this.render();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-aaa]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = (el as HTMLElement).dataset.aaa;
        if (act === 'deploy') {
          this.setOpen(false);
          this.callbacks.onDeploy();
        } else if (act === 'quickmatch') {
          if (!this.quickMatchConnecting) {
            this.quickMatchConnecting = true;
            this.lastRenderSig = '';
            this.render();
            if (this.quickMatchTimer) window.clearTimeout(this.quickMatchTimer);
            this.quickMatchTimer = window.setTimeout(() => {
              this.quickMatchConnecting = false;
              this.lastRenderSig = '';
              if (this.open) this.render();
            }, 4500);
            this.callbacks.onQuickMatch?.();
          }
        } else if (act === 'servers') {
          this.setOpen(false);
          this.callbacks.onOpenServers();
        } else if (act === 'creator') {
          this.setOpen(false);
          this.callbacks.onOpenCreator();
        } else if (act === 'ranks') {
          this.setOpen(false);
          this.callbacks.onOpenLeaderboard();
        } else if (act === 'guide') {
          this.setOpen(false);
          this.callbacks.onOpenGuide();
        } else if (act === 'settings') {
          this.setOpen(false);
          this.callbacks.onOpenSettings?.();
        } else if (act === 'install-pwa') {
          this.callbacks.onInstallPWA();
        } else if (act === 'copy-invite') {
          const url = this.lastOnline.inviteLink || window.location.origin;
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(url);
          }
          this.copiedInvite = true;
          this.lastRenderSig = '';
          this.render();
          if (this.copyFeedbackTimer) window.clearTimeout(this.copyFeedbackTimer);
          this.copyFeedbackTimer = window.setTimeout(() => {
            this.copiedInvite = false;
            this.lastRenderSig = '';
            if (this.open) this.render();
          }, 2200);
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-aaa-fac]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const fac = (el as HTMLElement).dataset.aaaFac as Faction;
        if (fac === 'order' || fac === 'outlaw') {
          this.callbacks.onSelectFaction(fac);
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-aaa-gfx]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = (el as HTMLElement).dataset.aaaGfx as GraphicsQuality;
        if (q === 'low' || q === 'medium' || q === 'high') {
          this.callbacks.onSetGraphicsQuality?.(q);
          this.lastRenderSig = '';
          this.render();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-aaa-scenario]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const sid = (el as HTMLElement).dataset.aaaScenario as ScenarioId;
        if (sid) {
          this.callbacks.onSelectScenario?.(sid);
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-aaa-seed]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const seed = Number((el as HTMLElement).dataset.aaaSeed);
        if (Number.isFinite(seed)) {
          this.callbacks.onSelectMap(seed);
        }
      });
    });

    const searchInput = this.overlayEl.querySelector(
      '.aaa-menu-map-search'
    ) as HTMLInputElement | null;
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        this.mapFilter = searchInput.value;
        const listEl = this.overlayEl.querySelector('.aaa-menu-map-list');
        if (listEl) {
          const activeSeed = this.lastSnapshot?.mapSeed ?? MAP_CATALOG[0].seed;
          const filtered = this.getFilteredMaps();
          listEl.innerHTML = filtered
            .map(
              (m) => `
            <button class="aaa-menu-map-item ${m.seed === activeSeed ? 'active' : ''}" data-aaa-seed="${m.seed}">
              <div class="aaa-map-thumb">${renderMapBlueprintSvg(m.seed, { width: 48, height: 48 })}</div>
              <div class="aaa-map-meta">
                <span class="aaa-menu-map-code">${m.code} • #${m.seed}</span>
                <span class="aaa-menu-map-name">${m.name}</span>
                <span class="aaa-menu-map-sub">${m.subtitle}</span>
              </div>
            </button>`
            )
            .join('');
          listEl.querySelectorAll('[data-aaa-seed]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const seed = Number((btn as HTMLElement).dataset.aaaSeed);
              if (Number.isFinite(seed)) {
                this.callbacks.onSelectMap(seed);
              }
            });
          });
        }
      });
    }
  }

  private escapeAttr(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
