import { assembleModularMap } from '../sim/modularMap';
import type { MapData } from '../sim/types';
import type { WeaponId } from '../sim/weapons';

const SVG_BASE =
  'xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" fill="none" aria-hidden="true"';

/**
 * Crisp AAA tactical SVG icon & faction emblem library.
 * All icons size cleanly via `1em` or via `getIconSvg(name, size, className)`.
 */
export const UI_ICONS = {
  // ── Faction Emblems ──────────────────────────────────────────────────────
  enforcerShield: `<svg ${SVG_BASE} viewBox="0 0 32 32">
    <path d="M16 2.5 5.5 6.4v8.4c0 6.8 4.4 11.9 10.5 14.7 6.1-2.8 10.5-7.9 10.5-14.7V6.4L16 2.5Z" fill="#1d4ed8" fill-opacity="0.28" stroke="#3b82f6" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 5.6 8.3 8.5v6.2c0 5.1 3.2 8.9 7.7 11.2 4.5-2.3 7.7-6.1 7.7-11.2V8.5L16 5.6Z" fill="#2563eb" fill-opacity="0.35"/>
    <path d="M16 8.8l1.95 3.95 4.35.63-3.15 3.07.74 4.34L16 18.74l-3.89 2.05.74-4.34-3.15-3.07 4.35-.63L16 8.8Z" fill="#60a5fa" stroke="#dbeafe" stroke-width="0.9" stroke-linejoin="round"/>
  </svg>`,

  ratEmblem: `<svg ${SVG_BASE} viewBox="0 0 32 32">
    <path d="M5.5 11.2C4.2 8.2 5.4 5 8.2 4.5c2.2-.4 4.1 1.1 5 3.1a10.6 10.6 0 0 1 5.6 0c.9-2 2.8-3.5 5-3.1 2.8.5 4 3.7 2.7 6.7-.5 1.2-1.3 2.1-2.1 2.8.4 1.3.6 2.7.2 4.2-1 4.1-4.8 7.5-8.6 9.3-3.8-1.8-7.6-5.2-8.6-9.3-.4-1.5-.2-2.9.2-4.2-.8-.7-1.6-1.6-2.1-2.8Z" fill="#b91c1c" fill-opacity="0.32" stroke="#ef4444" stroke-width="1.9" stroke-linejoin="round"/>
    <path d="M9.6 14.8l4.4 1.7-3.4 2.1-1-3.8Zm12.8 0-4.4 1.7 3.4 2.1 1-3.8Z" fill="#fca5a5"/>
    <path d="M14.2 21.5 16 23.8l1.8-2.3h-3.6Z" fill="#ef4444"/>
    <path d="M8.5 20.8l4.2.5m-3.4 2.4 3.6-.6m10.6-2.3-4.2.5m3.4 2.4-3.6-.6" stroke="#f87171" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`,

  // ── HUD Vitals & Combat Status ───────────────────────────────────────────
  healthCross: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6v-6Z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  </svg>`,

  armorShield: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M12 2.8 4.8 5.6v6.2c0 4.9 3.1 8.5 7.2 10.2 4.1-1.7 7.2-5.3 7.2-10.2V5.6L12 2.8Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    <path d="M12 6.8v11.4M7.8 10.5h8.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`,

  flashbang: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="8" y="6.5" width="8" height="13.5" rx="2.2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8"/>
    <path d="M10 6.5V4.2h4v2.3M14 4.2l2.8-1.4 1.2 1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12.6 9.5 9.8 13.5h2.4l-.8 3.6 3-4.2h-2.3l.5-3.4Z" fill="currentColor"/>
  </svg>`,

  smokeGrenade: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="7.5" y="9" width="7.2" height="11.5" rx="1.8" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8"/>
    <path d="M9.2 9V6.8h3.8V9M7.5 13h7.2M7.5 16.4h7.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M15.2 7.5a2.6 2.6 0 0 1 4.6 1.5 2.1 2.1 0 0 1-.8 3.9h-1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    <circle cx="15.8" cy="4.4" r="1.4" fill="currentColor" fill-opacity="0.65"/>
  </svg>`,

  vaultBag: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M8.5 7.5V6a3.5 3.5 0 0 1 7 0v1.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
    <rect x="3.5" y="7.5" width="17" height="12.5" rx="2.6" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.9"/>
    <path d="M3.8 12.2h16.4M10.2 12.2v2.6h3.6v-2.6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
  </svg>`,

  c4: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="3.5" y="6.5" width="17" height="12" rx="2" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8"/>
    <rect x="7" y="9.5" width="6.5" height="5.5" rx="1" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="16.8" cy="11.2" r="1.4" fill="#ef4444"/>
    <path d="M8.5 6.5V4.2h7v2.3M15.8 14.8h2.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,

  hostage: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="5.5" r="2.4" fill="currentColor"/>
    <path d="M6.2 7.8 8.8 11h6.4l2.6-3.2M9.2 11l-.8 9.2M14.8 11l.8 9.2M9.6 15.5h4.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  stanceStand: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="4.2" r="2.2" fill="currentColor"/>
    <path d="M12 7.2v6.6M8.6 9.8 12 8.6l3.4 1.2M10.2 21l1.8-7.2 1.8 7.2" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  stanceCrouch: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="13.5" cy="7.2" r="2.2" fill="currentColor"/>
    <path d="M12.6 10.2 10.4 14.4l4.6 1.2-1.4 4.4M10.4 14.4l-2.6 5.4M12.8 11.2l4.4 1.2" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  stanceSlide: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="7.4" cy="9.2" r="2.1" fill="currentColor"/>
    <path d="M8.6 12.2 12.4 16l7.2 1.4M12.4 16l4.4 3.4M9.8 13.4l4.4-1.6M3 19.6h5.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  ammoBullet: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M9.5 10.5V7.6C9.5 4.9 10.8 2.8 12 2.2c1.2.6 2.5 2.7 2.5 5.4v2.9h-5Z" fill="currentColor"/>
    <rect x="9" y="11.2" width="6" height="8.6" rx="0.8" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.6"/>
    <path d="M8.4 21.2h7.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  </svg>`,

  adsScope: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.9"/>
    <circle cx="12" cy="12" r="1.6" fill="currentColor"/>
    <path d="M12 2v5.2M12 16.8V22M2 12h5.2M16.8 12H22" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  </svg>`,

  radar: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="12" cy="12" r="4.8" stroke="currentColor" stroke-width="1.3" stroke-opacity="0.65"/>
    <path d="M12 12 18.4 5.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="15.4" cy="14.6" r="1.5" fill="currentColor"/>
  </svg>`,

  // ── Navigation, Menus & Controls ─────────────────────────────────────────
  play: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M6.8 4.4 19.6 12 6.8 19.6V4.4Z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  </svg>`,

  servers: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="3.5" y="4" width="17" height="6.2" rx="1.6" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <rect x="3.5" y="13.8" width="17" height="6.2" rx="1.6" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="7.2" cy="7.1" r="1.1" fill="currentColor"/>
    <circle cx="7.2" cy="16.9" r="1.1" fill="currentColor"/>
    <path d="M11 7.1h6.2M11 16.9h6.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`,

  operator: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="7.6" r="3.6" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8"/>
    <path d="M9.4 7.2h5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M4.8 20.2c.6-3.9 3.4-6.2 7.2-6.2s6.6 2.3 7.2 6.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  </svg>`,

  trophy: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M7 4h10v5.5a5 5 0 0 1-10 0V4Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M7 6H4.2v2.4A3.6 3.6 0 0 0 7.4 12M17 6h2.8v2.4a3.6 3.6 0 0 1-3.2 3.6M12 14.5v4.2M8.2 20h7.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  settings: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.9"/>
    <path d="M12 2.8v2.3M12 18.9v2.3M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.8 12h2.3M18.9 12h2.3M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="12" cy="12" r="6.8" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3.2 2.1"/>
  </svg>`,

  guide: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16.5H6.5A2.5 2.5 0 0 0 4 21V5.5Zm16 0A2.5 2.5 0 0 0 17.5 3H12v16.5h5.5A2.5 2.5 0 0 1 20 21V5.5Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`,

  download: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M12 3.5v11.2m0 0-4.2-4.2m4.2 4.2 4.2-4.2M4.5 18.5v1.4h15v-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  windows: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M3.2 5.4 11 4.2v7.2H3.2V5.4Zm9.1-1.4 8.5-1.2v8.6h-8.5V4Zm-9.1 8.8H11v7.2l-7.8-1.2v-6Zm9.1 0h8.5v8.6l-8.5-1.2v-7.4Z" fill="currentColor"/>
  </svg>`,

  apple: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M15.4 3.2c.2 1.5-.8 3-2.4 3.4-.3-1.4.7-3 2.4-3.4Zm3.4 13.7c-.6 1.4-1.4 2.8-2.6 2.8-1 0-1.4-.6-2.6-.6s-1.7.6-2.7.6c-1.2 0-2.1-1.5-2.8-2.9-1.4-2.8-1.5-6.9.8-8.2 1.1-.6 2.3-.2 3.1.2.6.3 1.1.3 1.7 0 .9-.4 2.1-.9 3.4-.2.8.4 1.4 1.1 1.8 1.9-1.9 1.1-2.1 3.7-.3 4.8.4.3.9.5 1.4.6-.2.7-.5 1.3-.8 2Z" fill="currentColor"/>
  </svg>`,

  copy: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,

  volume: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M4.5 9.2h4l5-4.2v14l-5-4.2h-4V9.2Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16.5 8.8a4.8 4.8 0 0 1 0 6.4M19 6.2a8.2 8.2 0 0 1 0 11.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,

  monitor: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="3" y="4" width="18" height="12.5" rx="2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <path d="M9 20h6M12 16.5V20" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  </svg>`,

  keyboard: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="2.5" y="5.5" width="19" height="13" rx="2.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <path d="M6 9.5h2M10 9.5h2M14 9.5h2M18 9.5h.5M6 12.5h2M10 12.5h2M14 12.5h4M8 15.5h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,

  mouse: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <rect x="6.2" y="3" width="11.6" height="18" rx="5.8" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <path d="M12 3v6.5M6.5 9.5h11" stroke="currentColor" stroke-width="1.6"/>
    <path d="M12 5.4v2.4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,

  steeringWheel: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="2.1"/>
    <circle cx="12" cy="12" r="2.2" fill="currentColor"/>
    <path d="M4.2 10.6h15.6M12 14.2v6.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  </svg>`,

  chopper: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M3.5 6.2h16M11.5 6.2v3.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
    <path d="M8.5 9.4h7.2c2.4 0 4.3 1.7 4.3 3.8v1.2c0 1.2-1 2.1-2.2 2.1H9.6l-2.4-2.2H3.5l-.8-2.6h2.2l1.2 1.2h2.4V9.4Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9.5 19.2h8.8M11.5 16.5v2.7M15.8 16.5v2.7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`,

  menu: `<svg ${SVG_BASE} viewBox="0 0 24 24">
    <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`,
} as const;

