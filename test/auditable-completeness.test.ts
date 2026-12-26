import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { cleanup, temporaryPaths } from "./helpers.js";

describe("auditableSessionsSince and sessionSummariesSince consistency", () => {
  it("marks a full row plus a partial output row as incomplete but still measured", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-partial",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-partial",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
      database.addUsage({
        runId: "run-partial",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        output: 5
      });

      const summary = database.sessionSummariesSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(auditable.totalSource).toBe("none");
      expect(auditable.measurement).toBe("measured");
      expect(auditable.measurementBasis).toBe("category-counters");
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("marks a single full row from one source as a category total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-full",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-full",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15
      });

      const summary = database.sessionSummariesSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];

      // Source label alone cannot prove completeness until durable completeness
      // proof exists; the session must remain observed, not trusted as a total.
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(auditable.totalSource).toBe("none");
      expect(auditable.measurement).toBe("measured");
      expect(auditable.measurementBasis).toBe("category-counters");
      expect(summary.usageSource).toBe("codex-exec-json-usage-v1");
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("does not trust a complete legacy codex-otlp-metrics-v1 row as a category total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-legacy-v1",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-legacy-v1",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });

      const summary = database.sessionSummariesSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(auditable.totalSource).toBe("none");
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("marks two complete rows with differing sources as neither category nor provider total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-multi-source",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-multi-source",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
      database.addUsage({
        runId: "run-multi-source",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 10,
        inputCached: 5,
        cacheCreated: 1,
        output: 2,
        reportedTotal: 17,
        reportedTotalIncludesCachedInput: true
      });

      const summary = database.sessionSummariesSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(auditable.totalSource).not.toBe("category total");
      expect(auditable.totalSource).not.toBe("provider-reported total");
      expect(auditable.totalSource).toBe("none");
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("marks index totalSource none when first row has a cache-inclusive total and second has no total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-mixed-total",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-mixed-total",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
      database.addUsage({
        runId: "run-mixed-total",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        output: 5
      });

      const auditable = database.auditableSessionsSince(since)[0];

      expect(auditable.totalSource).toBe("none");
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("marks index totalSource none when two same-source rows have cache-inclusive totals but one is missing output", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-missing-output",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "pending",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-missing-output",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 60,
        inputCached: 40,
        cacheCreated: 5,
        output: 15,
        reportedTotal: 125,
        reportedTotalIncludesCachedInput: true
      });
      database.addUsage({
        runId: "run-missing-output",
        observedAt: now,
        source: "codex-otlp-metrics-v1",
        inputNew: 10,
        inputCached: 5,
        cacheCreated: 1,
        reportedTotal: 17,
        reportedTotalIncludesCachedInput: true
      });

      const summary = database.sessionSummariesSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];

      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(auditable.totalSource).toBe("none");
    } finally {
      database.close();
      cleanup(paths);
    }
  });
});
