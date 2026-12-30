# Controlled deduplication replay with high reasoning — 2026-12-24

This study used real OpenRouter calls to the same model and provider in both arms, with `reasoning.effort = high` and `max_tokens = 4096` in both. The experimental source-build step deduplicated one repeated public `src/collector.ts` fixture in the candidate arm. Tool history was constructed locally: this was **not a real agentic repository task or a measurement of the installed CLI**. The task implemented `isPricingProfile`, not the version-checking task in the prior replay, so differences between studies cannot be attributed to reasoning effort.

![Controlled replay with high reasoning](dedupe-high.svg)

| Model | Baseline tokens | Candidate tokens | Token reduction | Baseline cost | Candidate cost | Cost reduction |
|---|---:|---:|---:|---:|---:|---:|
| Claude Sonnet 5.6 | 5,445 | 4,579 | 15.90% | $0.023378 | $0.021854 | 6.52% |
| Claude Opus 5.6 | 5,105 | 4,270 | 16.36% | $0.039956 | $0.037528 | 6.08% |

Each row sums two A/B pairs with alternating order. Every final arm passed 42/42 project-derived cases and 20/20 extra cases with explicitly written expected values; 19 of those 20 inputs differ from the original set. Both sets use the same specification and verification engine. These checks are evidence for the cases tested, not a guarantee of output quality or reasoning quality generally.

The provider reported reasoning tokens (already included in output tokens, **do not add them again**): Sonnet A/B baseline 545 and candidate 544; Opus baseline 115 and candidate 174. These are usage counts, not a direct measure of reasoning quality. All calls reported zero cached input tokens. Sonnet A/A totals were 2,740 and 2,670; Opus A/A totals were 2,580 and 2,548, with no deduplication applied. The 12 verified study calls including A/A cost $0.186160, excluding development and other studies.

Every candidate A/B arm reported one transformation and 1,194 content bytes omitted. Provider token counts and bytes are separate metrics. Complete records and per-arm scores are in `runs/`; the record stores source hashes, not the model's code or provider generation IDs, so a third party cannot independently re-grade the responses from these files alone. Exact artifacts used for the runs are in `snapshot/`. The runner SHA-256 at execution was `871572d2ab2cb3f05e88c1d59a09b7d786afff8124a38f22f0b89c5f3cd26562`.

An audit found that this version of the runner did not automatically mark a pair ineligible on a failing quality test, and could fail before persisting usage if the scorer threw. All 12 arms in this study were checked individually and passed both case sets. The current `scripts/dedupe-replay-high-eval.mjs` has since been corrected, so its hash differs from the recorded snapshot; future runs must be assessed using their own recorded hashes. Charges may remain unknown if execution is interrupted before a provider response is captured.

The policy currently recognizes only an experimental fixture tool, and the fixture was deliberately repeated. Coverage and effect in actual workflows are unmeasured. Stronger product evidence requires trustworthy read provenance and isolation, realistic task selection, independent quality review, cold and warm cache tests, retries and complete usage accounting. The product should not claim these percentages as general savings.
