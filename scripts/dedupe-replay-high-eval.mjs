import { openRouterAgentStep } from "../dist/openrouter-agent.js";
import { optimizeToolReadHistory } from "../dist/openrouter-context-dedupe.js";
import { tasks } from "./coding-tasks.mjs";
import { verify } from "./coding-check.mjs";
import { independentPricingTask } from "./independent-pricing-cases.mjs";
import { createHash, randomBytes } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  existsSync,
  openSync,
  closeSync,
  fsyncSync,
  unlinkSync,
  chmodSync,
} from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_MODELS = new Set([
  "anthropic/claude-sonnet-5.6",
  "anthropic/claude-opus-5.6",
]);
const EXPECTED_PROVIDER = "Anthropic";
const MAX_TOKENS = 4096;
const MAX_IN_USD = 5;
const MAX_OUT_USD = 21;
const REASONING = { effort: "high" };
const TOOL_NAME = "submit_code";
const FIXTURE_TOOL_NAME = "read_immutable_fixture";
const MODE = "observe";

const TASK = tasks.find((t) => t.name === "isPricingProfile");
if (!TASK) throw new Error("task missing");

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const readBytes = (rel) => readFileSync(new URL(rel, import.meta.url));

const BUILD_HASH = sha256(readBytes("../dist/openrouter-agent.js"));
const DEDUPE_HASH = sha256(readBytes("../dist/openrouter-context-dedupe.js"));
const VERIFIER_HASH = sha256(readBytes("./coding-check.mjs"));
const TASK_FILE_HASH = sha256(readBytes("./coding-tasks.mjs"));
const TASK_CASES_HASH = sha256(JSON.stringify(TASK.cases));
const TASK_SPEC_HASH = sha256(
  JSON.stringify({
    name: TASK.name,
    signature: TASK.signature,
    spec: TASK.spec,
    compact: TASK.compact,
  }),
);

// Fixed read_immutable_fixture result: actual repository public src/collector.ts text.
const FIXTURE_TEXT = readFileSync(
  new URL("../src/collector.ts", import.meta.url),
  "utf8",
);
const FIXTURE_HASH = sha256(FIXTURE_TEXT);
const RUNNER_HASH = sha256(readBytes("./dedupe-replay-high-eval.mjs"));
const INDEPENDENT_GRADER_HASH = sha256(readBytes("./independent-pricing-cases.mjs"));

function parseArgs(argv) {
  const [model, study, round, outPath] = argv;
  if (!ALLOWED_MODELS.has(model)) throw new Error("invalid model");
  if (study !== "aa" && study !== "ab") throw new Error("invalid study");
  if (round !== "1" && round !== "2") throw new Error("invalid round");
  if (typeof outPath !== "string" || !isAbsolute(outPath)) {
    throw new Error("output must be absolute path");
  }
  if (existsSync(outPath)) throw new Error("output already exists");
  return { model, study, round: Number(round), outPath };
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

// One consistent user prompt for both arms.
function buildPrompt() {
  return (
    "Implement the JavaScript function described below. Return the function by calling submit_code " +
    "with the function source in the `source` argument. The function runs in a bounded QuickJS VM with no host APIs.\n\n" +
    `Signature: ${TASK.signature}\n\nSpecification:\n${TASK.spec}`
  );
}
const PROMPT_TEXT = buildPrompt();
const PROMPT_HASH = sha256(PROMPT_TEXT);

// Tool definitions include both submit_code and read_immutable_fixture, but the
// forced tool_choice restricts the response to submit_code only.
function toolSpec() {
  return [
    {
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
    },
    {
      type: "function",
      function: {
        name: FIXTURE_TOOL_NAME,
        description: "Read an immutable fixture by fixture_id.",
        parameters: {
          type: "object",
          properties: { fixture_id: { type: "string" } },
          required: ["fixture_id"],
          additionalProperties: false,
        },
      },
    },
  ];
}

// Synthetic tool history: two identical read_immutable_fixture results with
// constant tool call IDs independent of arm. These assistant tool calls are
// created locally and are NOT produced by a real tool-using agent.
function buildSyntheticHistory() {
  const idA = "synthetic_read_1";
  const idB = "synthetic_read_2";
  return [
    { role: "user", content: PROMPT_TEXT },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: idA,
          type: "function",
          function: {
            name: FIXTURE_TOOL_NAME,
            arguments: JSON.stringify({ fixture_id: "collector" }),
          },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: idA,
      content: FIXTURE_TEXT,
    },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: idB,
          type: "function",
          function: {
            name: FIXTURE_TOOL_NAME,
            arguments: JSON.stringify({ fixture_id: "collector" }),
          },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: idB,
      content: FIXTURE_TEXT,
    },
  ];
}

