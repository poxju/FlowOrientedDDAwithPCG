/**
 * Flow-channel diagnostics: per-run |g| distribution, percentiles, run-vs-time.
 * Run: npx tsx src/tools/dumpChannelDiagnostics.ts [condition] [runs]
 */

import { DifficultyManager } from '../dda/DifficultyManager';
import { PlayerMetrics } from '../dda/PlayerMetrics';
import { absDistanceFlowGap } from '../sim/metrics';
import { BOT_CATALOG } from '../sim/botCatalog';
import { SyntheticBot } from '../sim/SyntheticBot';
import {
  ALL_CONDITION_IDS,
  conditionById,
  type DdaConditionId,
} from '../sim/DdaCondition';
import { mulberry32, seedForRun } from '../sim/rng';
import { simulateBotRun } from '../sim/runSingleSim';

const conditionArg = (process.argv[2] ?? 'adaptive_sga') as DdaConditionId;
const RUNS = parseInt(process.argv[3] ?? '200', 10);
const baseSeed = 0x5eed0000;

if (!ALL_CONDITION_IDS.includes(conditionArg)) {
  console.error(`Unknown condition: ${conditionArg}`);
  process.exit(1);
}

interface RunSample {
  runIndex: number;
  meanAbsG: number;
  endAbsG: number;
  timeInChannel: number;
  distance: number;
  target: number;
  durationSec: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function histogram(values: number[], edges: number[]): { label: string; count: number; pct: number }[] {
  const n = values.length;
  const rows: { label: string; count: number; pct: number }[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const count = values.filter(v => v >= lo && (i === edges.length - 2 ? v <= hi : v < hi)).length;
    const label = i === edges.length - 2 ? `[${lo}, ${hi}]` : `[${lo}, ${hi})`;
    rows.push({ label, count, pct: n > 0 ? (count / n) * 100 : 0 });
  }
  return rows;
}

function collectRuns(bot: SyntheticBot, botIndex: number): RunSample[] {
  const setup = conditionById(conditionArg)!;
  const sessionRng = mulberry32((baseSeed ^ botIndex * 97 ^ conditionArg.charCodeAt(0)) >>> 0);
  const betweenRun = setup.createBetweenRun(sessionRng);
  const samples: RunSample[] = [];
  let carryP = 0.1;

  for (let runIndex = 1; runIndex <= RUNS; runIndex++) {
    const rng = mulberry32(seedForRun(baseSeed, botIndex, runIndex));
    const T = betweenRun?.getTargetForNextRun() ?? 150;
    const dda = new DifficultyManager(new PlayerMetrics());
    setup.configureDda(dda);
    dda.reset();
    dda.setInitialPerformance(carryP);

    const r = simulateBotRun(bot, dda, rng, betweenRun, T);
    samples.push({
      runIndex,
      meanAbsG: r.meanFlowGap,
      endAbsG: r.endFlowGap,
      timeInChannel: r.timeInFlowChannel,
      distance: r.distance,
      target: T,
      durationSec: r.durationSec,
    });
    carryP = r.endP;
  }
  betweenRun?.flushSessionEnd?.();
  return samples;
}

const edges = [0, 0.15, 0.3, 0.5, 0.75, 1.0, 1.5, 999];

console.log(`══ Flow-channel diagnostics ══`);
console.log(`Condition: ${conditionArg}  |  runs/bot: ${RUNS}  |  seed: ${baseSeed}`);
console.log(`Channel: |g| ≤ 0.15  (g = (D−T)/T)\n`);

for (let bi = 0; bi < BOT_CATALOG.length; bi++) {
  const def = BOT_CATALOG[bi];
  const bot = new SyntheticBot(def);
  const samples = collectRuns(bot, bi);

  const meanG = samples.map(s => s.meanAbsG).sort((a, b) => a - b);
  const endG = samples.map(s => s.endAbsG).sort((a, b) => a - b);
  const inCh = samples.map(s => s.timeInChannel);

  console.log(`── ${def.label} (${def.id}) ──`);
  console.log(
    `  Per-run mean |g| — min ${meanG[0].toFixed(4)}  p25 ${percentile(meanG, 0.25).toFixed(4)}  ` +
      `p50 ${percentile(meanG, 0.5).toFixed(4)}  p75 ${percentile(meanG, 0.75).toFixed(4)}  ` +
      `p90 ${percentile(meanG, 0.9).toFixed(4)}  p95 ${percentile(meanG, 0.95).toFixed(4)}  max ${meanG[meanG.length - 1].toFixed(4)}`,
  );
  console.log(
    `  End-of-run |g|     — p50 ${percentile(endG, 0.5).toFixed(4)}  p90 ${percentile(endG, 0.9).toFixed(4)}  max ${endG[endG.length - 1].toFixed(4)}`,
  );
  console.log(
    `  Time-in-channel  — mean ${((inCh.reduce((a, b) => a + b, 0) / inCh.length) * 100).toFixed(1)}%  ` +
      `runs with >0% ${inCh.filter(x => x > 0).length}/${RUNS}`,
  );

  console.log('  Histogram (per-run mean |g|):');
  for (const row of histogram(meanG, edges)) {
    const bar = '█'.repeat(Math.round(row.pct / 2));
    console.log(`    ${row.label.padEnd(12)} ${String(row.count).padStart(3)} (${row.pct.toFixed(1).padStart(5)}%) ${bar}`);
  }

  console.log('  Run vs time (mean |g| by block, time-in-channel %):');
  const block = 20;
  for (let start = 1; start <= RUNS; start += block) {
    const end = Math.min(start + block - 1, RUNS);
    const blockSamples = samples.filter(s => s.runIndex >= start && s.runIndex <= end);
    const mg =
      blockSamples.reduce((a, s) => a + s.meanAbsG, 0) / blockSamples.length;
    const ch =
      (blockSamples.reduce((a, s) => a + s.timeInChannel, 0) / blockSamples.length) * 100;
    const avgT = blockSamples.reduce((a, s) => a + s.target, 0) / blockSamples.length;
    console.log(
      `    runs ${String(start).padStart(3)}–${String(end).padEnd(3)}  mean|g|=${mg.toFixed(4)}  in-channel=${ch.toFixed(1)}%  avg T=${avgT.toFixed(0)}`,
    );
  }
  console.log('');
}

// Compact cross-bot percentile table (mean |g| p50)
console.log('── Cross-bot p50 mean |g| (this session) ──');
for (const cond of ALL_CONDITION_IDS) {
  const parts: string[] = [];
  for (let bi = 0; bi < BOT_CATALOG.length; bi++) {
    const setup = conditionById(cond)!;
    const sessionRng = mulberry32((baseSeed ^ bi * 97 ^ cond.charCodeAt(0)) >>> 0);
    const betweenRun = setup.createBetweenRun(sessionRng);
    const bot = new SyntheticBot(BOT_CATALOG[bi]);
    const gs: number[] = [];
    let carryP = 0.1;
    for (let i = 1; i <= RUNS; i++) {
      const rng = mulberry32(seedForRun(baseSeed, bi, i));
      const T = betweenRun?.getTargetForNextRun() ?? 150;
      const dda = new DifficultyManager(new PlayerMetrics());
      setup.configureDda(dda);
      dda.reset();
      dda.setInitialPerformance(carryP);
      const r = simulateBotRun(bot, dda, rng, betweenRun, T);
      gs.push(r.meanFlowGap);
      carryP = r.endP;
    }
    betweenRun?.flushSessionEnd?.();
    gs.sort((a, b) => a - b);
    parts.push(`${BOT_CATALOG[bi].id}:${percentile(gs, 0.5).toFixed(3)}`);
  }
  console.log(`  ${cond.padEnd(14)} ${parts.join('  ')}`);
}
