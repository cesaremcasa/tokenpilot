# TokenPilot engineering guide

[Back to the product page](README.md) · [Architecture](docs/ARCHITECTURE.md) · [Measurement](docs/MEASUREMENT.md) · [Model matrix](docs/PROVIDERS.md) · [Benchmark protocol](docs/BENCHMARKING.md)

## From a command to a measured session

1. **Launch.** The [launcher](src/launcher.ts) resolves the original CLI. Authentication, help and bypass commands go directly to that executable. The provider keeps its own credentials and network connection.
2. **Select a policy.** The [policy code](src/optimization.ts) checks the installed version and available flags. When the complete policy is supported it adds session-scoped options. Otherwise the provider runs unchanged. In balanced mode each provider alternates between observation and treatment after a random first assignment.
3. **Count.** The [collector](src/collector.ts) associates supported numeric usage with a session. The [local database](src/database.ts) stores the counters. The [report](src/report.ts) separates reused input from uncached input. A cache hit still contributes to total input tokens.
4. **Compare.** For a matched task, sum input and output in each arm. Divide the difference by baseline tokens. Check the same acceptance criteria on both solutions. For API cost per solve, divide all valid attempt costs, including failures, by the number of successful solutions. With no successes the ratio is undefined.

**Worked example.** In three Requests comparisons, observation used 242,788 tokens and v18 used 189,760. The difference of 53,028 divided by 242,788 gives 21.84%. The token counts alone cannot establish a dollar saving. Cached input, fresh input and output can carry different rates.

## Where the experiments run

The installed CLI operates locally. Research scripts make separate API calls. The [JavaScript pilot](docs/evidence/2026-12-14/context/) retains the first copy of a file, replaces unchanged copies with references and sends changes in full. The [repository pilot](docs/evidence/2026-12-14/transfer/) checks whether exact repeats also occur when an agent chooses its own shell commands in a disposable sandbox. A [local benchmark](docs/evidence/2026-12-15/local/README.md) repeats focused inspection on disposable copies of Click, Requests and Flask without Modal.

