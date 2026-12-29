#!/usr/bin/env node
import fs from "node:fs";
import { parseArgs } from "node:util";
import { tasks as TASK_BANK } from "./benchmark-rerun-tasks.mjs";
import { verifyCodingAnswer } from "./benchmark-rerun-verify.mjs";

const EFFORTS = new Set(["none", "low", "medium", "high"]);
const MIN_TASKS = 20;
const MIN_REPETITIONS = 3;
const BOOTSTRAP_RESAMPLES = 10_000;
const TREATMENT_POLICY = "compact-guidance";

const { values } = parseArgs({
  options: {
    run: { type: "boolean", default: false },
    model: { type: "string" },
    effort: { type: "string" },
    budget: { type: "string" },
    tasks: { type: "string", default: "20" },
    repetitions: { type: "string", default: "3" },
    output: { type: "string" },
    seed: { type: "string", default: "20261229" }
  }
});

function fail(message) {
  throw new Error(message);
}

function parsePlan() {
  const tasks = Number(values.tasks);
  const repetitions = Number(values.repetitions);
  const budget = Number(values.budget);
  const seed = Number(values.seed);
  if (!values.model?.trim()) fail("Missing --model");
  if (!EFFORTS.has(values.effort ?? "")) fail("--effort must be none, low, medium, or high");
  if (!Number.isFinite(budget) || budget <= 0) fail("--budget must be a positive USD cap");
  if (!Number.isInteger(tasks) || tasks < MIN_TASKS) fail(`--tasks must be an integer >= ${MIN_TASKS}`);
  if (tasks > TASK_BANK.length) fail(`--tasks cannot exceed the ${TASK_BANK.length} self-contained coding tasks`);
  if (!Number.isInteger(repetitions) || repetitions < MIN_REPETITIONS) fail(`--repetitions must be an integer >= ${MIN_REPETITIONS}`);
  if (!Number.isInteger(seed)) fail("--seed must be an integer");
  if (values.run && !values.output) fail("--run requires --output NEW_FILE");
  return {
    run: values.run === true,
    model: values.model.trim(),
    effort: values.effort,
    budget,
    tasks,
    repetitions,
    output: values.output,
    seed
  };
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapInterval(values, seed = 20261229, resamples = BOOTSTRAP_RESAMPLES) {
  if (!Array.isArray(values) || values.length === 0) return undefined;
  const random = mulberry32(seed);
  const means = [];
  for (let sample = 0; sample < resamples; sample += 1) {
    let total = 0;
    for (let index = 0; index < values.length; index += 1) {
      total += values[Math.floor(random() * values.length)];
    }
    means.push(total / values.length);
  }
  means.sort((left, right) => left - right);
  const lower = means[Math.floor(0.025 * (means.length - 1))];
  const upper = means[Math.ceil(0.975 * (means.length - 1))];
  return { lower, upper, resamples, seed };
}

export function costPerSolvedTask(attempts) {
  const solved = attempts.filter((attempt) => attempt.solved === true).length;
  if (solved === 0) return undefined;
  const cost = attempts.reduce((total, attempt) => total + attempt.cost, 0);
  return cost / solved;
}

export function taskCostPerSolve(attempts) {
  const byTask = new Map();
  for (const attempt of attempts) {
    const current = byTask.get(attempt.task) ?? [];
    current.push(attempt);
    byTask.set(attempt.task, current);
  }
  return [...byTask.values()].map(costPerSolvedTask).filter((value) => value !== undefined);
}

function baselinePrompt(task) {
  return [
    "Implement the following function in plain JavaScript.",
    "Return only a runnable named function declaration and any helpers.",
    "No imports, TypeScript, exports, or markdown.",
    task.signature,
    task.spec
  ].join("\n");
}

function treatmentPrompt(task, compactGuidance) {
  return `${baselinePrompt(task)}\nTokenPilot treatment: ${compactGuidance}`;
}

async function loadTreatmentGuidance() {
  const { COMPACT_GUIDANCE } = await import("../dist/optimization.js");
  return COMPACT_GUIDANCE;
}

async function main() {
  const plan = parsePlan();
  const selected = TASK_BANK.slice(0, plan.tasks);
  const summary = {
    type: "plan",
    model: plan.model,
    effort: plan.effort,
    budgetUsd: plan.budget,
    tasks: selected.map((task) => task.name),
    taskCount: selected.length,
    repetitions: plan.repetitions,
    arms: {
      observe: "plain task prompt",
      treatment: TREATMENT_POLICY
    },
    verification: "automated case checks",
    primaryMetric: "cost-per-solved-task",
    interval: "95% bootstrap",
    bootstrapResamples: BOOTSTRAP_RESAMPLES,
    seed: plan.seed
  };
  if (!plan.run) {
    process.stdout.write(`${JSON.stringify({ ...summary, dryRun: true }, null, 2)}\n`);
    return;
  }
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) fail("Missing OPENROUTER_API_KEY");
  const { complete } = await import("../dist/openrouter.js");
  const compactGuidance = await loadTreatmentGuidance();
  const fd = fs.openSync(plan.output, "wx", 0o600);
  const attempts = [];
  let spent = 0;
  try {
    fs.writeFileSync(fd, `${JSON.stringify({ ...summary, started: new Date().toISOString() })}\n`);
    for (const [taskIndex, task] of selected.entries()) {
      for (let repetition = 0; repetition < plan.repetitions; repetition += 1) {
        const order = (taskIndex + repetition) % 2 === 0 ? ["observe", "treatment"] : ["treatment", "observe"];
        for (const arm of order) {
          if (spent >= plan.budget) fail("Budget exceeded");
          const prompt = arm === "treatment" ? treatmentPrompt(task, compactGuidance) : baselinePrompt(task);
          const result = await complete({
            key,
            model: plan.model,
            prompt,
            maxTokens: 800,
            maxInputUsdPerMillion: 8,
            maxOutputUsdPerMillion: 40,
            effort: plan.effort
          });
          spent += result.cost;
          if (spent > plan.budget) fail("Budget exceeded");
          const verdict = verifyCodingAnswer(result.answer, task);
          const attempt = {
            type: "attempt",
            task: task.name,
            repetition,
            arm,
            model: result.model,
            effort: plan.effort,
            cost: result.cost,
            input: result.input,
            output: result.output,
            solved: verdict.solved,
            failures: verdict.failures
          };
          attempts.push(attempt);
          fs.writeFileSync(fd, `${JSON.stringify(attempt)}\n`);
        }
      }
    }
    const report = {
      type: "end",
      spent,
      budget: plan.budget,
      observe: {
        costPerSolvedTask: costPerSolvedTask(attempts.filter((attempt) => attempt.arm === "observe")),
        bootstrap95: bootstrapInterval(taskCostPerSolve(attempts.filter((attempt) => attempt.arm === "observe")), plan.seed)
      },
      treatment: {
        costPerSolvedTask: costPerSolvedTask(attempts.filter((attempt) => attempt.arm === "treatment")),
        bootstrap95: bootstrapInterval(taskCostPerSolve(attempts.filter((attempt) => attempt.arm === "treatment")), plan.seed)
      },
      finished: new Date().toISOString()
    };
    fs.writeFileSync(fd, `${JSON.stringify(report)}\n`);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    fs.closeSync(fd);
  }
}

const invokedDirectly = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url));
if (invokedDirectly) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
