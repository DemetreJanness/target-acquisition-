/**
 * Headless Player Creator customization catalog & loadout definitions (ZERO Three.js imports).
 * Supports independent Enforcer (Order/Cop) and Rat (Outlaw) character styles
 * while keeping faction silhouettes & colors instantly readable.
 */

export type FaceStyleId =
  | 'visor'
  | 'goggles'
  | 'quad_nods'
  | 'balaclava'
  | 'gas_mask'
  | 'clown_mask'
  | 'skull_mask'
  | 'bandana'
  | 'aviators'
  | 'scarred'
  | 'riot_shield'
  | 'cyber_visor'
  | 'hockey_mask'
  | 'ballistic_mask';

export type HeadgearStyleId =
  | 'swat_helmet'
  | 'patrol_cap'
  | 'beanie'
  | 'beret'
  | 'boonie'
  | 'mohawk'
  | 'headset'
  | 'hood'
  | 'cowboy'
  | 'specops_dome'
  | 'slick_hair'
  | 'clean';

export type OutfitStyleId =
  | 'patrol'
  | 'heavy_swat'
  | 'plate_carrier'
  | 'heist_suit'
  | 'street_hoodie'
  | 'tracksuit'
  | 'trench_coat'
  | 'spec_ops'
  | 'armored_rig'
  | 'undercover';

export type BackGearId =
  | 'none'
  | 'tac_pack'
  | 'breach_ram'
  | 'radio_rig'
  | 'duffel_rig';

export type WeaponCamoId =
  | 'matte'
  | 'arctic'
  | 'desert'
  | 'carbon_gold'
  | 'crimson_ops'
  | 'cobalt_tac';

export interface WeaponCamoOption {
  id: WeaponCamoId;
  label: string;
  bodyHex: string;
  bodyNum: number;
  accentHex: string;
  accentNum: number;
}

export interface StyleOption<T extends string = string> {
  id: T;
  label: string;
}

export interface SkinToneOption {
  id: string;
  label: string;
  hex: string;
  num: number;
}

export interface ColorPaletteOption {
  id: string;
  label: string;
  primaryHex: string;
  primaryNum: number;
  accentHex: string;
  accentNum: number;
}

export interface PlayerCustomization {
  faceStyle: FaceStyleId;
  headgear: HeadgearStyleId;
  outfitStyle: OutfitStyleId;
  skinTone: string;
  primaryColor: string;
  accentColor: string;
  backGear: BackGearId;
  weaponCamo?: WeaponCamoId;
}

export type OperatorAppearance = PlayerCustomization;

export interface DualFactionLoadout {
  order: PlayerCustomization;
  outlaw: PlayerCustomization;
}

export const FACE_STYLES: StyleOption<FaceStyleId>[] = [
  { id: 'visor', label: 'Tactical Visor' },
  { id: 'goggles', label: 'Tactical Goggles' },
  { id: 'quad_nods', label: 'Quad-NODs' },
  { id: 'balaclava', label: 'Balaclava' },
  { id: 'gas_mask', label: 'Gas Mask' },
  { id: 'clown_mask', label: 'Heist Clown' },
  { id: 'skull_mask', label: 'Skull Mask' },
  { id: 'bandana', label: 'Bandana' },
  { id: 'aviators', label: 'Aviators' },
  { id: 'scarred', label: 'Scarred' },
  { id: 'riot_shield', label: 'Riot Shield' },
  { id: 'cyber_visor', label: 'Cyber Visor' },
  { id: 'hockey_mask', label: 'Hockey Mask' },
  { id: 'ballistic_mask', label: 'Ballistic Mask' },
];

export const HEADGEAR_STYLES: StyleOption<HeadgearStyleId>[] = [
  { id: 'swat_helmet', label: 'Tactical Helmet' },
  { id: 'patrol_cap', label: 'Patrol Cap' },
  { id: 'beanie', label: 'Beanie' },
  { id: 'beret', label: 'Beret' },
  { id: 'boonie', label: 'Boonie Hat' },
  { id: 'mohawk', label: 'Mohawk' },
  { id: 'headset', label: 'Comms Headset' },
  { id: 'hood', label: 'Tactical Hood' },
  { id: 'cowboy', label: 'Cowboy Hat' },
  { id: 'specops_dome', label: 'Spec-Ops Dome' },
  { id: 'slick_hair', label: 'Slick Hair' },
  { id: 'clean', label: 'Clean' },
];

export const OUTFIT_STYLES: StyleOption<OutfitStyleId>[] = [
  { id: 'patrol', label: 'Patrol' },
  { id: 'heavy_swat', label: 'Heavy Enforcer' },
  { id: 'plate_carrier', label: 'Plate Carrier' },
  { id: 'heist_suit', label: 'Heist Suit' },
  { id: 'street_hoodie', label: 'Street Hoodie' },
  { id: 'tracksuit', label: 'Tracksuit' },
  { id: 'trench_coat', label: 'Trench Coat' },
  { id: 'spec_ops', label: 'Spec-Ops' },
  { id: 'armored_rig', label: 'Armored Rig' },
  { id: 'undercover', label: 'Undercover' },
];

