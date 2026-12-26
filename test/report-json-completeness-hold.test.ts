import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { buildReport } from "../src/report.js";
import { cleanup, temporaryPaths } from "./helpers.js";

const LEAKED_NUMERIC_KEYS = ["inputNew", "inputCached", "cacheCreated", "output", "reasoning", "reportedTotal"] as const;

describe("public report session usage completeness hold", () => {
  it("omits numeric session usage fields and keeps completeness false for a complete-looking codex record", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    try {
      database.createRun({
        id: "run-codex-complete",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "collected",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-codex-complete",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reasoning: 3,
        modelCalls: 2,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
    } finally {
      database.close();
    }
    try {
      const report = buildReport(paths, 1);
      expect(report.sessionUsage).toBeDefined();
      expect(report.sessionUsage!.length).toBe(1);
      const entry = report.sessionUsage![0];
      const serialized = JSON.parse(JSON.stringify(report));
      const jsonEntry = serialized.sessionUsage[0];
      for (const key of LEAKED_NUMERIC_KEYS) {
        expect(Object.prototype.hasOwnProperty.call(jsonEntry, key)).toBe(false);
      }
      expect(entry.measurementBasis).toBeUndefined();
      expect(entry.categoryMetricsComplete).toBe(false);
      expect(entry.cacheReadComplete).toBe(false);
      expect(entry.inputNewComplete).toBe(false);
      expect(entry.cacheCreatedComplete).toBe(false);
      expect(entry.reportedInputComplete).toBe(false);
      expect(entry.id).toBe("run-codex-complete");
    } finally {
      cleanup(paths);
    }
  });

  it("keeps raw observations in private DB summaries while public report JSON omits them for contradictory sources", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-conflict",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "collected",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-conflict",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
      database.addUsage({
        runId: "run-conflict",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 10,
        inputCached: 5,
        cacheCreated: 1,
        output: 2,
        reportedTotal: 99,
        reportedTotalIncludesCachedInput: true
      });
      const summary = database.sessionSummariesSince(since)[0];
      expect(summary.inputNew).toBe(70);
      expect(summary.inputCached).toBe(45);
      expect(summary.cacheCreated).toBe(6);
      expect(summary.output).toBe(17);
      expect(summary.reportedTotal).toBe(224);
      expect(summary.cacheReadComplete).toBe(false);
      expect(summary.inputNewComplete).toBe(false);
      expect(summary.cacheCreatedComplete).toBe(false);
      expect(summary.outputComplete).toBe(false);
      expect(summary.reportedInputComplete).toBe(false);
      expect(summary.measurementBasis).toBeUndefined();
    } finally {
      database.close();
    }
    try {
      const report = buildReport(paths, 1);
      const serialized = JSON.parse(JSON.stringify(report));
      const jsonEntry = serialized.sessionUsage[0];
      for (const key of LEAKED_NUMERIC_KEYS) {
        expect(Object.prototype.hasOwnProperty.call(jsonEntry, key)).toBe(false);
      }
      const entry = report.sessionUsage![0];
      expect(entry.measurementBasis).toBeUndefined();
      expect(entry.categoryMetricsComplete).toBe(false);
      expect(entry.cacheReadComplete).toBe(false);
      expect(entry.inputNewComplete).toBe(false);
      expect(entry.cacheCreatedComplete).toBe(false);
      expect(entry.reportedInputComplete).toBe(false);
    } finally {
      cleanup(paths);
    }
  });
});
