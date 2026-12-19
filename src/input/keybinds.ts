/**
 * Real Game Settings & Rebindable Keybindings Store.
 * Zero Three.js dependencies; safe to import in browser or Node tests.
 */

export type KeyAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'crouchSlide'
  | 'jumpVault'
  | 'reload'
  | 'interact'
  | 'squadOrder'
  | 'goCode'
  | 'regroup'
  | 'flashbang'
  | 'smoke'
  | 'leanLeft'
  | 'leanRight'
  | 'toggleView'
  | 'buyMenu'
  | 'seatSwap'
  | 'serverBrowser'
  | 'creator'
  | 'ranks';

export type KeyBindings = Record<KeyAction, string>;

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type CrosshairColor = '#22c55e' | '#38bdf8' | '#facc15' | '#ffffff' | '#f43f5e';

export interface CrosshairColorOption {
  hex: CrosshairColor;
  name: string;
}

export const CROSSHAIR_COLORS: readonly CrosshairColorOption[] = [
  { hex: '#22c55e', name: 'Tactical Green' },
  { hex: '#38bdf8', name: 'Cyber Cyan' },
  { hex: '#facc15', name: 'Signal Gold' },
  { hex: '#ffffff', name: 'Pure White' },
  { hex: '#f43f5e', name: 'Crimson Red' },
] as const;

export interface GameSettings {
  keybinds: KeyBindings;
  mouseSensitivity: number;
  adsSensitivity: number;
  invertY: boolean;
  fov: number;
  masterVolume: number;
  graphicsQuality: GraphicsQuality;
  crosshairColor: string;
  showMinimap: boolean;
}

export type KeyActionGroup = 'MOVEMENT' | 'COMBAT' | 'TACTICAL' | 'INTERFACE';

export interface KeyActionMeta {
  action: KeyAction;
  label: string;
  group: KeyActionGroup;
}

export const KEY_ACTION_META: readonly KeyActionMeta[] = [
  { action: 'moveForward', label: 'Move Forward', group: 'MOVEMENT' },
  { action: 'moveBack', label: 'Move Back', group: 'MOVEMENT' },
  { action: 'moveLeft', label: 'Strafe Left', group: 'MOVEMENT' },
  { action: 'moveRight', label: 'Strafe Right', group: 'MOVEMENT' },
  { action: 'sprint', label: 'Sprint / NOS', group: 'MOVEMENT' },
  { action: 'crouchSlide', label: 'Crouch / Slide', group: 'MOVEMENT' },
  { action: 'jumpVault', label: 'Jump / Vault / Drift', group: 'MOVEMENT' },
  { action: 'leanLeft', label: 'Lean Left', group: 'MOVEMENT' },
  { action: 'leanRight', label: 'Lean Right', group: 'MOVEMENT' },
  { action: 'reload', label: 'Reload Weapon', group: 'COMBAT' },
  { action: 'interact', label: 'Interact / Breach', group: 'COMBAT' },
  { action: 'flashbang', label: 'Flashbang', group: 'COMBAT' },
  { action: 'smoke', label: 'Smoke Grenade', group: 'COMBAT' },
  { action: 'seatSwap', label: 'Vehicle Seat Swap', group: 'COMBAT' },
  { action: 'squadOrder', label: 'Squad Order', group: 'TACTICAL' },
  { action: 'goCode', label: 'Execute Go-Code', group: 'TACTICAL' },
  { action: 'regroup', label: 'Squad Regroup', group: 'TACTICAL' },
  { action: 'toggleView', label: 'FPS / Top-Down View', group: 'TACTICAL' },
  { action: 'buyMenu', label: 'CS Buy Menu', group: 'INTERFACE' },
  { action: 'serverBrowser', label: 'Server Browser', group: 'INTERFACE' },
  { action: 'creator', label: 'Operator Creator', group: 'INTERFACE' },
  { action: 'ranks', label: 'Ranks & 470 Badges', group: 'INTERFACE' },
] as const;

export const DEFAULT_KEYBINDS: KeyBindings = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouchSlide: 'KeyC',
  jumpVault: 'Space',
  reload: 'KeyR',
  interact: 'KeyE',
  squadOrder: 'KeyF',
  goCode: 'KeyG',
  regroup: 'KeyQ',
  flashbang: 'KeyX',
  smoke: 'KeyH',
  leanLeft: 'KeyZ',
  leanRight: 'KeyV',
  toggleView: 'Tab',
  buyMenu: 'KeyU',
  seatSwap: 'KeyV',
  serverBrowser: 'KeyB',
  creator: 'KeyK',
  ranks: 'KeyL',
};

export const DEFAULT_SETTINGS: GameSettings = {
  keybinds: { ...DEFAULT_KEYBINDS },
  mouseSensitivity: 1.0,
  adsSensitivity: 0.55,
  invertY: false,
  fov: 74,
  masterVolume: 0.8,
  graphicsQuality: 'medium',
  crosshairColor: '#22c55e',
  showMinimap: true,
};

