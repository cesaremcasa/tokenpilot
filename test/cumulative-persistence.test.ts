import { expect, it } from "vitest";
import type { TelemetryDatabase } from "../src/database.js";
import type { UsageRecord } from "../src/types.js";
import { startClaudeMetricsReceiver } from "../src/telemetry/claude.js";
import { startCodexMetricsReceiver } from "../src/telemetry/codex.js";
import { startGrokMetricsReceiver } from "../src/telemetry/grok.js";
import { grokOtlpFixture } from "./helpers.js";
for (const provider of ["claude", "codex", "grok"] as const) {
  it(`retains ${provider} cumulative counters after failed storage`, async () => {
    let fail = true;
    const rows: UsageRecord[] = [];
    const database = {addUsage(row: UsageRecord) {
      if (fail) { fail = false; throw new Error("synthetic storage failure"); }
      rows.push(row);
    }} as unknown as TelemetryDatabase;
    const start = provider === "claude" ? startClaudeMetricsReceiver : provider === "codex" ? startCodexMetricsReceiver : startGrokMetricsReceiver;
    const receiver = await start(database, "synthetic");
    const points = provider === "claude" ? [{attributes:[{key:"type",value:{stringValue:"input"}}],asInt:"100"}] : [
      {attributes:[{key:"token_type",value:{stringValue:"input"}}],sum:100},
      {attributes:[{key:"token_type",value:{stringValue:"cached_input"}}],sum:0}];
    const metric = provider === "claude" ? {name:"claude_code.token.usage",sum:{aggregationTemporality:2,dataPoints:points}} : {name:"codex.turn.token_usage",histogram:{aggregationTemporality:2,dataPoints:points}};
    const body = provider === "grok" ? grokOtlpFixture({input:100,cache_read:0,output:10},2) : JSON.stringify({resourceMetrics:[{scopeMetrics:[{metrics:[metric]}]}]});
    try {
      const send = () => fetch(receiver.endpoint,{method:"POST",headers:{...receiver.headers,"content-type":provider === "grok" ? "application/x-protobuf" : "application/json"},body});
      expect((await send()).status).toBe(400);
      expect((await send()).status).toBe(200);
      expect(rows).toHaveLength(1);
      expect(rows[0].inputNew).toBe(100);
    } finally { await receiver.close(); }
  });
}
