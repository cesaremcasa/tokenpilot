import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { CodexExecJsonUsageParser, CodexExecTokenParser, isCodexExec, isCodexJsonExec, parseCodexOtlpMetricSamples, parseCodexOtlpMetrics, startCodexMetricsReceiver } from "../src/telemetry/codex.js";
import { cleanup, temporaryPaths } from "./helpers.js";

const payload = {
  resourceMetrics: [{
    resource: { attributes: [{ key: "user.email", value: { stringValue: "person@example.test" } }] },
    scopeMetrics: [{
      metrics: [{
        name: "codex.turn.token_usage",
        histogram: {
          aggregationTemporality: 1,
          dataPoints: [
            { attributes: [{ key: "token_type", value: { stringValue: "input" } }], sum: 100 },
            { attributes: [{ key: "token_type", value: { stringValue: "cached_input" } }], sum: 40 },
            { attributes: [{ key: "token_type", value: { stringValue: "cache_write_input" } }], sum: 5 },
            { attributes: [{ key: "token_type", value: { stringValue: "output" } }], sum: 15 },
            { attributes: [{ key: "token_type", value: { stringValue: "reasoning_output" } }], sum: 10 },
            { attributes: [{ key: "token_type", value: { stringValue: "total" } }], sum: 125 }
          ]
        }
      }]
    }]
  }]
};

