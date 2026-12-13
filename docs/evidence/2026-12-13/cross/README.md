# Four-file ledger repair • December 13, 2026

[Results by model and round](RESULTS.md) · [Chart](../../../assets/ledger-models.svg) · [Runner](../../../../scripts/cross-study.mjs) · [Task and checks](../../../../scripts/ledger-fixture.mjs)

We asked 19 model routes on OpenRouter to repair an in-memory JavaScript ledger. The code must scope events to a run and provider, select the latest revisions, handle ties and invalid counters, preserve inputs, and render exact totals. The starting implementation failed all 36 cases. Claude Sonnet 5.5 via OpenRouter authored the study code and fixture. The models under test wrote their own repairs. The cases were hidden from the prompts, but the fixture and reference share an author.

## What changed

Across the 32 qualifying pairs, baseline and candidate reported $0.65142191494 and $0.62150275440 respectively. All recorded ledger calls including exclusions summed to $1.35462408134. These figures exclude separate route probes and development calls. Pooled reductions weight each model by its baseline usage. A larger model contribution can dominate the pooled number.

* **Baseline** starts with the file list and requires a read before editing.
* **Candidate** supplies the editable files, entry point and documentation immediately. It can submit a patch on the first turn. Both arms can request more context.
* Each arm starts fresh with up to four actions and 5,500 output tokens per call. Each write runs the same checks in QuickJS. The next prompt shows the current snapshot and feedback. Round one runs baseline first, round two reverses order. Separate trials could overlap. We did not control provider cache state.
* Both sides must finish and pass 36/36 on the same model and provider for a reduction. Sum input including cache plus output, then compute 100 × (baseline − candidate) / baseline. Use the same calculation separately for reported USD. Reasoning is part of output. Missing or interrupted arms cannot establish savings.

This tests a proposed context strategy with a built-in advantage when it removes a mandatory read. It does not estimate the effect of installing TokenPilot. Two repetitions of one exercise cannot establish general quality equivalence. Mistral Medium 3.5 improved from 34 to 36 checks twice. Its extra work is visible in individual trials. Gemini 3.5 Flash and DeepSeek V4.1 Flash returned incomplete responses. A zero usage record on an incomplete response cannot establish free execution.

[Separate ticket probes](probes.jsonl) returned HTTP 403 for four OpenAI routes. The Kimi K3 ticket probe did not yield validated usage. The ledger study obtained qualifying Kimi K3 pairs. These API outcomes say nothing about the Kimi CLI. For OpenAI see the [native Codex work](../README.md).

## Reproduce

From the repository root, run `python3 scripts/render-cross.py` to summarize the archived counters offline. The JSON files include per-call usage, timing, actions and hashes. Raw completions are excluded, so independent code verification requires new model calls. No credential is needed for the charts.

For a **paid** fresh trial with a separately configured `OPENROUTER_API_KEY`, use a disposable environment and a spending limit on the key. Each invocation writes a new file. The local budget check applies per invocation, and incomplete requests may have unobserved cost.

```sh
npm ci
npm run build
npm install --prefix node_modules/.study-js --ignore-scripts quickjs-emscripten@0.31.0
node scripts/cross-study.mjs moonshotai/kimi-k3 ledger 1 trial-1.json wafer
node scripts/cross-study.mjs moonshotai/kimi-k3 ledger 2 trial-2.json wafer
```

Use the model and requestedProvider fields from the corresponding trial for other routes. Model availability, routing, generated code and prices can change.