export const SKIN_TONES: SkinToneOption[] = [
  { id: 'porcelain', label: 'Porcelain', hex: '#f8d9c0', num: 0xf8d9c0 },
  { id: 'fair', label: 'Fair', hex: '#f0c4a0', num: 0xf0c4a0 },
  { id: 'warm_beige', label: 'Warm', hex: '#e0ac7e', num: 0xe0ac7e },
  { id: 'olive', label: 'Olive', hex: '#c89262', num: 0xc89262 },
  { id: 'tan', label: 'Tan', hex: '#b37848', num: 0xb37848 },
  { id: 'bronze', label: 'Bronze', hex: '#945d36', num: 0x945d36 },
  { id: 'deep_brown', label: 'Deep', hex: '#6f4226', num: 0x6f4226 },
  { id: 'espresso', label: 'Espresso', hex: '#4a2b18', num: 0x4a2b18 },
];

export const BACK_GEAR: StyleOption<BackGearId>[] = [
  { id: 'none', label: 'None' },
  { id: 'tac_pack', label: 'Tactical Pack' },
  { id: 'breach_ram', label: 'Breach Ram' },
  { id: 'radio_rig', label: 'Comms Rig' },
  { id: 'duffel_rig', label: 'Heist Duffel' },
];

export const WEAPON_CAMOS: WeaponCamoOption[] = [
  { id: 'matte', label: 'Matte Black', bodyHex: '#1f2937', bodyNum: 0x1f2937, accentHex: '#64748b', accentNum: 0x64748b },
  { id: 'arctic', label: 'Arctic Frost', bodyHex: '#e2e8f0', bodyNum: 0xe2e8f0, accentHex: '#38bdf8', accentNum: 0x38bdf8 },
  { id: 'desert', label: 'Desert Sand', bodyHex: '#c2a278', bodyNum: 0xc2a278, accentHex: '#785a32', accentNum: 0x785a32 },
  { id: 'carbon_gold', label: 'Carbon Gold', bodyHex: '#18181b', bodyNum: 0x18181b, accentHex: '#eab308', accentNum: 0xeab308 },
  { id: 'crimson_ops', label: 'Crimson Ops', bodyHex: '#7f1d1d', bodyNum: 0x7f1d1d, accentHex: '#ef4444', accentNum: 0xef4444 },
  { id: 'cobalt_tac', label: 'Cobalt Tac', bodyHex: '#1e3a8a', bodyNum: 0x1e3a8a, accentHex: '#38bdf8', accentNum: 0x38bdf8 },
];

export const ENFORCER_COLORS: ColorPaletteOption[] = [
  { id: 'cobalt', label: 'Cobalt Enforcer', primaryHex: '#2563eb', primaryNum: 0x2563eb, accentHex: '#38bdf8', accentNum: 0x38bdf8 },
  { id: 'navy', label: 'Midnight Navy', primaryHex: '#1e3a8a', primaryNum: 0x1e3a8a, accentHex: '#60a5fa', accentNum: 0x60a5fa },
  { id: 'steel', label: 'Interceptor Blue', primaryHex: '#0284c7', primaryNum: 0x0284c7, accentHex: '#bae6fd', accentNum: 0xbae6fd },
  { id: 'slate', label: 'Tactical Slate', primaryHex: '#334155', primaryNum: 0x334155, accentHex: '#38bdf8', accentNum: 0x38bdf8 },
  { id: 'royal', label: 'Enforcer Royal', primaryHex: '#1d4ed8', primaryNum: 0x1d4ed8, accentHex: '#facc15', accentNum: 0xfacc15 },
  { id: 'arctic', label: 'Arctic Precinct', primaryHex: '#3b82f6', primaryNum: 0x3b82f6, accentHex: '#e0f2fe', accentNum: 0xe0f2fe },
];

export const RAT_COLORS: ColorPaletteOption[] = [
  { id: 'crimson', label: 'Crimson Syndicate', primaryHex: '#dc2626', primaryNum: 0xdc2626, accentHex: '#facc15', accentNum: 0xfacc15 },
  { id: 'scarlet', label: 'Blood Scarlet', primaryHex: '#b91c1c', primaryNum: 0xb91c1c, accentHex: '#fb923c', accentNum: 0xfb923c },
  { id: 'ember', label: 'Molten Orange', primaryHex: '#ea580c', primaryNum: 0xea580c, accentHex: '#fde047', accentNum: 0xfde047 },
  { id: 'charcoal_red', label: 'Black-Ops Red', primaryHex: '#7f1d1d', primaryNum: 0x7f1d1d, accentHex: '#ef4444', accentNum: 0xef4444 },
  { id: 'rust', label: 'Outlaw Rust', primaryHex: '#c2410c', primaryNum: 0xc2410c, accentHex: '#f8fafc', accentNum: 0xf8fafc },
  { id: 'ruby', label: 'Heist Ruby', primaryHex: '#e11d48', primaryNum: 0xe11d48, accentHex: '#fda4af', accentNum: 0xfda4af },
];

