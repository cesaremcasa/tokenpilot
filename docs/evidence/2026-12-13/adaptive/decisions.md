| task | model | provider | strategy | reason |
|---|---|---|---|---|
| ledger | anthropic/claude-haiku-5.5 | anthropic | baseline | round 1: tokens not lower |
| ledger | anthropic/claude-opus-5.5 | anthropic | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | anthropic/claude-sonnet-5.5 | anthropic | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | deepseek/deepseek-v4-pro | baidu | baseline | round 2: tokens not lower |
| ledger | deepseek/deepseek-v4.1-flash | wafer | baseline | round 1: checks not all passed |
| ledger | google/gemini-3.5-flash | google-ai-studio | baseline | round 1: checks not all passed |
| ledger | google/gemini-4-carbon | google-ai-studio | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | google/gemini-4-hydrogen | google-ai-studio | baseline | round 1: cost not lower |
| ledger | google/gemini-4-neon | google-ai-studio | baseline | round 1: cost not lower |
| ledger | z-ai/glm-5.4 | alibaba | baseline | round 2: tokens not lower |
| ledger | x-ai/grok-4.6 | xai | baseline | round 1: tokens not lower |
| ledger | x-ai/grok-4.7 | xai | baseline | round 1: tokens not lower |
| ledger | moonshotai/kimi-k2.7-code | coreweave | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | moonshotai/kimi-k3 | wafer | baseline | round 1: tokens not lower |
| ledger | moonshotai/kimi-k3.1-pro | fireworks | baseline | round 2: tokens not lower |
| ledger | minimax/minimax-m4 | minimax | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | mistralai/mistral-medium-3-5 | mistral | baseline | round 1: checks not all passed |
| ledger | qwen/qwen4-35b-a3b | darkbloom | preload | preload lower in tokens and cost in both rounds with no extra calls |
| ledger | qwen/qwen4-max | alibaba | preload | preload lower in tokens and cost in both rounds with no extra calls |
