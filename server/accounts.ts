import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACHIEVEMENTS,
  computeAchievementPoints,
  createDefaultStats,
  evaluateAchievements,
  getRankTier,
  type PlayerAccountStats,
} from '../src/sim/achievements';

export interface GoogleUserPayload {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export interface DevGoogleToken {
  devGoogleName: string;
}

export interface PlayerProfile {
  sub: string;
  name: string;
  email: string;
  picture?: string;
  createdAt: string;
  lastLoginAt: string;
  elo: number;
  rankTier: string;
  rankColor: string;
  stats: PlayerAccountStats;
  unlockedAchievements: string[];
  achievementPoints: number;
  totalAchievements: number;
}

export interface LeaderboardEntry {
  rank: number;
  sub: string;
  name: string;
  picture?: string;
  elo: number;
  rankTier: string;
  rankColor: string;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  kd: number;
  achievementPoints: number;
  unlockedCount: number;
}

export type MatchStatsDelta = Partial<PlayerAccountStats> & {
  eloDelta?: number;
};

export interface RecordMatchResult {
  profile: PlayerProfile;
  newlyUnlocked: string[];
}

interface StoredAccount {
  sub: string;
  name: string;
  email: string;
  picture?: string;
  createdAt: string;
  lastLoginAt: string;
  elo: number;
  stats: PlayerAccountStats;
  unlockedAchievements: string[];
}

interface AccountsFileSchema {
  version: number;
  accounts: Record<string, StoredAccount>;
}

interface GoogleTokenInfoResponse {
  aud?: string;
  sub?: string;
  name?: string;
  email?: string;
  picture?: string;
  exp?: string;
}

function resolveDefaultStorePath(): string {
  const dataDir = (process.env.DATA_DIR || '').trim();
  if (dataDir.length > 0) {
    return path.resolve(dataDir, 'accounts.json');
  }
  return path.resolve(process.cwd(), 'server', 'data', 'accounts.json');
}

const HIGH_WATER_KEYS: ReadonlySet<keyof PlayerAccountStats> = new Set<keyof PlayerAccountStats>([
  'doubleOrNothingBest',
  'topSpeedKmh',
  'winStreakBest',
  'peakElo',
]);

function extractDevGoogleName(idToken: string | DevGoogleToken): string | null {
  if (typeof idToken === 'object' && idToken !== null) {
    if (typeof idToken.devGoogleName === 'string' && idToken.devGoogleName.trim().length > 0) {
      return idToken.devGoogleName.trim();
    }
    return null;
  }

  if (typeof idToken !== 'string') return null;
  const trimmed = idToken.trim();
  if (!trimmed.startsWith('{')) return null;

  try {
    const parsed = JSON.parse(trimmed) as { devGoogleName?: unknown };
    if (typeof parsed.devGoogleName === 'string' && parsed.devGoogleName.trim().length > 0) {
      return parsed.devGoogleName.trim();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Verifies a Google ID token against Google's tokeninfo endpoint when `GOOGLE_CLIENT_ID` is set.
 * When `GOOGLE_CLIENT_ID` is unset, accepts ONLY a `{ devGoogleName }` token for zero-cost local testing.
 */
export async function verifyGoogleIdToken(
  idToken: string | DevGoogleToken
): Promise<GoogleUserPayload | null> {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();

  if (clientId.length > 0) {
    if (typeof idToken !== 'string' || idToken.trim().length === 0) {
      return null;
    }

    try {
      const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken.trim())}`;
      const res = await fetch(url);
      if (!res.ok) return null;

      const data = (await res.json()) as GoogleTokenInfoResponse;
      if (data.aud !== clientId) return null;
      if (!data.sub || typeof data.sub !== 'string') return null;
      if (!data.email || typeof data.email !== 'string') return null;

      if (data.exp) {
        const expMs = Number(data.exp) * 1000;
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          return null;
        }
      }

      const displayName =
        typeof data.name === 'string' && data.name.trim().length > 0
          ? data.name.trim()
          : data.email.split('@')[0];

      return {
        sub: data.sub,
        name: displayName,
        email: data.email,
        picture: typeof data.picture === 'string' ? data.picture : undefined,
      };
    } catch {
      return null;
    }
  }

  // Local development fallback ONLY when GOOGLE_CLIENT_ID is unset
  const devName = extractDevGoogleName(idToken);
  if (!devName) return null;

  const cleanName = devName.slice(0, 32);
  const normalized = cleanName.toLowerCase();
  const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'operator';
  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 12);

  return {
    sub: `dev_google_${slug}_${digest}`,
    name: cleanName,
    email: `${slug}@dev.local`,
  };
}

/**
 * Authoritative server-side persistence for signed-in Google accounts.
 * Guest sessions MUST NOT be passed to this store and NEVER touch disk or leaderboards.
 */
export class AccountStore {
  private readonly filePath: string;
  private readonly accounts = new Map<string, StoredAccount>();

  constructor(filePath: string = resolveDefaultStorePath()) {
    this.filePath = filePath;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as Partial<AccountsFileSchema>;
      const recordMap = parsed.accounts;
      if (!recordMap || typeof recordMap !== 'object') return;

      for (const [sub, acc] of Object.entries(recordMap)) {
        if (!acc || typeof acc.sub !== 'string' || !acc.sub) continue;
        const mergedStats: PlayerAccountStats = {
          ...createDefaultStats(),
          ...(acc.stats ?? {}),
        };
        const elo = typeof acc.elo === 'number' && Number.isFinite(acc.elo) ? acc.elo : 1000;
        mergedStats.elo = elo;
        mergedStats.peakElo = Math.max(mergedStats.peakElo, elo);

        this.accounts.set(sub, {
          sub: acc.sub,
          name: typeof acc.name === 'string' && acc.name ? acc.name : 'Operator',
          email: typeof acc.email === 'string' ? acc.email : '',
          picture: typeof acc.picture === 'string' ? acc.picture : undefined,
          createdAt: typeof acc.createdAt === 'string' ? acc.createdAt : new Date().toISOString(),
          lastLoginAt:
            typeof acc.lastLoginAt === 'string' ? acc.lastLoginAt : new Date().toISOString(),
          elo,
          stats: mergedStats,
          unlockedAchievements: Array.isArray(acc.unlockedAchievements)
            ? acc.unlockedAchievements.filter((id): id is string => typeof id === 'string')
            : [],
        });
      }
    } catch {
      // Start clean if file is unreadable or corrupt
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });

    const payload: AccountsFileSchema = {
      version: 1,
      accounts: Object.fromEntries(this.accounts.entries()),
    };

    const json = JSON.stringify(payload, null, 2);
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, json, 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  private toProfile(acc: StoredAccount): PlayerProfile {
    const { tier, color } = getRankTier(acc.elo);
    return {
      sub: acc.sub,
      name: acc.name,
      email: acc.email,
      picture: acc.picture,
      createdAt: acc.createdAt,
      lastLoginAt: acc.lastLoginAt,
      elo: acc.elo,
      rankTier: tier,
      rankColor: color,
      stats: { ...acc.stats },
      unlockedAchievements: [...acc.unlockedAchievements],
      achievementPoints: computeAchievementPoints(acc.unlockedAchievements),
      totalAchievements: ACHIEVEMENTS.length,
    };
  }

  /**
   * Signs in or registers a verified Google account and persists it to disk.
   */
  public loginGoogle(user: GoogleUserPayload): PlayerProfile {
    const now = new Date().toISOString();
    let acc = this.accounts.get(user.sub);

    if (!acc) {
      const stats = createDefaultStats();
      acc = {
        sub: user.sub,
        name: user.name,
        email: user.email,
        picture: user.picture,
        createdAt: now,
        lastLoginAt: now,
        elo: 1000,
        stats,
        unlockedAchievements: [],
      };
      this.accounts.set(user.sub, acc);
    } else {
      acc.name = user.name;
      acc.email = user.email;
      if (user.picture !== undefined) {
        acc.picture = user.picture;
      }
      acc.lastLoginAt = now;
    }

    this.saveToDisk();
    return this.toProfile(acc);
  }

  /**
   * Applies authoritative post-match stat deltas, updates ELO & newly unlocked achievements,
   * and persists to disk. Returns `null` (and writes nothing) if `sub` is not a signed-in account.
   */
  public recordMatchStats(sub: string, delta: MatchStatsDelta): RecordMatchResult | null {
    if (!sub) return null;
    const acc = this.accounts.get(sub);
    if (!acc) return null;

    const statKeys = Object.keys(acc.stats) as Array<keyof PlayerAccountStats>;
    for (const key of statKeys) {
      if (key === 'elo') continue;
      const incoming = delta[key];
      if (typeof incoming !== 'number' || !Number.isFinite(incoming)) continue;

      if (HIGH_WATER_KEYS.has(key)) {
        acc.stats[key] = Math.max(acc.stats[key], incoming);
      } else if (key === 'mapsPlayedCount' || key === 'mapsWonCount') {
        acc.stats[key] = Math.min(25, Math.max(0, acc.stats[key] + incoming));
      } else {
        acc.stats[key] = Math.max(0, acc.stats[key] + incoming);
      }
    }

    if (typeof delta.eloDelta === 'number' && Number.isFinite(delta.eloDelta)) {
      acc.elo = Math.max(100, Math.round(acc.elo + delta.eloDelta));
    } else if (typeof delta.elo === 'number' && Number.isFinite(delta.elo)) {
      acc.elo = Math.max(100, Math.round(delta.elo));
    }

    acc.stats.elo = acc.elo;
    acc.stats.peakElo = Math.max(acc.stats.peakElo, acc.elo);

    const newlyUnlocked = evaluateAchievements(acc.stats, acc.unlockedAchievements);
    if (newlyUnlocked.length > 0) {
      acc.unlockedAchievements.push(...newlyUnlocked);
    }

    this.saveToDisk();
    return {
      profile: this.toProfile(acc),
      newlyUnlocked,
    };
  }

  /**
   * Returns a signed-in player's profile, or `null` if unknown.
   */
  public getProfile(sub: string): PlayerProfile | null {
    if (!sub) return null;
    const acc = this.accounts.get(sub);
    return acc ? this.toProfile(acc) : null;
  }

  /**
   * Returns the ranked leaderboard of signed-in Google accounts ONLY,
   * sorted by ELO, wins, achievement points, and kills descending.
   */
  public getLeaderboard(limit = 50): LeaderboardEntry[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = Array.from(this.accounts.values()).map((acc) => {
      const { tier, color } = getRankTier(acc.elo);
      const achievementPoints = computeAchievementPoints(acc.unlockedAchievements);
      const kills = acc.stats.kills;
      const deaths = acc.stats.deaths;
      const kd = deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills;

      return {
        sub: acc.sub,
        name: acc.name,
        picture: acc.picture,
        elo: acc.elo,
        rankTier: tier,
        rankColor: color,
        wins: acc.stats.wins,
        losses: acc.stats.losses,
        kills,
        deaths,
        kd,
        achievementPoints,
        unlockedCount: acc.unlockedAchievements.length,
      };
    });

    rows.sort((a, b) => {
      if (b.elo !== a.elo) return b.elo - a.elo;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.achievementPoints !== a.achievementPoints) {
        return b.achievementPoints - a.achievementPoints;
      }
      return b.kills - a.kills;
    });

    return rows.slice(0, safeLimit).map((row, idx) => ({
      rank: idx + 1,
      ...row,
    }));
  }
}
