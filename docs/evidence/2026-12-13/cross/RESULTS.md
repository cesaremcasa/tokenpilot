# Cross-model results

## Trials

| Model | Provider | Round | Status | Checks passed (before → after) | Tokens (before → after) | USD (before → after) | Calls (before → after) | Raw |
|---|---|---|---|---|---|---|---|---|
| anthropic/claude-haiku-5.5 | Anthropic | 1 | complete (qualifying) | 36/36 → 36/36 | 3772 → 4152 | 0.00108960000 → 0.00145080000 | 2 → 1 | [ledger-claude-haiku-5.5-1.json](ledger-claude-haiku-5.5-1.json) |
| anthropic/claude-haiku-5.5 | Anthropic | 2 | complete (qualifying) | 36/36 → 36/36 | 4158 → 3128 | 0.00128260000 → 0.00093880000 | 2 → 1 | [ledger-claude-haiku-5.5-2.json](ledger-claude-haiku-5.5-2.json) |
| anthropic/claude-opus-5.5 | Anthropic | 1 | complete (qualifying) | 36/36 → 36/36 | 3283 → 2701 | 0.03380400000 → 0.02901200000 | 2 → 1 | [ledger-claude-opus-5.5-1.json](ledger-claude-opus-5.5-1.json) |
| anthropic/claude-opus-5.5 | Anthropic | 2 | complete (qualifying) | 36/36 → 36/36 | 3157 → 2806 | 0.03128400000 → 0.03111200000 | 2 → 1 | [ledger-claude-opus-5.5-2.json](ledger-claude-opus-5.5-2.json) |
| anthropic/claude-sonnet-5.5 | Anthropic | 1 | complete (qualifying) | 36/36 → 36/36 | 3117 → 2567 | 0.01524200000 → 0.01316600000 | 2 → 1 | [ledger-claude-sonnet-5.5-1.json](ledger-claude-sonnet-5.5-1.json) |
| anthropic/claude-sonnet-5.5 | Anthropic | 2 | complete (qualifying) | 36/36 → 36/36 | 3061 → 2546 | 0.01468200000 → 0.01295600000 | 2 → 1 | [ledger-claude-sonnet-5.5-2.json](ledger-claude-sonnet-5.5-2.json) |
| deepseek/deepseek-v4-pro | Baidu | 1 | complete (qualifying) | 36/36 → 36/36 | 6488 → 4776 | 0.00241960680 → 0.00156875922 | 2 → 1 | [ledger-deepseek-v4-pro-1.json](ledger-deepseek-v4-pro-1.json) |
| deepseek/deepseek-v4-pro | Baidu | 2 | complete (qualifying) | 36/36 → 36/36 | 5529 → 9340 | 0.00202091214 → 0.00337040418 | 2 → 2 | [ledger-deepseek-v4-pro-2.json](ledger-deepseek-v4-pro-2.json) |
| deepseek/deepseek-v4.1-flash | Wafer | 1 | missing side | 0/36 → unknown | 6978 → unknown | 0.00274645600 → unknown | 2 → unknown | [ledger-deepseek-v4.1-flash-1.json](ledger-deepseek-v4.1-flash-1.json) |
| deepseek/deepseek-v4.1-flash | Wafer | 2 | missing side | unknown → 0/36 | unknown → 6592 | unknown → 0.00268845600 | unknown → 1 | [ledger-deepseek-v4.1-flash-2.json](ledger-deepseek-v4.1-flash-2.json) |
| google/gemini-3.5-flash | Google AI Studio | 1 | missing side | 0/36 → unknown | 0 → unknown | 0.00000000000 → unknown | 1 → unknown | [ledger-gemini-3.5-flash-1.json](ledger-gemini-3.5-flash-1.json) |
| google/gemini-3.5-flash | Google AI Studio | 2 | error | 0/36 → 36/36 | 0 → 5196 | 0.00000000000 → 0.03857400000 | 1 → 1 | [ledger-gemini-3.5-flash-2.json](ledger-gemini-3.5-flash-2.json) |
| google/gemini-4-carbon | Google AI Studio | 1 | complete (qualifying) | 36/36 → 36/36 | 3464 → 2636 | 0.04628800000 → 0.03470400000 | 2 → 1 | [ledger-gemini-4-carbon-1.json](ledger-gemini-4-carbon-1.json) |
| google/gemini-4-carbon | Google AI Studio | 2 | complete (qualifying) | 36/36 → 36/36 | 3325 → 2649 | 0.04350800000 → 0.03496400000 | 2 → 1 | [ledger-gemini-4-carbon-2.json](ledger-gemini-4-carbon-2.json) |
| google/gemini-4-hydrogen | Google AI Studio | 1 | complete (qualifying) | 36/36 → 36/36 | 3457 → 3416 | 0.01730550000 → 0.01886400000 | 2 → 1 | [ledger-gemini-4-hydrogen-1.json](ledger-gemini-4-hydrogen-1.json) |
| google/gemini-4-hydrogen | Google AI Studio | 2 | complete (qualifying) | 36/36 → 36/36 | 3778 → 3476 | 0.01971300000 → 0.01931400000 | 2 → 1 | [ledger-gemini-4-hydrogen-2.json](ledger-gemini-4-hydrogen-2.json) |
| google/gemini-4-neon | Google AI Studio | 1 | complete (qualifying) | 36/36 → 36/36 | 5126 → 5100 | 0.05964600000 → 0.06298800000 | 2 → 1 | [ledger-gemini-4-neon-1.json](ledger-gemini-4-neon-1.json) |
| google/gemini-4-neon | Google AI Studio | 2 | complete (qualifying) | 36/36 → 36/36 | 6586 → 6823 | 0.08154600000 → 0.07502100000 | 2 → 2 | [ledger-gemini-4-neon-2.json](ledger-gemini-4-neon-2.json) |
| z-ai/glm-5.4 | Alibaba | 1 | complete (qualifying) | 36/36 → 36/36 | 5405 → 4073 | 0.01917400000 → 0.01401904000 | 3 → 1 | [ledger-glm-5.4-1.json](ledger-glm-5.4-1.json) |
| z-ai/glm-5.4 | Alibaba | 2 | complete (qualifying) | 36/36 → 36/36 | 3417 → 4981 | 0.01119780000 → 0.01887440000 | 2 → 1 | [ledger-glm-5.4-2.json](ledger-glm-5.4-2.json) |
| x-ai/grok-4.6 | xAI | 1 | complete (qualifying) | 36/36 → 36/36 | 6957 → 7050 | 0.02319800000 → 0.03140800000 | 2 → 1 | [ledger-grok-4.6-1.json](ledger-grok-4.6-1.json) |
| x-ai/grok-4.6 | xAI | 2 | complete (qualifying) | 36/36 → 36/36 | 7907 → 6340 | 0.02851400000 → 0.02561200000 | 2 → 1 | [ledger-grok-4.6-2.json](ledger-grok-4.6-2.json) |
| x-ai/grok-4.7 | xAI | 1 | complete (qualifying) | 36/36 → 36/36 | 6614 → 8971 | 0.02075600000 → 0.04255000000 | 2 → 1 | [ledger-grok-4.7-1.json](ledger-grok-4.7-1.json) |
| x-ai/grok-4.7 | xAI | 2 | complete (qualifying) | 36/36 → 36/36 | 7036 → 6534 | 0.02290400000 → 0.02831200000 | 2 → 1 | [ledger-grok-4.7-2.json](ledger-grok-4.7-2.json) |
| moonshotai/kimi-k2.7-code | CoreWeave | 1 | complete (qualifying) | 36/36 → 36/36 | 3914 → 3279 | 0.00859320000 → 0.00732420000 | 2 → 1 | [ledger-kimi-k2.7-code-1.json](ledger-kimi-k2.7-code-1.json) |
| moonshotai/kimi-k2.7-code | CoreWeave | 2 | complete (qualifying) | 36/36 → 36/36 | 4330 → 2482 | 0.00984120000 → 0.00454920000 | 2 → 1 | [ledger-kimi-k2.7-code-2.json](ledger-kimi-k2.7-code-2.json) |
| moonshotai/kimi-k3 | Wafer | 1 | complete (qualifying) | 36/36 → 36/36 | 2964 → 3192 | 0.02469927400 → 0.03376701200 | 2 → 1 | [ledger-kimi-k3-1.json](ledger-kimi-k3-1.json) |
| moonshotai/kimi-k3 | Wafer | 2 | complete (qualifying) | 36/36 → 36/36 | 5072 → 2688 | 0.05842599500 → 0.02570198800 | 2 → 1 | [ledger-kimi-k3-2.json](ledger-kimi-k3-2.json) |
| moonshotai/kimi-k3.1-pro | Fireworks | 1 | complete (qualifying) | 36/36 → 36/36 | 3457 → 3134 | 0.01152500000 → 0.01129000000 | 2 → 1 | [ledger-kimi-k3.1-pro-1.json](ledger-kimi-k3.1-pro-1.json) |
| moonshotai/kimi-k3.1-pro | Fireworks | 2 | complete (qualifying) | 36/36 → 36/36 | 3452 → 4123 | 0.01049470000 → 0.01525040000 | 2 → 1 | [ledger-kimi-k3.1-pro-2.json](ledger-kimi-k3.1-pro-2.json) |
| minimax/minimax-m4 | Minimax | 1 | complete (qualifying) | 36/36 → 36/36 | 5238 → 3474 | 0.01198150000 → 0.00764820000 | 2 → 1 | [ledger-minimax-m4-1.json](ledger-minimax-m4-1.json) |
| minimax/minimax-m4 | Minimax | 2 | complete (qualifying) | 36/36 → 36/36 | 4475 → 3174 | 0.00881820000 → 0.00610920000 | 2 → 1 | [ledger-minimax-m4-2.json](ledger-minimax-m4-2.json) |
| mistralai/mistral-medium-3-5 | Mistral | 1 | complete | 34/36 → 36/36 | 3168 → 4311 | 0.00806400000 → 0.01086450000 | 4 → 3 | [ledger-mistral-medium-3-5-1.json](ledger-mistral-medium-3-5-1.json) |
| mistralai/mistral-medium-3-5 | Mistral | 2 | complete | 34/36 → 36/36 | 3195 → 4245 | 0.00826650000 → 0.01049550000 | 4 → 3 | [ledger-mistral-medium-3-5-2.json](ledger-mistral-medium-3-5-2.json) |
| qwen/qwen4-35b-a3b | Darkbloom | 1 | complete (qualifying) | 36/36 → 36/36 | 5912 → 2439 | 0.00070624800 → 0.00022761600 | 2 → 1 | [ledger-qwen4-35b-a3b-1.json](ledger-qwen4-35b-a3b-1.json) |
| qwen/qwen4-35b-a3b | Darkbloom | 2 | complete (qualifying) | 36/36 → 36/36 | 3791 → 1990 | 0.00022370400 → 0.00016296000 | 3 → 1 | [ledger-qwen4-35b-a3b-2.json](ledger-qwen4-35b-a3b-2.json) |
| qwen/qwen4-max | Alibaba | 1 | complete (qualifying) | 36/36 → 36/36 | 2133 → 1783 | 0.00538222500 → 0.00468682500 | 2 → 1 | [ledger-qwen4-max-1.json](ledger-qwen4-max-1.json) |
| qwen/qwen4-max | Alibaba | 2 | complete (qualifying) | 36/36 → 36/36 | 2080 → 1758 | 0.00515565000 → 0.00457995000 | 2 → 1 | [ledger-qwen4-max-2.json](ledger-qwen4-max-2.json) |

