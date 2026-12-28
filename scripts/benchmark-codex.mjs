#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const HELP = `TokenPilot paired Codex benchmark\n\nUsage:\n  npm run benchmark:codex -- --repo PATH --prompt-file PATH --model MODEL --task-id ID --task-kind KIND --checks-json-file PATH [--pairs 3] [--setup-json-file PATH] [--output PATH] [--keep-worktrees]\n\nChecks/setup JSON files contain arrays of argv arrays, e.g. [["npm","test"]]. No shell is used.\n`;
const TASK_KINDS = new Set(["feature", "bugfix", "research", "operations", "benchmark", "other"]);
const MAX_PAIRS = 20;
const VALUE_OPTIONS = new Set([
  "--repo", "--prompt-file", "--model", "--task-id", "--task-kind",
  "--checks-json-file", "--pairs", "--setup-json-file", "--output"
]);

function argsFrom(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key !== "--keep-worktrees" && !VALUE_OPTIONS.has(key)) throw new Error("Unknown benchmark option");
    const name = key.slice(2);
    if (Object.hasOwn(result, name)) throw new Error(`Duplicate option: ${key}`);
    if (key === "--keep-worktrees") {
      result[name] = true;
      continue;
    }
    const value = argv[++i];
    if (!value?.trim() || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    result[name] = value;
  }
  return result;
}

const GIT_CHECKOUT_ENV = new Set([
  "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE"
]);
const checkoutEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_CHECKOUT_ENV.has(name) && name !== "OPENROUTER_API_KEY"));
const SAFE_STOP_REASONS = new Set([
  "Could not create an isolated worktree",
  "Setup command failed; see your local command configuration",
  "TokenPilot did not create a telemetry run",
  "Multiple telemetry runs found for isolated database",
  "TokenPilot allocated a different arm than requested",
  "Usage collection or Codex execution unavailable; stopping to avoid further provider calls",
  "Balanced treatment was not verified; stopping to avoid further provider calls",
  "Observe arm unexpectedly applied treatment; stopping to avoid further provider calls",
  "Verification check failed; stopping benchmark",
  "Arms are not comparable; stopping benchmark"
]);

function git(repo, argv) {
  const result = spawnSync("git", argv, {
    cwd: repo, env: checkoutEnv, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]
  });
  if (result.status !== 0) throw new Error(`git ${argv[0]} failed`);
  return result.stdout.trim();
}

function readArgvFile(file, required) {
  if (!file && !required) return [];
  if (!file) throw new Error("--checks-json-file is required");
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new Error("Could not read a benchmark command JSON file");
  }
  if (!Array.isArray(parsed) || (required && parsed.length === 0) || parsed.some((row) =>
    !Array.isArray(row) || typeof row[0] !== "string" || !row[0].trim()
    || row.some((part) => typeof part !== "string" || part.includes("\0")))) {
    throw new Error("Benchmark commands must be an array of non-empty argv arrays");
  }
  return parsed;
}

function runCommand(argv, cwd, timeout = 30 * 60_000) {
  const result = spawnSync(argv[0], argv.slice(1), { cwd, env: checkoutEnv, timeout, encoding: "utf8", stdio: ["ignore", "ignore", "ignore"] });
  return { exitCode: result.error ? null : result.status, timedOut: result.error?.code === "ETIMEDOUT" };
}

function privateTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-bench-"));
  fs.chmodSync(root, 0o700);
  return root;
}

