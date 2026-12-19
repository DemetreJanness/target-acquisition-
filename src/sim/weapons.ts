export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'carbine' | 'sniper';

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
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: false,
    penetrationDamageMult: 0,
    description: 'Razor-sharp sidearm with 1-tap headshots and tight strafe accuracy.',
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
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: false,
    penetrationDamageMult: 0,
    description: 'Suppressed 880 RPM CQB shredder built for slide-breaching.',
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
    breachesDoorsAndSoftWalls: true,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.55,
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
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.55,
    description: 'Crisp tactical 5.56 rifle. Wall-bangs soft walls & wooden doors.',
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
    breachesDoorsAndSoftWalls: false,
    penetratesSoftCover: true,
    penetrationDamageMult: 0.58,
    description: '1-shot body deletion through Kevlar, soft walls & wooden doors.',
  },
};

export const WEAPON_LIST: WeaponSpec[] = Object.values(WEAPONS);

export function getWeapon(id: WeaponId): WeaponSpec {
  return WEAPONS[id];
}
