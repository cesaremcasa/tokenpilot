import { expect, it } from "vitest";
import { planFromHelp } from "../src/optimization.js";
it("bounds native guidance without changing reasoning, verbosity or compaction", () => {
  const claude = planFromHelp("claude", "reduce", "--effort --append-system-prompt");
  expect(claude.args).not.toContain("--effort");
  expect(Buffer.byteLength(claude.args.at(-1)!)).toBeLessThanOrEqual(120);
  expect(claude.profile).toBe("claude-balanced-v9");
  for (const model of ["gpt-6.2-sol", "gpt-6.3-astra", "unknown-model"]) {
    const codex = planFromHelp("codex", "reduce", "--config", model, "0.180.0");
    for (const key of ["model_reasoning_effort", "model_reasoning_summary", "model_verbosity", "model_auto_compact_token_limit"]) expect(codex.args.join(" ")).not.toContain(key);
    const guidance = codex.args.find(value => value.startsWith("developer_instructions="))!;
    expect(Buffer.byteLength(JSON.parse(guidance.slice(guidance.indexOf("=") + 1)))) .toBeLessThanOrEqual(120);
  }
});
it("does not require an effort override capability to preserve Claude effort", () => {
  expect(planFromHelp("claude", "reduce", "--append-system-prompt").applied).toBe(true);
});
