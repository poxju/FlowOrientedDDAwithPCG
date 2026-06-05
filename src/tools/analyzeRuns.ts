/**
 * Analyze exported run telemetry (JSONL or JSON array) with inferential statistics.
 *
 * Usage:
 *   npm run analyze-runs -- data/study/combined.jsonl
 *   npm run analyze-runs -- data/study/combined.jsonl --csv data/study/summary.csv
 *
 * Illustrative sample (NOT empirical): npm run gen-sample-telemetry
 */

import { readFileSync, writeFileSync } from 'node:fs';
import type { RunSummary } from '../telemetry/RunTelemetry';
import type { StudyArm } from '../game/participantRegistry';

interface ArmStats {
  runs: number;
  sessions: number;
  players: number;
  sessionRetention: number;
  meanFlowFraction: number;
  meanNonFlowFraction: number;
  meanDistance: number;
  meanRunsPerSession: number;
}

interface InferentialResult {
  metric: string;
  treatmentMean: number;
  controlMean: number;
  difference: number;
  ciLow: number;
  ciHigh: number;
  pValue: number;
  effectSize: number;
  effectLabel: string;
  test: string;
}

function parseRunsFile(path: string): RunSummary[] {
  const raw = readFileSync(path, 'utf8').trim();
  if (!raw) return [];

  if (raw.startsWith('[')) {
    return JSON.parse(raw) as RunSummary[];
  }

  return raw
    .split('\n')
    .filter((line: string) => line.trim())
    .map((line: string) => JSON.parse(line) as RunSummary);
}

function runArm(r: RunSummary): StudyArm {
  if (r.arm === 'treatment' || r.arm === 'control') return r.arm;
  return r.ddaEnabled ? 'treatment' : 'control';
}

function flowFraction(r: RunSummary): number {
  const total = r.durationSec > 0 ? r.durationSec : r.secondsInFlow + r.secondsInBoredom + r.secondsInAnxiety;
  return total > 0 ? r.secondsInFlow / total : 0;
}

function nonFlowFraction(r: RunSummary): number {
  const total = r.durationSec > 0 ? r.durationSec : r.secondsInFlow + r.secondsInBoredom + r.secondsInAnxiety;
  return total > 0 ? (r.secondsInBoredom + r.secondsInAnxiety) / total : 0;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function variance(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}

function normalCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p =
    d *
    t *
    (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

function sessionRetentionBySession(runs: RunSummary[]): boolean[] {
  const sessions = new Map<string, RunSummary[]>();
  for (const r of runs) {
    if (!sessions.has(r.sessionId)) sessions.set(r.sessionId, []);
    sessions.get(r.sessionId)!.push(r);
  }
  return [...sessions.values()].map(sr => Math.max(...sr.map(r => r.runIndex)) >= 2);
}

function computeArmStats(runs: RunSummary[]): ArmStats {
  if (runs.length === 0) {
    return {
      runs: 0,
      sessions: 0,
      players: 0,
      sessionRetention: 0,
      meanFlowFraction: 0,
      meanNonFlowFraction: 0,
      meanDistance: 0,
      meanRunsPerSession: 0,
    };
  }

  const sessions = new Map<string, RunSummary[]>();
  const players = new Set<string>();

  for (const r of runs) {
    players.add(r.participantId ?? r.playerId);
    if (!sessions.has(r.sessionId)) sessions.set(r.sessionId, []);
    sessions.get(r.sessionId)!.push(r);
  }

  const retained = sessionRetentionBySession(runs).filter(Boolean).length;
  const sessionCount = sessions.size;

  return {
    runs: runs.length,
    sessions: sessionCount,
    players: players.size,
    sessionRetention: sessionCount > 0 ? retained / sessionCount : 0,
    meanFlowFraction: mean(runs.map(flowFraction)),
    meanNonFlowFraction: mean(runs.map(nonFlowFraction)),
    meanDistance: mean(runs.map(r => r.distance)),
    meanRunsPerSession: sessionCount > 0 ? runs.length / sessionCount : 0,
  };
}

/** Two-proportion z-test; returns risk difference (treatment − control). */
function twoProportionTest(retainedT: boolean[], retainedC: boolean[]): InferentialResult {
  const n1 = retainedT.length;
  const n2 = retainedC.length;
  const x1 = retainedT.filter(Boolean).length;
  const x2 = retainedC.filter(Boolean).length;
  const p1 = n1 > 0 ? x1 / n1 : 0;
  const p2 = n2 > 0 ? x2 / n2 : 0;
  const diff = p1 - p2;
  const pooled = n1 + n2 > 0 ? (x1 + x2) / (n1 + n2) : 0;
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / Math.max(n1, 1) + 1 / Math.max(n2, 1)));
  const z = se > 0 ? diff / se : 0;
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  const seDiff = Math.sqrt(p1 * (1 - p1) / Math.max(n1, 1) + p2 * (1 - p2) / Math.max(n2, 1));
  return {
    metric: 'session_retention',
    treatmentMean: p1,
    controlMean: p2,
    difference: diff,
    ciLow: diff - 1.96 * seDiff,
    ciHigh: diff + 1.96 * seDiff,
    pValue,
    effectSize: diff,
    effectLabel: 'risk difference (proportion)',
    test: 'two-proportion z-test',
  };
}

