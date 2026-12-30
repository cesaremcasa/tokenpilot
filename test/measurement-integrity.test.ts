import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { comparisonIdentity } from "../src/identity.js";
import { treatmentComparisons } from "../src/report.js";
import { startClaudeMetricsReceiver } from "../src/telemetry/claude.js";
import { startCodexMetricsReceiver } from "../src/telemetry/codex.js";
import { startGrokMetricsReceiver } from "../src/telemetry/grok.js";
import type { SessionSummary } from "../src/types.js";
import { cleanup, grokOtlpFixture, temporaryPaths } from "./helpers.js";

const claudePayload = {
  resourceMetrics: [{
    scopeMetrics: [{
      metrics: [{
        name: "claude_code.token.usage",
        sum: {
          aggregationTemporality: 1,
          dataPoints: [
            { attributes: [{ key: "type", value: { stringValue: "input" } }], asInt: "11" },
            { attributes: [{ key: "type", value: { stringValue: "cacheRead" } }], asInt: "13" },
            { attributes: [{ key: "type", value: { stringValue: "cacheCreation" } }], asInt: "17" },
            { attributes: [{ key: "type", value: { stringValue: "output" } }], asInt: "19" }
          ]
        }
      }]
    }]
  }]
};

const codexPayload = {
  resourceMetrics: [{
    scopeMetrics: [{
      metrics: [{
        name: "codex.turn.token_usage",
        histogram: {
          aggregationTemporality: 1,
          dataPoints: [
            { attributes: [{ key: "token_type", value: { stringValue: "input" } }], sum: 100 },
            { attributes: [{ key: "token_type", value: { stringValue: "cached_input" } }], sum: 40 },
            { attributes: [{ key: "token_type", value: { stringValue: "output" } }], sum: 15 }
          ]
        }
      }]
    }]
  }]
};

function completeSession(overrides: Partial<SessionSummary> & Pick<SessionSummary, "id" | "mode">): SessionSummary {
  return {
    provider: "codex",
    optimizationApplied: overrides.mode !== "observe",
    optimizationProfile: overrides.mode !== "observe" ? "codex-balanced-v1" : undefined,
    comparisonProfile: "codex-balanced-v1",
    taskKind: "feature",
    outcome: "completed",
    durationSeconds: 4,
    inputNew: overrides.mode === "observe" ? 100 : 50,
    inputCached: 0,
    cacheCreated: 0,
    output: 0,
    reasoning: 0,
    categoryMetricsComplete: true,
    model: "gpt-5.5",
    cliVersion: "0.160.1",
    reasoningEffort: "medium",
    qualityEvidence: "observed-outcomes",
    compactions: 0,
    retries: 0,
    ...overrides
  };
}

