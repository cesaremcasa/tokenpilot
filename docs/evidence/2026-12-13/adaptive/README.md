# Adaptive context selection • 13 December 2026

Run `node scripts/adaptive-policy.mjs` from the repository root to reproduce the [frozen recommendations](decisions.md) offline. The [selector](../../../../scripts/adaptive-policy.mjs) uses only the [original two ledger rounds](../cross/RESULTS.md). It keeps task, model and requested route separate, checks the actual provider is consistent and requires all 36 checks in each arm, both orders, fewer tokens, lower reported cost and no extra calls in **each** round. It rounds per-call USD to nanodollars for comparison. Missing evidence or inconsistent recorded actions and test outcomes default to baseline. These recommendations remain offline research and do not change the installed CLI.

## Fresh follow-up on the seven selected routes

One new pair per selected route on the same fixture, after recording decisions. The runner reuses its order codes 1 (baseline first) and 2 (preload first), alternating in launch order starting with Gemini, Kimi, MiniMax, Sonnet, Opus, Qwen Max and Qwen 35B. These files remain separate from calibration. Every complete pair passed 36/36 on both sides. Positive percentages mean savings.

| Route and raw record | Tokens before → after | Token reduction | USD before → after | Cost reduction |
|---|---:|---:|---:|---:|
| [Claude Opus 5.5](confirm-claude-opus-5.5.json) | 3,170 → 2,615 | 17.51% | 0.031528 → 0.027292 | 13.44% |
| [Claude Sonnet 5.5](confirm-claude-sonnet-5.5.json) | 3,111 → 2,563 | 17.61% | 0.015182 → 0.013126 | 13.54% |
| [Gemini 4 Carbon](confirm-gemini-4-carbon.json) | 3,441 → 3,239 | 5.87% | 0.045828 → 0.046764 | −2.04% |
| [MiniMax M4](confirm-minimax-m4.json) | 5,415 → 6,579 | −21.50% | 0.0124822 → 0.0140763 | −12.77% |
| [Qwen4 35B A3B](confirm-qwen4-35b-a3b.json) | 3,539 → 2,103 | 40.58% | 0.000352296 → 0.000179232 | 49.12% |
| [Qwen4 Max](confirm-qwen4-max.json) | 2,189 → 1,795 | 18.00% | 0.005621625 → 0.004738125 | 15.72% |
| [Kimi K2.7 Code](confirm-kimi-k2.7-code.json) | Preload incomplete | — | 0.03363084 observed on preload | — |

Among six complete pairs, 12 → 7 calls, 20,865 → 18,894 tokens (9.45% fewer) and $0.110994121 → $0.106175657 (4.34% lower). The incomplete Kimi arm recorded 12,877 tokens. Its baseline never ran. Billing across **all** observed follow-up calls was $0.250800618. Only four of seven recommendations reproduced both savings. Retain the baseline for production pending independent tasks. This sample cannot estimate performance on unselected routes or other repositories.

## Next paired evaluation

Use a fixed public [SWE-Bench Pro V2](https://arxiv.org/abs/2610.24206) split for multi-file patches and [Terminal-Bench](https://arxiv.org/abs/2601.11868) for tool use. Keep the commit, environment, model, endpoint, budget, checks and tools identical. Randomize arm order. Compare the default agent, always-preload and frozen adaptive decisions on unseen repositories. Include timeouts, retries and failed attempts in cost per passing task. Report paired success differences before interpreting savings, and resample by repository for uncertainty. Track duplicate reads, repeated scripts and redundant tests as described by [Hu et al.](https://arxiv.org/abs/2609.30725). No external benchmark score is claimed here.