export function queryLatestRun(paths) {
  const db = new DatabaseSync(paths.databaseFile, { readOnly: true });
  try {
    const rows = db.prepare(`SELECT id, mode, cli_version AS cliVersion, optimization_applied AS optimizationApplied,
      optimization_profile AS optimizationProfile, comparison_profile AS comparisonProfile, exit_code AS exitCode,
      collection_state AS collectionState, collection_reason AS collectionReason FROM runs ORDER BY started_at DESC LIMIT 2`).all();
    if (rows.length > 1) throw new Error("Multiple telemetry runs found for isolated database");
    const run = rows[0];
    if (!run) return undefined;
    const usage = db.prepare(`SELECT source, input_new AS inputNew, input_cached AS inputCached,
      cache_created AS cacheCreated, output, reported_total AS reportedTotal,
      reported_total_includes_cached_input AS reportedTotalIncludesCachedInput FROM usage_records WHERE run_id = ?`).all(run.id);
    const sources = [...new Set(usage.map((row) => row.source))];
    const sum = (key) => {
      if (!usage.length || !usage.every((row) => Number.isSafeInteger(row[key]) && row[key] >= 0)) return undefined;
      const total = usage.reduce((acc, row) => acc + row[key], 0);
      return Number.isSafeInteger(total) ? total : undefined;
    };
    const reportedTotal = usage.every((row) => row.reportedTotalIncludesCachedInput === 1)
      ? sum("reportedTotal")
      : undefined;
    return {
      ...run,
      cliVersion: run.cliVersion ?? undefined,
      optimizationProfile: run.optimizationProfile ?? undefined,
      comparisonProfile: run.comparisonProfile ?? undefined,
      collectionReason: run.collectionReason ?? undefined,
      optimizationApplied: Boolean(run.optimizationApplied),
      source: sources.length === 1 ? sources[0] : undefined,
      inputNew: sum("inputNew"), inputCached: sum("inputCached"), cacheCreated: sum("cacheCreated"), output: sum("output"),
      reportedTotal,
      reportedTotalIncludesCachedInput: reportedTotal === undefined ? undefined : true
    };
  } finally { db.close(); }
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

function armPaths(getPaths, stateHome) {
  return getPaths({
    HOME: stateHome,
    TOKENPILOT_CONFIG_HOME: path.join(stateHome, "config"),
    TOKENPILOT_DATA_HOME: path.join(stateHome, "data")
  }, { allowEnvironmentOverrides: true });
}

async function runWorker(stateHome, model) {
  const { getPaths } = await import("../dist/paths.js");
  const { runProvider } = await import("../dist/launcher.js");
  const paths = armPaths(getPaths, stateHome);
  // Exclude the installed shim when looking up Codex. This run has no shim of its own.
  paths.shimDir = getPaths().shimDir;
  process.exitCode = await runProvider("codex", [
    "exec", "--model", model, "--json", "--ephemeral",
    "--skip-git-repo-check", "--sandbox", "workspace-write", "-"
  ], paths);
}

function runArm(checkout, stateHome, model, prompt) {
  const env = Object.fromEntries(Object.entries(checkoutEnv).filter(([name]) =>
    !name.startsWith("TOKENPILOT_") && name !== "TP_RUN_CONTEXT_ID" && name !== "NODE_OPTIONS"));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [
      fileURLToPath(import.meta.url), "--internal-worker", stateHome, model
    ], { cwd: checkout, env, detached: true, stdio: ["pipe", "ignore", "ignore"] });
    const stop = () => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    };
    const timeout = setTimeout(stop, 30 * 60_000);
    const finish = (code) => {
      clearTimeout(timeout);
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve(code);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    child.stdin.on("error", () => {});
    child.on("error", () => finish(null));
    child.on("close", finish);
    child.stdin.end(prompt);
  });
}

