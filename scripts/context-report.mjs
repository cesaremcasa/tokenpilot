import fs from "node:fs";
import path from "node:path";

// Assumed call usage fields: provider, model, input, output, total, cost, refs, charsSaved.
// Assumed write-test call markers: action === "write-test", with a per-call passed count.
const SIDES = ["baseline", "candidate"];
const MAX_CALLS = 6;
const SEQ_CALLS = 3;
const POLICIES = ["context-pilot-exact-file-refs-v1", "context-sequence-v1"];
const fail = (m) => { throw new Error(m); };
const isInt = (x) => Number.isSafeInteger(x) && x >= 0;
const isSInt = (x) => Number.isSafeInteger(x);
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const str = (x) => typeof x === "string" && x.length > 0;
const cell = (x) => String(x).replace(/\|/g, "\\|").replace(/\s+/g, " ");

function knownCost(t) {
  let sum = 0;
  if (!isObj(t)) return null;
  for (const n of SIDES) {
    const calls = t[n]?.calls;
    if (!Array.isArray(calls)) return null;
    for (const c of calls) {
      if (!isObj(c) || typeof c.cost !== "number" || !Number.isFinite(c.cost) || c.cost < 0) return null;
      sum += c.cost;
    }
  }
  return sum;
}

function validate(t) {
  if (!isObj(t)) fail("not a JSON object");
  if (!POLICIES.includes(t.policy)) fail("unknown policy");
  const seq = t.policy === "context-sequence-v1";
  if (!["aa", "ab"].includes(t.mode)) fail("invalid mode");
  if (!["agentic", "medium"].includes(t.id)) fail("invalid id");
  if (!str(t.modelKey) || !str(t.model)) fail("invalid modelKey/model");
  if (![1, 2, 3].includes(t.round)) fail("invalid round");
  const order = t.round % 2 ? SIDES : [...SIDES].reverse();
  if (!Array.isArray(t.order) || t.order.length !== 2 || t.order.some((x, i) => x !== order[i])) fail("invalid order");
  for (const n of SIDES) if (!isObj(t[n])) fail(`missing ${n}`);
  if (!str(t.finished) || typeof t.spent !== "number") fail("incomplete trial");
  for (const n of SIDES) if (t[n].error) fail(`${n} error: ${t[n].error}`);
  if (!Number.isFinite(t.spent) || t.spent < 0) fail("invalid spent");
  const out = { providers: new Set() };
  let totalCost = 0;
  for (const n of SIDES) {
    const s = t[n];
    if (!Array.isArray(s.calls) || (seq ? s.calls.length !== SEQ_CALLS : s.calls.length < 1 || s.calls.length > MAX_CALLS)) fail(`${n} invalid calls`);
    if (!Number.isSafeInteger(s.checks) || s.checks <= 0) fail(`${n} invalid checks`);
    if (!isInt(s.passed) || s.passed > s.checks) fail(`${n} invalid passed`);
    for (const k of ["reads", "writes", "tests", "refs"]) if (!isInt(s[k])) fail(`${n} invalid ${k}`);
    if (!isSInt(s.charsSaved)) fail(`${n} invalid charsSaved`);
    const abCand = n === "candidate" && t.mode === "ab";
    if (!abCand && (s.refs !== 0 || s.charsSaved !== 0)) fail(`${n} has refs outside ab candidate`);
    const a = { input: 0, output: 0, total: 0, cost: 0 };
    let refsSum = 0, savedSum = 0, lastWT;
    s.calls.forEach((c, i) => {
      if (!isObj(c)) fail(`${n} call ${i} malformed`);
      if (c.step !== i) fail(`${n} call ${i} step mismatch`);
      if (typeof c.promptSha256 !== "string" || !/^[0-9a-f]{64}$/.test(c.promptSha256)) fail(`${n} call ${i} bad prompt hash`);
      if (c.model !== t.model) fail(`${n} call ${i} model mismatch`);
      if (!str(c.provider)) fail(`${n} call ${i} missing provider`);
      if (!isInt(c.input)) fail(`${n} call ${i} bad input`);
      if (!isInt(c.output)) fail(`${n} call ${i} bad output`);
      if (!isInt(c.total)) fail(`${n} call ${i} bad total`);
      if (c.total !== c.input + c.output) fail(`${n} call ${i} token sum mismatch`);
      if (typeof c.cost !== "number" || !Number.isFinite(c.cost) || c.cost < 0) fail(`${n} call ${i} bad cost`);
      if (!isInt(c.refs)) fail(`${n} call ${i} bad refs`);
      if (!isSInt(c.charsSaved)) fail(`${n} call ${i} bad charsSaved`);
      if (!abCand && (c.refs !== 0 || c.charsSaved !== 0)) fail(`${n} call ${i} has refs outside ab candidate`);
      const isWT = c.action === "write-test";
      if (seq && !isWT) fail(`${n} call ${i} not write-test`);
      if (isWT) {
        if (!isInt(c.passed) || c.passed > s.checks) fail(`${n} call ${i} bad passed`);
        lastWT = c.passed;
      }
      out.providers.add(c.provider);
      a.input += c.input; a.output += c.output; a.total += c.total; a.cost += c.cost;
      refsSum += c.refs; savedSum += c.charsSaved;
    });
    if (!Number.isSafeInteger(a.total) || !Number.isSafeInteger(a.input) || !Number.isSafeInteger(a.output)) fail(`${n} token overflow`);
    if (!Number.isSafeInteger(refsSum) || refsSum !== s.refs) fail(`${n} refs sum mismatch`);
    if (!Number.isSafeInteger(savedSum) || savedSum !== s.charsSaved) fail(`${n} charsSaved sum mismatch`);
    if (s.passed !== (lastWT ?? 0)) fail(`${n} passed does not match last write-test call`);
    if (!seq && s.calls.length < MAX_CALLS && s.calls[s.calls.length - 1].passed !== s.checks) fail(`${n} shortened run without final full pass`);
    totalCost += a.cost;
    out[n] = { ...a, calls: s.calls.length, refs: s.refs, pass: s.passed === s.checks };
  }
  if (Math.abs(totalCost - t.spent) > 1e-9 * Math.max(1, t.spent)) fail("spent does not match sum of call costs");
  if (t.baseline.checks !== t.candidate.checks) fail("checks differ");
  if (t.baseline.calls[0].promptSha256 !== t.candidate.calls[0].promptSha256) fail("initial prompt hash differs");
  if (out.providers.size !== 1) fail(`mixed providers: ${[...out.providers].sort().join(",")}`);
  out.provider = [...out.providers][0];
  Object.assign(out, { mode: t.mode, id: t.id, modelKey: t.modelKey, round: t.round });
  return out;
}