const STORAGE_KEY = 'target_acquisition_settings_v1';

type SettingsListener = (settings: GameSettings) => void;
const listeners = new Set<SettingsListener>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function cloneSettings(s: GameSettings): GameSettings {
  return {
    ...s,
    keybinds: { ...s.keybinds },
  };
}

function normalizeSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  const base = cloneSettings(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;

  if (raw.keybinds && typeof raw.keybinds === 'object') {
    const actions = Object.keys(DEFAULT_KEYBINDS) as KeyAction[];
    for (const action of actions) {
      const code = raw.keybinds[action];
      if (typeof code === 'string' && code.trim().length > 0) {
        base.keybinds[action] = code.trim();
      }
    }
  }

  if (typeof raw.mouseSensitivity === 'number' && Number.isFinite(raw.mouseSensitivity)) {
    base.mouseSensitivity = Math.round(clamp(raw.mouseSensitivity, 0.2, 3.0) * 100) / 100;
  }
  if (typeof raw.adsSensitivity === 'number' && Number.isFinite(raw.adsSensitivity)) {
    base.adsSensitivity = Math.round(clamp(raw.adsSensitivity, 0.2, 1.2) * 100) / 100;
  }
  if (typeof raw.invertY === 'boolean') {
    base.invertY = raw.invertY;
  }
  if (typeof raw.fov === 'number' && Number.isFinite(raw.fov)) {
    base.fov = Math.round(clamp(raw.fov, 65, 100));
  }
  if (typeof raw.masterVolume === 'number' && Number.isFinite(raw.masterVolume)) {
    base.masterVolume = Math.round(clamp(raw.masterVolume, 0, 1) * 100) / 100;
  }
  if (
    raw.graphicsQuality === 'low' ||
    raw.graphicsQuality === 'medium' ||
    raw.graphicsQuality === 'high'
  ) {
    base.graphicsQuality = raw.graphicsQuality;
  }
  if (typeof raw.crosshairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.crosshairColor)) {
    base.crosshairColor = raw.crosshairColor.toLowerCase();
  }
  if (typeof raw.showMinimap === 'boolean') {
    base.showMinimap = raw.showMinimap;
  }

  return base;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

let cachedSettings: GameSettings | null = null;

/**
 * Loads saved settings from localStorage (falling back cleanly to DEFAULT_SETTINGS).
 */
export function loadSettings(): GameSettings {
  if (cachedSettings) {
    return cloneSettings(cachedSettings);
  }

  const storage = getSafeStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GameSettings>;
        cachedSettings = normalizeSettings(parsed);
        return cloneSettings(cachedSettings);
      }
    } catch {
      // Ignore corrupt localStorage payload
    }
  }

  cachedSettings = cloneSettings(DEFAULT_SETTINGS);
  return cloneSettings(cachedSettings);
}

/**
 * Saves settings to localStorage and notifies all active subscribers.
 */
export function saveSettings(settings: GameSettings): GameSettings {
  const normalized = normalizeSettings(settings);
  cachedSettings = normalized;

  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / private browsing errors
    }
  }

  for (const fn of listeners) {
    try {
      fn(cloneSettings(normalized));
    } catch {
      // Isolate listener errors
    }
  }

  return cloneSettings(normalized);
}

/**
 * Resets all keybindings and settings to factory defaults, saves, and notifies subscribers.
 */
export function resetSettings(): GameSettings {
  return saveSettings(cloneSettings(DEFAULT_SETTINGS));
}

/**
 * Subscribes to live settings updates. Returns an unsubscribe callback.
 */
export function subscribeSettings(fn: SettingsListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Formats a KeyboardEvent.code (or mouse token) into a crisp visual keycap label.
 */
export function formatKeyLabel(code: string): string {
  if (!code) return '—';

  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad')) {
    return `NUM ${code.slice(6).toUpperCase()}`;
  }
  if (/^F\d{1,2}$/.test(code)) {
    return code;
  }

  const map: Record<string, string> = {
    Space: 'SPACE',
    Tab: 'TAB',
    ShiftLeft: 'SHIFT',
    ShiftRight: 'R-SHIFT',
    ControlLeft: 'CTRL',
    ControlRight: 'R-CTRL',
    AltLeft: 'ALT',
    AltRight: 'R-ALT',
    MetaLeft: 'WIN',
    MetaRight: 'R-WIN',
    CapsLock: 'CAPS',
    Enter: 'ENTER',
    Escape: 'ESC',
    Backspace: 'BKSP',
    Delete: 'DEL',
    Insert: 'INS',
    Home: 'HOME',
    End: 'END',
    PageUp: 'PGUP',
    PageDown: 'PGDN',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Mouse0: 'LMB',
    Mouse1: 'MMB',
    Mouse2: 'RMB',
    Mouse3: 'MB4',
    Mouse4: 'MB5',
  };

  return map[code] ?? code.toUpperCase();
}
