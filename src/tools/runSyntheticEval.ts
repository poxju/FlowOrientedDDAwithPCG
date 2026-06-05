/**
 * Three-arm synthetic-player evaluation (bots × conditions × seeds × runs).
 * Run: npm run synthetic-eval
 * Smoke: npm run synthetic-eval -- --seeds 2 --runs 5
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { DifficultyManager } from '../dda/DifficultyManager';
import { PlayerMetrics } from '../dda/PlayerMetrics';
import { allBots, botById, BOT_CATALOG } from '../sim/botCatalog';
import {
  ALL_CONDITION_IDS,
  conditionById,
  type DdaConditionId,
} from '../sim/DdaCondition';
import { ConvergenceTracker, meanStd, varianceAcrossBots } from '../sim/metrics';
import { mulberry32, seedForRun } from '../sim/rng';
import { simulateBotRun } from '../sim/runSingleSim';
import type { SyntheticBot } from '../sim/SyntheticBot';

export interface RunRecord {
  botId: string;
  condition: DdaConditionId;
  seed: number;
  runIndex: number;
  meanFlowGap: number;
  timeInFlowChannel: number;
  targetDistance: number;
  endP: number;
  distance: number;
  durationSec: number;
  totalHits: number;
  died: boolean;
  betweenRunAction: string | null;
}

export interface CellSummary {
  botId: string;
  condition: DdaConditionId;
  seed: number;
  nRuns: number;
  meanFlowGap: number;
  stdFlowGap: number;
  meanTimeInChannel: number;
  stdTimeInChannel: number;
  runsToConvergence: number | null;
}

interface CliOptions {
  seeds: number;
  runsPerSeed: number;
  bots: SyntheticBot[];
  conditions: DdaConditionId[];
  outDir: string;
  maxSeconds: number;
  writeRunsJsonl: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let seeds = 30;
  let runsPerSeed = 200;
  let outDir = 'data/sim';
  let maxSeconds = 90;
  let writeRunsJsonl = true;
  const botIds: string[] = [];
  const condIds: DdaConditionId[] = [];

  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seeds' && argv[i + 1]) {
      seeds = parseInt(argv[++i], 10);
    } else if ((a === '--runs' || a === '--runs-per-seed') && argv[i + 1]) {
      runsPerSeed = parseInt(argv[++i], 10);
    } else if (a === '--out' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (a === '--max-seconds' && argv[i + 1]) {
      maxSeconds = parseFloat(argv[++i]);
    } else if (a === '--bots' && argv[i + 1]) {
      const raw = argv[++i];
      if (raw !== 'all') botIds.push(...raw.split(','));
    } else if (a === '--conditions' && argv[i + 1]) {
      const raw = argv[++i];
      if (raw !== 'all') {
        for (const part of raw.split(',')) {
          if (ALL_CONDITION_IDS.includes(part as DdaConditionId)) {
            condIds.push(part as DdaConditionId);
          }
        }
      }
    } else if (a === '--no-runs-jsonl') {
      writeRunsJsonl = false;
    }
  }

  const bots =
    botIds.length > 0
      ? botIds.map(id => botById(id)).filter((b): b is SyntheticBot => !!b)
      : allBots();

  const conditions: DdaConditionId[] =
    condIds.length > 0 ? condIds : [...ALL_CONDITION_IDS];

  return { seeds, runsPerSeed, bots, conditions, outDir, maxSeconds, writeRunsJsonl };
}

function freshDda(): DifficultyManager {
  return new DifficultyManager(new PlayerMetrics());
}

function runCell(
  bot: SyntheticBot,
  botIndex: number,
  conditionId: DdaConditionId,
  baseSeed: number,
  runsPerSeed: number,
  maxSeconds: number,
): { records: RunRecord[]; summary: Omit<CellSummary, 'seed'> & { seed: number } } {
  const setup = conditionById(conditionId)!;
  const sessionRng = mulberry32((baseSeed ^ (botIndex * 97) ^ conditionId.charCodeAt(0)) >>> 0);
  const betweenRun = setup.createBetweenRun(sessionRng);
  const records: RunRecord[] = [];
  const flowGaps: number[] = [];
  const channelFracs: number[] = [];
  const convergence =
    conditionId === 'adaptive_sga' ? new ConvergenceTracker() : null;

  let carryP = 0.1;

  for (let runIndex = 1; runIndex <= runsPerSeed; runIndex++) {
    const rng = mulberry32(seedForRun(baseSeed, botIndex, runIndex));
    const targetT = betweenRun?.getTargetForNextRun() ?? 150;
    const dda = freshDda();
    setup.configureDda(dda);
    dda.reset();
    dda.setInitialPerformance(carryP);

    const result = simulateBotRun(bot, dda, rng, betweenRun, targetT, maxSeconds);
    carryP = result.endP;
    records.push({
      botId: bot.id,
      condition: conditionId,
      seed: baseSeed,
      runIndex,
      meanFlowGap: result.meanFlowGap,
      timeInFlowChannel: result.timeInFlowChannel,
      targetDistance: result.targetDistance,
      endP: result.endP,
      distance: result.distance,
      durationSec: result.durationSec,
      totalHits: result.totalHits,
      died: result.died,
      betweenRunAction: result.betweenRunAction,
    });
    flowGaps.push(result.meanFlowGap);
    channelFracs.push(result.timeInFlowChannel);
    convergence?.recordRun(runIndex, result.meanFlowGap);
  }

  betweenRun?.flushSessionEnd?.();

  const fg = meanStd(flowGaps);
  const ch = meanStd(channelFracs);

  return {
    records,
    summary: {
      botId: bot.id,
      condition: conditionId,
      seed: baseSeed,
      nRuns: runsPerSeed,
      meanFlowGap: fg.mean,
      stdFlowGap: fg.std,
      meanTimeInChannel: ch.mean,
      stdTimeInChannel: ch.std,
      runsToConvergence: convergence?.runsToConvergence ?? null,
    },
  };
}

function aggregateByBotCondition(summaries: CellSummary[]): Map<string, CellSummary & { nSeeds: number }> {
  const groups = new Map<string, CellSummary[]>();
  for (const s of summaries) {
    const key = `${s.botId}\t${s.condition}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(s);
  }

  const out = new Map<string, CellSummary & { nSeeds: number }>();
  for (const [key, rows] of groups) {
    const gaps = rows.map(r => r.meanFlowGap);
    const channels = rows.map(r => r.meanTimeInChannel);
    const g = meanStd(gaps);
    const c = meanStd(channels);
    const conv = rows.map(r => r.runsToConvergence).filter((x): x is number => x !== null);
    const [botId, condition] = key.split('\t') as [string, DdaConditionId];
    out.set(key, {
      botId,
      condition,
      seed: -1,
      nRuns: rows.reduce((a, r) => a + r.nRuns, 0),
      meanFlowGap: g.mean,
      stdFlowGap: g.std,
      meanTimeInChannel: c.mean,
      stdTimeInChannel: c.std,
      runsToConvergence:
        conv.length > 0 ? Math.round(conv.reduce((a, b) => a + b, 0) / conv.length) : null,
      nSeeds: rows.length,
    });
  }
  return out;
}

function writeCsv(filePath: string, rows: Record<string, string | number | null>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(','),
    ...rows.map(r => headers.map(h => String(r[h] ?? '')).join(',')),
  ];
  fs.writeFileSync(filePath, lines.join('\n') + '\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);
  fs.mkdirSync(opts.outDir, { recursive: true });

  const totalCells =
    opts.bots.length * opts.conditions.length * opts.seeds;
  let done = 0;

  console.log('══ Synthetic-player evaluation (Tier B) ══\n');
  console.log(
    `Bots: ${opts.bots.map(b => b.id).join(', ')}  |  Conditions: ${opts.conditions.join(', ')}`,
  );
  console.log(`Seeds: ${opts.seeds}  |  Runs/seed: ${opts.runsPerSeed}  |  Max s/run: ${opts.maxSeconds}`);
  console.log(`Total cells: ${totalCells}  (${opts.bots.length * opts.conditions.length * opts.seeds * opts.runsPerSeed} runs)\n`);

  const allRecords: RunRecord[] = [];
  const cellSummaries: CellSummary[] = [];

  for (let s = 0; s < opts.seeds; s++) {
    const baseSeed = 0x5eed0000 + s;
    for (const cond of opts.conditions) {
      for (let bi = 0; bi < opts.bots.length; bi++) {
        const bot = opts.bots[bi];
        const { records, summary } = runCell(
          bot,
          bi,
          cond,
          baseSeed,
          opts.runsPerSeed,
          opts.maxSeconds,
        );
        allRecords.push(...records);
        cellSummaries.push(summary);
        done++;
        if (done % 5 === 0 || done === totalCells) {
          process.stdout.write(`\r  Cells ${done}/${totalCells} (${bot.id} × ${cond} seed ${s})`);
        }
      }
    }
  }
  console.log('\n');

  const aggregated = aggregateByBotCondition(cellSummaries);
  const aggRows = [...aggregated.values()].map(a => ({
    botId: a.botId,
    condition: a.condition,
    nSeeds: a.nSeeds,
    nRuns: a.nRuns,
    meanFlowGap: a.meanFlowGap.toFixed(6),
    stdFlowGap: a.stdFlowGap.toFixed(6),
    meanTimeInChannel: a.meanTimeInChannel.toFixed(6),
    stdTimeInChannel: a.stdTimeInChannel.toFixed(6),
    runsToConvergence: a.runsToConvergence,
  }));

  const crossBotRows: { condition: string; varianceFlowGap: string; botMeans: string }[] = [];
  for (const cond of opts.conditions) {
    const means = opts.bots.map(b => {
      const key = `${b.id}\t${cond}`;
      return aggregated.get(key)?.meanFlowGap ?? 0;
    });
    crossBotRows.push({
      condition: cond,
      varianceFlowGap: varianceAcrossBots(means).toFixed(6),
      botMeans: opts.bots.map((b, i) => `${b.id}:${means[i].toFixed(4)}`).join(' '),
    });
  }

  if (opts.writeRunsJsonl) {
    const jsonlPath = path.join(opts.outDir, 'runs.jsonl');
    fs.writeFileSync(
      jsonlPath,
      allRecords.map(r => JSON.stringify(r)).join('\n') + '\n',
    );
    console.log(`Wrote ${allRecords.length} records → ${jsonlPath}`);
  }

  writeCsv(
    path.join(opts.outDir, 'cell-summary.csv'),
    cellSummaries.map(s => ({
      botId: s.botId,
      condition: s.condition,
      seed: s.seed,
      nRuns: s.nRuns,
      meanFlowGap: s.meanFlowGap,
      stdFlowGap: s.stdFlowGap,
      meanTimeInChannel: s.meanTimeInChannel,
      stdTimeInChannel: s.stdTimeInChannel,
      runsToConvergence: s.runsToConvergence,
    })),
  );

  writeCsv(path.join(opts.outDir, 'aggregate-by-bot-condition.csv'), aggRows);
  writeCsv(path.join(opts.outDir, 'cross-bot-variance.csv'), crossBotRows);

  console.log('\n── Aggregate (mean flow-gap across seeds) ──');
  console.log(`${'bot'.padEnd(10)} ${'condition'.padEnd(16)} ${'flowGap'.padEnd(12)} ${'inChannel%'.padEnd(12)} conv`);
  for (const a of aggRows) {
    console.log(
      `${a.botId.padEnd(10)} ${String(a.condition).padEnd(16)} ${a.meanFlowGap.padEnd(12)} ${(parseFloat(a.meanTimeInChannel) * 100).toFixed(1).padEnd(12)} ${a.runsToConvergence ?? '—'}`,
    );
  }

  console.log('\n── Cross-bot variance of mean flow-gap ──');
  for (const row of crossBotRows) {
    console.log(`  ${row.condition}: var=${row.varianceFlowGap}  (${row.botMeans})`);
  }

  console.log(`\nDone. Outputs in ${opts.outDir}/`);
  console.log('Run: npm run synthetic-eval:analyze -- data/sim\n');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
