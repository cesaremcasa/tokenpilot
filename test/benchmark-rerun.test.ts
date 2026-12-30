import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { bootstrapInterval, costPerSolvedTask, taskCostPerSolve } from "../scripts/benchmark-rerun.mjs";
import { references, tasks } from "../scripts/benchmark-rerun-tasks.mjs";
import { verifyCodingAnswer } from "../scripts/benchmark-rerun-verify.mjs";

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

  it("validates a dry-run plan of real coding tasks without requiring an API key", () => {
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
    expect(result.stdout).toContain("isSupportedNodeVersion");
    expect(result.stdout).toContain("compact-guidance");
    expect(result.stdout).not.toContain("Reply with OK");
    expect(tasks).toHaveLength(20);
  });

  it("accepts a correct reference implementation and rejects an empty answer", () => {
    const task = tasks.find((item) => item.name === "clamp")!;
    expect(verifyCodingAnswer("function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }", task)).toEqual({
      solved: true,
      failures: []
    });
    expect(verifyCodingAnswer("", task).solved).toBe(false);
    expect(references.clamp(12, 0, 10)).toBe(10);
  });

  it("computes cost per solved task and a deterministic bootstrap interval", () => {
    expect(costPerSolvedTask([
      { cost: 0.2, solved: true },
      { cost: 0.3, solved: false },
      { cost: 0.5, solved: true }
    ])).toBe(0.5);
    expect(taskCostPerSolve([
      { task: "clamp", cost: 0.2, solved: true },
      { task: "clamp", cost: 0.4, solved: true },
      { task: "median", cost: 0.9, solved: false }
    ])).toEqual([0.30000000000000004]);
    const interval = bootstrapInterval([1, 2, 3, 4], 7, 200);
    expect(interval).toMatchObject({ seed: 7, resamples: 200 });
    expect(interval!.lower).toBeLessThanOrEqual(interval!.upper);
  });
});
