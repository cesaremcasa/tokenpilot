export const PROVIDERS = ["claude", "codex", "grok", "kimi"] as const;

export type Provider = (typeof PROVIDERS)[number];
export const RUN_MODES = ["observe", "reduce", "balanced", "deep", "off"] as const;
export type RunMode = (typeof RUN_MODES)[number];
export type TaskKind = "feature" | "bugfix" | "research" | "operations" | "benchmark" | "other" | "unknown";
export type TaskOutcome = "completed" | "rework" | "abandoned" | "unknown";
export type QualityObservation = "observed-not-degraded" | "degraded" | "unknown";
export type QualityEvidence = "observed-outcomes" | "formal-equivalence";
export type CollectionState = "pending" | "collected" | "unavailable" | "incomplete";
export const COLLECTION_UNAVAILABLE_REASONS = [
  "collection-pending",
  "grok-tty",
  "kimi-envelope",
  "otlp-missing",
  "no-correlated-counters",
  "collector-unavailable",
  "otlp-export-rejected",
  "otlp-write-failed",
  "otlp-incomplete"
] as const;
export type CollectionUnavailableReason = (typeof COLLECTION_UNAVAILABLE_REASONS)[number];
export type MeasurementState = "measured" | "unavailable";
export type MeasurementTotalSource = "provider-reported total" | "category total" | "none";

/** API-equivalent USD rates, expressed per one million units. */
export interface PricingRates {
  inputUsdPerMillion: number;
  cachedInputUsdPerMillion: number;
  cacheCreationUsdPerMillion: number;
  outputUsdPerMillion: number;
  /** Omit when the provider does not publish reasoning usage separately. */
  reasoningUsdPerMillion?: number;
}

/** A user-chosen, local-only API-equivalent pricing profile. */
export interface PricingProfile {
  id: string;
  provider: Provider;
  version: string;
  label: string;
  currency: "USD";
  rates: PricingRates;
}

export interface TokenPilotConfig {
  version: 2;
  defaultMode: RunMode;
  pricingProfiles: PricingProfile[];
  activePricing: Partial<Record<Provider, string>>;
}

export interface RunRecord {
  id: string;
  provider: Provider;
  mode: RunMode;
  startedAt: string;
  endedAt?: string;
  exitCode?: number | null;
  cliVersion?: string;
  /** Explicit native model selector recorded at launch, never inferred. */
  model?: string;
  /** Explicit or injected reasoning-effort setting recorded at launch. */
  reasoningEffort?: string;
  optimizationApplied?: boolean;
  optimizationProfile?: string;
  /** The policy profile assigned to this observe/treatment experiment pair. */
  comparisonProfile?: string;
  /** Local API-equivalent profile snapshot captured before the provider starts. */
  pricingProfile?: PricingProfile;
  collectionState: CollectionState;
  /** Closed, content-free vocabulary; never a provider error or output string. */
  collectionReason?: CollectionUnavailableReason;
  /**
   * Formal quality-equivalence is recorded only through an explicit verification
   * path. Observed outcomes never promote this field on their own.
   */
  qualityEvidence?: QualityEvidence;
  taskKind: TaskKind;
  outcome: TaskOutcome;
}

export interface UsageMetrics {
  inputNew?: number;
  inputCached?: number;
  cacheCreated?: number;
  output?: number;
  reasoning?: number;
  modelCalls?: number;
  /** A provider-published session total that has no safe category breakdown. */
  reportedTotal?: number;
  /**
   * Set only when the adapter has verified that `reportedTotal` includes
   * cached input. It lets a report distinguish an actual lower total from a
   * move from newly-created input into cache reads.
   */
  reportedTotalIncludesCachedInput?: boolean;
}

export interface UsageRecord extends UsageMetrics {
  runId: string;
  observedAt: string;
  source: string;
}

export interface SessionEvent {
  runId: string;
  observedAt: string;
  type: "compaction" | "retry" | "model_switch";
  count: number;
  source: string;
}

export interface ProviderCapabilities {
  telemetry: "otlp-metrics" | "session-files" | "wire" | "cli-json" | "unknown";
  supportsBalancedOptimization: boolean;
  notes: string;
}

export interface ParsedTelemetry {
  usage?: UsageMetrics;
  events: Array<Pick<SessionEvent, "type" | "count">>;
}

export interface ProviderAdapter {
  provider: Provider;
  capabilities: ProviderCapabilities;
  parseTelemetryLine(line: string): ParsedTelemetry | undefined;
}

export interface AggregateRow {
  provider: Provider;
  mode: RunMode;
  optimizationApplied: boolean;
  optimizationProfile?: string;
  taskKind: TaskKind;
  sessions: number;
  completed: number;
  rework: number;
  abandoned: number;
  durationSeconds: number;
  inputNew: number | null;
  inputCached: number | null;
  cacheCreated: number | null;
  output: number | null;
  reasoning: number | null;
  modelCalls: number | null;
  reportedTotal: number | null;
  compactions: number;
  retries: number;
}

export interface MeasurementCoverage {
  provider: Provider;
  sessions: number;
  measuredSessions: number;
  unavailableSessions: number;
}

