import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { cleanup, temporaryPaths } from "./helpers.js";

describe("session-wide completeness hold", () => {
  it("keeps complete-looking codex-exec-json-usage-v1 records unverified", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-codex-exec-complete",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "collected",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-codex-exec-complete",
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

      const aggregate = database.aggregateSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];
      const summary = database.sessionSummariesSince(since)[0];

      expect(aggregate.sessions).toBe(1);
      expect(aggregate.inputNew).toBeNull();
      expect(aggregate.inputCached).toBeNull();
      expect(aggregate.cacheCreated).toBeNull();
      expect(aggregate.output).toBeNull();
      expect(aggregate.reasoning).toBeNull();
      expect(aggregate.modelCalls).toBeNull();
      expect(aggregate.reportedTotal).toBeNull();

      expect(auditable.measurement).toBe("measured");
      expect(auditable.totalSource).toBe("none");
      expect(auditable.measurementBasis).toBe("category-counters");

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);

      expect(summary.inputNew).toBe(60);
      expect(summary.inputCached).toBe(40);
      expect(summary.cacheCreated).toBe(5);
      expect(summary.output).toBe(15);
      expect(summary.reasoning).toBe(3);
      expect(summary.reportedTotal).toBe(125);
      expect(summary.hasReportedTotal).toBe(1);
      expect(summary.hasInputNew).toBe(1);
      expect(summary.hasInputCached).toBe(1);
      expect(summary.hasCacheCreated).toBe(1);
      expect(summary.hasOutput).toBe(1);
      expect(summary.hasReasoning).toBe(1);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("suppresses aggregate totals when partial records mix with complete-looking records", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-mixed-partial",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "collected",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-mixed-partial",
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
        runId: "run-mixed-partial",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        output: 5
      });

      const aggregate = database.aggregateSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];
      const summary = database.sessionSummariesSince(since)[0];

      expect(aggregate.sessions).toBe(1);
      expect(aggregate.inputNew).toBeNull();
      expect(aggregate.inputCached).toBeNull();
      expect(aggregate.cacheCreated).toBeNull();
      expect(aggregate.output).toBeNull();
      expect(aggregate.reasoning).toBeNull();
      expect(aggregate.modelCalls).toBeNull();
      expect(aggregate.reportedTotal).toBeNull();

      expect(auditable.measurement).toBe("measured");
      expect(auditable.totalSource).toBe("none");
      expect(auditable.measurementBasis).toBe("category-counters");

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
      expect(summary.inputNew).toBe(60);
      expect(summary.inputCached).toBe(40);
      expect(summary.cacheCreated).toBe(5);
      expect(summary.output).toBe(20);
      expect(summary.hasOutput).toBe(1);
      expect(summary.reportedTotal).toBe(125);
      expect(summary.hasReportedTotal).toBe(1);
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("suppresses validated categories when same-source records carry conflicting totals", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    const since = new Date(Date.now() - 60_000).toISOString();
    try {
      database.createRun({
        id: "run-conflicting-totals",
        provider: "codex",
        mode: "observe",
        startedAt: now,
        endedAt: now,
        collectionState: "collected",
        taskKind: "unknown",
        outcome: "unknown"
      });
      database.addUsage({
        runId: "run-conflicting-totals",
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
        runId: "run-conflicting-totals",
        observedAt: now,
        source: "codex-exec-json-usage-v1",
        inputNew: 10,
        inputCached: 5,
        cacheCreated: 1,
        output: 2,
        reportedTotal: 99,
        reportedTotalIncludesCachedInput: true
      });

      const aggregate = database.aggregateSince(since)[0];
      const auditable = database.auditableSessionsSince(since)[0];
      const summary = database.sessionSummariesSince(since)[0];

      expect(aggregate.sessions).toBe(1);
      expect(aggregate.inputNew).toBeNull();
      expect(aggregate.inputCached).toBeNull();
      expect(aggregate.cacheCreated).toBeNull();
      expect(aggregate.output).toBeNull();
      expect(aggregate.reasoning).toBeNull();
      expect(aggregate.modelCalls).toBeNull();
      expect(aggregate.reportedTotal).toBeNull();

      expect(auditable.measurement).toBe("measured");
      expect(auditable.totalSource).toBe("none");
      expect(auditable.measurementBasis).toBe("category-counters");

      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
      expect(summary.inputNew).toBe(70);
      expect(summary.inputCached).toBe(45);
      expect(summary.cacheCreated).toBe(6);
      expect(summary.output).toBe(17);
      expect(summary.reportedTotal).toBe(224);
      expect(summary.hasReportedTotal).toBe(1);
    } finally {
      database.close();
      cleanup(paths);
    }
  });
});
