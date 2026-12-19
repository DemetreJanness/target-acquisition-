import { getScenario, SCENARIO_LIST } from './scenarios';
import type {
  Faction,
  LobbyPlayer,
  MatchSlotAssignment,
  ScenarioId,
  TournamentState,
} from './types';

const DEFAULT_VOTE_DURATION = 15;

/**
 * Complete server-ready Lobby Rotation & Tournament Queue state machine.
 *
 * Rules enforced:
 * 1. FIFO waitingQueue of connected players.
 * 2. Tracks `playedThisCycle` and `lastRoundPlayers`.
 * 3. Enforces NO BACK-TO-BACK turns unless the queue lacks enough eligible players
 *    (in which case oldest-finished players backfill first).
 * 4. Reads dynamic `squadsPerFaction` from the active ScenarioConfig and backfills
 *    remaining open squad commander slots with AI Commanders.
 * 5. Transitions to `TOURNAMENT_VOTE` (15s countdown) once every connected player has
 *    played at least once in the cycle, presenting 3 selectable scenarios.
 */
export class TournamentManager {
  private state: TournamentState;

  constructor(initialScenarioId: ScenarioId = 'heist_extract') {
    const scenario = getScenario(initialScenarioId);
    const connectedPlayers: LobbyPlayer[] = [
      { id: 'p_you', name: 'YOU (HOST)', isHuman: true, factionPreference: 'any', moralTier: 'Normie', roundsPlayed: 0 },
      { id: 'p_viper', name: 'VIPER_98', isHuman: false, factionPreference: 'order', moralTier: 'Enforcer', roundsPlayed: 0 },
      { id: 'p_kilo', name: 'KILO_SIX', isHuman: false, factionPreference: 'outlaw', moralTier: 'Rat', roundsPlayed: 0 },
      { id: 'p_ghost', name: 'SPECTRE_04', isHuman: false, factionPreference: 'any', moralTier: 'Normie', roundsPlayed: 0 },
      { id: 'p_bishop', name: 'BISHOP_SWAT', isHuman: false, factionPreference: 'order', moralTier: 'Enforcer', roundsPlayed: 0 },
      { id: 'p_rook', name: 'ROOK_WHEEL', isHuman: false, factionPreference: 'outlaw', moralTier: 'Rat', roundsPlayed: 0 },
    ];

    this.state = {
      phase: 'IN_MATCH',
      roundNumber: 1,
      cycleNumber: 1,
      activeScenarioId: initialScenarioId,
      squadsPerFaction: scenario.defaultSquadsPerFaction,
      connectedPlayers,
      waitingQueue: connectedPlayers.map((p) => p.id),
      activeRoster: [],
      playedThisCycle: [],
      lastRoundPlayers: [],
      voteCountdown: 0,
      voteOptions: [],
      humanVote: null,
      rotationLog: ['Lobby initialized — FIFO queue armed (no back-to-back enforced).'],
    };

    this.assignNextRoundRoster(initialScenarioId, scenario.defaultSquadsPerFaction);
  }

  public getState(): TournamentState {
    return {
      ...this.state,
      connectedPlayers: this.state.connectedPlayers.map((p) => ({ ...p })),
      waitingQueue: [...this.state.waitingQueue],
      activeRoster: this.state.activeRoster.map((s) => ({ ...s })),
      playedThisCycle: [...this.state.playedThisCycle],
      lastRoundPlayers: [...this.state.lastRoundPlayers],
      voteOptions: this.state.voteOptions.map((o) => ({ ...o, voters: [...o.voters] })),
      rotationLog: [...this.state.rotationLog],
    };
  }

  public getActiveScenarioId(): ScenarioId {
    return this.state.activeScenarioId;
  }

  public getSquadsPerFaction(): number {
    return this.state.squadsPerFaction;
  }

  public setSquadsPerFaction(count: number): void {
    const scenario = getScenario(this.state.activeScenarioId);
    const clamped = Math.max(
      scenario.minSquadsPerFaction,
      Math.min(scenario.maxSquadsPerFaction, count)
    );
    this.state.squadsPerFaction = clamped;
    this.assignNextRoundRoster(this.state.activeScenarioId, clamped, false);
    this.pushLog(`Dynamic scale set to ${clamped}v${clamped} squads per faction.`);
  }

  public addSimulatedPlayer(): void {
    const idx = this.state.connectedPlayers.length + 1;
    const callsigns = ['NOVA', 'VALKYRIE', 'REAPER', 'ATLAS', 'DELTA', 'SHADOW', 'APEX', 'ECHO'];
    const base = callsigns[idx % callsigns.length];
    const id = `p_sim_${idx}`;
    const newPlayer: LobbyPlayer = {
      id,
      name: `${base}_${idx}`,
      isHuman: false,
      factionPreference: idx % 2 === 0 ? 'order' : 'outlaw',
      moralTier: idx % 3 === 0 ? 'Rat' : idx % 3 === 1 ? 'Enforcer' : 'Normie',
      roundsPlayed: 0,
    };
    this.state.connectedPlayers.push(newPlayer);
    this.state.waitingQueue.push(id);
    this.pushLog(`${newPlayer.name} joined FIFO waiting queue.`);
  }

