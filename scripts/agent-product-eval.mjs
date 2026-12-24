import { openRouterAgentStep, BALANCED_CODING_INSTRUCTION } from "../dist/openrouter-agent.js";
import { tasks } from "./coding-tasks.mjs";
import { verify } from "./coding-check.mjs";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, openSync, closeSync, fsyncSync, unlinkSync, chmodSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_MODELS = new Set(["anthropic/claude-sonnet-5.6", "anthropic/claude-opus-5.6"]);
const EXPECTED_PROVIDER = "Anthropic";
const BALANCED_PROFILE = "balanced-coding-v2";
const MAX_TURNS = 3;
const MAX_TOKENS = 1800;
const MAX_IN_USD = 5;
const MAX_OUT_USD = 21;
const REASONING = { effort: "low" };
const TOOL_NAME = "submit_code";
const TASK = tasks.find((t) => t.name === "isSupportedNodeVersion");
if (!TASK) throw new Error("task missing");

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const readBytes = (rel) => readFileSync(new URL(rel, import.meta.url));

const BUILD_HASH = sha256(readBytes("../dist/openrouter-agent.js"));
const POLICY_HASH = sha256(BALANCED_CODING_INSTRUCTION);
const VERIFIER_HASH = sha256(readBytes("./coding-check.mjs"));
const TASK_FILE_HASH = sha256(readBytes("./coding-tasks.mjs"));
const NODE_SUPPORT_HASH = sha256(readBytes("../dist/node-support.js"));
const TASK_CASES_HASH = sha256(JSON.stringify(TASK.cases));
const TASK_SPEC_HASH = sha256(JSON.stringify({ name: TASK.name, signature: TASK.signature, spec: TASK.spec, compact: TASK.compact }));

function parseArgs(argv) {
  const [model, round, study, outPath] = argv;
  if (!ALLOWED_MODELS.has(model)) throw new Error("invalid model");
  if (round !== "1" && round !== "2") throw new Error("invalid round");
  if (study !== "aa" && study !== "ab") throw new Error("invalid study");
  if (typeof outPath !== "string" || !isAbsolute(outPath)) throw new Error("output must be absolute path");
  if (existsSync(outPath)) throw new Error("output already exists");
  return { model, round: Number(round), study, outPath };
}

function atomicWrite(path, state) {
  const tmp = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  let fd;
  try {
    fd = openSync(tmp, "wx", 0o600);
    writeFileSync(fd, JSON.stringify(state, null, 2) + "\n");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, path);
    chmodSync(path, 0o600);
  } catch (e) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Best-effort cleanup; preserve original error.
      }
    }
    try {
      unlinkSync(tmp);
    } catch {
      // Best-effort cleanup; preserve original error.
    }
    throw e;
  }
}

