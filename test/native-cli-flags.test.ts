import { expect, it } from "vitest";
import { mergeTreatmentArguments } from "../src/optimization.js";
it("preserves documented Claude native study options without withholding treatment", () => {
  const args = ["--bare", "--model", "anthropic/claude-opus-5.6", "--system-prompt", "Exact contract", "--max-budget-usd", "0.25", "--no-session-persistence", "--setting-sources=", "--effort", "low", "--print", "Public task"];
  const result = mergeTreatmentArguments("claude", args, ["--effort", "low", "--append-system-prompt", "Preserve all requirements"]);
  expect(result.applied).toBe(true);
  expect(result.args.slice(-args.length)).toEqual(args);
  expect(result.args).toContain("--append-system-prompt");
});
it("continues withholding treatment for unknown option arity", () => {
  expect(mergeTreatmentArguments("claude", ["--future", "--effort", "low"], ["--effort", "low"]).applied).toBe(false);
});