  public removeLastSimulatedPlayer(): void {
    if (this.state.connectedPlayers.length <= 1) return;
    const last = this.state.connectedPlayers[this.state.connectedPlayers.length - 1];
    if (last.isHuman) return;
    this.state.connectedPlayers.pop();
    this.state.waitingQueue = this.state.waitingQueue.filter((id) => id !== last.id);
    this.state.playedThisCycle = this.state.playedThisCycle.filter((id) => id !== last.id);
    this.state.lastRoundPlayers = this.state.lastRoundPlayers.filter((id) => id !== last.id);
    this.pushLog(`${last.name} left lobby; open slots will AI-backfill.`);
  }

  /**
   * Called when a round completes (or user advances round in the simulated Tournament panel).
   * Rotates `lastRoundPlayers` to the back of the FIFO queue, checks if everyone played this cycle,
   * and either enters `TOURNAMENT_VOTE` (15s) or assigns the next non-back-to-back roster.
   */
  public completeRound(): { enteredVote: boolean; nextScenarioId: ScenarioId } {
    const playedNow = this.state.activeRoster
      .filter((s) => !s.isAI && s.playerId !== null)
      .map((s) => s.playerId as string);

    this.state.lastRoundPlayers = [...playedNow];

    // Record participation & send just-played players to back of FIFO waitingQueue
    for (const pid of playedNow) {
      if (!this.state.playedThisCycle.includes(pid)) {
        this.state.playedThisCycle.push(pid);
      }
      const player = this.state.connectedPlayers.find((p) => p.id === pid);
      if (player) player.roundsPlayed += 1;

      this.state.waitingQueue = this.state.waitingQueue.filter((id) => id !== pid);
      this.state.waitingQueue.push(pid);
    }

    const allPlayedThisCycle = this.state.connectedPlayers.every((p) =>
      this.state.playedThisCycle.includes(p.id)
    );

    if (allPlayedThisCycle && this.state.connectedPlayers.length > 0) {
      this.startTournamentVote();
      return { enteredVote: true, nextScenarioId: this.state.activeScenarioId };
    }

    this.state.roundNumber += 1;
    this.state.phase = 'BETWEEN_ROUND_QUEUE';
    this.assignNextRoundRoster(this.state.activeScenarioId, this.state.squadsPerFaction);
    this.pushLog(
      `Round ${this.state.roundNumber} roster rotated (${this.state.playedThisCycle.length}/${this.state.connectedPlayers.length} played cycle ${this.state.cycleNumber}).`
    );
    return { enteredVote: false, nextScenarioId: this.state.activeScenarioId };
  }

  /**
   * Starts the 15-second Tournament Mode Vote presenting 3 selectable scenarios.
   */
  public startTournamentVote(): void {
    this.state.phase = 'TOURNAMENT_VOTE';
    this.state.voteCountdown = DEFAULT_VOTE_DURATION;
    this.state.humanVote = null;

    // Pick 3 distinct scenarios (prioritizing variety from active scenario + including chained modes)
    const others = SCENARIO_LIST.filter((s) => s.id !== this.state.activeScenarioId);
    const active = getScenario(this.state.activeScenarioId);
    const pool = [...others.slice(0, 2), active];

    this.state.voteOptions = pool.map((s) => ({
      scenarioId: s.id,
      name: s.name,
      subtitle: s.subtitle,
      squadsPerFaction: s.defaultSquadsPerFaction,
      votes: 0,
      voters: [],
    }));

    // Simulated lobby players cast deterministic votes
    for (let i = 0; i < this.state.connectedPlayers.length; i++) {
      const p = this.state.connectedPlayers[i];
      if (p.isHuman) continue;
      const choice = this.state.voteOptions[(i + this.state.cycleNumber) % this.state.voteOptions.length];
      choice.votes += 1;
      choice.voters.push(p.name);
    }

    this.pushLog(`Cycle ${this.state.cycleNumber} complete! TOURNAMENT_VOTE open (15s).`);
  }

  public castHumanVote(scenarioId: ScenarioId): void {
    if (this.state.phase !== 'TOURNAMENT_VOTE') return;
    // Remove previous human vote
    for (const opt of this.state.voteOptions) {
      if (opt.voters.includes('YOU (HOST)')) {
        opt.voters = opt.voters.filter((v) => v !== 'YOU (HOST)');
        opt.votes = Math.max(0, opt.votes - 1);
      }
    }
    const target = this.state.voteOptions.find((o) => o.scenarioId === scenarioId);
    if (target) {
      target.votes += 1;
      target.voters.push('YOU (HOST)');
      this.state.humanVote = scenarioId;
      this.pushLog(`You voted for ${target.name}.`);
    }
  }

