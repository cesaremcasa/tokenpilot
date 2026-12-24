# Adaptive guidance on 20 coding tasks

This experiment asks whether short, model-specific instructions can reduce repeated context while keeping the task verifier green. The [four previous pilots](../2026-12-13/harbor/README.md) motivated the intervention. None of those tasks appears in this sample.

## Results and decision

**Keep both policies experimental.** The 120 primary runs comprise 40 controls and 80 model runs. The two arms each passed 32 of the 36 valid comparisons. Haiku gained one pass on log dates. Sonnet lost one on Vim editing, where the policy never activated. Three pairs failed on both sides. No valid regression occurred while guidance was active. With one observation per arm these data cannot establish equivalent quality.

| Double passes | Pairs | Baseline → adaptive tokens | Token reduction | Cost reduction | Median token reduction |
|---|---:|---:|---:|---:|---:|
| Sonnet, all | 16 | 188,523 → 167,844 | 10.97% | 10.05% | −0.83% |
| Sonnet, activated | 8 | 119,128 → 117,188 | 1.63% | −0.20% | −6.04% |
| Haiku, all activated | 15 | 572,958 → 560,572 | 2.16% | 2.64% | −1.08% |
| Both models, all | 31 | 761,481 → 728,416 | 4.34% | 9.16% | −1.08% |
| Both models, activated | 23 | 692,086 → 677,760 | 2.07% | 0.32% | −2.36% |

The typical activated pair used more tokens despite the lower total. Eight double passes stayed on the baseline prompt throughout, including Sonnet's 80.08% drop on the distribution task. Those eight pairs alone account for 18,739 of the 33,065 fewer tokens. A follow-up should repeat both arms on independent tasks before tuning the thresholds.

The primary [394 model calls](calls.csv) consumed 1,781,787 tokens and USD 1.4480252 in reported inference charges, including ungraded attempts. Both SQL controls exceeded the verifier's 900-second limit, so both SQL comparisons are excluded. Regex Chess accounts for the other two excluded pairs. The separate diagnostic below does not replace those primary attempts. The study20 script requested low reasoning effort in both arms; these tests cannot establish general reasoning quality.

![Task verification by model and arm](dot-matrix-approvals.svg)

![Paired outcomes by model](dot-matrix-pairs.svg)

Each grid contains 100 dots, with five dots per attempted task or pair. Pass counts use the 18 valid comparisons per model. Excluded pairs remain visible. The figures reproduce the counts in [summary.json](summary.json).

![Outcomes by model](quality.svg)

![Change in total tokens by task and model](outcomes.svg)

## Cost and sensitivity

[Machine-readable breakdown](economics.json) · [Offline calculation](../../../scripts/study20/economics.py)

Across the 18 matched tasks, Haiku spent $0.0837678 for 15 passes without guidance and $0.0809940 for 16 passes with the selector. Sonnet spent $0.568382 for 17 passes and $0.521234 for 16. These totals retain failed attempts, so they answer a different question from the double-pass analysis. The JSON also reports all 20 attempts per arm with the costs of ungraded calls. Only the matched comparison supports the per-solve table in the README.

Among activated double passes, tokens fell in 3 of 8 Sonnet pairs and 6 of 15 Haiku pairs. Omitting topic thumbnails (t10) changes Sonnet's reduction from +1.63% to −4.49%. Omitting the distribution task (t20) changes Haiku's from +2.16% to −6.74%. We computed each range by dropping each eligible task in turn, then recomputing the ratio of the remaining token sums. No task was removed from the primary study.

![Sensitivity to one omitted task](sensitivity.svg)

## Design

We selected 12 public SWE-Bench Pro V2 tasks from OpenLibrary, Ansible, NodeBB and Navidrome and eight Terminal-Bench 2.0 tasks. The [manifest](../../../scripts/study20/tasks.txt) gives the exact order and task identifiers. This is a purposive sample with one pair per model and task. The custom agent uses the task verifiers in the execution environments. No official leaderboard score or fresh patch regrading is claimed.

Each task has a no-change control and a reference-solution control. Each model runs once with the base prompt and once with the adaptive selector. Both arms start with the same prompt, shell and finish tools, task instruction and clean sandbox. Their histories evolve independently. Sonnet runs the baseline first on odd-numbered tasks. Haiku reverses that order. Runs for different tasks can overlap.

The [experimental selector](../../../scripts/study20/adaptive.py) checks the number of previous model turns and the cumulative character count of tool responses visible to the model. It never reads the answer key. These thresholds are hypotheses chosen before the runs, with no claim of optimality.

| Model | When the extra instruction starts |
|---|---|
| Sonnet 5.5 | After two turns with at least 3,000 observed characters, or after four turns regardless of output size |
| Haiku 5.5 | After two turns, or after one turn with at least 2,500 observed characters |
| Other routes | Keep the base prompt |

Both strategies ask the agent to batch independent work, limit output and verify the result. Both arms retain the same history and clip individual shell observations to the first and last 2,500 characters when needed. The primary limit is 12 turns with up to 4,000 output tokens per request. A USD 0.38 stop threshold is checked after each response. The experiment tests guidance alone. It leaves the installed TokenPilot CLI unchanged.

## How to read the results

- A valid pair requires the unchanged task to fail, the reference to pass, both arms to receive a grade, and the same provider to serve every call in both arms. A missing grade stays blank.
- A regression means only the baseline passed. A gain means only the adaptive arm passed. Report both independently, even when the total pass count is unchanged.
- Compute savings only for tasks where both arms pass. Sum prompt and completion tokens across calls, including cached input once. Report 100 × (1 − adaptive total / baseline total). Negative values indicate higher usage. Inference cost excludes Modal charges.
- The main comparison includes all eligible double passes. An asterisk identifies an adaptive run that never crossed its threshold. Differences in those pairs reflect run variability. The separate activated subset is descriptive because activation depends on the trajectory.
- The review rule keeps a model on hold for regressions, exclusions or missing or nonpositive aggregate token or cost savings in either double-pass analysis. A favorable outcome calls for replication before deployment.

## Diagnostic run for Regex Chess

All four primary attempts on t16 ended without a tool action on the final response. Each final response used all 4,000 completion tokens as reasoning. The adapter raised an exception before grading. A separate diagnostic repeated both arms of both models with only the per-request output limit raised to 12,000. All four again used the entire final response budget as reasoning and received no grade. A larger response allowance alone did not resolve the failure.

The [diagnostic calls](regex-chess/calls.csv) and [four attempts](regex-chess/trials.csv) use the same job labels in a separate directory. They consumed 69,915 tokens across 10 calls and USD 0.276051 in inference. They are excluded from the primary totals.

## Evidence

[Pairs](pairs.csv) · [Trial outcomes](trials.csv) · [Calls](calls.csv) · [Verified totals](summary.json) · [Reproduction instructions](../../../scripts/study20/README.md)

The public exports omit credentials, generation identifiers, transcripts and raw shell output. Sonnet 5.5 via OpenRouter generated the research code and analysis tools. The evaluated models produced the sandbox changes.
