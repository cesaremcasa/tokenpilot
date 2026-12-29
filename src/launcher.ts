import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { getAdapter } from "./adapters/index.js";
import { ensureConfig } from "./config.js";
import { TelemetryDatabase } from "./database.js";
import { comparisonIdentity } from "./identity.js";
import { appliesReductionPolicy, codexModelFromArgs, mergeTreatmentArguments, planForInstalledCli, planFromHelp } from "./optimization.js";
import { pricingProfile } from "./pricing.js";
import { hasUnsafeMacAcl } from "./acl.js";
import { readCodexSkillBudget } from "./codex-skill-catalog.js";
import type { TokenPilotPaths } from "./paths.js";
import { startClaudeMetricsReceiver, type ClaudeMetricsReceiver } from "./telemetry/claude.js";
import { CodexExecJsonUsageParser, CodexExecTokenParser, isCodexExec, isCodexJsonExec, startCodexMetricsReceiver, type CodexMetricsReceiver } from "./telemetry/codex.js";
import { GrokJsonUsageParser, isGrokHeadless, isGrokJsonSingle, startGrokMetricsReceiver, supportsGrokExternalOtelVersion, type GrokMetricsReceiver } from "./telemetry/grok.js";
import type { Provider, RunMode } from "./types.js";

/** Homebrew on Apple Silicon uses user:admin 0775 for lib/bin, not a world-writable prefix. */
const MACOS_ADMIN_GID = 80;

const PASSTHROUGH_ARGUMENTS = new Set([
  "login", "logout", "auth", "--help", "-h", "--version", "-V", "version",
  // Provider maintenance and configuration commands are not AI sessions.
  "update", "upgrade", "doctor", "completion", "completions", "mcp", "plugin", "plugins",
  "config", "setup", "models", "sessions", "trace", "inspect", "du", "leader"
]);
const PROVIDER_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

export function isPassthrough(args: string[]): boolean {
  const sentinel = args.indexOf("--");
  const providerArguments = sentinel >= 0 ? args.slice(0, sentinel) : args;
  return providerArguments.some((argument) => ["--help", "-h", "--version", "-V"].includes(argument))
    || (providerArguments.length > 0 && PASSTHROUGH_ARGUMENTS.has(providerArguments[0]));
}

function trustedExecutable(candidate: string): string | undefined {
  try {
    const resolved = fs.realpathSync(candidate);
    fs.accessSync(resolved, fs.constants.X_OK);
    const binary = fs.statSync(resolved);
    const currentUid = process.getuid?.() ?? os.userInfo().uid;
    if (!trustedDirectoryTree(path.dirname(resolved), currentUid)) return undefined;
    const protectedOwner = binary.uid === currentUid || binary.uid === 0;
    const binaryWritableByOthers = (binary.mode & 0o022) !== 0;
    return binary.isFile() && protectedOwner && !binaryWritableByOthers && !hasUnsafeMacAcl(resolved) ? resolved : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A safe leaf directory is not enough: a writable, non-sticky ancestor can
 * replace that directory after validation and before the provider is spawned.
 */
function trustedDirectoryTree(directory: string, currentUid: number): boolean {
  const root = path.parse(directory).root;
  const segments = path.relative(root, directory).split(path.sep).filter(Boolean);
  let current = root;
  for (const segment of ["", ...segments]) {
    if (segment) current = path.join(current, segment);
    const stat = fs.statSync(current);
    const protectedOwner = stat.uid === currentUid || stat.uid === 0;
    const worldWritable = (stat.mode & 0o002) !== 0;
    const groupWritable = (stat.mode & 0o020) !== 0;
    const sticky = (stat.mode & 0o1000) !== 0;
    const homebrewAdminGroup = process.platform === "darwin" && stat.uid === currentUid && stat.gid === MACOS_ADMIN_GID;
    // Sticky world-writable directories such as /tmp stay admissible, matching
    // the previous audit rule. Non-sticky group-writable ancestors remain
    // rejected except Homebrew's user-owned admin group on macOS.
    const untrustedWrite = worldWritable ? !sticky : groupWritable && !sticky && !homebrewAdminGroup;
    if (!stat.isDirectory() || !protectedOwner || untrustedWrite || hasUnsafeMacAcl(current)) return false;
  }
  return true;
}

/**
 * Builds the intentionally narrow PATH used by a provider process.
 *
 * A CLI installed with `npm --global` commonly lives next to the Node runtime
 * that is executing TokenPilot.  That directory is not necessarily part of a
 * login shell's PATH (for example, a per-user Node 22 installation on Linux).
 * Keep it when it passes the same ownership and permission checks as every
 * provider executable; otherwise a `#!/usr/bin/env node` provider shim would
 * fail even after TokenPilot had safely found the real CLI.
 */
export function providerEnvironment(
  overrides: NodeJS.ProcessEnv = {},
  originalBinary?: string,
  nodeExecutable = process.execPath
): NodeJS.ProcessEnv {
  const environment = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => name !== "PATH" && name !== "NODE_NO_WARNINGS" && name !== "TP_RUN_CONTEXT_ID" && !name.startsWith("TOKENPILOT_")));
  const directories: string[] = [];
  for (const executable of [originalBinary, nodeExecutable]) {
    if (!executable || !trustedExecutable(executable)) continue;
    const directory = canonicalDirectory(path.dirname(executable));
    if (!directories.includes(directory)) directories.push(directory);
  }
  for (const directory of PROVIDER_PATH.split(":")) {
    if (!directories.includes(directory)) directories.push(directory);
  }
  return { ...environment, ...overrides, PATH: directories.join(":") };
}