  /**
   * Steps countdown during TOURNAMENT_VOTE; returns winning scenario when vote resolves.
   */
  public step(dt: number): ScenarioId | null {
    if (this.state.phase !== 'TOURNAMENT_VOTE') return null;
    this.state.voteCountdown = Math.max(0, this.state.voteCountdown - dt);
    if (this.state.voteCountdown <= 0) {
      return this.finalizeVote();
    }
    return null;
  }

  public finalizeVote(): ScenarioId {
    let winner = this.state.voteOptions[0];
    for (const opt of this.state.voteOptions) {
      if (opt.votes > winner.votes) winner = opt;
    }

    const nextId = winner ? winner.scenarioId : this.state.activeScenarioId;
    const scenario = getScenario(nextId);

    this.state.activeScenarioId = nextId;
    this.state.squadsPerFaction = scenario.defaultSquadsPerFaction;
    this.state.cycleNumber += 1;
    this.state.roundNumber += 1;
    this.state.playedThisCycle = [];
    this.state.phase = 'IN_MATCH';
    this.state.voteCountdown = 0;

    this.assignNextRoundRoster(nextId, scenario.defaultSquadsPerFaction);
    this.pushLog(
      `Vote won by ${scenario.name} (${scenario.defaultSquadsPerFaction}v${scenario.defaultSquadsPerFaction}). Starting Cycle ${this.state.cycleNumber}.`
    );
    return nextId;
  }

  public selectScenarioImmediate(scenarioId: ScenarioId): void {
    const scenario = getScenario(scenarioId);
    this.state.activeScenarioId = scenarioId;
    this.state.squadsPerFaction = scenario.defaultSquadsPerFaction;
    this.state.phase = 'IN_MATCH';
    this.assignNextRoundRoster(scenarioId, scenario.defaultSquadsPerFaction);
    this.pushLog(`Loaded scenario ${scenario.name} (${scenario.defaultSquadsPerFaction}v${scenario.defaultSquadsPerFaction}).`);
  }

  public startActiveMatch(): void {
    this.state.phase = 'IN_MATCH';
  }

  /**
   * Core rotation allocator:
   * - Total commander slots = `squadsPerFaction * 2`.
   * - Eligible first: players in FIFO `waitingQueue` who did NOT play in `lastRoundPlayers`.
   * - Backfill second: if fewer eligible players than slots, pull oldest-finished from `lastRoundPlayers`
   *   (which are in FIFO order at the tail of `waitingQueue`).
   * - AI Commander backfill: any remaining slots are filled with AI Commanders.
   */
  private assignNextRoundRoster(
    scenarioId: ScenarioId,
    squadsPerFaction: number,
    respectNoBackToBack = true
  ): void {
    const scenario = getScenario(scenarioId);
    const totalSlots = squadsPerFaction * 2;

    // Split waitingQueue into fresh (did not play last round) and recent (played last round)
    const freshEligible = this.state.waitingQueue.filter(
      (id) => !respectNoBackToBack || !this.state.lastRoundPlayers.includes(id)
    );
    const recentBackfill = this.state.waitingQueue.filter(
      (id) => respectNoBackToBack && this.state.lastRoundPlayers.includes(id)
    );

    const chosenIds: string[] = [];
    for (const id of freshEligible) {
      if (chosenIds.length >= totalSlots) break;
      chosenIds.push(id);
    }
    // Only allow back-to-back if queue lacked enough eligible players (oldest finished first)
    if (chosenIds.length < totalSlots) {
      for (const id of recentBackfill) {
        if (chosenIds.length >= totalSlots) break;
        chosenIds.push(id);
      }
    }

    const orderNames = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT'];
    const outlawNames = ['VIPER', 'COBRA', 'JACKAL', 'HYDRA', 'KRAIT', 'MAMBA'];
    const roster: MatchSlotAssignment[] = [];

    for (let i = 0; i < totalSlots; i++) {
      const faction: Faction = i % 2 === 0 ? 'order' : 'outlaw';
      const factionIdx = Math.floor(i / 2);
      const squadName = faction === 'order' ? orderNames[factionIdx] ?? `ORD-${factionIdx + 1}` : outlawNames[factionIdx] ?? `OUT-${factionIdx + 1}`;
      const pid = chosenIds[i] ?? null;
      const player = pid ? this.state.connectedPlayers.find((p) => p.id === pid) : null;

      roster.push({
        slotIndex: i,
        faction,
        squadName,
        playerId: player ? player.id : null,
        playerName: player ? player.name : `AI CMDR [${squadName}]`,
        isAI: !player,
      });
    }

    this.state.activeRoster = roster;
    this.state.activeScenarioId = scenario.id;
    this.state.squadsPerFaction = squadsPerFaction;
  }

  private pushLog(msg: string): void {
    this.state.rotationLog.unshift(msg);
    if (this.state.rotationLog.length > 6) {
      this.state.rotationLog.length = 6;
    }
  }
}
