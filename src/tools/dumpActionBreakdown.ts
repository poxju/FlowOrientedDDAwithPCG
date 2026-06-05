/**
 * 200-run action breakdown per bot, Arm C only (seeded).
 * Run: npx tsx src/tools/dumpActionBreakdown.ts
 */

import { AdaptiveSGA, type DiffAction } from '../dda/AdaptiveSGA';
import { DifficultyManager } from '../dda/DifficultyManager';
import { PlayerMetrics } from '../dda/PlayerMetrics';
import { BOT_CATALOG } from '../sim/botCatalog';
import { SyntheticBot } from '../sim/SyntheticBot';
import { CONDITIONS } from '../sim/DdaCondition';
import { mulberry32, seedForRun } from '../sim/rng';
import { simulateBotRun } from '../sim/runSingleSim';

const RUNS = 200;
const baseSeed = 0x5eed0000;
const setup = CONDITIONS.adaptive_sga;

function runBotSession(bot: SyntheticBot, botIndex: number): Record<DiffAction, number> {
  const sessionRng = mulberry32((baseSeed ^ botIndex * 97) >>> 0);
  const sga = new AdaptiveSGA({
    warmupTarget: 150,
    warmupRuns: 10,
    pDelta: 0.06,
    epsilonStart: 0.4,
    epsilonFloor: 0.05,
    epsilonDecay: 0.995,
  });
  sga.setRng(sessionRng);

  const betweenRun = {
    onRunEnded: (r: Parameters<AdaptiveSGA['onRunEnded']>[0]) => sga.onRunEnded(r),
    getTargetForNextRun: () => sga.getTargetForNextRun(),
    flushSessionEnd: () => sga.flushPendingTerminal(),
  };

  let carryP = 0.1;
  for (let i = 1; i <= RUNS; i++) {
    const rng = mulberry32(seedForRun(baseSeed, botIndex, i));
    const T = betweenRun.getTargetForNextRun();
    const dda = new DifficultyManager(new PlayerMetrics());
    setup.configureDda(dda);
    dda.reset();
    dda.setInitialPerformance(carryP);
    const r = simulateBotRun(bot, dda, rng, betweenRun, T);
    carryP = r.endP;
  }
  betweenRun.flushSessionEnd();
  return sga.getActionCounts();
}

console.log(`Arm C action breakdown (${RUNS} runs/bot, seed ${baseSeed})\n`);
console.log(`${'bot'.padEnd(10)} ${'SCALE_UP'.padEnd(10)} ${'SCALE_DOWN'.padEnd(12)} ${'DO_NOTHING'.padEnd(12)} non-NOTHING%`);

for (let bi = 0; bi < BOT_CATALOG.length; bi++) {
  const def = BOT_CATALOG[bi];
  const bot = new SyntheticBot(def);
  const c = runBotSession(bot, bi);
  const total = c.SCALE_UP + c.SCALE_DOWN + c.DO_NOTHING;
  const pct = total > 0 ? (((c.SCALE_UP + c.SCALE_DOWN) / total) * 100).toFixed(1) : '0';
  console.log(
    `${def.id.padEnd(10)} ${String(c.SCALE_UP).padEnd(10)} ${String(c.SCALE_DOWN).padEnd(12)} ${String(c.DO_NOTHING).padEnd(12)} ${pct}%`,
  );
}