export interface SessionSummary {
  id: string;
  usageSourceCount?: number;
  usageSource?: string;
  cacheReadComplete?: boolean;
  inputNewComplete?: boolean;
  cacheCreatedComplete?: boolean;
  reportedInputComplete?: boolean;
  /** Content-free ordering key used to select the latest measured comparison. */
  startedAt?: string;
  provider: Provider;
  mode: RunMode;
  optimizationApplied: boolean;
  optimizationProfile?: string;
  comparisonProfile?: string;
  cliVersion?: string;
  model?: string;
  reasoningEffort?: string;
  collectionState?: CollectionState;
  qualityEvidence?: QualityEvidence;
  taskKind: TaskKind;
  outcome: TaskOutcome;
  durationSeconds: number;
  inputNew?: number;
  inputCached?: number;
  cacheCreated?: number;
  output?: number;
  reasoning?: number;
  reportedTotal?: number;
  reportedTotalIncludesCachedInput?: boolean;
  /** All base categories required to construct a category total are present. */
  categoryMetricsComplete?: boolean;
  measurementBasis?: "token-pressure" | "provider-total";
  /** All numeric categories needed by the attached pricing profile were published. */
  pricingCompatible?: boolean;
  pricingProfile?: PricingProfile;
  compactions: number;
  retries: number;
}

/** Content-free row used by `sessions` and report audit evidence. */
export interface AuditableSession {
  id: string;
  provider: Provider;
  startedAt: string;
  mode: RunMode;
  policy: string;
  taskKind: TaskKind;
  outcome: TaskOutcome;
  measurement: MeasurementState;
  measurementBasis: "provider-reported" | "category-counters" | "none";
  totalSource: MeasurementTotalSource;
  pricingSnapshot?: string;
  unavailableReason?: CollectionUnavailableReason;
}

export interface TreatmentComparison {
  provider: Provider;
  taskKind: TaskKind;
  optimizationProfile: string;
  /** The complete, cache-aware counter used for the experimental conclusion. */
  metricLabel: MeasurementTotalSource;
  baselineSessions: number;
  treatmentSessions: number;
  /** Latest treatment session represented by this comparison. */
  latestTreatmentAt?: string;
  baselineMedianTokenPressure?: number;
  treatmentMedianTokenPressure?: number;
  baselineMedianInputNew?: number;
  treatmentMedianInputNew?: number;
  baselineMedianCachedInput?: number;
  treatmentMedianCachedInput?: number;
  baselineMedianCacheCreated?: number;
  treatmentMedianCacheCreated?: number;
  baselineMedianOutput?: number;
  treatmentMedianOutput?: number;
  baselineMedianReasoning?: number;
  treatmentMedianReasoning?: number;
  /** Complete, cache-aware total; provider-published when verified, else categories. */
  baselineMedianComparableTotal?: number;
  treatmentMedianComparableTotal?: number;
  /**
   * Counterfactual treatment total using the matched observe median. This is
   * deliberately a within-provider token estimate, never a money estimate.
   */
  baselineExpectedTreatmentTokens?: number;
  /** Tokens actually reported by the matched treatment sessions. */
  treatmentRecordedTokens?: number;
  /** Matched-baseline estimate minus measured treatment use; may be negative. */
  estimatedTokensAvoided?: number;
  /** Positive means the treatment's median used fewer tokens. */
  tokenReductionPercent?: number;
  tokenPressureDeltaPercent?: number;
  baselineIqrTokenPressure?: number;
  treatmentIqrTokenPressure?: number;
  baselineMedianDurationSeconds?: number;
  treatmentMedianDurationSeconds?: number;
  /** Positive means the treatment took longer end-to-end in the local CLI. */
  latencyDeltaSeconds?: number;
  latencyDeltaPercent?: number;
  latencyResult?: "faster" | "slower" | "unchanged";
  baselineCompletionRate?: number;
  treatmentCompletionRate?: number;
  baselineReworkRate?: number;
  treatmentReworkRate?: number;
  baselineAbandonmentRate?: number;
  treatmentAbandonmentRate?: number;
  /** Outcome-only observation; it is not statistical equivalence evidence. */
  qualityObservation?: QualityObservation;
  /** Formal evidence is intentionally unavailable in this PR. */
  qualityEvidence?: QualityEvidence;
  /** @deprecated Source compatibility for pre-remediation report consumers. */
  qualityResult?: "equivalent" | "degraded" | "unknown";
  pricingProfile?: Pick<PricingProfile, "id" | "version" | "label" | "currency">;
  baselineExpectedUsd?: number;
  treatmentRecordedUsd?: number;
  estimatedUsdAvoided?: number;
  usdReductionPercent?: number;
  readiness: "ready" | "preliminary" | "unavailable";
  /**
   * A cache shift never becomes a saving. A preliminary signal can expose a
   * measured directional variation, but it is never a validated reduction or
   * economy claim.
   */
  tokenResult: "limited" | "incomparable" | "cache-shift" | "preliminary-signal" | "validated-reduction";
  /** Content-free reason for limited or incomparable evidence. */
  reason?: string;
  /** Complete source used by the cache-shift guard. */
  totalSource: MeasurementTotalSource;
  /** Opaque local evidence only; it never contains provider content. */
  baselineSessionIds: string[];
  treatmentSessionIds: string[];
}
