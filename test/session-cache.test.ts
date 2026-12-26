import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { buildReport, computeCachePercentFromCounters, filterReportByProvider, reportSummaryMarkdown } from "../src/report.js";
import type { Provider, SessionSummary, UsageMetrics } from "../src/types.js";
import { cleanup, temporaryPaths } from "./helpers.js";

describe("session cache percentages", () => {
  function scenario(test: (database: TelemetryDatabase, report: (provider?: Provider) => ReturnType<typeof buildReport>, add: (usage?: UsageMetrics, offset?: number, source?: string) => string, since?: (days: number) => string) => void) {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const add = (usage?: UsageMetrics, offset = 0, source = "codex-exec-json-usage-v1") => {
      const id = randomUUID();
      const startedAt = new Date(Date.now() + offset).toISOString();
      database.createRun({ id, provider: "codex", mode: "observe", startedAt, optimizationApplied: false, collectionState: usage ? "collected" : "pending", taskKind: "unknown", outcome: "unknown" });
      if (usage) database.addUsage({ runId: id, source, observedAt: startedAt, ...usage });
      return id;
    };
    const since = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1_000).toISOString();
    try { test(database, (provider = "codex") => filterReportByProvider(buildReport(paths, 7), provider), add, since); }
    finally { database.close(); cleanup(paths); }
  }

  it("excludes output and treats cache creation as non-reused input", () => scenario((_db, report, add) => {
    const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 25, output: 900 }, 0, "codex-otlp-metrics-v2");
    const text = reportSummaryMarkdown(report());
    expect(text).toContain("Percentage unavailable");
    expect(text).not.toContain("Cache reuse:");
    expect(text).not.toContain("Uncached input:");
    // Both the session UUID and ISO milliseconds can legitimately contain 900.
    const session = report().sessions.find(session => session.id === id)!;
    expect(text.replace(`Session: ${id} \u00b7 ${session.startedAt}`, "")).not.toContain("900");
    expect(text.toLowerCase()).not.toContain("reduction");
    // The public session usage view suppresses observed token values while the
    // completeness hold is active; it must not leak them into the report.
    const usage = report().sessionUsage!.find(session => session.id === id)!;
    expect(usage.inputNew).toBeUndefined();
    expect(usage.inputCached).toBeUndefined();
    expect(usage.cacheCreated).toBeUndefined();
    expect(usage.output).toBeUndefined();
  }));

  it("accepts explicit zero cache but not zero total input", () => scenario((_db, report, add) => {
    add({ inputNew: 100, inputCached: 0, cacheCreated: 0 });
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
    add({ inputNew: 0, inputCached: 0, cacheCreated: 0 }, 1);
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
  }));

  it("does not fall back to an older measured session", () => scenario((_db, report, add) => {
    add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
    add(undefined, 1);
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
    expect(reportSummaryMarkdown(report())).not.toContain("50%");
  }));

  it("uses the exact inherited run rather than a concurrent newer run", () => scenario((_db, report, add) => {
  const current = add({ inputNew: 75, inputCached: 25, cacheCreated: 0 });
  const newer = add({ inputNew: 10, inputCached: 90, cacheCreated: 0 }, 1);
  expect(reportSummaryMarkdown(report(), current)).toContain(current);
  expect(reportSummaryMarkdown(report(), current)).not.toContain(newer);
  expect(reportSummaryMarkdown(report(), current)).toContain("Percentage unavailable");
  expect(reportSummaryMarkdown(report(), randomUUID())).toContain("Percentage unavailable");
}));

  it("uses verified provider totals when optional cache-write counters are absent", () => scenario((_db, report, add) => {
    add({ inputNew: 17582, inputCached: 6912, output: 21, reportedTotal: 24515, reportedTotalIncludesCachedInput: true });
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
    expect(reportSummaryMarkdown(report())).not.toContain("28.2%");
    expect(reportSummaryMarkdown(report())).not.toContain("71.8%");
  }));

  it("rejects conflicting totals and missing cached counters", () => scenario((_db, report, add) => {
    add({ inputNew: 50, inputCached: 50, cacheCreated: 0, output: 10, reportedTotal: 120, reportedTotalIncludesCachedInput: true });
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
    add({ inputNew: 100, output: 10, reportedTotal: 110, reportedTotalIncludesCachedInput: true }, 1);
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
  }));

  it("does not combine duplicate sources", () => scenario((db, report, add) => {
    const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
    db.addUsage({ runId: id, observedAt: new Date().toISOString(), source: "codex-otlp-metrics-v2", inputNew: 50, inputCached: 50, cacheCreated: 0 });
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
  }));

  it("does not turn a missing counter in a later sample into zero", () => scenario((db, report, add) => {
    const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
    db.addUsage({ runId: id, observedAt: new Date().toISOString(), source: "codex-exec-json-usage-v1", inputNew: 100 });
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
  }));

  it("rounds complementary percentages to exactly one hundred", () => scenario((_db, report, add) => {
    add({ inputNew: 6665, inputCached: 3335, cacheCreated: 0 });
    const text = reportSummaryMarkdown(report());
    expect(text).toContain("Percentage unavailable");
    expect(text).not.toContain("Cache reuse:");
    expect(text).not.toContain("Uncached input:");
  }));

  it("shows a missing recent session without reviving historical data", () => scenario((_db, report, add) => {
    add({ inputNew: 50, inputCached: 50, cacheCreated: 0 }, -8 * 24 * 60 * 60 * 1000);
    expect(reportSummaryMarkdown(report())).toContain("Percentage unavailable");
    expect(reportSummaryMarkdown(report())).not.toContain("50%");
  }));

  it.each(["claude", "grok"] as const)("uses the same cache formula for %s", (provider) => scenario((db, report) => {
    const id = randomUUID();
    const now = new Date().toISOString();
    db.createRun({ id, provider, mode: "observe", startedAt: now, optimizationApplied: false, collectionState: "collected", taskKind: "unknown", outcome: "unknown" });
    db.addUsage({ runId: id, observedAt: now, source: `${provider}-otlp-metrics-v2`, inputNew: 25, inputCached: 50, cacheCreated: 25, output: 900 });
    expect(reportSummaryMarkdown(report(provider))).toContain("Percentage unavailable");
    expect(reportSummaryMarkdown(report(provider))).not.toContain("Cache reuse:");
    expect(reportSummaryMarkdown(report(provider))).not.toContain("Uncached input:");
  }));

  describe("computeCachePercentFromCounters pure formula", () => {
    // Under the completeness hold, live session summaries always report
    // cacheReadComplete / inputNewComplete / cacheCreatedComplete as false.
    // The pure helper is therefore exercised with explicit synthetic
    // SessionSummary values carrying valid true flags, not live summaries.
    // Observed counters for assertions come straight from
    // database.sessionSummariesSince, since the public report suppresses them.
    function synthetic(overrides: Partial<SessionSummary>): SessionSummary {
      return {
        id: "synthetic-session",
        startedAt: "2024-01-01T00:00:00.000Z",
        usageSourceCount: 1,
        usageSource: "codex-exec-json-usage-v1",
        cacheReadComplete: true,
        inputNewComplete: true,
        cacheCreatedComplete: true,
        outputComplete: true,
        reportedInputComplete: false,
        provider: "codex",
        mode: "observe",
        optimizationApplied: false,
        taskKind: "unknown",
        outcome: "unknown",
        durationSeconds: 0,
        categoryMetricsComplete: false,
        pricingCompatible: false,
        compactions: 0,
        retries: 0,
        ...overrides
      };
    }

    it("returns undefined when cache-read counters are incomplete", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      // Completeness hold: live summaries never claim cache-read completeness,
      // so the pure helper must return undefined.
      expect(session.cacheReadComplete).toBe(false);
      expect(session.usageSourceCount).toBe(1);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Explicit synthetic incomplete flags fail closed too.
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: false, inputNewComplete: true, cacheCreatedComplete: true }))).toBeUndefined();
    }));

    it("fails closed whenever a source claims completeness but not all counters agree", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 100, inputCached: 0, cacheCreated: 0 });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      // Source label alone does not prove completeness; live flags are false.
      expect(session.usageSource).toBe("codex-exec-json-usage-v1");
      expect(session.cacheReadComplete).toBe(false);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Even with true flags, a zero-count cache read is still a valid 0%.
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, inputNew: 100, inputCached: 0, cacheCreated: 0 }))).toBe(0);
    }));

    it("exposes a formula result only for synthetic fully-complete counters", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 75, inputCached: 25, cacheCreated: 0 });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      // Live summary keeps the hold: completeness flags are false and the
      // helper returns undefined.
      expect(session.inputNewComplete).toBe(false);
      expect(session.cacheReadComplete).toBe(false);
      expect(session.usageSourceCount).toBe(1);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Synthetic complete counters yield the expected percentage.
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, inputNew: 75, inputCached: 25, cacheCreated: 0 }))).toBe(25);
    }));

    it("withholds the formula when reported totals conflict with category counters", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0, output: 10, reportedTotal: 120, reportedTotalIncludesCachedInput: true });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      // Live summary: held.
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Synthetic conflict: category input 100 vs reported 110; must reject.
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, reportedInputComplete: true, inputNew: 50, inputCached: 50, cacheCreated: 0, output: 10, reportedTotal: 120, reportedTotalIncludesCachedInput: true }))).toBeUndefined();
    }));

    it("withholds the formula when cached counters are missing", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 100, output: 10, reportedTotal: 110, reportedTotalIncludesCachedInput: true });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      expect(session.inputCached).toBeUndefined();
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, inputCached: undefined }))).toBeUndefined();
    }));

    it("withholds the formula across multiple sources", () => scenario((db, _report, add, since) => {
      const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
      db.addUsage({ runId: id, observedAt: new Date().toISOString(), source: "codex-otlp-metrics-v2", inputNew: 50, inputCached: 50, cacheCreated: 0 });
      const session = db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      expect(session.usageSourceCount).toBe(2);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, usageSourceCount: 2 }))).toBeUndefined();
    }));

    it("withholds the formula when output is excluded from the total basis", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 17582, inputCached: 6912, output: 21, reportedTotal: 24515, reportedTotalIncludesCachedInput: true });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      expect(session.output).toBe(21);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Native codex ignores cacheCreated; verified input is reportedTotal - output.
      const verified = computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: true, cacheCreatedComplete: true, reportedInputComplete: true, inputNew: 17582, inputCached: 6912, cacheCreated: 0, output: 21, reportedTotal: 24515, reportedTotalIncludesCachedInput: true }));
      expect(verified).toBeCloseTo((6912 / (24515 - 21)) * 100, 6);
    }));

    it("withholds the formula when only one input counter is present", () => scenario((_db, _report, add, since) => {
      const id = add({ inputNew: 50, inputCached: 50, cacheCreated: 0 });
      const session = _db.sessionSummariesSince(since(7)).find(entry => entry.id === id)!;
      // Live summary: held regardless.
      expect(session.usageSourceCount).toBe(1);
      expect(computeCachePercentFromCounters(session)).toBeUndefined();
      // Synthetic with a missing input counter: cache-read alone is insufficient.
      expect(computeCachePercentFromCounters(synthetic({ ...session, cacheReadComplete: true, inputNewComplete: false, cacheCreatedComplete: false, inputNew: undefined, cacheCreated: undefined, inputCached: 50, usageSource: "claude-otlp-metrics-v2", provider: "claude" }))).toBeUndefined();
    }));
  });
});
