# Focused inspection on four repository tasks

The pilot compared unchanged system instructions with additional guidance to search narrowly, inspect relevant functions, expand context when necessary, preserve constraints and run required tests. It does not remove earlier observations from the context. It is a research policy, not a change to the installed CLI.

We assigned one pair per model to four SWE-Bench Pro tasks from Ansible, Open Library, qutebrowser and Navidrome in separate Modal environments. The baseline and candidate use the same shell transport, tools, maximum turns and verifier. Models were Claude Haiku 5.5 through Anthropic and Gemini 4 Neon through Google via OpenRouter. We ran no-op and oracle controls and required matching task checksums.

![Three complete pairs with quality outcomes and token reduction](outcomes.svg)

| Task | Model | Baseline → candidate | Tokens before → after | Cost before → after |
|---|---|---|---:|---:|
| Open Library | Haiku | pass → pass | 51,778 → 22,591 | $0.0064066 → $0.0032371 |
| qutebrowser | Gemini | fail → fail | 92,752 → 75,035 | $0.1316082 → $0.1243602 |
| qutebrowser | Haiku | fail → fail | 53,554 → 81,589 | $0.0067026 → $0.0096033 |

The Open Library pair used 56.37% fewer input plus output tokens and cost 49.47% less with both solutions passing. This is one paired observation and does not establish expected savings across tasks. Both qutebrowser pairs failed, so their token differences are not evidence of savings at preserved quality. The focused-inspection script requested low reasoning effort in both arms; these tests cannot establish general reasoning quality.

Five assigned pairs are excluded. Ansible's controls and agents encountered verifier collection or Modal errors, Open Library Gemini encountered Modal errors, and all Navidrome jobs exceeded the Modal workspace spend limit. A separate retry of 14 jobs also failed because the workspace had exceeded its spend limit. They are not replacements for the original assignments. Known OpenRouter inference cost for the original attempt, including incomplete runs, was $0.72310025. Modal costs are separate. A failed request can have unreported cost.

[Sanitized counters, controls and exclusions](results.json) · [Agent](../../../../scripts/transfer/focus_agent.py) · [Policy tests](../../../../scripts/transfer/test_focus_agent.py) · [Report](../../../../scripts/transfer/focus_report.py)

The task names above identify the repositories. The assigned task paths are recorded in [tasks.txt](tasks.txt). Sandbox transcripts, raw tool responses and credentials are not published. Token and cost deltas are candidate minus baseline. Timing records API response time, not overall elapsed task time.
