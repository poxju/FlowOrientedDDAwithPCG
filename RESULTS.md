# Evaluation Results

Headless simulation results for **Flow oriented DDA with PCG Endless Runner**. See [LIMITATIONS.md](LIMITATIONS.md) for validity caveats before interpreting these numbers.

---

## Reproducing results

**Verify committed outputs (seconds):**

```bash
npm install
npm run synthetic-eval:analyze -- data/sim
```

This reads `data/sim/cell-summary.csv` and regenerates `data/sim/stats-report.txt`. Numbers below match the committed CSVs.

**Full re-run (minutes; 72,000 simulated runs):**

```bash
npm run synthetic-eval
npm run synthetic-eval:analyze -- data/sim
```

Defaults: 4 bots × 3 conditions × 30 seeds × 200 runs/seed. Output directory: `data/sim/`.

**Quick smoke test:**

```bash
npm run synthetic-eval -- --seeds 2 --runs 5
```

Per-run raw logs (`runs.jsonl`) are not committed due to size; regenerate with the full eval above if needed.

---

## Metrics

| Term | Definition |
|------|------------|
| Flow-gap *g* | (*D*−*T*)/*T* where *D* = distance survived and *T* = AdaptiveSGA target distance; time-weighted mean \|*g*\| per run |
| Time-in-flow-channel | Fraction of run time with \|*g*\| ≤ 15% |
| Cross-bot variance | Variance of per-bot mean flow-gap within a condition (lower = more equitable across skill levels) |
| Treatment arm | Full DDA + segment RL + AdaptiveSGA (default) |
| Control arm | Fixed P=0.5, static PCG (`/?dda=0`) |

Flow zones in the HUD are operational proxies from [DifficultyManager.ts](src/dda/DifficultyManager.ts), not validated subjective flow.

---

## Three-arm synthetic evaluation (primary)

**Command:** `npm run synthetic-eval` → `npm run synthetic-eval:analyze -- data/sim`

**Design:** Four logistic bots × three DDA conditions (`time_ramp`, `heuristic`, `adaptive_sga`) × 30 seeds × 200 runs. PCG held constant; between-run P carries across runs within each seed cell.

### Mean flow-gap (lower is better)

Aggregated over 30 seeds (72,000 runs total). Std = across seeds.

| Bot | time_ramp | heuristic | adaptive_sga |
|-----|-----------|-----------|--------------|
| Weak | 0.949 ± 0.003 | 0.946 ± 0.002 | **0.615 ± 0.006** |
| Average | 0.819 ± 0.007 | 0.847 ± 0.004 | **0.607 ± 0.006** |
| Skilled | 0.597 ± 0.017 | 0.629 ± 0.009 | **0.582 ± 0.004** |
| Expert | 1.902 ± 0.039 | 0.476 ± 0.006 | **0.562 ± 0.002** |

Source: [data/sim/aggregate-by-bot-condition.csv](data/sim/aggregate-by-bot-condition.csv)

### Cross-bot variance of mean flow-gap

| Condition | Variance |
|-----------|----------|
| time_ramp | 0.331 |
| heuristic | 0.045 |
| adaptive_sga | **0.00059** |

Source: [data/sim/cross-bot-variance.csv](data/sim/cross-bot-variance.csv)

### Inferential statistics

**Kruskal–Wallis** on per-seed mean flow-gap (n=90 per bot): all bots p < 10⁻¹¹; ε² ≈ 0.66–0.82.

**Time-in-flow-channel (±15% |g|):** adaptive_sga ≈ 8–10% all bots; heuristic expert highest (17%); time_ramp weak/average ~0%.

Full output: [data/sim/stats-report.txt](data/sim/stats-report.txt)

---

## Profile-dependent DDA trajectories (smoke)

**Command:** `npm run flow-agent`

| Profile | Boredom | Flow label | Anxiety label | End P | End archetype | Max speed |
|---------|---------|------------|---------------|-------|---------------|-----------|
| expert | 3.5% | 96.5% | 0.0% | 1.00 | expert | 32.1 m/s |
| casual | 3.7% | 96.3% | 0.0% | 0.97 | skilled | 30.8 m/s |
| struggler | 2.2% | 97.8% | 0.0% | 0.61 | learning | 24.8 m/s |
| survivor_grind | 3.2% | 96.8% | 0.0% | 1.00 | expert | 32.1 m/s |
| coin_starved | 3.6% | 96.4% | 0.0% | 0.96 | skilled | 30.9 m/s |

Zone labels collapse to ~96% FLOW in simulation because P is steered toward the skill band. Differentiation is better shown via P, speed, and archetype than zone percentages.

---

## PCG structural adaptation

**Command:** `npm run segment-rl-eval`

| Profile | Mode | Hits | Mean speed | Template mix (abbrev.) |
|---------|------|------|------------|------------------------|
| expert | rules | 34.7 | 28.1 | spa:30 gau:34 |
| expert | linear | 29.3 | 28.1 | coi:62 rec:3 |
| casual | rules | 181.7 | 26.0 | spa:31 mix:20 gau:33 |
| casual | linear | 149.0 | 26.5 | rec:31 coi:31 |
| struggler | rules | 552.7 | 21.3 | spa:33 mix:29 gau:9 |
| struggler | linear | 537.3 | 21.5 | rec:23 spa:20 |

Segment template selection co-varies with performance state. RL picker reduces simulated hit counts vs rule-only under casual/struggler profiles.

---

## Human study (infrastructure only)

No empirical participant data is published. The game supports A/B assignment via `/?pid=P001` (arms in [participantRegistry.ts](src/game/participantRegistry.ts)) and telemetry export with **E** on game-over.

```bash
npm run analyze-runs -- exports/pcg-dda-runs.jsonl --csv exports/summary.csv
npm run gen-sample-telemetry   # fabricated demo data for testing analyze-runs
```

---

## All commands

```bash
npm run synthetic-eval
npm run synthetic-eval:analyze -- data/sim
npm run flow-agent
npm run segment-rl-eval
npm run dev
npm run analyze-runs -- FILE [--csv OUT.csv]
```
