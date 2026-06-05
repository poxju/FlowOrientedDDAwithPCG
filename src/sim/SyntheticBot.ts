import type { FlowArchetype } from '../dda/PlayerArchetype';
import { avoidProbability } from './logistic';

export interface SyntheticBotDef {
  id: string;
  /** Human-readable label (Weak, Average, …) */
  label: string;
  archetype: FlowArchetype;
  /** Ground-truth skill scalar ∈ [0, 1] — target difficulty for flow-gap metrics */
  skill: number;
  /** Logistic steepness β — higher = more consistent execution */
  beta: number;
  /** Mean reaction time (ms) for lognormal sampler */
  reactionMeanMs: number;
  /** Obstacle interaction rate (events / second) */
  obsPerSec: number;
  /** Coin interaction rate */
  coinPerSec: number;
  coinCollectFrac: number;
}

export class SyntheticBot {
  readonly def: SyntheticBotDef;

  constructor(def: SyntheticBotDef) {
    this.def = def;
  }

  get skill(): number {
    return this.def.skill;
  }

  get id(): string {
    return this.def.id;
  }

  /** Sample reaction time in seconds (lognormal, stochastic execution). */
  sampleReactionSec(rng: () => number): number {
    const mu = Math.log(this.def.reactionMeanMs);
    const sigma = 0.35;
    const u1 = Math.max(rng(), 1e-10);
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const ms = Math.exp(mu + sigma * z);
    return Math.max(0.05, ms / 1000);
  }

  /** Bernoulli trial: did the bot avoid the obstacle at this difficulty? */
  attemptAvoid(difficulty: number, rng: () => number): boolean {
    const p = avoidProbability(this.def.skill, difficulty, this.def.beta);
    return rng() < p;
  }
}
