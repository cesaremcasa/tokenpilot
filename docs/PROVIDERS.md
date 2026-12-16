# Provider and platform compatibility

TokenPilot preserves the model selected by the user. It does not maintain a private model allowlist or silently replace the requested model. Provider-specific treatments are enabled only when the installed CLI advertises the complete required surface.

## Current platform support

| Platform | Installation | Runtime | CI | Status |
| --- | --- | --- | --- | --- |
| macOS with zsh | Supported | User LaunchAgent plus per-session launchers | `macos-latest`, Node 22 | Supported |
| Linux with bash | Supported | Per-session finalization; no permanent service | `ubuntu-latest`, Node 22 | Supported |
| VS Code integrated terminal | Uses the host shell configuration | Same as host | Covered by launcher/PATH tests | Supported on macOS/Linux |
| Windows native / PowerShell | Not released | Not implemented | Not present | Unsupported |
| WSL | Linux behavior may work | Linux behavior | Not in clean-machine acceptance | Experimental |

## Provider matrix

| Provider | Correlated measurement | Current treatment | Known limitation |
| --- | --- | --- | --- |
| Claude Code | Metrics-only local OTLP for sessions that publish `claude_code.token.usage`. | `claude-balanced-v8`; low effort and capability-preserving appended guidance when supported. | Provider quota can reject a model before a complete metric arrives. Native tool, browser, MCP and agent selections are preserved. No current paired Claude reduction is claimed. |
| OpenAI Codex | Metrics-only local OTLP, or numeric `turn.completed.usage` extraction when the user requests `exec --json`. Plain `exec` may expose only a total with unverified cache semantics. | v18 for supported catalogue models; v23 batched guidance for Astra/6.1 on older runtimes; v25 bounded namespaces and v26 GPT-5.5 Code Mode on verified Codex 0.160.1. Other explicit models retain v3. Native capabilities are preserved. | An unambiguous native `--model`/`-m` selector is required; otherwise measurement only. Policy is selected at launch. A provider total and category counters are never mixed. Legacy snapshots can omit remote-compaction usage; complete experimental measurements use native raw-response receipts. |
| Grok Build | External OTEL v1 for supported TTY/TUI and headless sessions; explicit JSON single-turn fallback. | `grok-balanced-v8`; low reasoning, bounded inspection and grouped verification. The native system prompt, tools, memory, web, subagents, and plan mode remain available. | Older or missing counters remain unavailable. API prompt-cache keys are never assumed for the CLI. |
| Kimi Code CLI | Official Wire mode documents per-step numeric `StatusUpdate.token_usage` records with a `message_id`, including cached input; no collector is enabled. | No TokenPilot treatment is injected. | Installed Kimi 0.28.1 rejects `--wire`. A later Wire-capable version needs runtime verification of coverage and deduplication before measurement is enabled; current runs remain envelope-only. |

The source checkout recognizes an explicit [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) selector with v18, including `codex exec --model gpt-6.3-astra --json -` for stdin. See [upstream project benchmarks](evidence/2026-12-13/README.md) and [native Codex results](evidence/2026-12-12/agentic/astra.md). API route availability is independent of Codex access.

## Experimental OpenRouter API routes

On December 14 the [context reuse pilot](evidence/2026-12-14/context/) recorded four model and provider combinations in two coding protocols. These observations apply to the API calls in this sample only.

| Model requested | Provider reported |
|---|---|
| `anthropic/claude-haiku-5.5` | Anthropic |
| `google/gemini-4-neon` | Google |
| `moonshotai/kimi-k3.1-pro` | Wafer |
| `minimax/minimax-m4` | Minimax |

Focused inspection and retention used Haiku through Anthropic and Gemini through Google on OpenRouter. The local repository benchmark used Haiku through Anthropic. Repeated lines used Haiku 5.5 and Gemini 4 Neon. [Focused inspection](evidence/2026-12-14/focused-inspection/README.md) · [Retention](evidence/2026-12-14/retention/README.md) · [Repeated lines](evidence/2026-12-14/line-reuse/README.md) · [Local benchmark](evidence/2026-12-15/local/README.md)

The OpenRouter study scripts call the hosted API with a separately supplied key. Native installations and their session reports use the provider paths described above. The December 12, 2026 study attempted the following 18 route IDs. Successful routes completed six matched prompt-shortening pairs and six matched batch queues each. Each queue contained a permutation of the same three fictional maintenance tickets. [OpenRouter study evidence](evidence/2026-12-12/README.md)

