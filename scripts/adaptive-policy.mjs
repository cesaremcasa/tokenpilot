#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ni = (v) => Number.isSafeInteger(v) && v >= 0;
const fail = (reason) => ({ strategy: "baseline", reason });
const TASK = "ledger";
const ORDERS = { 1: ["baseline", "candidate"], 2: ["candidate", "baseline"] };

function side(s, model) {
  if (!isObj(s)) return { err: "missing side" };
  if (s.checks !== 36 || s.passed !== 36) return { err: "checks not all passed" };
  if (!ni(s.tests) || s.tests <= 0) return { err: "no tests" };
  if (s.error !== undefined) return { err: "side error" };
  const c = s.calls;
  if (!Array.isArray(c) || c.length < 1 || c.length > 4) return { err: "bad call count" };
  let tokens = 0, cost = 0, provider = null, writes = 0;
  for (let i = 0; i < c.length; i++) {
    const k = c[i];
    if (!isObj(k) || k.step !== i) return { err: "bad step index" };
    if (k.model !== model) return { err: "model mismatch" };
    if (typeof k.provider !== "string" || !k.provider.trim()) return { err: "missing provider" };
    if (provider === null) provider = k.provider.trim();
    else if (provider !== k.provider.trim()) return { err: "provider mismatch" };
    if (k.error !== undefined) return { err: "call error" };
    if (!ni(k.input) || !ni(k.output) || !ni(k.total) || k.total !== k.input + k.output)
      return { err: "bad tokens" };
    if (typeof k.cost !== "number" || !Number.isFinite(k.cost) || k.cost < 0)
      return { err: "bad cost" };
    if (k.cached !== undefined && (!ni(k.cached) || k.cached > k.input)) return { err: "bad cached" };
    if (k.reasoning !== undefined && (!ni(k.reasoning) || k.reasoning > k.output))
      return { err: "bad reasoning" };
    if (k.total <= 0) return { err: "non-positive tokens" };
    const units = Math.round(k.cost * 1e9);
    if (!Number.isSafeInteger(units)) return { err: "unsafe cost" };
    if (!["read", "write-test", "invalid"].includes(k.action)) return { err: "unknown action" };
    if (k.action === "write-test") {
      if (!ni(k.passed) || k.passed > s.checks ||
          !Array.isArray(k.failedIndices) || k.failedIndices.length !== s.checks - k.passed ||
          k.failedIndices.some((index) => !ni(index) || index >= s.checks) ||
          new Set(k.failedIndices).size !== k.failedIndices.length) {
        return { err: "inconsistent write-test outcome" };
      }
      if (k.passed === s.checks && i !== c.length - 1) return { err: "calls after passing write-test" };
      writes++;
    }
    tokens += k.total;
    if (!Number.isSafeInteger(tokens)) return { err: "unsafe token sum" };
    cost += units;
    if (!Number.isSafeInteger(cost)) return { err: "unsafe cost sum" };
  }
  const last = c[c.length - 1];
  if (last.action !== "write-test" || last.passed !== 36 ||
      !Array.isArray(last.failedIndices) || last.failedIndices.length)
    return { err: "last action not passing write-test" };
  if (s.tests !== writes) return { err: "tests count differs from write-test count" };
  return { tokens, cost, calls: c.length, provider };
}

export function recommend(trials, { model, provider, task } = {}) {
  if (!Array.isArray(trials) || !model || !provider || !task) return fail("missing input");
  if (task !== TASK) return fail("unsupported task");
  const rounds = new Map();
  for (const t of trials) {
    if (!isObj(t) || t.id !== task || t.model !== model || t.requestedProvider !== provider) continue;
    if (t.round !== 1 && t.round !== 2) return fail("invalid round");
    if (t.error !== undefined) return fail("trial error");
    if (rounds.has(t.round)) return fail("duplicate round");
    rounds.set(t.round, t);
  }
  if (rounds.size < 2) return fail("need rounds 1 and 2");
  const out = [];
  for (const r of [1, 2]) {
    const t = rounds.get(r);
    if (!t) return fail("missing round " + r);
    if (JSON.stringify(t.order) !== JSON.stringify(ORDERS[r])) return fail("bad order round " + r);
    if (typeof t.started !== "string" || typeof t.finished !== "string") return fail("missing timestamps round " + r);
    const t0 = Date.parse(t.started), t1 = Date.parse(t.finished);
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) return fail("invalid timestamps round " + r);
    const b = side(t.baseline, model), c = side(t.candidate, model);
    if (b.err || c.err) return fail(`round ${r}: ${b.err ?? c.err}`);
    if (b.provider !== c.provider) return fail(`round ${r}: provider differs between sides`);
    if (out.length && out[0].provider !== b.provider) return fail("provider differs between rounds");
    if (c.calls > b.calls) return fail(`round ${r}: extra calls`);
    if (!(c.tokens < b.tokens)) return fail(`round ${r}: tokens not lower`);
    if (!(c.cost < b.cost)) return fail(`round ${r}: cost not lower`);
    out.push(b);
  }
  return { strategy: "preload", reason: "preload lower in tokens and cost in both rounds with no extra calls" };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL("../docs/evidence/2026-12-13/cross/", import.meta.url));
  const all = [];
  for (const f of fs.readdirSync(dir).filter((n) => /^ledger-.*\.json$/.test(n)).sort()) {
    try { all.push(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))); }
    catch (e) { throw new Error(`malformed JSON in ${f}: ${e.message}`, { cause: e }); }
  }
  const routes = new Map();
  for (const t of all) {
    if (!isObj(t) || t.id !== TASK || typeof t.model !== "string") continue;
    const p = typeof t.requestedProvider === "string" ? t.requestedProvider : "";
    routes.set(JSON.stringify([t.id, t.model, p]), { task: t.id, model: t.model, provider: p });
  }
  const esc = (s) => String(s).replace(/\|/g, "\\|");
  console.log("| task | model | provider | strategy | reason |\n|---|---|---|---|---|");
  for (const r of routes.values()) {
    const x = r.provider ? recommend(all, r) : fail("missing requestedProvider");
    console.log(`| ${esc(r.task)} | ${esc(r.model)} | ${esc(r.provider || "-")} | ${x.strategy} | ${esc(x.reason)} |`);
  }
}
