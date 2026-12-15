# Repository transfer pilot

Two fresh SWE-Bench Pro tasks were run in disposable Modal sandboxes, one each from Ansible and Open Library. Haiku 5.5 and Gemini 4 Neon each had a baseline and a candidate. The unchanged control failed and the oracle passed for both tasks.

| Task | Model | Baseline | Candidate | Deduplication active |
|---|---|---:|---:|---|
| Ansible | Haiku | pass | pass | no |
| Ansible | Gemini | pass | pass | no |
| Open Library | Haiku | pass | fail | no |
| Open Library | Gemini | fail | fail | no |

The treatment replaces exact repeated successful shell results with a reference. No reference was sent before a subsequent request in any pair. Changes in tokens or outcomes therefore cannot establish an effect of deduplication. Each result is a single pair. The agent uses up to 12 turns. The verifier grades the final sandbox independently. Raw sandbox artifacts and prompts are private.

[Sanitized call metrics](results.json) · [Agent](../../../../scripts/transfer/agent.py) · [Report](../../../../scripts/transfer/report.py)
