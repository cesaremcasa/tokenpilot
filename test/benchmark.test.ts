import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { assertNativeBenchmarkReady, queryLatestRun } from "../scripts/benchmark-codex.mjs";
import { benchmarkArmOrder, evaluateBenchmarkPair, type BenchmarkRunResult } from "../src/benchmark.js";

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

describe("paired benchmark result validation", () => {
  it("blocks paid native execution until capture and cost guarantees exist", () => {
    expect(() => assertNativeBenchmarkReady()).toThrow("No provider request was sent");
  });
  it("counterbalances order and rejects invalid pair indexes", () => {
    expect(benchmarkArmOrder(0)).toEqual(["balanced", "observe"]);
    expect(benchmarkArmOrder(1)).toEqual(["observe", "balanced"]);
    expect(benchmarkArmOrder(2)).toEqual(["balanced", "observe"]);
    expect(() => benchmarkArmOrder(-1)).toThrow();
  });

  it("reports an observed delta only for matching, measured arms with passing checks", () => {
    expect(evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced"), run("observe")])).toMatchObject({
      status: "matched",
      balancedTotal: 130,
      observeTotal: 150,
      observedDifferenceTokens: 20
    });
  });

  it("withholds deltas without capture evidence or matching effective identities", () => {
    const order: ["balanced", "observe"] = ["balanced", "observe"];
    expect(evaluateBenchmarkPair(1, order, [run("balanced", { measurementIdentity: undefined }), run("observe")]).status).toBe("unavailable");
    const identity = { model: "different", taskHash: "synthetic-task", reasoning: "medium", captureComplete: true };
    expect(evaluateBenchmarkPair(1, order, [run("balanced", { measurementIdentity: identity }), run("observe")]).status).toBe("incomparable");
  });

  it("does not report a delta when the balanced treatment was not applied", () => {
    const result = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced", { optimizationApplied: false, optimizationProfile: undefined }), run("observe")]);
    expect(result.status).toBe("incomparable");
    expect(result.observedDifferenceTokens).toBeUndefined();
    expect(result.reasons).toContain("treatment-assignment-mismatch");
  });

  it("does not convert missing totals into zero", () => {
    const result = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced", { reportedTotal: undefined }), run("observe")]);
    expect(result.status).toBe("unavailable");
    expect(result.observedDifferenceTokens).toBeUndefined();
  });

  it("does not compare totals when quality checks fail or time out", () => {
    const result = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced"), run("observe", { checks: [{ exitCode: 0, timedOut: true }] })]);
    expect(result.status).toBe("quality-check-failed");
    expect(result.observedDifferenceTokens).toBeUndefined();
  });

  it("rejects a changed comparison profile or metric source", () => {
    const profileMismatch = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced"), run("observe", { comparisonProfile: "codex-balanced-v19" })]);
    const sourceMismatch = evaluateBenchmarkPair(1, ["balanced", "observe"], [run("balanced"), run("observe", { source: "codex-other-source" })]);
    expect(profileMismatch.status).toBe("incomparable");
    expect(sourceMismatch.status).toBe("unavailable");
  });
});

describe("benchmark pair integrity", () => {
  it("rejects counter mismatch, duplicate ids, and unequal check lengths", () => {
    const order: ["balanced", "observe"] = ["balanced", "observe"];
    const mismatch = evaluateBenchmarkPair(1, order, [run("balanced", { reportedTotal: 131 }), run("observe")]);
    expect(mismatch.status).toBe("unavailable");
    expect(mismatch.observedDifferenceTokens).toBeUndefined();
    const dup = evaluateBenchmarkPair(1, order, [run("balanced"), run("observe", { runId: "balanced-run" })]);
    expect(dup.status).toBe("incomparable");
    expect(dup.reasons).toContain("duplicate-run-id");
    const checks = evaluateBenchmarkPair(1, order, [run("balanced"), run("observe", { checks: [{ exitCode: 0, timedOut: false }, { exitCode: 0, timedOut: false }] })]);
    expect(checks.status).toBe("incomparable");
    expect(checks.reasons).toContain("check-count-mismatch");
  });

  it("fails closed on multiple telemetry runs", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-bench-multi-"));
    const databaseFile = path.join(root, "telemetry.sqlite");
    const db = new DatabaseSync(databaseFile);
    try {
      db.exec(`
        CREATE TABLE runs (
          id TEXT, mode TEXT, cli_version TEXT, optimization_applied INTEGER,
          optimization_profile TEXT, comparison_profile TEXT, exit_code INTEGER,
          collection_state TEXT, collection_reason TEXT, started_at TEXT
        );
        CREATE TABLE usage_records (
          run_id TEXT, source TEXT, input_new INTEGER, input_cached INTEGER,
          cache_created INTEGER, output INTEGER, reported_total INTEGER,
          reported_total_includes_cached_input INTEGER
        );
        INSERT INTO runs VALUES ('a', 'observe', '1', 0, NULL, 'p', 0, 'collected', NULL, '1');
        INSERT INTO runs VALUES ('b', 'observe', '1', 0, NULL, 'p', 0, 'collected', NULL, '2');
      `);
      expect(() => queryLatestRun({ databaseFile })).toThrow("Multiple telemetry runs");
    } finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("benchmark SQLite report", () => {
  it("keeps absent metrics and the observe treatment profile undefined", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-bench-test-"));
    const databaseFile = path.join(root, "telemetry.sqlite");
    const db = new DatabaseSync(databaseFile);
    try {
      db.exec(`
        CREATE TABLE runs (
          id TEXT, mode TEXT, cli_version TEXT, optimization_applied INTEGER,
          optimization_profile TEXT, comparison_profile TEXT, exit_code INTEGER,
          collection_state TEXT, collection_reason TEXT, started_at TEXT
        );
        CREATE TABLE usage_records (
          run_id TEXT, source TEXT, input_new INTEGER, input_cached INTEGER,
          cache_created INTEGER, output INTEGER, reported_total INTEGER,
          reported_total_includes_cached_input INTEGER
        );
      `);
      expect(queryLatestRun({ databaseFile })).toBeUndefined();
      db.exec(`
        INSERT INTO runs VALUES ('observe', 'observe', '0.174.0', 0, NULL,
          'codex-balanced-v18', 0, 'collected', NULL, 'start');
      `);
      expect(queryLatestRun({ databaseFile })).toMatchObject({
        optimizationProfile: undefined,
        inputNew: undefined,
        output: undefined,
        reportedTotal: undefined
      });
      db.exec(`
        INSERT INTO usage_records VALUES
          ('observe', 'codex-exec-json-usage-v1', NULL, 0, NULL, 0, 0, 1);
      `);
      expect(queryLatestRun({ databaseFile })).toMatchObject({
        optimizationProfile: undefined,
        inputNew: undefined,
        inputCached: 0,
        output: 0,
        reportedTotal: 0,
        reportedTotalIncludesCachedInput: true
      });
    } finally {
      db.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
