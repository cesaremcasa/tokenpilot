# Before expanding adaptive guidance

The [20-task study](evidence/2026-12-14/README.md) is a pilot. Both model policies remain experimental. This is a plan for future runs. No projected savings are counted as measurements.

## What to test next

1. **Measure ordinary variation first.** Repeat the baseline against itself on the same tasks with fresh sandboxes. Use at least three paired repetitions as an initial design. Alternate order, pin the model and provider, record model revisions when available and keep tool, network, reasoning and timeout budgets identical. Record every attempt, including timeouts and missing responses. Estimate variation across tasks separately from variation across repeats.
2. **Run one intervention at a time.** Start with Haiku because it gained a pass in the pilot. Try retaining a single copy of repeated tool output with a way to retrieve the original. Test bounded excerpts separately. Preserve changed files, failing checks, line references and explicit user constraints. Stop the intervention when the agent needs omitted evidence. Count retrieval calls, repair turns and output tokens. Compare against the same baseline and against guidance alone.
3. **Test transfer on fresh tasks.** Freeze the thresholds before selecting a held-out task set. Keep the current 20 for diagnosis. Balance repository, task complexity and language. Use independent clean regrading for patches where supported. Record unavailable routes separately. Check tool support and actual billing for Gemini, Kimi and MiniMax before assigning a full batch. Never pool native Codex sessions with OpenRouter results.

## Decision rule

Review each model separately. Keep an intervention experimental if it loses a baseline pass, depends on a single favorable task, has unresolved controls or increases cost per solve. Compare the proportion of tasks solved, tokens and USD per solve, median paired reduction and the impact of omitting one task. Include all valid attempts in the per-solve numerator. Report infrastructure and inference separately. Show the full assigned group alongside the activated subset. Treat an inactive policy as a control for ordinary variation.

## Reproducibility

Run `bash scripts/study20/check.sh` from the repository root with Python 3.12. It recalculates the archived report, economics and three figures offline, then checks that removing a recorded call causes validation to fail. Use a separate evidence directory for every new cohort. Keep raw jobs private and publish reviewed numerical exports only. Follow [the security policy](../SECURITY.md) for private reports.
