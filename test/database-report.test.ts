import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { buildLatestSummaryReport, buildReport, filterReportByProvider, reportDiagnosticsMarkdown, reportMarkdown, reportComparisonSummaryMarkdown as reportSummaryMarkdown, treatmentComparisons } from "../src/report.js";
import type { PricingProfile, SessionSummary } from "../src/types.js";
import { renderSessions } from "../src/sessions.js";
import { cleanup, temporaryPaths } from "./helpers.js";

describe("aggregate reporting", () => {
  it("limits every report view to one provider and keeps an explicit empty state", () => {
    const complete = {
      generatedAt: "now",
      since: "then",
      rows: [
        { provider: "codex" as const, mode: "observe" as const, optimizationApplied: false, taskKind: "unknown" as const, sessions: 1, completed: 0, rework: 0, abandoned: 0, durationSeconds: 1, inputNew: 1, inputCached: 0, cacheCreated: 0, output: 1, reasoning: 0, modelCalls: 1, reportedTotal: 2, compactions: 0, retries: 0 },
        { provider: "claude" as const, mode: "observe" as const, optimizationApplied: false, taskKind: "unknown" as const, sessions: 1, completed: 0, rework: 0, abandoned: 0, durationSeconds: 1, inputNew: 1, inputCached: 0, cacheCreated: 0, output: 1, reasoning: 0, modelCalls: 1, reportedTotal: 2, compactions: 0, retries: 0 }
      ],
      coverage: [
        { provider: "codex" as const, sessions: 1, measuredSessions: 1, unavailableSessions: 0 },
        { provider: "claude" as const, sessions: 1, measuredSessions: 1, unavailableSessions: 0 }
      ],
      comparisons: [],
      sessions: []
    };
    const codex = filterReportByProvider(complete, "codex");
    expect(codex.rows.map((row) => row.provider)).toEqual(["codex"]);
    expect(codex.coverage.map((row) => row.provider)).toEqual(["codex"]);
    expect(reportSummaryMarkdown(codex)).not.toContain("claude:");

    const grok = filterReportByProvider(complete, "grok");
    expect(grok.coverage).toEqual([{ provider: "grok", sessions: 0, measuredSessions: 0, unavailableSessions: 0 }]);
    expect(reportSummaryMarkdown(grok)).toContain("TokenPilot · Grok");
    expect(reportSummaryMarkdown(grok)).toContain("sem comparação cache-aware medida");
    expect(reportSummaryMarkdown(grok)).not.toContain("USD");
  });
  const pricedCodex: PricingProfile = {
    id: "codex-local-example",
    provider: "codex",
    version: "2026-08-14",
    label: "Manually verified example",
    currency: "USD",
    rates: {
      inputUsdPerMillion: 10,
      cachedInputUsdPerMillion: 1,
      cacheCreationUsdPerMillion: 20,
      outputUsdPerMillion: 30,
      reasoningUsdPerMillion: 40
    }
  };

  function pricedSessions(taskKind: SessionSummary["taskKind"] = "feature", profile = pricedCodex): SessionSummary[] {
    return (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `${mode}-${index}`,
      provider: "codex" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "codex-balanced-v1" : undefined,
      comparisonProfile: "codex-balanced-v1",
      taskKind,
      outcome: "completed" as const,
      durationSeconds: mode === "observe" ? 20 : 15,
      inputNew: mode === "observe" ? 1_000_000 : 500_000,
      inputCached: mode === "observe" ? 1_000_000 : 500_000,
      cacheCreated: 0,
      output: mode === "observe" ? 1_000_000 : 500_000,
      reasoning: mode === "observe" ? 1_000_000 : 500_000,
      measurementBasis: "token-pressure" as const,
      pricingCompatible: true,
      pricingProfile: profile,
      compactions: 0,
      retries: 0
    })));
  }

  it("returns an empty report without creating telemetry state", () => {
    const paths = temporaryPaths();
    const report = buildReport(paths, 7);
    expect(report).toMatchObject({ rows: [], coverage: [], comparisons: [] });
    expect(fs.existsSync(paths.dataDir)).toBe(false);
    expect(fs.existsSync(paths.databaseFile)).toBe(false);
    cleanup(paths);
  });

  it("finds the latest comparable result across all recorded history", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1_000).toISOString();
    database.createRun({ id: "old-observe", provider: "codex", mode: "observe", startedAt: old, endedAt: old, comparisonProfile: "codex-balanced-v1", collectionState: "collected", taskKind: "feature", outcome: "completed" });
    database.addUsage({ runId: "old-observe", observedAt: old, source: "codex-otlp-metrics-v1", inputNew: 100, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0 });
    database.createRun({ id: "old-treatment", provider: "codex", mode: "reduce", startedAt: old, endedAt: old, optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", collectionState: "collected", taskKind: "feature", outcome: "completed" });
    database.addUsage({ runId: "old-treatment", observedAt: old, source: "codex-otlp-metrics-v1", inputNew: 50, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0 });
    database.close();

    expect(buildReport(paths, 365).comparisons).toHaveLength(0);
    const summary = reportSummaryMarkdown(filterReportByProvider(buildLatestSummaryReport(paths), "codex"));
    expect(summary).toContain("variação cache-aware medida — 50% a menos (preliminar)");
    cleanup(paths);
  });

  it("reserves reduction language for formal quality-equivalence evidence", () => {
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "codex", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: [{
        provider: "codex",
        taskKind: "feature",
        optimizationProfile: "codex-balanced-v3",
        metricLabel: "category total",
        totalSource: "category total",
        baselineSessions: 5,
        treatmentSessions: 5,
        tokenReductionPercent: 50,
        readiness: "ready",
        tokenResult: "validated-reduction",
        qualityObservation: "observed-not-degraded",
        qualityEvidence: "formal-equivalence",
        baselineSessionIds: ["baseline"],
        treatmentSessionIds: ["treatment"]
      }]
    });
    expect(summary).toContain("redução cache-aware validada — 50% a menos");
    expect(summary).not.toContain("preliminar");
  });

  it("groups only counts by provider, mode, and task kind while holding aggregate numeric totals null", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "run-1", provider: "codex", mode: "observe", startedAt: now, endedAt: now, exitCode: 0, optimizationApplied: false, collectionState: "pending", taskKind: "bugfix", outcome: "completed" });
    database.addUsage({ runId: "run-1", observedAt: now, source: "codex", inputNew: 10, inputCached: 100, output: 4, reportedTotal: 114 });
    database.addEvent({ runId: "run-1", observedAt: now, source: "codex", type: "retry", count: 1 });
    const raw = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString());
    database.close();

    const report = buildReport(paths, 7);
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({ provider: "codex", optimizationApplied: false, taskKind: "bugfix", sessions: 1, inputNew: null, inputCached: null, cacheCreated: null, output: null, reasoning: null, modelCalls: null, reportedTotal: null, retries: 1 });
    expect(report.coverage).toEqual([{ provider: "codex", sessions: 1, measuredSessions: 1, unavailableSessions: 0 }]);
    expect(reportMarkdown(report)).toContain("codex");
    expect(raw).toMatchObject([{ id: "run-1", inputNew: 10, inputCached: 100, output: 4, reportedTotal: 114 }]);
    cleanup(paths);
  });

  it("retains the versioned Grok JSON source as a cache-inclusive provider total while holding completeness claims false", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "grok-legacy", provider: "grok", mode: "observe", startedAt: now, endedAt: now, collectionState: "collected", taskKind: "benchmark", outcome: "completed" });
    database.addUsage({ runId: "grok-legacy", observedAt: now, source: "grok-cli-json-usage-v1", inputNew: 10, inputCached: 90, cacheCreated: 0, output: 0, reportedTotal: 100 });
    const raw = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString());
    expect(raw).toMatchObject([{ reportedTotal: 100, reportedTotalIncludesCachedInput: false, categoryMetricsComplete: false, measurementBasis: undefined, cacheReadComplete: false, inputNewComplete: false, cacheCreatedComplete: false, outputComplete: false, reportedInputComplete: false }]);
    const aggregate = database.aggregateSince(new Date(Date.now() - 60_000).toISOString());
    expect(aggregate[0]).toMatchObject({ inputNew: null, inputCached: null, cacheCreated: null, output: null, reasoning: null, modelCalls: null, reportedTotal: null });
    const audited = database.auditableSessionsSince(new Date(Date.now() - 60_000).toISOString());
    expect(audited).toMatchObject([{ id: "grok-legacy", totalSource: "none", measurementBasis: "category-counters" }]);
    database.close();
    cleanup(paths);
  });

  it("normalizes legacy Grok OTLP full input without rewriting stored history while holding aggregate totals null", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "grok-otel-v1", provider: "grok", mode: "observe", startedAt: now, endedAt: now, collectionState: "collected", taskKind: "research", outcome: "completed" });
    database.addUsage({ runId: "grok-otel-v1", observedAt: now, source: "grok-otlp-metrics-v1", inputNew: 46, inputCached: 34, cacheCreated: 0, output: 5, reasoning: 6 });
    expect(database.aggregateSince(new Date(Date.now() - 60_000).toISOString())[0]).toMatchObject({ inputNew: null, inputCached: null, cacheCreated: null, output: null, reasoning: null, modelCalls: null, reportedTotal: null });
    const raw = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString());
    expect(raw[0]).toMatchObject({ inputNew: 12, inputCached: 34, cacheCreated: 0, output: 5, reasoning: 6, categoryMetricsComplete: false, cacheReadComplete: false, inputNewComplete: false, cacheCreatedComplete: false, outputComplete: false, reportedInputComplete: false, measurementBasis: undefined });
    database.close();
    cleanup(paths);
  });

  it("compares matched treatment sessions by median and variation without crossing providers", () => {
    const comparisons = treatmentComparisons([
      { id: "observe-1", provider: "codex", mode: "observe", optimizationApplied: false, comparisonProfile: "codex-balanced-v1", taskKind: "bugfix", outcome: "completed", durationSeconds: 20, inputNew: 100, inputCached: 500, cacheCreated: 0, output: 20, reasoning: 80, compactions: 0, retries: 0 },
      { id: "observe-2", provider: "codex", mode: "observe", optimizationApplied: false, comparisonProfile: "codex-balanced-v1", taskKind: "bugfix", outcome: "completed", durationSeconds: 40, inputNew: 200, inputCached: 400, cacheCreated: 0, output: 20, reasoning: 80, compactions: 0, retries: 1 },
      { id: "balanced-1", provider: "codex", mode: "balanced", optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", taskKind: "bugfix", outcome: "completed", durationSeconds: 25, inputNew: 75, inputCached: 450, cacheCreated: 0, output: 15, reasoning: 60, compactions: 0, retries: 0 },
      { id: "other-provider", provider: "claude", mode: "balanced", optimizationApplied: true, optimizationProfile: "claude-balanced-v1", taskKind: "bugfix", outcome: "completed", durationSeconds: 25, inputNew: 1, inputCached: 1, cacheCreated: 0, output: 1, reasoning: 1, compactions: 0, retries: 0 }
    ]);
    expect(comparisons).toHaveLength(2);
    expect(comparisons.find((comparison) => comparison.provider === "claude")).toMatchObject({ tokenResult: "incomparable", reason: expect.stringContaining("no comparable baseline") });
    expect(comparisons.find((comparison) => comparison.provider === "codex")).toMatchObject({
      provider: "codex",
      optimizationProfile: "codex-balanced-v1",
      baselineSessions: 2,
      treatmentSessions: 1,
      treatmentRecordedTokens: 540,
      baselineExpectedTreatmentTokens: 620,
      estimatedTokensAvoided: 80,
      tokenReductionPercent: 80 / 620 * 100,
      tokenPressureDeltaPercent: (90 - 170) / 170 * 100,
      latencyDeltaSeconds: -5,
      latencyDeltaPercent: -(5 / 30) * 100,
      latencyResult: "faster",
      readiness: "preliminary",
      tokenResult: "preliminary-signal"
    });
  });

  it("does not manufacture a reduction when cache reads make the complete category total larger", () => {
    const sessions = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `${mode}-${index}`,
      provider: "grok" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "grok-balanced-v1" : undefined,
      comparisonProfile: "grok-balanced-v1",
      taskKind: "feature" as const,
      outcome: "unknown" as const,
      durationSeconds: 10,
      inputNew: mode === "observe" ? 100 : 70,
      // A radically different cache-read value must not manufacture a saving.
      inputCached: mode === "observe" ? 1 : 100_000,
      cacheCreated: 0,
      output: 0,
      reasoning: 0,
      compactions: 0,
      retries: 0
    })));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      baselineExpectedTreatmentTokens: 505,
      treatmentRecordedTokens: 500350,
      estimatedTokensAvoided: -499845,
      readiness: "ready",
      tokenResult: "preliminary-signal"
    });
    expect(comparison.tokenReductionPercent).toBeLessThan(0);
    const summary = reportSummaryMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [{ provider: "grok", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }], comparisons: [comparison] });
    expect(summary).toContain("% a mais");
    expect(summary).not.toContain("% a menos");
  });

  it("labels a flat category total with moved new input as cache-shift, including for Claude", () => {
    const sessions: SessionSummary[] = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `${mode}-${index}`,
      provider: "claude" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "claude-balanced-v2" : undefined,
      comparisonProfile: "claude-balanced-v2",
      taskKind: "feature" as const,
      outcome: "completed" as const,
      durationSeconds: 5,
      inputNew: mode === "observe" ? 7_543 : 120,
      inputCached: mode === "observe" ? 11_520 : 18_944,
      cacheCreated: 0,
      output: mode === "observe" ? 64 : 48,
      reasoning: 0,
      categoryMetricsComplete: true,
      measurementBasis: "token-pressure" as const,
      compactions: 0,
      retries: 0
    })));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      totalSource: "category total",
      baselineMedianComparableTotal: 19_127,
      treatmentMedianComparableTotal: 19_112,
      tokenResult: "cache-shift",
      estimatedTokensAvoided: undefined,
      estimatedUsdAvoided: undefined
    });
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "claude", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: [comparison]
    });
    expect(summary).toContain("cache-shift — sem redução comprovada");
    expect(summary).not.toContain("95.635 → 95.560 tokens");
    expect(summary).not.toContain("97.4%");
    expect(summary).not.toContain("97,4%");
    expect(summary).not.toContain("USD");
    const serialized = JSON.stringify(comparison);
    expect(serialized).not.toContain("estimatedTokensAvoided");
    expect(serialized).not.toContain("tokenReductionPercent");
    expect(serialized).not.toContain("estimatedUsdAvoided");

    const increased = sessions.map((session) => session.mode === "observe" ? session : { ...session, output: 64 });
    const [rejected] = treatmentComparisons(increased);
    expect(rejected.tokenResult).not.toBe("cache-shift");
    expect(rejected.tokenReductionPercent).toBeLessThan(0);
    expect(reportSummaryMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [{ provider: "claude", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }], comparisons: [rejected] }))
      .toContain("política de redução reprovada — <0,1% a mais");
  });

  it("labels a flat total with cached input replaced by new input as reverse cache-shift", () => {
    const sessions: SessionSummary[] = (["observe", "balanced"] as const).map((mode) => ({
      id: `reverse-${mode}`,
      provider: "claude",
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "claude-balanced-v4" : undefined,
      comparisonProfile: "claude-balanced-v4",
      taskKind: "benchmark",
      outcome: "completed",
      durationSeconds: 5,
      inputNew: mode === "observe" ? 9_658 : 34_182,
      inputCached: mode === "observe" ? 24_832 : 320,
      cacheCreated: 0,
      output: mode === "observe" ? 497 : 392,
      reasoning: 0,
      categoryMetricsComplete: true,
      compactions: 0,
      retries: 0
    }));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      baselineMedianComparableTotal: 34_987,
      treatmentMedianComparableTotal: 34_894,
      tokenResult: "cache-shift",
      estimatedTokensAvoided: undefined,
      tokenReductionPercent: undefined
    });
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "claude", sessions: 2, measuredSessions: 2, unavailableSessions: 0 }],
      comparisons: [comparison]
    });
    expect(summary).toContain("cache-shift — sem redução comprovada");
  });

  it("keeps observed non-degraded outcomes preliminary without formal quality evidence", () => {
    const sessions: SessionSummary[] = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `claude-${mode}-${index}`,
      provider: "claude" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "claude-balanced-v2" : undefined,
      comparisonProfile: "claude-balanced-v2",
      taskKind: "feature" as const,
      outcome: "completed" as const,
      durationSeconds: 4,
      inputNew: mode === "observe" ? 100 : 50,
      inputCached: 10,
      cacheCreated: 0,
      output: 10,
      reasoning: 0,
      categoryMetricsComplete: true,
      measurementBasis: "token-pressure" as const,
      compactions: 0,
      retries: 0
    })));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      totalSource: "category total",
      qualityObservation: "observed-not-degraded",
      qualityEvidence: "observed-outcomes",
      baselineCompletionRate: 1,
      treatmentCompletionRate: 1,
      baselineReworkRate: 0,
      treatmentReworkRate: 0,
      baselineAbandonmentRate: 0,
      treatmentAbandonmentRate: 0,
      tokenResult: "preliminary-signal",
      tokenReductionPercent: 100 / 120 * 50
    });
  });

  it("keeps an unclassified cohort directional instead of claiming formal quality", () => {
    const sessions = pricedSessions().map((session) => ({ ...session, outcome: "unknown" as const }));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      readiness: "ready",
      qualityObservation: "unknown",
      qualityEvidence: "observed-outcomes",
      tokenResult: "preliminary-signal",
      reason: expect.stringContaining("quality observation unavailable")
    });
    expect(comparison.baselineExpectedTreatmentTokens).toBe(15_000_000);
    expect(comparison.estimatedTokensAvoided).toBe(7_500_000);
    expect(comparison.tokenReductionPercent).toBe(50);
    expect(comparison.baselineExpectedUsd).toBeUndefined();
    expect(comparison.estimatedUsdAvoided).toBeUndefined();
    const serialized = JSON.stringify(comparison);
    expect(serialized).toContain("baselineExpectedTreatmentTokens");
    expect(serialized).toContain("estimatedTokensAvoided");
    expect(serialized).not.toContain("estimatedUsdAvoided");
    expect(reportMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [], comparisons: [comparison] })).not.toContain("$");
    expect(reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "codex", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: [comparison]
    })).toContain("variação cache-aware medida — 50% a menos (preliminar)");
  });

  it("marks an observed quality degradation when treatment outcomes have more rework", () => {
    const sessions = pricedSessions().map((session) => ({
      ...session,
      outcome: session.mode === "balanced" ? "rework" as const : "completed" as const
    }));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      readiness: "ready",
      qualityObservation: "degraded",
      qualityEvidence: "observed-outcomes",
      baselineCompletionRate: 1,
      treatmentCompletionRate: 0,
      baselineReworkRate: 0,
      treatmentReworkRate: 1,
      tokenResult: "preliminary-signal",
      reason: expect.stringContaining("observed quality degraded")
    });
    expect(comparison.baselineExpectedTreatmentTokens).toBe(15_000_000);
    expect(comparison.estimatedTokensAvoided).toBe(7_500_000);
    expect(comparison.estimatedUsdAvoided).toBeUndefined();
    const serialized = JSON.stringify(comparison);
    expect(serialized).toContain("estimatedTokensAvoided");
    expect(serialized).not.toContain("estimatedUsdAvoided");
    const markdown = reportMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [], comparisons: [comparison] });
    expect(markdown).toContain("quality degraded");
    expect(markdown).not.toContain("$");
    expect(reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "codex", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: [comparison]
    })).toContain("variação cache-aware medida — 50% a menos (qualidade observada degradada)");
  });

  it("keeps the provider skill summary to the latest policy and one concise block", () => {
    const sessions: SessionSummary[] = ["v1", "v2"].flatMap((version) => (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `${version}-${mode}-${index}`,
      provider: "codex" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? `codex-balanced-${version}` : undefined,
      comparisonProfile: `codex-balanced-${version}`,
      taskKind: "research" as const,
      outcome: "completed" as const,
      durationSeconds: mode === "observe" ? 10 : 9,
      inputNew: mode === "observe" ? 100 : version === "v1" ? 90 : 80,
      inputCached: 10,
      cacheCreated: 0,
      output: 10,
      reasoning: 0,
      categoryMetricsComplete: true,
      compactions: 0,
      retries: 0
    }))));
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "codex", sessions: 20, measuredSessions: 20, unavailableSessions: 0 }],
      comparisons: treatmentComparisons(sessions)
    });
    expect(summary).toContain("TokenPilot · Codex");
    expect(summary).toContain("variação cache-aware medida — 16,7% a menos (preliminar)");
    expect(summary).not.toContain("600 → 500 tokens");
    expect(summary).not.toContain("550 tokens");
    expect(summary).not.toContain("USD");
    expect(summary).not.toContain("per comparable session");
  });

  it("selects the most recently measured comparison instead of the highest profile version", () => {
    const pair = (profile: string, startedAt: string, treatmentInput: number): SessionSummary[] => ([
      { id: `${profile}-observe`, startedAt, provider: "codex", mode: "observe", optimizationApplied: false, comparisonProfile: profile, taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 100, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: true, compactions: 0, retries: 0 },
      { id: `${profile}-treatment`, startedAt, provider: "codex", mode: "reduce", optimizationApplied: true, optimizationProfile: profile, comparisonProfile: profile, taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: treatmentInput, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: true, compactions: 0, retries: 0 }
    ]);
    const comparisons = treatmentComparisons([
      ...pair("codex-balanced-v9", "2026-08-17T10:00:00.000Z", 90),
      ...pair("codex-balanced-v1", "2026-08-18T10:00:00.000Z", 50)
    ]);
    const summary = reportSummaryMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [{ provider: "codex", sessions: 4, measuredSessions: 4, unavailableSessions: 0 }], comparisons });
    expect(summary).toContain("variação cache-aware medida — 50% a menos (preliminar)");
    expect(summary).not.toContain("10% a menos");
  });

  it("shows Grok TTY coverage as limited rather than estimating zero", () => {
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "grok", sessions: 3, measuredSessions: 0, unavailableSessions: 3 }],
      comparisons: []
    });
    expect(summary).toContain("TokenPilot · Grok");
    expect(summary).toContain("sem comparação cache-aware medida");
    expect(summary).not.toContain("0.0% reduction");
    expect(summary).not.toContain("0% a menos");
  });

  it("includes an in-progress Grok TTY session that already published counters", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({
      id: "grok-live",
      provider: "grok",
      mode: "observe",
      startedAt: now,
      comparisonProfile: "grok-balanced-v4",
      collectionState: "pending",
      taskKind: "unknown",
      outcome: "unknown"
    });
    database.addUsage({ runId: "grok-live", observedAt: now, source: "grok-otlp-metrics-v2", inputNew: 80, inputCached: 20, cacheCreated: 0, output: 10, reasoning: 5 });
    database.close();

    const reader = new TelemetryDatabase(paths, { readOnly: true });
    const summaries = reader.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString());
    reader.close();
    expect(summaries).toMatchObject([{ id: "grok-live", inputNew: 80, output: 10 }]);
    cleanup(paths);
  });

  it("shows the cache-aware Grok variation for a preliminary unknown pair", () => {
    const sessions: SessionSummary[] = (["observe", "balanced"] as const).map((mode) => ({
      id: `grok-${mode}`,
      provider: "grok" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "grok-balanced-v5" : undefined,
      comparisonProfile: "grok-balanced-v5",
      taskKind: "unknown" as const,
      outcome: "unknown" as const,
      durationSeconds: 20,
      inputNew: mode === "observe" ? 200 : 80,
      inputCached: 20,
      cacheCreated: 0,
      output: 10,
      reasoning: 5,
      categoryMetricsComplete: true,
      compactions: 0,
      retries: 0
    }));
    const summary = reportSummaryMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [{
        provider: "grok" as const,
        mode: "balanced" as const,
        optimizationApplied: true,
        optimizationProfile: "grok-balanced-v5",
        taskKind: "unknown" as const,
        sessions: 1,
        completed: 0,
        rework: 0,
        abandoned: 0,
        durationSeconds: 20,
        inputNew: 80,
        inputCached: 20,
        cacheCreated: 0,
        output: 10,
        reasoning: 5,
        modelCalls: 0,
        reportedTotal: 0,
        compactions: 0,
        retries: 0
      }],
      coverage: [{ provider: "grok", sessions: 2, measuredSessions: 2, unavailableSessions: 0 }],
      comparisons: treatmentComparisons(sessions)
    });
    expect(summary).toContain("TokenPilot · Grok");
    expect(summary).toContain("variação cache-aware medida — 52,2% a menos (preliminar)");
    expect(summary).not.toContain("tokens usados");
    expect(summary).not.toContain("235 → 115 tokens");
  });

  it("does not add Codex or Grok reasoning detail on top of output counters", () => {
    for (const provider of ["codex", "grok"] as const) {
      const sessions: SessionSummary[] = ([
        { id: "observe", mode: "observe", inputNew: 100, output: 10 },
        { id: "treatment", mode: "balanced", inputNew: 80, output: 8 }
      ] as const).map(({ id, mode, inputNew, output }) => ({
        id,
        provider,
        mode,
        optimizationApplied: mode === "balanced",
        optimizationProfile: mode === "balanced" ? `${provider}-balanced-v1` : undefined,
        comparisonProfile: `${provider}-balanced-v1`,
        taskKind: "feature",
        outcome: "completed",
        durationSeconds: 1,
        inputNew,
        inputCached: 20,
        cacheCreated: 0,
        output,
        reasoning: 4,
        categoryMetricsComplete: true,
        compactions: 0,
        retries: 0
      }));

      expect(treatmentComparisons(sessions)).toMatchObject([{
        baselineMedianComparableTotal: 130,
        treatmentMedianComparableTotal: 108,
        baselineMedianTokenPressure: 110,
        treatmentMedianTokenPressure: 88
      }]);
    }
  });

  it("keeps the latest measured result when a shorter window is empty", () => {
    const sevenDaySessions = pricedSessions("research");
    const last7Days = {
      generatedAt: "now",
      since: "seven-days-ago",
      rows: [],
      coverage: [{ provider: "codex" as const, sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: treatmentComparisons(sevenDaySessions)
    };
    const last24Hours = {
      generatedAt: "now",
      since: "twenty-four-hours-ago",
      rows: [],
      coverage: [{ provider: "codex" as const, sessions: 1, measuredSessions: 1, unavailableSessions: 0 }],
      comparisons: []
    };
    expect(last24Hours.comparisons).toHaveLength(0);
    const summary = reportSummaryMarkdown(last7Days);
    expect(summary).toContain("variação cache-aware medida — 50% a menos (preliminar)");
    expect(summary).not.toContain("últimas 24 horas");
    expect(summary).not.toContain("7 dias");
    expect(summary).not.toContain("USD");
    expect(summary).not.toContain("Latency");
  });

  it("does not replace the latest comparison with raw totals from an unmatched recent session", () => {
    const last7Days = {
      generatedAt: "now",
      since: "seven-days-ago",
      rows: [],
      coverage: [{ provider: "grok" as const, sessions: 10, measuredSessions: 10, unavailableSessions: 0 }],
      comparisons: treatmentComparisons(pricedSessions("research").map((session) => ({ ...session, provider: "grok" as const })))
    };
    const last24Hours = {
      generatedAt: "now",
      since: "twenty-four-hours-ago",
      rows: [{
        provider: "grok" as const,
        mode: "observe" as const,
        optimizationApplied: false,
        taskKind: "unknown" as const,
        sessions: 1,
        completed: 0,
        rework: 0,
        abandoned: 0,
        durationSeconds: 12,
        inputNew: 80,
        inputCached: 20,
        cacheCreated: 0,
        output: 10,
        reasoning: 5,
        modelCalls: 1,
        reportedTotal: 115,
        compactions: 0,
        retries: 0
      }],
      coverage: [{ provider: "grok" as const, sessions: 1, measuredSessions: 1, unavailableSessions: 0 }],
      comparisons: [{
        provider: "grok" as const,
        taskKind: "unknown" as const,
        optimizationProfile: "none",
        metricLabel: "none" as const,
        totalSource: "none" as const,
        baselineSessions: 1,
        treatmentSessions: 0,
        readiness: "unavailable" as const,
        tokenResult: "incomparable" as const,
        qualityResult: "unknown" as const,
        reason: "measured sessions exist, but no matched baseline and treatment cohort exists",
        baselineSessionIds: ["cd67060e"],
        treatmentSessionIds: []
      }]
    };
    expect(last24Hours.rows).toHaveLength(1);
    const summary = reportSummaryMarkdown(last7Days);
    expect(summary).toContain("variação cache-aware medida — 50% a menos (preliminar)");
    expect(summary).not.toContain("115 tokens usados");
    expect(summary).not.toContain("USD");
  });

  it("does not call increased complete totals a reduction", () => {
    const sessions = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `${mode}-${index}`,
      provider: "claude" as const,
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "claude-balanced-v2" : undefined,
      comparisonProfile: "claude-balanced-v2",
      taskKind: "research" as const,
      outcome: "unknown" as const,
      durationSeconds: 10,
      inputNew: mode === "observe" ? 100 : 120,
      inputCached: 0,
      cacheCreated: 0,
      output: 0,
      reasoning: 0,
      compactions: 0,
      retries: 0
    })));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({
      estimatedTokensAvoided: -100,
      readiness: "ready",
      tokenResult: "preliminary-signal"
    });
    expect(comparison.tokenReductionPercent).toBe(-20);
    const summary = reportSummaryMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [{ provider: "claude", sessions: 10, measuredSessions: 10, unavailableSessions: 0 }], comparisons: [comparison] });
    expect(summary).toContain("política de redução reprovada — 20% a mais");
    expect(summary).not.toContain("variação cache-aware medida");
  });

  it("does not validate when aggregate use falls but the treatment median rises", () => {
    const baseline: SessionSummary[] = Array.from({ length: 5 }, (_, index) => ({
      id: `baseline-${index}`,
      provider: "codex",
      mode: "observe",
      optimizationApplied: false,
      comparisonProfile: "codex-balanced-v2",
      taskKind: "research",
      outcome: "completed",
      durationSeconds: 1,
      inputNew: 100,
      inputCached: 0,
      cacheCreated: 0,
      output: 0,
      reasoning: 0,
      categoryMetricsComplete: true,
      compactions: 0,
      retries: 0
    }));
    const totals = [0, 0, 101, 101, 101];
    const treatment: SessionSummary[] = totals.map((inputNew, index) => ({
      ...baseline[index],
      id: `treatment-${index}`,
      mode: "balanced",
      optimizationApplied: true,
      optimizationProfile: "codex-balanced-v2",
      inputNew
    }));
    expect(treatmentComparisons([...baseline, ...treatment])).toMatchObject([{
      readiness: "ready",
      estimatedTokensAvoided: 197,
      tokenReductionPercent: -1,
      tokenResult: "preliminary-signal"
    }]);
  });

  it("calculates reproducible API-equivalent USD only from compatible categories", () => {
    const [comparison] = treatmentComparisons(pricedSessions());
    expect(comparison).toMatchObject({
      readiness: "ready",
      pricingProfile: { id: "codex-local-example", version: "2026-08-14" },
      baselineExpectedUsd: undefined,
      treatmentRecordedUsd: undefined,
      estimatedUsdAvoided: undefined,
      usdReductionPercent: undefined,
    });
  });

  it("does not compare sessions whose price snapshots differ, even when profile ids match", () => {
    const changed: PricingProfile = {
      ...pricedCodex,
      rates: { ...pricedCodex.rates, outputUsdPerMillion: 31 }
    };
    const baseline = pricedSessions().filter((session) => session.mode === "observe");
    const treatment = pricedSessions("feature", changed).filter((session) => session.mode === "balanced");
    expect(treatmentComparisons([...baseline, ...treatment])).toMatchObject([{ tokenResult: "incomparable", reason: expect.stringContaining("price snapshot split") }]);
  });

  it("keeps unknown and benchmark work preliminary even after five measured sessions per arm", () => {
    for (const taskKind of ["unknown", "benchmark"] as const) {
      const [comparison] = treatmentComparisons(pricedSessions(taskKind));
      expect(comparison).toMatchObject({ taskKind, baselineSessions: 5, treatmentSessions: 5, readiness: "preliminary", tokenResult: "preliminary-signal" });
    }
  });

  it("validates a matched real-work cohort at three sessions per arm but not two", () => {
    const sessions = pricedSessions("research");
    const twoPerArm = sessions.filter((session) => Number(session.id.split("-").at(-1)) < 2);
    const threePerArm = sessions.filter((session) => Number(session.id.split("-").at(-1)) < 3);
    expect(treatmentComparisons(twoPerArm)).toMatchObject([{ readiness: "preliminary", tokenResult: "preliminary-signal" }]);
    expect(treatmentComparisons(threePerArm)).toMatchObject([{ readiness: "ready", tokenResult: "preliminary-signal", baselineSessions: 3, treatmentSessions: 3 }]);
  });

  it("never converts a provider-reported total to USD without category metrics", () => {
    const sessions: SessionSummary[] = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 5 }, (_, index) => ({
      id: `total-${mode}-${index}`,
      provider: "codex",
      mode,
      optimizationApplied: mode === "balanced",
      optimizationProfile: mode === "balanced" ? "codex-balanced-v1" : undefined,
      comparisonProfile: "codex-balanced-v1",
      taskKind: "feature",
      outcome: "completed",
      durationSeconds: 1,
      inputNew: 0,
      inputCached: 0,
      cacheCreated: 0,
      output: 0,
      reasoning: 0,
      reportedTotal: mode === "observe" ? 100 : 50,
      reportedTotalIncludesCachedInput: true,
      categoryMetricsComplete: false,
      measurementBasis: "provider-total",
      pricingProfile: pricedCodex,
      pricingCompatible: false,
      compactions: 0,
      retries: 0
    })));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison).toMatchObject({ tokenResult: "preliminary-signal", baselineExpectedTreatmentTokens: 500, tokenReductionPercent: 50, baselineExpectedUsd: undefined, treatmentRecordedUsd: undefined, estimatedUsdAvoided: undefined });
  });

  it("stores the selected price profile inside the session record", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "price-snapshot", provider: "codex", mode: "observe", startedAt: now, pricingProfile: pricedCodex, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    expect(database.getRun("price-snapshot")).toMatchObject({ pricingProfile: pricedCodex });
    database.close();
    cleanup(paths);
  });

  it("renders audit evidence and distinguishes API-equivalent USD from a provider bill", () => {
    const comparisons = treatmentComparisons([
      { id: "observe", provider: "codex", mode: "observe", optimizationApplied: false, comparisonProfile: "codex-balanced-v1", taskKind: "benchmark", outcome: "completed", durationSeconds: 1, inputNew: 0, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, reportedTotal: 100, reportedTotalIncludesCachedInput: true, categoryMetricsComplete: false, measurementBasis: "provider-total", compactions: 0, retries: 0 },
      { id: "balanced", provider: "codex", mode: "balanced", optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", taskKind: "benchmark", outcome: "completed", durationSeconds: 1, inputNew: 0, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, reportedTotal: 80, reportedTotalIncludesCachedInput: true, categoryMetricsComplete: false, measurementBasis: "provider-total", compactions: 0, retries: 0 }
    ]);
    const markdown = reportMarkdown({ generatedAt: "now", since: "then", rows: [], coverage: [], comparisons });
    expect(markdown).toContain("## Matched audit comparisons");
    expect(markdown).toContain("baseline: observe");
    expect(markdown).toContain("## API-equivalent USD");
    expect(markdown).toContain("not a provider bill");
    expect(markdown).toContain("measured cache-aware variation");
  });

  it("does not compare a treatment with a baseline assigned to another policy version", () => {
    const comparisons = treatmentComparisons([
      { id: "old-observe", provider: "claude", mode: "observe", optimizationApplied: false, comparisonProfile: "claude-balanced-v1", taskKind: "feature", outcome: "unknown", durationSeconds: 10, inputNew: 100, inputCached: 0, cacheCreated: 0, output: 10, reasoning: 0, compactions: 0, retries: 0 },
      { id: "new-treatment", provider: "claude", mode: "balanced", optimizationApplied: true, optimizationProfile: "claude-balanced-v2", comparisonProfile: "claude-balanced-v2", taskKind: "feature", outcome: "unknown", durationSeconds: 10, inputNew: 50, inputCached: 0, cacheCreated: 0, output: 10, reasoning: 0, compactions: 0, retries: 0 }
    ]);
    expect(comparisons).toMatchObject([{ tokenResult: "incomparable", reason: expect.stringContaining("policy split") }]);
  });

  it("lists only content-free run metadata for optional classification", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "newer", provider: "grok", mode: "balanced", startedAt: now, optimizationApplied: true, optimizationProfile: "grok-balanced-v1", comparisonProfile: "grok-balanced-v1", collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    database.createRun({ id: "classified", provider: "claude", mode: "observe", startedAt: now, optimizationApplied: false, comparisonProfile: "claude-balanced-v2", collectionState: "pending", taskKind: "feature", outcome: "completed" });
    expect(database.recentRunsSince(new Date(Date.now() - 60_000).toISOString())).toHaveLength(2);
    expect(database.recentRunsSince(new Date(Date.now() - 60_000).toISOString(), true)).toMatchObject([{ id: "newer", provider: "grok", comparisonProfile: "grok-balanced-v1", taskKind: "unknown" }]);
    database.close();
    cleanup(paths);
  });

  it("lists auditable measured and unavailable sessions with closed reasons and no provider content", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "measured-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, comparisonProfile: "codex-balanced-v1", pricingProfile: pricedCodex, collectionState: "pending", taskKind: "feature", outcome: "completed" });
    database.addUsage({ runId: "measured-run", observedAt: now, source: "codex-otel-metrics-v1", inputNew: 10, inputCached: 20, cacheCreated: 1, output: 2, reasoning: 0 });
    database.markCollection("measured-run", "collected");
    database.createRun({ id: "grok-unavailable", provider: "grok", mode: "balanced", startedAt: now, endedAt: now, optimizationApplied: true, optimizationProfile: "grok-balanced-v1", collectionState: "unavailable", collectionReason: "grok-tty", taskKind: "unknown", outcome: "unknown" });
    database.createRun({ id: "pending-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });

    const rows = database.auditableSessionsSince(new Date(Date.now() - 60_000).toISOString());
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "measured-run", measurement: "measured", measurementBasis: "category-counters", totalSource: "category total", pricingSnapshot: "codex-local-example@2026-08-14" }),
      expect.objectContaining({ id: "grok-unavailable", measurement: "unavailable", totalSource: "none", unavailableReason: "grok-tty" }),
      expect.objectContaining({ id: "pending-run", measurement: "unavailable", unavailableReason: "collection-pending" })
    ]));
    expect(JSON.stringify(rows)).not.toMatch(/prompt|response|arguments|path|credential|secret-project/i);
    const output = renderSessions(rows);
    expect(output).toContain("measured");
    expect(output).toContain("unavailable");
    expect(output).toContain("grok-tty");
    expect(output).toContain("collection-pending");
    expect(output).not.toMatch(/prompt|response|arguments|path|credential|secret-project/i);
    database.close();
    cleanup(paths);
  });

  it("emits limited and incomparable as first-class JSON states", () => {
    const limited = treatmentComparisons([
      { id: "limited-treatment", provider: "codex", mode: "balanced", optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 0, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: false, compactions: 0, retries: 0 }
    ]);
    expect(limited).toMatchObject([{ tokenResult: "limited", totalSource: "none", reason: expect.stringContaining("category total unavailable") }]);

    const mixedBasis = treatmentComparisons([
      { id: "provider-total-baseline", provider: "codex", mode: "observe", optimizationApplied: false, comparisonProfile: "codex-balanced-v1", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 0, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, reportedTotal: 100, reportedTotalIncludesCachedInput: true, categoryMetricsComplete: false, compactions: 0, retries: 0 },
      { id: "category-treatment", provider: "codex", mode: "balanced", optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 40, inputCached: 10, cacheCreated: 0, output: 10, reasoning: 0, categoryMetricsComplete: true, compactions: 0, retries: 0 }
    ]);
    expect(mixedBasis).toMatchObject([{ tokenResult: "incomparable", reason: expect.stringContaining("mixed metric bases") }]);
  });

  it("diagnostics names policy splits, total fallback, and per-session unavailable reasons", () => {
    const policySplit = treatmentComparisons([
      { id: "old", provider: "claude", mode: "observe", optimizationApplied: false, comparisonProfile: "claude-balanced-v1", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 100, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: true, compactions: 0, retries: 0 },
      { id: "new", provider: "claude", mode: "balanced", optimizationApplied: true, optimizationProfile: "claude-balanced-v2", comparisonProfile: "claude-balanced-v2", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 50, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: true, compactions: 0, retries: 0 }
    ]);
    const markdown = reportDiagnosticsMarkdown({
      generatedAt: "now",
      since: "then",
      rows: [],
      coverage: [{ provider: "claude", sessions: 2, measuredSessions: 1, unavailableSessions: 1 }],
      comparisons: [...policySplit, ...treatmentComparisons([
        { id: "limited", provider: "codex", mode: "balanced", optimizationApplied: true, optimizationProfile: "codex-balanced-v1", comparisonProfile: "codex-balanced-v1", taskKind: "feature", outcome: "completed", durationSeconds: 1, inputNew: 0, inputCached: 0, cacheCreated: 0, output: 0, reasoning: 0, categoryMetricsComplete: false, compactions: 0, retries: 0 }
      ])],
      sessions: [{ id: "opaque", provider: "claude", startedAt: "now", mode: "observe", policy: "none", taskKind: "unknown", outcome: "unknown", measurement: "unavailable", measurementBasis: "none", totalSource: "none", unavailableReason: "otlp-missing" }]
    });
    expect(markdown).toContain("policy split");
    expect(markdown).toContain("provider total missing or unverified; category total unavailable");
    expect(markdown).toContain("opaque (claude): otlp-missing");
  });

  it("opens an existing report database without changing its file", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    database.close();
    const before = fs.statSync(paths.databaseFile).mtimeMs;
    const walFile = `${paths.databaseFile}-wal`;
    const walBefore = fs.existsSync(walFile) ? fs.statSync(walFile).mtimeMs : undefined;

    buildReport(paths, 7);

    expect(fs.statSync(paths.databaseFile).mtimeMs).toBe(before);
    expect(fs.existsSync(walFile)).toBe(walBefore !== undefined);
    if (walBefore !== undefined) expect(fs.statSync(walFile).mtimeMs).toBe(walBefore);
    cleanup(paths);
  });

  it("refuses a legacy WAL database rather than creating report sidecar files", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    database.close();
    const legacy = new DatabaseSync(paths.databaseFile);
    legacy.exec("PRAGMA journal_mode = WAL;");
    legacy.close();
    const before = fs.statSync(paths.databaseFile).mtimeMs;
    const walFile = `${paths.databaseFile}-wal`;
    const walBefore = fs.existsSync(walFile);

    expect(() => buildReport(paths, 7)).toThrow("legacy WAL database");
    expect(fs.statSync(paths.databaseFile).mtimeMs).toBe(before);
    expect(fs.existsSync(walFile)).toBe(walBefore);
    cleanup(paths);
  });
});
