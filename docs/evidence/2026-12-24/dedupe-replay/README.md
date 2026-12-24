# Controlled context-deduplication replay — 2026-12-24

**Scope:** real Anthropic API calls through an experimental source-build agent step, with locally constructed tool-call history. This is not the installed TokenPilot CLI and not a real agentic repository task. One public `src/collector.ts` file was deliberately repeated as a controlled fixture, so its prevalence in real workloads is unknown. The task was to implement `isSupportedNodeVersion` and quality was checked against 27 cases derived from the project's own implementation; this is not an independent test oracle.

![Controlled replay results](dedupe-replay.svg)

| Model | Baseline tokens | Deduplicated tokens | Token reduction | Baseline API cost | Deduplicated API cost | Cost reduction |
|---|---:|---:|---:|---:|---:|---:|
| Claude Sonnet 5.6 | 4,183 | 3,303 | 21.04% | $0.013702 | $0.012038 | 12.14% |
| Claude Opus 5.6 | 4,159 | 3,318 | 20.22% | $0.026924 | $0.024376 | 9.46% |

Both arms used reasoning effort `low` and max output 1,800 tokens. The records do not retain reasoning-token counts; this study does not demonstrate that reasoning was preserved.

Each row sums two A/B pairs, alternating order. All final arms passed 27/27; every candidate replaced one duplicate tool response and reported 1,194 fewer UTF-8 content bytes. Actual API token counts are separately reported in the records; bytes are not tokens. All eight A/B calls reported zero cached tokens. Output varied between runs, so changes in output are not automatically attributable to the intervention. The A/A controls reported 2,084 vs 2,140 tokens for Sonnet, and 2,079 vs 2,088 for Opus, each passing 27/27. The 12 verified calls in `runs/`, including the A/A controls, cost $0.118236. This excludes other attempts and engineering costs.

The history and tool calls were constructed for this replay; no shell, repository-editing agent, or actual runtime read telemetry was involved. The six completed pair files have matching hashes for source builds, task, verifier, fixture and synthetic history. The exact runner is `scripts/dedupe-replay-eval.mjs`; SHA-256 `07e0e7bd343a05ffb8ea5fc4ad4ee3f89f17523e265728d51fb637b75eb75496`. The local scorer stores a hash of submitted code and case counts, not the submitted code itself or provider generation IDs. Thus an independent third party cannot re-grade those responses from these artifacts alone.

The seven files in `attempts/` retain earlier probes, controls, mismatched interventions and an interrupted Opus pair. The first forced-tool attempt returned HTTP 404 with unknown cost. The original `src/node-support.ts` fixture was rejected by the conservative heuristic because it contained the word `warning`; these A/B attempts must not be counted as successful interventions. The interrupted Opus attempt recorded a $0.014516 baseline and a pending candidate of unknown cost. Do not treat pending or failed requests as free.

Deduplication is opt-in and recognizes only the experimental `read_immutable_fixture` tool name; that name does not authenticate the executor or guarantee immutability. Real use requires trusted immutable read attestation, safer handling of changed/truncated/error content, bounded inputs, a safely isolated actual agent runner, independent quality evaluation, actual reduction events from real tasks and complete accounting before any product-wide savings claim.
