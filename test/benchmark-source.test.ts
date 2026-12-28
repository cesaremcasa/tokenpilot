import { describe, expect, it } from "vitest";
import { evaluateBenchmarkPair, type BenchmarkRunResult } from "../src/benchmark.js";

function run(mode: "balanced" | "observe", overrides: Partial<BenchmarkRunResult> = {}): BenchmarkRunResult {
  const treated = mode === "balanced";
  return {
    runId: `${mode}-run`,
    provider: "codex",
    mode,
    cliVersion: "0.174.0",
    optimizationApplied: treated,
    optimizationProfile: treated ? "codex-balanced-v18" : undefined,
    comparisonProfile: "codex-balanced-v18",
    measurementIdentity: { model: "synthetic-model", taskHash: "synthetic-task", reasoning: "medium", captureComplete: true },
    exitCode: 0,
    collectionState: "collected",
    source: "codex-exec-json-usage-v1",
    inputNew: treated ? 100 : 120,
    inputCached: 20,
    output: 10,
    reportedTotal: treated ? 130 : 150,
    reportedTotalIncludesCachedInput: true,
    checks: [{ exitCode: 0, timedOut: false }],
    ...overrides
  };
}

describe("benchmark usage provenance", () => {
  it("rejects an unknown source even when both arms agree on it", () => {
    const result = evaluateBenchmarkPair(1, ["balanced", "observe"], [
      run("balanced", { source: "unknown-source-v1" }),
      run("observe", { source: "unknown-source-v1" })
    ]);
    expect(result.status).toBe("unavailable");
    expect(result.reasons).toContain("usage-unavailable-or-incompatible");
    expect(result.observedDifferenceTokens).toBeUndefined();
  });

  it("accepts synthetic capture evidence when identities and counters reconcile", () => {
    const result = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced"), run("observe")]);
    expect(result.status).toBe("matched");
    expect(result.balancedTotal).toBe(130);
    expect(result.observeTotal).toBe(150);
    expect(result.observedDifferenceTokens).toBe(20);
  });
});
