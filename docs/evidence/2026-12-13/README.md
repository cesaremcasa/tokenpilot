# GPT-6.3 Astra on Click and Requests · December 13, 2026

We ran two feature tasks in existing public projects. Each agent could inspect source, implement a feature, add tests, update documentation and run local checks. These are controlled assignments on upstream code. No changes were submitted upstream.

![Tokens in individual pairs](../../assets/astra-projects.svg)

## Results

<!-- project-results -->
Task | Pair | Observe | v18 | Reduction | New input + output, before → after | New tests passed, before → after
---|---|---:|---:|---:|---:|---:
Click 8.2.1 | 1 | 85,975 | 57,598 | 33.01% | 10,327 → 6,654 | 17 → 15
Click 8.2.1 | 2 | 83,690 | 65,325 | 21.94% | 17,386 → 8,493 | 14 → 15
Click 8.2.1 | 3 | 83,634 | 84,436 | -0.96% | 17,330 → 9,684 | 17 → 14
**Click 8.2.1** | **All** | **253,299** | **207,359** | **18.14%** | 45,043 → 24,831 (44.87%) | —
Requests 2.32.5 | 1 | 98,809 | 63,191 | 36.05% | 8,697 → 7,767 | 5 → 6
Requests 2.32.5 | 2 | 79,522 | 63,618 | 20.00% | 7,970 → 7,810 | 6 → 7
Requests 2.32.5 | 3 | 64,457 | 62,951 | 2.34% | 8,393 → 7,783 | 9 → 6
**Requests 2.32.5** | **All** | **242,788** | **189,760** | **21.84%** | 25,060 → 23,360 (6.78%) | —
<!-- /project-results -->

Token totals include cached input. The reduction is 100 × (observe − balanced) / observe using sums within a task. We also report new input plus output separately to show how much cache volume affects the result. Neither metric is a price. The sessions used native OpenAI Codex 0.177.3 with GPT-6.3 Astra. No OpenRouter charges or dollar savings are attributed to them.

**Methodology disclosure:** the candidate (codex-balanced-v18) requested low reasoning effort. The baseline's effective reasoning effort is not established by the evidence, so the two arms should not be read as using the same reasoning setting. These results do not show that savings came from deduplication.

## Tasks and quality

We also ran the independent tests against untouched checkouts. All 18 failed on unmodified Click. On unmodified Requests, five failed and nine passed. Some cases intentionally protect existing behavior.

* [Click 8.2.1](https://github.com/pallets/click/tree/fd183b2ced1cb5857784fe7fb22f4982f671f098) had 143 tracked files and 19,103 lines across tracked Python files. [Task](../../../scripts/large-projects/click.txt) adds a public delimited parameter type, conversion, error handling, CLI integration, tests and docs. [18 independent checks](../../../scripts/large-projects/test_click.py) cover custom separators, defaults, choice normalization, malformed fields, help, repeated options and environment variables. The original suite had 738 passes, 22 skips and one expected failure on this machine.
* [Requests 2.32.5](https://github.com/psf/requests/tree/b25c87d7cb8d6a18a37fa12442b5f883f9e41741) had 132 tracked files and 11,248 lines across tracked Python files. [Task](../../../scripts/large-projects/requests.txt) adds session timeouts, explicit overrides and persistence. [14 independent checks](../../../scripts/large-projects/test_requests.py) cover redirects through an in-memory adapter, GET, POST, prepared requests, explicit None, tuple overrides, the default and serialization. We selected the offline adapters, hooks, structures, utilities and packages modules. Before editing, 232 passed, 13 skipped and six warnings were reported. The entire network-dependent Requests suite was outside this test.
* Identical gates for both arms included `git diff --check`, expected changed paths, the independent cases, at least three new passing tests and at least the original passing count on the selected suites. New test counts vary by implementation. They are listed separately in the [verification reruns and file hashes](quality.json). Hashes identify files but do not reconstruct the candidate code. Checks do not establish general quality equivalence, documentation accuracy or acceptance by maintainers.

**Parallel replay caveat.** The original runner checks passed. During a separate parallel rerun of both Click pair 3 solutions, each had 714 upstream passes, 24 failures, 22 skips and one expected failure. Both passed all 18 acceptance cases and their new tests. The [upstream pager test](https://github.com/pallets/click/blob/fd183b2ced1cb5857784fe7fb22f4982f671f098/tests/test_utils.py#L343) uses a shared temporary filename. Both unchanged checkouts returned to 738 passes when rerun sequentially. This is consistent with a file collision. Run Click checks sequentially or set a unique temporary directory per process.

## Method and exclusions

[Click runner reports](click-feature.json) · [Requests runner reports](requests-feature.json) · [Runner source at benchmark time](https://github.com/cesaremcasa/tokenpilot/tree/a88bb6a28a98032f7dc67d3e9dc3d3e1f8d10c31)

The baseline used observe with no treatment. The candidate used codex-balanced-v18. We requested three pairs per project, starting with treatment and alternating order. Projects ran concurrently. Each arm started from a fresh detached checkout with separate TokenPilot state. The CLI installation and account were shared. Provider cache state could carry over. This small study repeats two tasks, so run order and unusually long attempts can influence pooled results.

The first Click and Requests attempts used 50,921 and 50,550 tokens respectively but changed no files. A separate diagnostic confirmed the copied CLI could not find its code execution host. It reported 27,694 input tokens including 23,168 cached and 108 output including zero reasoning. After restoring the bundle metadata, resource paths and a local Python command we restarted both series with the same prompts and gates. The two incomplete attempts and diagnostic are excluded from paired reductions.

## Replay

For an offline audit run `python3 scripts/render-study-charts.py` from TokenPilot. This also refreshes the README tables.

A fresh native replay consumes account usage. Use the [runner setup](../../BENCHMARKING.md) in a disposable isolated environment. Use clean clones at the pinned commits above and a Python environment with the [recorded dependencies](../../../scripts/large-projects/requirements.txt). We used Python 3.12.14. Make that interpreter available as `python` to the agent. Keep credentials outside the test checkout. The checks execute generated code. Use an isolated verifier without credentials or network access. The original verification runs used macOS sandbox-exec with networking denied.

For Click, use this checks file, replacing paths with absolute paths in the isolated environment. Copy the verifier and both test modules together.

```json
[["git","diff","--check"],["/path/to/python","/path/to/verify.py","click"]]
```

```sh
node scripts/benchmark-codex.mjs --repo /path/to/click --model gpt-6.3-astra \
  --prompt-file scripts/large-projects/click.txt --checks-json-file /path/to/checks.json \
  --task-id click-feature --task-kind feature --pairs 3 --output /path/to/new-report.json
```

For Requests substitute `requests` in the checks, repo, prompt and task ID. Use a fresh output path. Verification output is discarded by the runner. To collect test counts, use `--keep-worktrees` and rerun the same checks on the retained checkouts in isolation.

## Release audit

[Public artifact inventory](releases.json) · [Audit script](../../../scripts/audit-releases.py)

GitHub and npm both identified 0.5.7 as latest. The npm and GitHub archives were byte-identical for 0.5.7, 0.5.6 and 0.5.0. All five releases with attached archives passed their SHA-256 check and had matching SBOM versions. Version 0.5.5 was present on npm with no attached GitHub assets. Versions 0.4.16 and 0.4.17 were absent from the scoped npm package. The four available npm archives matched their registry integrity metadata. No release was modified. Run `python3 scripts/audit-releases.py` to query current public metadata and artifacts.
