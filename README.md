# TokenPilot

## Cut the token bill. Keep your coding workflow.

**See where your tokens go. Put efficiency settings to work. Check measured usage.** TokenPilot runs locally alongside the coding tools you already use. Keep your terminal, your provider account and your usual commands.

[**Get started**](#get-started) · [**Engineering and benchmarks**](ENGINEERING.md) · [Supported tools](docs/PROVIDERS.md) · [Installation guide](docs/INSTALLATION.md)

[![CI](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml/badge.svg)](https://github.com/cesaremcasa/tokenpilot/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40cesaremcasa%2Ftokenpilot.svg)](https://www.npmjs.com/package/@cesaremcasa/tokenpilot)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Important:** new installations default to `observe`. Existing saved `reduce` preferences remain active; current Grok treatment can request low reasoning, while the new Claude/Codex compact treatment preserves native reasoning and compaction settings. Output quality and reasoning preservation are not proven. In the highlighted Codex v18 tests, the candidate requested low reasoning; the baseline’s effective setting was not recorded. `observe` keeps your provider settings and measures usage and cache, but does not by itself prove savings.

[![53,028 fewer tokens across three paired runs on Requests with GPT-6.3 Astra, 21.84% below observation mode](docs/assets/requests-benchmark.png)](docs/evidence/2026-12-13/README.md)

**Three paired runs.** On the Requests feature task, GPT-6.3 Astra used fewer total tokens than observe mode in all three comparisons with TokenPilot's v18 policy. Both sides had to implement the feature, write tests and update documentation. The test used the source build. The explicit Astra selector is pending release. The candidate requested low reasoning; effective baseline reasoning was not recorded.

## What fewer tokens can be worth

| Coding benchmark | Before | After | Reduction |
|---|---:|---:|---:|
| [Codex · Requests](docs/evidence/2026-12-13/README.md) · total tokens across 3 pairs | 242,788 | 189,760 | **21.84%** |
| [Codex · Click](docs/evidence/2026-12-13/README.md) · total tokens across 3 pairs | 253,299 | 207,359 | **18.14%** |
| [Haiku 5.5 · three prescribed edits](docs/evidence/2026-12-14/context/sequence.md) · reported API cost per solve | $0.002120 | $0.001563 | **26.25%** |
| [Ledger repair · 32 qualifying pairs](docs/evidence/2026-12-13/cross/README.md) · total reported API cost | $0.65142 | $0.62150 | **4.59%** |

The first two rows measure native Codex input and output, including cached tokens. The dollar figures come from separate OpenRouter experiments. Haiku solved all three repetitions on each side. The ledger comparison includes 32 of 38 pairs where both solutions passed all 36 checks. These experiments test ideas for future versions.

**Your workload decides the payoff.** A separate Codex dashboard task used 3.11% more tokens. Model pricing, caching and retries can change the bill. [See every result, including regressions](ENGINEERING.md).

[![Matched task verification for Haiku and Sonnet in the 20-task adaptive guidance study](docs/evidence/2026-12-14/dot-matrix-approvals.svg)](docs/evidence/2026-12-14/README.md)

Each grid represents the 20 attempted tasks for one model and arm, including two excluded pairs. Each arm passed 32 of 36 valid comparisons, and 31 pairs passed in both arms. The guidance policies remain experimental. [See the paired outcomes and complete evidence](docs/evidence/2026-12-14/README.md).

## Get started

You'll need macOS or Linux, Bash or Zsh, npm, Node.js 22.13+ on the 22.x line or 23.4+, and an authenticated coding CLI.

```sh
npm install -g @cesaremcasa/tokenpilot@0.5.7
tokenpilot install
tokenpilot doctor
```

The command installs the published 0.5.7 release. The main branch also documents source-build policies and experimental research that may be newer than that release. Source-build results are not the published CLI, and native Codex experiments are distinct from the OpenRouter research. Check the individual provider status in `doctor` if its overall measurement status is limited.

Open a new terminal. Start your usual coding session, then check its usage.

```sh
tokenpilot mode observe
codex
tokenpilot report --provider codex
```

- **Choose how you run.** `tokenpilot mode observe` is the safer choice: it keeps provider settings and measures usage and cache. New installations default to `observe`; existing saved modes remain unchanged. Explicit `reduce` uses compact guidance for Claude/Codex and may request low reasoning for Grok. Output quality and reasoning preservation are not proven.
- **Stay in control.** TokenPilot checks CLI capabilities before applying supported settings to Claude Code, Codex or Grok Build. Kimi Code currently passes through unchanged.
- **Keep your work private.** TokenPilot stores numeric usage locally. It does not store your prompts, code, responses or credentials. Your coding CLI still connects directly to its provider.

## Explore the data

In local tests without Modal across Click, Requests and Flask, four pairs passed on both sides and used 324,341 → 305,720 tokens (5.74% fewer). That 5.74% depends on Flask round 2. Click and Requests alone, on the three pairs that passed on both sides, used 242,188 → 252,428 tokens (4.23% more). Two other pairs had a failed solution. The local 5.74% script requested low reasoning in both arms. [See the complete results](docs/evidence/2026-12-15/local/README.md).

A focused inspection pilot on four repository tasks recorded one Haiku pair that passed the stated checks, with 56.37% fewer tokens. No broad quality inference is drawn from these checks. Five pairs were excluded and two failed on both sides. The focused 56.37% script requested low reasoning in both arms. [See the complete results](docs/evidence/2026-12-14/focused-inspection/README.md).

A new repository pilot tested reversible retention of older tool outputs. The intervention activated, but no active pair passed on both sides. [See results and quality checks](docs/evidence/2026-12-14/retention/README.md).

[**Read the engineering guide**](ENGINEERING.md) · [How measurement works](docs/MEASUREMENT.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Security](SECURITY.md)

Open source under the [MIT license](LICENSE).