function canonicalDirectory(directory: string): string {
  try {
    return fs.realpathSync(directory);
  } catch {
    return path.resolve(directory);
  }
}

function shimDirectories(paths: TokenPilotPaths): Set<string> {
  return new Set([canonicalDirectory(paths.shimDir)]);
}

function isShimBinary(candidate: string, directories: Set<string>): boolean {
  return directories.has(canonicalDirectory(path.dirname(candidate)));
}

export function findOriginalBinary(
  provider: Provider,
  paths: TokenPilotPaths,
  pathValue = process.env.PATH ?? "",
  nodeExecutable = process.execPath
): string | undefined {
  const excludedDirectories = shimDirectories(paths);
  const directories = pathValue.split(path.delimiter).filter(Boolean);
  // `npm --global` installs provider entrypoints next to its Node executable.
  // This fallback does not trust arbitrary state: the Node executable and the
  // candidate provider binary must each pass the ownership and mode checks.
  if (trustedExecutable(nodeExecutable)) directories.push(path.dirname(nodeExecutable));

  for (const directory of directories) {
    const resolvedDir = canonicalDirectory(directory);
    if (excludedDirectories.has(resolvedDir)) continue;
    const candidate = path.join(resolvedDir, provider);
    const trusted = trustedExecutable(candidate);
    if (trusted && !isShimBinary(trusted, excludedDirectories)) return trusted;
  }
  return undefined;
}

export function binaryVersion(binary: string): string | undefined {
  const trusted = trustedExecutable(binary);
  if (!trusted) return undefined;
  const result = spawnSync(trusted, ["--version"], {
    encoding: "utf8",
    timeout: 4_000,
    stdio: ["ignore", "pipe", "ignore"],
    env: providerEnvironment({}, trusted)
  });
  if (result.error || result.status !== 0) return undefined;
  return result.stdout.match(/\b\d+(?:\.\d+){0,3}(?:[-+][A-Za-z0-9._-]+)?\b/)?.[0];
}

export function supportsGrokExternalOtel(binary: string): boolean {
  return supportsGrokExternalOtelVersion(binaryVersion(binary));
}

function supportsCodexSessionConfiguration(binary: string): boolean {
  const trusted = trustedExecutable(binary);
  if (!trusted) return false;
  const result = spawnSync(trusted, ["--help"], {
    encoding: "utf8",
    timeout: 4_000,
    stdio: ["ignore", "pipe", "ignore"],
    env: providerEnvironment({}, trusted)
  });
  return !result.error && result.status === 0 && result.stdout.includes("--config");
}

