/**
 * Kruskal–Wallis + effect size on synthetic-eval results (prefers cell-summary.csv).
 * Run: npm run synthetic-eval:analyze -- data/sim
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { ALL_CONDITION_IDS, type DdaConditionId } from '../sim/DdaCondition';
import { BOT_CATALOG } from '../sim/botCatalog';

interface AggRow {
  botId: string;
  condition: DdaConditionId;
  meanFlowGap: number;
  meanTimeInChannel: number;
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map(h => h.trim());
  return lines.slice(1).map(line => {
    const cols = line.split(',');
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i]?.trim() ?? '';
    });
    return row;
  });
}

function loadAggregate(path: string): AggRow[] {
  const raw = parseCsv(fs.readFileSync(path, 'utf8'));
  return raw.map(r => ({
    botId: r.botId,
    condition: r.condition as DdaConditionId,
    meanFlowGap: parseFloat(r.meanFlowGap),
    meanTimeInChannel: parseFloat(r.meanTimeInChannel),
  }));
}

/** Assign average ranks with tie handling. */
function rankData(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

/** Kruskal–Wallis H; returns H, df, and approximate p via chi-square CDF. */
function kruskalWallis(groups: number[][]): { H: number; df: number; p: number; n: number } {
  const flat = groups.flat();
  const n = flat.length;
  const k = groups.length;
  if (n < 3 || k < 2) return { H: 0, df: k - 1, p: 1, n };

  const ranks = rankData(flat);
  let idx = 0;
  const rankSums: number[] = [];
  const ns: number[] = [];
  for (const g of groups) {
    let sum = 0;
    for (let i = 0; i < g.length; i++) sum += ranks[idx++];
    rankSums.push(sum);
    ns.push(g.length);
  }

  const rankSumSq = rankSums.reduce((s, rs, i) => s + (rs * rs) / ns[i], 0);
  const H =
    (12 / (n * (n + 1))) * rankSumSq -
    3 * (n + 1);

  const df = k - 1;
  const p = 1 - chiSquareCdf(H, df);
  return { H, df, p, n };
}

/** Epsilon-squared effect size for Kruskal–Wallis. */
function epsilonSquared(H: number, n: number): number {
  if (n <= 1) return 0;
  return Math.max(0, (H - 1) / (n - 1));
}

/** Regularized lower incomplete gamma ratio P(a, x) for chi-square CDF. */
function chiSquareCdf(x: number, k: number): number {
  if (x <= 0) return 0;
  return lowerIncompleteGamma(k / 2, x / 2) / gamma(k / 2);
}

function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.984369154019385e-6, 1.5056327351493116e-7,
  ];
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 1.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

function lowerIncompleteGamma(a: number, x: number): number {
  if (x < 0) return 0;
  if (x === 0) return 0;
  if (x > a + 1) {
    let f = 1;
    let c = 1;
    let d = 0;
    for (let i = 1; i <= 100; i++) {
      const m = i * (a - i);
      d = m * d + x;
      c = m / c + x;
      d = 1 / d;
      f *= d * c;
    }
    return gamma(a) - Math.exp(-x + a * Math.log(x) - Math.log(f)) / f;
  }
  let sum = 0;
  let term = 1 / a;
  sum = term;
  for (let n = 1; n < 200; n++) {
    term *= x / (a + n);
    sum += term;
    if (Math.abs(term) < 1e-12 * Math.abs(sum)) break;
  }
  return Math.exp(-x + a * Math.log(x)) * sum;
}

function variance(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = values.reduce((a, b) => a + b, 0) / n;
  return values.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1);
}

function loadCellSummary(path: string): { botId: string; condition: DdaConditionId; meanFlowGap: number; meanTimeInChannel: number }[] {
  const raw = parseCsv(fs.readFileSync(path, 'utf8'));
  return raw.map(r => ({
    botId: r.botId,
    condition: r.condition as DdaConditionId,
    meanFlowGap: parseFloat(r.meanFlowGap),
    meanTimeInChannel: parseFloat(r.meanTimeInChannel),
  }));
}

