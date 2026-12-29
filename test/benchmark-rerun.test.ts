import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { bootstrapInterval, costPerSolvedTask } from "../scripts/benchmark-rerun.mjs";

describe("benchmark rerun harness", () => {
  it("refuses an undersized dry-run plan", () => {
    const result = spawnSync(process.execPath, [
      "scripts/benchmark-rerun.mjs",
      "--model", "anthropic/claude-haiku-5.5",
      "--effort", "high",
      "--budget", "5",
      "--tasks", "3",
      "--repetitions", "3"
    ], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--tasks must be an integer >= 20");
  });

  it("validates a dry-run plan without requiring an API key", () => {
    const result = spawnSync(process.execPath, [
      "scripts/benchmark-rerun.mjs",
      "--model", "anthropic/claude-haiku-5.5",
      "--effort", "high",
      "--budget", "5",
      "--tasks", "20",
      "--repetitions", "3"
    ], { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, OPENROUTER_API_KEY: "" } });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("\"dryRun\": true");
    expect(result.stdout).toContain("cost-per-solved-task");
  });

  it("computes cost per solved task and a deterministic bootstrap interval", () => {
    expect(costPerSolvedTask([
      { cost: 0.2, solved: true },
      { cost: 0.3, solved: false },
      { cost: 0.5, solved: true }
    ])).toBe(0.5);
    const interval = bootstrapInterval([1, 2, 3, 4], 7, 200);
    expect(interval).toMatchObject({ seed: 7, resamples: 200 });
    expect(interval!.lower).toBeLessThanOrEqual(interval!.upper);
  });
});
