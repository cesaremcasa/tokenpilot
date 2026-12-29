# Measurement methodology

The default report shows session cache reuse, not reduction caused by TokenPilot. Paired-task results report the observed change in verified input plus output, including cached input, after equivalent task checks. A single pair is not a statistical or universal guarantee. The technical cohort label `validated-reduction` requires formal quality-equivalence evidence; it is separate from an observed paired-task reduction. Provider caches remain provider-side, and token usage is distinct from billing.

## Categories

TokenPilot keeps these fields distinct:

- `input new`: non-cached input;
- `cache read`: previously cached input reused by the provider;
- `cache created`: input written into cache when the provider publishes it;
- `output`: generated output tokens;
- `reasoning`: reasoning tokens when separately published;
- `provider-reported total`: accepted only when its cache semantics are known; and
- latency, retries, compactions, and task outcome.

Token pressure is:

```text
input new + cache created + output + separately counted reasoning
```

Cache reads are excluded from token pressure because they represent reuse, but they remain part of the complete cache-aware total. Codex and Grok output includes reasoning; those providers add no separate reasoning term. Missing required categories leave category-based calculations unavailable.

## Complete comparison total

The comparison total is chosen in this order:

1. a provider-reported total whose semantics are verified to include cache reads; otherwise
2. `input new + cache read + cache created + output + separately counted reasoning` when every required category is available.

A provider total is never mixed with category totals inside one comparison.

Grok External OTEL publishes `input` as full input including its `cache_read` component. TokenPilot subtracts cache reads before storing new input. Reports apply the same normalization to legacy `grok-otlp-metrics-v1` rows without rewriting the local audit history.

Explicit `codex exec --json` sessions use the documented `turn.completed.usage` fields: complete total is `input_tokens + output_tokens`, cached input is included in input, and new input is `input_tokens - cached_input_tokens` when both fields are available. Missing optional fields remain unavailable. This verified total can be compared without inventing category values.

Codex and Grok reports retain `reasoning` as a separate detail counter while treating it as included in `output` for total, token-pressure, and API-equivalent calculations. It is not added a second time.

## Experimental OpenRouter API measurements

The December 12, 2026 study used OpenRouter response counters and per-response USD on fictional maintenance tickets. Complete tokens include prompt and completion tokens. Cached input and reasoning are subsets of those counters. Only complete matched pairs enter comparisons. HTTP rejections have no measured token or cost values. The key usage endpoint is a separate accounting source and is reported independently. [OpenRouter study evidence and audit commands](evidence/2026-12-12/README.md)

- **Prompt shortening.** The matrix covered 78 matched pairs across 13 of 18 attempted model routes. All 156 label responses passed. Pooled totals went from 28,442 to 27,028 tokens and from USD 0.05348459522 to USD 0.05268166604. Fourteen pairs used more tokens and 21 cost more. The separate pilot contained 12 matched pairs and is excluded from these matrix totals.
- **Batching three queued tickets.** The study compared three separate calls against one batch for each of 78 matched queues across 13 model routes. All 312 responses passed the expected-label checks. Pooled totals went from 85,534 to 33,309 tokens (61.058% lower) and from USD 0.15963991480 to USD 0.07119310566 (55.404% lower). Every queue used fewer tokens and five cost more. The median paired decreases were 55.04% in tokens and 47.82% in USD. MiniMax M4's pooled batch cost rose despite lower token use.

The pooled percentages weight higher-volume or more expensive calls more heavily. The matrix repeats three ticket tasks and the batch study permutes those same tickets. Queue wait time is outside the batch measurement. The scope is API ticket classification with known labels. Coding experiments use a separate five-strategy protocol and evidence record. [OpenRouter coding study](evidence/2026-12-12/coding/README.md)

## Cache-shift detector

A decrease in new input is not automatically a reduction. If cache reads rise in the opposite direction by at least half the magnitude of the new-input decrease and the complete total changes by less than 2%, TokenPilot labels the result `cache-shift`.

`cache-shift`, `limited`, and `incomparable` states never publish a reduction percentage, avoided tokens, or avoided USD.

## Comparison states

