/**
 * Headless A/B eval: same PlayerMetrics + DifficultyManager simulation as runFlowSim,
 * but segment templates come from rules vs tabular Q vs linear FA Q.
 *
 * Run: npm run segment-rl-eval
 *
 * Play noise uses one PRNG stream per (profile, trial); segment exploration uses a
 * separate stream per (profile, trial, mode) so ε-greedy does not desynchronize play draws.
 *
 * Templates nudge simulated hit odds (stand-in for real PCG pressure) so DDA/flow can
 * differ between pickers; interpret numbers as relative, not absolute truth.
 *
 * NOTE: `flowState.anxiety` often stays ~0% because performance P is clamped to [0,1] and
 * `targetP` is capped when near the anxiety edge — while scroll/density still ramp via
 * survival. Compare **hits**, **mean m/s**, and **mean obstacleChance**; treat HUD flow
 * columns as a weak signal in this harness.
 */

import { PlayerMetrics } from '../dda/PlayerMetrics';
import { DifficultyManager } from '../dda/DifficultyManager';
import type { FlowState } from '../dda/DifficultyManager';
import { pickSegmentTemplateRules } from '../pcg/segmentTemplatePicker';
import type { SegmentTemplate } from '../pcg/TrackSegment';
import { SegmentRlCoordinator, type SegmentRlMode } from '../pcg/SegmentRlCoordinator';

const DT = 1 / 60;
const RUN_SECONDS = 180;
const TRIAL_SEEDS = [0x9e3779b9, 0x6c62272e, 0x704521a5] as const;
const MODES: readonly SegmentRlMode[] = ['rules', 'tabular', 'linear'];

