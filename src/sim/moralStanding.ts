import type { MoralShiftRecord, MoralStandingSnapshot, MoralTier } from './types';

export const RAT_THRESHOLD = -30;
export const ENFORCER_THRESHOLD = 30;
export const MIN_MORAL_SCORE = -100;
export const MAX_MORAL_SCORE = 100;
const PROBATION_DURATION_SECONDS = 25;
const PROBATION_DRIFT_PER_SECOND = 0.6;

/**
 * Decoupled Moral Standing system:
 *   Rat      < -30
 *   Normie   -30 .. +30  (starting state for every new player)
 *   Enforcer > +30
 */
export class MoralStandingComponent {
  private score = 0;
  private probationTimer = 0;
  private recentShifts: MoralShiftRecord[] = [];

  constructor(initialScore = 0) {
    this.score = this.clamp(initialScore);
  }

  private clamp(v: number): number {
    return Math.max(MIN_MORAL_SCORE, Math.min(MAX_MORAL_SCORE, Math.round(v * 10) / 10));
  }

  public getScore(): number {
    return this.score;
  }

  public getTier(): MoralTier {
    if (this.score < RAT_THRESHOLD) return 'Rat';
    if (this.score > ENFORCER_THRESHOLD) return 'Enforcer';
    return 'Normie';
  }

  public applyShift(delta: number, reason: string, tick: number): MoralShiftRecord {
    const prevTier = this.getTier();
    this.score = this.clamp(this.score + delta);
    const newTier = this.getTier();

    // Entering Rat or extreme shift triggers a probation watch window
    if (delta < 0 && (newTier === 'Rat' || prevTier === 'Enforcer')) {
      this.probationTimer = PROBATION_DURATION_SECONDS;
    }

    const record: MoralShiftRecord = {
      tick,
      delta,
      reason,
      newScore: this.score,
      newTier,
    };

    this.recentShifts.unshift(record);
    if (this.recentShifts.length > 8) {
      this.recentShifts.length = 8;
    }
    return record;
  }

  /**
   * Subtle probation drift toward Normie baseline while on probation
   * (e.g. a Rat staying clean gradually drifts back toward -30, and an Enforcer
   * on probation loses momentum slightly unless maintaining lawful actions).
   */
  public step(dt: number): void {
    if (this.probationTimer <= 0) return;
    this.probationTimer = Math.max(0, this.probationTimer - dt);

    if (this.score < -30) {
      this.score = this.clamp(Math.min(-30, this.score + PROBATION_DRIFT_PER_SECOND * dt));
    } else if (this.score > 30) {
      this.score = this.clamp(Math.max(30, this.score - PROBATION_DRIFT_PER_SECOND * 0.5 * dt));
    }
  }

  public getUnlockedRoles(): string[] {
    const tier = this.getTier();
    if (tier === 'Enforcer') {
      return ['SWAT Commander', 'Hostage Rescue Lead', 'Tactical Breacher', 'Pursuit Interceptor', 'VIP Protector'];
    }
    if (tier === 'Rat') {
      return ['Mastermind', 'Vault Bagman', 'Getaway Wheelman', 'Black-Market Fence'];
    }
    return ['Field Operator', 'Pointman', 'Civilian VIP', 'Contract Driver'];
  }

  public canPlayRole(role: string): boolean {
    const tier = this.getTier();
    if (role === 'SWAT Commander' || role === 'Pursuit Interceptor') {
      return tier === 'Enforcer' || tier === 'Normie';
    }
    if (role === 'Vault Bagman' || role === 'Getaway Wheelman') {
      return tier === 'Rat' || tier === 'Normie';
    }
    return true;
  }

  public getSnapshot(): MoralStandingSnapshot {
    return {
      score: Math.round(this.score),
      tier: this.getTier(),
      probationActive: this.probationTimer > 0,
      probationTimer: Math.round(this.probationTimer * 10) / 10,
      unlockedRoles: this.getUnlockedRoles(),
      recentShifts: this.recentShifts.map((r) => ({ ...r })),
    };
  }
}
