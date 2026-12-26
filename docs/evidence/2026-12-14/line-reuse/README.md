# Repeated lines in real repository tasks

We reran the same two SWE-Bench Pro tasks in isolated Modal sandboxes with Haiku 5.5 and Gemini 4 Neon. The agent replaces runs of at least three identical consecutive stdout lines when the reference is shorter. Errors, clipped output and unmatched lines stay intact. Both arms can restore an earlier observation.

The controls from the preceding pilot passed for each task. Three pairs completed with all three pairs passing on both sides. The Open Library Gemini baseline stopped with a UnicodeDecodeError and the pair was excluded. A reference was logged on the last Gemini Ansible turn. No later request consumed it. All other runs logged zero references.

There is no measured token reduction attributable to this intervention in this sample. Reported differences are ordinary variation between agent executions. The line-reuse script requested low reasoning effort in both arms; these tests cannot establish general reasoning quality. The method remains experimental and is not enabled in the installed CLI.

[Sanitized counters and exclusions](results.json) · [Agent](../../../../scripts/transfer/line_agent.py) · [Unit tests](../../../../scripts/transfer/test_line_agent.py)