function main(): void {
  let filePath = process.argv[2] ?? 'data/sim';
  let rows: AggRow[] = [];
  let sourceLabel = '';

  const cellPath = filePath.endsWith('.csv')
    ? filePath.replace(/aggregate-by-bot-condition\.csv$/, 'cell-summary.csv')
    : path.join(filePath, 'cell-summary.csv');
  const aggPath = filePath.endsWith('.csv')
    ? filePath
    : path.join(filePath, 'aggregate-by-bot-condition.csv');

  if (fs.existsSync(cellPath)) {
    rows = loadCellSummary(cellPath).map(r => ({
      botId: r.botId,
      condition: r.condition,
      meanFlowGap: r.meanFlowGap,
      meanTimeInChannel: r.meanTimeInChannel,
    }));
    sourceLabel = cellPath;
  } else if (fs.existsSync(aggPath)) {
    rows = loadAggregate(aggPath);
    sourceLabel = aggPath;
  } else {
    console.error(`No results found at ${filePath}`);
    console.error('Run: npm run synthetic-eval first.');
    process.exit(1);
  }
  const lines: string[] = [];
  const log = (s: string) => {
    console.log(s);
    lines.push(s);
  };

  log('══ Synthetic eval — inferential summary ══\n');
  log(`Source: ${sourceLabel}\n`);

  log('── Kruskal–Wallis on per-seed mean flow-gap (groups = A/B/C conditions) ──');
  log(`${'bot'.padEnd(10)} ${'H'.padEnd(10)} ${'df'.padEnd(6)} ${'p'.padEnd(12)} ${'ε²'.padEnd(8)} n`);
  for (const bot of BOT_CATALOG) {
    const botRows = rows.filter(r => r.botId === bot.id);
    const groups = ALL_CONDITION_IDS.map(c =>
      botRows.filter(r => r.condition === c).map(r => r.meanFlowGap),
    );
    if (groups.some(g => g.length === 0)) continue;
    const { H, df, p, n } = kruskalWallis(groups);
    const eps2 = epsilonSquared(H, n);
    const pStr = p < 0 || p > 1 ? 'n/a' : p.toExponential(3);
    log(
      `${bot.id.padEnd(10)} ${H.toFixed(4).padEnd(10)} ${String(df).padEnd(6)} ${pStr.padEnd(12)} ${eps2.toFixed(4).padEnd(8)} ${n}`,
    );
  }

  log('\n── Cross-bot variance of mean flow-gap (lower = more equitable across skills) ──');
  log(`${'condition'.padEnd(16)} ${'variance'.padEnd(12)} weak avg skilled expert`);
  for (const cond of ALL_CONDITION_IDS) {
    const gaps = BOT_CATALOG.map(b => {
      const vals = rows.filter(r => r.botId === b.id && r.condition === cond).map(r => r.meanFlowGap);
      return vals.length ? vals.reduce((a, x) => a + x, 0) / vals.length : 0;
    });
    log(
      `${cond.padEnd(16)} ${variance(gaps).toFixed(6).padEnd(12)} ${gaps.map(g => g.toFixed(3)).join('  ')}`,
    );
  }

  log('\n── Mean time-in-flow-channel (±15% relative gap), aggregated ──');
  log(`${'bot'.padEnd(10)} ${ALL_CONDITION_IDS.map(c => c.padEnd(14)).join('')}`);
  for (const bot of BOT_CATALOG) {
    const parts = ALL_CONDITION_IDS.map(c => {
      const vals = rows.filter(r => r.botId === bot.id && r.condition === c).map(r => r.meanTimeInChannel);
      if (!vals.length) return '—';
      const m = vals.reduce((a, x) => a + x, 0) / vals.length;
      return `${(m * 100).toFixed(1)}%`;
    });
    log(`${bot.id.padEnd(10)} ${parts.map(p => p.padEnd(14)).join('')}`);
  }

  const reportPath = 'data/sim/stats-report.txt';
  fs.mkdirSync('data/sim', { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n') + '\n');
  log(`\nWrote ${reportPath}`);
}

main();