## Summary (qualifying models, both rounds)

| Model | Pairs | Tokens before | Tokens after | Token reduction | USD before | USD after | USD reduction |
|---|---|---|---|---|---|---|---|
| anthropic/claude-haiku-5.5 | 2 | 7930 | 7280 | 8.20% | 0.00237220000 | 0.00238960000 | -0.73% |
| anthropic/claude-opus-5.5 | 2 | 6440 | 5507 | 14.49% | 0.06508800000 | 0.06012400000 | 7.63% |
| anthropic/claude-sonnet-5.5 | 2 | 6178 | 5113 | 17.24% | 0.02992400000 | 0.02612200000 | 12.71% |
| deepseek/deepseek-v4-pro | 2 | 12017 | 14116 | -17.47% | 0.00444051894 | 0.00493916340 | -11.23% |
| google/gemini-4-carbon | 2 | 6789 | 5285 | 22.15% | 0.08979600000 | 0.06966800000 | 22.42% |
| google/gemini-4-hydrogen | 2 | 7235 | 6892 | 4.74% | 0.03701850000 | 0.03817800000 | -3.13% |
| google/gemini-4-neon | 2 | 11712 | 11923 | -1.80% | 0.14119200000 | 0.13800900000 | 2.25% |
| minimax/minimax-m4 | 2 | 9713 | 6648 | 31.56% | 0.02079970000 | 0.01375740000 | 33.86% |
| moonshotai/kimi-k2.7-code | 2 | 8244 | 5761 | 30.12% | 0.01843440000 | 0.01187340000 | 35.59% |
| moonshotai/kimi-k3 | 2 | 8036 | 5880 | 26.83% | 0.08312526900 | 0.05946900000 | 28.46% |
| moonshotai/kimi-k3.1-pro | 2 | 6909 | 7257 | -5.04% | 0.02201970000 | 0.02654040000 | -20.53% |
| qwen/qwen4-35b-a3b | 2 | 9703 | 4429 | 54.35% | 0.00092995200 | 0.00039057600 | 58.00% |
| qwen/qwen4-max | 2 | 4213 | 3541 | 15.95% | 0.01053787500 | 0.00926677500 | 12.06% |
| x-ai/grok-4.6 | 2 | 14864 | 13390 | 9.92% | 0.05171200000 | 0.05702000000 | -10.26% |
| x-ai/grok-4.7 | 2 | 13650 | 15505 | -13.59% | 0.04366000000 | 0.07086200000 | -62.30% |
| z-ai/glm-5.4 | 2 | 8822 | 9054 | -2.63% | 0.03037180000 | 0.03289344000 | -8.30% |
