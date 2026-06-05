# Flow oriented DDA with PCG Endless Runner

A Temple Run-style endless runner built with **Three.js**, **TypeScript**, and **Vite**, featuring procedural track generation (PCG) and flow-oriented dynamic difficulty adjustment (DDA).

**Results:** [RESULTS.md](RESULTS.md) · **Caveats:** [LIMITATIONS.md](LIMITATIONS.md)

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production bundle → dist/
```

---

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Lane left | `← / A` | Swipe left |
| Lane right | `→ / D` | Swipe right |
| Jump | `Space / ↑ / W` | Swipe up |
| Slide | `Shift / ↓ / S` | Swipe down |
| Start / Restart | `Enter` | Tap |
| Export telemetry | `E` (game-over) | — |
| Mirror track bend | `[` `]` | — |

---

## Architecture

```
src/
├── main.ts                 Browser entry
├── game/                   State machine, input, audio, experiment config
├── player/                 3-lane movement, jump, slide, collision
├── renderer/               Three.js scene, camera, shaders
├── visuals/                Track and environment meshes
├── entities/               Obstacles and collectibles
├── pcg/                    Procedural track generation + segment RL
├── dda/                    Flow-based difficulty + AdaptiveSGA
├── ui/                     HUD and flow graph
├── telemetry/              Run logging and export
├── sim/                    Headless bot simulation
└── tools/                  CLI evaluation scripts
```

---

## Reproducing results

Committed simulation outputs live in [`data/sim/`](data/sim/). Verify them in seconds:

```bash
npm run synthetic-eval:analyze -- data/sim
```

Full re-run (72,000 simulated runs):

```bash
npm run synthetic-eval
npm run synthetic-eval:analyze -- data/sim
```

Quick smoke: `npm run synthetic-eval -- --seeds 2 --runs 5`

See [RESULTS.md](RESULTS.md) for published numbers and all evaluation commands.

| Command | Purpose |
|---------|---------|
| `npm run synthetic-eval` | Three-arm DDA eval (4 bots × 3 conditions × 30 seeds × 200 runs) |
| `npm run synthetic-eval:analyze -- data/sim` | Kruskal–Wallis + effect sizes on committed CSVs |
| `npm run flow-agent` | Profile-dependent DDA smoke test |
| `npm run segment-rl-eval` | PCG rules vs RL comparison |
| `npm run analyze-runs -- FILE` | Human study telemetry analysis |

---

## Study mode

Open `/?pid=P001` to assign a pre-randomized arm (P001–P040 in [`participantRegistry.ts`](src/game/participantRegistry.ts)). Press **E** on game-over to export telemetry.

```bash
npm run analyze-runs -- exports/pcg-dda-runs.jsonl --csv exports/summary.csv
```

No empirical participant data is published in this repo.

---

## URL parameters

| Param | Effect |
|-------|--------|
| `?pid=P001` | Study mode — arm from participant registry |
| `?arm=control` / `?arm=treatment` | Manual arm override |
| `?dda=0` | Disable DDA (fixed P=0.5) |
| `?segment=rules\|tabular\|linear` | Segment RL picker mode |