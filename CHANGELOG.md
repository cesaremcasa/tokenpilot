# Changelog

All notable changes to TokenPilot are recorded here. Version numbers follow semantic versioning while the project remains pre-1.0 research software.

## Unreleased

- Keep launcher integration tests on the existing 15s fixture budget so Node 24 Intel macOS CI is not failed by Vitest's 5s default under runner contention.
- Bump pinned Python study dependencies: urllib3 2.8.1, pytest 9.2.0, and Flask 3.1.3.
- Add a CodeQL workflow for JavaScript/TypeScript.
- Fail closed on rejected or unwritable OTLP exports: persist a durable incomplete marker, keep partial counters unavailable instead of summing missing values as zero, match comparisons on model, CLI version and reasoning effort, and emit avoided-token estimates only for `validated-reduction`.
- Reject unknown CLI flags such as `report --json`, and make `tokenpilot mode` with no argument print the current mode.
- Accept `--flag=value` syntax, print help for subcommand `--help`, and allow `classify --quality-evidence formal-equivalence` so the flag from the measurement-integrity change is not rejected.

## 0.5.8 — 2026-12-29

- Position the CLI as local-first measurement and observability. Remove unproven headline reduction claims from the README and keep historical results only with n and caveats.
- Document that Codex treatment requires `-m <model>` or `--model <model>`.
- Add a controlled rerun protocol and harness: fixed model and reasoning effort, at least 20 self-contained coding tasks × 3 repetitions, automated verification, plain baseline prompts versus TokenPilot compact guidance, cost per solved task, 95% bootstrap interval, `OPENROUTER_API_KEY`, and a hard `--budget` cap.
- Keep CLI identity tests on the existing 15s fixture budget so Node 24 Intel macOS CI is not failed by Vitest's 5s default under runner contention.

- Preserve explicit Codex configuration and custom provider overrides, and reject inconsistent recorded actions and test outcomes in the offline adaptive selector.

- Document the December 15 local focused-inspection benchmark on Click, Requests and Flask. Four pairs passed on both sides (324,341 → 305,720 tokens, 5.74% fewer; $0.0409837 → $0.0405940, 0.95% less). Those pooled reductions depend on Flask round 2. The three Click and Requests pairs that passed on both sides used 242,188 → 252,428 tokens (4.23% more) and $0.0307404 → $0.0331708 (7.91% more). [Local study](docs/evidence/2026-12-15/local/README.md)
- Document December 14 repository pilots for focused inspection, reversible retention of tool output, and repeated output lines. [Focused inspection](docs/evidence/2026-12-14/focused-inspection/README.md) · [Retention](docs/evidence/2026-12-14/retention/README.md) · [Repeated lines](docs/evidence/2026-12-14/line-reuse/README.md)
- Document the 20-task adaptive-guidance study, its cost and sensitivity checks, four Harbor pilots, and context reuse across four OpenRouter models. [Adaptive study](docs/evidence/2026-12-14/README.md) · [Harbor pilots](docs/evidence/2026-12-13/harbor/README.md) · [Context reuse](docs/evidence/2026-12-14/context/)

- Benchmark Codex on [Click and Requests](docs/evidence/2026-12-13/README.md) with independent feature checks and upstream regression tests. Add per-model README tables, serving routes, paired charts and a [release inventory](docs/evidence/2026-12-13/releases.json).

- Recognize explicit GPT-6.3 Astra with v18 and preserve explicit model selection before the final stdin marker in Codex exec. [Paired Codex results](docs/evidence/2026-12-12/agentic/astra.md)
- Add [agentic coding experiments](docs/evidence/2026-12-12/agentic/README.md), offline chart generation and stricter checks for archived coding evidence.

- Document experimental OpenRouter API routes and reproducible evidence for 18 attempted models. Thirteen completed the fictional-ticket matrix and batch study. Record failed routes and observed increases alongside lower-use pairs. [OpenRouter study evidence](docs/evidence/2026-12-12/README.md)
- Document the separate five-strategy OpenRouter coding study. [Coding study protocol and evidence](docs/evidence/2026-12-12/coding/README.md)
- Codex: add `gpt-6.2-astra`, `gpt-6.2-sol` and `gpt-6.1-terra` to the catalogued models (base `codex-balanced-v18` profile, no deferred world state). These IDs are listed in OpenAI's Codex/API docs. `gpt-6.2-astra` has one preliminary matched coding-task pair; this is not validated reduction evidence. `gpt-6.2-sol` and `gpt-6.1-terra` remain unmeasured. See [`docs/evidence/2026-12-08/codex-gpt-6.2-astra-coding-task.json`](docs/evidence/2026-12-08/codex-gpt-6.2-astra-coding-task.json).

## 0.5.7 — 2026-10-11

