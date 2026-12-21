import type { MoralShiftRecord, MoralStandingSnapshot, MoralTier } from './types';

export const RAT_THRESHOLD = -30;
export const ENFORCER_THRESHOLD = 30;
export const MIN_MORAL_SCORE = -100;
export const MAX_MORAL_SCORE = 100;
const PROBATION_DURATION_SECONDS = 25;
const PROBATION_DRIFT_PER_SECOND = 0.6;

export interface ActiveReputationPerk {
  id: 'command_rep' | 'infamy' | 'bounty' | 'clean';
  label: string;
  desc: string;
  gearDiscountMult: number;
  bonusFlashbangs: number;
  bonusSmokes: number;
  bonusC4: number;
  bagCarrySpeedMult: number;
  heistWinCashBonus: number;
  bountyActive: boolean;
}

/**
 * Decoupled Reputation & Gameplay Perks system:
 *   Infamy (Outlaw) <= -30 -> +$300 heist win bonus, +1 Smoke & C4, 0.94x Vault Bag carry speed
 *   Clean Record  -29..+29 -> Neutral baseline
 *   Command Rep     >= +30 -> 15% Buy Menu discount, +1 Flashbang, faster squad breach reaction
 *   Civilian Harm          -> Strips perks & places BOUNTY (+$400) on your head
 */
export class MoralStandingComponent {
  private score = 0;
  private probationTimer = 0;
  private bountyActive = false;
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

  public setBountyActive(active: boolean): void {
    this.bountyActive = active;
  }

  public isBountyActive(): boolean {
    return this.bountyActive;
  }

  public getActivePerk(): ActiveReputationPerk {
    if (this.bountyActive) {
      return {
        id: 'bounty',
        label: 'BOUNTY (+$400)',
        desc: 'Civilian harm stripped your perks — a $400 bounty is active on your head!',
        gearDiscountMult: 1.0,
        bonusFlashbangs: 0,
        bonusSmokes: 0,
        bonusC4: 0,
        bagCarrySpeedMult: 0.85,
        heistWinCashBonus: 0,
        bountyActive: true,
      };
    }
    if (this.score >= ENFORCER_THRESHOLD) {
      return {
        id: 'command_rep',
        label: 'COMMAND REP',
        desc: '15% Buy Menu discount • +1 starting Flashbang • Faster squad breach reaction',
        gearDiscountMult: 0.85,
        bonusFlashbangs: 1,
        bonusSmokes: 0,
        bonusC4: 0,
        bagCarrySpeedMult: 0.85,
        heistWinCashBonus: 0,
        bountyActive: false,
      };
    }
    if (this.score <= RAT_THRESHOLD) {
      return {
        id: 'infamy',
        label: 'INFAMY',
        desc: '+$300 heist win bonus • +1 starting Smoke & C4 • Faster Vault Bag carry (0.94x)',
        gearDiscountMult: 1.0,
        bonusFlashbangs: 0,
        bonusSmokes: 1,
        bonusC4: 1,
        bagCarrySpeedMult: 0.94,
        heistWinCashBonus: 300,
        bountyActive: false,
      };
    }
    return {
      id: 'clean',
      label: 'CLEAN RECORD',
      desc: 'Reach +30 for COMMAND REP (15% off + Flash) or -30 for INFAMY (+$300 + C4 + fast bag)',
      gearDiscountMult: 1.0,
      bonusFlashbangs: 0,
      bonusSmokes: 0,
      bonusC4: 0,
      bagCarrySpeedMult: 0.85,
      heistWinCashBonus: 0,
      bountyActive: false,
    };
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
