import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { treatmentComparisons } from "../src/report.js";
import { GrokJsonUsageParser, isGrokHeadless, isGrokJsonSingle, parseGrokOtlpMetricSamples, parseGrokOtlpMetrics, startGrokMetricsReceiver, supportsGrokExternalOtelVersion } from "../src/telemetry/grok.js";
import { cleanup, grokOtlpFixture, temporaryPaths } from "./helpers.js";

describe("Grok JSON usage telemetry", () => {
  it("retains only the numeric top-level usage object", () => {
    const parser = new GrokJsonUsageParser();
    parser.accept('{\n  "text": "private output",\n  "thought": "private reasoning",\n  "usage": {\n    "input_tokens": 7');
    parser.accept('542,\n    "cache_read_input_tokens": 11520,\n    "cache_creation_input_tokens": 0,\n    "output_tokens": 57,\n    "reasoning_tokens": 41,\n    "total_tokens": 19119\n  },\n  "modelUsage": {\n    "private": {\n      "inputTokens": 999\n    }\n  }\n}\n');
    expect(parser.finish()).toEqual({ inputNew: 7542, inputCached: 11520, cacheCreated: 0, output: 57, reasoning: 41, reportedTotal: 19119, reportedTotalIncludesCachedInput: true });
  });

  it("observes only explicit JSON single-turn invocations", () => {
    expect(isGrokJsonSingle(["--output-format", "json", "--single", "test"])).toBe(true);
    expect(isGrokJsonSingle(["--output-format=json", "-p", "test"])).toBe(true);
    expect(isGrokJsonSingle(["--single", "test"])).toBe(false);
    expect(isGrokJsonSingle(["--output-format", "json", "test"])).toBe(false);
    expect(isGrokHeadless(["--prompt-file", "prompt.md"])).toBe(true);
    expect(isGrokHeadless(["--prompt-json={}"])).toBe(true);
    expect(isGrokHeadless([])).toBe(false);
  });

  it("parses documented content-free External OTEL v1 token counters", () => {
    const payload = grokOtlpFixture({ input: 46, cache_read: 34, output: 5, reasoning: 6 });
    expect(parseGrokOtlpMetrics(payload)).toEqual({ inputNew: 12, inputCached: 34, cacheCreated: 0, output: 5, reasoning: 6 });
    expect(parseGrokOtlpMetrics(grokOtlpFixture({ unknown: 999 }))).toBeUndefined();
    expect(parseGrokOtlpMetrics(grokOtlpFixture({ input: 12, cache_read: 34 }))).toBeUndefined();
  });

  it("keeps missing Grok categories unavailable through reports", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    try {
      database.createRun({ id: "grok-baseline", provider: "grok", mode: "observe", startedAt: now, endedAt: now, comparisonProfile: "grok-balanced-v1", collectionState: "collected", taskKind: "feature", outcome: "completed" });
      database.addUsage({ runId: "grok-baseline", observedAt: now, source: "grok-otlp-metrics-v2", inputNew: 100, inputCached: 0, cacheCreated: 0, output: 20, reasoning: 5 });
      database.createRun({ id: "grok-partial", provider: "grok", mode: "reduce", startedAt: now, endedAt: now, optimizationApplied: true, optimizationProfile: "grok-balanced-v1", comparisonProfile: "grok-balanced-v1", collectionState: "collected", taskKind: "feature", outcome: "completed" });
      const partial = parseGrokOtlpMetrics(grokOtlpFixture({ output: 7 }));
      expect(partial).toEqual({ cacheCreated: 0, output: 7 });
      expect(parseGrokOtlpMetricSamples(grokOtlpFixture({ output: 7 }, 2))?.cumulative).toEqual({ output: 7 });
      database.addUsage({ runId: "grok-partial", observedAt: now, source: "grok-otlp-metrics-v2", ...partial });

      const summaries = database.sessionSummariesSince("1970-01-01T00:00:00.000Z");
      expect(summaries.find((session) => session.id === "grok-partial")?.categoryMetricsComplete).toBe(false);
      const partialSummary = summaries.find((session) => session.id === "grok-partial");
      expect(partialSummary?.output).toBe(7);
      expect(partialSummary?.inputNew).toBeUndefined();
      expect(treatmentComparisons(summaries)).toMatchObject([{ tokenResult: "limited", reason: expect.stringContaining("category total unavailable") }]);
      expect(database.aggregateSince("1970-01-01T00:00:00.000Z").every((row) => row.inputNew === null && row.inputCached === null && row.cacheCreated === null && row.output === null && row.reasoning === null)).toBe(true);
    } finally {
      database.close();
      cleanup(paths);
    }
  });

  it("separates cumulative samples so repeated exports cannot overstate usage", () => {
    const cumulative = grokOtlpFixture({ input: 46, cache_read: 34, output: 5, reasoning: 6 }, 2);
    expect(parseGrokOtlpMetrics(cumulative)).toBeUndefined();
    expect(parseGrokOtlpMetricSamples(cumulative)?.cumulative).toEqual({ inputTotal: 46, inputCached: 34, output: 5, reasoning: 6 });
  });

  it("accepts only authenticated protobuf metrics and stores no payload attributes", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "grok-tty", provider: "grok", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startGrokMetricsReceiver(database, "grok-tty");
    expect(receiver.environment).toMatchObject({
      GROK_EXTERNAL_OTEL: "1",
      OTEL_METRICS_EXPORTER: "otlp",
      OTEL_LOGS_EXPORTER: "none",
      OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
      OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE: "delta",
      OTEL_METRICS_INCLUDE_SESSION_ID: "0",
      OTEL_LOG_USER_PROMPTS: "0",
      OTEL_LOG_TOOL_DETAILS: "0"
    });
    const response = await fetch(receiver.endpoint, {
      method: "POST",
      headers: { ...receiver.headers, "content-type": "application/x-protobuf" },
      body: grokOtlpFixture({ input: 46, cache_read: 34, output: 5, reasoning: 6 })
    });
    expect(response.status).toBe(200);
    const since = new Date(Date.now() - 60_000).toISOString();
    const aggregate = database.aggregateSince(since)[0];
    expect(aggregate).toMatchObject({
      provider: "grok", inputNew: null, inputCached: null, cacheCreated: null, output: null, reasoning: null
    });
    expect(aggregate.inputNew).toBeNull();
    expect(aggregate.output).toBeNull();
    const raw = database.sessionSummariesSince(since).find((session) => session.id === "grok-tty");
    expect(raw).toMatchObject({ inputNew: 12, inputCached: 34, cacheCreated: 0, output: 5, reasoning: 6 });
    expect(raw?.categoryMetricsComplete).toBe(false);
    const rejected = await fetch(receiver.endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-protobuf" },
      body: grokOtlpFixture({ input: 999 })
    });
    expect(rejected.status).toBe(404);
    await receiver.close();
    database.close();
    expect(fs.readFileSync(paths.databaseFile).toString("latin1")).not.toContain("person@example.test");
    cleanup(paths);
  });

  it("sums growing per-call delta usage without mistaking it for cumulative snapshots", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "grok-growing-context", provider: "grok", mode: "reduce", startedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startGrokMetricsReceiver(database, "grok-growing-context");
    const calls = [
      { input: 20_000, cache_read: 1_000, output: 200, reasoning: 80 },
      { input: 41_000, cache_read: 19_000, output: 120, reasoning: 60 },
      { input: 47_000, cache_read: 22_000, output: 350, reasoning: 40 }
    ];
    for (const call of calls) {
      const response = await fetch(receiver.endpoint, {
        method: "POST",
        headers: { ...receiver.headers, "content-type": "application/x-protobuf" },
        body: grokOtlpFixture(call)
      });
      expect(response.status).toBe(200);
    }
    const since = new Date(Date.now() - 60_000).toISOString();
    const aggregate = database.aggregateSince(since)[0];
    expect(aggregate).toMatchObject({
      provider: "grok",
      inputNew: null,
      inputCached: null,
      output: null,
      reasoning: null
    });
    expect(aggregate.inputNew).toBeNull();
    expect(aggregate.inputCached).toBeNull();
    const raw = database.sessionSummariesSince(since).find((session) => session.id === "grok-growing-context");
    expect(raw).toMatchObject({
      inputNew: 66_000,
      inputCached: 42_000,
      output: 670,
      reasoning: 180
    });
    expect(raw?.categoryMetricsComplete).toBe(false);
    await receiver.close();
    database.close();
    cleanup(paths);
  });

  it("gates TTY/TUI telemetry to the documented Grok Build version", () => {
    expect(supportsGrokExternalOtelVersion("1.0.3")).toBe(true);
    expect(supportsGrokExternalOtelVersion("1.1.0")).toBe(true);
    expect(supportsGrokExternalOtelVersion("1.0.2")).toBe(false);
    expect(supportsGrokExternalOtelVersion(undefined)).toBe(false);
  });
});
