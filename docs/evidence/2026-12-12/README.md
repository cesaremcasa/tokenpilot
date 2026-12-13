# OpenRouter efficiency study, December 12, 2026 (New York)

See the [agentic study](agentic/README.md), [native Astra results](agentic/astra.md), the [five-strategy coding study](coding/README.md) and its [model-level audit](coding/AUDIT.md). The totals below cover ticket experiments only.

Exploratory paired tests on three fictional maintenance tickets. Each task requires one exact priority label. No private tickets, human activity or native CLI measurements are involved. OpenRouter usage and elapsed times were observed. Trigger times and operator labels are fixtures, never evidence of real human attribution. In the matrix the timing rule abstained on 52/156 inputs at dispatch and 121/156 after adding measured latency. This illustrates a timing confound.

## Shortening the prompt

Run `python3 scripts/audit-openrouter.py` from the checkout. Each model row gives matched pairs, baseline and compact total tokens, corresponding USD and count of token increases. Positive deltas mean lower consumption. The pilot used indices 0–2. The matrix used indices 0, 4, 14, 3, 1, 17 in alternating arm order. These repeat three tickets twice. Do not treat repetitions as distinct tasks.

* Pilot, 24 verified responses. Reported cost and key usage both reached USD 0.001714614.
* Matrix, 18 attempted models, 13 completed, 78 matched pairs. All 156 labels passed. Total tokens went from 28,442 to 27,028. Input fell from 23,424 to 21,816 while output rose from 5,018 to 5,212. Costs went from USD 0.05348459522 to 0.05268166604. Increases occurred in 14 pairs for tokens and 21 for cost. These pooled totals weight expensive and high-volume runs more heavily.
* Four OpenAI routes returned HTTP 403. Kimi K3 returned HTTP 429 twice. Initial HTTP statuses were transcribed from the runner's stderr into terminalHttpStatus. The retry logged its own status. No missing responses enter paired comparisons.
* Starting key usage was zero. After pilot, matrix and retry the key reported USD 0.107880869 used, versus USD 0.10788087526 summed from responses. The discrepancy of USD 0.00000000626 is unresolved. The key endpoint lagged during execution.

The JSON files preserve ordered events and SHA-256 references to the original local JSONL files. No answer bodies were retained. Correctness flags were evaluated at runtime and cannot reconstruct answer text. Cached and reasoning counters are subsets, never added to totals. No claim of general savings.

## Reproduction

After `npm ci --ignore-scripts` and `npm run build`, use `node scripts/openrouter-study.mjs --models` for the public text pricing catalog. For paid runs supply OPENROUTER_API_KEY privately. Use `node scripts/openrouter-study.mjs --run --model anthropic/claude-haiku-5.5 --pairs 6 --budget 0.30 --output local.jsonl`. Each process has its own spending guard. A new file is required. Prices and availability can change. Only the study scripts call OpenRouter. Ordinary CLI sessions keep their native routes.

## Three tickets per call

The unit of comparison is one queue of three tickets. For each model, all six permutations of the same three tickets ran in alternating order of arms. Three separate baseline calls were compared with one combined prompt sharing the same rules. The batch had to return exactly the three expected labels in order. This tests queue processing with inputs already available together. It does not measure interactive coding, independent human behavior or universal savings.

Model | Pairs | Single tokens | Batch tokens | Reduction % | Single USD | Batch USD | Reduction % |
---|---:|---:|---:|---:|---:|---:|---:|
anthropic/claude-haiku-5.5 | 6 | 2538 | 1164 | 54.137 | 0.0002994 | 0.0001572 | 47.495 |
anthropic/claude-opus-5.5 | 6 | 2538 | 1192 | 53.034 | 0.011976 | 0.006848 | 42.819 |
anthropic/claude-sonnet-5.5 | 6 | 2538 | 1164 | 54.137 | 0.005988 | 0.003144 | 47.495 |
deepseek/deepseek-v4-pro | 6 | 2760 | 1521 | 44.891 | 0.00086058180 | 0.00050262966 | 41.594 |
deepseek/deepseek-v4.1-flash | 6 | 2665 | 1357 | 49.081 | 0.000447696 | 0.000303672 | 32.170 |
google/gemini-4-hydrogen | 6 | 4137 | 1613 | 61.01 | 0.0197595 | 0.0072735 | 63.190 |
google/gemini-4-neon | 6 | 5209 | 2287 | 56.095 | 0.055599 | 0.024657 | 55.652 |
x-ai/grok-4.6 | 6 | 26436 | 9135 | 65.445 | 0.031824 | 0.012546 | 60.577 |
x-ai/grok-4.7 | 6 | 25086 | 8720 | 65.24 | 0.024300 | 0.010440 | 57.037 |
moonshotai/kimi-k2.7-code | 6 | 2527 | 1305 | 48.358 | 0.00396756 | 0.00232812 | 41.321 |
minimax/minimax-m4 | 6 | 5074 | 2101 | 58.593 | 0.0009610 | 0.0013993 | -45.609 |
qwen/qwen4-35b-a3b | 6 | 2043 | 886 | 56.632 | 0.000087552 | 0.000037584 | 57.072 |
qwen/qwen4-max | 6 | 1983 | 864 | 56.43 | 0.003569625 | 0.0015561 | 56.407 |
Pooled | 78 | 85534 | 33309 | 61.058 | 0.15963991480 | 0.07119310566 | 55.404 |

All 312 API responses passed their label checks. Across 78 matched queues, 234 baseline calls and 78 batch calls each processed 234 labels. All queues used fewer tokens. Five queues cost more. The median paired reduction was 55.04% in tokens and 47.82% in USD. MiniMax M4's aggregate cost increased even though its token count fell. Grok accounts for a large share of volume. Excluding both Grok models, total tokens went from 34,012 to 15,454.

Run `python3 scripts/audit-batch.py` to recompute the table, cached input, reasoning, costs and timings. A paid replay for one model uses `node scripts/openrouter-batch.mjs anthropic/claude-haiku-5.5 new-file.jsonl` after build, with the key in the environment. A replay uses live routes and may differ. The per-process guard is USD 0.50. Queue wait time is excluded.

## Accounting across ticket rounds

From zero initial usage, the OpenRouter key endpoint reported USD 0.338713877 used after settlement checks. The 492 verified responses sum to USD 0.33871389572, a difference of USD 0.00000001872. Keep these distinct. HTTP failures have no assigned token or cost values. The run contained 498 attempted chat calls including six rejected requests. All spending figures exclude local software tests.
