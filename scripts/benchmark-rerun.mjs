#!/usr/bin/env node
import fs from "node:fs";
import { parseArgs } from "node:util";

const EFFORTS = new Set(["none", "low", "medium", "high"]);
const MIN_TASKS = 20;
const MIN_REPETITIONS = 3;
const BOOTSTRAP_RESAMPLES = 10_000;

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

async function main() {
  const plan = parsePlan();
  const summary = {
    type: "plan",
    model: plan.model,
    effort: plan.effort,
    budgetUsd: plan.budget,
    tasks: plan.tasks,
    repetitions: plan.repetitions,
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
  const fd = fs.openSync(plan.output, "wx", 0o600);
  let spent = 0;
  try {
    fs.writeFileSync(fd, `${JSON.stringify({ ...summary, started: new Date().toISOString() })}\n`);
    for (let task = 0; task < plan.tasks; task += 1) {
      for (let repetition = 0; repetition < plan.repetitions; repetition += 1) {
        for (const arm of ["observe", "treatment"]) {
          if (spent >= plan.budget) fail("Budget exceeded");
          const prompt = `TokenPilot rerun task ${task + 1} repetition ${repetition + 1} arm ${arm}. Reply with OK.`;
          const result = await complete({
            key,
            model: plan.model,
            prompt,
            maxTokens: 16,
            maxInputUsdPerMillion: 8,
            maxOutputUsdPerMillion: 40,
            effort: plan.effort
          });
          spent += result.cost;
          if (spent > plan.budget) fail("Budget exceeded");
          fs.writeFileSync(fd, `${JSON.stringify({
            type: "attempt",
            task,
            repetition,
            arm,
            model: result.model,
            cost: result.cost,
            input: result.input,
            output: result.output,
            solved: result.answer.trim() === "OK"
          })}\n`);
        }
      }
    }
    fs.writeFileSync(fd, `${JSON.stringify({ type: "end", spent, finished: new Date().toISOString() })}\n`);
    process.stdout.write(`${JSON.stringify({ spent, budget: plan.budget })}\n`);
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
