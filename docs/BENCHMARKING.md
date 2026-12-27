# Paired Codex benchmark

Native execution is temporarily blocked before any provider request: durable end-to-end capture and a verifiable per-call cost ceiling have not been established. A CLI subscription does not establish a dollar cost or spending ceiling. Synthetic launcher/collector tests remain available; their results are not provider benchmarks. Stored usage sources alone cannot authorize capture completeness. Effective model, reasoning, task identity and verified capture must agree before emitting a paired delta. Historical studies retain their original contracts and are not silently regraded. The current parser exercise now uses nonempty ASCII decimal major/minor components, matching the runtime guard.

TokenPilot includes a local runner for repeated, counterbalanced comparisons of its `balanced` and `observe` modes. It does not claim savings or quality equivalence. Each accepted pair is only a preliminary, task-specific observation.

[Click and Requests](evidence/2026-12-13/README.md) provide worked examples with public commits, prompts and independent Python checks. Run any agent-written code inside a disposable isolated environment. The runner invokes verification commands directly on the host.

## Requirements

- A built TokenPilot checkout and a clean Git checkout for the task. These may be different repositories.
- Node.js supported by this package, Git, and the Codex CLI available on `PATH`.
- Codex already signed in and configured for noninteractive `exec` with the runner's `workspace-write` sandbox. The runner does not change Codex authentication or settings.
- A prompt file, a task ID and kind, and at least one verification command.

The runner creates fresh detached worktrees from the same commit and alternates arm order. Each arm uses its own TokenPilot state and excludes the installed TokenPilot shim when locating Codex. The worker reads the prompt through standard input and discards provider output after TokenPilot extracts usage. The JSON report contains usage counters and execution metadata. Codex uses the existing account and CLI configuration, which may retain usage or session history. The runner removes the worktrees and isolated TokenPilot state by default.

## Run

Create `checks.json` as an array of argv arrays. Commands run without a shell. The runner discards their output and records exit status and timeout state.

```json
[["npm", "test"], ["npm", "run", "check"]]
```

Choose a model enabled for your account. See the [Astra protocol and results](evidence/2026-12-12/agentic/astra.md) for a worked example. Run at least three pairs.

```sh
npm run benchmark:codex -- \
  --repo . \
  --prompt-file /path/to/prompt.txt \
  --model gpt-6.3-astra \
  --task-id tokenpilot-docs-task-01 \
  --task-kind feature \
  --checks-json-file /path/to/checks.json \
  --pairs 3 \
  --output /path/to/report.json
```

If each worktree needs dependencies installed, pass `--setup-json-file` containing argv arrays, for example `[["npm", "ci", "--ignore-scripts"]]`. Setup runs separately in each arm. Increase `--pairs` up to 20 for more repetitions. `--keep-worktrees` retains isolated worktrees and telemetry for manual review; the runner prints their temporary location to stderr.

The report contains the source commit, model and task labels, TokenPilot run IDs, applied-treatment metadata, raw numeric usage counters when available, verification statuses, and per-pair observed differences only for fully matched pairs. Missing counters remain absent. A pair is withheld when the treatment was not applied, usage is incomplete or mixed, model execution fails, or a verification check fails. The runner stops after the first such problem to avoid spending more provider calls. The report includes interrupted pairs and any arm attempts made before stopping. Any output file is written incrementally with restrictive permissions.

Do not combine different providers, models, task types, source commits, CLI versions, telemetry sources or comparison profiles. A preliminary per-pair difference is not proof that the optimized output is equivalent or that the change generalizes. Review the retained worktree diffs and quality outcomes separately before making any broader claim.