function createOutput(path, state) {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(state, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Build the actual prompt text from the task, byte-for-byte as sent.
function buildPrompt() {
  return (
    "Implement the JavaScript function described below. Return the function by calling submit_code " +
    "with the function source in the `source` argument. The function runs in a bounded QuickJS VM with no host APIs.\n\n" +
    `Signature: ${TASK.signature}\n\nSpecification:\n${TASK.spec}`
  );
}
const PROMPT_TEXT = buildPrompt();
const PROMPT_HASH = sha256(PROMPT_TEXT);

function toolSpec() {
  return [{
    type: "function",
    function: {
      name: TOOL_NAME,
      description: "Submit the final JavaScript function source.",
      parameters: {
        type: "object",
        properties: { source: { type: "string" } },
        required: ["source"],
        additionalProperties: false,
      },
    },
  }];
}

function extractSource(message) {
  const calls = message.tool_calls;
  if (!Array.isArray(calls) || calls.length !== 1) return null;
  const fn = calls[0]?.function;
  if (!fn || typeof fn.arguments !== "string") return null;
  try {
    const args = JSON.parse(fn.arguments);
    return typeof args?.source === "string" ? args.source : null;
  } catch {
    return null;
  }
}

function receiptRecord(r) {
  return {
    mode: r.mode,
    ...(r.profile ? { profile: r.profile } : {}),
    instructionSent: r.instructionSent,
    model: r.model,
    provider: r.provider,
    prompt: r.prompt,
    output: r.output,
    total: r.total,
    cost: r.cost,
    ...(r.cached != null ? { cached: r.cached } : {}),
  };
}

function receiptValid(r, mode, model) {
  const wantProfile = mode === "balanced" ? BALANCED_PROFILE : undefined;
  return (
    r &&
    r.mode === mode &&
    r.profile === wantProfile &&
    r.instructionSent === (mode === "balanced") &&
    r.model === model &&
    typeof r.provider === "string" &&
    r.provider.trim().toLowerCase() === EXPECTED_PROVIDER.toLowerCase()
  );
}

// Generic error categories only; never raw messages.
function errorCategory(e) {
  const m = e instanceof Error ? e.message : "";
  if (/timeout|timed out|abort/i.test(m)) return "timeout";
  if (/cost|usage|price/i.test(m)) return "cost_guard";
  if (/provider/i.test(m)) return "provider_mismatch";
  if (/http|status|fetch|network/i.test(m)) return "transport_error";
  return "internal_error";
}

async function runArm({ key, model, mode, arm, state, flush }) {
  const messages = [{ role: "user", content: PROMPT_TEXT }];
  const armRecords = [];
  let passedAll = false;

  for (let turn = 1; turn <= MAX_TURNS && !passedAll; turn++) {
    const entry = { arm, turn, mode, status: "pending", costUnknown: true };
    state.records.push(entry);
    armRecords.push(entry);
    flush();

    let usage = null;
    let step = null;
    try {
      step = await openRouterAgentStep({
        key,
        model,
        provider: "Anthropic",
        expectedProviderName: EXPECTED_PROVIDER,
        maxTokens: MAX_TOKENS,
        maxInputUsdPerMillion: MAX_IN_USD,
        maxOutputUsdPerMillion: MAX_OUT_USD,
        messages,
        tools: toolSpec(),
        toolChoice: "auto",
        reasoning: REASONING,
        mode,
        onVerifiedUsage: (u) => { usage = u; },
      });
    } catch (e) {
      entry.status = "error";
      entry.error = errorCategory(e);
      const httpMatch = (e instanceof Error ? /^OpenRouter returned HTTP (\d{3})\.$/.exec(e.message) : null);
      if (httpMatch) entry.httpStatus = Number(httpMatch[1]);
      if (usage) {
        entry.usage = { ...usage };
        entry.usageIneligible = true;
        entry.costUnknown = false;
      }
      state.arms.push({ arm, mode, status: "aborted" });
      state.ineligible = true;
      flush();
      return { aborted: true, passedAll: false, armRecords };
    }

    if (usage) {
      entry.usage = { ...usage };
      entry.costUnknown = false;
    }
    entry.receipt = receiptRecord(step.receipt);
    if (!receiptValid(step.receipt, mode, model)) {
      entry.status = "ineligible_receipt";
      entry.usageIneligible = true;
      state.ineligible = true;
      state.arms.push({ arm, mode, status: "ineligible" });
      flush();
      return { aborted: true, passedAll: false, armRecords };
    }

    messages.push({
      role: "assistant",
      content: step.message.content,
      tool_calls: step.message.tool_calls,
    });

    const source = extractSource(step.message);
    if (source == null) {
      entry.status = "invalid_submission";
      entry.tests = { total: TASK.cases.length, passed: 0 };
      flush();
      const callId = step.message.tool_calls?.[0]?.id;
      if (typeof callId === "string" && callId.length > 0) {
        messages.push({
          role: "tool",
          tool_call_id: callId,
          content: "Invalid submission: call submit_code exactly once with a string `source`.",
        });
      } else {
        messages.push({
          role: "user",
          content: "Invalid submission: call submit_code exactly once with a string `source`.",
        });
      }
      continue;
    }

    entry.sourceHash = sha256(source);
    const failures = verify(source, [TASK]);
    const total = TASK.cases.length;
    entry.tests = { total, passed: total - failures.length };
    passedAll = failures.length === 0;
    entry.status = passedAll ? "pass" : "fail";
    entry.failureCount = failures.length;
    flush();

    const callId = step.message.tool_calls[0].id;
    const summary = passedAll
      ? "All tests passed."
      : `Failed ${failures.length} of ${total} tests. Fix the implementation and resubmit via submit_code.`;
    messages.push({ role: "tool", tool_call_id: callId, content: summary });
  }

  state.arms.push({ arm, mode, status: passedAll ? "pass" : "exhausted" });
  flush();
  return { aborted: false, passedAll, armRecords };
}

function summarize(records) {
  const s = {
    calls: records.length,
    verifiedEligibleCalls: 0,
    verifiedIneligibleCalls: 0,
    costUnknownCalls: 0,
    eligible: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 },
    ineligible: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 },
    verifiedCostLowerBoundUsd: 0,
    totalCostUsd: null,
  };
  for (const r of records) {
    if (r.costUnknown) s.costUnknownCalls++;
    if (r.usage) {
      const bucket = r.usageIneligible ? s.ineligible : s.eligible;
      if (r.usageIneligible) s.verifiedIneligibleCalls++;
      else s.verifiedEligibleCalls++;
      bucket.inputTokens += r.usage.prompt;
      bucket.outputTokens += r.usage.output;
      bucket.totalTokens += r.usage.total;
      bucket.costUsd += r.usage.cost;
    }
  }
  s.verifiedCostLowerBoundUsd = s.eligible.costUsd + s.ineligible.costUsd;
  s.totalCostUsd = s.costUnknownCalls === 0 ? s.verifiedCostLowerBoundUsd : null;
  return s;
}