export const DEFAULT_LOADOUT: DualFactionLoadout = {
  order: {
    faceStyle: 'quad_nods',
    headgear: 'swat_helmet',
    outfitStyle: 'heavy_swat',
    skinTone: SKIN_TONES[2].hex,
    primaryColor: ENFORCER_COLORS[0].primaryHex,
    accentColor: ENFORCER_COLORS[0].accentHex,
    backGear: 'radio_rig',
    weaponCamo: 'matte',
  },
  outlaw: {
    faceStyle: 'clown_mask',
    headgear: 'beanie',
    outfitStyle: 'heist_suit',
    skinTone: SKIN_TONES[3].hex,
    primaryColor: RAT_COLORS[0].primaryHex,
    accentColor: RAT_COLORS[0].accentHex,
    backGear: 'duffel_rig',
    weaponCamo: 'matte',
  },
};

export function hexToNumber(hex: string, fallback = 0x2563eb): number {
  const clean = hex.replace('#', '');
  const parsed = Number.parseInt(clean, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function cloneLoadout(loadout: DualFactionLoadout): DualFactionLoadout {
  return {
    order: { ...loadout.order },
    outlaw: { ...loadout.outlaw },
  };
}

export function customizationSignature(c: PlayerCustomization): string {
  return `${c.faceStyle}|${c.headgear}|${c.outfitStyle}|${c.skinTone}|${c.primaryColor}|${c.accentColor}|${c.backGear}|${c.weaponCamo ?? 'matte'}`;
}

export function randomizeCustomization(faction: 'order' | 'outlaw'): PlayerCustomization {
  const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
  const palettes = faction === 'order' ? ENFORCER_COLORS : RAT_COLORS;
  const pal = pick(palettes);
  return {
    faceStyle: pick(FACE_STYLES).id,
    headgear: pick(HEADGEAR_STYLES).id,
    outfitStyle: pick(OUTFIT_STYLES).id,
    skinTone: pick(SKIN_TONES).hex,
    primaryColor: pal.primaryHex,
    accentColor: pal.accentHex,
    backGear: pick(BACK_GEAR).id,
    weaponCamo: pick(WEAPON_CAMOS).id,
  };
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Deterministic varied styling for AI Enforcers & Rats so every squadmate and enemy
 * has a distinct tactical silhouette while preserving instant faction color readability.
 */
export function getDeterministicAICustomization(
  unitId: string,
  faction: 'order' | 'outlaw' | 'neutral',
  role?: string
): PlayerCustomization {
  if (faction === 'neutral') {
    return {
      faceStyle: 'aviators',
      headgear: role === 'vip' ? 'slick_hair' : 'clean',
      outfitStyle: role === 'vip' ? 'heist_suit' : 'undercover',
      skinTone: SKIN_TONES[hashString(unitId) % SKIN_TONES.length].hex,
      primaryColor: '#eab308',
      accentColor: '#f8fafc',
      backGear: 'none',
      weaponCamo: 'matte',
    };
  }

  const h = hashString(unitId);
  const orderFaces: FaceStyleId[] = ['visor', 'goggles', 'quad_nods', 'riot_shield', 'aviators', 'ballistic_mask', 'cyber_visor'];
  const outlawFaces: FaceStyleId[] = ['balaclava', 'clown_mask', 'skull_mask', 'bandana', 'gas_mask', 'hockey_mask', 'scarred'];
  const orderHead: HeadgearStyleId[] = ['swat_helmet', 'patrol_cap', 'beret', 'headset', 'specops_dome', 'clean'];
  const outlawHead: HeadgearStyleId[] = ['beanie', 'hood', 'mohawk', 'cowboy', 'boonie', 'slick_hair'];
  const orderOutfits: OutfitStyleId[] = ['patrol', 'heavy_swat', 'plate_carrier', 'spec_ops', 'armored_rig'];
  const outlawOutfits: OutfitStyleId[] = ['heist_suit', 'street_hoodie', 'tracksuit', 'trench_coat', 'undercover'];

  const faces = faction === 'order' ? orderFaces : outlawFaces;
  const heads = faction === 'order' ? orderHead : outlawHead;
  const outfits = faction === 'order' ? orderOutfits : outlawOutfits;
  const palettes = faction === 'order' ? ENFORCER_COLORS : RAT_COLORS;
  const pal = palettes[h % palettes.length];
  const backPool: BackGearId[] =
    role === 'breacher'
      ? ['breach_ram', 'tac_pack']
      : faction === 'order'
        ? ['none', 'radio_rig', 'tac_pack']
        : ['none', 'duffel_rig', 'tac_pack'];

  return {
    faceStyle: faces[h % faces.length],
    headgear: heads[(h >>> 4) % heads.length],
    outfitStyle: outfits[(h >>> 8) % outfits.length],
    skinTone: SKIN_TONES[(h >>> 12) % SKIN_TONES.length].hex,
    primaryColor: pal.primaryHex,
    accentColor: pal.accentHex,
    backGear: backPool[(h >>> 16) % backPool.length],
    weaponCamo: WEAPON_CAMOS[(h >>> 20) % WEAPON_CAMOS.length].id,
  };
}
