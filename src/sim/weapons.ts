export type WeaponId =
  | 'pistol'
  | 'deagle'
  | 'smg'
  | 'p90'
  | 'shotgun'
  | 'carbine'
  | 'lmg'
  | 'sniper';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  category: string;
  price: number;
  magSize: number;
  reserveAmmo: number;
  fireInterval: number;
  reloadDuration: number;
  bodyDamage: number;
  headDamage: number;
  pellets: number;
  pelletSpread: number;
  baseSpread: number;
  moveSpreadMult: number;
  recoilPitch: number;
  muzzleVelocity: number;
  moveSpeedMult?: number;
  breachesDoorsAndSoftWalls: boolean;
  penetratesSoftCover: boolean;
  penetrationDamageMult: number;
  description: string;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    name: 'USP-9MM',
    category: 'SIDEARM',
    price: 0,
    magSize: 12,
    reserveAmmo: 72,
    fireInterval: 0.145,
    reloadDuration: 1.2,
    bodyDamage: 32,
    headDamage: 105,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0026,
    moveSpreadMult: 0.45,
    recoilPitch: 0.01,
    muzzleVelocity: 105,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: false,
    penetrationDamageMult: 0,
    description: 'Razor-sharp sidearm with 1-tap headshots and tight strafe accuracy.',
  },
  deagle: {
    id: 'deagle',
    name: 'D-50 HAND CANNON',
    category: 'SIDEARM',
    price: 700,
    magSize: 7,
    reserveAmmo: 35,
    fireInterval: 0.34,
    reloadDuration: 1.55,
    bodyDamage: 68,
    headDamage: 135,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0022,
    moveSpreadMult: 0.72,
    recoilPitch: 0.036,
    muzzleVelocity: 135,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.24,
    description: 'Heavy 7-rd hand cannon. High impact & penetrates soft walls.',
  },
  smg: {
    id: 'smg',
    name: 'MP5-SD',
    category: 'SMG',
    price: 1250,
    magSize: 32,
    reserveAmmo: 160,
    fireInterval: 0.068,
    reloadDuration: 1.45,
    bodyDamage: 27,
    headDamage: 92,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0044,
    moveSpreadMult: 0.35,
    recoilPitch: 0.0075,
    muzzleVelocity: 120,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: false,
    penetrationDamageMult: 0,
    description: 'Suppressed 880 RPM CQB shredder built for slide-breaching.',
  },
  p90: {
    id: 'p90',
    name: 'P90-TR PDW',
    category: 'PDW',
    price: 2100,
    magSize: 50,
    reserveAmmo: 150,
    fireInterval: 0.066,
    reloadDuration: 2.05,
    bodyDamage: 25,
    headDamage: 88,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0038,
    moveSpreadMult: 0.25,
    recoilPitch: 0.0068,
    muzzleVelocity: 120,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: false,
    penetrationDamageMult: 0,
    description: '50-rd 900 RPM PDW with ultra-tight moving accuracy for fast CQB.',
  },
  shotgun: {
    id: 'shotgun',
    name: 'M1014 BREACHER',
    category: 'SHOTGUN',
    price: 1800,
    magSize: 8,
    reserveAmmo: 40,
    fireInterval: 0.5,
    reloadDuration: 1.95,
    bodyDamage: 22,
    headDamage: 40,
    pellets: 8,
    pelletSpread: 0.04,
    baseSpread: 0.009,
    moveSpreadMult: 0.42,
    recoilPitch: 0.048,
    muzzleVelocity: 95,
    breachesDoorsAndSoftWalls: true,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.24,
    description: '8-pellet room clearer. Breaches & wall-bangs doors & soft walls!',
  },
  carbine: {
    id: 'carbine',
    name: 'M4A1 CARBINE',
    category: 'RIFLE',
    price: 2400,
    magSize: 30,
    reserveAmmo: 120,
    fireInterval: 0.098,
    reloadDuration: 1.7,
    bodyDamage: 35,
    headDamage: 112,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0028,
    moveSpreadMult: 0.85,
    recoilPitch: 0.0135,
    muzzleVelocity: 185,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.24,
    description: 'Crisp tactical 5.56 rifle. Wall-bangs soft walls & wooden doors.',
  },
  lmg: {
    id: 'lmg',
    name: 'M249 SAW',
    category: 'LMG',
    price: 3800,
    magSize: 100,
    reserveAmmo: 200,
    fireInterval: 0.088,
    reloadDuration: 3.4,
    bodyDamage: 34,
    headDamage: 104,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0055,
    moveSpreadMult: 1.35,
    recoilPitch: 0.0145,
    muzzleVelocity: 185,
    moveSpeedMult: 0.86,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.36,
    description: '100-rd belt-fed LMG. Heavy penetration & lane suppression.',
  },
  sniper: {
    id: 'sniper',
    name: 'AWP MARKSMAN',
    category: 'SNIPER',
    price: 3800,
    magSize: 5,
    reserveAmmo: 25,
    fireInterval: 0.95,
    reloadDuration: 2.25,
    bodyDamage: 155,
    headDamage: 320,
    pellets: 1,
    pelletSpread: 0,
    baseSpread: 0.0003,
    moveSpreadMult: 2.1,
    recoilPitch: 0.072,
    muzzleVelocity: 270,
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.36,
    description: '1-shot body deletion through Kevlar, soft walls & wooden doors.',
  },
};

export const WEAPON_LIST: WeaponSpec[] = Object.values(WEAPONS);

export function getWeapon(id: WeaponId): WeaponSpec {
  return WEAPONS[id];
}
