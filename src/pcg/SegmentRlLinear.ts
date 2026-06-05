import type { DifficultyManager } from '../dda/DifficultyManager';
import type { PlayerMetrics } from '../dda/PlayerMetrics';
import type { SegmentTemplate } from './TrackSegment';
import {
  LINEAR_FEATURE_DIM,
  N_SEGMENT_ACTIONS,
  actionIndexToTemplate,
  allowedActionIndices,
  dotPhi,
  linearFeatures,
  segmentTransitionReward,
} from './segmentRlShared';

const ALPHA = 0.09;
const GAMMA = 0.92;
const EPSILON = 0.11;
const WEIGHT_PRIOR = 0.02;

export class SegmentRlLinear {
  private readonly w: Float32Array[] = [];
  private lastPhi: Float32Array | null = null;
  private lastAction = -1;
  private hitsAtSegmentStart = 0;
  private primed = false;

  constructor() {
    for (let a = 0; a < N_SEGMENT_ACTIONS; a++) {
      const row = new Float32Array(LINEAR_FEATURE_DIM);
      row.fill(WEIGHT_PRIOR);
      this.w.push(row);
    }
  }

  reset(): void {
    this.lastPhi = null;
    this.lastAction = -1;
    this.hitsAtSegmentStart = 0;
    this.primed = false;
  }

  qValues(phi: Float32Array): Float32Array {
    const out = new Float32Array(N_SEGMENT_ACTIONS);
    for (let a = 0; a < N_SEGMENT_ACTIONS; a++) {
      out[a] = dotPhi(this.w[a]!, phi);
    }
    return out;
  }

  pickTemplate(
    metrics: PlayerMetrics,
    dda: DifficultyManager,
    rng: () => number,
  ): SegmentTemplate {
    const phi = linearFeatures(metrics, dda);
    const hitsNow = metrics.totalHitsCount;
    const flow = dda.flowState;

    if (this.primed && this.lastPhi !== null && this.lastAction >= 0) {
      const hitsDuring = hitsNow - this.hitsAtSegmentStart;
      const r = segmentTransitionReward(flow, hitsDuring);
      const qCur = this.qValues(phi);
      let maxNext = -Infinity;
      for (let a = 0; a < N_SEGMENT_ACTIONS; a++) {
        if (qCur[a]! > maxNext) maxNext = qCur[a]!;
      }
      const a0 = this.lastAction;
      const qSa = dotPhi(this.w[a0]!, this.lastPhi);
      const delta = r + GAMMA * maxNext - qSa;
      const grad = this.w[a0]!;
      for (let i = 0; i < LINEAR_FEATURE_DIM; i++) {
        grad[i] += ALPHA * delta * this.lastPhi[i]!;
      }
    }

    this.primed = true;
    this.hitsAtSegmentStart = hitsNow;
    this.lastPhi = phi;

    const q = this.qValues(phi);
    const allowed = allowedActionIndices(flow, dda.inRecovery);
    let action: number;

    if (rng() < EPSILON) {
      action = allowed[Math.floor(rng() * allowed.length)]!;
    } else {
      let best = allowed[0]!;
      let bestQ = q[best]!;
      for (let i = 1; i < allowed.length; i++) {
        const a = allowed[i]!;
        if (q[a]! > bestQ) {
          bestQ = q[a]!;
          best = a;
        }
      }
      action = best;
    }

    this.lastAction = action;
    return actionIndexToTemplate(action);
  }
}
