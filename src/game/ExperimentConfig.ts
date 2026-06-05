import type { SegmentRlMode } from '../pcg/SegmentRlCoordinator';
import {
  armForParticipant,
  resolveParticipantId,
  type StudyArm,
} from './participantRegistry';

export interface ExperimentConfig {
  /** Full flow-theory DDA (false = fixed P=0.5) */
  ddaEnabled: boolean;
  /** Between-run Q-learning P nudge */
  adaptiveSgaEnabled: boolean;
  /** Segment picker mode when DDA is on */
  segmentMode: SegmentRlMode;
  /** When DDA off, force this template for all segments */
  staticPcgTemplate: 'mixed';
  /** Anonymous participant code from ?pid=P001 (study mode) */
  participantId: string | null;
  /** Experimental arm */
  arm: StudyArm;
}

const DEFAULT_SEGMENT_MODE: SegmentRlMode = 'linear';

/**
 * Parse experiment config from URL.
 * Study mode: `/?pid=P001` uses pre-randomized arm from participant registry.
 * Manual override: `/?dda=0` or `/?arm=control` for pilots.
 */
export function parseExperimentConfig(search = typeof window !== 'undefined' ? window.location.search : ''): ExperimentConfig {
  const params = new URLSearchParams(search);
  const participantId = resolveParticipantId(search);

  const armParam = params.get('arm');
  let arm: StudyArm;
  if (armParam === 'treatment' || armParam === 'control') {
    arm = armParam;
  } else if (participantId) {
    arm = armForParticipant(participantId)!;
  } else {
    const ddaParam = params.get('dda');
    arm = ddaParam === '0' || ddaParam === 'false' ? 'control' : 'treatment';
  }

  const ddaEnabled = arm === 'treatment';

  const modeParam = params.get('segment');
  const segmentMode: SegmentRlMode =
    modeParam === 'rules' || modeParam === 'tabular' || modeParam === 'linear'
      ? modeParam
      : DEFAULT_SEGMENT_MODE;

  return {
    ddaEnabled,
    adaptiveSgaEnabled: ddaEnabled,
    segmentMode: ddaEnabled ? segmentMode : 'rules',
    staticPcgTemplate: 'mixed',
    participantId,
    arm,
  };
}

export function experimentArmLabel(config: ExperimentConfig): string {
  const pid = config.participantId ? ` · ${config.participantId}` : '';
  return config.arm === 'treatment'
    ? `Treatment (PCG+DDA)${pid}`
    : `Control (static P=0.5)${pid}`;
}