- Exit with a clear message and code 1 on unsupported Node.js instead of a `node:sqlite` stack trace (#72).
- Hide only the `node:sqlite` ExperimentalWarning when the npm-installed `tokenpilot` bin runs directly (#77).
- README: document what the default `reduce` mode changes, all run modes, and the limits of the measured evidence (#73).
- Development tooling: vitest 5 (#57), patched vitest 4 / tsx 4.23 (#69), a minimal ESLint configuration and `npm run lint` (#78), and `@types/node` kept on the Node.js 22 line (#75, #80). Runtime dependencies are unchanged.
- Installation guidance points at the verified public npm release (#68, #70). Kimi measurement eligibility is clarified (#71).
- CI: `actions/checkout` 7.0.1 (#43) and `actions/setup-node` 7.1.0 (#42, #79).

Publication note: 0.5.1–0.5.4 were never published to npm. 0.5.5 was published to npm on 2026-10-06 and was tagged retroactively (`v0.5.5`) on 2026-10-11.

## 0.5.6 — 2026-10-07

- Label session percentages as cache reuse, distinct from measured A/B reduction.
- Preserve Claude native tools and browser choices rather than restricting the catalogue.
- Rewrite newcomer installation and troubleshooting with current requirements.
- Present all 13 recorded model results with source-linked visual evidence.

## 0.5.5 — 2026-10-06

- Update provider skills with bounded-task execution and verified metrics routing.
- Package a Grok Bot skill with explicit parent-Bot telemetry requirements.
- Document invocation, measured reductions, CI validation and publication limits.

## 0.5.4 — 2026-10-06

- Add Grok v8 bounded inspection and grouped verification while retaining all native capabilities.
- Record real A/B reductions for all four available Grok models; distinguish CLI savings from Grok Bot usage.

## 0.5.3 — 2026-10-06

- Correct cumulative Codex snapshot accounting and reject decreasing counters.
- Guard native skill budgets through the live catalogue; preserve user overrides and fail open on unavailable metadata.
- Add pinned Codex 0.160.1 catalogue policies and GPT-5.5 Code Mode, preserving native tool handlers.
- Publish real numeric A/B evidence: six of nine tested OpenAI models reached 42%; three remain below target.

## 0.5.2 — 2026-10-06

- Report verified cache reuse and uncached-input percentages for the current or latest recent session; exclude output and reject missing or mixed telemetry.
- Correlate provider skills with an opaque per-run context; retain historical experiments without using them as session percentages.

## Unreleased

- Reject increased complete token use, including small increases previously hidden by cache-shift tolerance or rounding.
- Select Codex policies only from an explicit native model; pin newer catalogue and Code Mode settings to verified runtime 0.160.1. Ambiguous/default selection remains measurement-only.
- Record real repeated reduction trials, preserve all failed experiments, and keep native capabilities and explicit argument precedence.

- Add `grok-balanced-v7`, using only current CLI-supported low-effort and appended-rule controls while preserving Grok's full native prompt, tools, and optional features.
- Preserve absent Grok usage counters as unavailable so partial exports cannot become zero-filled complete comparisons.
- Keep Codex treatment enabled for documented valueless flags such as `--ephemeral` and `--skip-git-repo-check` in either order.

## 0.5.1 — 2026-10-05

- Require Node.js 22.13.0 or 23.4.0 and newer, where `node:sqlite` is available without a runtime flag.

## 0.5.0 — 2026-08-21

- Launch the first public npm beta as `@cesaremcasa/tokenpilot`, with a three-command install path and explicit Cesar Augusto / Mycellium Lab authorship.
- Replace unqualified summary reduction language with evidence-aware output: preliminary variation, observed quality degradation, validated reduction, cache shift, or no comparable measurement.
- Preserve the JSON report and SQLite schema while updating every managed provider skill to paste the live evidence state unchanged.
- Reframe the existing research table as an experimental snapshot rather than a universal or formal quality-equivalence claim.
- Keep the zero-runtime-dependency package, deterministic tarball, SHA-256 manifest, CycloneDX SBOM, clean install smoke, and macOS/Linux Node 22 CI gates.

## 0.4.17 — 2026-08-18

- Deduplicate explicit provider treatment flags and value-taking options before adding validated policy arguments, preserving user argument order and values.
- Fail open to the original provider invocation when a known treatment argument is incomplete or ambiguous; prompt values that resemble flags remain opaque values.
- Add the exact Grok canary regression and provider-wide merge coverage without changing treatment policies or measurement formats.

## 0.4.16 — 2026-08-18

- Version the reproducible release candidate and keep the compiled CLI identity synchronized with package metadata.
- Carry forward the verified CI supply-chain controls from PR1: SHA-pinned Actions, least-privilege read-only permissions, lockfile verification, and a clean installation smoke.
- Carry forward the verified PR2 report safeguards: content-free observed outcome signals, fail-open quality handling, economy suppression for non-validated states, and neutral cache-shift reporting.
- Add deterministic npm tarball generation with a SHA-256 checksum, lock-derived CycloneDX SBOM, and a real tarball install/execute/uninstall smoke.

## 0.4.15 — 2026-08-17

- Add `grok-balanced-v6`, replacing the large native instruction prefix with a concise bounded coding contract.
- Disable subagents, cross-session memory, web search, and plan mode in Grok reduction sessions; headless runs expose only the general-purpose terminal tool.
- Keep TTY/TUI launches free of headless-only tool flags while applying the same minimal system prefix and bounded workflow.
- Validate the complete base and headless flag set before enabling the policy; unsupported Grok versions still fail open unchanged.
- Validate matched real-work cohorts at 3+3 sessions so a cache-aware result can be established without spending ten provider runs; all provider, task, policy, metric, price, and cache-shift guards remain required.

## 0.4.14 — 2026-08-17

- Correct Grok External OTEL cache accounting: the provider's `input` counter includes `cache_read`, so TokenPilot now subtracts cache reads before storing new input.
- Version corrected Grok OTLP rows as `grok-otlp-metrics-v2` and normalize historical v1 rows at report time without rewriting the telemetry database.
- Add live-correlated and legacy-report regressions for cache-aware Grok totals.
- Pin TypeScript's ambient type discovery to Node so duplicate cloud-synced `@types` directories cannot break local verification.

## 0.4.13 — 2026-08-17

- Keep the concise scoreboard copy unchanged while showing measured usage instead of an economy claim for preliminary, incomparable, or limited cohorts.
- Add the versioned `grok-balanced-v5` treatment: low reasoning, verbatim prompting, concise context rules, and session-scoped subagent and cross-session-memory disabling.
- Preserve Grok's External OTEL delta accounting; growing per-call context is real usage and is never deduplicated as if it were a cumulative snapshot.

## 0.4.12 — 2026-08-17

- Remove Supervisor SSH deploy from public CI; public-readiness hygiene.
- CI now runs only the `verify` job (test, check, build) on `ubuntu-latest` and `macos-latest`.
- Local updates stay on `scripts/update.sh` and `scripts/install-auto-update.sh`. `update.sh` refuses to run off `main` and uses `TOKENPILOT_GIT_SSH_KEY` only when set.

## 0.4.11 — 2026-08-17

- Show measured token totals in the 24-hour scoreboard when a session was recorded but no observe/treatment pair exists yet.
- Added `scripts/update.sh` so a machine can fast-forward from `origin/main` and reinstall without touching local telemetry.
- A local poller (`scripts/install-auto-update.sh`) covers machines that pull `main` on a timer.

## 0.4.10 — 2026-08-17

- New default mode `reduce`: apply the token-reduction treatment on every Claude, Codex, and Grok session.
- Keep `balanced` as an opt-in 50/50 experiment. `observe` is no longer part of the default path.

## 0.4.9 — 2026-08-17

- Count in-progress Grok TTY/TUI sessions that already published External OTEL counters, instead of waiting for the process to exit.
- Show preliminary expected/used token totals on the scoreboard so a live Grok pair is not hidden behind `sem medição ainda`.
- Keep the Grok loopback receiver open for a short flush window when a session exits before the first metric arrives.

## 0.4.8 — 2026-08-17

- Replaced the skill summary with a short scoreboard: rolling last 24 hours, then last 7 days.
- The 24-hour window always counts backward from now. It is not a calendar day.
- The scoreboard shows expected tokens, used tokens, and the savings percentage. It omits USD, latency, and policy jargon.
- Cache-shift, preliminary, and unmatched windows remain non-economic and show measured-use or neutral cache evidence instead of an invented reduction.

## 0.4.7 — 2026-08-17

- Disabled the Kimi REST/WebSocket bridge pending a content-free, child-authenticated measurement channel; Kimi now runs through its original CLI and remains envelope-only.
- Hardened managed-state validation against macOS ACL write grants and provider executable discovery against writable path ancestors.
- Accepted Apple's default `group:everyone deny delete` home ACL so a normal macOS install is not blocked.
- Continued to trust user-owned Homebrew `admin` group directories (`/opt/homebrew/lib`, `/opt/homebrew/bin`) while still refusing non-sticky world-writable or foreign group-writable ancestors.
- Added aggregate connection limits to the local Claude, Codex, and Grok telemetry receivers.
- Audited by Codex Security on 2026-08-15.

## 0.4.6 — 2026-08-15

- Published the project documentation under the Mycellium Lab identity and added the MIT License.
- Documented the first matched research snapshot for Claude, Codex, Grok, and Kimi.
- Changed the audited Kimi 0.36.x treatment from the unverified `low` label to the documented boolean `thinking: off` control (`kimi-balanced-v4`).
- Confirmed the advertised model/reasoning matrix on macOS and Linux test environments.
- Retained fail-open behavior, content-free storage, provider-local comparisons, and cache-shift detection.

## 0.4.5 — 2026-08-15

- Added measured Kimi 0.36.x text-print sessions through its authenticated local REST/WebSocket protocol.
- Released the Claude v7 latency-first treatment.

## Earlier research versions

Versions before 0.4.5 established the local installer, provider shims, SQLite data model, report skills, doctor, pricing snapshots, correlated Claude/Codex/Grok telemetry, and auditable cache-aware reporting.
