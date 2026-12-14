import fs from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { complete } from "../dist/openrouter.js";
import { verify } from "./coding-check.mjs";
import { fixtures } from "./agentic-fixture.mjs";

const MODELS = {
  haiku: "anthropic/claude-haiku-5.5",
  gemini: "google/gemini-4-neon",
  kimi: "moonshotai/kimi-k3.1-pro",
  minimax: "minimax/minimax-m4",
};
const MAX_CALLS = 6;
const MAX_PROMPT_BYTES = 48000;
const MAX_PAIR_USD = 1.25;
const CALL_RESERVE_USD = 0.26;
const hash = (x) => createHash("sha256").update(x).digest("hex");

export function compressObservation(current, retained, obsNo) {
  const out = {};
  let refs = 0;
  let saved = 0;
  for (const [path, content] of Object.entries(current)) {
    const prev = retained.get(path);
    if (prev && prev.content === content) {
      const ref = { ref: { path, observation: prev.obs } };
      out[path] = ref;
      refs++;
      saved += JSON.stringify(content).length - JSON.stringify(ref).length;
    } else {
      out[path] = content;
      retained.set(path, { obs: obsNo, content });
    }
  }
  return { files: out, refs, saved };
}

export function restoreFile(path, retained) {
  return retained.get(path)?.content;
}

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
    ![1, 2, 3].includes(round)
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
    policy: "context-pilot-exact-file-refs-v1",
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
All files are preloaded in the workspace. Use JSON only. Each action edits exactly one editable file and runs the tests: {"write":{"path":"complete JS source"}}. Optional {"read":["path"]} restores full file contents for requested files. Shared global JS function declarations, no imports, modules, dependencies or markdown. A passing run stops automatically. Each request is one tool action. Up to ${MAX_CALLS} actions.`;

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
    for (let step = 0; step < MAX_CALLS; step++) {
      const obsNo = step + 1;
      let snapshot = { ...files };
      let c = null;
      if (candidate) {
        c = compressObservation(files, retained, obsNo);
        snapshot = c.files;
      }
      const obs = { observation: obsNo, workspace: snapshot, feedback };
      const state = [...history, obs];
      const prompt = [
        base,
        'Workspace entries shaped {"ref":{"path","observation"}} mean exact unchanged contents of that file from the earlier observation.',
        "Action " + obsNo + ". Workspace observations:",
        JSON.stringify(state),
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
      const keys = Object.keys(files);
      if (
        Array.isArray(action?.read) &&
        action.read.length > 0 &&
        action.read.length <= keys.length &&
        action.read.every((f) => typeof f === "string" && Object.hasOwn(files, f))
      ) {
        call.action = "read";
        a.reads += action.read.length;
        const restored = Object.fromEntries(
          action.read.map((f) => [f, candidate ? restoreFile(f, retained) ?? files[f] : files[f]]),
        );
        feedback = "Requested files (full contents): " + JSON.stringify(restored);
        history.push({ observation: obsNo, workspace: snapshot, feedback: obs.feedback, action: { read: action.read } });
        flush();
        continue;
      }
      const w = action?.write;
      const wk = w && typeof w === "object" ? Object.keys(w) : [];
      if (
        wk.length === 1 &&
        fixture.editable.includes(wk[0]) &&
        typeof w[wk[0]] === "string"
      ) {
        call.action = "write-test";
        Object.assign(files, w);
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
        call.fileSha256 = hash(w[wk[0]]);
        history.push({ observation: obsNo, workspace: snapshot, feedback: obs.feedback, action });
        if (!bad.length) {
          flush();
          break;
        }
        feedback =
          "Failed checks: " +
          bad.length +
          ". Recheck requirements. First failing input: " +
          JSON.stringify(fixture.tests[call.failedIndices[0]].args);
      } else {
        call.action = "invalid";
        feedback =
          "Invalid action. Send one JSON object editing exactly one editable file, or a read.";
        history.push({ observation: obsNo, workspace: snapshot, feedback: obs.feedback, action });
      }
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