describe("measurement integrity", () => {
  it("records explicit model and reasoning identities without storing argv", () => {
    expect(comparisonIdentity("codex", ["exec", "--model", "gpt-5.5", "--config", "model_reasoning_effort=low"])).toEqual({
      model: "gpt-5.5",
      reasoningEffort: "low"
    });
    expect(comparisonIdentity("claude", ["--model", "claude-sonnet-5.5", "--effort", "high"])).toEqual({
      model: "claude-sonnet-5.5",
      reasoningEffort: "high"
    });
    expect(comparisonIdentity("grok", ["--reasoning-effort", "low", "--model", "grok-4.7"])).toEqual({
      model: "grok-4.7",
      reasoningEffort: "low"
    });
    expect(comparisonIdentity("claude", ["--model", "deepseek/deepseek-v4.1-flash", "--effort", "high"])).toEqual({
      model: "deepseek/deepseek-v4.1-flash",
      reasoningEffort: "high"
    });
    expect(comparisonIdentity("codex", ["exec", "--model", "openai/gpt-5.5"])).toEqual({
      model: "openai/gpt-5.5",
      reasoningEffort: undefined
    });
  });

  it("does not treat a partial counter as a complete zero-filled total", () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "partial-run", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "collected", taskKind: "feature", outcome: "completed" });
    database.addUsage({ runId: "partial-run", observedAt: now, source: "codex-otlp-metrics-v1", inputNew: 10, inputCached: 4, cacheCreated: 0, output: 2 });
    database.addUsage({ runId: "partial-run", observedAt: now, source: "codex-otlp-metrics-v1", inputCached: 1, cacheCreated: 0, output: 1 });
    const summary = database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0];
    const aggregate = database.aggregateSince(new Date(Date.now() - 60_000).toISOString())[0];
    expect(summary.inputNew).toBeUndefined();
    expect(summary.categoryMetricsComplete).toBe(false);
    expect(summary.inputCached).toBe(5);
    expect(aggregate.inputNew).toBeNull();
    expect(aggregate.inputCached).toBe(5);
    database.close();
    cleanup(paths);
  });

  it("marks authenticated rejected and oversized OTLP exports incomplete", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "claude-reject", provider: "claude", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const claude = await startClaudeMetricsReceiver(database, "claude-reject");
    const accepted = await fetch(claude.endpoint, {
      method: "POST",
      headers: { ...claude.headers, "content-type": "application/json" },
      body: JSON.stringify(claudePayload)
    });
    expect(accepted.status).toBe(200);
    expect(database.hasUsage("claude-reject")).toBe(true);
    const malformed = await fetch(claude.endpoint, {
      method: "POST",
      headers: { ...claude.headers, "content-type": "application/json" },
      body: "{not-json"
    });
    expect(malformed.status).toBe(400);
    expect(database.isIncomplete("claude-reject")).toBe(true);
    await claude.close();

    database.createRun({ id: "codex-oversize", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const codex = await startCodexMetricsReceiver(database, "codex-oversize");
    const oversized = await fetch(codex.endpoint, {
      method: "POST",
      headers: { ...codex.headers, "content-type": "application/json" },
      body: "x".repeat(512 * 1024 + 1)
    }).catch(() => undefined);
    expect(oversized === undefined || oversized.status >= 400).toBe(true);
    expect(database.isIncomplete("codex-oversize")).toBe(true);
    await codex.close();

    database.createRun({ id: "grok-reject", provider: "grok", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const grok = await startGrokMetricsReceiver(database, "grok-reject");
    const grokAccepted = await fetch(grok.endpoint, {
      method: "POST",
      headers: { ...grok.headers, "content-type": "application/x-protobuf" },
      body: grokOtlpFixture({ input: 46, cache_read: 34, output: 5, reasoning: 6 })
    });
    expect(grokAccepted.status).toBe(200);
    const grokOversized = await fetch(grok.endpoint, {
      method: "POST",
      headers: { ...grok.headers, "content-type": "application/x-protobuf" },
      body: Buffer.alloc(512 * 1024 + 1)
    }).catch(() => undefined);
    expect(grokOversized === undefined || grokOversized.status >= 400).toBe(true);
    expect(database.isIncomplete("grok-reject")).toBe(true);
    await grok.close();
    database.close();
    cleanup(paths);
  });

  it("marks a SQLite write error incomplete even after an earlier record was saved", async () => {
    const paths = temporaryPaths();
    const database = new TelemetryDatabase(paths);
    const now = new Date().toISOString();
    database.createRun({ id: "codex-write", provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
    const receiver = await startCodexMetricsReceiver(database, "codex-write");
    const first = await fetch(receiver.endpoint, {
      method: "POST",
      headers: { ...receiver.headers, "content-type": "application/json" },
      body: JSON.stringify(codexPayload)
    });
    expect(first.status).toBe(200);
    const original = database.addUsage.bind(database);
    database.addUsage = () => {
      throw new Error("simulated sqlite write failure");
    };
    const failed = await fetch(receiver.endpoint, {
      method: "POST",
      headers: { ...receiver.headers, "content-type": "application/json" },
      body: JSON.stringify(codexPayload)
    });
    database.addUsage = original;
    expect(failed.status).toBe(400);
    expect(database.hasUsage("codex-write")).toBe(true);
    expect(database.isIncomplete("codex-write")).toBe(true);
    database.markCollection("codex-write", "collected");
    expect(database.getRun("codex-write")?.collectionState).toBe("incomplete");
    await receiver.close();
    database.close();
    cleanup(paths);
  });

  it("excludes incomplete sessions from comparisons", () => {
    const sessions = [
      completeSession({ id: "observe-1", mode: "observe" }),
      completeSession({ id: "treat-1", mode: "balanced" }),
      completeSession({ id: "treat-incomplete", mode: "balanced", collectionState: "incomplete" })
    ];
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison.treatmentSessions).toBe(1);
    expect(comparison.treatmentSessionIds).toEqual(["treat-1"]);
  });

  it("does not compare sessions whose model, CLI version, or reasoning effort differ", () => {
    const sessions = [
      completeSession({ id: "observe-model", mode: "observe", model: "gpt-5.5" }),
      completeSession({ id: "treat-model", mode: "balanced", model: "gpt-6-luna" })
    ];
    expect(treatmentComparisons(sessions)).toMatchObject([{
      tokenResult: "incomparable",
      reason: expect.stringContaining("identity split")
    }]);
  });

  it("keeps observed outcomes preliminary and omits avoided-token estimates", () => {
    const sessions = (["observe", "balanced"] as const).flatMap((mode) => Array.from({ length: 3 }, (_, index) => (
      completeSession({ id: `${mode}-${index}`, mode, qualityEvidence: "observed-outcomes" })
    )));
    const [comparison] = treatmentComparisons(sessions);
    expect(comparison.tokenResult).toBe("preliminary-signal");
    expect(comparison.qualityEvidence).toBe("observed-outcomes");
    expect(comparison.estimatedTokensAvoided).toBeUndefined();
    expect(comparison.estimatedUsdAvoided).toBeUndefined();
  });
});
