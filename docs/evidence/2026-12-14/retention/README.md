# Retaining older tool observations by reference

Two paired rounds use the same Ansible and Open Library SWE-Bench Pro tasks and prior no-op and oracle controls. Each comparison has one baseline and one candidate per model. No new task set was sampled. Requests use Haiku 5.5 via Anthropic and Gemini 4 Neon via Google on OpenRouter. Sandboxes use Modal. The verifier grades the final state.

The experimental candidate replaces an old successful, unclipped shell result of at least 300 characters after two intervening turns with a reference. The original stays retrievable through the restore tool in both arms. Model requests, instructions, error outputs and restore results remain in the prompt. This tests reversible context removal. It is not exact duplicate matching.

![Single pair failed quality gate](outcome.svg)

## Original runner

On Ansible, Gemini's baseline passed and candidate failed. Seven observations were compacted. The candidate used 6,201 more tokens and cost $0.006012 less. Haiku passed both sides but did not trigger compaction. Both Open Library candidate trials encountered UnicodeDecodeError while reading sandbox output and are excluded. A reduction with preserved quality was not demonstrated.

## Wrapped-output repeat

We repeated both models and both tasks with an ASCII transport wrapper in both arms. It captures stdout and stderr separately, preserves the exit status and decodes bytes with replacement. It limits captured bytes before the existing output limit. This changes the runner, so results remain separate.

| Task | Model | Baseline → candidate | Compacted observations | Token change | Cost change |
|---|---|---|---:|---:|---:|
| Ansible | Haiku | pass → pass | 0 | +115 | +$0.0000855 |
| Ansible | Gemini | pass → fail | 6 | −19,899 | −$0.01113405 |
| Open Library | Haiku | fail → fail | 7 | −24,820 | −$0.0028144 |
| Open Library | Gemini | fail → fail | 5 | −13,848 | +$0.02420265 |

Changes are candidate minus baseline and include input and output. These are single pairs, with no independent repetition or confidence interval. No row combines an active treatment with passes on both sides. The Open Library Gemini used fewer tokens but cost more. The retention script requested low reasoning effort in both arms; these tests cannot establish general reasoning quality. The intervention remains disabled in the installed CLI.

[Original calls and exclusions](original.json) · [Wrapped calls and exclusions](wrapped.json) · [Original runner](../../../../scripts/transfer/retention_agent.py) · [Wrapped runner](../../../../scripts/transfer/utf_retention.py)
