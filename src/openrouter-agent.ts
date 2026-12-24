export const CHAT_COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL_ID = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;
const PROVIDER_SLUG = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i;
const MAX_TOKENS_LIMIT = 4096;
const REQUEST_TIMEOUT_MS = 120_000;
const MAX_REQUEST_BYTES = 200_000;

import {
  optimizeToolReadHistory,
  type ChatMessage,
} from "./openrouter-context-dedupe.js";

export const BALANCED_CODING_PROFILE = "balanced-coding-v2" as const;

export const BALANCED_CODING_INSTRUCTION =
  "Make minimal, correct edits and avoid redundant output. " +
  "Satisfy every user requirement and mandatory test; never drop, weaken, or skip any of them.";

export type AgentMode = "observe" | "balanced";

export interface OpenRouterAgentMessage {
  role: string;
  content?: unknown;
  name?: string;
  tool_call_id?: string;
  tool_calls?: unknown[];
  [field: string]: unknown;
}

export interface OpenRouterAgentTool {
  type?: string;
  function?: unknown;
  [field: string]: unknown;
}

export type OpenRouterToolChoice =
  | "none"
  | "auto"
  | "required"
  | { type: "function"; function: { name: string } };

export interface OpenRouterAgentStepOptions {
  key: string;
  model: string;
  provider: string;
  expectedProviderName: string;
  maxTokens: number;
  maxInputUsdPerMillion: number;
  maxOutputUsdPerMillion: number;
  messages: readonly OpenRouterAgentMessage[];
  tools?: readonly OpenRouterAgentTool[];
  toolChoice?: OpenRouterToolChoice;
  parallelToolCalls?: boolean;
  temperature?: number;
  reasoning?: Record<string, unknown>;
  mode: AgentMode;
  contextDedupe?: boolean;
  onVerifiedUsage?: (usage: { prompt: number; output: number; total: number; cost: number; cached?: number; reasoningTokens?: number }) => void;
}

export interface OpenRouterAgentMessageResult {
  role: "assistant";
  content: string | null;
  tool_calls?: unknown[];
  [field: string]: unknown;
}

export interface OpenRouterAgentContextDedupeReceipt {
  applied: number;
  bytesSaved: number;
  profile?: string;
}

export interface OpenRouterAgentStepReceipt {
  mode: AgentMode;
  profile?: typeof BALANCED_CODING_PROFILE;
  instructionSent: boolean;
  model: string;
  provider: string;
  prompt: number;
  output: number;
  total: number;
  cost: number;
  cached?: number;
  reasoningTokens?: number;
  contextDedupe: OpenRouterAgentContextDedupeReceipt;
}

export interface OpenRouterAgentStepResult {
  message: OpenRouterAgentMessageResult;
  receipt: OpenRouterAgentStepReceipt;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function nonnegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function tokenCount(value: unknown): value is number {
  return nonnegativeNumber(value) && Number.isSafeInteger(value);
}

function isMode(value: unknown): value is AgentMode {
  return value === "observe" || value === "balanced";
}

function isJsonObjectString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return record(JSON.parse(value)) !== undefined;
  } catch {
    return false;
  }
}

function invalidOptions(): Error {
  return new Error("Invalid OpenRouter agent step options.");
}

function badUsage(): Error {
  return new Error("OpenRouter returned invalid usage for the agent step.");
}

function badResponse(): Error {
  return new Error("OpenRouter did not return a successful agent step for the requested model.");
}

function sanitizedSerializeError(): Error {
  return new Error("OpenRouter agent step request could not be serialized.");
}

function isValidToolChoice(value: unknown, functionToolNames: ReadonlySet<string>): boolean {
  if (value === "none" || value === "auto" || value === "required") return true;
  const c = record(value);
  if (!c || c.type !== "function") return false;
  const fn = record(c.function);
  return !!fn && typeof fn.name === "string" && functionToolNames.has(fn.name);
}

