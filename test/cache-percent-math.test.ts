import { describe, it, expect } from "vitest";
import { computeCachePercentFromCounters } from "../src/report.js";
import type { SessionSummary } from "../src/types.js";

function baseSession(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "run-1",
    provider: "claude",
    mode: "observe",
    optimizationApplied: false,
    taskKind: "coding",
    outcome: "completed",
    durationSeconds: 10,
    compactions: 0,
    retries: 0,
    startedAt: "2024-01-01T00:00:00.000Z",
    usageSourceCount: 1,
    usageSource: "claude-transcript-v1",
    cacheReadComplete: true,
    inputNewComplete: true,
    cacheCreatedComplete: true,
    reportedInputComplete: false,
    reportedTotalIncludesCachedInput: false,
    categoryMetricsComplete: true,
    inputNew: 100,
    inputCached: 300,
    cacheCreated: 600,
    output: 50,
    ...overrides
  };
}

describe("computeCachePercentFromCounters", () => {
  it("Claude excludes cacheCreated from reuse but includes it in the denominator", () => {
    // input = inputNew(100) + inputCached(300) + cacheCreated(600) = 1000
    // reuse = inputCached(300) / 1000 = 30%
    const session = baseSession({
      provider: "claude",
      inputNew: 100,
      inputCached: 300,
      cacheCreated: 600
    });
    expect(computeCachePercentFromCounters(session)).toBeCloseTo(30, 10);
    // If cacheCreated were wrongly excluded from the denominator, reuse would
    // be 300 / (100 + 300) = 75%.
    expect(computeCachePercentFromCounters(session)).not.toBeCloseTo(75, 5);
  });

  it("Grok excludes cacheCreated from reuse but includes it in the denominator", () => {
    const session = baseSession({
      provider: "grok",
      usageSource: "grok-otel-v1",
      inputNew: 200,
      inputCached: 400,
      cacheCreated: 400
    });
    // input = 200 + 400 + 400 = 1000; reuse = 400 / 1000 = 40%
    expect(computeCachePercentFromCounters(session)).toBeCloseTo(40, 10);
  });

  it("native Codex ignores cacheCreated entirely", () => {
    const session = baseSession({
      provider: "codex",
      usageSource: "codex-otlp-metrics-v2",
      inputNew: 200,
      inputCached: 600,
      cacheCreated: 999,
      cacheCreatedComplete: true
    });
    // input = 200 + 600 = 800 (native Codex publishes cacheCreated outside
    // input); reuse = 600 / 800 = 75%. Including cacheCreated would give
    // 600 / 1799 = ~33.4%.
    expect(computeCachePercentFromCounters(session)).toBeCloseTo(75, 10);
  });

  it("native Codex exec-json-usage-v1 also ignores cacheCreated", () => {
    const session = baseSession({
      provider: "codex",
      usageSource: "codex-exec-json-usage-v1",
      inputNew: 100,
      inputCached: 300,
      cacheCreated: 500
    });
    // input = 100 + 300 = 400; reuse = 300 / 400 = 75%
    expect(computeCachePercentFromCounters(session)).toBeCloseTo(75, 10);
  });

  it("rejects a present contradictory provider-reported total instead of falling back", () => {
    // Category-derived input for native Codex = inputNew(200) + inputCached(600) = 800.
    // Provider-reported total minus output = 1500 - 50 = 1450, which contradicts 800.
    const session = baseSession({
      provider: "codex",
      usageSource: "codex-otlp-metrics-v2",
      inputNew: 200,
      inputCached: 600,
      cacheCreated: 0,
      output: 50,
      reportedInputComplete: true,
      reportedTotalIncludesCachedInput: true,
      reportedTotal: 1500
    });
    expect(computeCachePercentFromCounters(session)).toBeUndefined();
  });

  it("rejects a present contradictory Grok reported total", () => {
    // Category-derived input for Grok = inputNew(200) + inputCached(400) + cacheCreated(400) = 1000.
    // Provider-reported total minus output = 1200 - 50 = 1150, contradicts 1000.
    const session = baseSession({
      provider: "grok",
      usageSource: "grok-otel-v1",
      inputNew: 200,
      inputCached: 400,
      cacheCreated: 400,
      output: 50,
      reportedInputComplete: true,
      reportedTotalIncludesCachedInput: true,
      reportedTotal: 1200
    });
    expect(computeCachePercentFromCounters(session)).toBeUndefined();
  });

  it("accepts a consistent provider-reported total", () => {
    // Same as above but total matches category-derived input exactly.
    const session = baseSession({
      provider: "grok",
      usageSource: "grok-otel-v1",
      inputNew: 200,
      inputCached: 400,
      cacheCreated: 400,
      output: 50,
      reportedInputComplete: true,
      reportedTotalIncludesCachedInput: true,
      reportedTotal: 1050 // 1000 input + 50 output
    });
    expect(computeCachePercentFromCounters(session)).toBeCloseTo(40, 10);
  });

  it("Kimi remains unsupported", () => {
    const session = baseSession({
      provider: "kimi",
      usageSource: "kimi-envelope-v1"
    });
    expect(computeCachePercentFromCounters(session)).toBeUndefined();
  });

  it("requires complete cacheRead counters", () => {
    const session = baseSession({ cacheReadComplete: false });
    expect(computeCachePercentFromCounters(session)).toBeUndefined();
  });
});
