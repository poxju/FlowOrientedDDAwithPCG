import { DifficultyManager } from '../dda/DifficultyManager';
import { AdaptiveSGA } from '../dda/AdaptiveSGA';
import { HeuristicBetweenRun } from './HeuristicBetweenRun';

export type DdaConditionId = 'time_ramp' | 'heuristic' | 'adaptive_sga';

/** Fixed T for Arm A metric parity (no adaptive target). */
export const ARM_A_METRIC_TARGET = 150;

export interface BetweenRunController {
  onRunEnded(result: Parameters<AdaptiveSGA['onRunEnded']>[0]): number;
  getLastAction?(): string | null;
  getTargetForNextRun(): number;
  flushSessionEnd?(): void;
}

export interface ConditionSetup {
  id: DdaConditionId;
  label: string;
  configureDda: (dda: DifficultyManager) => void;
  createBetweenRun: (sessionRng: () => number) => BetweenRunController | null;
}

const SGA_CONFIG = {
  warmupTarget: 150,
  warmupRuns: 10,
  pDelta: 0.06,
  rollingWindow: 10,
  adaptiveTargetScale: 1.1,
  nearMissThreshold: 0.8,
  epsilonStart: 0.4,
  epsilonFloor: 0.05,
  epsilonDecay: 0.995,
};

export const CONDITIONS: Record<DdaConditionId, ConditionSetup> = {
  time_ramp: {
    id: 'time_ramp',
    label: 'A — Linear time ramp',
    configureDda: dda => {
      dda.setStaticMode(false);
      dda.setTimeRampOnly(true);
    },
    createBetweenRun: () => ({
      onRunEnded: () => 0,
      getTargetForNextRun: () => ARM_A_METRIC_TARGET,
    }),
  },
  heuristic: {
    id: 'heuristic',
    label: 'B — Heuristic DDA',
    configureDda: dda => {
      dda.setStaticMode(false);
      dda.setTimeRampOnly(false);
    },
    createBetweenRun: () => {
      const h = new HeuristicBetweenRun({
        targetDistance: 150,
        pDelta: 0.06,
        nearMissThreshold: 0.8,
      });
      return {
        onRunEnded: r => h.onRunEnded(r),
        getLastAction: () => h.lastAction,
        getTargetForNextRun: () => h.getTargetForNextRun(),
      };
    },
  },
  adaptive_sga: {
    id: 'adaptive_sga',
    label: 'C — Q-learning + self-calibrating target',
    configureDda: dda => {
      dda.setStaticMode(false);
      dda.setTimeRampOnly(false);
    },
    createBetweenRun: sessionRng => {
      const sga = new AdaptiveSGA(SGA_CONFIG);
      sga.setRng(sessionRng);
      return {
        onRunEnded: r => sga.onRunEnded(r),
        getLastAction: () => sga.getLastAction(),
        getTargetForNextRun: () => sga.getTargetForNextRun(),
        flushSessionEnd: () => sga.flushPendingTerminal(),
      };
    },
  },
};

export const ALL_CONDITION_IDS: DdaConditionId[] = ['time_ramp', 'heuristic', 'adaptive_sga'];

export function conditionById(id: string): ConditionSetup | undefined {
  return CONDITIONS[id as DdaConditionId];
}
