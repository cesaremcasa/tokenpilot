# OpenRouter efficiency study, December 12, 2026 (New York)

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