async function postChat(body: Record<string, unknown>, key: string): Promise<unknown> {
  let serialized: string;
  try {
    serialized = JSON.stringify(body);
  } catch {
    throw sanitizedSerializeError();
  }
  if (typeof serialized !== "string") {
    throw sanitizedSerializeError();
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_REQUEST_BYTES) {
    throw invalidOptions();
  }
  let response: Response;
  try {
    response = await fetch(CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: serialized,
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new Error("OpenRouter agent step request failed or timed out.");
  }
  if (!response.ok) {
    throw new Error(`OpenRouter returned HTTP ${response.status}.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("OpenRouter agent step response could not be read as JSON.");
  }
}

function toChatMessages(
  messages: readonly OpenRouterAgentMessage[],
): ChatMessage[] | null {
  // Structural compatibility check: every message must be a plain object.
  // We copy into a fresh array of ChatMessage-shaped records without coercion.
  const out: ChatMessage[] = [];
  for (const message of messages) {
    const r = record(message);
    if (!r) return null;
    out.push(r as ChatMessage);
  }
  return out;
}

export async function openRouterAgentStep(
  options: OpenRouterAgentStepOptions,
): Promise<OpenRouterAgentStepResult> {
  const {
    key,
    model,
    provider,
    expectedProviderName,
    maxTokens,
    maxInputUsdPerMillion,
    maxOutputUsdPerMillion,
    messages,
    tools,
    toolChoice,
    parallelToolCalls,
    temperature,
    reasoning,
    mode,
    contextDedupe,
    onVerifiedUsage,
  } = options;

  // Collect supplied function tool names (only type === "function" tools are callable).
  const functionToolNames = new Set<string>();
  if (Array.isArray(tools)) {
    for (const tool of tools) {
      const t = record(tool);
      if (t?.type === "function") {
        const fn = record(t.function);
        if (fn && typeof fn.name === "string" && fn.name) functionToolNames.add(fn.name);
      }
    }
  }

  if (
    typeof key !== "string" || !key || /\s/.test(key) ||
    typeof model !== "string" || !MODEL_ID.test(model) ||
    typeof provider !== "string" || !PROVIDER_SLUG.test(provider) ||
    typeof expectedProviderName !== "string" || !expectedProviderName.trim() ||
    !tokenCount(maxTokens) || maxTokens <= 0 || maxTokens > MAX_TOKENS_LIMIT ||
    !nonnegativeNumber(maxInputUsdPerMillion) || !nonnegativeNumber(maxOutputUsdPerMillion) ||
    !isMode(mode) ||
    (contextDedupe !== undefined && typeof contextDedupe !== "boolean") ||
    !Array.isArray(messages) || messages.length === 0 ||
    !messages.every((message) => record(message) !== undefined) ||
    (tools !== undefined && (!Array.isArray(tools) || !tools.every((tool) => record(tool) !== undefined))) ||
    (toolChoice !== undefined && !isValidToolChoice(toolChoice, functionToolNames)) ||
    (parallelToolCalls !== undefined && typeof parallelToolCalls !== "boolean") ||
    (temperature !== undefined && (!nonnegativeNumber(temperature) || temperature > 2)) ||
    (reasoning !== undefined && record(reasoning) === undefined) ||
    (onVerifiedUsage !== undefined && typeof onVerifiedUsage !== "function")
  ) {
    throw invalidOptions();
  }

  // Tool IDs already issued in earlier assistant history must not be reused.
  const historyToolCallIds = new Set<string>();
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        const c = record(call);
        if (c && typeof c.id === "string" && c.id) historyToolCallIds.add(c.id);
      }
    }
  }

  const balanced = mode === "balanced";
  const baseOutbound: unknown[] = balanced
    ? [{ role: "system", content: BALANCED_CODING_INSTRUCTION }, ...messages]
    : [...messages];

  // Opt-in context dedupe: applied immediately before request serialization.
  // Default false. Fail open if messages structure is not compatible.
  let outboundMessages: unknown[] = baseOutbound;
  let dedupeApplied = 0;
  let dedupeBytesSaved = 0;
  let dedupeProfile: string | undefined;

  if (contextDedupe === true) {
    const compatible = toChatMessages(messages);
    if (compatible !== null) {
      const optimized = optimizeToolReadHistory(compatible, true);
      if (optimized.changes.length > 0) {
        dedupeApplied = optimized.changes.length;
        dedupeBytesSaved = optimized.changes.reduce(
          (sum, change) => sum + change.bytesSaved,
          0,
        );
        dedupeProfile = optimized.changes[0].profile;
        const optimizedMessages = optimized.messages as unknown[];
        outboundMessages = balanced
          ? [{ role: "system", content: BALANCED_CODING_INSTRUCTION }, ...optimizedMessages]
          : [...optimizedMessages];
      }
    }
  }

  const body: Record<string, unknown> = {
    model,
    messages: outboundMessages,
    ...(tools === undefined ? {} : { tools: [...tools] }),
    ...(toolChoice === undefined ? {} : { tool_choice: toolChoice }),
    ...(parallelToolCalls === undefined ? {} : { parallel_tool_calls: parallelToolCalls }),
    ...(temperature === undefined ? {} : { temperature }),
    ...(reasoning === undefined ? {} : { reasoning: { ...reasoning } }),
    max_tokens: maxTokens,
    stream: false,
    usage: { include: true },
    provider: {
      only: [provider],
      allow_fallbacks: false,
      require_parameters: true,
      max_price: { prompt: maxInputUsdPerMillion, completion: maxOutputUsdPerMillion },
    },
  };

  const response = record(await postChat(body, key));
  if (!response) {
    throw badResponse();
  }

  // Usage is validated and reported before rejecting a mismatched or errored
  // response, so measurable charges are captured. Callback receives numeric counts only.
  const usage = record(response.usage);
  const prompt = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  const total = usage?.total_tokens;
  const cost = usage?.cost;
  const usageValid =
    tokenCount(prompt) && tokenCount(output) && tokenCount(total) &&
    prompt + output === total && nonnegativeNumber(cost);

  const cached = usageValid ? record(usage?.prompt_tokens_details)?.cached_tokens : undefined;
  const cachedValid = cached == null || (tokenCount(cached) && cached <= (prompt as number));

  const completionDetails = usageValid ? record(usage?.completion_tokens_details) : undefined;
  const reasoningTokens = completionDetails?.reasoning_tokens;
  const reasoningValid =
    reasoningTokens === undefined ||
    (tokenCount(reasoningTokens) && reasoningTokens <= (output as number));

  const usageConsistent = usageValid && cachedValid && reasoningValid;

  if (usageConsistent) {
    onVerifiedUsage?.({
      prompt: prompt as number,
      output: output as number,
      total: total as number,
      cost: cost as number,
      ...(cached == null ? {} : { cached: cached as number }),
      ...(reasoningTokens === undefined ? {} : { reasoningTokens: reasoningTokens as number }),
    });
  }

  if (response.error != null || response.model !== model) {
    throw badResponse();
  }
  if (
    typeof response.provider !== "string" ||
    response.provider.trim().toLowerCase() !== expectedProviderName.trim().toLowerCase()
  ) {
    throw badResponse();
  }
  if (!usageConsistent) {
    throw badUsage();
  }

  const choices = response.choices;
  const choice = Array.isArray(choices) ? record(choices[0]) : undefined;
  const rawMessage = record(choice?.message);
  if (!rawMessage || choice?.error != null) {
    throw badResponse();
  }

  const finishReason = choice?.finish_reason;
  if (finishReason !== "stop" && finishReason !== "tool_calls") {
    throw badResponse();
  }
  if (rawMessage.role !== "assistant") {
    throw badResponse();
  }

  const content = rawMessage.content;
  if (content !== null && typeof content !== "string") {
    throw badResponse();
  }

  const toolCalls = rawMessage.tool_calls;
  const hasToolCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
  const explicitFunctionName =
    toolChoice !== undefined && typeof toolChoice === "object"
      ? (toolChoice as { function: { name: string } }).function.name
      : undefined;
  const toolCallRequired = toolChoice === "required" || explicitFunctionName !== undefined;

  if (finishReason === "stop") {
    // An empty tool_calls array is treated exactly like no tool calls.
    if (toolCalls !== undefined && toolCalls !== null && !(Array.isArray(toolCalls) && toolCalls.length === 0)) {
      throw badResponse();
    }
    // Required or explicit tool_choice must not be satisfied by plain text.
    if (toolCallRequired) {
      throw badResponse();
    }
  } else {
    if (!hasToolCalls) {
      throw badResponse();
    }
    // tool_choice: "none" forbids any output call.
    if (toolChoice === "none") {
      throw badResponse();
    }
    // parallelToolCalls: false forbids more than one call.
    if (parallelToolCalls === false && (toolCalls as unknown[]).length > 1) {
      throw badResponse();
    }

    const seenIds = new Set<string>();
    for (const call of toolCalls as unknown[]) {
      const c = record(call);
      const fn = record(c?.function);
      if (
        !c || typeof c.id !== "string" || !c.id ||
        c.type !== "function" ||
        !fn || typeof fn.name !== "string" || !fn.name ||
        !isJsonObjectString(fn.arguments)
      ) {
        throw badResponse();
      }
      // Explicit function tool_choice: every call must be that function.
      if (explicitFunctionName !== undefined && fn.name !== explicitFunctionName) {
        throw badResponse();
      }
      // Duplicate within this response, not offered, or reused from history.
      if (
        seenIds.has(c.id) ||
        historyToolCallIds.has(c.id) ||
        !functionToolNames.has(fn.name)
      ) {
        throw badResponse();
      }
      seenIds.add(c.id);
    }
  }

  if ((typeof content !== "string" || !content.trim()) && !hasToolCalls) {
    throw badResponse();
  }

  const { message: _ignoredMessageField, ...messageFields } = rawMessage as Record<string, unknown> & { message?: unknown };
  void _ignoredMessageField;

  const message: OpenRouterAgentMessageResult = {
    ...messageFields,
    role: "assistant",
    content: content === null ? null : content,
    ...(hasToolCalls ? { tool_calls: [...(toolCalls as unknown[])] } : {}),
  };

  const receipt: OpenRouterAgentStepReceipt = {
    mode,
    ...(balanced ? { profile: BALANCED_CODING_PROFILE } : {}),
    instructionSent: balanced,
    model,
    provider: response.provider,
    prompt: prompt as number,
    output: output as number,
    total: total as number,
    cost: cost as number,
    ...(cached == null ? {} : { cached: cached as number }),
    ...(reasoningTokens === undefined ? {} : { reasoningTokens: reasoningTokens as number }),
    contextDedupe: {
      applied: dedupeApplied,
      bytesSaved: dedupeBytesSaved,
      ...(dedupeApplied > 0 && dedupeProfile !== undefined ? { profile: dedupeProfile } : {}),
    },
  };

  return {
    message,
    receipt,
  };
}
