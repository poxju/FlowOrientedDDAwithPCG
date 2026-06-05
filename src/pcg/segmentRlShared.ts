import type { FlowArchetype } from '../dda/PlayerArchetype';
import type { DifficultyManager, FlowState } from '../dda/DifficultyManager';
import type { PlayerMetrics } from '../dda/PlayerMetrics';
import type { SegmentTemplate } from './TrackSegment';

/** Fixed action order for Q-tables and linear weight rows */
export const SEGMENT_ACTIONS: readonly SegmentTemplate[] = [
  'recovery',
  'sparse',
  'mixed',
  'coin_run',
  'gauntlet',
] as const;

export const N_SEGMENT_ACTIONS = SEGMENT_ACTIONS.length;

export function templateToActionIndex(t: SegmentTemplate): number {
  const i = SEGMENT_ACTIONS.indexOf(t);
  return i >= 0 ? i : 2;
}

export function actionIndexToTemplate(a: number): SegmentTemplate {
  return SEGMENT_ACTIONS[Math.max(0, Math.min(N_SEGMENT_ACTIONS - 1, a))]!;
}

/** Flow-corridor reward + hit penalty for the segment just played */
export function segmentTransitionReward(flow: FlowState, hitsDuringSegment: number): number {
  const flowR = flow === 'flow' ? 1.0 : flow === 'anxiety' ? -1.0 : -0.42;
  return flowR - 0.48 * Math.min(4, hitsDuringSegment);
}

/** Safer template pool so exploration cannot spam gauntlets during anxiety or post-hit recovery */
export function allowedActionIndices(flow: FlowState, inRecovery = false): number[] {
  if (inRecovery) {
    return [0, 1, 3]; // recovery, sparse, coin_run
  }
  if (flow === 'anxiety') {
    return [0, 1, 2]; // recovery, sparse, mixed
  }
  if (flow === 'boredom') {
    return [2, 3, 4]; // mixed, coin_run, gauntlet
  }
  return [0, 1, 2, 3, 4];
}

// ── Tabular state key ────────────────────────────────────────────────────────

export function tabularStateKey(metrics: PlayerMetrics, dda: DifficultyManager): string {
  const flow = dda.flowState;
  const f = flow === 'boredom' ? 'B' : flow === 'flow' ? 'F' : 'A';
  const p = dda.performanceScore;
  const pb = p < 0.34 ? '0' : p < 0.68 ? '1' : '2';
  const hr = metrics.hitRate;
  const hb = hr < 0.12 ? '0' : hr < 0.28 ? '1' : '2';
  const rt = metrics.meanReactionResolveSec;
  const rb = rt < 0.40 ? '0' : rt < 0.95 ? '1' : '2';
  const nmr = metrics.nearMissRate;
  const nb = nmr < 0.16 ? '0' : nmr < 0.42 ? '1' : '2';
  const arch = dda.flowArchetype;
  const ab = arch === 'learning' || arch === 'casual' ? '0' : '1';
  return `${f}${pb}${hb}${rb}${nb}${ab}`;
}

// ── Linear features φ(s) — shared dim for semi-gradient Q-learning ───────────

export const LINEAR_FEATURE_DIM = 13;

export function linearFeatures(metrics: PlayerMetrics, dda: DifficultyManager): Float32Array {
  const phi = new Float32Array(LINEAR_FEATURE_DIM);
  const flow = dda.flowState;
  phi[0] = 1;
  phi[1] = flow === 'boredom' ? 1 : 0;
  phi[2] = flow === 'flow' ? 1 : 0;
  phi[3] = flow === 'anxiety' ? 1 : 0;
  phi[4] = Math.max(0, Math.min(1, dda.performanceScore));
  phi[5] = Math.max(0, Math.min(1, metrics.hitRate));
  phi[6] = Math.max(0, Math.min(1, metrics.coinRate));
  phi[7] = Math.max(0, Math.min(1, metrics.meanReactionResolveSec / 2));
  phi[8] = Math.max(0, Math.min(1, metrics.nearMissRate));

  const arch: FlowArchetype = dda.flowArchetype;
  phi[9]  = arch === 'learning' ? 1 : 0;
  phi[10] = arch === 'casual' ? 1 : 0;
  phi[11] = arch === 'skilled' ? 1 : 0;
  phi[12] = arch === 'expert' ? 1 : 0;
  return phi;
}

export function dotPhi(w: Float32Array, phi: Float32Array): number {
  let s = 0;
  for (let i = 0; i < phi.length; i++) s += w[i] * phi[i];
  return s;
}
