/**
 * Flow / DDA smoke-test agent — headless simulation of PlayerMetrics + DifficultyManager
 * for multiple scripted “player types”. Run: npm run flow-agent
 *
 * Does not use WebGL; only exercises the same DDA code paths as the game (~60 Hz steps).
 */

import { PlayerMetrics } from '../dda/PlayerMetrics';
import { DifficultyManager } from '../dda/DifficultyManager';
import { AdaptiveSGA } from '../dda/AdaptiveSGA';
import type { FlowState } from '../dda/DifficultyManager';
import type { FlowArchetype } from '../dda/PlayerArchetype';
import { pickSegmentTemplate } from '../pcg/segmentTemplatePicker';
import type { SegmentTemplate } from '../pcg/TrackSegment';

const DT = 1 / 60;
/** Simulate this many in-game seconds per profile */
const RUN_SECONDS = 180;

function pBucket(p: number): string {
  if (p < 0.25) return 'P_0_0.25';
  if (p < 0.50) return 'P_0.25_0.5';
  if (p < 0.75) return 'P_0.5_0.75';
  return 'P_0.75+';
}

function emptyTemplateCounts(): Record<SegmentTemplate, number> {
  return { sparse: 0, mixed: 0, gauntlet: 0, coin_run: 0, recovery: 0 };
}

interface Profile {
  name:        string;
  description: string;
  /** Simulated obstacle interactions per second (safe pass + hit) */
  obsPerSec: number;
  /** Fraction of interactions that register as hits */
  hitFrac: number;
  /** Coin interaction attempts per second */
  coinPerSec: number;
  /** Fraction of coin attempts that succeed */
  coinCollectFrac: number;
}

const PROFILES: Profile[] = [
  {
    name:        'expert',
    description: 'Few misses, high coin pickup — should trend flow / rising P',
    obsPerSec:   10,
    hitFrac:     0.02,
    coinPerSec:  3,
    coinCollectFrac: 0.85,
  },
  {
    name:        'casual',
    description: 'Typical mix — moderate hits and coins',
    obsPerSec:   8,
    hitFrac:     0.12,
    coinPerSec:  2,
    coinCollectFrac: 0.45,
  },
  {
    name:        'struggler',
    description: 'Many hits — low skill, strong relief / lower P',
    obsPerSec:   9,
    hitFrac:     0.35,
    coinPerSec:  1,
    coinCollectFrac: 0.25,
  },
  {
    name:        'survivor_grind',
    description: 'Clean play for a long time — time floor pushes difficulty',
    obsPerSec:   10,
    hitFrac:     0,
    coinPerSec:  2,
    coinCollectFrac: 0.7,
  },
  {
    name:        'coin_starved',
    description: 'Avoids hits but almost no coins — tests hit-dominated skill',
    obsPerSec:   10,
    hitFrac:     0.03,
    coinPerSec:  0.3,
    coinCollectFrac: 0.2,
  },
];

interface Snapshot {
  t:       number;
  flow:    FlowState;
  archetype: FlowArchetype;
  p:       number;
  skill:   number;
  target:  number;
  speed:   number;
  hitRate: number;
}

