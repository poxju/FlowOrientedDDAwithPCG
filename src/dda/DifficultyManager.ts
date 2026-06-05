import {
  ARCHETYPE_TUNING,
  cloneTuning,
  inferFlowArchetype,
  smoothTowardTuning,
  type FlowArchetype,
  type FlowTuning,
} from './PlayerArchetype';
import { PlayerMetrics } from './PlayerMetrics';

// ── Difficulty parameter set ──────────────────────────────────────────────────
export interface DifficultyParams {
  /** World scroll speed in world-units / second */
  gameSpeed:        number;
  /** Probability [0-1] that a row slot generates an obstacle */
  obstacleChance:   number;
  /** Maximum number of blocked lanes in a single obstacle row (1 or 2) */
  maxBlockedLanes:  1 | 2;
  /** Probability [0-1] that a segment gets a coin trail */
  coinChance:       number;
  /** Minimum Z-gap between consecutive obstacle rows within a segment */
  minRowGap:        number;
  /** Number of coins per trail */
  coinsPerTrail:    number;
}

export type FlowState = 'boredom' | 'flow' | 'anxiety';

// ── Difficulty bands (performance P ∈ [0, 1]) ─────────────────────────────────
//
//  P ≈ 0   │ Very weak inferred performance — slow, sparse
//  P → 1   │ Theoretical top skill — scroll speed increases monotonically toward MAX
//
// P never exceeds 1. Long survival ramps pattern (density / gaps) plus extra scroll
// drift — no fixed time constant; softness comes only from smoothed archetype tuning.

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/**
 * Time-floor pull ∈ [0,1] vs survival seconds — asymptotic with no Δt constant;
 * archetype {@link FlowTuning.timeFloorScale} sets how strongly time builds pressure.
 */
function timePullFromSurvival(seconds: number, timeFloorScale: number): number {
  return clamp01(timeFloorScale * (1 - Math.exp(-seconds)));
}

const MIN_PARAMS: DifficultyParams = {
  gameSpeed:       11,    // gentle warmup speed
  obstacleChance:  0.38,
  maxBlockedLanes: 1,
  coinChance:      0.85,
  minRowGap:       9.0,
  coinsPerTrail:   5,
};

const MAX_PARAMS: DifficultyParams = {
  gameSpeed:       22,    // reference top at performance P = 1; survival drift may exceed this
  obstacleChance:  0.80,
  maxBlockedLanes: 2,
  coinChance:      0.35,
  minRowGap:       5.0,
  coinsPerTrail:   3,
};

/** Map clamped performance P ∈ [0,1] to scroll speed (strictly increases with P) */
function speedFromPerformanceP(p01: number): number {
  const t = clamp01(p01);
  return MIN_PARAMS.gameSpeed + (MAX_PARAMS.gameSpeed - MIN_PARAMS.gameSpeed) * t;
}

/** Clamp P ∈ [0,1] ⇒ interpolate non-speed PCG knobs */
function lerpParams(a: DifficultyParams, b: DifficultyParams, tRaw: number): DifficultyParams {
  const t = clamp01(tRaw);
  const c = (x: number, y: number) => x + (y - x) * t;
  return {
    gameSpeed: speedFromPerformanceP(t),
    obstacleChance:  Math.min(0.94, c(a.obstacleChance, b.obstacleChance)),
    maxBlockedLanes: t >= 0.50 ? 2 : 1,
    coinChance:      Math.max(0.08, c(a.coinChance,     b.coinChance)),
    minRowGap:       Math.max(3.0,  c(a.minRowGap,      b.minRowGap)),
    coinsPerTrail:   Math.max(1, Math.round(c(a.coinsPerTrail, b.coinsPerTrail))),
  };
}

/** Extra tighten + scroll lift from survival without bumping P above 1 (no speed ceiling). */
function applySurvivalRamp(
  p: DifficultyParams,
  survivalSec: number,
  timeFloorScale: number,
): DifficultyParams {
  const sat = timePullFromSurvival(survivalSec, timeFloorScale);
  const span = MAX_PARAMS.gameSpeed - MIN_PARAMS.gameSpeed;
  const gameSpeed =
    p.gameSpeed + sat * span * 0.26 + survivalSec * 0.04 * timeFloorScale;
  return {
    ...p,
    gameSpeed,
    obstacleChance: Math.min(0.94, p.obstacleChance + 0.1 * sat),
    minRowGap: Math.max(3.0, p.minRowGap - 0.55 * sat),
  };
}

