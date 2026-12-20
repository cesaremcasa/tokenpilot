# Adaptive guidance experiment

This research adapter runs a host-side OpenRouter agent against public Harbor tasks inside disposable Modal sandboxes. It is separate from the installed TokenPilot CLI. The agent can execute shell commands inside the sandbox. Use a dedicated workspace with no private mounts or attached secrets. Model requests include task text and shell output. Both providers may charge for execution.

## Offline checks

From the repository root, use Python 3.12 with assertions enabled. These checks require only the standard library.

```sh
python3 scripts/study20/adaptive.py
python3 scripts/study20/verify.py docs/evidence/2026-12-14
```

The first command checks model selection, threshold boundaries and fallback behavior. The second checks the public counters, pairs and outcome classifications. To regenerate both charts, copy the three CSV files into an empty working directory under `export20/` and run `plot.py` from that working directory.

To regenerate the dot-matrix charts from the verified summary and check exact reproduction, run from the repository root.

```sh
python3 scripts/study20/dot_matrix.py docs/evidence/2026-12-14/summary.json docs/evidence/2026-12-14
bash scripts/study20/check.sh
```

## Repeating the experiment

Use a separate directory containing a copy of this folder named `study20`. Install Harbor 0.25.0 with Modal 1.7.0 in a Python 3.12 virtual environment. Place the [SWE-Bench Pro V2 checkout](https://github.com/scaleapi/SWE-bench_Pro-os/tree/66f92766bba642462d4bbe5479e83f91f9211862) at `swe/`. Download [Terminal-Bench 2.0](https://hub.harborframework.com/orgs/terminal-bench/datasets/terminal-bench-2) with Harbor. Compare the local task metadata against `terminal.sha256`. This file fingerprints the selected task configurations only.

```sh
harbor download terminal-bench/terminal-bench-2
shasum -a 256 -c study20/terminal.sha256
python study20/launcher.py 1 nop
python study20/launcher.py 1 oracle
```

The launcher prints a plan by default. For model runs, set `OPENROUTER_API_KEY` in the host environment. Authenticate Modal locally. Append `--execute` to run each command, including both controls. For each index from 1 to 20, run the two controls and the two model choices `sonnet` and `haiku`. Each model choice runs both arms in separate environments. Sonnet starts with baseline on odd tasks and Haiku starts with baseline on even tasks. The launcher refuses to overwrite results. The published runs used equivalent Harbor CLI commands scheduled concurrently.

The task verifier determines success. The adapter stops after 12 turns and checks a USD 0.38 inference threshold after each response. The final request can cross that threshold. Sandbox costs are separate. Use provider-side limits for a hard budget.

```sh
python study20/audit.py
python study20/verify.py
python study20/plot.py
```

Keep raw Harbor jobs private. The audit exports selected fields to `export20/` and checks unique request IDs before removing them. Review the resulting files before publishing. Never commit credentials or raw model transcripts.