function runProfile(profile: Profile): {
  snapshots: Snapshot[];
  secondsIn: Record<FlowState, number>;
  maxSpeed: number;
  anomalyAnxietyRisingSpeed: number;
  templateSamples: Record<SegmentTemplate, number>;
  templateByBucket: Record<string, Partial<Record<SegmentTemplate, number>>>;
} {
  const metrics = new PlayerMetrics();
  const dda     = new DifficultyManager(metrics);

  let obsAcc = 0;
  let coinAcc = 0;

  const snapshots: Snapshot[] = [];
  const secondsIn: Record<FlowState, number> = {
    boredom: 0, flow: 0, anxiety: 0,
  };

  const templateSamples = emptyTemplateCounts();
  const templateByBucket: Record<string, Partial<Record<SegmentTemplate, number>>> = {};

  let maxSpeed = 0;
  let anomalyAnxietyRisingSpeed = 0;
  let prevSpeed = 0;

  const steps = Math.floor(RUN_SECONDS / DT);

  for (let i = 0; i < steps; i++) {
    metrics.tick(DT);

    obsAcc += profile.obsPerSec * DT;
    while (obsAcc >= 1) {
      obsAcc -= 1;
      metrics.recordObstacle(Math.random() < profile.hitFrac);
    }

    coinAcc += profile.coinPerSec * DT;
    while (coinAcc >= 1) {
      coinAcc -= 1;
      metrics.recordCoin(Math.random() < profile.coinCollectFrac);
    }

    dda.update(DT);
    metrics.trackSpeed(dda.params.gameSpeed);

    if ((i + 1) % 60 === 0) {
      metrics.pruneOld();
    }

    const speed = dda.params.gameSpeed;
    if (speed > maxSpeed) maxSpeed = speed;

    const flow = dda.flowState;
    secondsIn[flow] += DT;

    // Heuristic: anxiety while airspeed still edging up (should be rare after DDA cap)
    if (flow === 'anxiety' && speed > prevSpeed + 0.02) {
      anomalyAnxietyRisingSpeed += DT;
    }
    prevSpeed = speed;

    // Snapshot every 2 simulated seconds + segment-template draw (same cadence as DDA UPDATE_INTERVAL)
    if ((i + 1) % 120 === 0 || i === steps - 1) {
      const t = (i + 1) * DT;
      const tpl = pickSegmentTemplate(
        dda.performanceScore,
        dda.flowState,
        dda.flowArchetype,
        Math.random,
      );
      templateSamples[tpl] += 1;
      const b = pBucket(dda.performanceScore);
      if (!templateByBucket[b]) templateByBucket[b] = {};
      const row = templateByBucket[b]!;
      row[tpl] = (row[tpl] ?? 0) + 1;

      snapshots.push({
        t,
        flow: dda.flowState,
        archetype: dda.flowArchetype,
        p:    dda.performanceScore,
        skill: dda.rawSkillScore,
        target: dda.ddaTargetScore,
        speed: dda.params.gameSpeed,
        hitRate: metrics.hitRate,
      });
    }
  }

  return { snapshots, secondsIn, maxSpeed, anomalyAnxietyRisingSpeed, templateSamples, templateByBucket };
}

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

/** Simulated run ending when hit count exceeds threshold or time cap. */
function simulateSingleRun(
  profile: Profile,
  ddaEnabled: boolean,
  sga: AdaptiveSGA | null,
  rng: () => number,
  maxSeconds = RUN_SECONDS,
): {
  durationSec: number;
  distance: number;
  secondsIn: Record<FlowState, number>;
  totalHits: number;
  died: boolean;
} {
  const metrics = new PlayerMetrics();
  const dda = new DifficultyManager(metrics);
  if (!ddaEnabled) dda.setStaticMode(true, 0.5);

  let obsAcc = 0;
  let coinAcc = 0;
  const secondsIn: Record<FlowState, number> = { boredom: 0, flow: 0, anxiety: 0 };
  let distance = 0;
  let totalHits = 0;
  let died = false;

  const steps = Math.floor(maxSeconds / DT);
  for (let i = 0; i < steps; i++) {
    metrics.tick(DT);

    obsAcc += profile.obsPerSec * DT;
    while (obsAcc >= 1) {
      obsAcc -= 1;
      const hit = rng() < profile.hitFrac;
      metrics.recordObstacle(hit);
      if (hit) {
        totalHits++;
        dda.onHit();
        if (totalHits >= 3) {
          died = true;
          break;
        }
      }
    }
    if (died) break;

    coinAcc += profile.coinPerSec * DT;
    while (coinAcc >= 1) {
      coinAcc -= 1;
      metrics.recordCoin(rng() < profile.coinCollectFrac);
    }

    dda.update(DT);
    const speed = dda.params.gameSpeed;
    distance += speed * DT;
    secondsIn[dda.flowState] += DT;

    if ((i + 1) % 60 === 0) metrics.pruneOld();
  }

  if (sga && died) {
    const delta = sga.onRunEnded({
      distanceSurvived: distance,
      runDuration: metrics.survivalTime,
      nearMissCount: metrics.nearMissCount,
      firstHitAbsorbed: false,
      deathCause: 'full_barrier',
    });
    if (ddaEnabled) dda.shiftP(delta);
  }

  return {
    durationSec: metrics.survivalTime,
    distance,
    secondsIn,
    totalHits,
    died,
  };
}