function valuesForOption(args: string[], flags: string[]): string[] {
  const values: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    for (const flag of flags) {
      if (args[index] === flag && args[index + 1] !== undefined) values.push(args[index + 1]);
      else if (args[index].startsWith(`${flag}=`)) values.push(args[index].slice(flag.length + 1));
    }
  }
  return [...new Set(values)];
}

/** Uses the Codex argv parser via mergeTreatmentArguments to avoid interpreting prompt text as options. */
function codexSkillCatalogCwd(args: string[], cwd: string): string | undefined {
  const flag = "--cd";
  for (const value of valuesForOption(args, [flag, "-C"])) {
    const parsed = mergeTreatmentArguments("codex", args, [flag, value]);
    if (parsed.applied && parsed.deduplicated && parsed.omitted.includes("cd")) return path.resolve(cwd, value);
  }
  const probe = mergeTreatmentArguments("codex", args, [flag, "__tokenpilot_catalog_cwd_probe__"]);
  if (!probe.applied) return undefined;
  return probe.deduplicated ? path.resolve(cwd, "__tokenpilot_catalog_cwd_probe__") : cwd;
}

/** A separate app-server cannot faithfully mirror per-invocation profile/config overrides. */
function codexSkillRosterIsUnmirrorable(args: string[]): boolean {
  const profileProbe = mergeTreatmentArguments("codex", args, ["--profile", "__tokenpilot_profile_probe__"]);
  if (!profileProbe.applied || profileProbe.deduplicated) return true;

  const configFlag = "--config";
  for (const value of valuesForOption(args, [configFlag, "-c"])) {
    if (!value.includes("=")) return true;
    const parsed = mergeTreatmentArguments("codex", args, [configFlag, value]);
    if (parsed.deduplicated || parsed.conflicts.some((conflict) => conflict.startsWith("config:"))) return true;
    if (!parsed.applied) return true;
  }
  const configProbe = mergeTreatmentArguments("codex", args, [configFlag, "tokenpilot_catalog_probe=value"]);
  return !configProbe.applied || configProbe.deduplicated;
}

interface ChildObservation {
  consume(chunk: Buffer, stream: "stdout" | "stderr"): void;
}

function launchChild(binary: string, args: string[], environment?: NodeJS.ProcessEnv, observation?: ChildObservation): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const trusted = trustedExecutable(binary);
    if (!trusted) {
      reject(new Error("Provider executable no longer meets TokenPilot trust checks"));
      return;
    }
    const child = spawn(trusted, args, {
      // Codex `exec` is non-interactive; normal provider sessions retain their
      // inherited TTY streams exactly as before.
      stdio: observation ? ["inherit", "pipe", "pipe"] : "inherit",
      env: environment ?? providerEnvironment({}, trusted),
      cwd: process.cwd()
    });
    let settled = false;
    const forward = (signal: NodeJS.Signals) => {
      if (!child.killed) child.kill(signal);
    };
    const onInterrupt = () => forward("SIGINT");
    const onTerminate = () => forward("SIGTERM");
    const removeSignalHandlers = () => {
      process.removeListener("SIGINT", onInterrupt);
      process.removeListener("SIGTERM", onTerminate);
    };
    process.once("SIGINT", onInterrupt);
    process.once("SIGTERM", onTerminate);
    if (observation) {
      child.stdout?.on("data", (chunk: Buffer) => {
        observation.consume(chunk, "stdout");
        process.stdout.write(chunk);
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        observation.consume(chunk, "stderr");
        process.stderr.write(chunk);
      });
    }
    child.on("error", (error) => {
      removeSignalHandlers();
      reject(error);
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        removeSignalHandlers();
        resolve(code);
      }
    });
  });
}

