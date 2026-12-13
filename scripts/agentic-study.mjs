import fs from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { complete } from "../dist/openrouter.js";
import { CODEX_V13_TOKEN_EFFICIENCY_INSTRUCTION as policy } from "../dist/optimization.js";
import { verify } from "./coding-check.mjs";
import { fixtures } from "./agentic-fixture.mjs";

const [id, model, file, n, variant] = process.argv.slice(2);
const fixture = fixtures.find((t) => t.id === id);
const round = Number(n);
const key = process.env.OPENROUTER_API_KEY;
if (
  (variant !== undefined && variant !== "prefetch") ||
  !fixture ||
  !key ||
  !file ||
  ![1, 2, 3, 4].includes(round) ||
  !["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5"].includes(model)
)
  throw new Error("Invalid study configuration");
const fd = fs.openSync(file, "wx", 0o600);
const hash = (x) => createHash("sha256").update(x).digest("hex");
const order = round % 2 ? ["baseline", "candidate"] : ["candidate", "baseline"];
let spent = 0;
const prefetch = variant === "prefetch";
const trial = {
  id,
  model,
  round,
  order,
  started: new Date().toISOString(),
  policy: prefetch
    ? "small-workspace-prefetch-v1"
    : "codex-v13-guidance-and-snapshot-reuse",
};
const log = () => {
  fs.writeFileSync(fd, JSON.stringify(trial) + "\n");
  fs.fsyncSync(fd);
};
const base = `Repair this in-memory JavaScript project. ${fixture.goal}
Files: ${JSON.stringify(Object.keys(fixture.files))}
Editable: ${JSON.stringify(fixture.editable)}
Use JSON only. Read files first with {"read":["path",...]}. Then edit and run tests with {"write":{"path":"complete JS source",...}}. Each write runs the checks. On failure use feedback to repair. Shared global JS function declarations, no imports, modules, dependencies or markdown. A passing run stops automatically. Each request is one tool action. Up to six actions.`;

async function run(side) {
  const files = { ...fixture.files };
  const a = (trial[side] = {
    calls: [],
    reads: 0,
    writes: 0,
    tests: 0,
    checks: fixture.tests.length,
    passed: 0,
  });
  const preload = prefetch && side === "candidate";
  const seen = new Set(preload ? Object.keys(files) : []);
  if (preload) a.reads = seen.size;
  const history = [];
  let feedback = "";
  for (let step = 0; step < 6; step++) {
    const optimized = side === "candidate";
    const state = optimized
      ? {
          current: Object.fromEntries([...seen].map((f) => [f, files[f]])),
          feedback,
        }
      : history;
    const prompt = preload
      ? [
          fixture.goal,
          "All project files are loaded. Editable: " +
            fixture.editable.join(", "),
          'Reply only {"write":{"path":"complete JS source",...}} to edit and run tests. Shared JS declarations, no modules or dependencies. Optional {"read":["path"]}. Six actions max. Stop on pass.',
          JSON.stringify(state),
        ].join("\n")
      : [
          base,
          optimized ? policy : "",
          "Action " + (step + 1) + ". Workspace observations:",
          JSON.stringify(state),
        ].join("\n");
    if (Buffer.byteLength(prompt) > 24000 || spent + 0.09 > 1.25) {
      a.error = "guard";
      break;
    }
    const start = performance.now();
    const call = { step, promptSha256: hash(prompt) };
    a.calls.push(call);
    const capture = (usage) => {
      Object.assign(call, usage, {
        latencyMs: Math.round(performance.now() - start),
      });
      spent += usage.cost;
    };
    let text;
    try {
      const { answer, ...usage } = await complete({
        key,
        model,
        provider: "anthropic",
        prompt,
        maxTokens: 4000,
        maxInputUsdPerMillion: 2,
        maxOutputUsdPerMillion: 10,
        onIncomplete: capture,
      });
      capture(usage);
      text = answer;
      call.answerSha256 = hash(text);
    } catch (e) {
      a.error = /HTTP \d+/.exec(e.message)?.[0] ?? "unverified";
      break;
    }
    let action;
    try {
      action = JSON.parse(
        text
          .trim()
          .replace(/^\x60{3}(json)?/, "")
          .replace(/\x60{3}$/, ""),
      );
    } catch {
      action = null;
    }
    let observation;
    if (
      Array.isArray(action?.read) &&
      action.read.length > 0 &&
      action.read.length <= Object.keys(files).length &&
      action.read.every((f) => typeof f === "string" && Object.hasOwn(files, f))
    ) {
      call.action = "read";
      a.reads += action.read.length;
      observation = Object.fromEntries(
        action.read.map((f) => {
          seen.add(f);
          return [f, files[f]];
        }),
      );
      feedback = "Files loaded. Write the fix.";
    } else if (
      action?.write &&
      Object.keys(action.write).length &&
      Object.entries(action.write).every(
        ([f, v]) =>
          fixture.editable.includes(f) && seen.has(f) && typeof v === "string",
      )
    ) {
      call.action = "write-test";
      Object.assign(files, action.write);
      a.writes += Object.keys(action.write).length;
      a.tests++;
      const code = Object.entries(files)
        .filter(([f]) => f.endsWith(".js"))
        .map(([, v]) => v)
        .join("\n");
      const bad = verify(code, [{ name: "solve", cases: fixture.tests }]);
      a.passed = a.checks - bad.length;
      call.passed = a.passed;
      call.failedIndices = bad.map((x) => Number(x.split("#")[1]));
      if (!bad.length) break;
      feedback =
        "Failed checks: " +
        bad.length +
        ". Recheck requirements. First failing input: " +
        JSON.stringify(fixture.tests[call.failedIndices[0]].args);
      observation = feedback;
    } else {
      call.action = "invalid";
      observation = feedback =
        "Invalid action. Read files before writing. Send one JSON object.";
    }
    history.push({ action, observation });
  }
  log();
}
for (const side of order) await run(side);
trial.finished = new Date().toISOString();
log();
fs.closeSync(fd);
console.log(
  id,
  model,
  round,
  trial.baseline.passed,
  trial.candidate.passed,
  trial.baseline.checks,
  spent,
);