describe("Codex non-interactive token total", () => {
  it("keeps only the provider-published numeric total across stream chunks", () => {
    const parser = new CodexExecTokenParser();
    parser.accept("user\nprivate response\ntokens u");
    parser.accept("sed\n7,6");
    parser.accept("75\n");
    expect(parser.finish()).toBe(7675);
  });

  it("rejects unlabelled or malformed output and leaves interactive Codex untouched", () => {
    const parser = new CodexExecTokenParser();
    parser.accept("tokens used\nnot a number\n7,675\n");
    expect(parser.finish()).toBeUndefined();
    expect(isCodexExec(["exec", "prompt"])).toBe(true);
    expect(isCodexExec(["--config", "x=1"])).toBe(false);
  });

  it("extracts only cache-aware numeric usage from Codex JSONL events", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept('{"type":"item.completed","item":{"type":"agent_message","text":"private output"}}\n{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":15,"reasoning_output_tokens":10,"cache_write_input_tokens":3}}\n');

    expect(parser.finish()).toEqual({
      inputNew: 60,
      inputCached: 40,
      output: 15,
      reportedTotal: 115,
      reportedTotalIncludesCachedInput: true
    });
  });

  it("reads usage after a private emoji is split across UTF-8 buffers", () => {
    const parser = new CodexExecJsonUsageParser();
    const item = Buffer.from('{"type":"item.completed","item":{"type":"agent_message","text":"private 🧪"}}\n', "utf8");
    const usage = Buffer.from('{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":15}}\n', "utf8");
    const split = item.indexOf("🧪") + 2;

    parser.accept(item.subarray(0, split));
    parser.accept(item.subarray(split));
    parser.accept(usage);

    expect(parser.finish()).toStrictEqual({
      inputNew: 60,
      inputCached: 40,
      output: 15,
      reportedTotal: 115,
      reportedTotalIncludesCachedInput: true
    });
  });

  it("uses the latest cumulative JSON receipt without summing repeated totals", () => {
    const parser = new CodexExecJsonUsageParser();
    for (const usage of [
      { input_tokens: 100, cached_input_tokens: 40, output_tokens: 15 },
      { input_tokens: 100, cached_input_tokens: 40, output_tokens: 15 },
      { input_tokens: 200, cached_input_tokens: 90, output_tokens: 25 }
    ]) parser.accept(JSON.stringify({ type: "turn.completed", usage }) + "\n");
    expect(parser.finish()).toEqual({ inputNew: 110, inputCached: 90, output: 25, reportedTotal: 225, reportedTotalIncludesCachedInput: true });
  });

  it("rejects cumulative JSON counters that decrease", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept('{"type":"turn.completed","usage":{"input_tokens":100,"output_tokens":15}}\n');
    parser.accept('{"type":"turn.completed","usage":{"input_tokens":90,"output_tokens":15}}\n');
    expect(parser.finish()).toBeUndefined();
  });

  it("rejects decreasing cumulative cache counters", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept('{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":15}}\n');
    parser.accept('{"type":"turn.completed","usage":{"input_tokens":200,"cached_input_tokens":30,"output_tokens":25}}\n');
    expect(parser.finish()).toBeUndefined();
  });

  it("keeps the provider total when category details are absent without filling zeros", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept('{"type":"turn.completed","usage":{"input_tokens":100,"output_tokens":15}}\n');

    expect(parser.finish()).toEqual({
      output: 15,
      reportedTotal: 115,
      reportedTotalIncludesCachedInput: true
    });
  });

  it("detects only Codex exec JSON mode before its prompt", () => {
    expect(isCodexJsonExec(["exec", "--json", "--model", "gpt-6-luna", "task"])).toBe(true);
    expect(isCodexJsonExec(["exec", "--model", "gpt-6-luna", "task --json"])).toBe(false);
    expect(isCodexJsonExec(["exec", "--", "--json"])).toBe(false);
  });

  it("extracts Codex's metrics-only token histogram and separates cache hits", () => {
    expect(parseCodexOtlpMetrics(payload)).toEqual({ inputNew: 60, inputCached: 40, cacheCreated: 5, output: 15, reasoning: 10, reportedTotal: 125 });
    expect(parseCodexOtlpMetrics({ resourceMetrics: [] })).toBeUndefined();
  });

  it("accepts only known token types and handles cumulative metrics without double counting", () => {
    const cumulative = structuredClone(payload);
    cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.aggregationTemporality = 2;
    expect(parseCodexOtlpMetrics(cumulative)).toBeUndefined();
    expect(parseCodexOtlpMetricSamples(cumulative)?.cumulative).toMatchObject({ input: 100, cached_input: 40, total: 125 });
  });

  it("stores only authenticated numeric Codex metrics and injects no persistent config", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-run");
    expect(receiver.args.join("\n")).toContain("otel.metrics_exporter={");
    expect(receiver.args).toContain("otel.exporter=\"none\"");
    expect(receiver.args).toContain("otel.trace_exporter=\"none\"");
    expect(receiver.args).toContain("otel.log_user_prompt=false");
    const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(payload) });
    expect(response.status).toBe(200);
    expect(database.aggregateSince(new Date(Date.now() - 60_000).toISOString())[0]).toMatchObject({ provider: "codex", inputNew: null, inputCached: null, output: null, reasoning: null, reportedTotal: null });
    const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
    expect(summary).toMatchObject({ inputNew: 60, inputCached: 40, cacheCreated: 5, output: 15, reasoning: 10, reportedTotal: 125, categoryMetricsComplete: false, reportedTotalIncludesCachedInput: false });
    const rejected = await fetch(receiver.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    expect(rejected.status).toBe(404);
    await receiver.close();
    database.close();
    expect(fs.readFileSync(paths.databaseFile).toString("latin1")).not.toContain("person@example.test");
    cleanup(paths);
  });
});


  it("does not report input categories when cached input is absent from OTLP", () => {
    const partial = structuredClone(payload);
    partial.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = partial.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => point.attributes[0].value.stringValue !== "cached_input");
    const parsed = parseCodexOtlpMetrics(partial);
    expect(parsed).toBeDefined();
    expect(parsed?.inputNew).toBeUndefined();
    expect(parsed?.inputCached).toBeUndefined();
  });

  it("keeps partial OTLP payloads incomplete through the local receiver", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-partial-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-partial-run");
    try {
      const first = structuredClone(payload);
      first.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = first.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => ["input", "output"].includes(point.attributes[0].value.stringValue));
      const second = structuredClone(payload);
      second.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = second.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => ["cached_input", "cache_write_input"].includes(point.attributes[0].value.stringValue));
      for (const body of [first, second]) {
        const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(body) });
        expect(response.status).toBe(200);
      }
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.inputNewComplete).toBe(false);
      expect(summary.cacheReadComplete).toBe(false);
      expect(summary.cacheCreatedComplete).toBe(false);
      expect(summary.reportedTotal).toBeUndefined();
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });

  it("keeps a single OTLP payload unverified because codex-otlp-metrics-v1 historically omitted exports", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-complete-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-complete-run");
    try {
      const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(payload) });
      expect(response.status).toBe(200);
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotal).toBe(125);
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });

  it("does not mark a reported total cache-inclusive when another row lacks a total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-mixed-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    database.addUsage({ runId: "codex-mixed-run", observedAt: now, source: "codex-otlp-metrics-v1", inputNew: 60, inputCached: 40, cacheCreated: 5, output: 15, reportedTotal: 125, reportedTotalIncludesCachedInput: true });
    database.addUsage({ runId: "codex-mixed-run", observedAt: now, source: "codex-otlp-metrics-v1", output: 5 });
    const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
    expect(summary.reportedTotalIncludesCachedInput).toBe(false);
    database.close();
    cleanup(paths);
  });

  it("does not mark category metrics complete across multiple usage sources", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-multi-source-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    database.addUsage({ runId: "codex-multi-source-run", observedAt: now, source: "codex-otlp-metrics-v1", inputNew: 60, inputCached: 40, cacheCreated: 5, output: 15, reportedTotal: 125, reportedTotalIncludesCachedInput: true });
    database.addUsage({ runId: "codex-multi-source-run", observedAt: now, source: "codex-exec-json-usage-v1", inputNew: 10, inputCached: 5, cacheCreated: 1, output: 2, reportedTotal: 17, reportedTotalIncludesCachedInput: true });
    const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
    expect(summary.categoryMetricsComplete).toBe(false);
    expect(summary.reportedTotalIncludesCachedInput).toBe(false);
    database.close();
    cleanup(paths);
  });


  it("keeps cumulative OTLP exports incomplete across full, input-only, and full sequences", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-cumulative-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-cumulative-run");
    try {
      const cumulative = (points: Array<[string, number]>) => {
        const body = structuredClone(payload);
        const histogram = body.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram;
        histogram.aggregationTemporality = 2;
        histogram.dataPoints = points.map(([type, sum]) => ({
          attributes: [{ key: "token_type", value: { stringValue: type } }],
          sum
        }));
        return body;
      };
      const send = async (body: unknown) => {
        const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(body) });
        expect(response.status).toBe(200);
      };
      await send(cumulative([["input", 100], ["cached_input", 40], ["output", 15], ["cache_write_input", 0]]));
      await send(cumulative([["input", 150]]));
      await send(cumulative([["input", 200], ["cached_input", 80], ["output", 30], ["cache_write_input", 0]]));
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotal).toBeUndefined();
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });

  it("marks partial cached-only, invalid cache>input, and malformed authenticated OTLP payloads incomplete", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-incomplete-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-incomplete-run");
    try {
      const cachedOnly = structuredClone(payload);
      cachedOnly.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = cachedOnly.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => point.attributes[0].value.stringValue === "cached_input");
      const invalidCache = structuredClone(payload);
      invalidCache.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = invalidCache.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => ["input", "cached_input"].includes(point.attributes[0].value.stringValue));
      for (const point of invalidCache.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints) {
        if (point.attributes[0].value.stringValue === "input") point.sum = 10;
        if (point.attributes[0].value.stringValue === "cached_input") point.sum = 40;
      }
      const send = async (body: string) => {
        const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body });
        return response.status;
      };
      expect(await send(JSON.stringify(cachedOnly))).toBe(200);
      expect(await send(JSON.stringify(invalidCache))).toBe(200);
      expect(await send("{")).toBe(400);
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotal).toBeUndefined();
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });

  it("does not report usage when only an incomplete marker is stored", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-marker-only-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    database.addUsage({ runId: "codex-marker-only-run", observedAt: now, source: "codex-otlp-metrics-v1" });
    const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
    expect(database.hasUsage("codex-marker-only-run")).toBe(false);
    expect(summary.categoryMetricsComplete).toBe(false);
    expect(summary.reportedTotal).toBeUndefined();
    const coverage = database.measurementCoverageSince(new Date(Date.now() - 60_000).toISOString());
    expect(coverage).toHaveLength(1);
    expect(coverage[0]).toMatchObject({ provider: "codex", measuredSessions: 0, unavailableSessions: 1 });
    const auditable = database.auditableSessionsSince(new Date(Date.now() - 60_000).toISOString());
    expect(auditable).toHaveLength(1);
    expect(auditable[0].measurement).toBe("unavailable");
    database.close();
    cleanup(paths);
  });


  it("rejects a payload mixing delta and cumulative metrics with overlapping token types", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-mixed-temporality-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-mixed-temporality-run");
    try {
      const delta = structuredClone(payload);
      const cumulative = structuredClone(payload);
      cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.aggregationTemporality = 2;
      const mixed = structuredClone(payload);
      mixed.resourceMetrics[0].scopeMetrics[0].metrics = [
        delta.resourceMetrics[0].scopeMetrics[0].metrics[0],
        cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0]
      ];
      const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(mixed) });
      expect(response.status).toBe(200);
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotal).toBeUndefined();
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
      // No double count: the overlapping input/cached/output/cachewrite values
      // must not be summed into a reported total.
      expect(summary.inputNew).toBeUndefined();
      expect(summary.inputCached).toBeUndefined();
      expect(summary.cacheCreated).toBeUndefined();
      expect(summary.output).toBeUndefined();
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });

  it("rejects any mixture of delta and cumulative temporalities even when token types are disjoint", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-disjoint-temporality-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-disjoint-temporality-run");
    try {
      const delta = structuredClone(payload);
      delta.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = delta.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => ["input", "output"].includes(point.attributes[0].value.stringValue));
      const cumulative = structuredClone(payload);
      cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.aggregationTemporality = 2;
      cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints = cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.dataPoints.filter((point) => ["cached_input", "cache_write_input"].includes(point.attributes[0].value.stringValue));
      const mixed = structuredClone(payload);
      mixed.resourceMetrics[0].scopeMetrics[0].metrics = [
        delta.resourceMetrics[0].scopeMetrics[0].metrics[0],
        cumulative.resourceMetrics[0].scopeMetrics[0].metrics[0]
      ];
      const response = await fetch(receiver.endpoint, { method: "POST", headers: { ...receiver.headers, "content-type": "application/json" }, body: JSON.stringify(mixed) });
      expect(response.status).toBe(200);
      const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
      expect(summary.categoryMetricsComplete).toBe(false);
      expect(summary.reportedTotal).toBeUndefined();
      expect(summary.reportedTotalIncludesCachedInput).toBe(false);
      expect(summary.pricingCompatible).toBe(false);
    } finally {
      await receiver.close();
      database.close();
      cleanup(paths);
    }
  });
