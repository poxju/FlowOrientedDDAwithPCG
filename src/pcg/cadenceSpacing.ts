import type { SegmentTemplate } from './TrackSegment';

/** Named cadence fragment for metrics / debugging */
export type CadenceTag =
  | 'default'
  | 'tight_pair'
  | 'breathing'
  | 'staircase';

export interface CadenceState {
  /** Next gap after this row is a tight follow-up */
  tightPending: boolean;
  staircaseLane: 0 | 1 | 2;
  rowIndex:     number;
}

export function initialCadenceState(): CadenceState {
  return {
    tightPending: false,
    staircaseLane: 1,
    rowIndex:      0,
  };
}

export function spacingAfterRow(
  template: SegmentTemplate,
  minRowGap: number,
  cadence: CadenceState,
  rng: () => number,
): { deltaZ: number; nextState: CadenceState; tag: CadenceTag } {
  const s = { ...cadence };
  s.rowIndex += 1;

  if (s.tightPending) {
    s.tightPending = false;
    return {
      deltaZ: 0.8 + rng() * 0.75,
      nextState: s,
      tag: 'tight_pair',
    };
  }

  let gap   = minRowGap + rng() * 2.5;
  let tag: CadenceTag = 'default';

  if (template === 'gauntlet' && rng() < 0.38) {
    s.tightPending = true;
  }

  if (template === 'sparse' || template === 'recovery') {
    if (rng() < 0.32) {
      gap += 4.5 + rng() * 6;
      tag = 'breathing';
    }
  } else if (template === 'mixed' && rng() < 0.2) {
    gap += 2.2 + rng() * 3.5;
    tag = 'breathing';
  }

  if (template === 'gauntlet' && rng() < 0.14) {
    gap *= 0.72;
  }

  return { deltaZ: gap, nextState: s, tag };
}

export function spacingClearRun(minRowGap: number, rng: () => number): number {
  return 2.8 + rng() * (minRowGap * 0.35);
}