function pairEligible(outcomes, records) {
  for (const arm of ["baseline", "candidate"]) {
    const res = outcomes[arm];
    if (!res || res.aborted || res.passedAll !== true) return false;
  }
  const armRecs = records.filter((r) => r.arm === "baseline" || r.arm === "candidate");
  for (const r of armRecs) {
    if (r.status !== "pass" && r.status !== "fail") return false;
    if (!r.receipt) return false;
    if (r.usageIneligible || r.costUnknown) return false;
  }
  const providers = new Set(armRecs.map((r) => r.receipt.provider.trim().toLowerCase()));
  if (providers.size !== 1) return false;
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("missing OPENROUTER_API_KEY");

  mkdirSync(dirname(args.outPath), { recursive: true, mode: 0o700 });

  const state = {
    schema: "agent-product-eval/v2",
    label: "product source build; controlled function task (not native CLI or large repo)",
    model: args.model,
    round: args.round,
    study: args.study,
    task: TASK.name,
    ineligible: false,
    hashes: {
      buildHash: BUILD_HASH,
      nodeSupportHash: NODE_SUPPORT_HASH,
      policyHash: POLICY_HASH,
      verifierHash: VERIFIER_HASH,
      taskFileHash: TASK_FILE_HASH,
      taskCasesHash: TASK_CASES_HASH,
      taskSpecHash: TASK_SPEC_HASH,
      promptHash: PROMPT_HASH,
    },
    startedAt: new Date().toISOString(),
    records: [],
    arms: [],
  };
  const flush = () => {
    state.updatedAt = new Date().toISOString();
    atomicWrite(args.outPath, state);
  };
  createOutput(args.outPath, state);

  const baselineMode = "observe";
  const candidateMode = args.study === "aa" ? "observe" : "balanced";
  const order = args.round === 1
    ? [["baseline", baselineMode], ["candidate", candidateMode]]
    : [["candidate", candidateMode], ["baseline", baselineMode]];

  const outcomes = {};
  for (const [arm, mode] of order) {
    const res = await runArm({ key, model: args.model, mode, arm, state, flush });
    outcomes[arm] = res;
    if (res.aborted) break;
  }

  const complete = Object.keys(outcomes).length === 2 && !Object.values(outcomes).some((r) => r.aborted);
  if (!complete) state.ineligible = true;
  const eligible = complete && pairEligible(outcomes, state.records);
  if (!eligible) state.ineligible = true;
  state.pairMatch = eligible;
  state.totals = summarize(state.records);
  state.finishedAt = new Date().toISOString();
  flush();

  console.log(JSON.stringify({
    model: args.model,
    round: args.round,
    study: args.study,
    pairMatch: state.pairMatch,
    ineligible: state.ineligible,
    ...state.totals,
    outputFile: args.outPath,
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error("FAIL:", errorCategory(e));
    process.exit(1);
  });
}