[New study · Adaptive guidance on 20 tasks](#adaptive-guidance-on-20-tasks) · [Local repositories](#local-copies-of-click-requests-and-flask) · [Task results and controls](docs/evidence/2026-12-14/README.md)

**How stable are the savings?** Removing one task at a time can turn the observed token savings into an increase for both models. [See the sensitivity chart and cost per solved task](#cost-per-solved-task) · [Next experiments](docs/RESEARCH_PLAN.md)

[![CI](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml/badge.svg)](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40cesaremcasa%2Ftokenpilot.svg)](https://www.npmjs.com/package/@cesaremcasa/tokenpilot)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js 22.13+ or 23.4+](https://img.shields.io/badge/Node.js-22.13%2B_or_23.4%2B-339933.svg)](https://nodejs.org/)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey.svg)](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/INSTALLATION.md)

Local token measurement and efficiency treatments for AI coding command-line tools. TokenPilot wraps provider CLIs already installed on your machine; it does not proxy traffic or store prompts, responses, source code, or credentials.

**Read the charts by task.** The first compares native CLI sessions, including OpenAI via Codex. The second tests preloading context on a four-file coding exercise through OpenRouter. The third covers ticket batching and two native coding tasks. Positive reduction means fewer tokens. Negative values mean more.

**Ledger repair across 19 models.** In 32 of 38 attempted pairs, both solutions passed all 36 checks. Across those pairs, preloading cut calls from 66 to 34, tokens from 142,455 to 127,581 (10.44%) and reported cost by 4.59%. Eleven models used fewer tokens and five used more. This experimental strategy is separate from the installed CLI. [See every round and exclusion](docs/evidence/2026-12-13/cross/RESULTS.md).

<!-- tokenpilot-overview:start -->
[![Native models. OpenAI via Codex and xAI via Grok, with historical task-specific pairs kept separate from OpenRouter. No ChatGPT web.](docs/assets/native-models.svg)](docs/assets/native-models.svg)

[![Ledger models. 19 models attempted via OpenRouter, including Kimi and Gemini, across 2 rounds of four-file JS ledger repair. Only both 36/36 passing counts. Experimental context policy, not an installed product.](docs/assets/ledger-models.svg)](docs/assets/ledger-models.svg)

[ledger results](docs/evidence/2026-12-13/cross/RESULTS.md) · [ledger README](docs/evidence/2026-12-13/cross/README.md)

[![TokenPilot measured token reductions: 13 OpenRouter ticket models and native GPT-6.3 Astra Click and Requests results](docs/assets/provider-overview.svg)](docs/assets/provider-overview.svg)

Ticket classification and native coding use separate metrics and are never combined.

[native Codex table](#openai-codex--agentic-coding) · [OpenRouter ticket table](#token-reduction-by-provider-and-model) · [agentic table](#agentic-coding) · [native project evidence](docs/evidence/2026-12-13/README.md) · [ticket evidence](docs/evidence/2026-12-12/README.md) · [agentic evidence](docs/evidence/2026-12-12/agentic/README.md)
<!-- tokenpilot-overview:end -->

**Adaptive policy follow-up.** Four of seven selected model routes repeated both token and cost savings. Six pairs passed all checks on both sides, using 9.45% fewer tokens and costing 4.34% less in aggregate. One attempt was incomplete. [Read the offline selection rule and all seven fresh trials](docs/evidence/2026-12-13/adaptive/README.md). This stays experimental.

## Install and run

[GitHub v0.5.7](https://github.com/cesaremcasa/tokenpilot/releases/tag/v0.5.7) and npm shipped identical archives in the [December 13 release check](docs/evidence/2026-12-13/releases.json). The new Astra selector handling and research scripts below are source changes awaiting release.

Requires macOS or Linux with zsh or bash, Node.js 22.13.0+ in the 22.x line or 23.4.0 and later, npm, and at least one supported provider CLI already installed and authenticated. You do not need all four providers. Native Windows and PowerShell are not supported.

```sh
npm install -g @cesaremcasa/tokenpilot@0.5.7
tokenpilot install
tokenpilot doctor
```

Open a new terminal after installation so the launchers are first on `PATH`.

```sh
codex --model gpt-5.5
tokenpilot report --provider codex

# Run the original provider directly, without TokenPilot measurement or treatment.
TOKENPILOT_BYPASS=1 codex
```

See [installation, upgrades, and removal](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/INSTALLATION.md) and [troubleshooting](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/TROUBLESHOOTING.md).

## What it does

TokenPilot reports provider-published numeric usage and applies version-gated treatments where supported. If a capability is missing or setup fails, it starts the original CLI unchanged. A missing provider does not block the others. Claude Code, Codex, and Grok Build have supported measurement or treatment paths; Kimi Code CLI currently passes through without treatment or reduction claims.

The default report shows current-session cache reuse and uncached input, for example `Cache reuse: X% · Uncached input: Y%`. These percentages describe that session's input counters; they do not measure total-token savings or prove that TokenPilot caused a reduction. See the [measurement methodology](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/MEASUREMENT.md).

### What the default `reduce` mode changes

`reduce` is the default mode. When the installed provider CLI advertises the required options, TokenPilot adds session-scoped arguments to that launch only. Otherwise the launch runs without a treatment.

| Provider | Arguments added in `reduce` (see [`src/optimization.ts`](https://github.com/cesaremcasa/tokenpilot/blob/main/src/optimization.ts)) |
| --- | --- |
| Claude Code | `--effort low` and `--append-system-prompt` with a fixed token-efficiency instruction |
| Codex | Only when the launch has an explicit `--model`. Always `model_reasoning_effort="low"` and fixed `developer_instructions`. Catalogued models also get a 2,000-token skills budget and either 16k auto-compaction or, for `gpt-5.5`, `model_verbosity="low"`, no reasoning summary and Code Mode on Codex 0.160.1. Other models get low verbosity, no reasoning summary and 32k auto-compaction |
| Grok Build | Low reasoning effort, `--verbatim` and `--rules` with a fixed token-efficiency instruction |
| Kimi Code CLI | Nothing; runs unchanged |

Lower reasoning effort, lower verbosity and earlier compaction can change answer quality and behaviour. Use `observe` if you want measurement without these changes.

| Mode | Behaviour |
| --- | --- |
| `reduce` (default) | Measure and apply the treatment above |
| `observe` | Measure only; no arguments are added |
| `balanced` | Measure and alternate per provider between `observe` and the `reduce` treatment (first choice random), for local A/B comparison |
| `deep` | Measure only; currently adds no arguments, like `observe`, but is not used as a comparison baseline |
| `off` | No measurement and no treatment |

Switch with `tokenpilot mode <reduce|observe|balanced|deep|off>`.

The capture below shows actual version/help stdout in a browser viewer; it is not a token-savings measurement.

![Actual CLI version and help output capture](https://raw.githubusercontent.com/cesaremcasa/tokenpilot/main/docs/assets/cli-smoke.png)

## OpenAI Codex • agentic coding

We asked GPT-6.3 Astra to implement features in two upstream Python projects, document them and add regression tests. Each comparison starts from the same commit. Observe measures Codex with no optimization. TokenPilot v18 applies its native policy. Each row sums input (including cached input) and output across matched pairs for **one task**. Negative reduction means higher usage.

<!-- native-models -->
Provider | Model | Task | Pairs | Observe → v18 | Reduction | Pairs using fewer tokens
---|---|---|---:|---:|---:|---:
OpenAI Codex | `gpt-6.3-astra` | Click 8.2.1 | 3 | 253,299 → 207,359 | 18.14% | 2/3
OpenAI Codex | `gpt-6.3-astra` | Requests 2.32.5 | 3 | 242,788 → 189,760 | 21.84% | 3/3
OpenAI Codex | `gpt-6.3-astra` | Node version parser | 4 | 317,109 → 250,814 | 20.91% | 3/4
OpenAI Codex | `gpt-6.3-astra` | Three-file dashboard | 3 | 249,963 → 257,747 | -3.11% | 0/3
OpenAI Codex | `gpt-6.2-astra` | UTF-8 regression test | 1 | 118,608 → 72,049 | 39.25% | 1/1
<!-- /native-models -->

Across the two upstream projects, **5 of 6 pairs used fewer tokens**. The third Click pair used 802 more. Excluding cached input, new input plus output fell 44.87% on Click and 6.78% on Requests. Both arms met the same acceptance and regression checks. A parallel Click replay had pager failures that cleared in serial runs. These are task-specific token measurements, with no dollar estimate.

![GPT-6.3 Astra token usage before and after on Click and Requests](docs/assets/astra-projects.svg)

[Project results and exclusions](docs/evidence/2026-12-13/README.md) · [Test protocols](scripts/large-projects/verify.py) · [Earlier GPT-6.2 Astra single pair](docs/evidence/2026-12-08/codex-gpt-6.2-astra-coding-task.json)

### Earlier GPT-6.3 Astra comparisons

In a source checkout, `codex exec --model gpt-6.3-astra --json -` now accepts stdin with the explicit model recognized for treatment. This change is unreleased. We compared measurement only with TokenPilot v18 on the same tasks. **All three dashboard pairs used more tokens with v18** (249,963 → 257,747 overall, up 3.11%). The Node parser used 20.91% fewer tokens across four pairs (317,109 → 250,814). One pair saved 46,573 tokens, so the pooled result is sensitive to individual runs. [Inspect every attempt, check and total](docs/evidence/2026-12-12/agentic/astra.md).

![Individual native Codex comparisons including increases](docs/assets/astra-coding.svg)

## OpenRouter research • December 2026

The optional research scripts run from a source checkout. Native CLI sessions stay with their original provider. The [model matrix](docs/PROVIDERS.md) lists 18 attempted API routes, 13 completed ticket benchmarks and the five unavailable routes.

### Agentic coding

#### Reusing unchanged files across turns

**Gemini 4 Neon used 22.24% fewer tokens in the action loop and 21.66% fewer in the fixed sequence.** It passed all 22 checks in all three repetitions on each side of both comparisons. This is one JavaScript repair task repeated under two protocols. The research scripts leave the CLI unchanged.

| Model | Action loop reduction | Solves | Fixed sequence reduction | Solves | Fixed sequence USD per solve |
|---|---:|---:|---:|---:|---:|
| Haiku 5.5 | 59.64% | 0 → 2 | 29.28% | 3 → 3 | $0.002120 → $0.001563 |
| Gemini 4 Neon | 22.24% | 3 → 3 | 21.66% | 3 → 3 | $0.059064 → $0.054776 |
| Kimi K3.1 Pro | 39.89% | 0 → 0 | 25.58% | 3 → 3 | $0.008518 → $0.008530 |
| MiniMax M4 | 39.33% | 0 → 0 | 23.85% | 3 → 2 | $0.007273 → $0.009878 |

Reductions include failed attempts. In the action loop only Gemini had pairs where both sides passed. Many replies failed the action format. In the fixed sequence the runner requested each file directly. Kimi's cost per solve increased slightly and MiniMax lost a pass. Both charts include A/A controls with no change to either side.

**Action loop** · The model chooses the next edit.

![Action loop token differences including failed attempts and pass counts](docs/evidence/2026-12-14/context/context.svg)

**Fixed sequence** · The runner assigns three edits in order.

![Fixed sequence token differences and pass counts](docs/evidence/2026-12-14/context/sequence.svg)

[Study design and logs](docs/evidence/2026-12-14/context/) · [Action loop totals](docs/evidence/2026-12-14/context/results.md) · [Fixed sequence totals](docs/evidence/2026-12-14/context/sequence.md)

#### Adaptive guidance on 20 tasks

**Haiku passed one more task with adaptive guidance. Sonnet passed one fewer.** We tested two Anthropic models via OpenRouter on the same 12 SWE-Bench Pro V2 and eight Terminal-Bench 2.0 tasks. Each model had 18 valid comparisons. Regex Chess produced no agent grades and the unchanged SQL control timed out.

![Verifier outcomes for both models, including failures and exclusions](docs/evidence/2026-12-14/quality.svg)

| Model | Baseline → adaptive passes | Both passed | Tokens on double passes | Reduction | Reduction when active |
|---|---:|---:|---:|---:|---:|
| Sonnet 5.5 | 17 → 16 | 16 | 188,523 → 167,844 | 10.97% | 1.63% (8 pairs) |
| Haiku 5.5 | 15 → 16 | 15 | 572,958 → 560,572 | 2.16% | 2.16% (15 pairs) |

An asterisk marks a run where the policy stayed off. Sonnet's largest drop (80.08%) and its Vim regression both occurred without intervention. The aggregate therefore overstates what we can attribute to the guidance. Neither policy is enabled by default.

![Per-task token reductions and increases for Sonnet and Haiku](docs/evidence/2026-12-14/outcomes.svg)

[Methods and exclusions](docs/evidence/2026-12-14/README.md) · [Pair ledger](docs/evidence/2026-12-14/pairs.csv) · [Experimental policy and verification](scripts/study20/README.md)

#### Cost per solved task

We counted the cost of every attempt in the 18 valid comparisons per model, including failed solutions. We then divided each arm's inference cost by its number of passes. Sandbox charges are separate.

| Model | Baseline USD per pass | Adaptive USD per pass | Cost reduction | Passes |
|---|---:|---:|---:|---:|
| Haiku 5.5 | $0.005585 | $0.005062 | 9.35% | 15 → 16 |
| Sonnet 5.5 | $0.033434 | $0.032577 | 2.56% | 17 → 16 |

Sonnet solved one fewer task, so its lower cost per pass does not meet the quality goal. The chart below uses a narrower sample to test sensitivity to individual tasks. It covers only pairs that passed twice and activated guidance.

![Omitting any one activated double pass puts Sonnet between −4.49% and +6.84% reduction and Haiku between −6.74% and +10.46%](docs/evidence/2026-12-14/sensitivity.svg)

These ranges measure the influence of individual tasks. They are not confidence intervals. [Calculations and limitations](docs/evidence/2026-12-14/README.md#cost-and-sensitivity)

#### Repository pilots on Modal

**Focused inspection.** One pair per model on four SWE-Bench Pro tasks. The Open Library Haiku pair passed on both sides and used 51,778 → 22,591 tokens (56.37% fewer) and $0.0064066 → $0.0032371 (49.47% less). Five pairs were excluded and both qutebrowser pairs failed. [Evidence](docs/evidence/2026-12-14/focused-inspection/README.md)

**Reversible retention.** Older tool output can be replaced by a reference and restored. No pair with the intervention active passed on both sides. [Evidence](docs/evidence/2026-12-14/retention/README.md)

**Repeated output lines.** Three pairs passed on both sides. The Open Library Gemini pair was excluded. The study records no measured token reduction attributable to the intervention. [Evidence](docs/evidence/2026-12-14/line-reuse/README.md)

#### Local copies of Click, Requests and Flask

Claude Haiku 5.5, through OpenRouter with Anthropic selected, edited disposable local copies of Click, Requests and Flask. Each task has two pairs. The candidate was told to find relevant files, avoid repeated reads, preserve requirements and run tests. Neither arm uses the experimental output-removal policy. No oracle was run. The runs did not use Modal.

Four pairs passed on both sides: 324,341 → 305,720 tokens (**5.74%** fewer) and $0.0409837 → $0.0405940 (**0.95%** less). That pool includes Flask round 2 (82,153 → 53,292 tokens and $0.0102433 → $0.0074232). The three Click and Requests pairs that passed on both sides used 242,188 → 252,428 tokens (**4.23%** more) and $0.0307404 → $0.0331708 (**7.91%** more). The pooled reductions depend on Flask round 2. Click round 1 and Flask round 1 each failed one arm and stay out of the pool. The published Click round 1 candidate grade is FAIL with `failure_kind` `test_failure_or_scope` and one pytest failure. The published Flask round 1 baseline grade is FAIL with reason `scope_mismatch`.

The chart's horizontal axis is a signed percentage, (baseline − candidate) / baseline, from −40% to +70%. Positive means the candidate used fewer tokens.

[Tasks, grades and per-call usage](docs/evidence/2026-12-15/local/README.md)

#### Earlier fixed-guidance pilots

**Four Harbor pilots with Claude Sonnet 5.5.** Both arms passed all four task verifiers in the revised run. Across the three pairs with valid controls, TokenPilot v13 guidance reduced total tokens from 57,460 to 40,055 (**30.29%**). Navidrome accounted for the entire net saving. Usage rose on both smaller tasks.

![Paired token totals and verifier outcomes for four Sonnet 5.5 tasks](docs/assets/harbor-pilots.svg)

| Task | Baseline | With guidance | Token reduction | Checks passed per arm |
|---|---:|---:|---:|---:|
| Async cancellation | 2,828 | 3,329 | −17.72% | 6/6 |
| Cython build | 78,623 | 36,711 | 53.31% (excluded) | 11/11 |
| OpenLibrary | 8,153 | 9,997 | −22.62% | 20/20 |
| Navidrome | 46,479 | 26,729 | 42.49% | 1/1 |

One revised pair per task. Cython's reference solution failed the same test twice. Its observed difference is excluded from the aggregate. [Protocol, controls, initial errors and per-call data](docs/evidence/2026-12-13/harbor/README.md)

#### Smaller JavaScript projects

In two small JavaScript projects, the agent could read files, edit and rerun tests. Each row below covers two rounds each with Claude Haiku 5.5 and Sonnet 5.5. All 32 arms passed their 22 final checks.

**Loading the small workspace up front and shortening instructions** cut three-file dashboard calls from 9 to 4 and tokens from 22,693 to 13,494 (40.54%). Reported cost fell 24.97%. The one-file task used 17.62% fewer tokens overall, with one increase in four pairs. Guidance and snapshots alone increased tokens on both tasks. These policies are experimental and confined to the [API study](docs/evidence/2026-12-12/agentic/README.md).

![Token and cost reductions including regressions for two agentic tasks](docs/assets/agentic-comparison.svg)

Each cell shows tokens before → after and the reduction across two pairs per model. Negative values mean more tokens.

<!-- coding-models -->
Provider | Model | Task | Guidance | Prefetch
---|---|---|---:|---:
Anthropic | `claude-haiku-5.5` | One file | 3,382 → 4,107 (-21.44%) | 3,441 → 3,296 (4.21%)
Anthropic | `claude-haiku-5.5` | Three files | 11,712 → 11,544 (1.43%) | 15,198 → 7,845 (48.38%)
Anthropic | `claude-sonnet-5.5` | One file | 2,446 → 3,262 (-33.36%) | 2,446 → 1,554 (36.47%)
Anthropic | `claude-sonnet-5.5` | Three files | 7,227 → 7,837 (-8.44%) | 7,495 → 5,649 (24.63%)
<!-- /coding-models -->

![Anthropic model results for both policies and tasks](docs/assets/agentic-models.svg)

### Programming tasks

Four models reimplemented three TokenPilot functions. Both solutions had to pass all 88 checks. **20 of 60 pairs qualified** across two series. Seven comparisons showed quality regressions. Context selection was the most consistent candidate for further testing, with no observed regression and lower total tokens in all five matched pairs across the two series.

First series | Matched / attempted | Fewer tokens | Lower reported cost
---|---:|---:|---:
Select relevant type definitions | 3/8 | 47.72% | 26.33%
Shorten requirements | 4/8 | 12.31% | 3.31%
Batch three functions | 3/8 | 31.14% | 34.75%
Reuse repeated file reads | 2/8 | 32.02% | 14.55%
Lower reasoning effort | 3/8 | 3.83% | 6.53%

These percentages cover only matched pairs. Only Claude Haiku 5.5 and Sonnet 5.5 qualified in the first series. The selected double-pass subset and strategy changed reasoning. The DeepSeek/Qwen follow-up requested none for both arms in the first four strategies, and low versus none for the effort strategy. The [coding report](docs/evidence/2026-12-12/coding/README.md) separates the DeepSeek and Qwen follow-up, unverified usage, failures and [per-model measurements](docs/evidence/2026-12-12/coding/AUDIT.md). These small samples do not establish equivalent quality on other projects.

![Coding strategies, tokens and cost reductions for eligible pairs](docs/assets/coding-strategies.svg)

### Ticket classification

For 78 queues of three fictional maintenance tickets, batching reduced pooled tokens from 85,534 to 33,309 (61.06%) and reported cost by 55.40%. Five queues cost more. All labels passed. This separate [ticket experiment](docs/evidence/2026-12-12/README.md) measures a much simpler task than writing code.

![Batching outcomes by model including cost increases](docs/assets/ticket-batching.svg)

**Why did MiniMax M4 cost 45.61% more?** The same 18 tickets used 58.59% fewer tokens in six batches. Almost all the original input was cached. Uncached input rose from 24 to 404 tokens and output rose from 226 to 325. The provider reported $0.0009610 before and $0.0013993 after. These counters show how the mix changed, without isolating the price of each component.

![MiniMax M4 cache, output and cost totals](docs/assets/minimax-cost.svg)

### Token reduction by provider and model

Each column has its own baseline and six matched pairs per row. The provider is the actual serving route reported by OpenRouter. The model ID identifies the publisher. These percentages apply only to ticket classification.

<!-- ticket-models -->
Serving provider | Model ID | Shorter prompt | Batched queue
---|---|---:|---:
Alibaba | `qwen/qwen4-max` | 654 → 552 (15.60%) | 1,983 → 864 (56.43%)
Anthropic | `anthropic/claude-haiku-5.5` | 846 → 702 (17.02%) | 2,538 → 1,164 (54.14%)
Anthropic | `anthropic/claude-opus-5.5` | 846 → 702 (17.02%) | 2,538 → 1,192 (53.03%)
Anthropic | `anthropic/claude-sonnet-5.5` | 846 → 702 (17.02%) | 2,538 → 1,164 (54.14%)
Baidu | `deepseek/deepseek-v4-pro` | 933 → 919 (1.50%) | 2,760 → 1,521 (44.89%)
CoreWeave | `moonshotai/kimi-k2.7-code` | 857 → 716 (16.45%) | 2,527 → 1,305 (48.36%)
Darkbloom | `qwen/qwen4-35b-a3b` | 677 → 548 (19.05%) | 2,043 → 886 (56.63%)
Google AI Studio | `google/gemini-4-hydrogen` | 1,259 → 1,352 (-7.39%) | 4,137 → 1,613 (61.01%)
Google AI Studio | `google/gemini-4-neon` | 1,719 → 1,488 (13.44%) | 5,209 → 2,287 (56.10%)
Minimax | `minimax/minimax-m4` | 1,710 → 1,620 (5.26%) | 5,074 → 2,101 (58.59%)
Wafer | `deepseek/deepseek-v4.1-flash` | 891 → 732 (17.85%) | 2,665 → 1,357 (49.08%)
xAI | `x-ai/grok-4.6` | 8,893 → 8,769 (1.39%) | 26,436 → 9,135 (65.44%)
xAI | `x-ai/grok-4.7` | 8,311 → 8,226 (1.02%) | 25,086 → 8,720 (65.24%)
<!-- /ticket-models -->

December 12 ticket study only. No matched API data for OpenAI `gpt-5.5`, `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-6.3-astra` (HTTP 403) or Moonshot `kimi-k3` (HTTP 429). Native Codex results are independent of these API routes. Kimi K3 subsequently completed both [December 13 ledger rounds](docs/evidence/2026-12-13/cross/RESULTS.md).

## Historical native CLI task results

On October 6, 2026, one paired observe/reduce task was recorded for each listed model. The measured change in total input plus output was at least 42% for 6 of 9 OpenAI models and 4 of 4 Grok models. These are individual controlled-task observations, not universal estimates; one pair per model gives no statistical equivalence guarantee. Claude, Kimi, and Grok Bot results are unproven.

Limitations of this evidence:

- Each model has a single observe/reduce pair, and every pair used the same public maintenance task (one flag-order fix from one baseline commit).
- The Codex and Grok policies used on October 6 were revised after the [October 5 runs](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/EVALUATION-2026-10-05.md) on that same task. Several Codex models use model-specific variants, and prompt revisions differ between recorded runs.
- How much of each reduction comes from the lower reasoning effort, as opposed to the other arguments, was not isolated.
- The 42% line is a project target used to summarise results. It is a heuristic, not a statistically derived threshold.

| Provider and tested models | Pairs at or above 42% | Observed range |
| --- | ---: | ---: |
| OpenAI Codex (9 models) | 6/9 | 19.8%–62.2% |
| Grok Build (4 models) | 4/4 | 57.1%–76.5% |

The paired-task metric includes cached input and output. It is separate from the per-session cache percentages above. See the [OpenAI evidence](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/evidence/2026-10-06/openai-reductions.json) and [Grok evidence](https://github.com/cesaremcasa/tokenpilot/blob/main/docs/evidence/2026-10-06/grok-reductions.json).

![Measured task reductions](https://raw.githubusercontent.com/cesaremcasa/tokenpilot/main/docs/assets/measured-reductions.svg)

## Platform and privacy

| Platform | Status |
| --- | --- |
| macOS, Node.js 22.13.0+ or 23.4.0+ | Supported |
| Linux, Node.js 22.13.0+ or 23.4.0+ | Supported |
| Native Windows / PowerShell | Unsupported |

Telemetry is stored locally as content-free session metadata and numeric counters. Provider histories, transcripts, logs, repositories, and credential stores are not scanned. `TOKENPILOT_BYPASS=1 <provider>` immediately invokes the provider without TokenPilot; `tokenpilot mode off` disables future measurement and treatment. Read the [security policy](https://github.com/cesaremcasa/tokenpilot/blob/main/SECURITY.md) for details.

TokenPilot is released under the [MIT License](https://github.com/cesaremcasa/tokenpilot/blob/main/LICENSE) by Cesar Augusto / Mycellium Lab and is not affiliated with Anthropic, OpenAI, xAI, or Moonshot AI.
