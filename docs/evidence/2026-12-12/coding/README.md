# Coding study • December 12, 2026

We asked models to reimplement three functions from TokenPilot in JavaScript. Each comparison kept the model, route, task set and checks fixed. The first series ran twice per model on Claude Haiku 5.5, Claude Sonnet 5.5, DeepSeek V4.1 Flash and Qwen4 35B A3B. Sonnet was added after early missing responses. Arm order reversed on the second run. This is a small exploratory exercise on public functions that models may have seen before.

## First series

A pair counts only when both implementations passed all 88 checks, with consistent usage and the same actual model and provider. The percentage compares summed tokens or reported USD on that subset only. A regression counts a fully passing baseline followed by a failing candidate in the comparison, regardless of execution order. Unavailable responses are separate.

Strategy | Matched / attempted | Baseline → candidate tokens | Token reduction | Cost reduction | Quality regressions
---|---:|---:|---:|---:|---:
Context selection | 3/8 | 20,121 → 10,520 | 47.72% | 26.33% | 0
Shorter instructions | 4/8 | 11,955 → 10,483 | 12.31% | 3.31% | 0
Batching | 3/8 | 12,244 → 8,431 | 31.14% | 34.75% | 2
Read reuse | 2/8 | 9,567 → 6,504 | 32.02% | 14.55% | 1
Reasoning effort | 3/8 | 7,030 → 6,761 | 3.83% | 6.53% | 1

Only the two Claude models yielded matched pairs in this series. Sonnet passed both arms in all ten comparisons. The sample is too small for formal equivalence. Filtering on successful pairs can overstate the benefit of a setting that often fails.

## Follow-up on DeepSeek and Qwen

After observing missing results, we requested `none` reasoning in both arms of the first four strategies. The effort comparison changed from medium versus low to low versus none. The API request records the setting requested. These runs have separate `calibrated-` labels. This is an exploratory model-specific adjustment, not a production controller.

Strategy | Matched / attempted | Baseline → candidate tokens | Token reduction | Cost reduction | Quality regressions
---|---:|---:|---:|---:|---:
Context selection | 2/4 | 7,551 → 3,973 | 47.38% | 11.93% | 0
Shorter instructions | 1/4 | 1,451 → 1,201 | 17.23% | 10.53% | 2
Batching | 1/4 | 2,191 → 1,440 | 34.28% | 43.21% | 1
Read reuse | 1/4 | 2,907 → 1,866 | 35.81% | 13.95% | 0
Reasoning effort | 1/4 | 3,035 → 1,349 | 55.55% | 70.51% | 0

## What was measured

* Context selection compares all of `src/types.ts` with its prefix before RunRecord. Read reuse compares three actual local file reads with one. Each read adds the same first 1,800 characters to the prompt. This measures a fixed retrieval policy including duplicate context, not autonomous tool choice.
* Instruction compression uses two written specifications. Batching compares three self-contained answers with one response that may share helper functions. No automatic retries or repairs contribute to a paired result.
* The [task suite](../../../../scripts/coding-tasks.mjs) covers 27 Node version cases, 42 pricing validation cases and 19 profile updates including three invalid inputs. Return values, mutation, selected reference identities and error messages are checked in a QuickJS WebAssembly guest. Throwing cases check the error message only. The suite does not cover every nested reference identity. The reference implementations passed all checks. No generated code was committed. Hashes identify answers but cannot replay them.
* Across 120 arms, 61 passed, 28 failed checks and 31 were unavailable. Only 20 of 60 pairs qualified. All 20 used fewer tokens. Seven pairs had quality regressions. No strategy is enabled in the native launcher by this study.
* 138 API attempts produced 108 sets of counters including one incomplete answer. The other 30 attempts have no usable counters. The initial client discarded unverified responses without preserving their reason. The follow-up client retains consistent numeric usage even when a response is incomplete. Missing charges cannot be allocated to models.
* Recorded usage totals 265,100 tokens and USD 0.406524568. The key usage delta was USD 0.438669944. The USD 0.032145376 difference is unallocated. The API key counter covers the whole interval and can update asynchronously. Neither total is used to impute missing per-call costs.

## Reproduction

[Full audit by strategy and model](AUDIT.md). Recompute offline from the project root with Python 3.9+.

```sh
python3 scripts/audit-coding.py docs/evidence/2026-12-12/coding/*.json
```

A paid replay requires a clean public checkout and a privately supplied OPENROUTER_API_KEY. The optional guest dependency is isolated from the shipped CLI. The runner uses up to 3,000 output tokens per call and a USD 1 guard per process based on reported costs. An incomplete call can still incur a charge. Use a provider-side limit as well.

```sh
npm ci --ignore-scripts
npm run build
npm install --prefix node_modules/.study-js --ignore-scripts quickjs-emscripten@0.31.0
node scripts/coding-study.mjs anthropic/claude-sonnet-5.5 run-1.jsonl 1
node scripts/coding-study.mjs anthropic/claude-sonnet-5.5 run-2.jsonl 2
node scripts/coding-study.mjs deepseek/deepseek-v4.1-flash follow-up.jsonl 1 calibrated
```

Each original JSONL log was wrapped in a JSON array for the archive. No API key, generated implementation, raw reply or personal prompt is included. A fresh run can differ in model behavior, pricing, caching and route availability.
