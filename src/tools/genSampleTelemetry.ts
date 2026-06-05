/**
 * Generate sample telemetry JSONL for testing analyzeRuns (simulated sessions).
 * NOT empirical Tier A data — fabricated for pipeline demonstration only.
 *
 * Run: npm run gen-sample-telemetry
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RunSummary } from '../telemetry/RunTelemetry';

function makeRun(
  overrides: Partial<RunSummary> & Pick<RunSummary, 'runIndex' | 'sessionId' | 'arm'>,
): RunSummary {
  const duration = overrides.durationSec ?? 45;
  const flow = overrides.secondsInFlow ?? duration * 0.88;
  return {
    playerId: overrides.playerId ?? 'sample-browser-uuid',
    participantId: overrides.participantId ?? null,
    timestamp: overrides.timestamp ?? new Date().toISOString(),
    distance: overrides.distance ?? 120,
    score: overrides.score ?? 500,
    secondsInBoredom: overrides.secondsInBoredom ?? duration * 0.08,
    secondsInAnxiety: overrides.secondsInAnxiety ?? duration * 0.04,
    archetypeEnd: overrides.archetypeEnd ?? 'casual',
    totalHits: overrides.totalHits ?? 2,
    nearMissCount: overrides.nearMissCount ?? 1,
    peakSpeed: overrides.peakSpeed ?? 18,
    segmentMode: overrides.segmentMode ?? 'linear',
    ddaEnabled: overrides.arm === 'treatment',
    templateCounts: overrides.templateCounts ?? { mixed: 12, sparse: 4 },
    durationSec: duration,
    secondsInFlow: flow,
    ...overrides,
  };
}

function main(): void {
  const outPath = new URL('../../data/sample-telemetry.jsonl', import.meta.url).pathname;

  const runs: RunSummary[] = [
    makeRun({ sessionId: 's1', participantId: 'P002', arm: 'treatment', runIndex: 1, distance: 90, durationSec: 38 }),
    makeRun({ sessionId: 's1', participantId: 'P002', arm: 'treatment', runIndex: 2, distance: 140, durationSec: 52, secondsInFlow: 48 }),
    makeRun({ sessionId: 's1', participantId: 'P002', arm: 'treatment', runIndex: 3, distance: 180, durationSec: 65, archetypeEnd: 'skilled' }),
    makeRun({ sessionId: 's2', participantId: 'P004', arm: 'treatment', runIndex: 1, distance: 110 }),
    makeRun({ sessionId: 's2', participantId: 'P004', arm: 'treatment', runIndex: 2, distance: 155 }),
    makeRun({
      sessionId: 'c1',
      participantId: 'P001',
      arm: 'control',
      runIndex: 1,
      distance: 55,
      durationSec: 22,
      secondsInFlow: 14,
      secondsInBoredom: 4,
      secondsInAnxiety: 4,
      segmentMode: 'rules',
      templateCounts: { mixed: 18 },
    }),
    makeRun({
      sessionId: 'c2',
      participantId: 'P003',
      arm: 'control',
      runIndex: 1,
      distance: 70,
      secondsInFlow: 30,
      secondsInBoredom: 8,
      secondsInAnxiety: 7,
      segmentMode: 'rules',
      templateCounts: { mixed: 15 },
    }),
    makeRun({
      sessionId: 'c2',
      participantId: 'P003',
      arm: 'control',
      runIndex: 2,
      distance: 75,
      secondsInFlow: 32,
      secondsInBoredom: 7,
      secondsInAnxiety: 6,
      segmentMode: 'rules',
      templateCounts: { mixed: 16 },
    }),
  ];

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, runs.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(`Wrote ${runs.length} ILLUSTRATIVE runs to ${outPath}`);
  console.log('NOT Tier A empirical data. Analyze with: npm run analyze-runs -- data/sample-telemetry.jsonl');
}

main();