export async function runProvider(provider: Provider, args: string[], paths: TokenPilotPaths): Promise<number> {
  const binary = findOriginalBinary(provider, paths);
  if (!binary) {
    process.stderr.write(`TokenPilot: '${provider}' was not found outside ${paths.shimDir}. Run tokenpilot install after installing the provider CLI.\n`);
    return 127;
  }

  const bypass = process.env.TOKENPILOT_BYPASS === "1";
  // Authentication and support commands always pass through without a database record.
  if (bypass || isPassthrough(args)) {
    const result = await launchChild(binary, args);
    return result ?? 1;
  }

  let database: TelemetryDatabase | undefined;
  let runId: string | undefined;
  let launchArgs = args;
  let launchEnvironment = providerEnvironment({}, binary);
  let claudeMetrics: ClaudeMetricsReceiver | undefined;
  let codexOtelMetrics: CodexMetricsReceiver | undefined;
  let grokOtelMetrics: GrokMetricsReceiver | undefined;
  const codexJsonMetrics = provider === "codex" && isCodexJsonExec(args) ? new CodexExecJsonUsageParser() : undefined;
  const codexExecMetrics = provider === "codex" && isCodexExec(args) && !codexJsonMetrics ? new CodexExecTokenParser() : undefined;
  const grokMetrics = provider === "grok" && isGrokJsonSingle(args) ? new GrokJsonUsageParser() : undefined;
  try {
    const config = ensureConfig(paths);
    let mode = config.defaultMode;
    if (mode === "off") {
      // The launch itself happens below, outside the optional telemetry setup.
      launchArgs = args;
    } else {
      const trusted = trustedExecutable(binary);
      if (!trusted) throw new Error("Provider executable no longer meets TokenPilot trust checks");
      const version = binaryVersion(trusted);
      const codexModel = provider === "codex" ? codexModelFromArgs(args) : undefined;
      const reductionPlan = appliesReductionPolicy(config.defaultMode)
        ? planForInstalledCli(provider, config.defaultMode, trusted, providerEnvironment({}, trusted), (candidate) => trustedExecutable(candidate) !== undefined, codexModel)
        : undefined;
      if (mode === "balanced") {
        database = new TelemetryDatabase(paths);
        try {
          mode = database.allocateBalancedMode(provider);
        } finally {
          database.close();
          database = undefined;
        }
      }
      let optimization = appliesReductionPolicy(mode) && reductionPlan
        ? reductionPlan
        : planForInstalledCli(provider, mode, trusted, providerEnvironment({}, trusted), (candidate) => trustedExecutable(candidate) !== undefined, codexModel);
      let providerOptimizationArgs = provider === "grok" && isGrokHeadless(args)
        ? [...optimization.args, ...(optimization.headlessArgs ?? [])]
        : optimization.args;
      const skillLimitIndex = provider === "codex" ? providerOptimizationArgs.findIndex((argument) => argument.startsWith("skills.max_context_tokens=")) : -1;
      if (skillLimitIndex >= 0) {
        const catalogCwd = codexSkillCatalogCwd(args, process.cwd());
        const mirroredContext = catalogCwd && !codexSkillRosterIsUnmirrorable(args);
        const skillBudget = mirroredContext
          ? await readCodexSkillBudget(trusted, catalogCwd, providerEnvironment({}, trusted))
          : undefined;
        if (skillBudget === undefined) {
          optimization = { ...optimization, args: [], applied: false, unavailableReason: "Codex skills catalog or invocation context could not be verified" };
          providerOptimizationArgs = [];
        } else {
          providerOptimizationArgs = [...providerOptimizationArgs];
          providerOptimizationArgs[skillLimitIndex] = `skills.max_context_tokens=${skillBudget}`;
        }
      }
      const treatmentMerge = mergeTreatmentArguments(provider, args, providerOptimizationArgs);
      if (providerOptimizationArgs.length > 0 && !treatmentMerge.applied) {
        // Resolve explicit treatment conflicts before creating any telemetry
        // run, so fail-open cannot leave a pending/profile-only ghost cohort.
        process.stderr.write(`TokenPilot: ${treatmentMerge.reason ?? "explicit treatment arguments conflict"}; starting ${provider} normally.\n`);
        launchArgs = args;
      } else {
        launchArgs = treatmentMerge.args;
        if (appliesReductionPolicy(mode) && optimization.applied) {
          process.stderr.write(`TokenPilot: ${mode} optimization active for ${provider} (${optimization.summary}).\n`);
        } else if (appliesReductionPolicy(mode)) {
          process.stderr.write(`TokenPilot: ${optimization.unavailableReason}; starting ${provider} without injected settings.\n`);
        }

        runId = randomUUID();
        database = new TelemetryDatabase(paths);
        const identity = comparisonIdentity(provider, treatmentMerge.args);
        database.createRun({
          id: runId,
          provider,
          mode,
          startedAt: new Date().toISOString(),
          cliVersion: version,
          model: identity.model,
          reasoningEffort: identity.reasoningEffort,
          optimizationApplied: optimization.applied && treatmentMerge.applied,
          optimizationProfile: optimization.applied && treatmentMerge.applied ? optimization.profile : undefined,
          comparisonProfile: reductionPlan?.profile,
          pricingProfile: pricingProfile(config, provider),
          collectionState: "pending",
          qualityEvidence: "observed-outcomes",
          taskKind: "unknown",
          outcome: "unknown"
        });
        if (provider === "claude") {
          claudeMetrics = await startClaudeMetricsReceiver(database, runId);
          launchEnvironment = providerEnvironment(claudeMetrics.environment, trusted);
        }
        if (provider === "codex" && !codexJsonMetrics && supportsCodexSessionConfiguration(trusted)) {
          // Codex's documented OTLP configuration is per invocation. If a
          // local receiver cannot start, preserve the existing `exec` parser
          // rather than failing the provider session or touching user config.
          try {
            codexOtelMetrics = await startCodexMetricsReceiver(database, runId);
          } catch {
            codexOtelMetrics = undefined;
          }
        }
        if (provider === "grok" && !grokMetrics && supportsGrokExternalOtelVersion(binaryVersion(trusted))) {
          // Grok Build 1.0.3+ documents a content-free External OTEL v1 stream
          // for normal CLI/TTY sessions. Configure it only for this child.
          try {
            grokOtelMetrics = await startGrokMetricsReceiver(database, runId);
            launchEnvironment = providerEnvironment(grokOtelMetrics.environment, trusted);
          } catch {
            grokOtelMetrics = undefined;
          }
        }
        const mergedWithReceiver = mergeTreatmentArguments(provider, args, [...(codexOtelMetrics?.args ?? []), ...providerOptimizationArgs]);
        if (codexOtelMetrics && !mergedWithReceiver.applied) {
          await codexOtelMetrics.close().catch(() => undefined);
          codexOtelMetrics = undefined;
          database.deleteRun(runId);
          database.close();
          database = undefined;
          runId = undefined;
          launchArgs = args;
        } else {
          launchArgs = mergedWithReceiver.args;
        }
      }
    }
  } catch {
    // All optional state, telemetry, and optimization failures fail open.
    process.stderr.write(`TokenPilot: telemetry unavailable; starting ${provider} normally.\n`);
    if (database && runId) {
      try {
        database.deleteRun(runId);
      } catch {
        // Preserve fail-open behavior if cleanup itself cannot access state.
      }
    }
    database?.close();
    database = undefined;
    runId = undefined;
    await claudeMetrics?.close().catch(() => undefined);
    claudeMetrics = undefined;
    await codexOtelMetrics?.close().catch(() => undefined);
    codexOtelMetrics = undefined;
    await grokOtelMetrics?.close().catch(() => undefined);
    grokOtelMetrics = undefined;
    launchArgs = args;
  }

  try {
    const observer = codexJsonMetrics ?? codexExecMetrics ?? grokMetrics;
    if (database && runId) launchEnvironment = { ...launchEnvironment, TP_RUN_CONTEXT_ID: runId };
    const code = await launchChild(binary, launchArgs, launchEnvironment, observer ? {
      consume: (chunk, stream) => {
        if (codexJsonMetrics && stream === "stderr") return;
        observer.accept(chunk);
      }
    } : undefined);
    await claudeMetrics?.close().catch(() => undefined);
    await codexOtelMetrics?.close().catch(() => undefined);
    if (provider === "grok" && grokOtelMetrics && database && runId && !database.hasUsage(runId)) {
      // Grok's External OTEL export is interval-based. Give a short-lived TTY
      // session one more flush window before the loopback receiver disappears.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    await grokOtelMetrics?.close().catch(() => undefined);
    if (database && runId) {
      try {
        database.finishRun(runId, code, new Date().toISOString());
        const finalizeCollection = (measured: boolean, missingReason: "otlp-missing" | "no-correlated-counters" | "grok-tty"): void => {
          if (database!.isIncomplete(runId!)) {
            database!.markCollection(runId!, "incomplete", database!.incompleteReason(runId!) ?? "otlp-incomplete");
            return;
          }
          database!.markCollection(runId!, measured ? "collected" : "unavailable", measured ? undefined : missingReason);
        };
        if (provider === "claude") {
          finalizeCollection(database.hasUsage(runId), "otlp-missing");
        }
        if (provider === "codex") {
          const jsonUsage = codexJsonMetrics?.finish();
          if (!database.hasUsage(runId) && jsonUsage) {
            database.addUsage({ runId, observedAt: new Date().toISOString(), source: "codex-exec-json-usage-v1", ...jsonUsage });
          }
          // OTLP gives interactive and exec sessions category-level metrics.
          // Preserve the old `exec` total only when the receiver did not
          // deliver a correlated sample, never double-count both sources.
          const total = codexExecMetrics?.finish();
          if (!database.hasUsage(runId) && total !== undefined) {
            database.addUsage({ runId, observedAt: new Date().toISOString(), source: "codex-cli-reported-total-v1", reportedTotal: total });
          }
          // No ambient provider log can safely be correlated with this run.
          // Once Codex has exited and its session-scoped OTLP receiver is
          // closed, a missing sample is definitively unavailable. Finalizing
          // here also keeps Linux installations accurate without a macOS
          // LaunchAgent. A rejected export or write error stays incomplete
          // even if an earlier record was saved.
          finalizeCollection(database.hasUsage(runId), codexOtelMetrics ? "otlp-missing" : "no-correlated-counters");
        }
        if (provider === "grok") {
          const usage = grokMetrics?.finish();
          // JSON single-turn remains a safe fallback for older CLIs or an
          // unavailable receiver, but it is never added on top of OTLP.
          if (!database.hasUsage(runId) && usage) {
            database.addUsage({ runId, observedAt: new Date().toISOString(), source: "grok-cli-json-usage-v1", ...usage });
          }
          const reason = grokOtelMetrics ? "otlp-missing" : grokMetrics ? "no-correlated-counters" : "grok-tty";
          finalizeCollection(database.hasUsage(runId), reason);
        }
        if (provider === "kimi") {
          database.markCollection(runId, "unavailable", "kimi-envelope");
        }
      } catch {
        try {
          database.markIncomplete(runId, "otlp-write-failed");
        } catch {
          // Sidecar persistence is attempted inside markIncomplete.
        }
        process.stderr.write("TokenPilot: telemetry completion unavailable.\n");
      }
    }
    return code ?? 1;
  } finally {
    await claudeMetrics?.close().catch(() => undefined);
    await codexOtelMetrics?.close().catch(() => undefined);
    await grokOtelMetrics?.close().catch(() => undefined);
    database?.close();
  }
}

export function providerCapabilities(provider: Provider): string {
  return getAdapter(provider).capabilities.notes;
}

export function profileArguments(provider: Provider, mode: RunMode, help = ""): string[] {
  // Exported for deterministic tests and external adapter review. Runtime calls
  // planForInstalledCli so an upgraded or incompatible CLI is never guessed.
  return planFromHelp(provider, mode, help).args;
}
