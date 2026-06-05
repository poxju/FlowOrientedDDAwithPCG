// ================================================================
//  AdaptiveSGA.ts
//  Q-learning difficulty agent for endless runner (Sithungu & Ehlers, CIIS 2020)
//
//  TD update for run t uses next state from run t+1 (deferred bootstrap).
//  Reward: r = 1 − |g| with g = (D − T) / T (distance flow-gap).
// ================================================================

export type RunState = 'SURVIVED' | 'DIED_EARLY' | 'NEAR_MISS';

export type DiffAction = 'SCALE_UP' | 'SCALE_DOWN' | 'DO_NOTHING';

type QTable = Record<RunState, Record<DiffAction, number>>;

export interface RunResult {
  distanceSurvived: number;
  runDuration: number;
  nearMissCount: number;
  firstHitAbsorbed: boolean;
  deathCause: string | null;
}

export interface AdaptiveSGAConfig {
  alpha?: number;
  gamma?: number;
  /** Initial exploration rate (decays toward epsilonFloor). */
  epsilonStart?: number;
  epsilonFloor?: number;
  /** Per fatal run, ε ← max(floor, ε × epsilonDecay). */
  epsilonDecay?: number;
  warmupTarget?: number;
  warmupRuns?: number;
  rollingWindow?: number;
  adaptiveTargetScale?: number;
  nearMissThreshold?: number;
  pDelta?: number;
}

interface PendingTransition {
  state: RunState;
  action: DiffAction;
  reward: number;
}

/** g = (D − T) / T; reward = 1 − |g| ∈ [0, 1]. */
export function distanceFlowGap(distance: number, target: number): number {
  const denom = Math.max(target, 1e-6);
  return (distance - target) / denom;
}

export function proximityReward(distance: number, target: number): number {
  const g = distanceFlowGap(distance, target);
  return 1 - Math.min(1, Math.abs(g));
}

export class AdaptiveSGA {
  private readonly alpha: number;
  private readonly gamma: number;
  private readonly epsilonStart: number;
  private readonly epsilonFloor: number;
  private readonly epsilonDecay: number;
  private readonly warmupTarget: number;
  private readonly warmupRuns: number;
  private readonly rollingWindow: number;
  private readonly adaptiveTargetScale: number;
  private readonly nearMissThresh: number;
  private readonly pDelta: number;

  private Q: QTable;
  private terminalDistances: number[] = [];
  private pending: PendingTransition | null = null;
  private epsilon: number;
  private rng: () => number = Math.random;

  /** Target T applied when the latest run was scored */
  lastAppliedTarget = 0;
  /** Target T for the *next* run (after last onRunEnded). */
  nextRunTarget = 0;

  public history: Array<{
    run: number;
    state: RunState;
    action: DiffAction;
    reward: number;
    distance: number;
    pDeltaApplied: number;
    targetEffective: number;
    flowGap: number;
    epsilon: number;
    nextStateUsed?: RunState;
  }> = [];

  private runCount = 0;
  private enabled = true;

  constructor(config: AdaptiveSGAConfig = {}) {
    this.alpha = config.alpha ?? 0.7;
    this.gamma = config.gamma ?? 0.99;
    this.epsilonStart = config.epsilonStart ?? 0.4;
    this.epsilonFloor = config.epsilonFloor ?? 0.05;
    this.epsilonDecay = config.epsilonDecay ?? 0.995;
    this.warmupTarget = config.warmupTarget ?? 150;
    this.warmupRuns = config.warmupRuns ?? 10;
    this.rollingWindow = Math.max(1, config.rollingWindow ?? 10);
    this.adaptiveTargetScale = config.adaptiveTargetScale ?? 1.1;
    this.nearMissThresh = config.nearMissThreshold ?? 0.8;
    this.pDelta = config.pDelta ?? 0.06;

    this.Q = {
      SURVIVED: { SCALE_UP: 0, SCALE_DOWN: 0, DO_NOTHING: 0 },
      DIED_EARLY: { SCALE_UP: 0, SCALE_DOWN: 0, DO_NOTHING: 0 },
      NEAR_MISS: { SCALE_UP: 0, SCALE_DOWN: 0, DO_NOTHING: 0 },
    };

    this.epsilon = this.epsilonStart;
    this.lastAppliedTarget = this.warmupTarget;
    this.nextRunTarget = this.warmupTarget;
  }

