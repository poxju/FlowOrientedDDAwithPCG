import type { PlayerMetrics } from './PlayerMetrics';

/** Inferred play style — drives which flow/DDA tuning curve we blend toward. */
export type FlowArchetype = 'learning' | 'casual' | 'skilled' | 'expert';

export interface FlowTuning {
  flowDelta:        number;
  anxietyMargin:    number;
  boredomMargin:    number;
  lerpUp:           number;
  lerpDown:         number;
  hitPenalty:       number;
  /** Multiplier on time-floor pressure (0–1); lower = gentler escalation for newer players */
  timeFloorScale:   number;
}

/**
 * Baseline tuning keyed by archetype.
 * learning  → forgiving stretch, faster relief, weaker time pressure
 * expert    → can handle tighter stretch and full time-ramp
 */
export const ARCHETYPE_TUNING: Record<FlowArchetype, FlowTuning> = {
  learning: {
    flowDelta:      0.08,
    anxietyMargin:  0.20,
    boredomMargin:  0.11,
    lerpUp:         0.22,
    lerpDown:       4.6,
    hitPenalty:     0.36,
    timeFloorScale: 0.42,
  },
  casual: {
    flowDelta:      0.12,
    anxietyMargin:  0.15,
    boredomMargin:  0.15,
    lerpUp:         0.28,
    lerpDown:       4.0,
    hitPenalty:     0.28,
    timeFloorScale: 0.72,
  },
  skilled: {
    flowDelta:      0.13,
    anxietyMargin:  0.14,
    boredomMargin:  0.14,
    lerpUp:         0.33,
    lerpDown:       3.8,
    hitPenalty:     0.25,
    timeFloorScale: 0.88,
  },
  expert: {
    flowDelta:      0.15,
    anxietyMargin:  0.12,
    boredomMargin:  0.16,
    lerpUp:         0.40,
    lerpDown:       3.4,
    hitPenalty:     0.20,
    timeFloorScale: 1.0,
  },
};

/** Shallow clone for mutable smoothing */
export function cloneTuning(t: FlowTuning): FlowTuning {
  return { ...t };
}

/** Move `cur` toward `target`; rate ≈ how fast we blend per second */
export function smoothTowardTuning(cur: FlowTuning, target: FlowTuning, dt: number, rate: number): void {
  const k = Math.min(1, rate * dt);
  cur.flowDelta      += (target.flowDelta      - cur.flowDelta)      * k;
  cur.anxietyMargin  += (target.anxietyMargin  - cur.anxietyMargin)  * k;
  cur.boredomMargin  += (target.boredomMargin  - cur.boredomMargin)  * k;
  cur.lerpUp         += (target.lerpUp         - cur.lerpUp)         * k;
  cur.lerpDown       += (target.lerpDown       - cur.lerpDown)       * k;
  cur.hitPenalty     += (target.hitPenalty     - cur.hitPenalty)     * k;
  cur.timeFloorScale += (target.timeFloorScale - cur.timeFloorScale) * k;
}

/**
 * Pick archetype from rolling metrics. Conservative thresholds to avoid flip-flopping;
 * DifficultyManager still smooth-blends tuning every frame.
 */
export function inferFlowArchetype(metrics: PlayerMetrics, rawSkill: number): FlowArchetype {
  const t  = metrics.survivalTime;
  const hr = metrics.hitRate;

  if (t < 6) return 'casual';

  if (hr > 0.30 || rawSkill < 0.34) return 'learning';
  if (hr > 0.22 || rawSkill < 0.48) return 'casual';

  if (rawSkill > 0.90 && hr < 0.05) return 'expert';
  if (rawSkill > 0.78 && hr < 0.12) return 'skilled';

  return 'casual';
}