function extractSource(message) {
  const calls = message.tool_calls;
  if (!Array.isArray(calls) || calls.length !== 1) return null;
  const call = calls[0];
  if (!call || call.type !== "function") return null;
  const fn = call.function;
  if (!fn || fn.name !== TOOL_NAME || typeof fn.arguments !== "string") return null;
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
    ...(r.reasoningTokens != null ? { reasoningTokens: r.reasoningTokens } : {}),
    contextDedupe: {
      applied: r.contextDedupe.applied,
      bytesSaved: r.contextDedupe.bytesSaved,
      ...(r.contextDedupe.profile ? { profile: r.contextDedupe.profile } : {}),
    },
  };
}

// Generic error categories only; never raw messages or secrets.
function errorCategory(e) {
  const m = e instanceof Error ? e.message : "";
  if (/timeout|timed out|abort/i.test(m)) return "timeout";
  if (/cost|usage|price/i.test(m)) return "cost_guard";
  if (/provider/i.test(m)) return "provider_mismatch";
  if (/http|status|fetch|network/i.test(m)) return "transport_error";
  if (/serializ/i.test(m)) return "serialization_error";
  if (/invalid/i.test(m)) return "invalid_options";
  return "internal_error";
}

async function runArm({ key, model, arm, contextDedupe, state, flush }) {
  const entry = {
    arm,
    contextDedupe,
    status: "pending",
    costUnknown: true,
    syntheticHistory: true,
    syntheticHistoryNote:
      "Assistant tool calls are synthetic and created locally; this is a replay with synthetic tool history, not a real tool-using agent.",
  };
  state.records.push(entry);
  flush();

  const messages = buildSyntheticHistory();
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
      mode: MODE,
      contextDedupe,
      onVerifiedUsage: (u) => {
        usage = u;
      },
    });
  } catch (e) {
    entry.status = "error";
    entry.error = errorCategory(e);
    const httpMatch =
      e instanceof Error ? /^OpenRouter returned HTTP (\d{3})\.$/.exec(e.message) : null;
    if (httpMatch) entry.httpStatus = Number(httpMatch[1]);
    if (usage) {
      entry.usage = { ...usage };
      entry.costUnknown = false;
    }
    state.arms.push({ arm, contextDedupe, status: "error" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  }

  if (usage) {
    entry.usage = { ...usage };
    entry.costUnknown = false;
  }
  entry.receipt = receiptRecord(step.receipt);
  entry.returnedModel = step.receipt.model;
  entry.returnedProvider = step.receipt.provider;
  entry.status = "received";
  flush();

  if (step.receipt.contextDedupe.applied !== (contextDedupe ? 1 : 0)) {
    entry.status = "intervention_mismatch";
    state.arms.push({ arm, contextDedupe, status: "intervention_mismatch" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  }

  // Validate returned tool call is exactly submit_code.
  const calls = step.message.tool_calls;
  const validCall =
    Array.isArray(calls) &&
    calls.length === 1 &&
    calls[0]?.type === "function" &&
    calls[0]?.function?.name === TOOL_NAME;

  if (!validCall) {
    entry.status = "invalid_tool_call";
    entry.tests = { total: TASK.cases.length, passed: 0 };
    state.arms.push({ arm, contextDedupe, status: "invalid_tool_call" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  }

  const source = extractSource(step.message);
  if (source == null) {
    entry.status = "invalid_submission";
    entry.tests = { total: TASK.cases.length, passed: 0 };
    state.arms.push({ arm, contextDedupe, status: "invalid_submission" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  }

  entry.sourceHash = sha256(source);
  let failures;
  try {
    failures = verify(source, [TASK]);
  } catch {
    entry.tests = null;
    entry.graderError = true;
    entry.status = "grader_error";
    state.arms.push({ arm, contextDedupe, status: "grader_error" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  }
  const total = TASK.cases.length;
  const passed = total - failures.length;
  entry.tests = { total, passed };
  entry.failureCount = failures.length;

  const independentTotal = independentPricingTask.cases.length;
  let independentFailures = null;
  let independentGraderFailed = false;
  try {
    independentFailures = verify(source, [independentPricingTask]);
  } catch {
    // Grader error: no raw message or source is exposed; not recorded as a response failure.
    independentGraderFailed = true;
  }
  if (independentGraderFailed) {
    entry.independentTests = null;
    entry.independentGraderError = true;
    entry.status = "grader_error";
    state.arms.push({ arm, contextDedupe, status: "grader_error" });
    state.ineligible = true;
    flush();
    return { aborted: true };
  } else {
    const independentFailureCount = independentFailures.length;
    entry.independentTests = {
      total: independentTotal,
      passed: independentTotal - independentFailureCount,
    };
    entry.independentFailureCount = independentFailureCount;
    entry.status =
      failures.length === 0 && independentFailureCount === 0 ? "pass" : "fail";
    if (entry.status === "fail") state.ineligible = true;
  }
  state.arms.push({ arm, contextDedupe, status: entry.status });
  flush();
  return { aborted: false };
}

function summarize(records) {
  const s = {
    calls: records.length,
    verifiedCalls: 0,
    costUnknownCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    costUsd: 0,
    verifiedCostLowerBoundUsd: 0,
    totalCostUsd: null,
  };
  for (const r of records) {
    if (r.costUnknown) s.costUnknownCalls++;
    if (r.usage) {
      s.verifiedCalls++;
      s.inputTokens += r.usage.prompt;
      s.outputTokens += r.usage.output;
      s.totalTokens += r.usage.total;
      if (r.usage.cached != null) s.cachedTokens += r.usage.cached;
      s.costUsd += r.usage.cost;
    }
  }
  s.verifiedCostLowerBoundUsd = s.costUsd;
  s.totalCostUsd = s.costUnknownCalls === 0 ? s.verifiedCostLowerBoundUsd : null;
  return s;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("missing OPENROUTER_API_KEY");

  const preflight = optimizeToolReadHistory(buildSyntheticHistory(), true);
  if (preflight.changes.length !== 1) {
    throw new Error("preflight optimizer check failed");
  }

  mkdirSync(dirname(args.outPath), { recursive: true, mode: 0o700 });

  const state = {
    schema: "dedupe-replay-high-eval/v1",
    label:
      "Experimental high-reasoning synthetic replay A/A and A/B with synthetic tool history; NOT a real tool-using agent.",
    model: args.model,
    study: args.study,
    round: args.round,
    task: TASK.name,
    configuration: {
      reasoningEffort: "high",
      maxTokens: 4096,
      task: TASK.name,
    },
    ineligible: false,
    hashes: {
      buildHash: BUILD_HASH,
      dedupeHash: DEDUPE_HASH,
      verifierHash: VERIFIER_HASH,
      taskFileHash: TASK_FILE_HASH,
      taskCasesHash: TASK_CASES_HASH,
      taskSpecHash: TASK_SPEC_HASH,
      promptHash: PROMPT_HASH,
      fixtureHash: FIXTURE_HASH,
      historyHash: sha256(JSON.stringify(buildSyntheticHistory())),
      runnerHash: RUNNER_HASH,
      independentGraderHash: INDEPENDENT_GRADER_HASH,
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

  // A/A: baseline false, candidate false. A/B: baseline false, candidate true.
  const baselineDedupe = false;
  const candidateDedupe = args.study === "ab";
  const order =
    args.round === 1
      ? [
          ["baseline", baselineDedupe],
          ["candidate", candidateDedupe],
        ]
      : [
          ["candidate", candidateDedupe],
          ["baseline", baselineDedupe],
        ];

  let aborted = false;
  for (const [arm, contextDedupe] of order) {
    const res = await runArm({
      key,
      model: args.model,
      arm,
      contextDedupe,
      state,
      flush,
    });
    if (res.aborted) {
      aborted = true;
      break;
    }
  }

  if (aborted) state.ineligible = true;
  state.totals = summarize(state.records);
  state.finishedAt = new Date().toISOString();
  flush();

  console.log(
    JSON.stringify({
      model: args.model,
      study: args.study,
      round: args.round,
      ineligible: state.ineligible,
      ...state.totals,
      outputFile: args.outPath,
    }),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error("FAIL:", errorCategory(e));
    process.exit(1);
  });
}