  /** Seeded RNG for reproducible ε-greedy (synthetic eval). */
  setRng(rng: () => number): void {
    this.rng = rng;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  getEpsilon(): number {
    return this.epsilon;
  }

  getLastAction(): DiffAction | null {
    const last = this.history[this.history.length - 1];
    return last?.action ?? null;
  }

  /** Target distance for scoring the upcoming / current run. */
  getTargetForNextRun(): number {
    return this.nextRunTarget;
  }

  /**
   * End of fatal run: complete deferred Q(s,a,r,s') from previous run, then
   * choose action for this run (stored until next visit).
   */
  onRunEnded(result: RunResult): number {
    if (!this.enabled) return 0;

    if (!result.firstHitAbsorbed) {
      this.runCount++;
    }

    const targetUsed = this.resolveTargetDistance();
    this.lastAppliedTarget = targetUsed;

    const state = this.classify(result, targetUsed);
    const reward = proximityReward(result.distanceSurvived, targetUsed);
    const flowGap = distanceFlowGap(result.distanceSurvived, targetUsed);

    let nextStateUsed: RunState | undefined;
    if (this.pending) {
      nextStateUsed = state;
      this.updateQ(this.pending.state, this.pending.action, this.pending.reward, state);
      this.pending = null;
    }

    const action = this.chooseAction(state);
    this.pending = { state, action, reward };

    const delta = this.actionToPDelta(action);

    if (!result.firstHitAbsorbed) {
      this.terminalDistances.push(result.distanceSurvived);
      const cap = this.rollingWindow * 40;
      if (this.terminalDistances.length > cap) {
        this.terminalDistances = this.terminalDistances.slice(-this.rollingWindow * 10);
      }
      this.decayEpsilon();
    }

    this.nextRunTarget = this.resolveTargetDistance();

    this.history.push({
      run: this.runCount,
      state,
      action,
      reward,
      distance: result.distanceSurvived,
      pDeltaApplied: delta,
      targetEffective: targetUsed,
      flowGap,
      epsilon: this.epsilon,
      nextStateUsed,
    });

    return delta;
  }

  /** Flush last pending transition with terminal bootstrap (end of eval session). */
  flushPendingTerminal(): void {
    if (!this.pending) return;
    const bestNext = Math.max(...Object.values(this.Q[this.pending.state]));
    const { state, action, reward } = this.pending;
    const oldQ = this.Q[state][action];
    this.Q[state][action] = (1 - this.alpha) * oldQ + this.alpha * (reward + this.gamma * bestNext);
    this.pending = null;
  }

  getQTable(): Readonly<QTable> {
    return this.Q;
  }

  getActionCounts(): Record<DiffAction, number> {
    const c: Record<DiffAction, number> = { SCALE_UP: 0, SCALE_DOWN: 0, DO_NOTHING: 0 };
    for (const h of this.history) c[h.action]++;
    return c;
  }

  printQTable(): void {
    console.log('\n── AdaptiveSGA Q-Table ──────────────────────────');
    console.log(`ε=${this.epsilon.toFixed(3)}  next T≈${this.nextRunTarget.toFixed(1)}`);
    console.log(`${''.padEnd(12)} SCALE_UP   SCALE_DOWN  DO_NOTHING`);
    for (const s of ['SURVIVED', 'DIED_EARLY', 'NEAR_MISS'] as RunState[]) {
      const row = this.Q[s];
      console.log(
        `${s.padEnd(12)} ` +
          `${row.SCALE_UP.toFixed(4).padStart(8)}   ` +
          `${row.SCALE_DOWN.toFixed(4).padStart(10)}   ` +
          `${row.DO_NOTHING.toFixed(4).padStart(10)}`,
      );
    }
    console.log('─────────────────────────────────────────────────\n');
  }

  private decayEpsilon(): void {
    this.epsilon = Math.max(this.epsilonFloor, this.epsilon * this.epsilonDecay);
  }

  private resolveTargetDistance(): number {
    const prior = this.terminalDistances.length;
    if (prior < this.warmupRuns) {
      return this.warmupTarget;
    }
    return this.meanLast(this.terminalDistances, this.rollingWindow) * this.adaptiveTargetScale;
  }

  private meanLast(values: number[], n: number): number {
    if (values.length === 0) return this.warmupTarget;
    const slice = values.slice(-n);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  }

  private classify(result: RunResult, targetRef: number): RunState {
    if (result.firstHitAbsorbed) return 'NEAR_MISS';
    if (result.deathCause === null) return 'SURVIVED';

    const ratio = result.distanceSurvived / targetRef;
    if (ratio >= 1.0) return 'SURVIVED';
    if (ratio >= this.nearMissThresh) return 'NEAR_MISS';
    return 'DIED_EARLY';
  }

  private chooseAction(state: RunState): DiffAction {
    if (this.rng() < this.epsilon) {
      const actions: DiffAction[] = ['SCALE_UP', 'SCALE_DOWN', 'DO_NOTHING'];
      return actions[Math.floor(this.rng() * actions.length)];
    }
    return this.bestAction(state);
  }

  private bestAction(state: RunState): DiffAction {
    const row = this.Q[state];
    const actions = Object.keys(row) as DiffAction[];
    const bestVal = Math.max(...actions.map(a => row[a]));
    const tied = actions.filter(a => row[a] === bestVal);
    return tied[Math.floor(this.rng() * tied.length)];
  }

  private updateQ(state: RunState, action: DiffAction, reward: number, nextState: RunState): void {
    const bestNext = Math.max(...Object.values(this.Q[nextState]));
    const oldQ = this.Q[state][action];
    this.Q[state][action] = (1 - this.alpha) * oldQ + this.alpha * (reward + this.gamma * bestNext);
  }

  private actionToPDelta(action: DiffAction): number {
    switch (action) {
      case 'SCALE_UP':
        return this.pDelta;
      case 'SCALE_DOWN':
        return -this.pDelta;
      case 'DO_NOTHING':
        return 0;
    }
  }
}
