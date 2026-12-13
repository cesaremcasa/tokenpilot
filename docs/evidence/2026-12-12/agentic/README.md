# Agentic coding study · December 12, 2026 (New York)

![Before and after each experimental policy](../../../assets/agentic-comparison.svg)

These are live OpenRouter requests against [controlled JavaScript projects](../../../../scripts/agentic-fixture.mjs). The [experiment](../../../../scripts/agentic-study.mjs) implements two policies in a research harness. Neither runs automatically in the published TokenPilot CLI. See the [separate native Codex comparison](astra.md).

## Paired results

Each row compares four fresh baselines with four candidates. Positive reduction means lower pooled usage, computed as 100 × (1 − sum(candidate) / sum(baseline)). A large run carries more weight. Costs come directly from response counters. Each row links to every recorded call.

Task and policy | Calls before → after | Tokens before → after | Token reduction | USD before → after | Cost reduction
---|---:|---:|---:|---:|---:
[Medium · guidance](medium.json) | 8 → 8 | 5,828 → 7,369 | −26.44% | 0.0099222 → 0.0110527 | −11.39%
[Three files · guidance](agentic.json) | 8 → 8 | 18,939 → 19,381 | −2.33% | 0.0439220 → 0.0430332 | 2.02%
[Medium · prefetch](prefetch-medium.json) | 8 → 5 | 5,887 → 4,850 | 17.62% | 0.0099517 → 0.0074100 | 25.54%
[Three files · prefetch](prefetch-agentic.json) | 9 → 4 | 22,693 → 13,494 | 40.54% | 0.0472922 → 0.0354813 | 24.97%

All 32 arms passed all 22 final checks for their task. Total reported spend was USD 0.2080653 across 58 calls, matching the key usage change during this series. The two tasks use different checks. Passing them establishes only the tested behaviors. No human code review, production traffic or long repository histories are represented.

### Individual prefetch results in tokens

Model | Round | Medium | Three files
---|---:|---:|---:
Claude Haiku 5.5 | 1 | 1,578 → 2,285 | 9,682 → 4,381
Claude Haiku 5.5 | 2 | 1,863 → 1,011 | 5,516 → 3,464
Claude Sonnet 5.5 | 1 | 1,223 → 762 | 3,826 → 2,909
Claude Sonnet 5.5 | 2 | 1,223 → 792 | 3,669 → 2,740

The first medium Haiku run used 707 extra tokens. The three-file baseline required an extra call in one run. All four three-file prefetch candidates passed on their first request. A natural next control would give both arms the same initial files and vary only the instructions.

## Protocol and replay

* Medium repairs one cache-percentage helper. The dashboard task traces a fixed entry point through run selection, counter aggregation and display across three editable files.
* Each model used the Anthropic route. Round 1 starts with baseline and round 2 with candidate. Each arm starts from the same fixture with at most six read or write-and-test actions. The guest runs in QuickJS with no host bindings.
* Baseline requests a read before editing and receives action history. Guidance adds TokenPilot v13 instructions and replaces history with current file snapshots and feedback. Prefetch was designed after inspecting those results. It loads the entire tiny workspace immediately, shortens instructions and uses snapshots. The effect includes skipping a required read. This exploratory result cannot isolate the effect of any one change or predict gains on large repositories.
* Each archived pair is the final snapshot from one JSONL file. Earlier lines repeat partial progress. Input includes cached tokens. Reasoning is part of output. Neither is counted twice. Hashes allow identification without publishing generated source. Quality cannot be independently replayed from hashes.

Regenerate study charts and README tables offline with `python3 scripts/render-study-charts.py`. The generator checks route, arm order, totals, coverage and final passes for this series.

For a **paid** replay follow the [coding environment setup](../coding/README.md#reproduction), including the optional QuickJS package. Supply OPENROUTER_API_KEY privately and use new output paths. The per-process USD 1.25 guard is an estimate based on recorded costs. Enforce a separate provider limit.

```sh
node scripts/agentic-study.mjs medium anthropic/claude-haiku-5.5 medium-1.jsonl 1
node scripts/agentic-study.mjs agentic anthropic/claude-haiku-5.5 agentic-1.jsonl 1 prefetch
```

Run both task IDs with and without the final `prefetch` argument for each model and rounds 1 and 2. Model behavior, caching, prices and route availability may change.
