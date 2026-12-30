# Controlled benchmark rerun protocol

This protocol is for a later paid rerun. It does not report a new result. Current policies `claude-balanced-v9` and `codex-balanced-v27` through `codex-balanced-v30` remain unbenchmarked until this protocol is executed and the evidence is published.

## Required controls

- Fix one model ID for the whole study. Do not mix models inside a comparison.
- Fix one reasoning-effort setting for both arms.
- Use at least 20 self-contained coding tasks and 3 repetitions of each task in each arm.
- The observe arm receives a plain task prompt. The treatment arm receives the same task plus TokenPilot's compact guidance.
- Verify every answer with the automated case checks in `scripts/benchmark-rerun-verify.mjs`.
- Record failed, increased-cost, and quality-failed attempts. Do not drop them from the archive.
- Primary metric: **cost per solved task**. Compute total recorded cost of eligible attempts, including failed solves, divided by the number of solved tasks. If no task is solved, the metric is undefined.
- Report a **95% confidence interval** from a nonparametric bootstrap of the per-task cost-per-solve values. Use at least 10,000 resamples. Publish the seed.

Token totals may be reported as secondary measurements. They are not the primary claim.

## How to run later

The harness refuses to spend money unless all of the following are present:

- `OPENROUTER_API_KEY` in the environment
- `--run`
- `--model <id>`
- `--effort <none|low|medium|high>`
- `--budget <usd>` as a hard cap
- `--tasks` of at least 20
- `--repetitions` of at least 3
- `--output <new-file>`

```sh
npm run build
OPENROUTER_API_KEY=... node scripts/benchmark-rerun.mjs \
  --run \
  --model anthropic/claude-haiku-5.5 \
  --effort high \
  --budget 5 \
  --tasks 20 \
  --repetitions 3 \
  --output /tmp/tokenpilot-rerun.jsonl
```

Without `--run`, the harness validates the plan and exits without calling a provider:

```sh
node scripts/benchmark-rerun.mjs --model anthropic/claude-haiku-5.5 --effort high --budget 5 --tasks 20 --repetitions 3
```

The process stops before a request that would exceed `--budget`. A missing key, mixed effort, or undersized sample is a hard error.

## What this protocol does not do

- It does not reuse the n=3 v18 Codex studies, the n=1 focused-inspection pair, or the 2026-12-14 HOLD study as proof of current-policy savings.
- It does not treat cache reuse as A/B reduction.
- It does not authorize a README headline percentage by itself. Publish the raw records, exclusions, cost-per-solve, and bootstrap interval together.
