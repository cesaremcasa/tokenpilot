# TokenPilot

## Local-first measurement and observability for coding CLIs.

**See the current session's verified cache reuse. Keep your terminal, provider account, and usual commands.** TokenPilot runs locally beside Claude Code, OpenAI Codex, Grok Build, and Kimi CLI. It records provider-published numeric usage. It does not proxy traffic or store prompts.

[**Get started**](#get-started) · [**Engineering and benchmarks**](ENGINEERING.md) · [Supported tools](docs/PROVIDERS.md) · [Installation guide](docs/INSTALLATION.md) · [Rerun protocol](docs/BENCHMARK_RERUN.md)

[![CI](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml/badge.svg)](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40cesaremcasa%2Ftokenpilot.svg)](https://www.npmjs.com/package/@cesaremcasa/tokenpilot)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Important:** new installations default to `observe`. Existing saved `reduce` preferences remain active. Current Grok treatment can request low reasoning. Current Claude and Codex compact treatments preserve native reasoning and compaction settings. Output quality and reasoning preservation are not proven. `observe` keeps provider settings and measures usage and cache.

TokenPilot today is a local measurement and observability tool. Headline token-reduction percentages are not claimed for the current CLI. Historical experiments remain in the evidence section below, with sample size and caveats.

## Get started

You'll need macOS or Linux, Bash or Zsh, npm, Node.js 22.13+ on the 22.x line or 23.4+, and an authenticated coding CLI.

```sh
npm install -g @cesaremcasa/tokenpilot@0.5.7
tokenpilot install
tokenpilot doctor
```

The command installs the published 0.5.7 release. This source tree is version 0.5.8 and may be newer than npm. Source-build policies and experimental research are not the published CLI. Check the individual provider status in `doctor` if its overall measurement status is limited.

Open a new terminal. Start your usual coding session, then check its usage.

```sh
tokenpilot mode observe
codex -m gpt-5.5
tokenpilot report --provider codex
```

Codex treatment requires an unambiguous explicit model selector: `codex -m <model>` or `codex --model <model>`. Without that selector, TokenPilot measures the session and does not inject a Codex policy.

- **Choose how you run.** `tokenpilot mode observe` keeps provider settings and measures usage and cache. New installations default to `observe`; existing saved modes remain unchanged. Explicit `reduce` uses compact guidance for Claude/Codex and may request low reasoning for Grok. Output quality and reasoning preservation are not proven.
- **Stay in control.** TokenPilot checks CLI capabilities before applying supported settings to Claude Code, Codex or Grok Build. Kimi Code currently passes through unchanged.
- **Keep your work private.** TokenPilot stores numeric usage locally. It does not store your prompts, code, responses or credentials. Your coding CLI still connects directly to its provider.

## Historical evidence

These records are retained for audit. They are not current-product guarantees. Current policies `claude-balanced-v9` and `codex-balanced-v27` through `codex-balanced-v30` are unbenchmarked.

| Record | n | Result | Caveat |
| --- | ---: | --- | --- |
| [Codex · Requests, v18](docs/evidence/2026-12-13/README.md) | 3 pairs | 242,788 → 189,760 total tokens (21.84% fewer) | Obsolete v18 policy. Candidate requested low reasoning; baseline effective reasoning was not recorded. |
| [Codex · Click, v18](docs/evidence/2026-12-13/README.md) | 3 pairs | 253,299 → 207,359 total tokens (18.14% fewer) | Same n=3, obsolete policy, and reasoning confound as Requests. |
| [Focused inspection · Haiku](docs/evidence/2026-12-14/focused-inspection/README.md) | 1 passing pair | 51,778 → 22,591 tokens (56.37% fewer) | n=1. Five pairs excluded; two failed on both sides. Low reasoning in both arms. |
| [Local Click/Requests/Flask](docs/evidence/2026-12-15/local/README.md) | 4 both-pass pairs | 324,341 → 305,720 tokens (5.74% fewer) | Depends on Flask round 2. The three Click and Requests both-pass pairs used 4.23% more tokens. Low reasoning in both arms. |
| [20-task adaptive study, 2026-12-14](docs/evidence/2026-12-14/README.md) | 23 activated both-pass pairs | Median token reduction −2.36% | Decision was HOLD. Typical activated pair used more tokens despite a lower total. |
| [PR #122 OpenRouter product pilot](https://github.com/cesaremcasa/tokenpilot/pull/122) | 4 arms | Token use increased in 4/4 arms | Source-build replay, not the installed CLI. Sonnet/Opus v1 and v2 all used more tokens than baseline. |

A later controlled rerun needs a fixed model and reasoning effort, at least 20 tasks × 3 repetitions, cost per solved task as the primary metric, and a 95% bootstrap confidence interval. See [the rerun protocol](docs/BENCHMARK_RERUN.md). Paid runs are not executed by default.

[**Read the engineering guide**](ENGINEERING.md) · [How measurement works](docs/MEASUREMENT.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Security](SECURITY.md)

Open source under the [MIT license](LICENSE).
