# Limitations

## Construct validity

- **Flow zones are operational proxies**, not Csikszentmihalyi-style subjective flow. HUD labels (boredom / flow / anxiety) derive from performance P vs an inferred skill band, not from validated questionnaires.
- **Skill is inferred** from hit rate and coin collection over a 10 s window, not from an independent skill test.

## Internal validity (headless simulation)

- Simulations **do not run the full game loop** (no WebGL, no spatial collision). Obstacle outcomes use a **logistic skill model** ([`src/sim/`](src/sim/)), not human input.
- **Synthetic bots validate controller mechanism**, not subjective flow or real player experience.
- **Time-in-flow-channel (±15%)** can read near zero when runs end quickly (three-hit death); relative flow-gap is the more informative headline metric.
- **Zone percentages collapse** (~96% FLOW) in `flow-agent` runs because P is steered toward the skill band; anxiety % is a weak indicator in sim.
- **segment-rl-eval** couples template choice to simulated hit rates — PCG and DDA effects are not isolated. The three-arm harness holds PCG constant by design.

## Internal validity (exploratory agent model)

- Multi-run “retention” in `runFlowSim.ts` uses a **hand-tuned quit model** (`continueProbability`). Results favor treatment by construction when flow fraction is higher under DDA.
- Control arm **100% non-flow** in that model is an artifact of fixed P=0.5 vs synthetic skill, not evidence of player frustration.

## Internal validity (human study)

- **Control is not difficulty-matched** to treatment mean P; treatment may differ in average challenge.
- **Between-subjects design** avoids learning confounds but increases required N vs within-subjects.
- **Session retention ≠ product retention**; no D1/D7 return without a deployed backend.

## External validity

- Single game genre (endless runner), single art style, browser-only deployment.

## Data integrity

- Telemetry is stored in **browser localStorage** until export; clearing site data loses records.
- `npm run gen-sample-telemetry` produces **fabricated demonstration data** — not empirical.

## What remains defensible

- The **implementation** matches the described flow-inspired DDA and PCG algorithms.
- **Headless sims** demonstrate that difficulty parameters and template mixes respond to synthetic performance inputs.
- **Study infrastructure** (randomization, telemetry, inferential analysis) supports a proper human evaluation once data is collected.
