| id | modelKey | mode | provider | valid pairs | pass base | pass cand | base in/out/total | cand in/out/total | token reduction | double-pass pairs | double-pass reduction | base cost | cand cost | base $/solve | cand $/solve | refs | calls base/cand |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| agentic | gemini | aa | Google | 3 | 3 | 3 | 24326/8211/32537 | 23590/6940/30530 | 6.17% | 3 | 6.17% | $0.196143 | $0.174870 | $0.065381 | $0.058290 | 0 | 9/9 |
| agentic | gemini | ab | Google | 3 | 3 | 3 | 24091/7362/31453 | 17006/7453/24459 | 22.24% | 3 | 22.24% | $0.182703 | $0.162813 | $0.060901 | $0.054271 | 24 | 9/9 |
| agentic | haiku | aa | Anthropic | 3 | 1 | 2 | 84466/22220/106686 | 70879/16684/87563 | 17.92% | 1 | 7.75% | $0.019557 | $0.015430 | $0.019557 | $0.007715 | 0 | 15/13 |
| agentic | haiku | ab | Anthropic | 3 | 0 | 2 | 111819/24669/136488 | 38801/16283/55084 | 59.64% | 0 | n/a | $0.023516 | $0.012022 | n/a | $0.006011 | 45 | 18/13 |
| agentic | kimi | aa | Wafer | 3 | 0 | 0 | 68881/7458/76339 | 68773/6613/75386 | 1.25% | 0 | n/a | $0.074748 | $0.067852 | n/a | n/a | 0 | 18/18 |
| agentic | kimi | ab | Wafer | 3 | 0 | 0 | 67397/6780/74177 | 37121/7468/44589 | 39.89% | 0 | n/a | $0.068948 | $0.068133 | n/a | n/a | 74 | 18/18 |
| agentic | minimax | aa | Minimax | 3 | 0 | 0 | 77267/12920/90187 | 74561/12728/87289 | 3.21% | 0 | n/a | $0.084979 | $0.079084 | n/a | n/a | 0 | 18/18 |
| agentic | minimax | ab | Minimax | 3 | 0 | 0 | 72715/11068/83783 | 38695/12132/50827 | 39.33% | 0 | n/a | $0.077264 | $0.054024 | n/a | n/a | 75 | 18/18 |

Token reduction = (baseline - candidate) / baseline. Negative means candidate used more tokens.

## Excluded

None.
