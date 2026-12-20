import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { recommend } from "../scripts/adaptive-policy.mjs";

const load = (n) =>
  JSON.parse(
    readFileSync(
      new URL(`../docs/evidence/2026-12-13/cross/${n}`, import.meta.url),
      "utf8"
    )
  );

const t1 = load("ledger-gemini-4-carbon-1.json");
const t2 = load("ledger-gemini-4-carbon-2.json");
const clone = (x) => globalThis.structuredClone(x);
const ctx = { model: t1.model, provider: t1.requestedProvider, task: t1.id };
const run = (trials, c = ctx) => recommend(trials, c);
const sides = (t) => [t.baseline, t.candidate];

function expectBaseline(mut, c = ctx) {
  const a = clone(t1), b = clone(t2);
  const trials = mut(a, b) ?? [a, b];
  expect(run(trials, c).strategy).toBe("baseline");
}

describe("adaptive policy", () => {
  it("selects preload for valid trials", () => {
    expect(run([clone(t1), clone(t2)]).strategy).toBe("preload");
  });

  it("rejects duplicate round", () => {
    expectBaseline((a, b) => { b.round = a.round; });
  });

  it("rejects missing round", () => {
    expectBaseline((a) => [a]);
  });

  it("rejects different provider", () => {
    expectBaseline((a, b) => {
      for (const s of sides(b)) for (const k of s.calls) k.provider = "other-provider";
    });
    expectBaseline((a) => {
      for (const k of a.candidate.calls) k.provider = "other-provider";
    });
  });

  it("rejects failed tests", () => {
    expectBaseline((a) => { a.candidate.passed = 35; });
    expectBaseline((a) => { a.candidate.calls.at(-1).failedIndices = [1]; });
  });

  it("rejects missing or unknown recorded actions", () => {
    expectBaseline((a) => { delete a.baseline.calls[0].action; });
    expectBaseline((a) => { a.baseline.calls[0].action = "unknown"; });
  });

  it("rejects inconsistent intermediate test outcomes and calls after passing tests", () => {
    expectBaseline((a) => {
      Object.assign(a.baseline.calls[0], { action: "write-test", passed: 34, failedIndices: [1, 1] });
      a.baseline.tests++;
    });
    expectBaseline((a) => {
      Object.assign(a.baseline.calls[0], { action: "write-test", passed: 36, failedIndices: [] });
      a.baseline.tests++;
    });
  });

  it("rejects invalid cached", () => {
    expectBaseline((a) => { a.candidate.calls[0].cached = a.candidate.calls[0].input + 1; });
  });

  it("rejects extra calls", () => {
    expectBaseline((a) => {
      const k = clone(a.candidate.calls[0]);
      a.candidate.calls = Array.from({ length: a.baseline.calls.length + 1 }, (_, i) => ({ ...k, step: i }));
    });
  });

  it("rejects worse tokens", () => {
    expectBaseline((a) => {
      const k = a.candidate.calls[0];
      k.input += 1e6;
      k.total = k.input + k.output;
    });
  });

  it("rejects worse cost", () => {
    expectBaseline((a) => { a.candidate.calls[0].cost = 1e6; });
  });

  it("rejects unknown task/model/provider", () => {
    expectBaseline(() => null, { ...ctx, task: "nope" });
    expectBaseline(() => null, { ...ctx, model: "nope" });
    expectBaseline(() => null, { ...ctx, provider: "nope" });
  });

  it("rejects errored call", () => {
    expectBaseline((a) => { a.candidate.calls[0].error = "boom"; });
  });

  it("rejects unknown usage", () => {
    expectBaseline((a) => { a.candidate.calls[0].input = null; });
    expectBaseline((a) => { delete a.candidate.calls[0].total; });
  });

  it("rejects wrong order", () => {
    expectBaseline((a) => { a.order = [...a.order].reverse(); });
  });

  it("rejects invalid cost", () => {
    expectBaseline((a) => { a.candidate.calls[0].cost = -1; });
    expectBaseline((a) => { a.candidate.calls[0].cost = NaN; });
    expectBaseline((a) => { a.candidate.calls[0].cost = "0.1"; });
  });
});
