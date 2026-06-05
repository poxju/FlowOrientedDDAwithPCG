/**
 * Per-run distance flow-gap g=(D−T)/T and SGA diagnostics.
 * Run: npx tsx src/tools/dumpArmCSample.ts [botId] [nRuns]
 */

import { DifficultyManager } from '../dda/DifficultyManager';
import { PlayerMetrics } from '../dda/PlayerMetrics';
import { AdaptiveSGA } from '../dda/AdaptiveSGA';
import { botById } from '../sim/botCatalog';
import { CONDITIONS } from '../sim/DdaCondition';
import { mulberry32, seedForRun } from '../sim/rng';
import { simulateBotRun } from '../sim/runSingleSim';

const botId = process.argv[2] ?? 'expert';
const nRuns = parseInt(process.argv[3] ?? '200', 10);
const baseSeed = 0x5eed0000;

const bot = botById(botId);
if (!bot) {
  console.error(`Unknown bot: ${botId}`);
  process.exit(1);
}

const sessionRng = mulberry32(baseSeed >>> 0);
const sga = new AdaptiveSGA({
  warmupTarget: 150,
  warmupRuns: 10,
  pDelta: 0.06,
  rollingWindow: 10,
  adaptiveTargetScale: 1.1,
  nearMissThreshold: 0.8,
  epsilonStart: 0.4,
  epsilonFloor: 0.05,
  epsilonDecay: 0.995,
});
sga.setRng(sessionRng);

const betweenRun = {
  onRunEnded: (r: Parameters<AdaptiveSGA['onRunEnded']>[0]) => sga.onRunEnded(r),
  getLastAction: () => sga.getLastAction(),
  getTargetForNextRun: () => sga.getTargetForNextRun(),
  flushSessionEnd: () => sga.flushPendingTerminal(),
};

const setup = CONDITIONS.adaptive_sga;

console.log(`Bot: ${bot.id}  |  Arm C  |  seed=${baseSeed}  |  runs=${nRuns}\n`);
console.log('run  |g|_mean  distance  T      state       action        endP');
console.log('T: warmup 150 for first 10 fatals, then rolling×1.10\n');

let carryP = 0.1;
for (let runIndex = 1; runIndex <= nRuns; runIndex++) {
  const rng = mulberry32(seedForRun(baseSeed, 0, runIndex));
  const T = betweenRun.getTargetForNextRun();
  const dda = new DifficultyManager(new PlayerMetrics());
  setup.configureDda(dda);
  dda.reset();
  dda.setInitialPerformance(carryP);

  const result = simulateBotRun(bot, dda, rng, betweenRun, T);
  const last = sga.history[sga.history.length - 1];

  console.log(
    `${String(runIndex).padStart(3)}  ` +
      `${result.meanFlowGap.toFixed(4).padEnd(9)}` +
      `${result.distance.toFixed(1).padEnd(10)}` +
      `${T.toFixed(1).padEnd(7)}` +
      `${String(last?.state ?? '—').padEnd(12)}` +
      `${String(last?.action ?? '—').padEnd(14)}` +
      `${result.endP.toFixed(3)}`,
  );
  carryP = result.endP;
}

betweenRun.flushSessionEnd();
const c = sga.getActionCounts();
console.log('\n── Action counts ──');
console.log(`  SCALE_UP: ${c.SCALE_UP}  SCALE_DOWN: ${c.SCALE_DOWN}  DO_NOTHING: ${c.DO_NOTHING}`);
sga.printQTable();
