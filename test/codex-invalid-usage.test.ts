import { describe, expect, it } from "vitest";
import { CodexExecJsonUsageParser } from "../src/telemetry/codex.js";

describe("CodexExecJsonUsageParser cached input validation", () => {
  it("rejects the entire receipt when cached exceeds input", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 11 } }) + "\n");
    expect(parser.finish()).toBeUndefined();
  });

  it("rejects the entire receipt when cached is negative", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: -1 } }) + "\n");
    expect(parser.finish()).toBeUndefined();
  });

  it("rejects the entire receipt when cached is a malformed string", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: "abc" } }) + "\n");
    expect(parser.finish()).toBeUndefined();
  });

  it("rejects the entire receipt when a valid turn is followed by an invalid cached value", () => {
    const parser = new CodexExecJsonUsageParser();
    parser.accept(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 2 } }) + "\n");
    parser.accept(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 20, output_tokens: 8, cached_input_tokens: 25 } }) + "\n");
    expect(parser.finish()).toBeUndefined();
  });
});