const dir = process.argv[2];
if (!dir || process.argv.length !== 3) {
  console.error("Usage: node scripts/context-report.mjs dir");
  process.exit(2);
}
let files;
try {
  files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
} catch (e) {
  console.error("Cannot read directory: " + e.message);
  process.exit(1);
}

const policies = new Set();
for (const f of files) {
  try {
    const p = path.join(dir, f);
    if (!fs.statSync(p).isFile()) continue;
    const t = JSON.parse(fs.readFileSync(p, "utf8"));
    if (isObj(t) && t.policy !== undefined) policies.add(t.policy);
  } catch { continue; }
}
if (policies.size > 1) {
  console.error("Mixed policies in directory: " + [...policies].map(String).sort().join(", "));
  process.exit(1);
}

const excluded = [];
const valid = [];
for (const f of files) {
  let t;
  try {
    const p = path.join(dir, f);
    if (!fs.statSync(p).isFile()) continue;
    t = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    excluded.push({ f, reason: "unreadable/invalid JSON", cost: null });
    continue;
  }
  try {
    valid.push({ f, ...validate(t) });
  } catch (e) {
    excluded.push({ f, reason: e.message, cost: knownCost(t) });
  }
}

const byKey = new Map();
for (const v of valid) {
  const k = [v.id, v.modelKey, v.mode, v.round].join("|");
  (byKey.get(k) ?? byKey.set(k, []).get(k)).push(v);
}
const ok = [];
for (const [k, g] of byKey) {
  if (g.length === 1) { ok.push(g[0]); continue; }
  const names = g.map((x) => x.f).join(", ");
  for (const v of g) excluded.push({ f: v.f, reason: `duplicate trial ${k} (${names})`, cost: v.baseline.cost + v.candidate.cost });
}

const groups = new Map();
for (const v of ok) {
  const k = [v.id, v.modelKey, v.mode, v.provider].join("\u0000");
  let g = groups.get(k);
  if (!g) {
    const z = () => ({ input: 0, output: 0, total: 0, cost: 0, calls: 0, refs: 0, pass: 0 });
    g = { key: [v.id, v.modelKey, v.mode, v.provider], pairs: 0, b: z(), c: z(), dpPairs: 0, dpB: 0, dpC: 0 };
    groups.set(k, g);
  }
  g.pairs++;
  for (const [s, acc] of [["baseline", g.b], ["candidate", g.c]]) {
    const x = v[s];
    for (const n of ["input", "output", "total", "cost", "calls", "refs"]) acc[n] += x[n];
    acc.pass += x.pass ? 1 : 0;
  }
  if (v.baseline.pass && v.candidate.pass) {
    g.dpPairs++; g.dpB += v.baseline.total; g.dpC += v.candidate.total;
  }
}

const red = (b, c) => (b > 0 ? (((b - c) / b) * 100).toFixed(2) + "%" : "n/a");
const usd = (x) => "$" + x.toFixed(6);
const per = (c, n) => (n > 0 ? usd(c / n) : "n/a");
const rows = [...groups.values()].sort((a, b) => a.key.join("\u0000").localeCompare(b.key.join("\u0000")));

const out = [];
out.push("| id | modelKey | mode | provider | valid pairs | pass base | pass cand | base in/out/total | cand in/out/total | token reduction | double-pass pairs | double-pass reduction | base cost | cand cost | base $/solve | cand $/solve | refs | calls base/cand |");
out.push("|" + "---|".repeat(18));
for (const g of rows) {
  out.push("| " + [
    ...g.key.map(cell), g.pairs, g.b.pass, g.c.pass,
    `${g.b.input}/${g.b.output}/${g.b.total}`,
    `${g.c.input}/${g.c.output}/${g.c.total}`,
    red(g.b.total, g.c.total), g.dpPairs, red(g.dpB, g.dpC),
    usd(g.b.cost), usd(g.c.cost), per(g.b.cost, g.b.pass), per(g.c.cost, g.c.pass),
    g.c.refs, `${g.b.calls}/${g.c.calls}`,
  ].join(" | ") + " |");
}
out.push("", "Token reduction = (baseline - candidate) / baseline. Negative means candidate used more tokens.", "", "## Excluded", "");
if (!excluded.length) out.push("None.");
else {
  out.push("| file | reason | known cost |", "|---|---|---|");
  for (const e of excluded.sort((a, b) => a.f.localeCompare(b.f)))
    out.push(`| ${cell(e.f)} | ${cell(e.reason)} | ${e.cost === null ? "unknown" : usd(e.cost)} |`);
}
console.log(out.join("\n"));