export type UIIconName = keyof typeof UI_ICONS;

/**
 * Renders any icon from `UI_ICONS` with optional custom pixel/CSS size and class name.
 */
export function getIconSvg(
  name: UIIconName,
  size?: number | string,
  className?: string
): string {
  let svg: string = UI_ICONS[name];
  if (size !== undefined) {
    const dim = typeof size === 'number' ? `${size}px` : size;
    svg = svg.replace('width="1em" height="1em"', `width="${dim}" height="${dim}"`);
  }
  if (className) {
    svg = svg.replace('<svg ', `<svg class="${className}" `);
  }
  return svg;
}

/**
 * Unmistakable side-profile vector silhouettes for every playable weapon (`viewBox="0 0 120 40"`).
 */
export const WEAPON_SILHOUETTES: Record<WeaponId, string> = {
  // USP-9MM Tactical Sidearm
  pistol: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M34 11h46v3h4v4h-4v3.5H59l-2 4.5h-9l-3.5 10.5H33l4.2-15.5H32v-6.5l2-3.5Z" fill="currentColor"/>
    <path d="M50 22h8.5l-1.5 3.8H49.5L50 22Z" fill="#0b1120" fill-opacity="0.72"/>
    <path d="M36.5 13.8h38M38 16.2h8" stroke="#0b1120" stroke-opacity="0.35" stroke-width="1.3" stroke-linecap="round"/>
    <rect x="76" y="8.8" width="3" height="2.4" rx="0.5" fill="currentColor"/>
    <rect x="35" y="8.8" width="4" height="2.4" rx="0.5" fill="currentColor"/>
  </svg>`,

  // D-50 Hand Cannon (Heavy .50 Cal Sidearm)
  deagle: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M27 9.5h59l3 3.2v5.8h-5.5l-1.5 3.2H57l-2.4 4.8h-9.4L41.5 37H29l5.2-15.5H27v-12Z" fill="currentColor"/>
    <path d="M47 21.8h9.2l-1.8 4.2h-7.8l.4-4.2Z" fill="#0b1120" fill-opacity="0.72"/>
    <path d="M31 13.5h52M33 16.5h14" stroke="#0b1120" stroke-opacity="0.38" stroke-width="1.5" stroke-linecap="round"/>
    <rect x="82" y="7.2" width="4" height="2.6" rx="0.5" fill="currentColor"/>
  </svg>`,

  // MP5-SD Suppressed Submachine Gun
  smg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M10 13.5h5v9.5h-5v-9.5Zm5 1.8h17v2.2H15v-2.2Zm0 4.6h17v1.8H15v-1.8Z" fill="currentColor" fill-opacity="0.86"/>
    <path d="M31 12.2h37l2.5 2.4h13.5v5.8H70.5L68 22.8H54l-3.2 8.8h-6.8l2.2-8.8h-6.8l-3.6 10.2h-6.8l3.5-10.2H31V12.2Z" fill="currentColor"/>
    <path d="M84 14h24.5c1.1 0 1.8.8 1.8 1.8v2.6c0 1-.7 1.8-1.8 1.8H84V14Z" fill="currentColor" fill-opacity="0.92"/>
    <path d="M61 22.8h5.8l3.8 12.2-5.6 1.5-4-13.7Z" fill="currentColor"/>
    <rect x="44" y="8.8" width="12" height="3.4" rx="1" fill="currentColor"/>
  </svg>`,

  // P90-TR Bullpup PDW (50-rd Top Mag)
  p90: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M14 14h62l6-4h14l4 5v7.5H88l-4 3.5H68l-3 5.5H54l2.5-5.5H40l-3 5.5H14V14Z" fill="currentColor"/>
    <rect x="26" y="10.2" width="44" height="3.6" rx="1" fill="currentColor" fill-opacity="0.88"/>
    <rect x="23" y="18.2" width="13" height="6.8" rx="2.5" fill="#0b1120" fill-opacity="0.7"/>
    <rect x="45" y="18.5" width="11" height="6.2" rx="2" fill="#0b1120" fill-opacity="0.7"/>
    <rect x="98" y="15.5" width="10" height="3.2" rx="0.8" fill="currentColor"/>
    <rect x="74" y="7" width="11" height="3.4" rx="0.8" fill="currentColor"/>
  </svg>`,

  // M1014 Tactical Combat Shotgun
  shotgun: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M6 15.5 26 14v8.2l-20 4.6V15.5Z" fill="currentColor"/>
    <path d="M26 14h34.5v8.2H47l-3.5 9.8h-6.6l2.8-9.8H26V14Z" fill="currentColor"/>
    <rect x="60.5" y="13.8" width="52" height="3.4" rx="0.8" fill="currentColor"/>
    <rect x="60.5" y="18.2" width="43" height="3.2" rx="0.8" fill="currentColor" fill-opacity="0.88"/>
    <rect x="65" y="17.2" width="23" height="5.4" rx="1.2" fill="currentColor"/>
    <path d="M68 18.8v2.2m4-2.2v2.2m4-2.2v2.2m4-2.2v2.2m4-2.2v2.2" stroke="#0b1120" stroke-opacity="0.45" stroke-width="1.3"/>
    <rect x="38" y="11.2" width="8.5" height="2.8" rx="0.7" fill="currentColor"/>
  </svg>`,

  // M4A1 Tactical Carbine with Holo Optic
  carbine: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M7 13.8h15l2 2.2h10.5v4.5H24l-2 4.3H7V13.8Z" fill="currentColor"/>
    <path d="M34 13.2h31v8.8H51l-3.2 10.6h-6.4l2.4-10.6h-9.8v-8.8Z" fill="currentColor"/>
    <path d="M55.5 22h6.8l2.5 11.4-6.2 1.2L55.5 22Z" fill="currentColor"/>
    <rect x="65" y="13.8" width="28" height="6.8" rx="1" fill="currentColor"/>
    <path d="M68.5 16.2h4m3 0h4m3 0h4m3 0h2.5" stroke="#0b1120" stroke-opacity="0.45" stroke-width="1.5" stroke-linecap="round"/>
    <rect x="93" y="15.8" width="17" height="2.6" fill="currentColor"/>
    <rect x="108.5" y="14.8" width="5.5" height="4.6" rx="0.7" fill="currentColor"/>
    <path d="M43 8.4h13.5v4.8H43V8.4Z" fill="currentColor"/>
    <rect x="46.5" y="9.8" width="6.5" height="2" rx="0.5" fill="#0b1120" fill-opacity="0.55"/>
    <path d="M88 10.6h3v3.2h-3v-3.2Z" fill="currentColor"/>
  </svg>`,

  // M249 SAW Belt-Fed Light Machine Gun
  lmg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M5 13h18l2.5 2.5h9.5v5.5H25l-2 4.5H5V13Z" fill="currentColor"/>
    <path d="M35 12h44v9.5H64l-2.5 11.5h-14l2.2-11.5h-4.5l-3.4 9.5h-6.4l2.6-9.5H35V12Z" fill="currentColor"/>
    <rect x="52" y="21.5" width="15" height="12" rx="1.5" fill="currentColor" fill-opacity="0.92"/>
    <rect x="79" y="13.5" width="24" height="6.8" rx="1" fill="currentColor"/>
    <rect x="103" y="15.2" width="12" height="3" rx="0.6" fill="currentColor"/>
    <path d="M46 7.5h18v4.5H46V7.5Z" stroke="currentColor" stroke-width="2" fill="none"/>
    <path d="M90 20.5 97 32M90 20.5l-4 11.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,

  // AWP Marksman Bolt-Action Rifle with Telescopic Scope & Bipod
  sniper: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" width="120" height="40" fill="none" aria-hidden="true">
    <path d="M4 15.5h26.5l3 1.5h33.5v5.5H49l-1.5 5.2H39l-2.5-3.2H26l-2.5 3.6H4V15.5Z" fill="currentColor"/>
    <rect x="11" y="19.5" width="12" height="4.4" rx="1.6" fill="#0b1120" fill-opacity="0.65"/>
    <rect x="11" y="13" width="12.5" height="2.4" rx="0.8" fill="currentColor"/>
    <rect x="67" y="16.2" width="41" height="2.8" fill="currentColor"/>
    <rect x="107.5" y="14.6" width="8.5" height="6" rx="1" fill="currentColor"/>
    <rect x="49.5" y="22.5" width="7.2" height="7.5" rx="0.8" fill="currentColor"/>
    <path d="M35 8.5h8l2.5 1.4h15l3-2h11.5v6.4H63.5l-3-1.6h-15l-2.5 1.2h-8V8.5Z" fill="currentColor"/>
    <path d="M46 13.8v3.2M59 13.8v3.2" stroke="currentColor" stroke-width="2"/>
    <path d="M84 19.2 91.5 29.5M84 19.2l-3 10.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
};

