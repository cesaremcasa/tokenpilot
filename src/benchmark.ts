import type { TaskKind } from "./types.js";

export type BenchmarkArm = "balanced" | "observe";
export type BenchmarkPairStatus = "matched" | "unavailable" | "incomparable" | "quality-check-failed";

export interface BenchmarkCheckResult {
  exitCode: number | null;
  timedOut: boolean;
}

export interface BenchmarkRunResult {
  runId: string;
  provider: "codex";
  mode: BenchmarkArm;
  cliVersion?: string;
  /** Bound, effective identities plus durable end-to-end capture evidence. */
  measurementIdentity?: { model: string; taskHash: string; reasoning: string; captureComplete: boolean };
  optimizationApplied: boolean;
  optimizationProfile?: string;
  comparisonProfile?: string;
  exitCode: number | null;
  collectionState: "collected" | "unavailable" | "pending";
  collectionReason?: string;
  source?: string;
  inputNew?: number;
  inputCached?: number;
  cacheCreated?: number;
  output?: number;
  reportedTotal?: number;
  reportedTotalIncludesCachedInput?: boolean;
  checks: BenchmarkCheckResult[];
}

export interface BenchmarkPairResult {
  pair: number;
  order: BenchmarkArm[];
  status: BenchmarkPairStatus;
  reasons: string[];
  balancedRunId?: string;
  observeRunId?: string;
  balancedTotal?: number;
  observeTotal?: number;
  /** Positive means observe reported more tokens for this matched pair. */
  observedDifferenceTokens?: number;
}

export const BENCHMARK_TASK_KINDS: readonly TaskKind[] = ["feature", "bugfix", "research", "operations", "benchmark", "other"];

/** Counterbalances order across pairs: balanced/observe, then observe/balanced. */
export function benchmarkArmOrder(pairIndex: number): BenchmarkArm[] {
  if (!Number.isInteger(pairIndex) || pairIndex < 0) throw new Error("Pair index must be a non-negative integer");
  return pairIndex % 2 === 0 ? ["balanced", "observe"] : ["observe", "balanced"];
}

const VERIFIED_BENCHMARK_SOURCE = "codex-exec-json-usage-v1";

function completeTotal(run: BenchmarkRunResult): number | undefined {
  if (run.source !== VERIFIED_BENCHMARK_SOURCE) return undefined;
  const total = run.reportedTotal;
  if (total === undefined || !Number.isSafeInteger(total) || total < 0
    || run.reportedTotalIncludesCachedInput !== true) return undefined;
  const parts = [run.inputNew, run.inputCached, run.output];
  if (!parts.every((part) => part !== undefined && Number.isSafeInteger(part) && part >= 0)) return undefined;
  const sum = (parts as number[]).reduce((acc, part) => acc + part, 0);
  if (!Number.isSafeInteger(sum) || sum !== total) return undefined;
  return total;
}

function hasPassedChecks(run: BenchmarkRunResult): boolean {
  return run.checks.length > 0 && run.checks.every((check) => check.exitCode === 0 && !check.timedOut);
}

/**
 * Produces a per-pair observation only when both arms have verified, matching
 * treatment and usage records and all declared checks pass. This never labels
 * a pair as savings or as quality-equivalent.
 */
export function evaluateBenchmarkPair(
  pair: number,
  order: BenchmarkArm[],
  runs: BenchmarkRunResult[]
): BenchmarkPairResult {
  const balanced = runs.find((run) => run.mode === "balanced");
  const observe = runs.find((run) => run.mode === "observe");
  const reasons: string[] = [];
  if (!Number.isInteger(pair) || pair < 1) throw new Error("Pair number must be a positive integer");
  if (runs.length !== 2 || !balanced || !observe) {
    return { pair, order: [...order], status: "unavailable", reasons: ["incomplete-pair"], balancedRunId: balanced?.runId, observeRunId: observe?.runId };
  }

  if (balanced.provider !== observe.provider || balanced.provider !== "codex"
    || !balanced.cliVersion || balanced.cliVersion !== observe.cliVersion
    || !balanced.comparisonProfile
    || balanced.comparisonProfile !== observe.comparisonProfile) reasons.push("provider-version-or-profile-mismatch");
  if (balanced.runId === observe.runId) reasons.push("duplicate-run-id");
  if (balanced.checks.length !== observe.checks.length) reasons.push("check-count-mismatch");
  if (order.length !== 2 || order[0] !== runs[0]?.mode || order[1] !== runs[1]?.mode) reasons.push("arm-order-mismatch");
  if (!balanced.optimizationApplied || !balanced.optimizationProfile
    || balanced.optimizationProfile !== balanced.comparisonProfile
    || observe.optimizationApplied || observe.optimizationProfile !== undefined) reasons.push("treatment-assignment-mismatch");

  const identities = [balanced.measurementIdentity, observe.measurementIdentity];
  const complete = identities.every((identity) => identity?.captureComplete === true);
  if (!complete) reasons.push("session-capture-unverified");
  if (identities.some((identity) => !identity?.model || !identity.taskHash || !identity.reasoning)
    || identities[0]?.model !== identities[1]?.model
    || identities[0]?.taskHash !== identities[1]?.taskHash
    || identities[0]?.reasoning !== identities[1]?.reasoning) reasons.push("effective-identity-mismatch");
  const balancedTotal = completeTotal(balanced);
  const observeTotal = completeTotal(observe);
  if (balanced.collectionState !== "collected" || observe.collectionState !== "collected"
    || !balanced.source || balanced.source !== observe.source
    || balancedTotal === undefined || observeTotal === undefined) reasons.push("usage-unavailable-or-incompatible");
  if (balanced.exitCode !== 0 || observe.exitCode !== 0) reasons.push("provider-run-failed");
  if (!hasPassedChecks(balanced) || !hasPassedChecks(observe)) reasons.push("quality-check-failed");

  const hasQualityFailure = reasons.includes("quality-check-failed") || reasons.includes("provider-run-failed");
  const hasUnavailable = reasons.includes("usage-unavailable-or-incompatible") || reasons.includes("session-capture-unverified");
  const status: BenchmarkPairStatus = reasons.length === 0
    ? "matched"
    : hasQualityFailure
      ? "quality-check-failed"
      : hasUnavailable
        ? "unavailable"
        : "incomparable";
  return {
    pair,
    order: [...order],
    status,
    reasons,
    balancedRunId: balanced.runId,
    observeRunId: observe.runId,
    ...(status === "matched" ? {
      balancedTotal,
      observeTotal,
      observedDifferenceTokens: observeTotal! - balancedTotal!
    } : {})
  };
}
