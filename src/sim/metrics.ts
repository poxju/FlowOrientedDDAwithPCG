import { distanceFlowGap } from '../dda/AdaptiveSGA';

/** Relative distance flow-gap g = (D − T) / T. */
export { distanceFlowGap };

export function absDistanceFlowGap(distance: number, target: number): number {
  return Math.abs(distanceFlowGap(distance, target));
}

export const FLOW_CHANNEL_BAND = 0.15;

export function inFlowChannel(distance: number, target: number, band = FLOW_CHANNEL_BAND): boolean {
  return absDistanceFlowGap(distance, target) <= band;
}

/** Per-run accumulator: time-weighted mean |g| with fixed T for the run. */
export class RunFlowMetrics {
  private gapSum = 0;
  private gapWeight = 0;
  private inChannelSec = 0;
  private totalSec = 0;

  constructor(private readonly targetDistance: number) {}

  tick(distance: number, dt: number): void {
    const gap = absDistanceFlowGap(distance, this.targetDistance);
    this.gapSum += gap * dt;
    this.gapWeight += dt;
    this.totalSec += dt;
    if (inFlowChannel(distance, this.targetDistance)) {
      this.inChannelSec += dt;
    }
  }

  /** End-of-run |g| for logging. */
  endGap(distance: number): number {
    return absDistanceFlowGap(distance, this.targetDistance);
  }

  get meanFlowGap(): number {
    return this.gapWeight > 0 ? this.gapSum / this.gapWeight : 0;
  }

  get timeInFlowChannel(): number {
    return this.totalSec > 0 ? this.inChannelSec / this.totalSec : 0;
  }
}

export function varianceAcrossBots(botMeanGaps: number[]): number {
  const n = botMeanGaps.length;
  if (n < 2) return 0;
  const mean = botMeanGaps.reduce((a, b) => a + b, 0) / n;
  return botMeanGaps.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
}

export interface ConvergenceTrackerConfig {
  windowSize?: number;
  stableRuns?: number;
  relChangeThreshold?: number;
}

export class ConvergenceTracker {
  private readonly windowSize: number;
  private readonly stableRuns: number;
  private readonly relChangeThreshold: number;
  private readonly history: number[] = [];
  private convergenceRun: number | null = null;

  constructor(config: ConvergenceTrackerConfig = {}) {
    this.windowSize = config.windowSize ?? 20;
    this.stableRuns = config.stableRuns ?? 10;
    this.relChangeThreshold = config.relChangeThreshold ?? 0.05;
  }

  recordRun(runIndex: number, meanFlowGap: number): void {
    this.history.push(meanFlowGap);
    if (this.convergenceRun !== null) return;
    if (this.history.length < this.windowSize + this.stableRuns) return;

    let stable = 0;
    for (let i = this.windowSize; i < this.history.length; i++) {
      const window = this.history.slice(i - this.windowSize, i);
      const prev = this.history.slice(i - this.windowSize - 1, i - 1);
      if (prev.length < this.windowSize) break;

      const meanW = mean(window);
      const meanP = mean(prev);
      const denom = Math.max(meanP, 1e-6);
      const relChange = Math.abs(meanW - meanP) / denom;

      if (relChange < this.relChangeThreshold) {
        stable++;
        if (stable >= this.stableRuns) {
          this.convergenceRun = runIndex - this.stableRuns + 1;
          return;
        }
      } else {
        stable = 0;
      }
    }
  }

  get runsToConvergence(): number | null {
    return this.convergenceRun;
  }
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function meanStd(values: number[]): { mean: number; std: number } {
  const n = values.length;
  if (n === 0) return { mean: 0, std: 0 };
  const meanVal = values.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean: meanVal, std: 0 };
  const variance = values.reduce((s, x) => s + (x - meanVal) ** 2, 0) / (n - 1);
  return { mean: meanVal, std: Math.sqrt(variance) };
}
