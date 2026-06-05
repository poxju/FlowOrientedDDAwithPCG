import type { DifficultyManager } from '../dda/DifficultyManager';
import type { PlayerMetrics } from '../dda/PlayerMetrics';
import type { SegmentTemplate } from './TrackSegment';
import { SegmentRlLinear } from './SegmentRlLinear';
import { SegmentRlTabular } from './SegmentRlTabular';

export type SegmentRlMode = 'rules' | 'tabular' | 'linear';

/** Coordinates rule-only vs tabular Q vs linear function-approximation Q (both learners included). */
export class SegmentRlCoordinator {
  private mode: SegmentRlMode;
  private readonly tabular = new SegmentRlTabular();
  private readonly linear = new SegmentRlLinear();

  constructor(mode: SegmentRlMode = 'tabular') {
    this.mode = mode;
  }

  getMode(): SegmentRlMode {
    return this.mode;
  }

  setMode(mode: SegmentRlMode): void {
    this.mode = mode;
  }

  reset(): void {
    this.tabular.reset();
    this.linear.reset();
  }

  pickTemplate(
    metrics: PlayerMetrics,
    dda: DifficultyManager,
    rng: () => number,
    rulesPick: () => SegmentTemplate,
  ): SegmentTemplate {
    if (this.mode === 'rules') return rulesPick();
    if (this.mode === 'tabular') return this.tabular.pickTemplate(metrics, dda, rng);
    return this.linear.pickTemplate(metrics, dda, rng);
  }
}

export { SegmentRlLinear } from './SegmentRlLinear';
export { SegmentRlTabular } from './SegmentRlTabular';