// ── Flow channel baseline (replaced at runtime by per-archetype `FlowTuning`) ──

/** How fast tuned params glide toward the inferred archetype (per second) */
const TUNING_BLEND_RATE = 1.65;

// ── DifficultyManager ─────────────────────────────────────────────────────────
/**
 * Flow-Theory DDA engine.
 *
 * {@link FlowArchetype} selects flow margins, lerp speeds, hit penalty, and time-pull scale.
 *
 * **Performance P ∈ [0,1]**: ~0 = weakest inferred play, ~1 = best trackable band (target).
 * `targetP = max(skillBand, timePull)` (`timePull` from survival + archetype scale, no Δt divisor).
 * Base scroll rises with smoothed `currentP`; survival adds ramped density/gaps plus unbounded
 * scroll drift (`applySurvivalRamp`) without pushing P past 1.
 *
 * `currentP` lerps toward capped `targetP`; anxiety logic can pull `targetP` down. `onHit()`
 * drops both P values via archetype penalty.
 */
export class DifficultyManager {
  static readonly UPDATE_INTERVAL = 2; // seconds — check skill frequently
  /** After a hit, hold back time-floor rebound and hard segment picks */
  static readonly RECOVERY_DURATION = 9;

  private metrics:      PlayerMetrics;
  private currentP      = 0.10;
  private targetP       = 0.10;
  private _rawSkill     = 0.0;
  private sinceUpdate   = 0;
  private recoverySec   = 0;
  private currentParams: DifficultyParams;

  /** Smoothed flow knobs — follow `inferFlowArchetype` + ARCHETYPE_TUNING */
  private tuning: FlowTuning = cloneTuning(ARCHETYPE_TUNING.casual);
  private targetTuning: FlowTuning = ARCHETYPE_TUNING.casual;
  private _flowArchetype: FlowArchetype = 'casual';
  private staticMode = false;
  private staticP = 0.5;
  /** Arm A: difficulty from elapsed time only (Subway Surfers–style baseline). */
  private timeRampOnly = false;

  constructor(metrics: PlayerMetrics) {
    this.metrics       = metrics;
    this.currentParams = lerpParams(MIN_PARAMS, MAX_PARAMS, 0.10);
  }

  reset(): void {
    if (this.staticMode) {
      this.currentP      = this.staticP;
      this.targetP       = this.staticP;
      this._rawSkill     = 0.0;
      this.sinceUpdate   = 0;
      this.recoverySec   = 0;
      this.currentParams = lerpParams(MIN_PARAMS, MAX_PARAMS, this.staticP);
      this.tuning        = cloneTuning(ARCHETYPE_TUNING.casual);
      this.targetTuning  = ARCHETYPE_TUNING.casual;
      this._flowArchetype = 'casual';
      return;
    }
    this.currentP      = 0.10;
    this.targetP       = 0.10;
    this._rawSkill     = 0.0;
    this.sinceUpdate   = 0;
    this.recoverySec   = 0;
    this.currentParams = lerpParams(MIN_PARAMS, MAX_PARAMS, 0.10);
    this.tuning        = cloneTuning(ARCHETYPE_TUNING.casual);
    this.targetTuning  = ARCHETYPE_TUNING.casual;
    this._flowArchetype = 'casual';
  }

  /** Control arm: fixed performance P with no metric-driven adaptation. */
  setStaticMode(enabled: boolean, p = 0.5): void {
    this.staticMode = enabled;
    this.staticP = clamp01(p);
    if (enabled) {
      this.timeRampOnly = false;
      this.currentP = this.staticP;
      this.targetP = this.staticP;
      this.recoverySec = 0;
      this.recomputeParams();
    }
  }

  get isStaticMode(): boolean {
    return this.staticMode;
  }

