import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { TelemetryDatabase } from "../src/database.js";
import { startCodexMetricsReceiver } from "../src/telemetry/codex.js";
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

function deltaPayload(points: Array<[string, number]>) {
  const body = structuredClone(payload);
  const histogram = body.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram;
  histogram.aggregationTemporality = 1;
  histogram.dataPoints = points.map(([type, sum]) => ({
    attributes: [{ key: "token_type", value: { stringValue: type } }],
    sum
  }));
  return body;
}

function cumulativePayload(points: Array<[string, number]>) {
  const body = deltaPayload(points);
  body.resourceMetrics[0].scopeMetrics[0].metrics[0].histogram.aggregationTemporality = 2;
  return body;
}

async function runSequence(id: string, bodies: unknown[]) {
  const paths = temporaryPaths();
  const database = new TelemetryDatabase(paths);
  const now = new Date().toISOString();
  database.createRun({ id, provider: "codex", mode: "observe", startedAt: now, endedAt: now, collectionState: "pending", taskKind: "unknown", outcome: "unknown" });
  const receiver = await startCodexMetricsReceiver(database, id);
  try {
    for (const body of bodies) {
      const response = await fetch(receiver.endpoint, {
        method: "POST",
        headers: { ...receiver.headers, "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      expect(response.status).toBe(200);
    }
    await receiver.close();
    return {
      id,
      summary: database.sessionSummariesSince(new Date(Date.now() - 60_000).toISOString())[0],
      coverage: database.measurementCoverageSince(new Date(Date.now() - 60_000).toISOString()),
      hasUsage: database.hasUsage(id),
      databaseFile: paths.databaseFile,
      closeDatabase: () => database.close(),
      cleanup: () => cleanup(paths)
    };
  } catch (err) {
    await receiver.close();
    database.close();
    cleanup(paths);
    throw err;
  }
}

function inspectUsageRecords(results: { id: string; databaseFile: string; closeDatabase: () => void; cleanup: () => void }) {
  let sqlite: DatabaseSync | undefined;
  try {
    sqlite = new DatabaseSync(results.databaseFile, { readOnly: true });
    const rows = sqlite
      .prepare("SELECT input_new, input_cached, output FROM usage_records WHERE run_id = ?")
      .all(results.id) as Array<{ input_new: number | null; input_cached: number | null; output: number | null }>;

    expect(rows).toHaveLength(2);
    const markerRow = rows.find(
      (row) => row.input_new === null && row.input_cached === null && row.output === null
    );
    const numericRow = rows.find(
      (row) => row.input_new !== null || row.input_cached !== null || row.output !== null
    );
    expect(markerRow).toBeDefined();
    expect(numericRow).toBeDefined();
  } finally {
    sqlite?.close();
    expect(fs.readFileSync(results.databaseFile).toString("latin1")).not.toContain("person@example.test");
    results.cleanup();
  }
}

describe("Codex OTLP cross-request temporality conflicts", () => {
  it("keeps only the first sample, does not double count, and marks incomplete for delta then cumulative", async () => {
    const result = await runSequence("codex-delta-then-cumulative", [
      deltaPayload([["input", 100], ["cached_input", 40], ["output", 15]]),
      cumulativePayload([["input", 100], ["cached_input", 40], ["output", 15]])
    ]);

    await result.closeDatabase();

    expect(result.summary).toMatchObject({
      inputNew: 60,
      inputCached: 40,
      output: 15,
      reportedTotal: undefined,
      reportedTotalIncludesCachedInput: false
    });
    expect(result.summary.categoryMetricsComplete).toBe(false);
    expect(result.summary.pricingCompatible).toBe(false);
    expect(result.coverage[0]).toMatchObject({ provider: "codex", measuredSessions: 1, unavailableSessions: 0 });
    expect(result.hasUsage).toBe(true);

    inspectUsageRecords(result);
  });

  it("keeps only the first sample, does not double count, and marks incomplete for cumulative then delta", async () => {
    const result = await runSequence("codex-cumulative-then-delta", [
      cumulativePayload([["input", 100], ["cached_input", 40], ["output", 15]]),
      deltaPayload([["input", 100], ["cached_input", 40], ["output", 15]])
    ]);

    await result.closeDatabase();

    expect(result.summary).toMatchObject({
      inputNew: 60,
      inputCached: 40,
      output: 15,
      reportedTotal: undefined,
      reportedTotalIncludesCachedInput: false
    });
    expect(result.summary.categoryMetricsComplete).toBe(false);
    expect(result.summary.pricingCompatible).toBe(false);
    expect(result.coverage[0]).toMatchObject({ provider: "codex", measuredSessions: 1, unavailableSessions: 0 });
    expect(result.hasUsage).toBe(true);

    inspectUsageRecords(result);
  });
});