| State | Meaning | Numeric claim |
| --- | --- | --- |
| `limited` | Correlated complete counters are unavailable. | No reduction estimate. |
| `incomparable` | Provider, task, policy, basis, price snapshot, model, CLI version, or reasoning effort does not match. | No reduction estimate. |
| `cache-shift` | New input moved into cache while the complete total stayed effectively flat. | No reduction estimate. |
| `preliminary-signal` | Comparable direction exists, but validation requirements are incomplete. | Observed metrics may be shown, never called a reduction; economy fields stay suppressed and the concise scoreboard shows measured use instead. |
| `validated-reduction` | Complete matched cohort satisfies every validation rule and avoided tokens are positive. | May report reduction and avoided tokens. |

## Validation requirements

An increase fails reduction acceptance and is explicitly reported as a rejected policy. Keep its measured counters and investigate before retesting. Controlled repeat evaluations must declare their task, sequence and quality checks before execution; every increased-use pair remains a failure, even if another pair improves.

A reduction is validated only when all of the following are true:

- same provider;
- known task type, excluding `unknown` and `benchmark`;
- same versioned treatment policy;
- same complete-total basis;
- same price snapshot, including no-price as a distinct snapshot;
- same recorded model, CLI version, and reasoning effort;
- neither arm includes an incomplete session;
- at least three measured baselines and three measured treatments;
- positive avoided tokens and positive median reduction;
- cache-shift detector is false; and
- formal quality evidence; the observed outcome safeguard below is not sufficient on its own.

Providers are never summed. Benchmarks are retained as compatibility evidence but excluded from real-work validation.

The concise scoreboard labels a `cache-shift` directly as `sem redução comprovada`; it never prints a percentage or reduction headline for that state.

## Observed quality safeguard

The report records a conservative, content-free observation over the closed outcome enum `completed`, `rework`, or `abandoned`. `observed-not-degraded` means only that treatment completion was no lower and treatment rework/abandonment were no higher in this sample; it is not statistical equivalence, non-inferiority, or formal quality evidence. `unknown` outcomes or degraded observations fail open to a preliminary signal. This PR has no formal quality test, confidence interval, margin, or power analysis, so no observed outcome gate can authorize `validated-reduction`; economy fields remain suppressed until formal evidence exists.

Outcome labels are local, user-supplied classifications and can be misclassified or gamed. Do not relabel a weak result as `completed` to unlock a claim; retain `unknown` when the outcome is not independently clear and review any future quality evidence outside this content-free telemetry path.

## Median and cohort totals

The measured percentage compares the median complete total per session. Cohort avoided tokens use the baseline median multiplied by the number of treatment sessions, minus the recorded treatment total. These percentages can differ and are both labeled. Preliminary percentages are directional variations, not validated reductions or economy claims.

Latency uses the baseline and treatment median session durations. A faster result does not prove equal task quality; task outcome, retries, rework, and abandonment remain separate evidence.

## Optional API-equivalent USD

The native session report does not fetch prices or guess the model. A user may manually create and select a versioned pricing profile. The complete rate snapshot is attached at session start so historical calculations remain reproducible.

USD appears only when every published category has a compatible selected rate. Cache reads use the cached-input rate, cache creation uses its own rate, and separately counted reasoning is priced only when explicitly configured. Codex/Grok reasoning is already within output and is not charged twice. A provider total without categories receives no conversion.

All currency output is labeled **API-equivalent USD, not a provider bill**. Subscription use is never represented as money actually saved.

## Audit trail

`tokenpilot sessions` and the detailed report expose opaque run IDs, timestamps, provider, mode, policy, task category/outcome, measurement state, total basis, price snapshot, and closed unavailability reason. They do not expose content or provider account identity.

The concise report selects the inherited current run, or the latest session in the requested window. It reports cache-hit input divided by verified total input, plus the complementary uncached percentage. Output is excluded and cache writes are not cache hits. Missing or conflicting telemetry produces no percentage; historical A/B results never replace it. Counters and experiment history remain available in technical JSON. Use:

```sh
tokenpilot report
tokenpilot report --provider claude
tokenpilot report --view detail
tokenpilot report --view diagnostics
```
