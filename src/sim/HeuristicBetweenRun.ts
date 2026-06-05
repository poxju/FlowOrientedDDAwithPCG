import type { DiffAction } from '../dda/AdaptiveSGA';
import type { RunResult } from '../dda/AdaptiveSGA';

export interface HeuristicBetweenRunConfig {
  targetDistance?: number;
  nearMissThreshold?: number;
  pDelta?: number;
}

export class HeuristicBetweenRun {
  private readonly targetDistance: number;
  private readonly nearMissThresh: number;
  private readonly pDelta: number;
  private enabled = true;
  lastAction: DiffAction = 'DO_NOTHING';

  constructor(config: HeuristicBetweenRunConfig = {}) {
    this.targetDistance = config.targetDistance ?? 150;
    this.nearMissThresh = config.nearMissThreshold ?? 0.8;
    this.pDelta = config.pDelta ?? 0.06;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  getTargetForNextRun(): number {
    return this.targetDistance;
  }

  onRunEnded(result: RunResult): number {
    if (!this.enabled) {
      this.lastAction = 'DO_NOTHING';
      return 0;
    }

    const state = this.classify(result, this.targetDistance);
    const action = this.actionForState(state);
    this.lastAction = action;
    return this.actionToPDelta(action);
  }

  private classify(result: RunResult, targetRef: number): 'SURVIVED' | 'DIED_EARLY' | 'NEAR_MISS' {
    if (result.firstHitAbsorbed) return 'NEAR_MISS';
    if (result.deathCause === null) return 'SURVIVED';

    const ratio = result.distanceSurvived / targetRef;
    if (ratio >= 1.0) return 'SURVIVED';
    if (ratio >= this.nearMissThresh) return 'NEAR_MISS';
    return 'DIED_EARLY';
  }

  private actionForState(state: 'SURVIVED' | 'DIED_EARLY' | 'NEAR_MISS'): DiffAction {
    switch (state) {
      case 'DIED_EARLY':
        return 'SCALE_DOWN';
      case 'SURVIVED':
        return 'SCALE_UP';
      case 'NEAR_MISS':
        return 'DO_NOTHING';
    }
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