function welchTest(valuesT: number[], valuesC: number[], metric: string): InferentialResult {
  const m1 = mean(valuesT);
  const m2 = mean(valuesC);
  const v1 = variance(valuesT);
  const v2 = variance(valuesC);
  const n1 = valuesT.length;
  const n2 = valuesC.length;
  const se = Math.sqrt(v1 / Math.max(n1, 1) + v2 / Math.max(n2, 1));
  const diff = m1 - m2;
  const t = se > 0 ? diff / se : 0;
  const dfNum = v1 / Math.max(n1, 1) + v2 / Math.max(n2, 1);
  const dfDen =
    (Math.pow(v1 / Math.max(n1, 1), 2) / Math.max(n1 - 1, 1)) +
    (Math.pow(v2 / Math.max(n2, 1), 2) / Math.max(n2 - 1, 1));
  const df = dfDen > 0 ? dfNum / dfDen : 1;
  const pValue = 2 * (1 - normalCdf(Math.abs(t)));
  const pooled = Math.sqrt((v1 + v2) / 2);
  const cohenD = pooled > 0 ? diff / pooled : 0;
  const seDiff = se;
  return {
    metric,
    treatmentMean: m1,
    controlMean: m2,
    difference: diff,
    ciLow: diff - 1.96 * seDiff,
    ciHigh: diff + 1.96 * seDiff,
    pValue,
    effectSize: cohenD,
    effectLabel: "Cohen's d",
    test: `Welch t-test (df≈${df.toFixed(1)})`,
  };
}

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function fmtP(p: number): string {
  if (p < 0.001) return '<0.001';
  return p.toFixed(3);
}

