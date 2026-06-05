import { PlayerMetrics } from '../dda/PlayerMetrics';
import { DifficultyManager } from '../dda/DifficultyManager';
import type { RunResult } from '../dda/AdaptiveSGA';
import type { SyntheticBot } from './SyntheticBot';
import type { BetweenRunController } from './DdaCondition';
import { RunFlowMetrics } from './metrics';

export const SIM_DT = 1 / 60;
export const DEFAULT_MAX_SECONDS = 90;
export const DEATH_HIT_LIMIT = 3;

export interface SingleRunResult {
  durationSec: number;
  distance: number;
  totalHits: number;
  died: boolean;
  /** Time-weighted mean |g|, g = (D − T) / T */
  meanFlowGap: number;
  timeInFlowChannel: number;
  endP: number;
  targetDistance: number;
  endFlowGap: number;
  betweenRunAction: string | null;
}

export function simulateBotRun(
  bot: SyntheticBot,
  dda: DifficultyManager,
  rng: () => number,
  betweenRun: BetweenRunController | null,
  targetDistance: number,
  maxSeconds = DEFAULT_MAX_SECONDS,
): SingleRunResult {
  const metrics = new RunFlowMetrics(targetDistance);
  const pm = new PlayerMetrics();

  let obsAcc = 0;
  let coinAcc = 0;
  let distance = 0;
  let totalHits = 0;
  let died = false;

  const steps = Math.floor(maxSeconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    pm.tick(SIM_DT);

    obsAcc += bot.def.obsPerSec * SIM_DT;
    while (obsAcc >= 1) {
      obsAcc -= 1;
      const difficulty = dda.performanceScore;
      const avoid = bot.attemptAvoid(difficulty, rng);
      const rt = bot.sampleReactionSec(rng);

      if (avoid) {
        pm.recordObstacle(false, undefined, { reactionResolveSec: rt });
      } else {
        pm.recordObstacle(true);
        totalHits++;
        dda.onHit();
        if (totalHits >= DEATH_HIT_LIMIT) {
          died = true;
          break;
        }
      }
    }
    if (died) break;

    coinAcc += bot.def.coinPerSec * SIM_DT;
    while (coinAcc >= 1) {
      coinAcc -= 1;
      pm.recordCoin(rng() < bot.def.coinCollectFrac);
    }

    dda.update(SIM_DT);
    const speed = dda.params.gameSpeed;
    distance += speed * SIM_DT;
    metrics.tick(distance, SIM_DT);

    if ((i + 1) % 60 === 0) pm.pruneOld();
  }

  let betweenRunAction: string | null = null;
  if (betweenRun && died) {
    const runResult: RunResult = {
      distanceSurvived: distance,
      runDuration: pm.survivalTime,
      nearMissCount: pm.nearMissCount,
      firstHitAbsorbed: false,
      deathCause: 'full_barrier',
    };
    const delta = betweenRun.onRunEnded(runResult);
    dda.shiftP(delta);
    betweenRunAction = betweenRun.getLastAction?.() ?? null;
  }

  return {
    durationSec: pm.survivalTime,
    distance,
    totalHits,
    died,
    meanFlowGap: metrics.meanFlowGap,
    timeInFlowChannel: metrics.timeInFlowChannel,
    endP: dda.performanceScore,
    targetDistance,
    endFlowGap: metrics.endGap(distance),
    betweenRunAction,
  };
}
