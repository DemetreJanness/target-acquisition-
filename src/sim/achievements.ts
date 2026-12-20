/**
 * Target Acquisition — Achievement Catalog, Evaluation & Ranked Tier System.
 * Pure simulation/domain module: ZERO Three.js or DOM imports.
 */

export type AchievementCategory =
  | 'COMBAT'
  | 'WEAPONS'
  | 'BREACHING'
  | 'MAPS'
  | 'PURSUIT'
  | 'MORAL'
  | 'ECONOMY'
  | 'RANKED'
  | 'SPECTATOR'
  | 'SPECIAL';

export const ACHIEVEMENT_CATEGORIES: readonly AchievementCategory[] = [
  'COMBAT',
  'WEAPONS',
  'BREACHING',
  'MAPS',
  'PURSUIT',
  'MORAL',
  'ECONOMY',
  'RANKED',
  'SPECTATOR',
  'SPECIAL',
] as const;

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  COMBAT: 'Combat Mastery',
  WEAPONS: 'Weapons Arsenal',
  BREACHING: 'CQB Breaching',
  MAPS: '25-Map Mastery',
  PURSUIT: 'Hot Pursuit',
  MORAL: 'Moral Standing & Normies',
  ECONOMY: 'Heist Economy',
  RANKED: 'Ranked Ladder',
  SPECTATOR: 'Active Spectator',
  SPECIAL: 'Special Feats',
};

export type AchievementRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';

export const RARITY_POINTS: Record<AchievementRarity, number> = {
  COMMON: 10,
  RARE: 25,
  EPIC: 50,
  LEGENDARY: 100,
};

export const RARITY_COLORS: Record<AchievementRarity, string> = {
  COMMON: '#9aa7b8',
  RARE: '#4cc9f0',
  EPIC: '#b56bff',
  LEGENDARY: '#ffbe3d',
};

export interface PlayerAccountStats {
  kills: number;
  deaths: number;
  headshots: number;
  assists: number;
  wins: number;
  losses: number;
  matchesPlayed: number;
  roundsWon: number;
  winStreakBest: number;
  vaultBagsExtracted: number;
  highwayEscapes: number;
  takedowns: number;
  nearMisses: number;
  driftSeconds: number;
  nosBoosts: number;
  topSpeedKmh: number;
  softWallsBreached: number;
  doorsBreached: number;
  flashbangBlinds: number;
  camerasDestroyed: number;
  lasersDisarmed: number;
  normiesRescued: number;
  normieCasualties: number;
  enforcerRounds: number;
  ratRounds: number;
  cashEarned: number;
  doubleOrNothingBest: number;
  spectatorPowersUsed: number;
  mapsPlayedCount: number;
  mapsWonCount: number;
  elo: number;
  peakElo: number;
  pistolKills: number;
  smgKills: number;
  shotgunKills: number;
  carbineKills: number;
  sniperKills: number;
  flawlessRounds: number;
  clutchesWon: number;
  squadOrdersIssued: number;
  playtimeMinutes: number;
  hostagesRescued: number;
  wallBangKills: number;
  adrenalineStreaks: number;
  smokesDeployed: number;
  scopedSniperHeadshots: number;
  c4Breaches: number;
  fourActEscapes: number;
  bigAirJumps: number;
  maxChaseCombo: number;
  choppersSurvived: number;
  syncDoorBreaches: number;
  captainOrdersIssued: number;
}

export function createDefaultStats(): PlayerAccountStats {
  return {
    kills: 0,
    deaths: 0,
    headshots: 0,
    assists: 0,
    wins: 0,
    losses: 0,
    matchesPlayed: 0,
    roundsWon: 0,
    winStreakBest: 0,
    vaultBagsExtracted: 0,
    highwayEscapes: 0,
    takedowns: 0,
    nearMisses: 0,
    driftSeconds: 0,
    nosBoosts: 0,
    topSpeedKmh: 0,
    softWallsBreached: 0,
    doorsBreached: 0,
    flashbangBlinds: 0,
    camerasDestroyed: 0,
    lasersDisarmed: 0,
    normiesRescued: 0,
    normieCasualties: 0,
    enforcerRounds: 0,
    ratRounds: 0,
    cashEarned: 0,
    doubleOrNothingBest: 0,
    spectatorPowersUsed: 0,
    mapsPlayedCount: 0,
    mapsWonCount: 0,
    elo: 1000,
    peakElo: 1000,
    pistolKills: 0,
    smgKills: 0,
    shotgunKills: 0,
    carbineKills: 0,
    sniperKills: 0,
    flawlessRounds: 0,
    clutchesWon: 0,
    squadOrdersIssued: 0,
    playtimeMinutes: 0,
    hostagesRescued: 0,
    wallBangKills: 0,
    adrenalineStreaks: 0,
    smokesDeployed: 0,
    scopedSniperHeadshots: 0,
    c4Breaches: 0,
    fourActEscapes: 0,
    bigAirJumps: 0,
    maxChaseCombo: 0,
    choppersSurvived: 0,
    syncDoorBreaches: 0,
    captainOrdersIssued: 0,
  };
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  points: number;
  rarity: AchievementRarity;
  statKey: keyof PlayerAccountStats;
  threshold: number;
}

interface LadderStep {
  threshold: number;
  title: string;
  rarity?: AchievementRarity;
  description?: string;
}

function defaultRarityForStep(index: number, total: number): AchievementRarity {
  const ratio = (index + 1) / Math.max(1, total);
  if (ratio <= 0.35) return 'COMMON';
  if (ratio <= 0.68) return 'RARE';
  if (ratio <= 0.88) return 'EPIC';
  return 'LEGENDARY';
}