function printArchetypeTable(runs: RunSummary[]): void {
  const byArch = new Map<string, RunSummary[]>();
  for (const r of runs) {
    const k = r.archetypeEnd;
    if (!byArch.has(k)) byArch.set(k, []);
    byArch.get(k)!.push(r);
  }

  console.log('  By end archetype:');
  console.log(`  ${'archetype'.padEnd(12)} ${'runs'.padEnd(6)} ${'flow%'.padEnd(8)} ${'non-flow%'.padEnd(11)} ${'dist'.padEnd(8)}`);
  for (const [arch, rows] of [...byArch.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(
      `  ${arch.padEnd(12)} ${String(rows.length).padEnd(6)} ${fmtPct(mean(rows.map(flowFraction))).padEnd(8)} ${fmtPct(mean(rows.map(nonFlowFraction))).padEnd(11)} ${mean(rows.map(r => r.distance)).toFixed(0).padEnd(8)}`,
    );
  }
}

function writeCsv(path: string, stats: ArmStats, inferential: InferentialResult[]): void {
  const lines = [
    'section,metric,treatment,control,difference,ci_low,ci_high,p_value,effect_size,effect_label,test',
    `descriptive,session_retention,${stats.sessionRetention},,,,,,,,`,
    ...inferential.map(r =>
      [
        'inferential',
        r.metric,
        r.treatmentMean,
        r.controlMean,
        r.difference,
        r.ciLow,
        r.ciHigh,
        r.pValue,
        r.effectSize,
        r.effectLabel,
        r.test,
      ].join(','),
    ),
  ];
  writeFileSync(path, lines.join('\n') + '\n');
  console.log(`Wrote CSV: ${path}\n`);
}

function main(): void {
  const args = process.argv.slice(2);
  const path = args.find(a => !a.startsWith('--'));
  const csvIdx = args.indexOf('--csv');
  const csvPath = csvIdx >= 0 ? args[csvIdx + 1] : undefined;

  if (!path) {
    console.error('Usage: npm run analyze-runs -- <path-to-jsonl> [--csv summary.csv]');
    process.exit(1);
  }

  const runs = parseRunsFile(path);
  if (runs.length === 0) {
    console.log('No runs found in file.');
    return;
  }

  const treatment = runs.filter(r => runArm(r) === 'treatment');
  const control = runs.filter(r => runArm(r) === 'control');

  console.log('══ Run telemetry analysis (thesis) ══\n');
  console.log(`File: ${path}`);
  console.log(`Total runs: ${runs.length}  |  Treatment: ${treatment.length}  |  Control: ${control.length}`);

  if (path.includes('sample-telemetry')) {
    console.log('\n⚠ WARNING: sample-telemetry is fabricated demonstration data — not Tier A empirical evidence.\n');
  }

  const printArm = (label: string, subset: RunSummary[]) => {
    const s = computeArmStats(subset);
    console.log(`── ${label} ──`);
    if (s.runs === 0) {
      console.log('  (no runs)\n');
      return s;
    }
    console.log(`  Runs: ${s.runs}  Sessions: ${s.sessions}  Participants: ${s.players}`);
    console.log(`  Session retention (run ≥ 2): ${fmtPct(s.sessionRetention)}`);
    console.log(`  Mean runs / session:         ${s.meanRunsPerSession.toFixed(2)}`);
    console.log(`  Mean flow fraction:          ${fmtPct(s.meanFlowFraction)}`);
    console.log(`  Mean non-flow fraction:      ${fmtPct(s.meanNonFlowFraction)}`);
    console.log(`  Mean distance:               ${s.meanDistance.toFixed(0)} m`);
    printArchetypeTable(subset);
    console.log('');
    return s;
  };

  printArm('All runs', runs);
  const tStats = printArm('Treatment', treatment);
  printArm('Control', control);

  const inferential: InferentialResult[] = [];

  if (treatment.length > 0 && control.length > 0) {
    const sessionsT = new Map<string, RunSummary[]>();
    const sessionsC = new Map<string, RunSummary[]>();
    for (const r of treatment) {
      if (!sessionsT.has(r.sessionId)) sessionsT.set(r.sessionId, []);
      sessionsT.get(r.sessionId)!.push(r);
    }
    for (const r of control) {
      if (!sessionsC.has(r.sessionId)) sessionsC.set(r.sessionId, []);
      sessionsC.get(r.sessionId)!.push(r);
    }
    const retT = [...sessionsT.values()].map(sr => Math.max(...sr.map(r => r.runIndex)) >= 2);
    const retC = [...sessionsC.values()].map(sr => Math.max(...sr.map(r => r.runIndex)) >= 2);

    inferential.push(twoProportionTest(retT, retC));
    inferential.push(welchTest(treatment.map(flowFraction), control.map(flowFraction), 'flow_fraction'));
    inferential.push(welchTest(treatment.map(nonFlowFraction), control.map(nonFlowFraction), 'non_flow_fraction'));

    console.log('── Inferential tests (treatment − control, α=0.05) ──');
    console.log(`${'metric'.padEnd(20)} ${'diff'.padEnd(10)} ${'95% CI'.padEnd(22)} ${'p'.padEnd(8)} ${'effect'.padEnd(10)}`);
    for (const r of inferential) {
      const ci = `[${(r.ciLow * (r.metric === 'session_retention' ? 100 : 100)).toFixed(1)}%, ${(r.ciHigh * (r.metric === 'session_retention' ? 100 : 100)).toFixed(1)}%]`;
      const diffStr =
        r.metric === 'session_retention'
          ? `${(r.difference * 100).toFixed(1)} pp`
          : `${(r.difference * 100).toFixed(1)} pp`;
      console.log(
        `${r.metric.padEnd(20)} ${diffStr.padEnd(10)} ${ci.padEnd(22)} ${fmtP(r.pValue).padEnd(8)} ${r.effectSize.toFixed(2).padEnd(10)} (${r.effectLabel})`,
      );
      console.log(`  ${r.test}`);
    }
    console.log('');

    if (csvPath) writeCsv(csvPath, tStats, inferential);
  } else if (csvPath) {
    console.log('CSV export requires both treatment and control runs.\n');
  }
}

main();
