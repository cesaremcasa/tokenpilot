# Focused inspection without Modal

We repeated the focused-inspection experiment on macOS with disposable local copies of Click, Requests and Flask. Claude Haiku 5.5 was accessed through OpenRouter with Anthropic selected. Each task has two pairs, with baseline first in round 1 and candidate first in round 2. Four pairs ran concurrently. The baseline and candidate have the same tools, sandbox, turn limit and task. The candidate receives additional instructions to find relevant files, avoid repeated reads, preserve requirements and run tests. Neither arm uses the experimental output-removal policy.

![Six local benchmark comparisons and quality outcomes](results.svg)

The horizontal axis is a signed percentage, (baseline − candidate) / baseline, drawn from −40% to +70%. Positive means the candidate used fewer tokens. Negative values mean the candidate used more tokens.

| Task | Pair | Baseline → candidate | Tokens before → after | API USD before → after |
|---|---:|---|---:|---:|
| Click | 1 | pass → fail | 64,234 → 40,103 | 0.0086494 → 0.0065711 |
| Click | 2 | pass → pass | 46,956 → 44,951 | 0.0064856 → 0.0065287 |
| Requests | 1 | pass → pass | 85,169 → 110,123 | 0.0110345 → 0.0138367 |
| Requests | 2 | pass → pass | 110,063 → 97,354 | 0.0132203 → 0.0128054 |
| Flask | 1 | fail → pass | 108,774 → 41,645 | 0.0145398 → 0.0059437 |
| Flask | 2 | pass → pass | 82,153 → 53,292 | 0.0102433 → 0.0074232 |

Among the four pairs where both solutions passed, total input plus output tokens were 324,341 → 305,720, a **5.74% reduction**. Reported inference costs were $0.0409837 → $0.0405940, a **0.95% reduction**. Both pooled figures include Flask round 2 (82,153 → 53,292 tokens, $0.0102433 → $0.0074232). The three Click and Requests pairs that passed on both sides used 242,188 → 252,428 tokens, **4.23% more**, and $0.0307404 → $0.0331708, **7.91% more** ([`aggregate_both_pass_only`](click-requests.json)). The pooled reductions depend on Flask round 2. The two pairs with a failed solution remain visible and are excluded from that pooled result. The published Click round 1 candidate grade is FAIL, with `failure_kind` `test_failure_or_scope` and one pytest failure. The published Flask round 1 baseline grade is FAIL with reason `scope_mismatch`.

## Tasks and quality checks

- Click 8.2.1, commit `fd183b2ced1cb5857784fe7fb22f4982f671f098`, 143 tracked files. Add a parameter type. [Task and independent verifier](../../../../scripts/large-projects/). This task was used in prior TokenPilot research.
- Requests 2.32.5, commit `b25c87d7cb8d6a18a37fa12442b5f883f9e41741`, 132 tracked files. Add a session timeout. [Task and independent verifier](../../../../scripts/large-projects/). This task was used in prior TokenPilot research.
- Flask 3.1.2, commit `2c1b30d0503cfb064f1cb252e6614a06915a362a`, 234 tracked files. Add JSON Lines methods to the provider. [Task](flask-task.md) · [Independent tests](test_flask_hidden.py) · [Verifier](verify_flask.py).

Each verifier runs independently after the agent has finished, checks the authorized file scope, runs hidden acceptance tests, agent-written tests and selected regression tests. The original Click failed all 18 acceptance cases. Original Requests failed 5 and passed 9. Original Flask produced 22 errors because the required methods were absent. These no-op controls are not oracle controls. No oracle was run. Flask's independent tests were authored for this experiment and are published here after the run.

A preflight generated Python cache files inside the Click copies. The first grading incorrectly treated these as out-of-scope changes. We excluded that specific generated cache directory and reran the independent graders. We inspected the Flask verifier output, corrected the initial classification and reran all Flask graders. Final grade records are linked below. Results were not changed by the agents after hidden tests were introduced.

## Measurement and boundaries

The runner requested reasoning effort low in both arms. This applies to the recorded OpenRouter local study, and its checks cannot prove general reasoning quality. Each request records OpenRouter usage, including input, output and cost. Cached input is included in input. All six runs used the selected Anthropic provider, and no cached input was reported. A task has at most 12 model turns. Real cost can vary with provider routing, cached input and task behavior. Two pairs per task are not sufficient to establish general performance. These are real codebases of modest size, not a representative sample of large repositories.

The agents ran in isolated disposable directories using macOS sandbox-exec. Preflight checked blocked networking and denied reading or writing sentinel files outside the checkout. The denylist-based macOS profile and the local test environment are not equivalent to a hardened virtual machine. The shell received a restricted environment and no OpenRouter key. Raw prompts, responses, source patches and credentials are not included in the published evidence. API response time is not task wall time.

[Click and Requests per-call results](click-requests.json) · [Flask per-call results](flask.json) · [Click and Requests grades](click-requests-grades.json) · [Flask grades](flask-grades.json) · [Chart generator](../../../../scripts/local-study/chart.py) · [Agent](../../../../scripts/local-study/agent.py) · [Sandbox preflight](../../../../scripts/local-study/sandbox.py)

The published agent makes the original local venv path configurable with `TP_VENV_BIN`. The code used for these runs had the same path set explicitly. The grader scripts above operate only after the agent is stopped. Exact dependency versions for Flask are in [flask-requirements.txt](flask-requirements.txt), and for Click and Requests in [requirements.txt](../../../../scripts/large-projects/requirements.txt).