| OpenRouter model ID | Prompt-shortening tokens, original → compact | Queue tokens, separate calls → one batch |
| --- | ---: | ---: |
| `anthropic/claude-haiku-5.5` | 846 → 702 | 2,538 → 1,164 |
| `anthropic/claude-opus-5.5` | 846 → 702 | 2,538 → 1,192 |
| `anthropic/claude-sonnet-5.5` | 846 → 702 | 2,538 → 1,164 |
| `deepseek/deepseek-v4-pro` | 933 → 919 | 2,760 → 1,521 |
| `deepseek/deepseek-v4.1-flash` | 891 → 732 | 2,665 → 1,357 |
| `google/gemini-4-hydrogen` | 1,259 → 1,352 | 4,137 → 1,613 |
| `google/gemini-4-neon` | 1,719 → 1,488 | 5,209 → 2,287 |
| `minimax/minimax-m4` | 1,710 → 1,620 | 5,074 → 2,101 |
| `moonshotai/kimi-k2.7-code` | 857 → 716 | 2,527 → 1,305 |
| `moonshotai/kimi-k3` | HTTP 429 on both attempts | No batch trial |
| `openai/gpt-5.5` | HTTP 403 | No batch trial |
| `openai/gpt-6.1-terra` | HTTP 403 | No batch trial |
| `openai/gpt-6.2-sol` | HTTP 403 | No batch trial |
| `openai/gpt-6.3-astra` | HTTP 403 | No batch trial |
| `qwen/qwen4-35b-a3b` | 677 → 548 | 2,043 → 886 |
| `qwen/qwen4-max` | 654 → 552 | 1,983 → 864 |
| `x-ai/grok-4.6` | 8,893 → 8,769 | 26,436 → 9,135 |
| `x-ai/grok-4.7` | 8,311 → 8,226 | 25,086 → 8,720 |
| **Pooled over 13 completed routes** | **28,442 → 27,028** | **85,534 → 33,309** |

The [December 13 ledger study](evidence/2026-12-13/cross/README.md) tested 19 routes including three Kimi and four Gemini models. Kimi K3 completed both coding pairs. The native Kimi launcher remains pass-through.

The HTTP statuses describe access through OpenRouter during this run. Native Codex access and the preliminary native `gpt-6.2-astra` coding pair have their own evidence. [Native Codex coding pair](evidence/2026-12-08/codex-gpt-6.2-astra-coding-task.json)

The separate [coding study](evidence/2026-12-12/coding/README.md) ran Claude Haiku 5.5, Claude Sonnet 5.5, DeepSeek V4.1 Flash and Qwen4 35B A3B. Only Claude routes yielded qualifying pairs in the initial series. DeepSeek and Qwen qualified on some tasks after a separate reasoning adjustment.

## Historical model/reasoning compatibility check

This historical matrix is not evidence of current account access or current model performance. The first compatibility matrix was executed on August 15, 2026, using the models and effort levels advertised by the locally installed CLIs. These runs were classified as benchmarks and did not contribute to the observed research cohorts.

| Provider | Advertised matrix exercised | Result |
| --- | --- | --- |
| Claude 2.1.233 | `fable`, `opus`, `sonnet` × `low`, `medium`, `high`, `xhigh`, `max` = 15 combinations | 10 completed; 14/15 produced correlated counters. All five Fable requests were rejected by the provider's account limit. |
| Codex 0.146.1 | 33 combinations across `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, and `gpt-5.3-codex-spark` | 33/33 completed and measured. |
| Grok Build 1.0.4 | `grok-4.6` with four advertised efforts and `grok-4.5` with three advertised efforts | 7/7 completed and measured. |
| Kimi 0.36.1 | `kimi-for-coding`, `kimi-for-coding-highspeed`, `k3`, and `k3-256k`, each in provider-default and audited `thinking: off` modes | 8/8 compatibility runs completed and measured. Named effort levels were not advertised. |

Compatibility means the launcher preserved the request and the supported measurement channel behaved correctly. It does not guarantee provider availability, account quota, equal model quality, or the same reduction percentage on every model.

The Kimi compatibility result is historical; the Kimi REST/WebSocket bridge is disabled pending a safe correlated measurement channel.

## Authentication

TokenPilot never creates a provider account or copies authentication between machines. Run the provider's normal login command as the target OS user. Login, logout, help, and version commands pass through without TokenPilot telemetry.

## Adding or updating support

A version string alone is insufficient. Adapter support requires:

1. a documented, exact-session numeric surface;
2. a bounded parser that discards content and unknown fields;
3. a complete local capability probe;
4. success, unavailable, privacy, and fail-open fixtures;
5. a real local smoke test; and
6. updated documentation describing what is and is not measured.

## Primary references

- [Claude Code monitoring and OpenTelemetry](https://code.claude.com/docs/en/monitoring-usage)
- [Claude Code prompt caching](https://code.claude.com/docs/en/prompt-caching)
- [OpenAI Codex JSONL event schema](https://github.com/openai/codex/blob/main/sdk/typescript/src/events.ts)
- [OpenAI Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)
- [xAI Grok Build CLI reference](https://docs.x.ai/build/cli/reference)
- [Kimi Code CLI command reference](https://moonshotai.github.io/kimi-cli/en/reference/kimi-command.html)
- [Kimi Code CLI Wire mode](https://moonshotai.github.io/kimi-cli/en/customization/wire-mode.html)

Local shared skill invocation and Grok Bot cloud scope are documented in [SKILLS.md](SKILLS.md). Current task-specific measured reductions are recorded separately for [OpenAI](REAL_RESULTS_2026-10-06.md) and [Grok Build](GROK_RESULTS_2026-10-06.md).