  /**
   * Synthetic eval Arm A: target P follows survival time only (no skill personalization).
   * Uses fixed casual archetype tuning for a consistent time floor across bots.
   */
  setTimeRampOnly(enabled: boolean): void {
    this.timeRampOnly = enabled;
    if (enabled) {
      this.staticMode = false;
      this.tuning = cloneTuning(ARCHETYPE_TUNING.casual);
      this.targetTuning = ARCHETYPE_TUNING.casual;
      this._flowArchetype = 'casual';
    }
  }

  get isTimeRampOnly(): boolean {
    return this.timeRampOnly;
  }

  /** Seed performance P at run start (synthetic eval: carry between-run adjustments). */
  setInitialPerformance(p: number): void {
    const v = clamp01(p);
    this.currentP = v;
    this.targetP = v;
    this.recomputeParams();
  }

  /**
   * Call immediately when the player is hit.
   * Drops both currentP and targetP for an instant breather,
   * then lets the flow system gradually rebuild the challenge.
   */
  onHit(): void {
    if (this.staticMode || this.timeRampOnly) return;
    const drop = this.tuning.hitPenalty;
    this.currentP = Math.max(0, this.currentP - drop);
    this.targetP  = Math.max(0, this.targetP  - drop);
    this.recoverySec = DifficultyManager.RECOVERY_DURATION;
    // Force an immediate target recompute so recovery uses fresh metrics
    this.sinceUpdate = DifficultyManager.UPDATE_INTERVAL;
    this.recomputeParams();
  }

  /** Apply AdaptiveSGA (or other) P-shift; clamps to [0, 1]. */
  shiftP(delta: number): void {
    if (this.staticMode) return;
    const next = clamp01(this.currentP + delta);
    this.currentP = next;
    this.targetP = clamp01(this.targetP + delta);
  }

  update(dt: number): void {
    if (this.staticMode) {
      this.currentP = this.staticP;
      this.targetP = this.staticP;
      this.recomputeParams();
      return;
    }

    if (this.timeRampOnly) {
      this.sinceUpdate += dt;
      if (this.sinceUpdate >= DifficultyManager.UPDATE_INTERVAL) {
        this.sinceUpdate = 0;
        this.targetP = clamp01(this.computeFlowTarget());
      }
      const lerpRate = this.tuning.lerpUp;
      this.currentP += (this.targetP - this.currentP) * Math.min(1, lerpRate * dt);
      this.currentP = clamp01(Math.max(0, this.currentP));
      this.recomputeParams();
      return;
    }

    smoothTowardTuning(this.tuning, this.targetTuning, dt, TUNING_BLEND_RATE);

    if (this.recoverySec > 0) {
      this.recoverySec = Math.max(0, this.recoverySec - dt);
    }

    this.sinceUpdate += dt;

    if (this.sinceUpdate >= DifficultyManager.UPDATE_INTERVAL) {
      this.sinceUpdate = 0;
      this.targetP     = clamp01(this.computeFlowTarget());
      this.applyRecoveryTargetCap();
    }

    // ── Anxiety correction (every frame, no interval wait) ────────────────
    // Compare against *intended* difficulty (skill + time floor), not skill alone —
    // otherwise time-scaled escalation reads as “over difficulty” and falsely
    // triggers relief / chunk refreshes while the player is doing fine.
    const intended = this.intendedDifficulty();
    if (this.currentP > intended + this.tuning.anxietyMargin) {
      this.targetP = Math.min(this.targetP, intended);
    }

    // Skill-aligned anxiety (same test as flowState / graph strip): when difficulty
    // is stretched past skill, do not let time floor keep inflating targetP — otherwise
    // airspeed rises while the HUD already shows ANXIETY.
    const skillBand = clamp01(this._rawSkill + this.tuning.flowDelta);
    if (this.currentP > skillBand + this.tuning.anxietyMargin) {
      this.targetP = Math.min(this.targetP, skillBand + this.tuning.anxietyMargin);
    }
    this.applyRecoveryTargetCap();
    this.targetP = clamp01(Math.max(0, this.targetP));

    const goingUp  = this.targetP > this.currentP;
    let lerpRate = goingUp ? this.tuning.lerpUp : this.tuning.lerpDown;
    if (this.recoverySec > 0 && goingUp) {
      lerpRate *= 0.14;
    }
    this.currentP += (this.targetP - this.currentP) * Math.min(1, lerpRate * dt);
    this.currentP = clamp01(Math.max(0, this.currentP));

    this.recomputeParams();
  }

