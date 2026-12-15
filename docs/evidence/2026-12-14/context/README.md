# Exact file reuse in a coding loop

This pilot measures the effect of replacing unchanged file contents in a history of workspace snapshots. Each model edits the same [dashboard project](../../../../scripts/agentic-fixture.mjs) in memory. The project contains three editable helpers. The [QuickJS verifier](../../../../scripts/coding-check.mjs) checks the result against 22 cases after each accepted edit. A solve requires all 22. A model can spend up to six actions, including invalid replies, reads and repairs. Only one file can be written per action.

![Observed token differences and quality by model](context.svg)

[Measured totals, passes, cost per solve and exclusions](results.md) · [Per-call measurements](runs/)

## Interpreting the controls

Each model gets three A/A pairs with full snapshots on both sides and three A/B pairs with references enabled only on the candidate side. The first and third pairs run baseline first. The second reverses that order. Pairs can run concurrently. The initial prompt is identical within each pair. Later histories depend on the model's actions. A/A differences show how much outcomes can vary even without an intervention.

Each new snapshot retains changed files in full. For identical content at the same path, a reference points directly to a retained copy. A read can request the full contents again. The original history stays available to the model. The reference count measures substitutions in newly added snapshots. Character differences are diagnostic and are never used as token counts.

The main comparison uses the sum of reported input and output tokens, including unsuccessful attempts. The double-pass column restricts the calculation to pairs where both arms solved the task. A missing double-pass result means the sample cannot establish savings at equal success. Costs include unsuccessful attempts. A zero solve count leaves cost per solve undefined.

This is one repeated JavaScript fixture with full snapshots at each step. Other agents may already send only changes. Results do not estimate savings across repositories, native CLIs or the separate 20-task study. No default behavior changes.

## Reproduce

From a source checkout with Node 24, regenerate the table and figure without credentials.

```sh
D=docs/evidence/2026-12-14/context
node scripts/context-report.mjs "$D/runs" > "$D/results.md"
node scripts/context-chart.mjs < "$D/results.md" > "$D/context.svg"
```

To check the compressor, install the optional guest runtime separately.

```sh
npm ci --ignore-scripts
npm run build
npm install --prefix node_modules/.study-js --ignore-scripts quickjs-emscripten@0.31.0
node --test scripts/context-test.mjs
```

A new pair costs money and requires OPENROUTER_API_KEY in the environment. Use a fresh path for each run. The runner accepts haiku, gemini, kimi or minimax, mode aa or ab, and rounds 1 through 3. Example command for one paid pair follows.

```sh
node scripts/context-pilot.mjs agentic haiku ab 1 haiku-ab-1.json
```

The API request uses low reasoning effort and a 3,500 token output limit. Only the Haiku route pins the provider. The report separates actual providers and excludes mixed-provider pairs. The public logs contain counters, timing, hashes and verifier outcomes. Source responses and credentials stay out of the evidence.

## Protocol failures and follow-up

The A/B action logs show why token counts alone can mislead. The runner rejected 21 of 31 actions from Haiku, 31 of 36 from Kimi and 36 of 36 from MiniMax. Gemini submitted 18 valid writes in 18 calls. An invalid action means the response did not satisfy the runner's read or write contract. The retained hashes cannot distinguish all causes. No model read files again in the A/B pairs.

We then ran a separate diagnostic on the same fixture. The runner assigns each helper in order, requests the full source directly and runs the verifier after each of three responses. The final score determines success. This removes the JSON action contract, discretionary file selection and repair turns together. It cannot establish which change mattered. The A/A and A/B comparison within this protocol still changes only exact file reuse.

![Fixed sequence of three edits, including A/A variation](sequence.svg)

[Fixed-sequence results](sequence.md) · [Separate measurements](sequence/) · [Runner](../../../../scripts/context-sequence.mjs)

To regenerate the second report, run the following from the repository root.

```sh
D=docs/evidence/2026-12-14/context
node scripts/context-report.mjs "$D/sequence" > "$D/sequence.md"
node scripts/context-chart.mjs < "$D/sequence.md" > "$D/sequence.svg"
```

For a new paid pair use the same arguments with scripts/context-sequence.mjs and a separate output directory. Keep the two protocols separate. The fixed sequence tests coding under a prescribed plan. It does not measure autonomous planning.