/** Model: continue next run if flow fraction + distance progress exceed quit threshold. */
function continueProbability(
  flowFraction: number,
  runIndex: number,
  ddaEnabled: boolean,
  rng: () => number,
): boolean {
  const base = ddaEnabled ? 0.35 : 0.18;
  const flowBoost = flowFraction * (ddaEnabled ? 0.72 : 0.38);
  const runFatigue = runIndex * 0.04;
  const p = Math.min(0.95, base + flowBoost - runFatigue + (rng() - 0.5) * 0.08);
  return rng() < p;
}

function runMultiRunSession(
  profile: Profile,
  ddaEnabled: boolean,
  maxRuns: number,
  seed: number,
): {
  runsPlayed: number;
  sessionRetained: boolean;
  meanFlowFraction: number;
  meanNonFlowFraction: number;
  meanDistance: number;
} {
  const rng = mulberry32(seed);
  const sga = ddaEnabled ? new AdaptiveSGA({ warmupTarget: 150, pDelta: 0.06 }) : null;

  let runsPlayed = 0;
  let totalFlow = 0;
  let totalNonFlow = 0;
  let totalDistance = 0;

  for (let run = 1; run <= maxRuns; run++) {
    const result = simulateSingleRun(profile, ddaEnabled, sga, rng);
    runsPlayed++;
    const zoneTotal = result.secondsIn.boredom + result.secondsIn.flow + result.secondsIn.anxiety;
    const flowFrac = zoneTotal > 0 ? result.secondsIn.flow / zoneTotal : 0;
    const nonFlow = zoneTotal > 0 ? (result.secondsIn.boredom + result.secondsIn.anxiety) / zoneTotal : 0;
    totalFlow += flowFrac;
    totalNonFlow += nonFlow;
    totalDistance += result.distance;

    if (run >= maxRuns) break;
    if (!continueProbability(flowFrac, run, ddaEnabled, rng)) break;
  }

  return {
    runsPlayed,
    sessionRetained: runsPlayed >= 2,
    meanFlowFraction: runsPlayed > 0 ? totalFlow / runsPlayed : 0,
    meanNonFlowFraction: runsPlayed > 0 ? totalNonFlow / runsPlayed : 0,
    meanDistance: runsPlayed > 0 ? totalDistance / runsPlayed : 0,
  };
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function runMultiRunRetentionEval(): void {
  const SESSIONS = 200;
  const MAX_RUNS = 5;
  const seeds = [0xabc, 0xdef, 0x123];

  console.log('══ Tier C — Exploratory agent model (NOT empirical retention) ══\n');
  console.log(
    'Quit decisions use continueProbability() in runFlowSim.ts — directional hypothesis only.\n',
  );
  console.log(`Sessions: ${SESSIONS} / profile / arm  |  Max runs: ${MAX_RUNS}\n`);

  for (const profile of PROFILES.slice(0, 4)) {
    console.log(`── ${profile.name} ──`);
    console.log(`${'arm'.padEnd(12)} ${'retention'.padEnd(12)} ${'runs/sess'.padEnd(10)} ${'flow%'.padEnd(8)} ${'non-flow%'.padEnd(11)} ${'dist'.padEnd(8)}`);

    for (const ddaEnabled of [false, true]) {
      let retained = 0;
      let totalRuns = 0;
      let flowSum = 0;
      let nfSum = 0;
      let distSum = 0;

      for (let s = 0; s < SESSIONS; s++) {
        const seed = seeds[s % seeds.length]! ^ s ^ profile.name.length;
        const r = runMultiRunSession(profile, ddaEnabled, MAX_RUNS, seed);
        if (r.sessionRetained) retained++;
        totalRuns += r.runsPlayed;
        flowSum += r.meanFlowFraction;
        nfSum += r.meanNonFlowFraction;
        distSum += r.meanDistance;
      }

      const label = ddaEnabled ? 'treatment' : 'control';
      console.log(
        `${label.padEnd(12)} ${fmtPct(retained / SESSIONS).padEnd(12)} ${(totalRuns / SESSIONS).toFixed(2).padEnd(10)} ${fmtPct(flowSum / SESSIONS).padEnd(8)} ${fmtPct(nfSum / SESSIONS).padEnd(11)} ${(distSum / SESSIONS).toFixed(0).padEnd(8)}`,
      );
    }
    console.log('');
  }
}

function main(): void {
  console.log('══ Flow / DDA agent — simulated runs (no GPU) ══\n');
  console.log(`Time step: ${DT.toFixed(4)} s  |  Duration: ${RUN_SECONDS} s / profile\n`);

  for (const profile of PROFILES) {
    const {
      snapshots,
      secondsIn,
      maxSpeed,
      anomalyAnxietyRisingSpeed,
      templateSamples,
      templateByBucket,
    } = runProfile(profile);
    const total = RUN_SECONDS;

    const sampleTotal = Object.values(templateSamples).reduce((a, b) => a + b, 0);

    console.log(`── Profile: ${profile.name} ──`);
    console.log(`    ${profile.description}`);
    console.log(
      `    Time in state:  BOREDOM ${fmtPct(secondsIn.boredom / total)}  |  FLOW ${fmtPct(secondsIn.flow / total)}  |  ANXIETY ${fmtPct(secondsIn.anxiety / total)}`,
    );
    console.log(`    Max airspeed: ${maxSpeed.toFixed(1)} m/s`);
    if (anomalyAnxietyRisingSpeed > 0.5) {
      console.log(`    ⚠ Warning: anxiety + rising speed for ~${anomalyAnxietyRisingSpeed.toFixed(1)} s (check DDA caps)`);
    } else {
      console.log(`    ✓ No long “anxiety + rising speed” stretch detected`);
    }

    console.log('    Segment templates (sampled every ~2 s via pickSegmentTemplate):');
    const order: SegmentTemplate[] = ['sparse', 'mixed', 'gauntlet', 'coin_run', 'recovery'];
    for (const k of order) {
      const n = templateSamples[k];
      const pct = sampleTotal > 0 ? (n / sampleTotal) * 100 : 0;
      console.log(`      ${k.padEnd(12)} ${String(n).padStart(4)}  (${pct.toFixed(1)}%)`);
    }

    console.log('    Templates × P bucket (co-occurrence counts):');
    const bucketOrder = ['P_0_0.25', 'P_0.25_0.5', 'P_0.5_0.75', 'P_0.75+'];
    for (const bk of bucketOrder) {
      const row = templateByBucket[bk];
      if (!row || Object.keys(row).length === 0) continue;
      const parts = order
        .filter(t => row[t])
        .map(t => `${t}:${row[t]}`)
        .join('  ');
      console.log(`      ${bk.padEnd(14)} ${parts}`);
    }

    // Last few snapshots
    const tail = snapshots.slice(-6);
    const lastArch = tail.length ? tail[tail.length - 1].archetype : 'casual';
    console.log(`    Inferred archetype (end of run): ${lastArch}`);
    console.log('    Last samples (every ~2 s):');
    console.log('      t(s)  flow      arch        P      skill   target  m/s   hit%');
    for (const s of tail) {
      console.log(
        `      ${s.t.toFixed(0).padStart(3)}  ${s.flow.padEnd(8)} ${s.archetype.padEnd(10)} ${s.p.toFixed(2).padStart(5)}  ${s.skill.toFixed(2).padStart(5)}  ${s.target.toFixed(2).padStart(5)}  ${s.speed.toFixed(1).padStart(5)}  ${(s.hitRate * 100).toFixed(0).padStart(3)}`,
      );
    }
    console.log('');
  }

  console.log('Done. Tune profiles in src/tools/runFlowSim.ts or extend PROFILES.\n');

  console.log('══ Tier C — Exploratory agent model (NOT empirical retention) ══');
  console.log('Uses hand-tuned continueProbability(); do not cite as human player data.\n');
  runMultiRunRetentionEval();
}

main();
