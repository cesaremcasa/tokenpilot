# OpenRouter source-build pilot — 2026-12-23

These are real API calls using an experimental source-build agent step, **not the installed TokenPilot CLI**. The experiment did not demonstrate token savings. The step sends an instruction to the provider; this alone does not establish that the provider followed it.

Both arms requested `reasoning.effort = low` and a maximum of 1,800 output tokens. The archived records do not retain reasoning-token counts; these tests do not establish that reasoning or general output quality was preserved.

Each A/B result sums two matched pairs on one small code-generation task. All final A/B outputs passed 27/27 task cases. The cases are derived from the project's implementation and are not an independent oracle or proof of general quality equivalence.

| Model | Policy | Baseline tokens | Candidate tokens | Token change | Baseline → candidate cost |
|---|---|---:|---:|---:|---:|
| Sonnet 5.6 | v1 | 1,599 | 1,733 | +8.38% | $0.006566 → $0.006738 |
| Sonnet 5.6 | v2 | 1,586 | 1,690 | +6.56% | $0.006436 → $0.006644 |
| Opus 5.6 | v1 | 1,805 | 2,029 | +12.41% | $0.017252 → $0.019396 |
| Opus 5.6 | v2 | 1,791 | 1,991 | +11.17% | $0.016972 → $0.019308 |

Positive changes mean increased token usage. Policy v2 was designed after seeing v1 results, so it is exploratory. There are only two A/B pairs per model and policy; these results cannot be generalized to larger repositories or other tasks.

The `runs/` directory contains all 12 completed A/A and A/B pair records, including retry records. Opus v2's A/A baseline initially passed 26/27 before a retry passed 27/27. The `attempts/` directory retains three earlier unsuccessful Sonnet A/A attempts: two tool-choice HTTP 404 errors and a transport error. Do not count failed attempts as successful calls or assume their cost was zero.

The 25 verified pilot calls cost $0.157646, excluding development, smoke tests, and any unknown charges for unsuccessful attempts. Provider-reported usage and costs are retained in the records. The `v1/` and `v2/` directories preserve the relevant source, compiled module, and harness snapshots. These are research artifacts, not a supported SDK or a claim that the published CLI supports OpenRouter.

The comparison used Node 24.12.0 and quickjs-emscripten 0.31.0; the sandbox enforced memory and runtime limits for this task, not a general security guarantee. No real repository-editing agent benchmark was performed in this pilot.
