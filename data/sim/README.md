# Synthetic evaluation outputs

Committed results from `npm run synthetic-eval` with defaults: **30 seeds × 200 runs × 4 bots × 3 conditions** (72,000 runs total).

| File | Description |
|------|-------------|
| `cell-summary.csv` | Per-seed aggregates (input to inferential stats) |
| `aggregate-by-bot-condition.csv` | Mean ± std across seeds |
| `cross-bot-variance.csv` | Equity metric per condition |
| `stats-report.txt` | Kruskal–Wallis summary (`npm run synthetic-eval:analyze`) |
| `channel-diagnostics-adaptive_sga.txt` | SGA channel diagnostics |
| `runs.jsonl` | Per-run records (not committed — regenerate with full eval) |

## Verify committed results

```bash
npm run synthetic-eval:analyze -- data/sim
```

## Reproduce from scratch

```bash
npm run synthetic-eval
npm run synthetic-eval:analyze -- data/sim
```

Smoke test: `npm run synthetic-eval -- --seeds 2 --runs 5`

Published numbers: [RESULTS.md](../../RESULTS.md)
