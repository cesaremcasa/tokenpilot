export type ChatMessage = {
  role: string;
  content?: unknown;
  tool_call_id?: string;
  tool_calls?: unknown;
  [key: string]: unknown;
};

export type OptimizationChange = {
  beforeBytes: number;
  afterBytes: number;
  bytesSaved: number;
  profile: string;
};

export type OptimizationResult = {
  messages: ChatMessage[];
  changes: OptimizationChange[];
};

const TOOL_NAME = "read_immutable_fixture";
const PROFILE = "read_immutable_fixture_dedup_v1";
const MIN_CONTENT_BYTES = 512;
const MAX_TRANSCRIPT_MESSAGES = 100;
const MAX_TOOL_RESULT_BYTES = 100_000;
const TOOL_CALL_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const ERROR_PATTERN = /error|exception|failed|denied|traceback|warning|timeout/i;

const encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidToolCallId(value: unknown): value is string {
  return typeof value === "string" && TOOL_CALL_ID_PATTERN.test(value);
}

function parseFixtureArgs(rawArgs: unknown): string | null {
  if (typeof rawArgs !== "string") {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || keys[0] !== "fixture_id") {
    return null;
  }
  const fixtureId = parsed.fixture_id;
  if (typeof fixtureId !== "string") {
    return null;
  }
  return rawArgs;
}

type ParsedCall = {
  id: string;
  args: string;
};

function parseAssistantCalls(message: ChatMessage): ParsedCall[] | null {
  const calls = message.tool_calls;
  if (!Array.isArray(calls) || calls.length === 0) {
    return null;
  }
  const result: ParsedCall[] = [];
  for (const call of calls) {
    if (!isPlainObject(call)) {
      return null;
    }
    if (call.type !== "function") {
      return null;
    }
    const id = call.id;
    if (!isValidToolCallId(id)) {
      return null;
    }
    const fn = call.function;
    if (!isPlainObject(fn)) {
      return null;
    }
    if (fn.name !== TOOL_NAME) {
      return null;
    }
    const args = parseFixtureArgs(fn.arguments);
    if (args === null) {
      return null;
    }
    result.push({ id, args });
  }
  return result;
}

function buildReference(earlierId: string): string {
  return `[reference] identical result to earlier tool_call_id ${earlierId}`;
}

function failOpen(messages: ChatMessage[]): OptimizationResult {
  return { messages, changes: [] };
}

export function optimizeToolReadHistory(
  messages: ChatMessage[],
  enabled: boolean,
): OptimizationResult {
  if (!enabled) {
    return { messages, changes: [] };
  }

  // Fail open on malformed top-level input or over-bound transcripts.
  if (!Array.isArray(messages)) {
    return { messages, changes: [] };
  }
  if (messages.length > MAX_TRANSCRIPT_MESSAGES) {
    return failOpen(messages);
  }
  for (const message of messages) {
    if (!isPlainObject(message)) {
      return failOpen(messages);
    }
  }

  // First pass: validate all assistant tool calls and collect IDs.
  const callById = new Map<string, ParsedCall>();
  const duplicateIds = new Set<string>();
  for (const message of messages) {
    if (message.role !== "assistant") {
      continue;
    }
    if (message.tool_calls === undefined) {
      continue;
    }
    const parsed = parseAssistantCalls(message);
    if (parsed === null) {
      // Malformed call list or malformed referenced call -> fail open.
      return failOpen(messages);
    }
    for (const call of parsed) {
      if (callById.has(call.id)) {
        duplicateIds.add(call.id);
      } else {
        callById.set(call.id, call);
      }
    }
  }

  if (duplicateIds.size > 0) {
    return failOpen(messages);
  }

  // Second pass: validate tool-response grammar.
  // After an assistant tool_calls message, require exactly one result for each
  // of those IDs before any non-tool role or next assistant. No interleaving,
  // future references, duplicate responses, or dangling calls. Responses must
  // arrive in the exact chronological order the calls were issued.
  const callIndexById = new Map<string, number>();
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role !== "assistant" || message.tool_calls === undefined) {
      continue;
    }
    const parsed = parseAssistantCalls(message);
    if (parsed === null) {
      return failOpen(messages);
    }
    for (const call of parsed) {
      if (!callIndexById.has(call.id)) {
        callIndexById.set(call.id, i);
      }
    }
  }

  const seenToolCallIds = new Set<string>();
  let pending: string[] | null = null;

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];

    if (message.role === "tool") {
      const id = message.tool_call_id;
      if (!isValidToolCallId(id) || !callById.has(id)) {
        return failOpen(messages);
      }
      if (seenToolCallIds.has(id)) {
        return failOpen(messages);
      }
      const callIndex = callIndexById.get(id);
      if (callIndex === undefined || callIndex >= i) {
        return failOpen(messages);
      }
      if (pending === null || pending.length === 0 || pending[0] !== id) {
        // Interleaved, out-of-order, or unexpected tool response.
        return failOpen(messages);
      }
      seenToolCallIds.add(id);
      pending.shift();
      if (pending.length === 0) {
        pending = null;
      }
      continue;
    }

    // Any non-tool message while calls are pending is a grammar violation.
    if (pending !== null) {
      return failOpen(messages);
    }

    if (message.role === "assistant" && message.tool_calls !== undefined) {
      const parsed = parseAssistantCalls(message);
      if (parsed === null) {
        return failOpen(messages);
      }
      pending = parsed.map((call) => call.id);
    }
  }

  if (pending !== null) {
    // Dangling unresolved assistant calls -> fail open.
    return failOpen(messages);
  }

  // Third pass: find eligible duplicates.
  type Preserved = {
    id: string;
    args: string;
    content: string;
  };
  const preservedByKey = new Map<string, Preserved>();
  const replacements = new Map<number, string>();
  const changes: OptimizationChange[] = [];

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role !== "tool") {
      continue;
    }
    const id = message.tool_call_id as string;
    const call = callById.get(id);
    if (!call) {
      return failOpen(messages);
    }
    const content = message.content;
    if (typeof content !== "string") {
      // Non-string tool response -> fail open.
      return failOpen(messages);
    }
    const contentBytes = utf8ByteLength(content);
    if (contentBytes > MAX_TOOL_RESULT_BYTES) {
      // Over-bound tool result -> fail open.
      return failOpen(messages);
    }
    const key = `${call.args}\u0000${content}`;
    const existing = preservedByKey.get(key);
    if (!existing) {
      preservedByKey.set(key, { id, args: call.args, content });
      continue;
    }
    if (contentBytes < MIN_CONTENT_BYTES) {
      continue;
    }
    if (ERROR_PATTERN.test(content)) {
      continue;
    }
    const reference = buildReference(existing.id);
    const referenceBytes = utf8ByteLength(reference);
    if (referenceBytes >= contentBytes) {
      continue;
    }
    replacements.set(i, reference);
    changes.push({
      beforeBytes: contentBytes,
      afterBytes: referenceBytes,
      bytesSaved: contentBytes - referenceBytes,
      profile: PROFILE,
    });
  }

  if (replacements.size === 0) {
    return { messages, changes: [] };
  }

  const output: ChatMessage[] = messages.map((message, index) => {
    const replacement = replacements.get(index);
    if (replacement === undefined) {
      return message;
    }
    return { ...message, content: replacement };
  });

  return { messages: output, changes };
}
