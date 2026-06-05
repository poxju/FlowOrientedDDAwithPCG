import type { DifficultyManager } from '../dda/DifficultyManager';
import type { PlayerMetrics } from '../dda/PlayerMetrics';
import type { SegmentTemplate } from './TrackSegment';
import {
  N_SEGMENT_ACTIONS,
  actionIndexToTemplate,
  allowedActionIndices,
  segmentTransitionReward,
  tabularStateKey,
} from './segmentRlShared';

const ALPHA = 0.16;
const GAMMA = 0.92;
const EPSILON = 0.11;
const DEFAULT_Q = 0.08;

export class SegmentRlTabular {
  private readonly q = new Map<string, Float32Array>();
  private lastKey: string | null = null;
  private lastAction = -1;
  private hitsAtSegmentStart = 0;
  private primed = false;

  reset(): void {
    this.lastKey = null;
    this.lastAction = -1;
    this.hitsAtSegmentStart = 0;
    this.primed = false;
  }

  row(key: string): Float32Array {
    let r = this.q.get(key);
    if (!r) {
      r = new Float32Array(N_SEGMENT_ACTIONS);
      r.fill(DEFAULT_Q);
      this.q.set(key, r);
    }
    return r;
  }

  pickTemplate(
    metrics: PlayerMetrics,
    dda: DifficultyManager,
    rng: () => number,
  ): SegmentTemplate {
    const hitsNow = metrics.totalHitsCount;
    const flow = dda.flowState;
    const key = tabularStateKey(metrics, dda);

    if (this.primed && this.lastKey !== null && this.lastAction >= 0) {
      const hitsDuring = hitsNow - this.hitsAtSegmentStart;
      const r = segmentTransitionReward(flow, hitsDuring);
      const rowPrev = this.row(this.lastKey);
      const rowCur = this.row(key);
      let maxNext = -Infinity;
      for (let a = 0; a < N_SEGMENT_ACTIONS; a++) {
        if (rowCur[a]! > maxNext) maxNext = rowCur[a]!;
      }
      const target = r + GAMMA * maxNext;
      const a0 = this.lastAction;
      const td = target - rowPrev[a0]!;
      rowPrev[a0] = rowPrev[a0]! + ALPHA * td;
    }

    this.primed = true;
    this.hitsAtSegmentStart = hitsNow;
    this.lastKey = key;

    const allowed = allowedActionIndices(flow, dda.inRecovery);
    const row = this.row(key);
    let action: number;

    if (rng() < EPSILON) {
      action = allowed[Math.floor(rng() * allowed.length)]!;
    } else {
      let best = allowed[0]!;
      let bestQ = row[best]!;
      for (let i = 1; i < allowed.length; i++) {
        const a = allowed[i]!;
        if (row[a]! > bestQ) {
          bestQ = row[a]!;
          best = a;
        }
      }
      action = best;
    }

    this.lastAction = action;
    return actionIndexToTemplate(action);
  }
}
