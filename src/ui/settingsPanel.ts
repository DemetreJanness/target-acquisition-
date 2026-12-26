import {
  CROSSHAIR_COLORS,
  KEY_ACTION_META,
  formatKeyLabel,
  loadSettings,
  resetSettings,
  saveSettings,
  type GameSettings,
  type GraphicsQuality,
  type KeyAction,
  type KeyActionGroup,
} from '../input/keybinds';

export interface SettingsPanelOptions {
  onClose?: () => void;
  onSettingsChanged?: (settings: GameSettings) => void;
}

type SettingsTab = 'controls' | 'aim' | 'av';

const STYLE_ELEMENT_ID = 'ta-settings-panel-styles';

const ICON_GEAR = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;

const ICON_KEYBOARD = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></svg>`;

const ICON_CROSSHAIR = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>`;

const ICON_AV = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>`;

const ICON_VOLUME = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;

const ICON_RESET = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`;

const ICON_RADAR = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6.4-6.4"/></svg>`;

const GROUP_ORDER: readonly KeyActionGroup[] = ['MOVEMENT', 'COMBAT', 'TACTICAL', 'INTERFACE'];

const GROUP_LABELS: Record<KeyActionGroup, string> = {
  MOVEMENT: 'MOVEMENT & STANCE',
  COMBAT: 'COMBAT & GEAR',
  TACTICAL: 'SQUAD & TACTICAL',
  INTERFACE: 'COMMS & MENUS',
};

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
    .ta-settings-backdrop {
      position: fixed;
      inset: 0;
      z-index: 65;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: radial-gradient(circle at 50% 30%, rgba(15, 23, 42, 0.72), rgba(4, 7, 15, 0.88));
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      pointer-events: auto;
      font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: var(--aaa-text, #f1f5f9);
    }
    .ta-settings-backdrop.open {
      display: flex;
      animation: taSettingsFade 0.16s ease-out;
    }
    @keyframes taSettingsFade {
      from { opacity: 0; transform: scale(0.985); }
      to { opacity: 1; transform: scale(1); }
    }

    .ta-settings-modal {
      width: min(760px, 95vw);
      max-height: min(86vh, 720px);
      display: flex;
      flex-direction: column;
      background: var(--aaa-bg-panel, rgba(12, 19, 34, 0.92));
      border: 1px solid var(--aaa-border-bright, rgba(148, 163, 184, 0.38));
      border-top: 2px solid var(--aaa-enforcer, #2563eb);
      border-radius: 10px;
      box-shadow: 0 32px 80px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      overflow: hidden;
    }

    .ta-settings-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 20px;
      background: rgba(8, 13, 24, 0.72);
      border-bottom: 1px solid var(--aaa-border, rgba(148, 163, 184, 0.22));
    }
    .ta-settings-title {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #f8fafc;
    }
    .ta-settings-title-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: 6px;
      background: rgba(37, 99, 235, 0.22);
      border: 1px solid rgba(59, 130, 246, 0.45);
      color: #60a5fa;
    }
    .ta-settings-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .ta-settings-close {
      width: 32px;
      height: 32px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(15, 23, 42, 0.7);
      color: #cbd5e1;
      font-size: 16px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.14s ease;
    }
    .ta-settings-close:hover {
      background: rgba(220, 38, 38, 0.24);
      border-color: rgba(248, 113, 113, 0.6);
      color: #fff;
    }

    /* Visual Icon Tabs */
    .ta-settings-tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      padding: 12px 20px 10px;
      background: rgba(9, 14, 26, 0.52);
      border-bottom: 1px solid var(--aaa-border, rgba(148, 163, 184, 0.2));
    }
    .ta-settings-tab {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.2);
      background: rgba(15, 23, 42, 0.55);
      color: #94a3b8;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .ta-settings-tab:hover {
      color: #e2e8f0;
      border-color: rgba(148, 163, 184, 0.42);
      background: rgba(30, 41, 59, 0.72);
    }
    .ta-settings-tab.active {
      color: #ffffff;
      background: linear-gradient(135deg, rgba(37, 99, 235, 0.34), rgba(56, 189, 248, 0.16));
      border-color: rgba(59, 130, 246, 0.78);
      box-shadow: 0 0 18px rgba(37, 99, 235, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.12);
    }

    /* Scrollable Body */
    .ta-settings-body {
      flex: 1;
      overflow-y: auto;
      padding: 16px 20px 18px;
    }

    /* Keybind Groups */
    .ta-kb-group {
      margin-bottom: 16px;
    }
    .ta-kb-group:last-child {
      margin-bottom: 0;
    }
    .ta-kb-group-title {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.16em;
      color: #60a5fa;
      margin-bottom: 8px;
      padding-left: 2px;
      text-transform: uppercase;
    }
    .ta-kb-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 12px;
    }
    @media (max-width: 600px) {
      .ta-kb-grid { grid-template-columns: 1fr; }
    }
    .ta-kb-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 12px;
      border-radius: 7px;
      background: rgba(15, 23, 42, 0.62);
      border: 1px solid rgba(148, 163, 184, 0.16);
      transition: border-color 0.14s ease, background 0.14s ease;
    }
    .ta-kb-row:hover {
      border-color: rgba(148, 163, 184, 0.36);
      background: rgba(20, 30, 52, 0.78);
    }
    .ta-kb-label {
      font-size: 12.5px;
      font-weight: 600;
      color: #e2e8f0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Tactile 3D Keycap Button */
    .ta-keycap-btn {
      min-width: 68px;
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.44);
      border-bottom: 3px solid rgba(15, 23, 42, 0.95);
      background: linear-gradient(180deg, rgba(30, 41, 59, 0.96), rgba(15, 23, 42, 0.96));
      color: #f8fafc;
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-align: center;
      cursor: pointer;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 2px 6px rgba(0, 0, 0, 0.4);
      transition: all 0.12s ease;
      flex-shrink: 0;
    }
    .ta-keycap-btn:hover {
      border-color: #60a5fa;
      color: #93c5fd;
      transform: translateY(-1px);
    }
    .ta-keycap-btn.listening {
      min-width: 106px;
      border-color: #facc15;
      border-bottom-color: #a16207;
      background: linear-gradient(180deg, rgba(234, 179, 8, 0.34), rgba(161, 98, 7, 0.42));
      color: #fef08a;
      box-shadow: 0 0 18px rgba(250, 204, 21, 0.45);
      animation: taKeyPulse 0.9s ease-in-out infinite;
    }
    @keyframes taKeyPulse {
      0%, 100% { box-shadow: 0 0 10px rgba(250, 204, 21, 0.35); }
      50% { box-shadow: 0 0 22px rgba(250, 204, 21, 0.75); }
    }

    /* Sliders & Controls Cards */
    .ta-set-stack {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ta-set-card {
      padding: 14px 16px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.62);
      border: 1px solid rgba(148, 163, 184, 0.18);
    }
    .ta-slider-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    .ta-slider-label {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 700;
      color: #f1f5f9;
      letter-spacing: 0.03em;
    }
    .ta-value-pill {
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.22);
      border: 1px solid rgba(59, 130, 246, 0.45);
      color: #93c5fd;
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 12px;
      font-weight: 800;
      min-width: 58px;
      text-align: center;
    }
    .ta-range {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(51, 65, 85, 0.85);
      outline: none;
      cursor: pointer;
    }
    .ta-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #38bdf8;
      border: 2px solid #f8fafc;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.65);
      cursor: pointer;
      transition: transform 0.12s ease;
    }
    .ta-range::-webkit-slider-thumb:hover {
      transform: scale(1.14);
    }
    .ta-range::-moz-range-thumb {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #38bdf8;
      border: 2px solid #f8fafc;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.65);
      cursor: pointer;
    }

    /* Toggle Switch Row */
    .ta-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .ta-switch {
      position: relative;
      width: 50px;
      height: 26px;
      border-radius: 999px;
      border: 1px solid rgba(148, 163, 184, 0.34);
      background: rgba(30, 41, 59, 0.9);
      cursor: pointer;
      transition: all 0.16s ease;
      padding: 0;
      flex-shrink: 0;
    }
    .ta-switch::after {
      content: '';
      position: absolute;
      top: 3px;
      left: 3px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #cbd5e1;
      transition: transform 0.16s cubic-bezier(0.16, 1, 0.3, 1), background 0.16s ease;
    }
    .ta-switch.on {
      background: rgba(34, 197, 94, 0.32);
      border-color: rgba(34, 197, 94, 0.8);
      box-shadow: 0 0 14px rgba(34, 197, 94, 0.35);
    }
    .ta-switch.on::after {
      transform: translateX(24px);
      background: #4ade80;
    }

    /* Crosshair Color Swatches + Live Preview */
    .ta-xhair-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .ta-swatches {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .ta-swatch {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 2px solid rgba(255, 255, 255, 0.22);
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;
      position: relative;
    }
    .ta-swatch:hover {
      transform: scale(1.1);
    }
    .ta-swatch.active {
      border-color: #ffffff;
      transform: scale(1.12);
      box-shadow: 0 0 16px currentColor;
    }
    .ta-xhair-preview {
      width: 96px;
      height: 64px;
      border-radius: 8px;
      background:
        radial-gradient(circle at 50% 50%, rgba(30, 41, 59, 0.72), rgba(7, 11, 20, 0.96)),
        repeating-linear-gradient(0deg, rgba(148, 163, 184, 0.06) 0 1px, transparent 1px 12px),
        repeating-linear-gradient(90deg, rgba(148, 163, 184, 0.06) 0 1px, transparent 1px 12px);
      border: 1px solid rgba(148, 163, 184, 0.3);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    /* Graphics Quality Cards */
    .ta-quality-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-top: 10px;
    }
    .ta-quality-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 14px 10px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: rgba(15, 23, 42, 0.56);
      color: #94a3b8;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .ta-quality-card:hover {
      border-color: rgba(148, 163, 184, 0.45);
      background: rgba(30, 41, 59, 0.72);
      color: #e2e8f0;
    }
    .ta-quality-card.active {
      border-color: #38bdf8;
      background: linear-gradient(180deg, rgba(37, 99, 235, 0.3), rgba(15, 23, 42, 0.85));
      color: #ffffff;
      box-shadow: 0 0 20px rgba(56, 189, 248, 0.26);
    }
    .ta-quality-bars {
      display: flex;
      align-items: flex-end;
      gap: 4px;
      height: 20px;
    }
    .ta-qbar {
      width: 6px;
      border-radius: 2px;
      background: rgba(148, 163, 184, 0.25);
    }
    .ta-quality-card.active .ta-qbar.lit {
      background: #38bdf8;
      box-shadow: 0 0 8px rgba(56, 189, 248, 0.7);
    }
    .ta-qbar.lit {
      background: #94a3b8;
    }
    .ta-quality-name {
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.1em;
    }
    .ta-quality-tag {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      opacity: 0.75;
    }

    /* Footer */
    .ta-settings-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 20px;
      background: rgba(8, 13, 24, 0.76);
      border-top: 1px solid var(--aaa-border, rgba(148, 163, 184, 0.22));
    }
    .ta-btn-reset {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 8px 14px;
      border-radius: 6px;
      border: 1px solid rgba(248, 113, 113, 0.42);
      background: rgba(220, 38, 38, 0.14);
      color: #fca5a5;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      cursor: pointer;
      transition: all 0.14s ease;
    }
    .ta-btn-reset:hover {
      background: rgba(220, 38, 38, 0.3);
      border-color: rgba(248, 113, 113, 0.78);
      color: #ffffff;
    }
    .ta-btn-done {
      padding: 8px 22px;
      border-radius: 6px;
      border: 1px solid rgba(59, 130, 246, 0.78);
      background: linear-gradient(135deg, #2563eb, #1d4ed8);
      color: #ffffff;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(37, 99, 235, 0.4);
      transition: all 0.14s ease;
    }
    .ta-btn-done:hover {
      filter: brightness(1.12);
      transform: translateY(-1px);
    }
  `;
  document.head.appendChild(style);
}

function renderMiniCrosshairSvg(color: string): string {
  return `
    <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
      <line x1="22" y1="6" x2="22" y2="16" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="22" y1="28" x2="22" y2="38" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="6" y1="22" x2="16" y2="22" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="28" y1="22" x2="38" y2="22" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="22" cy="22" r="2" fill="${color}"/>
    </svg>
  `;
}

export class SettingsPanel {
  private readonly root: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly tabButtons = new Map<SettingsTab, HTMLButtonElement>();
  private open = false;
  private activeTab: SettingsTab = 'controls';
  private settings: GameSettings;
  private listeningAction: KeyAction | null = null;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundMouseDown: (e: MouseEvent) => void;

  constructor(
    container: HTMLElement,
    private readonly options: SettingsPanelOptions = {}
  ) {
    injectStyles();
    this.settings = loadSettings();

    this.root = document.createElement('div');
    this.root.className = 'ta-settings-backdrop';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Game Settings');

    this.root.innerHTML = `
      <div class="ta-settings-modal">
        <div class="ta-settings-header">
          <div class="ta-settings-title">
            <span class="ta-settings-title-icon">${ICON_GEAR}</span>
            <span>SETTINGS</span>
          </div>
          <div class="ta-settings-header-actions">
            <button type="button" class="ta-settings-close" title="Close Settings">✕</button>
          </div>
        </div>
        <div class="ta-settings-tabs">
          <button type="button" class="ta-settings-tab active" data-tab="controls">${ICON_KEYBOARD}<span>CONTROLS</span></button>
          <button type="button" class="ta-settings-tab" data-tab="aim">${ICON_CROSSHAIR}<span>AIM &amp; MOUSE</span></button>
          <button type="button" class="ta-settings-tab" data-tab="av">${ICON_AV}<span>AUDIO &amp; VIDEO</span></button>
        </div>
        <div class="ta-settings-body"></div>
        <div class="ta-settings-footer">
          <button type="button" class="ta-btn-reset">${ICON_RESET}<span>RESET DEFAULTS</span></button>
          <button type="button" class="ta-btn-done">DONE</button>
        </div>
      </div>
    `;

    this.bodyEl = this.root.querySelector('.ta-settings-body') as HTMLDivElement;

    const tabs = this.root.querySelectorAll<HTMLButtonElement>('.ta-settings-tab');
    tabs.forEach((btn) => {
      const tab = btn.dataset.tab as SettingsTab;
      this.tabButtons.set(tab, btn);
      btn.addEventListener('click', () => {
        this.cancelListening();
        this.activeTab = tab;
        this.updateTabButtons();
        this.renderBody();
      });
    });

    const closeBtn = this.root.querySelector('.ta-settings-close') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => this.closePanel());

    const doneBtn = this.root.querySelector('.ta-btn-done') as HTMLButtonElement;
    doneBtn.addEventListener('click', () => this.closePanel());

    const resetBtn = this.root.querySelector('.ta-btn-reset') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.cancelListening();
      this.settings = resetSettings();
      this.options.onSettingsChanged?.(this.settings);
      this.renderBody();
    });

    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) {
        if (this.listeningAction) {
          this.cancelListening();
          this.renderBody();
        } else {
          this.closePanel();
        }
      }
    });

    this.boundKeyDown = (e: KeyboardEvent) => this.handleWindowKeyDown(e);
    this.boundMouseDown = (e: MouseEvent) => this.handleWindowMouseDown(e);
    window.addEventListener('keydown', this.boundKeyDown, true);
    window.addEventListener('mousedown', this.boundMouseDown, true);

    container.appendChild(this.root);
    this.renderBody();
  }

  public setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    if (!open) {
      this.cancelListening();
      this.root.classList.remove('open');
    } else {
      this.settings = loadSettings();
      this.root.classList.add('open');
      this.updateTabButtons();
      this.renderBody();
    }
  }

  public isOpen(): boolean {
    return this.open;
  }

  public toggle(): void {
    if (this.open) {
      this.closePanel();
    } else {
      this.setOpen(true);
    }
  }

  public sync(settings: GameSettings): void {
    this.settings = {
      ...settings,
      keybinds: { ...settings.keybinds },
    };
    if (this.open) {
      this.renderBody();
    }
  }

  public openTab(tab: SettingsTab): void {
    this.activeTab = tab;
    this.updateTabButtons();
    this.setOpen(true);
    this.renderBody();
  }

  public isListeningForKey(): boolean {
    return this.listeningAction !== null;
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.boundKeyDown, true);
    window.removeEventListener('mousedown', this.boundMouseDown, true);
    this.root.remove();
  }

  private closePanel(): void {
    if (!this.open) return;
    this.setOpen(false);
    this.options.onClose?.();
  }

  private cancelListening(): void {
    this.listeningAction = null;
  }

  private commitSettings(next: GameSettings): void {
    this.settings = saveSettings(next);
    this.options.onSettingsChanged?.(this.settings);
  }

  private handleWindowKeyDown(e: KeyboardEvent): void {
    if (!this.open) return;

    if (this.listeningAction) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (e.code === 'Escape') {
        this.cancelListening();
        this.renderBody();
        return;
      }

      const action = this.listeningAction;
      this.listeningAction = null;
      this.commitSettings({
        ...this.settings,
        keybinds: {
          ...this.settings.keybinds,
          [action]: e.code,
        },
      });
      this.renderBody();
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closePanel();
    }
  }

  private handleWindowMouseDown(e: MouseEvent): void {
    if (!this.open || !this.listeningAction) return;
    // Allow binding side / middle mouse buttons (MB3/MB4/MMB) while listening
    if (e.button === 1 || e.button === 3 || e.button === 4) {
      e.preventDefault();
      e.stopPropagation();
      const action = this.listeningAction;
      this.listeningAction = null;
      this.commitSettings({
        ...this.settings,
        keybinds: {
          ...this.settings.keybinds,
          [action]: `Mouse${e.button}`,
        },
      });
      this.renderBody();
    }
  }

  private updateTabButtons(): void {
    this.tabButtons.forEach((btn, tab) => {
      btn.classList.toggle('active', tab === this.activeTab);
    });
  }

  private renderBody(): void {
    if (this.activeTab === 'controls') {
      this.renderControlsTab();
    } else if (this.activeTab === 'aim') {
      this.renderAimTab();
    } else {
      this.renderAudioVideoTab();
    }
  }

  private renderControlsTab(): void {
    // Detect shared key codes across actions for clear conflict visibility
    const codeOwners = new Map<string, string[]>();
    for (const meta of KEY_ACTION_META) {
      const code = this.settings.keybinds[meta.action];
      if (!code) continue;
      const list = codeOwners.get(code) ?? [];
      list.push(meta.label);
      codeOwners.set(code, list);
    }

    const groupsHtml = GROUP_ORDER.map((group) => {
      const items = KEY_ACTION_META.filter((m) => m.group === group);
      const rows = items
        .map((item) => {
          const isListening = this.listeningAction === item.action;
          const code = this.settings.keybinds[item.action];
          const label = isListening ? 'PRESS KEY...' : formatKeyLabel(code);
          const owners = (codeOwners.get(code) ?? []).filter((l) => l !== item.label);
          const hasConflict = owners.length > 0;
          return `
            <div class="ta-kb-row">
              <span class="ta-kb-label">
                ${item.label}
                ${
                  hasConflict
                    ? `<span style="margin-left:5px;padding:1px 4px;border-radius:2px;font-size:8.5px;font-weight:900;background:rgba(234,179,8,0.22);border:1px solid rgba(250,204,21,0.55);color:#fde047;" title="Also bound to: ${owners.join(', ')}">SHARED</span>`
                    : ''
                }
              </span>
              <button
                type="button"
                class="ta-keycap-btn${isListening ? ' listening' : ''}"
                data-action="${item.action}"
                title="Click to rebind (ESC to cancel)"
              >${label}</button>
            </div>
          `;
        })
        .join('');

      return `
        <div class="ta-kb-group">
          <div class="ta-kb-group-title">${GROUP_LABELS[group]}</div>
          <div class="ta-kb-grid">${rows}</div>
        </div>
      `;
    }).join('');

    this.bodyEl.innerHTML = groupsHtml;

    const buttons = this.bodyEl.querySelectorAll<HTMLButtonElement>('.ta-keycap-btn');
    buttons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action as KeyAction;
        if (this.listeningAction === action) {
          this.listeningAction = null;
        } else {
          this.listeningAction = action;
        }
        this.renderBody();
      });
    });
  }

  private renderAimTab(): void {
    const swatchesHtml = CROSSHAIR_COLORS.map((c) => {
      const active = this.settings.crosshairColor.toLowerCase() === c.hex.toLowerCase();
      return `
        <button
          type="button"
          class="ta-swatch${active ? ' active' : ''}"
          data-color="${c.hex}"
          title="${c.name}"
          style="background:${c.hex}; color:${c.hex};"
        ></button>
      `;
    }).join('');

    this.bodyEl.innerHTML = `
      <div class="ta-set-stack">
        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">Mouse Sensitivity</span>
            <span class="ta-value-pill" id="ta-val-sens">${this.settings.mouseSensitivity.toFixed(2)}x</span>
          </div>
          <input class="ta-range" id="ta-rng-sens" type="range" min="0.2" max="3.0" step="0.05" value="${this.settings.mouseSensitivity}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">ADS Zoom Sensitivity</span>
            <span class="ta-value-pill" id="ta-val-ads">${this.settings.adsSensitivity.toFixed(2)}x</span>
          </div>
          <input class="ta-range" id="ta-rng-ads" type="range" min="0.2" max="1.2" step="0.05" value="${this.settings.adsSensitivity}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">Field of View (FOV)</span>
            <span class="ta-value-pill" id="ta-val-fov">${this.settings.fov}°</span>
          </div>
          <input class="ta-range" id="ta-rng-fov" type="range" min="65" max="100" step="1" value="${this.settings.fov}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-toggle-row">
            <span class="ta-slider-label">Invert Y-Axis</span>
            <button type="button" class="ta-switch${this.settings.invertY ? ' on' : ''}" id="ta-tgl-inverty" aria-pressed="${this.settings.invertY}"></button>
          </div>
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top" style="margin-bottom: 12px;">
            <span class="ta-slider-label">${ICON_CROSSHAIR}<span>Crosshair Reticle Color</span></span>
          </div>
          <div class="ta-xhair-row">
            <div class="ta-swatches">${swatchesHtml}</div>
            <div class="ta-xhair-preview" id="ta-xhair-preview">${renderMiniCrosshairSvg(this.settings.crosshairColor)}</div>
          </div>
        </div>
      </div>
    `;

    const sensRange = this.bodyEl.querySelector('#ta-rng-sens') as HTMLInputElement;
    const sensVal = this.bodyEl.querySelector('#ta-val-sens') as HTMLElement;
    sensRange.addEventListener('input', () => {
      const val = Number(sensRange.value);
      sensVal.textContent = `${val.toFixed(2)}x`;
      this.commitSettings({ ...this.settings, mouseSensitivity: val });
    });

    const adsRange = this.bodyEl.querySelector('#ta-rng-ads') as HTMLInputElement;
    const adsVal = this.bodyEl.querySelector('#ta-val-ads') as HTMLElement;
    adsRange.addEventListener('input', () => {
      const val = Number(adsRange.value);
      adsVal.textContent = `${val.toFixed(2)}x`;
      this.commitSettings({ ...this.settings, adsSensitivity: val });
    });

    const fovRange = this.bodyEl.querySelector('#ta-rng-fov') as HTMLInputElement;
    const fovVal = this.bodyEl.querySelector('#ta-val-fov') as HTMLElement;
    fovRange.addEventListener('input', () => {
      const val = Math.round(Number(fovRange.value));
      fovVal.textContent = `${val}°`;
      this.commitSettings({ ...this.settings, fov: val });
    });

    const invertBtn = this.bodyEl.querySelector('#ta-tgl-inverty') as HTMLButtonElement;
    invertBtn.addEventListener('click', () => {
      const next = !this.settings.invertY;
      invertBtn.classList.toggle('on', next);
      invertBtn.setAttribute('aria-pressed', String(next));
      this.commitSettings({ ...this.settings, invertY: next });
    });

    const previewEl = this.bodyEl.querySelector('#ta-xhair-preview') as HTMLElement;
    const swatches = this.bodyEl.querySelectorAll<HTMLButtonElement>('.ta-swatch');
    swatches.forEach((btn) => {
      btn.addEventListener('click', () => {
        const color = btn.dataset.color || '#22c55e';
        swatches.forEach((s) => s.classList.toggle('active', s === btn));
        previewEl.innerHTML = renderMiniCrosshairSvg(color);
        this.commitSettings({ ...this.settings, crosshairColor: color });
      });
    });
  }

  private renderAudioVideoTab(): void {
    const volPct = Math.round(this.settings.masterVolume * 100);
    const resPct = Math.round((this.settings.resolutionScale ?? 1.0) * 100);
    const brightPct = Math.round((this.settings.brightness ?? 1.05) * 100);
    const isFs = Boolean(typeof document !== 'undefined' && document.fullscreenElement);
    const effW = Math.round((window.innerWidth || 1280) * (this.settings.resolutionScale ?? 1.0));
    const effH = Math.round((window.innerHeight || 720) * (this.settings.resolutionScale ?? 1.0));

    const qualities: Array<{ id: GraphicsQuality; name: string; tag: string; bars: number }> = [
      { id: 'low', name: 'LOW', tag: 'Max FPS', bars: 1 },
      { id: 'medium', name: 'MEDIUM', tag: 'Balanced + Bloom', bars: 2 },
      { id: 'high', name: 'HIGH', tag: 'Full Shadows + FX', bars: 3 },
    ];

    const qualityCardsHtml = qualities
      .map((q) => {
        const active = this.settings.graphicsQuality === q.id;
        return `
          <button type="button" class="ta-quality-card${active ? ' active' : ''}" data-quality="${q.id}">
            <div class="ta-quality-bars">
              <span class="ta-qbar${q.bars >= 1 ? ' lit' : ''}" style="height:8px"></span>
              <span class="ta-qbar${q.bars >= 2 ? ' lit' : ''}" style="height:14px"></span>
              <span class="ta-qbar${q.bars >= 3 ? ' lit' : ''}" style="height:20px"></span>
            </div>
            <span class="ta-quality-name">${q.name}</span>
            <span class="ta-quality-tag">${q.tag}</span>
          </button>
        `;
      })
      .join('');

    this.bodyEl.innerHTML = `
      <div class="ta-set-stack">
        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">${ICON_AV}<span>Display Mode</span></span>
            <span class="ta-value-pill">${effW} × ${effH}</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
            <button type="button" class="ta-quality-card${!isFs ? ' active' : ''}" id="ta-disp-windowed" style="padding:10px;">
              <span class="ta-quality-name">WINDOWED</span>
              <span class="ta-quality-tag">Standard Browser</span>
            </button>
            <button type="button" class="ta-quality-card${isFs ? ' active' : ''}" id="ta-disp-fullscreen" style="padding:10px;">
              <span class="ta-quality-name">FULLSCREEN</span>
              <span class="ta-quality-tag">Native Resolution</span>
            </button>
          </div>
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-label">${ICON_AV}<span>Graphics Quality Preset</span></div>
          <div class="ta-quality-grid">${qualityCardsHtml}</div>
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">Resolution Scale</span>
            <span class="ta-value-pill" id="ta-val-res">${resPct}% (${effW}×${effH})</span>
          </div>
          <input class="ta-range" id="ta-rng-res" type="range" min="50" max="150" step="5" value="${resPct}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top" style="margin-bottom:8px;">
            <span class="ta-slider-label">Shadow Quality</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
            ${(['off', 'medium', 'high'] as const)
              .map(
                (s) =>
                  `<button type="button" class="ta-quality-card${this.settings.shadowQuality === s ? ' active' : ''}" data-shadow="${s}" style="padding:8px;"><span class="ta-quality-name">${s.toUpperCase()}</span></button>`
              )
              .join('')}
          </div>
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top" style="margin-bottom:8px;">
            <span class="ta-slider-label">Anti-Aliasing</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
            ${(['off', 'fxaa', 'smaa'] as const)
              .map(
                (a) =>
                  `<button type="button" class="ta-quality-card${this.settings.antiAliasing === a ? ' active' : ''}" data-aa="${a}" style="padding:8px;"><span class="ta-quality-name">${a.toUpperCase()}</span></button>`
              )
              .join('')}
          </div>
        </div>

        <div class="ta-set-card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="ta-toggle-row">
            <span class="ta-slider-label">HDR Bloom Glow</span>
            <button type="button" class="ta-switch${this.settings.bloomEnabled ? ' on' : ''}" id="ta-tgl-bloom" aria-pressed="${this.settings.bloomEnabled}"></button>
          </div>
          <div class="ta-toggle-row">
            <span class="ta-slider-label">Volumetric God-Rays</span>
            <button type="button" class="ta-switch${this.settings.volumetricsEnabled ? ' on' : ''}" id="ta-tgl-vol" aria-pressed="${this.settings.volumetricsEnabled}"></button>
          </div>
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">Brightness / Exposure</span>
            <span class="ta-value-pill" id="ta-val-bright">${brightPct}%</span>
          </div>
          <input class="ta-range" id="ta-rng-bright" type="range" min="75" max="140" step="5" value="${brightPct}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-slider-top">
            <span class="ta-slider-label">${ICON_VOLUME}<span>Master Volume</span></span>
            <span class="ta-value-pill" id="ta-val-vol">${volPct}%</span>
          </div>
          <input class="ta-range" id="ta-rng-vol" type="range" min="0" max="100" step="1" value="${volPct}" />
        </div>

        <div class="ta-set-card">
          <div class="ta-toggle-row">
            <span class="ta-slider-label">${ICON_RADAR}<span>Tactical Minimap Radar</span></span>
            <button type="button" class="ta-switch${this.settings.showMinimap ? ' on' : ''}" id="ta-tgl-minimap" aria-pressed="${this.settings.showMinimap}"></button>
          </div>
        </div>
      </div>
    `;

    const winBtn = this.bodyEl.querySelector('#ta-disp-windowed') as HTMLButtonElement;
    const fsBtn = this.bodyEl.querySelector('#ta-disp-fullscreen') as HTMLButtonElement;
    winBtn.addEventListener('click', () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      this.commitSettings({ ...this.settings, displayMode: 'windowed' });
      this.renderBody();
    });
    fsBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
      this.commitSettings({ ...this.settings, displayMode: 'fullscreen' });
      this.renderBody();
    });

    const volRange = this.bodyEl.querySelector('#ta-rng-vol') as HTMLInputElement;
    const volVal = this.bodyEl.querySelector('#ta-val-vol') as HTMLElement;
    volRange.addEventListener('input', () => {
      const pct = Math.round(Number(volRange.value));
      volVal.textContent = `${pct}%`;
      this.commitSettings({ ...this.settings, masterVolume: pct / 100 });
    });

    const resRange = this.bodyEl.querySelector('#ta-rng-res') as HTMLInputElement;
    const resVal = this.bodyEl.querySelector('#ta-val-res') as HTMLElement;
    resRange.addEventListener('input', () => {
      const pct = Math.round(Number(resRange.value));
      const sc = pct / 100;
      const rw = Math.round((window.innerWidth || 1280) * sc);
      const rh = Math.round((window.innerHeight || 720) * sc);
      resVal.textContent = `${pct}% (${rw}×${rh})`;
      this.commitSettings({ ...this.settings, resolutionScale: sc });
    });

    const brightRange = this.bodyEl.querySelector('#ta-rng-bright') as HTMLInputElement;
    const brightVal = this.bodyEl.querySelector('#ta-val-bright') as HTMLElement;
    brightRange.addEventListener('input', () => {
      const pct = Math.round(Number(brightRange.value));
      brightVal.textContent = `${pct}%`;
      this.commitSettings({ ...this.settings, brightness: pct / 100 });
    });

    const qualityCards = this.bodyEl.querySelectorAll<HTMLButtonElement>('.ta-quality-card[data-quality]');
    qualityCards.forEach((card) => {
      card.addEventListener('click', () => {
        const quality = card.dataset.quality as GraphicsQuality;
        this.commitSettings({
          ...this.settings,
          graphicsQuality: quality,
          shadowQuality: quality === 'low' ? 'off' : quality,
          bloomEnabled: quality !== 'low',
          volumetricsEnabled: quality !== 'low',
          antiAliasing: quality === 'low' ? 'off' : quality === 'high' ? 'smaa' : 'fxaa',
        });
        this.renderBody();
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-shadow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const shadowQuality = btn.dataset.shadow as 'off' | 'medium' | 'high';
        this.commitSettings({ ...this.settings, shadowQuality });
        this.renderBody();
      });
    });

    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-aa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const antiAliasing = btn.dataset.aa as 'off' | 'fxaa' | 'smaa';
        this.commitSettings({ ...this.settings, antiAliasing });
        this.renderBody();
      });
    });

    const bloomBtn = this.bodyEl.querySelector('#ta-tgl-bloom') as HTMLButtonElement;
    bloomBtn.addEventListener('click', () => {
      const next = !this.settings.bloomEnabled;
      bloomBtn.classList.toggle('on', next);
      this.commitSettings({ ...this.settings, bloomEnabled: next });
    });

    const volFxBtn = this.bodyEl.querySelector('#ta-tgl-vol') as HTMLButtonElement;
    volFxBtn.addEventListener('click', () => {
      const next = !this.settings.volumetricsEnabled;
      volFxBtn.classList.toggle('on', next);
      this.commitSettings({ ...this.settings, volumetricsEnabled: next });
    });

    const minimapBtn = this.bodyEl.querySelector('#ta-tgl-minimap') as HTMLButtonElement;
    minimapBtn.addEventListener('click', () => {
      const next = !this.settings.showMinimap;
      minimapBtn.classList.toggle('on', next);
      minimapBtn.setAttribute('aria-pressed', String(next));
      this.commitSettings({ ...this.settings, showMinimap: next });
    });
  }
}
