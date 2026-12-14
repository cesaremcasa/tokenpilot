import fs from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { complete } from "../dist/openrouter.js";
import { verify } from "./coding-check.mjs";
import { fixtures } from "./agentic-fixture.mjs";
import { compressObservation } from "./context-pilot.mjs";

const MODELS = {
  haiku: "anthropic/claude-haiku-5.5",
  gemini: "google/gemini-4-neon",
  kimi: "moonshotai/kimi-k3.1-pro",
  minimax: "minimax/minimax-m4",
};
const TURNS = 3;
const MAX_PROMPT_BYTES = 48000;
const MAX_PAIR_USD = 1.25;
const CALL_RESERVE_USD = 0.26;
const hash = (x) => createHash("sha256").update(x).digest("hex");

const stripFence = (text) => {
  const t = text.trim();
  const m = /^\x60{3}[^\n]*\n([\s\S]*?)\n?\x60{3}$/.exec(t);
  return m ? m[1] : t;
};

async function main() {
  const [id, modelKey, mode, nRaw, file] = process.argv.slice(2);
  const fixture = fixtures.find((t) => t.id === id);
  const round = Number(nRaw);
  const key = process.env.OPENROUTER_API_KEY;
  if (
    !["aa", "ab"].includes(mode) ||
    !Object.hasOwn(MODELS, modelKey) ||
    !fixture ||
    !key ||
    !file ||
    ![1, 2, 3].includes(round) ||
    !Array.isArray(fixture.editable) ||
    fixture.editable.length !== 3 || id !== "agentic"
  )
    throw new Error("Invalid pilot configuration");
  const model = MODELS[modelKey];
  const fd = fs.openSync(file, "wx", 0o600);
  const order = round % 2 ? ["baseline", "candidate"] : ["candidate", "baseline"];
  let spent = 0;
  const trial = {
    mode,
    id,
    modelKey,
    model,
    round,
    order,
    started: new Date().toISOString(),
    policy: "context-sequence-v1",
    effort: "low",
  };
  const flush = () => {
    fs.ftruncateSync(fd, 0);
    fs.writeSync(fd, JSON.stringify(trial) + "\n", 0);
    fs.fsyncSync(fd);
  };
  const base = `Repair this in-memory JavaScript project. ${fixture.goal}
Files: ${JSON.stringify(Object.keys(fixture.files))}
Editable: ${JSON.stringify(fixture.editable)}
All files are preloaded in the workspace. There are exactly ${TURNS} turns. Each turn names one editable file path. Reply with ONLY the complete JavaScript source of that file: no JSON, no commentary, no markdown. Your source replaces that file and the tests run. Shared global JS function declarations, no imports, modules or dependencies. The sequence continues for all ${TURNS} turns even after a passing run.`;

  async function run(side) {
    const files = { ...fixture.files };
    const candidate = side === "candidate" && mode === "ab";
    const a = (trial[side] = {
      calls: [],
      reads: 0,
      writes: 0,
      tests: 0,
      checks: fixture.tests.length,
      passed: 0,
      refs: 0,
      charsSaved: 0,
    });
    const retained = new Map();
    const history = [];
    let feedback = "Files preloaded.";
    for (let step = 0; step < TURNS; step++) {
      const obsNo = step + 1;
      const target = fixture.editable[step % fixture.editable.length];
      let snapshot = { ...files };
      let c = null;
      if (candidate) {
        c = compressObservation(files, retained, obsNo);
        snapshot = c.files;
      }
      const obs = { observation: obsNo, workspace: snapshot, feedback, target };
      const state = [...history, obs];
      const prompt = [
        base,
        'Workspace entries shaped {"ref":{"path","observation"}} mean exact unchanged contents of that file from the earlier observation.',
        "Turn " + obsNo + " of " + TURNS + ". Workspace observations:",
        JSON.stringify(state),
        "Send ONLY the complete source code for: " + target,
      ].join("\n");
      if (
        Buffer.byteLength(prompt) > MAX_PROMPT_BYTES ||
        spent + CALL_RESERVE_USD > MAX_PAIR_USD
      ) {
        a.error = "guard";
        break;
      }
      if (c) {
        a.refs += c.refs;
        a.charsSaved += c.saved;
      }
      const start = performance.now();
      const call = {
        step,
        path: target,
        promptSha256: hash(prompt),
        promptChars: prompt.length,
        refs: c ? c.refs : 0,
        charsSaved: c ? c.saved : 0,
      };
      a.calls.push(call);
      const capture = (usage) => {
        Object.assign(call, usage, {
          latencyMs: Math.round(performance.now() - start),
        });
        spent += Number(usage.cost) || 0;
      };
      let text;
      try {
        const req = {
          key,
          model,
          prompt,
          maxTokens: 3500,
          effort: "low",
          maxInputUsdPerMillion: 4,
          maxOutputUsdPerMillion: 18,
          onIncomplete: capture,
        };
        if (modelKey === "haiku") req.provider = "anthropic";
        const { answer, ...usage } = await complete(req);
        capture(usage);
        text = answer;
        call.answerSha256 = hash(text);
        call.answerChars = text.length;
      } catch (e) {
        a.error = /HTTP \d+/.exec(e?.message ?? "")?.[0] ?? "unverified";
        flush();
        break;
      }
      const source = stripFence(String(text ?? ""));
      if (!source) {
        call.action = "invalid";
        feedback = "Invalid action. Empty source for " + target + ".";
        history.push({ observation: obsNo, workspace: snapshot, feedback: obs.feedback, target });
        flush();
        continue;
      }
      call.action = "write-test";
      files[target] = source;
      a.writes++;
      a.tests++;
      const code = Object.entries(files)
        .filter(([f]) => f.endsWith(".js"))
        .map(([, v]) => v)
        .join("\n");
      const bad = verify(code, [{ name: "solve", cases: fixture.tests }]);
      a.passed = a.checks - bad.length;
      call.passed = a.passed;
      call.failedIndices = bad.map((x) => Number(x.split("#")[1]));
      call.fileSha256 = hash(source);
      history.push({ observation: obsNo, workspace: snapshot, feedback: obs.feedback, target });
      feedback = "Passed " + a.passed + "/" + a.checks + ".";
      if (bad.length)
        feedback +=
          " First failing input: " +
          JSON.stringify(fixture.tests[call.failedIndices[0]].args);
      flush();
    }
    flush();
  }

  try {
    for (const side of order) await run(side);
    trial.spent = spent;
    trial.finished = new Date().toISOString();
    flush();
  } finally {
    fs.closeSync(fd);
  }
  console.log(
    id,
    modelKey,
    round,
    trial.baseline?.passed,
    trial.candidate?.passed,
    trial.baseline?.checks,
    spent,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