function buildLadder(
  idPrefix: string,
  category: AchievementCategory,
  statKey: keyof PlayerAccountStats,
  describe: (threshold: number) => string,
  steps: readonly LadderStep[]
): AchievementDef[] {
  return steps.map((step, index) => {
    const rarity = step.rarity ?? defaultRarityForStep(index, steps.length);
    return {
      id: `${idPrefix}_${step.threshold}`,
      title: step.title,
      description: step.description ?? describe(step.threshold),
      category,
      points: RARITY_POINTS[rarity],
      rarity,
      statKey,
      threshold: step.threshold,
    };
  });
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

// ---------------------------------------------------------------------------
// 1. COMBAT MASTERY (62 achievements)
// ---------------------------------------------------------------------------
const COMBAT_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'combat_kills',
    'COMBAT',
    'kills',
    (n) => `Eliminate ${fmt(n)} hostile ${n === 1 ? 'operator' : 'operators'} in tactical combat.`,
    [
      { threshold: 1, title: 'First Contact' },
      { threshold: 5, title: 'Live Fire Qualification' },
      { threshold: 10, title: 'Pointman' },
      { threshold: 25, title: 'Room Sweeper' },
      { threshold: 50, title: 'Hard Charger' },
      { threshold: 100, title: 'Centurion of Steel' },
      { threshold: 150, title: 'Sector Cleanser' },
      { threshold: 250, title: 'Lethal Asset' },
      { threshold: 400, title: 'Contract Eliminator' },
      { threshold: 600, title: 'Silent Reaper' },
      { threshold: 850, title: 'Urban Predator' },
      { threshold: 1100, title: 'High-Value Threat' },
      { threshold: 1500, title: 'Iron Trigger' },
      { threshold: 2000, title: 'Two Thousand Down' },
      { threshold: 3000, title: 'Apex Executioner' },
      { threshold: 5000, title: 'Ghost of the Corridor' },
      { threshold: 7500, title: 'Living Ballistic Myth' },
      { threshold: 10000, title: 'Target Acquisition Legend' },
    ]
  ),
  ...buildLadder(
    'combat_headshots',
    'COMBAT',
    'headshots',
    (n) => `Land ${fmt(n)} lethal ${n === 1 ? 'headshot' : 'headshots'}.`,
    [
      { threshold: 1, title: 'Helmet Dink' },
      { threshold: 5, title: 'Clean Sight Picture' },
      { threshold: 10, title: 'One-Tap Discipline' },
      { threshold: 20, title: 'Crown Taker' },
      { threshold: 35, title: 'Cranium Calibration' },
      { threshold: 50, title: 'Crosshair Placement' },
      { threshold: 75, title: 'Surgical Precision' },
      { threshold: 100, title: 'Century of Dinks' },
      { threshold: 150, title: 'Optic Neurosurgeon' },
      { threshold: 250, title: 'Zero Wasted Brass' },
      { threshold: 400, title: 'Head-Level Instinct' },
      { threshold: 600, title: 'Laser Reticle' },
      { threshold: 1000, title: 'Millimeter Marksman' },
      { threshold: 1500, title: 'Instant Lights Out' },
      { threshold: 2500, title: 'Human Aimbot' },
      { threshold: 5000, title: 'Golden Dink Immortal' },
    ]
  ),
  ...buildLadder(
    'combat_assists',
    'COMBAT',
    'assists',
    (n) => `Record ${fmt(n)} combat ${n === 1 ? 'assist' : 'assists'} supporting squadmates.`,
    [
      { threshold: 1, title: 'Crossfire Setup' },
      { threshold: 5, title: 'Wingman Protocol' },
      { threshold: 15, title: 'Suppressing Fire' },
      { threshold: 30, title: 'Tag Team Operator' },
      { threshold: 50, title: 'Force Multiplier' },
      { threshold: 100, title: 'Tactical Enabler' },
      { threshold: 200, title: 'Fireteam Backbone' },
      { threshold: 350, title: 'Orchestrator of Fire' },
      { threshold: 500, title: 'Squad Lifeline' },
      { threshold: 1000, title: 'Supreme Support Specialist' },
    ]
  ),
  ...buildLadder(
    'combat_rounds_won',
    'COMBAT',
    'roundsWon',
    (n) => `Win ${fmt(n)} tactical ${n === 1 ? 'round' : 'rounds'}.`,
    [
      { threshold: 1, title: 'First Round on the Board' },
      { threshold: 5, title: 'Momentum Builder' },
      { threshold: 15, title: 'Round Closer' },
      { threshold: 30, title: 'Objective Driven' },
      { threshold: 50, title: 'Half-Century Victor' },
      { threshold: 100, title: 'Centurion of Rounds' },
      { threshold: 200, title: 'Relentless Finisher' },
      { threshold: 350, title: 'Campaign Veteran' },
      { threshold: 500, title: 'Five Hundred Secured' },
      { threshold: 1000, title: 'Unstoppable Force' },
    ]
  ),
  ...buildLadder(
    'combat_clutches',
    'COMBAT',
    'clutchesWon',
    (n) => `Win ${fmt(n)} last-operator-standing ${n === 1 ? 'clutch' : 'clutches'}.`,
    [
      { threshold: 1, title: 'Ice in the Veins' },
      { threshold: 3, title: 'Solo Survivor' },
      { threshold: 5, title: 'Against All Odds' },
      { threshold: 10, title: 'Clutch Factor' },
      { threshold: 20, title: 'Last Hope Standing' },
      { threshold: 35, title: 'One Versus World' },
      { threshold: 50, title: 'Nerves of Titanium' },
      { threshold: 100, title: 'God of the Clutch' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 2. WEAPONS ARSENAL — ALL 5 CS GUNS (75 achievements: 15 per weapon)
// ---------------------------------------------------------------------------
const WEAPON_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'wpn_pistol',
    'WEAPONS',
    'pistolKills',
    (n) => `Score ${fmt(n)} ${n === 1 ? 'kill' : 'kills'} with the USP-9MM sidearm.`,
    [
      { threshold: 1, title: 'USP-9MM: First Draw' },
      { threshold: 5, title: 'USP-9MM: Eco Round Starter' },
      { threshold: 10, title: 'USP-9MM: Crisp Trigger' },
      { threshold: 20, title: 'USP-9MM: Sidearm Specialist' },
      { threshold: 35, title: 'USP-9MM: Strafe Shooter' },
      { threshold: 50, title: 'USP-9MM: Pocket Handcannon' },
      { threshold: 75, title: 'USP-9MM: Pistol Round King' },
      { threshold: 100, title: 'USP-9MM: Centurion' },
      { threshold: 150, title: 'USP-9MM: Eco Executioner' },
      { threshold: 225, title: 'USP-9MM: Nine-Millimeter Maestro' },
      { threshold: 325, title: 'USP-9MM: Backup Plan Master' },
      { threshold: 450, title: 'USP-9MM: Quickdraw Phantom' },
      { threshold: 650, title: 'USP-9MM: Silver Slide' },
      { threshold: 1000, title: 'USP-9MM: Grandmaster' },
      { threshold: 1500, title: 'USP-9MM: Mythic Gunslinger' },
    ]
  ),
  ...buildLadder(
    'wpn_smg',
    'WEAPONS',
    'smgKills',
    (n) => `Score ${fmt(n)} ${n === 1 ? 'kill' : 'kills'} with the MP5-SD suppressed SMG.`,
    [
      { threshold: 1, title: 'MP5-SD: Whispered First' },
      { threshold: 5, title: 'MP5-SD: Quiet Entry' },
      { threshold: 10, title: 'MP5-SD: Slide-Breach Cadet' },
      { threshold: 25, title: 'MP5-SD: High-RPM Sweeper' },
      { threshold: 45, title: 'MP5-SD: Corridor Shredder' },
      { threshold: 75, title: 'MP5-SD: Suppressed Storm' },
      { threshold: 110, title: 'MP5-SD: CQB Buzzsaw' },
      { threshold: 160, title: 'MP5-SD: Run-and-Gun Ace' },
      { threshold: 225, title: 'MP5-SD: Silent Cyclone' },
      { threshold: 325, title: 'MP5-SD: Submachine Virtuoso' },
      { threshold: 450, title: 'MP5-SD: 880 RPM Menace' },
      { threshold: 650, title: 'MP5-SD: Night-Ops Ghost' },
      { threshold: 900, title: 'MP5-SD: Velvet Thunder' },
      { threshold: 1300, title: 'MP5-SD: Grandmaster' },
      { threshold: 2000, title: 'MP5-SD: Phantom of the Mag' },
    ]
  ),
  ...buildLadder(
    'wpn_shotgun',
    'WEAPONS',
    'shotgunKills',
    (n) => `Score ${fmt(n)} ${n === 1 ? 'kill' : 'kills'} with the M1014 Breacher shotgun.`,
    [
      { threshold: 1, title: 'M1014: Buckshot Baptism' },
      { threshold: 5, title: 'M1014: Doorway Cleaner' },
      { threshold: 10, title: 'M1014: Twelve-Gauge Greeting' },
      { threshold: 20, title: 'M1014: Tight Choke' },
      { threshold: 35, title: 'M1014: Room Clearer' },
      { threshold: 55, title: 'M1014: Close-Quarters Thunder' },
      { threshold: 80, title: 'M1014: Shell Shock' },
      { threshold: 120, title: 'M1014: Breach & Sweep' },
      { threshold: 175, title: 'M1014: Eight-Pellet Verdict' },
      { threshold: 250, title: 'M1014: Trench Sweeper' },
      { threshold: 350, title: 'M1014: Scattergun Sovereign' },
      { threshold: 500, title: 'M1014: Hallway Demolition' },
      { threshold: 700, title: 'M1014: Red Shell Reign' },
      { threshold: 1000, title: 'M1014: Grandmaster' },
      { threshold: 1500, title: 'M1014: Apex Room Eraser' },
    ]
  ),
  ...buildLadder(
    'wpn_carbine',
    'WEAPONS',
    'carbineKills',
    (n) => `Score ${fmt(n)} ${n === 1 ? 'kill' : 'kills'} with the M4A1 Carbine.`,
    [
      { threshold: 1, title: 'M4A1: Rifleman Ready' },
      { threshold: 10, title: 'M4A1: Controlled Burst' },
      { threshold: 25, title: 'M4A1: Tactical 5.56' },
      { threshold: 50, title: 'M4A1: Recoil Tamer' },
      { threshold: 85, title: 'M4A1: Angle Holder' },
      { threshold: 125, title: 'M4A1: First-Shot Laser' },
      { threshold: 180, title: 'M4A1: Entry Fragger' },
      { threshold: 250, title: 'M4A1: Rifle Anchor' },
      { threshold: 350, title: 'M4A1: Spray Transfer Pro' },
      { threshold: 500, title: 'M4A1: Five-Hundred Carbine' },
      { threshold: 700, title: 'M4A1: Steel Receiver' },
      { threshold: 1000, title: 'M4A1: Millennial Rifleman' },
      { threshold: 1400, title: 'M4A1: Spec-Ops Standard' },
      { threshold: 2000, title: 'M4A1: Grandmaster' },
      { threshold: 3000, title: 'M4A1: Immortal Carbineer' },
    ]
  ),
  ...buildLadder(
    'wpn_sniper',
    'WEAPONS',
    'sniperKills',
    (n) => `Score ${fmt(n)} ${n === 1 ? 'kill' : 'kills'} with the AWP Marksman sniper rifle.`,
    [
      { threshold: 1, title: 'AWP: First Bolt Cycle' },
      { threshold: 5, title: 'AWP: Sightline Locked' },
      { threshold: 10, title: 'AWP: Long-Hallway Watcher' },
      { threshold: 20, title: 'AWP: Kevlar Piercer' },
      { threshold: 35, title: 'AWP: Quickscope Reflex' },
      { threshold: 55, title: 'AWP: One Shot, One Drop' },
      { threshold: 80, title: 'AWP: Vapor Trail' },
      { threshold: 120, title: 'AWP: Overwatch Ace' },
      { threshold: 175, title: 'AWP: Flick-Shot Virtuoso' },
      { threshold: 250, title: 'AWP: Highway Interdictor' },
      { threshold: 350, title: 'AWP: Ballistic Oracle' },
      { threshold: 500, title: 'AWP: Five-Hundred Scoped' },
      { threshold: 750, title: 'AWP: Deadeye Sovereign' },
      { threshold: 1100, title: 'AWP: Grandmaster' },
      { threshold: 1600, title: 'AWP: God of the Long Angle' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 3. CQB BREACHING & GADGETS (60 achievements)
// ---------------------------------------------------------------------------
const BREACHING_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'breach_softwalls',
    'BREACHING',
    'softWallsBreached',
    (n) => `Breach ${fmt(n)} destructible soft ${n === 1 ? 'wall' : 'walls'}.`,
    [
      { threshold: 1, title: 'Make Your Own Door' },
      { threshold: 3, title: 'Drywall Demolition' },
      { threshold: 5, title: 'New Line of Sight' },
      { threshold: 10, title: 'Flank Architect' },
      { threshold: 20, title: 'Plaster & Dust' },
      { threshold: 35, title: 'Structural Realignment' },
      { threshold: 50, title: 'Wall-Eater' },
      { threshold: 75, title: 'Blueprints Optional' },
      { threshold: 110, title: 'Sledgehammer Mindset' },
      { threshold: 160, title: 'Open-Plan Tactician' },
      { threshold: 250, title: 'Master of Destruction' },
      { threshold: 400, title: 'Zero Walls Left Standing' },
    ]
  ),
  ...buildLadder(
    'breach_doors',
    'BREACHING',
    'doorsBreached',
    (n) => `Kick, blast, or breach ${fmt(n)} tactical ${n === 1 ? 'door' : 'doors'}.`,
    [
      { threshold: 1, title: 'Knock Knock' },
      { threshold: 5, title: 'Hinge Breaker' },
      { threshold: 10, title: 'Dynamic Entry' },
      { threshold: 20, title: 'No Warrant Needed' },
      { threshold: 35, title: 'Splinter Specialist' },
      { threshold: 50, title: 'Threshold Dominator' },
      { threshold: 80, title: 'Shock & Awe Entry' },
      { threshold: 120, title: 'Master Breacher' },
      { threshold: 175, title: 'Doorframe Destroyer' },
      { threshold: 250, title: 'Unstoppable Entry Team' },
      { threshold: 375, title: 'Iron Boot Legend' },
      { threshold: 550, title: 'Lord of the Breach' },
    ]
  ),
  ...buildLadder(
    'breach_flashbangs',
    'BREACHING',
    'flashbangBlinds',
    (n) => `Blind ${fmt(n)} hostile ${n === 1 ? 'operator' : 'operators'} with flashbangs.`,
    [
      { threshold: 1, title: 'Whiteout!' },
      { threshold: 5, title: 'Bang & Clear' },
      { threshold: 10, title: 'Retina Seared' },
      { threshold: 20, title: 'Pop-Flash Prodigy' },
      { threshold: 35, title: 'Blinding Light' },
      { threshold: 50, title: 'Stun Grenadier' },
      { threshold: 80, title: 'Solar Flare' },
      { threshold: 120, title: 'Flashpoint Master' },
      { threshold: 175, title: 'Tactical Supernova' },
      { threshold: 250, title: 'Zero Visibility' },
      { threshold: 375, title: 'Phosphor Phantom' },
      { threshold: 500, title: 'God of the Pop-Flash' },
    ]
  ),
  ...buildLadder(
    'breach_cameras',
    'BREACHING',
    'camerasDestroyed',
    (n) => `Shoot out ${fmt(n)} security ${n === 1 ? 'camera' : 'cameras'}.`,
    [
      { threshold: 1, title: 'No Witnesses' },
      { threshold: 3, title: 'Lens Shattered' },
      { threshold: 5, title: 'Off the Grid' },
      { threshold: 10, title: 'CCTV Blackout' },
      { threshold: 20, title: 'Signal Lost' },
      { threshold: 35, title: 'Blind Spot Creator' },
      { threshold: 50, title: 'Surveillance Slayer' },
      { threshold: 80, title: 'Ghost on Tape' },
      { threshold: 120, title: 'Static Feed Specialist' },
      { threshold: 175, title: 'Dark Corridor' },
      { threshold: 250, title: 'Anti-Intel Virtuoso' },
      { threshold: 400, title: 'Total Media Blackout' },
    ]
  ),
  ...buildLadder(
    'breach_lasers',
    'BREACHING',
    'lasersDisarmed',
    (n) => `Disarm or bypass ${fmt(n)} laser security ${n === 1 ? 'grid' : 'grids'}.`,
    [
      { threshold: 1, title: 'Red Beam Cut' },
      { threshold: 3, title: 'Steady Hands' },
      { threshold: 5, title: 'Wire Snipper' },
      { threshold: 10, title: 'Vault Infiltrator' },
      { threshold: 20, title: 'Tripwire Ghost' },
      { threshold: 35, title: 'Circuit Breaker' },
      { threshold: 50, title: 'Laser Grid Hacker' },
      { threshold: 75, title: 'Silent Bypass' },
      { threshold: 110, title: 'Security Nightmare' },
      { threshold: 160, title: 'Master Safe-Cracker' },
      { threshold: 240, title: 'Untouchable Intruder' },
      { threshold: 350, title: 'Phantom Technician' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 4. 25-MAP MASTERY (50 achievements: 25 Played + 25 Won)
// ---------------------------------------------------------------------------
const MAP_PLAYED_TITLES: readonly string[] = [
  'Sector 01: First Deployment',
  'Sector 02: Second Ground',
  'Sector 03: Tri-Zone Scout',
  'Sector 04: Quadrant Runner',
  'Sector 05: Five-Map Tour',
  'Sector 06: Field Surveyor',
  'Sector 07: Lucky Seven Ops',
  'Sector 08: Urban Cartographer',
  'Sector 09: Nine-Sector Roamer',
  'Sector 10: Double-Digit Explorer',
  'Sector 11: Perimeter Nomad',
  'Sector 12: Dozen Drops',
  'Sector 13: Unlucky for Them',
  'Sector 14: Tactical Sightseer',
  'Sector 15: Fifteen-Zone Veteran',
  'Sector 16: Compass Calibrated',
  'Sector 17: Deep Recon Operative',
  'Sector 18: Blueprint Memorizer',
  'Sector 19: Nearly Everywhere',
  'Sector 20: Twenty-Map Globetrotter',
  'Sector 21: Master of Angles',
  'Sector 22: All-Terrain Tactician',
  'Sector 23: Final Stretch Scout',
  'Sector 24: One Sector Left',
  'Sector 25: Full 25-Map Atlas',
];

const MAP_WON_TITLES: readonly string[] = [
  'Conquest 01: Maiden Victory',
  'Conquest 02: Twin Triumphs',
  'Conquest 03: Hat-Trick Territory',
  'Conquest 04: Four Corners Cleared',
  'Conquest 05: Five-Map Conqueror',
  'Conquest 06: Six-Sector Sweep',
  'Conquest 07: Seven Strongholds',
  'Conquest 08: Octagon Dominator',
  'Conquest 09: Nine-Zone Sovereign',
  'Conquest 10: Ten-Map Warlord',
  'Conquest 11: Eleven Flags Raised',
  'Conquest 12: Dirty Dozen Victor',
  'Conquest 13: Thirteen Sectors Taken',
  'Conquest 14: Chokepoint Commander',
  'Conquest 15: Fifteen-Map Champion',
  'Conquest 16: Grid-Wide Dominance',
  'Conquest 17: Seventeen Strong',
  'Conquest 18: Theater Strategist',
  'Conquest 19: Nineteen Vaults Cleared',
  'Conquest 20: Twenty-Map Overlord',
  'Conquest 21: Blackjack Conqueror',
  'Conquest 22: Unrivaled Cartographer',
  'Conquest 23: Twenty-Three Fallen',
  'Conquest 24: Penultimate Triumph',
  'Conquest 25: Supreme 25-Map Master',
];

const MAP_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'maps_played',
    'MAPS',
    'mapsPlayedCount',
    (n) => `Deploy onto ${n} distinct ${n === 1 ? 'map' : 'maps'} from the 25-map catalog.`,
    MAP_PLAYED_TITLES.map((title, i) => ({ threshold: i + 1, title }))
  ),
  ...buildLadder(
    'maps_won',
    'MAPS',
    'mapsWonCount',
    (n) => `Secure victory on ${n} distinct ${n === 1 ? 'map' : 'maps'} from the 25-map catalog.`,
    MAP_WON_TITLES.map((title, i) => ({ threshold: i + 1, title }))
  ),
];

// ---------------------------------------------------------------------------
// 5. NFS HOT PURSUIT (60 achievements)
// ---------------------------------------------------------------------------
const PURSUIT_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'pursuit_escapes',
    'PURSUIT',
    'highwayEscapes',
    (n) => `Complete ${fmt(n)} high-speed highway ${n === 1 ? 'escape' : 'escapes'}.`,
    [
      { threshold: 1, title: 'Clean Getaway' },
      { threshold: 3, title: 'Outrunning the Sirens' },
      { threshold: 5, title: 'Wheelman on Call' },
      { threshold: 10, title: 'Redline Fugitive' },
      { threshold: 18, title: 'Heat Level Survivor' },
      { threshold: 30, title: 'Interstate Phantom' },
      { threshold: 45, title: 'Unseen in the Rearview' },
      { threshold: 65, title: 'Midnight Driver' },
      { threshold: 90, title: 'Most Wanted Escapist' },
      { threshold: 125, title: 'Highway Houdini' },
      { threshold: 175, title: 'Untouchable Wheelman' },
      { threshold: 250, title: 'Hot Pursuit Immortal' },
    ]
  ),
  ...buildLadder(
    'pursuit_takedowns',
    'PURSUIT',
    'takedowns',
    (n) => `Execute ${fmt(n)} vehicular ${n === 1 ? 'takedown' : 'takedowns'} during Hot Pursuit.`,
    [
      { threshold: 1, title: 'PIT Maneuver' },
      { threshold: 3, title: 'Fender Bender' },
      { threshold: 5, title: 'Guardrail Slam' },
      { threshold: 10, title: 'Road Enforcer' },
      { threshold: 20, title: 'Steel Rammer' },
      { threshold: 35, title: 'Wrecking Ball' },
      { threshold: 55, title: 'Interceptor Ace' },
      { threshold: 80, title: 'Asphalt Gladiator' },
      { threshold: 120, title: 'Highway Crusher' },
      { threshold: 175, title: 'Totaled Fleet' },
      { threshold: 250, title: 'Apex Interceptor' },
      { threshold: 400, title: 'Burnout Sovereign' },
    ]
  ),
  ...buildLadder(
    'pursuit_nearmisses',
    'PURSUIT',
    'nearMisses',
    (n) => `Thread ${fmt(n)} high-speed traffic ${n === 1 ? 'near miss' : 'near misses'}.`,
    [
      { threshold: 1, title: 'Paint Trade' },
      { threshold: 5, title: 'Thread the Needle' },
      { threshold: 15, title: 'Lane Splitter' },
      { threshold: 30, title: 'Mirror Clipper' },
      { threshold: 50, title: 'Traffic Weaver' },
      { threshold: 85, title: 'Razor Margin' },
      { threshold: 130, title: 'Inches from Disaster' },
      { threshold: 200, title: 'Rush-Hour Demon' },
      { threshold: 300, title: 'Oncoming Fearless' },
      { threshold: 450, title: 'Slalom Virtuoso' },
      { threshold: 700, title: 'Zero-Collision Myth' },
      { threshold: 1000, title: 'God of the Gap' },
    ]
  ),
  ...buildLadder(
    'pursuit_drift',
    'PURSUIT',
    'driftSeconds',
    (n) => `Accumulate ${fmt(n)} total seconds drifting sideways at speed.`,
    [
      { threshold: 5, title: 'First Kickout' },
      { threshold: 15, title: 'Smoking Rubber' },
      { threshold: 30, title: 'Sideways Specialist' },
      { threshold: 60, title: 'One Minute Sideways' },
      { threshold: 120, title: 'Apex Hairpin' },
      { threshold: 240, title: 'Counter-Steer Artist' },
      { threshold: 420, title: 'Tire Shredder' },
      { threshold: 600, title: 'Ten Minutes of Drift' },
      { threshold: 900, title: 'Slip-Angle Master' },
      { threshold: 1500, title: 'Drift King' },
      { threshold: 2400, title: 'Perpetual Oversteer' },
      { threshold: 3600, title: 'One Hour Sideways Legend' },
    ]
  ),
  ...buildLadder(
    'pursuit_nos',
    'PURSUIT',
    'nosBoosts',
    (n) => `Fire ${fmt(n)} Nitrous Oxide (NOS) ${n === 1 ? 'boost' : 'boosts'} on the highway.`,
    [
      { threshold: 1, title: 'Blue Flame Ignition' },
      { threshold: 5, title: 'Nitrous Addict' },
      { threshold: 15, title: 'Afterburner Kick' },
      { threshold: 30, title: 'Tunnel Vision' },
      { threshold: 50, title: 'Boost Junkie' },
      { threshold: 85, title: 'Supercharged Escape' },
      { threshold: 130, title: 'Cyan Exhaust Trail' },
      { threshold: 200, title: 'Mach-One Wannabe' },
      { threshold: 300, title: 'Bottle Burner' },
      { threshold: 450, title: 'Warp-Speed Wheelman' },
      { threshold: 700, title: 'Nitrous Overlord' },
      { threshold: 1000, title: 'Sonic Boom Legend' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 6. MORAL STANDING & NORMIES (40 achievements)
// ---------------------------------------------------------------------------
const MORAL_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'moral_normies_rescued',
    'MORAL',
    'normiesRescued',
    (n) => `Safely rescue or protect ${fmt(n)} civilian ${n === 1 ? 'Normie' : 'Normies'}.`,
    [
      { threshold: 1, title: 'Good Samaritan' },
      { threshold: 3, title: 'Civilian Shield' },
      { threshold: 5, title: 'Safe Corridor' },
      { threshold: 10, title: 'Guardian Angel' },
      { threshold: 20, title: 'Peacekeeper' },
      { threshold: 35, title: 'By the Book' },
      { threshold: 50, title: 'Beacon of Order' },
      { threshold: 75, title: 'City Protector' },
      { threshold: 110, title: 'Hero of the Normies' },
      { threshold: 160, title: 'Exemplary Conduct' },
      { threshold: 240, title: 'Savior of the Street' },
      { threshold: 350, title: 'Saint of Target Acquisition' },
    ]
  ),
  ...buildLadder(
    'moral_normie_casualties',
    'MORAL',
    'normieCasualties',
    (n) => `Incur ${fmt(n)} civilian Normie ${n === 1 ? 'casualty' : 'casualties'} (infamy milestone).`,
    [
      { threshold: 1, title: 'Collateral Incident' },
      { threshold: 3, title: 'Trigger Discipline Warning' },
      { threshold: 5, title: 'Internal Affairs Review' },
      { threshold: 10, title: 'Loose Cannon' },
      { threshold: 20, title: 'Menace to the Public' },
      { threshold: 35, title: 'No-Go Zone' },
      { threshold: 50, title: 'Public Enemy #1' },
      { threshold: 100, title: 'Infamous Outlaw' },
    ]
  ),
  ...buildLadder(
    'moral_enforcer_rounds',
    'MORAL',
    'enforcerRounds',
    (n) => `Finish ${fmt(n)} ${n === 1 ? 'round' : 'rounds'} with Enforcer moral standing.`,
    [
      { threshold: 1, title: 'Badge of Honor' },
      { threshold: 3, title: 'Lawful Operator' },
      { threshold: 5, title: 'Upholder of Order' },
      { threshold: 10, title: 'Sworn Enforcer' },
      { threshold: 20, title: 'Iron Discipline' },
      { threshold: 35, title: 'Shield of the Law' },
      { threshold: 50, title: 'Gold-Star Enforcer' },
      { threshold: 80, title: 'Pillar of Justice' },
      { threshold: 125, title: 'Supreme Enforcer' },
      { threshold: 200, title: 'Unbreakable Paladin' },
    ]
  ),
  ...buildLadder(
    'moral_rat_rounds',
    'MORAL',
    'ratRounds',
    (n) => `Finish ${fmt(n)} ${n === 1 ? 'round' : 'rounds'} with Rat moral standing.`,
    [
      { threshold: 1, title: 'First Double-Cross' },
      { threshold: 3, title: 'Back-Alley Whisper' },
      { threshold: 5, title: 'Shady Reputation' },
      { threshold: 10, title: 'Certified Rat' },
      { threshold: 20, title: 'Underworld Informant' },
      { threshold: 35, title: 'Trust Nobody' },
      { threshold: 50, title: 'King of the Gutter' },
      { threshold: 80, title: 'Shadow Syndicate' },
      { threshold: 125, title: 'Mastermind Rat' },
      { threshold: 200, title: 'Phantom of Betrayal' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 7. HEIST ECONOMY (36 achievements)
// ---------------------------------------------------------------------------
const ECONOMY_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'econ_cash',
    'ECONOMY',
    'cashEarned',
    (n) => `Earn a lifetime total of $${fmt(n)} in tactical heist payouts.`,
    [
      { threshold: 1000, title: 'First Grand' },
      { threshold: 2500, title: 'Buy-Round Ready' },
      { threshold: 5000, title: 'Full Kit Funded' },
      { threshold: 10000, title: 'Ten-K Operator' },
      { threshold: 20000, title: 'Cash Flow Positive' },
      { threshold: 35000, title: 'Armory Sponsor' },
      { threshold: 50000, title: 'Fifty-Grand Earner' },
      { threshold: 75000, title: 'High-Stakes Contractor' },
      { threshold: 100000, title: 'Six-Figure Tactician' },
      { threshold: 150000, title: 'Vault Banker' },
      { threshold: 250000, title: 'Quarter-Million Score' },
      { threshold: 400000, title: 'Syndicate Financier' },
      { threshold: 650000, title: 'Black-Market Mogul' },
      { threshold: 1000000, title: 'Heist Millionaire' },
      { threshold: 2000000, title: 'Multi-Million Mastermind' },
      { threshold: 5000000, title: 'Five-Million Kingpin' },
    ]
  ),
  ...buildLadder(
    'econ_vault_bags',
    'ECONOMY',
    'vaultBagsExtracted',
    (n) => `Extract ${fmt(n)} vault loot ${n === 1 ? 'bag' : 'bags'} successfully.`,
    [
      { threshold: 1, title: 'Bag Secured' },
      { threshold: 3, title: 'Clean Extraction' },
      { threshold: 5, title: 'Heavy Lifter' },
      { threshold: 10, title: 'Vault Runner' },
      { threshold: 20, title: 'Loot Courier' },
      { threshold: 35, title: 'Gold-Bar Express' },
      { threshold: 50, title: 'Fifty Bags Out' },
      { threshold: 80, title: 'Armored Van Filler' },
      { threshold: 120, title: 'Master Thief' },
      { threshold: 175, title: 'Vault Emptier' },
      { threshold: 250, title: 'Grand Larceny Ace' },
      { threshold: 400, title: 'Legendary Heist Ghost' },
    ]
  ),
  ...buildLadder(
    'econ_don',
    'ECONOMY',
    'doubleOrNothingBest',
    (n) => `Reach a ${n}x Double or Nothing streak in a single run.`,
    [
      { threshold: 1, title: 'Let It Ride' },
      { threshold: 2, title: 'Double Down' },
      { threshold: 3, title: 'Triple Threat Stakes' },
      { threshold: 4, title: 'High Roller' },
      { threshold: 5, title: 'Five-Deep Gambler' },
      { threshold: 7, title: 'Lucky Seven Multiplier' },
      { threshold: 10, title: 'Tenfold Jackpot' },
      { threshold: 15, title: 'House Breaker' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 8. RANKED LADDER (36 achievements)
// ---------------------------------------------------------------------------
const RANKED_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'ranked_elo',
    'RANKED',
    'peakElo',
    (n) => `Reach a peak competitive rating of ${fmt(n)} ELO.`,
    [
      { threshold: 1050, title: 'Bronze Contender', rarity: 'COMMON' },
      { threshold: 1100, title: 'Silver Promotion', rarity: 'COMMON' },
      { threshold: 1200, title: 'Silver Elite', rarity: 'COMMON' },
      { threshold: 1300, title: 'Gold Promotion', rarity: 'RARE' },
      { threshold: 1400, title: 'Gold Vanguard', rarity: 'RARE' },
      { threshold: 1500, title: 'Platinum Promotion', rarity: 'RARE' },
      { threshold: 1600, title: 'Platinum Specialist', rarity: 'RARE' },
      { threshold: 1700, title: 'Diamond Promotion', rarity: 'EPIC' },
      { threshold: 1800, title: 'Diamond Sharpshooter', rarity: 'EPIC' },
      { threshold: 1900, title: 'Master Promotion', rarity: 'EPIC' },
      { threshold: 2000, title: 'Two-Thousand Club', rarity: 'EPIC' },
      { threshold: 2150, title: 'Apex Promotion', rarity: 'LEGENDARY' },
      { threshold: 2400, title: 'Apex Predator', rarity: 'LEGENDARY' },
      { threshold: 2600, title: 'Global #1 Contender', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'ranked_wins',
    'RANKED',
    'wins',
    (n) => `Win ${fmt(n)} full competitive ${n === 1 ? 'match' : 'matches'}.`,
    [
      { threshold: 1, title: 'First Victory' },
      { threshold: 3, title: 'Warming Up' },
      { threshold: 5, title: 'Five-Win Foundation' },
      { threshold: 10, title: 'Proven Winner' },
      { threshold: 20, title: 'Match Closer' },
      { threshold: 35, title: 'Ladder Climber' },
      { threshold: 50, title: 'Fifty-Match Champion' },
      { threshold: 75, title: 'Seasoned Competitor' },
      { threshold: 110, title: 'Dominant Force' },
      { threshold: 160, title: 'Elite Tactician' },
      { threshold: 250, title: 'Hall of Fame Victor' },
      { threshold: 400, title: 'Undisputed Legend' },
    ]
  ),
  ...buildLadder(
    'ranked_matches',
    'RANKED',
    'matchesPlayed',
    (n) => `Complete ${fmt(n)} competitive ${n === 1 ? 'match' : 'matches'}.`,
    [
      { threshold: 1, title: 'Into the Fray' },
      { threshold: 5, title: 'Placement Ready' },
      { threshold: 10, title: 'Regular Competitor' },
      { threshold: 25, title: 'Quarter-Century Queue' },
      { threshold: 50, title: 'Dedicated Operator' },
      { threshold: 100, title: 'Centurion of the Ladder' },
      { threshold: 175, title: 'Ranked Grinder' },
      { threshold: 275, title: 'Iron Stamina' },
      { threshold: 400, title: 'Lifetime Competitor' },
      { threshold: 600, title: 'Eternal Queue Veteran' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 9. ACTIVE SPECTATOR (15 achievements)
// ---------------------------------------------------------------------------
const SPECTATOR_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'spec_powers',
    'SPECTATOR',
    'spectatorPowersUsed',
    (n) => `Activate ${fmt(n)} Active Spectator tactical ${n === 1 ? 'power' : 'powers'}.`,
    [
      { threshold: 1, title: 'Eye in the Sky' },
      { threshold: 3, title: 'Backseat Tactician' },
      { threshold: 5, title: 'Drone Operator' },
      { threshold: 10, title: 'Overwatch Support' },
      { threshold: 18, title: 'Remote Saboteur' },
      { threshold: 30, title: 'Puppet Master' },
      { threshold: 45, title: 'Ghost in the Machine' },
      { threshold: 65, title: 'Tactical Director' },
      { threshold: 90, title: 'All-Seeing Observer' },
      { threshold: 125, title: 'Command Center Ace' },
      { threshold: 175, title: 'Signal Manipulator' },
      { threshold: 250, title: 'Invisible Hand' },
      { threshold: 350, title: 'Omniscient Coordinator' },
      { threshold: 500, title: 'Grand Architect of Chaos' },
      { threshold: 750, title: 'Deity of the Spec-Cam' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 10. SPECIAL FEATS (36 achievements)
// ---------------------------------------------------------------------------
const SPECIAL_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'special_flawless',
    'SPECIAL',
    'flawlessRounds',
    (n) => `Complete ${fmt(n)} flawless ${n === 1 ? 'round' : 'rounds'} without taking a death.`,
    [
      { threshold: 1, title: 'Untouched' },
      { threshold: 3, title: 'Clean Sheet' },
      { threshold: 5, title: 'Zero Scratches' },
      { threshold: 10, title: 'Flawless Execution' },
      { threshold: 20, title: 'Bulletproof Ghost' },
      { threshold: 35, title: 'Perfectionist' },
      { threshold: 50, title: 'Immaculate Record' },
      { threshold: 100, title: 'Untouchable Sovereign' },
    ]
  ),
  ...buildLadder(
    'special_winstreak',
    'SPECIAL',
    'winStreakBest',
    (n) => `Achieve a competitive win streak of ${n} consecutive matches.`,
    [
      { threshold: 2, title: 'Back-to-Back' },
      { threshold: 3, title: 'Three-Peat' },
      { threshold: 5, title: 'On Fire' },
      { threshold: 7, title: 'Seven Straight' },
      { threshold: 10, title: 'Unstoppable Ten' },
      { threshold: 15, title: 'Fifteen-Win Dynasty' },
      { threshold: 20, title: 'Twenty Without Mercy' },
      { threshold: 30, title: 'Thirty-Win Myth' },
    ]
  ),
  ...buildLadder(
    'special_topspeed',
    'SPECIAL',
    'topSpeedKmh',
    (n) => `Reach a top pursuit velocity of ${n} km/h on the highway.`,
    [
      { threshold: 140, title: 'Highway Cruiser', rarity: 'COMMON' },
      { threshold: 180, title: 'Speeding Ticket', rarity: 'COMMON' },
      { threshold: 220, title: 'Supercar Territory', rarity: 'RARE' },
      { threshold: 260, title: 'Interceptor Outrun', rarity: 'RARE' },
      { threshold: 300, title: 'Three-Hundred Club', rarity: 'EPIC' },
      { threshold: 340, title: 'Terminal Velocity', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'special_orders',
    'SPECIAL',
    'squadOrdersIssued',
    (n) => `Issue ${fmt(n)} tactical squad ${n === 1 ? 'order' : 'orders'} or Go-Codes.`,
    [
      { threshold: 1, title: 'First Command' },
      { threshold: 5, title: 'Fireteam Lead' },
      { threshold: 15, title: 'Synchronized Breach' },
      { threshold: 35, title: 'Go-Code Maestro' },
      { threshold: 75, title: 'Field Commander' },
      { threshold: 150, title: 'Tactical Captain' },
      { threshold: 300, title: 'Strike Force General' },
      { threshold: 600, title: 'Supreme Strategist' },
    ]
  ),
  ...buildLadder(
    'special_playtime',
    'SPECIAL',
    'playtimeMinutes',
    (n) => `Log ${fmt(n)} minutes of active operational deployment.`,
    [
      { threshold: 15, title: 'First Quarter-Hour', rarity: 'COMMON' },
      { threshold: 60, title: 'One Hour on Duty', rarity: 'COMMON' },
      { threshold: 180, title: 'Three-Hour Shift', rarity: 'RARE' },
      { threshold: 600, title: 'Ten-Hour Veteran', rarity: 'RARE' },
      { threshold: 1500, title: 'Twenty-Five Hours Deep', rarity: 'EPIC' },
      { threshold: 3000, title: 'Fifty-Hour Lifers Club', rarity: 'LEGENDARY' },
    ]
  ),
];

// ---------------------------------------------------------------------------
// 11. EXPANDED TACTICAL & HOT PURSUIT MECHANICS (66 achievements -> 536 total)
// ---------------------------------------------------------------------------
const EXPANDED_ACHIEVEMENTS: AchievementDef[] = [
  ...buildLadder(
    'moral_hostages_rescued',
    'MORAL',
    'hostagesRescued',
    (n) => `Escort and extract ${fmt(n)} ${n === 1 ? 'hostage' : 'hostages'} safely to the Extraction Bay.`,
    [
      { threshold: 1, title: 'Safe Hands', rarity: 'COMMON' },
      { threshold: 3, title: 'Extraction Escort', rarity: 'COMMON' },
      { threshold: 10, title: 'Hostage Lifesaver', rarity: 'RARE' },
      { threshold: 25, title: 'Zero-Loss Negotiator', rarity: 'RARE' },
      { threshold: 50, title: 'Shield of the Captives', rarity: 'EPIC' },
      { threshold: 100, title: 'Supreme Rescue Commander', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'combat_wallbangs',
    'COMBAT',
    'wallBangKills',
    (n) => `Eliminate ${fmt(n)} hostile ${n === 1 ? 'operator' : 'operators'} through soft cover or doors.`,
    [
      { threshold: 1, title: 'Through the Drywall', rarity: 'COMMON' },
      { threshold: 5, title: 'X-Ray Intuition', rarity: 'COMMON' },
      { threshold: 15, title: 'Paper-Thin Cover', rarity: 'RARE' },
      { threshold: 35, title: 'Ballistic Penetrator', rarity: 'RARE' },
      { threshold: 75, title: 'No Wall Is Safe', rarity: 'EPIC' },
      { threshold: 150, title: 'Ghost of Penetration', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'combat_adrenaline',
    'COMBAT',
    'adrenalineStreaks',
    (n) => `Trigger ${fmt(n)} multi-kill Adrenaline Surge ${n === 1 ? 'streak' : 'streaks'}.`,
    [
      { threshold: 1, title: 'Pulse Spike', rarity: 'COMMON' },
      { threshold: 3, title: 'Flow State', rarity: 'COMMON' },
      { threshold: 10, title: 'Adrenaline Rush', rarity: 'RARE' },
      { threshold: 25, title: 'Hyper-Focused', rarity: 'RARE' },
      { threshold: 60, title: 'Unstoppable Momentum', rarity: 'EPIC' },
      { threshold: 120, title: 'Overclocked Apex', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'breach_smokes',
    'BREACHING',
    'smokesDeployed',
    (n) => `Deploy ${fmt(n)} tactical smoke ${n === 1 ? 'screen' : 'screens'} to mask movement.`,
    [
      { threshold: 1, title: 'Smoke Out!', rarity: 'COMMON' },
      { threshold: 5, title: 'Fog of War', rarity: 'COMMON' },
      { threshold: 15, title: 'Line-of-Sight Breaker', rarity: 'RARE' },
      { threshold: 40, title: 'Cloud Tactician', rarity: 'RARE' },
      { threshold: 100, title: 'Phantom Veil', rarity: 'EPIC' },
      { threshold: 250, title: 'Master of Obscuration', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'wpn_scoped_headshots',
    'WEAPONS',
    'scopedSniperHeadshots',
    (n) => `Land ${fmt(n)} scoped AWP Marksman ${n === 1 ? 'headshot' : 'headshots'}.`,
    [
      { threshold: 1, title: 'Mil-Dot Bullseye', rarity: 'COMMON' },
      { threshold: 5, title: 'Breath Held Steady', rarity: 'COMMON' },
      { threshold: 15, title: 'Optic Precision', rarity: 'RARE' },
      { threshold: 40, title: 'Glass-Eye Executioner', rarity: 'RARE' },
      { threshold: 100, title: 'Long-Range Surgeon', rarity: 'EPIC' },
      { threshold: 250, title: 'Mythic Scoped Deadeye', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'breach_c4',
    'BREACHING',
    'c4Breaches',
    (n) => `Detonate ${fmt(n)} tactical C4 breaching ${n === 1 ? 'charge' : 'charges'} on doors or soft walls.`,
    [
      { threshold: 1, title: 'Fire in the Hole', rarity: 'COMMON' },
      { threshold: 5, title: 'Explosive Entry', rarity: 'COMMON' },
      { threshold: 15, title: 'Demolitions Expert', rarity: 'RARE' },
      { threshold: 35, title: 'Shockwave Breacher', rarity: 'RARE' },
      { threshold: 75, title: 'Blast-Door Eradicator', rarity: 'EPIC' },
      { threshold: 150, title: 'C4 Grandmaster', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'pursuit_four_act',
    'PURSUIT',
    'fourActEscapes',
    (n) => `Survive all 4 Acts of a full Hot Pursuit highway escape ${fmt(n)} ${n === 1 ? 'time' : 'times'}.`,
    [
      { threshold: 1, title: 'Four-Act Fugitive', rarity: 'COMMON' },
      { threshold: 3, title: 'Full-Course Wheelman', rarity: 'RARE' },
      { threshold: 10, title: 'Highway Marathon Ace', rarity: 'RARE' },
      { threshold: 25, title: 'Escape Tunnel Sovereign', rarity: 'EPIC' },
      { threshold: 50, title: 'Unbreakable Four-Act Legend', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'pursuit_big_air',
    'PURSUIT',
    'bigAirJumps',
    (n) => `Launch ${fmt(n)} Big Air highway ramp ${n === 1 ? 'jump' : 'jumps'} during Hot Pursuit.`,
    [
      { threshold: 1, title: 'Cleared for Takeoff', rarity: 'COMMON' },
      { threshold: 5, title: 'Ramp Runner', rarity: 'COMMON' },
      { threshold: 15, title: 'Airborne Outlaw', rarity: 'RARE' },
      { threshold: 40, title: 'Stunt Highwayman', rarity: 'EPIC' },
      { threshold: 100, title: 'Gravity Optional', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'pursuit_combo',
    'PURSUIT',
    'maxChaseCombo',
    (n) => `Chain a ${n}x Hot Pursuit chase combo multiplier in a single escape.`,
    [
      { threshold: 2, title: 'Double Multiplier', rarity: 'COMMON' },
      { threshold: 4, title: 'Quad Chain Driver', rarity: 'RARE' },
      { threshold: 6, title: 'Sixfold Adrenaline', rarity: 'RARE' },
      { threshold: 8, title: 'Octane Overdrive', rarity: 'EPIC' },
      { threshold: 12, title: 'Twelve-X Highway God', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'pursuit_chopper',
    'PURSUIT',
    'choppersSurvived',
    (n) => `Evade the Heat 5 Police Chopper spotlight and escape ${fmt(n)} ${n === 1 ? 'time' : 'times'}.`,
    [
      { threshold: 1, title: 'Out of the Spotlight', rarity: 'COMMON' },
      { threshold: 3, title: 'Rotor Dodger', rarity: 'RARE' },
      { threshold: 10, title: 'Chopper Ghost', rarity: 'RARE' },
      { threshold: 25, title: 'Sky-Watch Nemesis', rarity: 'EPIC' },
      { threshold: 50, title: 'Untrackable From Above', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'breach_sync_doors',
    'BREACHING',
    'syncDoorBreaches',
    (n) => `Execute ${fmt(n)} simultaneous multi-door Go-Code ${n === 1 ? 'breach' : 'breaches'}.`,
    [
      { threshold: 1, title: 'Two-Door Symphony', rarity: 'COMMON' },
      { threshold: 5, title: 'Pincer Entry', rarity: 'COMMON' },
      { threshold: 15, title: 'Synchronized Shock', rarity: 'RARE' },
      { threshold: 40, title: 'Orchestrated Ambush', rarity: 'EPIC' },
      { threshold: 100, title: 'Grandmaster of Sync Breaches', rarity: 'LEGENDARY' },
    ]
  ),
  ...buildLadder(
    'special_captain_orders',
    'SPECIAL',
    'captainOrdersIssued',
    (n) => `Direct squadmates with ${fmt(n)} individual Team Captain tactical ${n === 1 ? 'order' : 'orders'}.`,
    [
      { threshold: 1, title: 'Squad Captain', rarity: 'COMMON' },
      { threshold: 10, title: 'Tactical Micromanager', rarity: 'COMMON' },
      { threshold: 35, title: 'Battlefield Conductor', rarity: 'RARE' },
      { threshold: 100, title: 'Iron-Will Commander', rarity: 'EPIC' },
      { threshold: 250, title: 'Supreme Tactical Captain', rarity: 'LEGENDARY' },
    ]
  ),
];

/**
 * Complete catalog of 536 distinct, uniquely named achievements across all 10 categories.
 */
export const ACHIEVEMENTS: AchievementDef[] = [
  ...COMBAT_ACHIEVEMENTS,
  ...WEAPON_ACHIEVEMENTS,
  ...BREACHING_ACHIEVEMENTS,
  ...MAP_ACHIEVEMENTS,
  ...PURSUIT_ACHIEVEMENTS,
  ...MORAL_ACHIEVEMENTS,
  ...ECONOMY_ACHIEVEMENTS,
  ...RANKED_ACHIEVEMENTS,
  ...SPECTATOR_ACHIEVEMENTS,
  ...SPECIAL_ACHIEVEMENTS,
  ...EXPANDED_ACHIEVEMENTS,
];

export const ACHIEVEMENT_BY_ID: ReadonlyMap<string, AchievementDef> = new Map(
  ACHIEVEMENTS.map((def) => [def.id, def])
);

/**
 * Evaluates all achievements against a player's cumulative stats and returns
 * the IDs of any achievements newly unlocked (excluding those in `alreadyUnlocked`).
 */
export function evaluateAchievements(
  stats: PlayerAccountStats,
  alreadyUnlocked: string[]
): string[] {
  const unlockedSet = new Set(alreadyUnlocked);
  const newlyUnlocked: string[] = [];

  for (const def of ACHIEVEMENTS) {
    if (unlockedSet.has(def.id)) continue;
    const value = stats[def.statKey];
    if (typeof value === 'number' && Number.isFinite(value) && value >= def.threshold) {
      newlyUnlocked.push(def.id);
    }
  }

  return newlyUnlocked;
}

/**
 * Computes total achievement score points from an array of unlocked achievement IDs.
 * Deduplicates IDs and ignores unknown IDs.
 */
export function computeAchievementPoints(unlockedIds: string[]): number {
  const seen = new Set<string>();
  let total = 0;

  for (const id of unlockedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const def = ACHIEVEMENT_BY_ID.get(id);
    if (def) {
      total += def.points;
    }
  }

  return total;
}

export interface RankTierInfo {
  tier: string;
  color: string;
}

/**
 * Maps numeric competitive ELO to a named rank tier and display color.
 */
export function getRankTier(elo: number): RankTierInfo {
  if (elo >= 2150) return { tier: 'APEX', color: '#ff4d6d' };
  if (elo >= 1900) return { tier: 'MASTER', color: '#c06bff' };
  if (elo >= 1700) return { tier: 'DIAMOND', color: '#6b8cff' };
  if (elo >= 1500) return { tier: 'PLATINUM', color: '#45d9e8' };
  if (elo >= 1300) return { tier: 'GOLD', color: '#f5c542' };
  if (elo >= 1100) return { tier: 'SILVER', color: '#c0c8d4' };
  return { tier: 'BRONZE', color: '#cd7f32' };
}
