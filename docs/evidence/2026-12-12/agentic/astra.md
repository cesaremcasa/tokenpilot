# GPT-6.3 Astra · native Codex paired coding tasks

December 12–13, 2026 (New York) · Codex 0.177.3 · [benchmark runner](../../../../scripts/benchmark-codex.mjs)

![Raw token totals per matched pair](../../../assets/astra-coding.svg)

The baseline uses TokenPilot in `observe` mode with no optimization. The candidate uses the verified `codex-balanced-v18` treatment. Both use the same wrapper, CLI and prompt in separate clean worktrees. Each series starts with treatment and reverses order each pair. Totals add new input, cached input and output once. These measurements use Codex directly. OpenRouter returned HTTP 403 for the [separate API route](../../../PROVIDERS.md). No dollar amount was inferred for Codex.

## Evidence

Task | Matched pairs | Observe | v18 | Token reduction | Pairs using fewer tokens
---|---:|---:|---:|---:|---:
[Node parser](node-range-decimal.json) | 4 | 317,109 | 250,814 | 20.91% | 3/4
[Dashboard](dashboard-agentic.json) | 3 | 249,963 | 257,747 | -3.11% | 0/3

Only matched pairs contribute. Repetition on the same task measures variability. It does not add new projects. The chart and table include earlier matched pairs even when the next attempt stopped. Fresh series restart with treatment first, so arm order can be unbalanced. Passing both verification commands checks a limited set of behaviors. No generated diff is published.

## Reproduction

Follow the [native runner setup](../../../BENCHMARKING.md) and [QuickJS installation](../coding/README.md#reproduction). Use the runner in this checkout and supply the task repository separately. For each task use `--model gpt-6.3-astra --task-kind benchmark --pairs 3`. Supply the exact task below as the prompt file, without a trailing newline. Checks run from the agent checkout. Replace ROOT with the absolute path to this study checkout in the JSON.

### Node version parser

Use `--task-id node-range-decimal` with [TokenPilot at 6f117d0](https://github.com/cesaremcasa/tokenpilot/tree/6f117d0248050992e6e6f204acc3b7a3f396f85f). The [verifier](../../../../scripts/check-node-range.mjs) checks file scope and 28 version strings.

> In src/node-support.ts only, fix isSupportedNodeVersion so major and minor have to be nonempty ASCII decimal digit strings after removing one optional leading lowercase v. Reject signed, exponent, hexadecimal, whitespace and empty components. Preserve the existing supported ranges, allow leading zeros and ignore patch and later components. Keep the exported API. Do not change any other files or install dependencies. Verify with available local tools.

```json
[["git","diff","--check"],["node","ROOT/scripts/check-node-range.mjs"]]
```

### Three-file dashboard

Use `--task-id dashboard-agentic`. For the task repository, commit just the dashboard fixture to a fresh local Git repository. Its recorded commit ID refers to that local snapshot. To materialize identical file contents, run from the study checkout with a new destination directory. The [verifier](../../../../scripts/check-agentic.mjs) checks all three editable paths and 22 cases through the fixed entry point.

```sh
node --input-type=module - /path/to/new-dashboard <<'JS'
import { fixtures } from "./scripts/agentic-fixture.mjs";
import fs from "node:fs";
import path from "node:path";
const root = process.argv[2];
fs.mkdirSync(root);
for (const [file, value] of Object.entries(fixtures.find(f => f.id === "agentic").files)) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.writeFileSync(target, value, {flag: "wx"});
}
JS
```

> Fix the TokenPilot dashboard so it reports cache reuse for the correct provider run. Read docs/measurement.md and trace the pipeline from src/dashboard.js. Edit the three helpers under src while keeping their function names and argument/result contracts. Keep the dashboard entrypoint unchanged. Use only standard JavaScript. Work directly in this checkout. No extra files or dependencies. Verify your implementation locally.

```json
[["git","diff","--check"],["node","ROOT/scripts/check-agentic.mjs"]]
```

## Exclusions

The first four Node setup attempts had an unavailable executable, two unverified treatments and a failed check respectively. The explicit stdin selector was fixed and the execution host restored before collecting matched pairs. A separate direct CLI diagnostic outside the runner recorded 44,052 input tokens including 38,784 cached and 177 output including 7 reasoning. It has no comparison arm. The next Node series stopped on its second pair and the first dashboard series stopped on its first arm, both with exit code 1 and no correlated counters. The JSON arrays retain runner attempts in order. Missing counters are unknown.
