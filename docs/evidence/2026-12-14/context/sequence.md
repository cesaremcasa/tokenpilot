| id | modelKey | mode | provider | valid pairs | pass base | pass cand | base in/out/total | cand in/out/total | token reduction | double-pass pairs | double-pass reduction | base cost | cand cost | base $/solve | cand $/solve | refs | calls base/cand |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| agentic | gemini | aa | Google | 3 | 3 | 3 | 21605/7876/29481 | 21422/7663/29085 | 1.34% | 3 | 1.34% | $0.182955 | $0.179211 | $0.060985 | $0.059737 | 0 | 9/9 |
| agentic | gemini | ab | Google | 3 | 3 | 3 | 21574/7498/29072 | 14776/8000/22776 | 21.66% | 3 | 21.66% | $0.177192 | $0.164328 | $0.059064 | $0.054776 | 24 | 9/9 |
| agentic | haiku | aa | Anthropic | 3 | 3 | 3 | 31197/6740/37937 | 31741/6487/38228 | -0.77% | 3 | -0.77% | $0.006490 | $0.006418 | $0.002163 | $0.002139 | 0 | 9/9 |
| agentic | haiku | ab | Anthropic | 3 | 3 | 3 | 31554/6408/37962 | 21834/5013/26847 | 29.28% | 3 | 29.28% | $0.006359 | $0.004690 | $0.002120 | $0.001563 | 24 | 9/9 |
| agentic | kimi | aa | Wafer | 3 | 3 | 3 | 19561/2881/22442 | 19337/3137/22474 | -0.14% | 3 | -0.14% | $0.027304 | $0.029396 | $0.009101 | $0.009799 | 0 | 9/9 |
| agentic | kimi | ab | Wafer | 3 | 3 | 3 | 19315/2672/21987 | 13537/2825/16362 | 25.58% | 3 | 25.58% | $0.025553 | $0.025589 | $0.008518 | $0.008530 | 24 | 9/9 |
| agentic | minimax | aa | Minimax | 3 | 1 | 3 | 21907/3512/25419 | 21890/3858/25748 | -1.29% | 1 | 3.11% | $0.023388 | $0.021582 | $0.023388 | $0.007194 | 0 | 9/9 |
| agentic | minimax | ab | Minimax | 3 | 3 | 2 | 22276/4115/26391 | 15499/4599/20098 | 23.85% | 2 | 22.97% | $0.021820 | $0.019756 | $0.007273 | $0.009878 | 24 | 9/9 |

Token reduction = (baseline - candidate) / baseline. Negative means candidate used more tokens.

## Excluded

None.