/**
 * Returns a sized weapon silhouette SVG for HUD cards, Buy Menu, and killfeeds.
 */
export function getWeaponSilhouetteSvg(
  weaponId: WeaponId,
  width: number | string = 120,
  height: number | string = 40,
  className = ''
): string {
  const base = WEAPON_SILHOUETTES[weaponId] ?? WEAPON_SILHOUETTES.carbine;
  const wStr = typeof width === 'number' ? `${width}` : width;
  const hStr = typeof height === 'number' ? `${height}` : height;
  let svg = base.replace('width="120" height="40"', `width="${wStr}" height="${hStr}"`);
  if (className) {
    svg = svg.replace('<svg ', `<svg class="${className}" `);
  }
  return svg;
}

// Memoized map blueprint SVG cache (keyed by seed) so 25-map selector renders instantaneously
const blueprintSvgCache = new Map<number, string>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildBlueprintBody(map: MapData): string {
  const parts: string[] = [];

  // 1. Blueprint dark background + subtle 5m tactical grid
  parts.push('<rect x="-20" y="-20" width="40" height="40" fill="#09111f"/>');
  const gridLines: string[] = [];
  for (let g = -15; g <= 15; g += 5) {
    gridLines.push(`M${g} -20V20M-20 ${g}H20`);
  }
  parts.push(
    `<path d="${gridLines.join('')}" stroke="#1e293b" stroke-width="0.22" stroke-opacity="0.85"/>`
  );

  // 2. Building interior footprint highlight
  const bf = map.buildingFootprint;
  parts.push(
    `<rect x="${round2(bf.minX)}" y="${round2(bf.minZ)}" width="${round2(bf.maxX - bf.minX)}" height="${round2(bf.maxZ - bf.minZ)}" fill="#1e3a5f" fill-opacity="0.26" stroke="#38bdf8" stroke-opacity="0.28" stroke-width="0.22"/>`
  );

  // 3. Green Extraction Bay
  const ez = map.extractionZone;
  parts.push(
    `<rect x="${round2(ez.minX)}" y="${round2(ez.minZ)}" width="${round2(ez.maxX - ez.minX)}" height="${round2(ez.maxZ - ez.minZ)}" fill="#16a34a" fill-opacity="0.34" stroke="#22c55e" stroke-width="0.4" stroke-dasharray="1.1 0.6"/>`
  );

  // 4. Walls, cover, pillars, soft walls, perimeter & getaway van
  for (const c of map.colliders) {
    const x = round2(c.minX);
    const y = round2(c.minZ);
    const w = round2(Math.max(0.28, c.maxX - c.minX));
    const h = round2(Math.max(0.28, c.maxZ - c.minZ));

    if (c.kind === 'van') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.4" fill="#1e293b" stroke="#38bdf8" stroke-width="0.32"/>`
      );
    } else if (c.kind === 'soft_wall') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#cbd5e1" stroke="#f97316" stroke-width="0.24"/>`
      );
    } else if (c.kind === 'cover') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#475569" fill-opacity="0.82" stroke="#64748b" stroke-width="0.16"/>`
      );
    } else if (c.kind === 'pillar') {
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#64748b" stroke="#94a3b8" stroke-width="0.18"/>`
      );
    } else if (c.kind === 'perimeter') {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#334155"/>`);
    } else {
      // Main concrete walls
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#94a3b8"/>`);
    }
  }

  // 5. Orange breach doors (crisp high-contrast lines)
  for (const d of map.doors) {
    const half = d.width * 0.5;
    if (d.axis === 'horizontal') {
      const x1 = round2(d.centerPos.x - half);
      const x2 = round2(d.centerPos.x + half);
      const y = round2(d.centerPos.z);
      parts.push(
        `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#f97316" stroke-width="0.68" stroke-linecap="round"/>`
      );
    } else {
      const x = round2(d.centerPos.x);
      const y1 = round2(d.centerPos.z - half);
      const y2 = round2(d.centerPos.z + half);
      parts.push(
        `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="#f97316" stroke-width="0.68" stroke-linecap="round"/>`
      );
    }
  }

  // 6. Subtle spawn indicator dots (Attackers = red/blue Staging, Defenders = interior)
  for (const sp of map.attackerSpawns.slice(0, 3)) {
    parts.push(
      `<circle cx="${round2(sp.x)}" cy="${round2(sp.z)}" r="0.58" fill="#38bdf8" fill-opacity="0.85"/>`
    );
  }
  for (const sp of map.defenderSpawns.slice(0, 4)) {
    parts.push(
      `<circle cx="${round2(sp.x)}" cy="${round2(sp.z)}" r="0.55" fill="#ef4444" fill-opacity="0.78"/>`
    );
  }

  // 7. Bright Green Vault Bag Objective Beacon
  const ox = round2(map.objectiveSpawn.x);
  const oz = round2(map.objectiveSpawn.z);
  parts.push(
    `<circle cx="${ox}" cy="${oz}" r="2.0" fill="#22c55e" fill-opacity="0.22" stroke="#4ade80" stroke-width="0.34"/>`
  );
  parts.push(
    `<rect x="${round2(ox - 0.72)}" y="${round2(oz - 0.72)}" width="1.44" height="1.44" transform="rotate(45 ${ox} ${oz})" fill="#4ade80" stroke="#dcfce7" stroke-width="0.22"/>`
  );

  // Outer blueprint frame
  parts.push(
    '<rect x="-19.8" y="-19.8" width="39.6" height="39.6" fill="none" stroke="#334155" stroke-width="0.4"/>'
  );

  return parts.join('');
}

/**
 * Generates a cached, super-crisp architectural floorplan blueprint thumbnail SVG
 * (`viewBox="-20 -20 40 40"`) for any map seed in `MAP_CATALOG`, showing actual walls,
 * cover blocks, orange breach doors, green Vault Bag objective, and green Extraction Bay.
 */
export function renderMapBlueprintSvg(
  seed: number,
  options?: { width?: number | string; height?: number | string; className?: string }
): string {
  let body = blueprintSvgCache.get(seed);
  if (!body) {
    const map = assembleModularMap(seed);
    body = buildBlueprintBody(map);
    blueprintSvgCache.set(seed, body);
  }

  const wAttr = options?.width !== undefined ? ` width="${options.width}"` : ' width="100%"';
  const hAttr = options?.height !== undefined ? ` height="${options.height}"` : ' height="100%"';
  const clsAttr = options?.className ? ` class="${options.className}"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 40 40"${wAttr}${hAttr}${clsAttr} preserveAspectRatio="xMidYMid meet" aria-hidden="true">${body}</svg>`;
}