/** Rough stand-in: denser templates raise effective hit rate in the abstract sim */
const TEMPLATE_HIT_MULT: Record<SegmentTemplate, number> = {
  recovery: 0.72,
  sparse: 0.88,
  mixed: 1.0,
  coin_run: 0.92,
  gauntlet: 1.22,
};

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function profileHash(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function emptyTemplateCounts(): Record<SegmentTemplate, number> {
  return { sparse: 0, mixed: 0, gauntlet: 0, coin_run: 0, recovery: 0 };
}

interface Profile {
  name: string;
  obsPerSec: number;
  hitFrac: number;
  coinPerSec: number;
  coinCollectFrac: number;
}

const PROFILES: Profile[] = [
  { name: 'expert', obsPerSec: 10, hitFrac: 0.02, coinPerSec: 3, coinCollectFrac: 0.85 },
  { name: 'casual', obsPerSec: 8, hitFrac: 0.12, coinPerSec: 2, coinCollectFrac: 0.45 },
  { name: 'struggler', obsPerSec: 9, hitFrac: 0.35, coinPerSec: 1, coinCollectFrac: 0.25 },
  { name: 'survivor_grind', obsPerSec: 10, hitFrac: 0, coinPerSec: 2, coinCollectFrac: 0.7 },
];

interface TrialResult {
  secondsIn: Record<FlowState, number>;
  templateSamples: Record<SegmentTemplate, number>;
  totalHits: number;
  maxSpeed: number;
  meanGameSpeed: number;
  meanObstacleChance: number;
}

function modeTag(m: SegmentRlMode): number {
  return m === 'rules' ? 0x513 : m === 'tabular' ? 0x7ab : 0xb0e;
}

function effectiveHitFrac(template: SegmentTemplate, base: number): number {
  return Math.min(0.94, Math.max(0.005, base * TEMPLATE_HIT_MULT[template]));
}

function runTrial(profile: Profile, mode: SegmentRlMode, trialIdx: number): TrialResult {
  const playSeed = profileHash(profile.name) ^ TRIAL_SEEDS[trialIdx]!;
  const playRng = mulberry32(playSeed);
  const segmentRng = mulberry32(playSeed ^ 0xdecafbad ^ modeTag(mode));

  const metrics = new PlayerMetrics();
  const dda = new DifficultyManager(metrics);
  const rl = new SegmentRlCoordinator(mode);
  rl.reset();

  let obsAcc = 0;
  let coinAcc = 0;
  const secondsIn: Record<FlowState, number> = { boredom: 0, flow: 0, anxiety: 0 };
  const templateSamples = emptyTemplateCounts();
  let maxSpeed = 0;
  let sumSpeed = 0;
  let sumObsCh = 0;

  let activeTemplate: SegmentTemplate = 'mixed';

  const steps = Math.floor(RUN_SECONDS / DT);

  for (let i = 0; i < steps; i++) {
    metrics.tick(DT);

    const hitP = effectiveHitFrac(activeTemplate, profile.hitFrac);
    obsAcc += profile.obsPerSec * DT;
    while (obsAcc >= 1) {
      obsAcc -= 1;
      metrics.recordObstacle(playRng() < hitP);
    }

    coinAcc += profile.coinPerSec * DT;
    while (coinAcc >= 1) {
      coinAcc -= 1;
      metrics.recordCoin(playRng() < profile.coinCollectFrac);
    }

    dda.update(DT);
    metrics.trackSpeed(dda.params.gameSpeed);

    sumSpeed += dda.params.gameSpeed;
    sumObsCh += dda.params.obstacleChance;

    if ((i + 1) % 60 === 0) {
      metrics.pruneOld();
    }

    const flow = dda.flowState;
    secondsIn[flow] += DT;

    const speed = dda.params.gameSpeed;
    if (speed > maxSpeed) maxSpeed = speed;

    if ((i + 1) % 120 === 0 || i === steps - 1) {
      const tpl = rl.pickTemplate(metrics, dda, segmentRng, () =>
        pickSegmentTemplateRules(dda.performanceScore, dda.flowState, dda.flowArchetype, segmentRng),
      );
      activeTemplate = tpl;
      templateSamples[tpl] += 1;
    }
  }

  return {
    secondsIn,
    templateSamples,
    totalHits: metrics.totalHitsCount,
    maxSpeed,
    meanGameSpeed: sumSpeed / steps,
    meanObstacleChance: sumObsCh / steps,
  };
}

function averageTrials(profile: Profile, mode: SegmentRlMode): TrialResult {
  const acc: TrialResult = {
    secondsIn: { boredom: 0, flow: 0, anxiety: 0 },
    templateSamples: emptyTemplateCounts(),
    totalHits: 0,
    maxSpeed: 0,
    meanGameSpeed: 0,
    meanObstacleChance: 0,
  };
  const n = TRIAL_SEEDS.length;
  for (let t = 0; t < n; t++) {
    const r = runTrial(profile, mode, t);
    acc.secondsIn.boredom += r.secondsIn.boredom / n;
    acc.secondsIn.flow += r.secondsIn.flow / n;
    acc.secondsIn.anxiety += r.secondsIn.anxiety / n;
    acc.totalHits += r.totalHits / n;
    acc.maxSpeed += r.maxSpeed / n;
    acc.meanGameSpeed += r.meanGameSpeed / n;
    acc.meanObstacleChance += r.meanObstacleChance / n;
    for (const k of Object.keys(acc.templateSamples) as SegmentTemplate[]) {
      acc.templateSamples[k] += r.templateSamples[k]! / n;
    }
  }
  return acc;
}

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function templateBar(samples: Record<SegmentTemplate, number>): string {
  const order: SegmentTemplate[] = ['recovery', 'sparse', 'mixed', 'coin_run', 'gauntlet'];
  const total = order.reduce((s, k) => s + samples[k], 0);
  if (total < 1e-6) return '(no picks)';
  return order
    .map(k => {
      const p = (samples[k]! / total) * 100;
      return p >= 0.5 ? `${k.slice(0, 3)}:${p.toFixed(0)}` : null;
    })
    .filter(Boolean)
    .join(' ');
}

function main(): void {
  console.log('══ Segment RL eval — rules vs tabular vs linear ══\n');
  console.log(
    `dt=${DT.toFixed(4)} s  T=${RUN_SECONDS}s  trials=${TRIAL_SEEDS.length} (mean)  |  template→hit mult couples picks to DDA\n`,
  );

  for (const profile of PROFILES) {
    console.log(`── ${profile.name} ──`);
    console.log(
      `${'mode'.padEnd(10)} ${'flow'.padEnd(8)} ${'boredom'.padEnd(9)} ${'anxiety'.padEnd(9)} ${'hits'.padEnd(8)} ${'mSpd'.padEnd(5)} ${'mObs'.padEnd(6)} ${'v_max'.padEnd(6)} templates (avg %)` ,
    );

    for (const mode of MODES) {
      const r = averageTrials(profile, mode);
      const T = RUN_SECONDS;
      const flowP = r.secondsIn.flow / T;
      const boreP = r.secondsIn.boredom / T;
      const anxP = r.secondsIn.anxiety / T;
      console.log(
        `${mode.padEnd(10)} ${fmtPct(flowP).padEnd(8)} ${fmtPct(boreP).padEnd(9)} ${fmtPct(anxP).padEnd(9)} ${r.totalHits.toFixed(1).padEnd(8)} ${r.meanGameSpeed.toFixed(1).padEnd(5)} ${r.meanObstacleChance.toFixed(2).padEnd(6)} ${r.maxSpeed.toFixed(1).padEnd(6)} ${templateBar(r.templateSamples)}`,
      );
    }
    console.log('');
  }

  console.log(
    'HUD anxiety is often ~0 here: P is clamped to [0,1] and targetP is capped near the anxiety edge.',
  );
  console.log('Pressure still rises via survival ramp on speed/density — use hits, mSpd, mObs, v_max, templates.\n');
}

main();