export function assertNativeBenchmarkReady() {
  throw new Error("Native benchmark unavailable: durable end-to-end capture and a verifiable per-call cost ceiling are not established. No provider request was sent.");
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) { process.stdout.write(HELP); return; }
  assertNativeBenchmarkReady();
  const options = argsFrom(argv);
  for (const required of ["repo", "prompt-file", "model", "task-id", "task-kind"]) if (!options[required]) throw new Error(`--${required} is required`);
  if (!TASK_KINDS.has(options["task-kind"])) throw new Error("--task-kind must be feature, bugfix, research, operations, benchmark, or other");
  const pairs = Number(options.pairs ?? 3);
  if ((options.pairs !== undefined && !/^[0-9]+$/.test(options.pairs)) || !Number.isInteger(pairs) || pairs < 3 || pairs > MAX_PAIRS) throw new Error(`--pairs must be an integer between 3 and ${MAX_PAIRS}`);
  const repo = path.resolve(options.repo);
  const prompt = fs.readFileSync(path.resolve(options["prompt-file"]), "utf8");
  if (!prompt.trim()) throw new Error("Prompt file is empty");
  const checks = readArgvFile(options["checks-json-file"], true);
  const setup = readArgvFile(options["setup-json-file"], false);
  if (git(repo, ["status", "--porcelain"])) throw new Error("Benchmark source checkout must be clean");
  const commit = git(repo, ["rev-parse", "HEAD"]);
  const { getPaths } = await import(new URL("../dist/paths.js", import.meta.url));
  const { writeConfig, DEFAULT_CONFIG } = await import(new URL("../dist/config.js", import.meta.url));
  const { TelemetryDatabase } = await import(new URL("../dist/database.js", import.meta.url));
  const { benchmarkArmOrder, evaluateBenchmarkPair } = await import(new URL("../dist/benchmark.js", import.meta.url));
  const report = {
    schemaVersion: 1, evidenceStatus: "preliminary", provider: "codex", model: options.model,
    taskId: options["task-id"], taskKind: options["task-kind"], sourceCommit: commit,
    pairCountRequested: pairs, pairs: [], attempts: [], createdAt: new Date().toISOString()
  };
  const root = privateTempRoot();
  const keep = options["keep-worktrees"] === true;
  let activePair;
  try {
    for (let pairIndex = 0; pairIndex < pairs; pairIndex += 1) {
      const order = benchmarkArmOrder(pairIndex);
      const runs = [];
      activePair = { number: pairIndex + 1, order, runs };
      for (const mode of order) {
        const runDir = path.join(root, `pair-${pairIndex + 1}-${mode}`);
        const checkout = path.join(runDir, "repo");
        const stateHome = path.join(runDir, "tokenpilot");
        const attempt = { pair: pairIndex + 1, requestedMode: mode, checks: [] };
        report.attempts.push(attempt);
        try {
          fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
          const added = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", checkout, commit], { cwd: repo, env: checkoutEnv, stdio: "ignore" });
          if (added.status !== 0) throw new Error("Could not create an isolated worktree");
          for (const command of setup) {
            const result = runCommand(command, checkout);
            if (result.exitCode !== 0) throw new Error("Setup command failed; see your local command configuration");
          }
          fs.mkdirSync(stateHome, { mode: 0o700 });
          const paths = armPaths(getPaths, stateHome);
          writeConfig(paths, { ...DEFAULT_CONFIG, defaultMode: "balanced" });
          const db = new TelemetryDatabase(paths);
          db.close();
          const seed = new DatabaseSync(paths.databaseFile);
          try {
            seed.prepare(`INSERT INTO experiment_allocators (provider, next_mode) VALUES ('codex', ?)
              ON CONFLICT(provider) DO UPDATE SET next_mode = excluded.next_mode`).run(mode);
          } finally {
            seed.close();
          }
          const exitCode = await runArm(checkout, stateHome, options.model, prompt);
          attempt.exitCode = exitCode;
          const record = queryLatestRun(paths);
          if (!record) throw new Error("TokenPilot did not create a telemetry run");
          const checksResult = exitCode === 0 ? checks.map((command) => runCommand(command, checkout)) : [];
          const { id: runId, ...telemetry } = record;
          const runResult = { ...telemetry, runId, provider: "codex", exitCode, checks: checksResult };
          Object.assign(attempt, runResult);
          runs.push(runResult);
          if (record.mode !== mode) throw new Error("TokenPilot allocated a different arm than requested");
          if (record.collectionState !== "collected" || !record.source || record.reportedTotal === undefined
            || record.reportedTotalIncludesCachedInput !== true || exitCode !== 0) {
            throw new Error("Usage collection or Codex execution unavailable; stopping to avoid further provider calls");
          }
          if (mode === "balanced" && (!record.optimizationApplied || !record.optimizationProfile
            || record.optimizationProfile !== record.comparisonProfile)) {
            throw new Error("Balanced treatment was not verified; stopping to avoid further provider calls");
          }
          if (mode === "observe" && (record.optimizationApplied || record.optimizationProfile)) {
            throw new Error("Observe arm unexpectedly applied treatment; stopping to avoid further provider calls");
          }
          if (checksResult.some((check) => check.exitCode !== 0 || check.timedOut)) throw new Error("Verification check failed; stopping benchmark");
        } catch (error) {
          attempt.failed = true;
          throw error;
        } finally {
          if (!keep) {
            spawnSync("git", ["worktree", "remove", "--force", checkout], { cwd: repo, env: checkoutEnv, stdio: "ignore" });
            fs.rmSync(runDir, { recursive: true, force: true });
          }
        }
      }
      report.pairs.push(evaluateBenchmarkPair(pairIndex + 1, order, runs));
      activePair = undefined;
      if (report.pairs.at(-1).status !== "matched") throw new Error("Arms are not comparable; stopping benchmark");
      if (options.output) atomicJson(path.resolve(options.output), report);
      process.stderr.write(`Completed pair ${pairIndex + 1} of ${pairs}.\n`);
    }
  } catch (error) {
    if (activePair) report.pairs.push(evaluateBenchmarkPair(activePair.number, activePair.order, activePair.runs));
    report.stopReason = error instanceof Error && SAFE_STOP_REASONS.has(error.message) ? error.message : "benchmark-failed";
    if (options.output) atomicJson(path.resolve(options.output), report);
    else process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    throw error;
  } finally {
    if (!keep) fs.rmSync(root, { recursive: true, force: true });
    else process.stderr.write(`Worktrees and local telemetry retained under ${root}\n`);
  }
  if (!options.output) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const operation = process.argv[2] === "--internal-worker" && process.argv.length === 5
    ? runWorker(process.argv[3], process.argv[4])
    : main();
  operation.catch((error) => {
    process.stderr.write(`Benchmark stopped: ${error.message}\n`);
    process.exitCode = 1;
  });
}
