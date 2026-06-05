import type { FlowState } from '../dda/DifficultyManager';
import type { FlowArchetype } from '../dda/PlayerArchetype';
import type { SegmentTemplate } from './TrackSegment';

/**
 * Picks a segment template from DDA state — couples level *structure* to flow and difficulty,
 * not only scalar params. Used as the rule-based baseline and by console sims.
 */
export function pickSegmentTemplateRules(
  p: number,
  flow: FlowState,
  arch: FlowArchetype,
  rng: () => number = Math.random,
  inRecovery = false,
): SegmentTemplate {
  const r = rng();

  if (inRecovery) {
    if (r < 0.62) return 'recovery';
    if (r < 0.88) return 'sparse';
    return 'coin_run';
  }

  if (flow === 'anxiety') {
    if (r < 0.55) return 'recovery';
    if (r < 0.85) return 'sparse';
    return 'mixed';
  }

  if (flow === 'boredom') {
    if (r < 0.4) return 'gauntlet';
    if (r < 0.75) return 'mixed';
    return 'coin_run';
  }

  // flow
  if (arch === 'learning') {
    if (r < 0.35) return 'sparse';
    if (r < 0.7) return 'coin_run';
    return 'mixed';
  }
  if (arch === 'expert' || arch === 'skilled') {
    if (p > 0.55 && r < 0.4) return 'gauntlet';
    if (r < 0.45) return 'mixed';
    if (r < 0.75) return 'coin_run';
    return 'sparse';
  }

  // casual default
  if (p > 0.65 && r < 0.35) return 'gauntlet';
  if (r < 0.3) return 'coin_run';
  if (r < 0.65) return 'mixed';
  return 'sparse';
}

/** Alias for tools / scripts — identical to {@link pickSegmentTemplateRules}. */
export const pickSegmentTemplate = pickSegmentTemplateRules;