  // ── Getters ───────────────────────────────────────────────────────────────

  get params(): DifficultyParams { return this.currentParams; }
  get performanceScore(): number  { return this.currentP; }
  get rawSkillScore(): number     { return this._rawSkill; }

  /** Effective DDA target P (after anxiety caps) — matches what currentP lerps toward */
  get ddaTargetScore(): number { return this.targetP; }

  /** Inferred player style (updates every UPDATE_INTERVAL seconds + smooth tuning blend) */
  get flowArchetype(): FlowArchetype { return this._flowArchetype; }

  /** True for a few seconds after {@link onHit} — PCG should prefer recovery templates */
  get inRecovery(): boolean { return this.recoverySec > 0; }

  /**
   * Flow / boredom / anxiety for the HUD.
   *
   * Anxiety must NOT use `intendedDifficulty()` for the comparison: that value already
   * includes the time floor, and `currentP` is literally steered toward it — so
   * `currentP > intended + ε` is almost never true and the label sticks on FLOW
   * while the player feels overwhelmed by speed/time pressure.
   *
   * Instead, anxiety means “difficulty has outpaced *skill-based* expectation”
   * (stretch from survival time counts as stress even when the math ‘targets’ it).
   */
  get flowState(): FlowState {
    const skillBand = clamp01(this._rawSkill + this.tuning.flowDelta);

    if (this.recoverySec > 0) {
      if (this.currentP > skillBand + this.tuning.anxietyMargin) return 'anxiety';
      return 'flow';
    }

    if (this.currentP > skillBand + this.tuning.anxietyMargin) return 'anxiety';
    if (this.currentP < skillBand - this.tuning.boredomMargin) return 'boredom';
    return 'flow';
  }

  // ── Private ───────────────────────────────────────────────────────────────

  /** Same combination as computeFlowTarget — max(skill line, time floor). */
  private intendedDifficulty(): number {
    const skillLine = clamp01(this._rawSkill + this.tuning.flowDelta);
    const timePull = timePullFromSurvival(this.metrics.survivalTime, this.tuning.timeFloorScale);
    return Math.max(skillLine, timePull);
  }

  private computeFlowTarget(): number {
    const { hitRate, coinRate, survivalTime } = this.metrics;

    // Hit-dominated skill — a clean run pushes rawSkill toward 1.0
    this._rawSkill = 0.85 * (1 - hitRate) + 0.15 * coinRate;

    if (this.timeRampOnly) {
      return timePullFromSurvival(survivalTime, this.tuning.timeFloorScale);
    }

    this._flowArchetype = inferFlowArchetype(this.metrics, this._rawSkill);
    this.targetTuning    = ARCHETYPE_TUNING[this._flowArchetype];

    const skillTarget = clamp01(this._rawSkill + this.tuning.flowDelta);

    if (this.recoverySec > 0) {
      return skillTarget;
    }

    const timePull = timePullFromSurvival(survivalTime, this.tuning.timeFloorScale);

    return Math.max(skillTarget, timePull);
  }

  /** Keep post-hit breather from being erased by survival time floor on the next tick */
  private applyRecoveryTargetCap(): void {
    if (this.recoverySec <= 0) return;
    const skillTarget = clamp01(this._rawSkill + this.tuning.flowDelta);
    this.targetP = Math.min(this.targetP, skillTarget + 0.05);
  }

  private survivalRampScale(): number {
    if (this.recoverySec <= 0) return 1;
    const t = 1 - this.recoverySec / DifficultyManager.RECOVERY_DURATION;
    return 0.12 + 0.88 * t;
  }

  private recomputeParams(): void {
    if (this.staticMode) {
      this.currentParams = lerpParams(MIN_PARAMS, MAX_PARAMS, this.staticP);
      return;
    }
    let next = lerpParams(MIN_PARAMS, MAX_PARAMS, this.currentP);
    next = applySurvivalRamp(
      next,
      this.metrics.survivalTime * this.survivalRampScale(),
      this.tuning.timeFloorScale,
    );
    this.currentParams = next;
  }
}
