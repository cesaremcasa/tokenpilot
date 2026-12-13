import fs from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { complete } from "../dist/openrouter.js";
import { verify } from "./coding-check.mjs";
import { fixtures } from "./agentic-fixture.mjs";
import { ledger } from "./ledger-fixture.mjs";

const [model, id, n, file, provider] = process.argv.slice(2);
const key = process.env.OPENROUTER_API_KEY;
const round = Number(n);
const fixture = [...fixtures, ledger].find((t) => t?.id === id);
const MODEL = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;
const SLUG = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i;
if (
  !fixture || !key || /\s/.test(key) || !file || !MODEL.test(model ?? "") ||
  ![1, 2].includes(round) || (provider !== undefined && !SLUG.test(provider)) ||
  !fixture.files || !Array.isArray(fixture.editable) || !Array.isArray(fixture.tests) ||
  !fixture.editable.every((f) => typeof fixture.files[f] === "string")
)
  throw new Error("Invalid study configuration");
const fd = fs.openSync(file, "wx", 0o600);
const hash = (x) => createHash("sha256").update(x).digest("hex");
const order = round === 1 ? ["baseline", "candidate"] : ["candidate", "baseline"];
const trial = { id, model, round, order, started: new Date().toISOString() };
if (provider) trial.requestedProvider = provider;
const log = () => {
  fs.ftruncateSync(fd, 0);
  fs.writeSync(fd, JSON.stringify(trial) + "\n", 0);
  fs.fsyncSync(fd);
};
const names = Object.keys(fixture.files);
const base = `Repair this in-memory JavaScript project. ${fixture.goal}
Files: ${JSON.stringify(names)}
Editable: ${JSON.stringify(fixture.editable)}
Use JSON only, one object per reply. To read: {"read":["path",...]}. To edit and test: {"write":{"path":"complete JS source",...}}. Only editable files that are loaded may be written. Each write runs all hidden checks; on failure use the feedback. Code uses shared global function declarations and standard global JS functions only; no imports, modules, dependencies or markdown. Entrypoint: solve. A pass stops automatically. Up to 4 actions.`;
const MAX = 4, RESERVE = 0.36, CAP = 1.6;
let spent = 0, stop = false, known = false;
const PROVIDER_NAME = /^[a-z0-9][a-z0-9 ._-]{0,63}$/i;
const safeUsage = (k, v) =>
  typeof v === "number" ? Number.isFinite(v)
    : typeof v === "string" && (k === "provider" ? PROVIDER_NAME.test(v) : k === "model" ? (MODEL.test(v) || SLUG.test(v)) : SLUG.test(v));

const preloadSet = () =>
  names.filter(
    (f) =>
      /^docs\/.*\.md$/.test(f) || fixture.editable.includes(f) ||
      f === "src/dashboard.js" || f === "src/ledger.js",
  );

async function run(side) {
  const files = { ...fixture.files };
  const a = (trial[side] = { checks: fixture.tests.length, passed: 0, tests: 0, calls: [] });
  const seen = new Set(side === "candidate" ? preloadSet() : []);
  let feedback = "";
  log();
  for (let step = 0; step < MAX && !stop; step++) {
    const current = Object.fromEntries([...seen].map((f) => [f, files[f]]));
    const prompt = [
      base,
      seen.size
        ? "Already loaded files (direct write allowed for loaded editable files, no read needed): " + JSON.stringify([...seen])
        : "No files are loaded. You must read a file before editing it.",
      "Action " + (step + 1) + " of " + MAX + ". Current snapshot and last feedback:",
      JSON.stringify({ current, feedback }),
    ].join("\n");
    if (Buffer.byteLength(prompt) > 16000) { a.error = "guard"; break; }
    if (spent + RESERVE > CAP) { a.error = "budget"; break; }
    const start = performance.now();
    const call = { step, promptSha256: hash(prompt) };
    a.calls.push(call);
    const capture = (u) => {
      for (const k of ["provider", "model", "input", "output", "total", "cost", "cached", "reasoning"])
        if (u?.[k] !== undefined && u[k] !== null && safeUsage(k, u[k])) call[k] = u[k];
      call.latencyMs = Math.round(performance.now() - start);
      if (!call.counted && Number.isFinite(u.cost)) { spent += u.cost; call.counted = true; known = true; }
    };
    let text;
    try {
      const { answer, ...usage } = await complete({
        key, model, prompt, maxTokens: 5500,
        maxInputUsdPerMillion: 8, maxOutputUsdPerMillion: 40,
        ...(provider ? { provider } : {}),
        onIncomplete: capture,
      });
      capture(usage);
      text = answer;
      call.answerSha256 = hash(text);
    } catch (e) {
      const m = /HTTP (\d+)/.exec(e?.message ?? "");
      a.error = m ? "HTTP " + m[1] : /incomplete|complete answer/.test(e?.message ?? "") ? "incomplete" : "transport";
      if (m) a.httpStatus = Number(m[1]);
      stop = true;
      delete call.counted;
      log();
      break;
    }
    delete call.counted;
    let action;
    try {
      action = JSON.parse(text.trim().replace(/^\x60{3}(json)?/, "").replace(/\x60{3}$/, ""));
    } catch { action = null; }
    const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
    if (
      Array.isArray(action?.read) && action.read.length > 0 && action.read.length <= names.length &&
      action.read.every((f) => typeof f === "string" && Object.hasOwn(files, f))
    ) {
      call.action = "read";
      action.read.forEach((f) => seen.add(f));
      feedback = "Files loaded. Write the fix.";
    } else if (
      isObj(action?.write) && Object.keys(action.write).length &&
      Object.entries(action.write).every(([f, v]) => fixture.editable.includes(f) && seen.has(f) && typeof v === "string")
    ) {
      call.action = "write-test";
      Object.assign(files, action.write);
      a.tests++;
      const code = Object.entries(files).filter(([f]) => f.endsWith(".js")).map(([, v]) => v).join("\n");
      const bad = verify(code, [{ name: "solve", cases: fixture.tests }]);
      a.passed = a.checks - bad.length;
      call.passed = a.passed;
      call.failedIndices = bad.map((x) => Number(x.split("#")[1]));
      if (!bad.length) { log(); break; }
      feedback = "Failed checks: " + bad.length + ". Recheck requirements. First failing input: " + JSON.stringify(fixture.tests[call.failedIndices[0]].args);
    } else {
      call.action = "invalid";
      feedback = "Invalid action. Read files before writing unless already loaded. Send one JSON object.";
    }
    log();
  }
  log();
}
try {
  for (const side of order) {
    if (stop) break;
    await run(side);
  }
} finally {
  trial.finished = new Date().toISOString();
  log();
  fs.closeSync(fd);
}
console.log(id, model, round, "baseline", trial.baseline?.passed ?? "n/a", "candidate", trial.candidate?.passed ?? "n/a", "of", fixture.tests.length, "usd", known ? spent.toFixed(4) : "n/a");
