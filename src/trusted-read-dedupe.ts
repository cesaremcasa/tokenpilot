import { createHash } from "node:crypto";

export interface ChatMessage {
  role: string;
  content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
  [key: string]: unknown;
}

export interface ToolCall {
  id: string;
  type: string;
  function: {
    name: string;
    arguments: string;
  };
  [key: string]: unknown;
}

export interface Attestation {
  toolCallId: string;
  toolName: string;
  snapshotId: string;
  path: string;
  range: unknown;
  resultStatus: string;
  contentSha256: string;
}

export interface DedupeEvent {
  beforeBytes: number;
  afterBytes: number;
  bytesSaved: number;
  profile: string;
}

export interface DedupeResult {
  messages: ChatMessage[];
  events: DedupeEvent[];
}

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_MESSAGES = 100;
const MAX_CONTENT_BYTES = 100000;
const MIN_DEDUPE_BYTES = 512;
const PROFILE = "attested-read-dedupe-v1";

function utf8Bytes(s: string): number {
  return Buffer.byteLength(s, "utf8");
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function canonicalRangeKey(range: unknown): string | null {
  try {
    return JSON.stringify(range);
  } catch {
    return null;
  }
}

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

function validSnapshotOrPath(s: unknown): s is string {
  if (typeof s !== "string") return false;
  if (s.length === 0) return false;
  if (utf8Bytes(s) > 1024) return false;
  if (hasControlChars(s)) return false;
  return true;
}

function validRange(range: unknown): boolean {
  if (typeof range !== "string") return false;
  if (range.length > 256) return false;
  if (hasControlChars(range)) return false;
  return true;
}

function failOpen(messages: ChatMessage[]): DedupeResult {
  return { messages, events: [] };
}

function validateTranscript(messages: ChatMessage[]): boolean {
  if (!Array.isArray(messages)) return false;
  if (messages.length > MAX_MESSAGES) return false;

  const seenIds = new Set<string>();

  for (const m of messages) {
    if (!isPlainObject(m)) return false;
    if (typeof m.role !== "string") return false;
    if (m.role !== "system" && m.role !== "user" && m.role !== "assistant" && m.role !== "tool") {
      return false;
    }
    if (m.content !== undefined && m.content !== null) {
      if (typeof m.content !== "string") return false;
      if (utf8Bytes(m.content) > MAX_CONTENT_BYTES) return false;
    }
    if (m.tool_calls !== undefined) {
      if (m.role !== "assistant") return false;
      if (!Array.isArray(m.tool_calls)) return false;
    }
  }

  let i = 0;
  while (i < messages.length) {
    const m = messages[i];
    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const calls = m.tool_calls;
      if (calls.length > 8) return false;
      const callIds: string[] = [];
      for (const c of calls) {
        if (!isPlainObject(c)) return false;
        if (typeof c.id !== "string" || !ID_RE.test(c.id)) return false;
        if (seenIds.has(c.id)) return false;
        seenIds.add(c.id);
        if (c.type !== "function") return false;
        if (!isPlainObject(c.function)) return false;
        if (typeof c.function.name !== "string") return false;
        if (c.function.name.length === 0 || c.function.name.length > 128) return false;
        if (typeof c.function.arguments !== "string") return false;
        if (utf8Bytes(c.function.arguments) > 4096) return false;
        try {
          JSON.parse(c.function.arguments);
        } catch {
          return false;
        }
        callIds.push(c.id);
      }

      let j = i + 1;
      const replies: ChatMessage[] = [];
      while (j < messages.length && messages[j].role === "tool") {
        replies.push(messages[j]);
        j++;
      }
      if (replies.length !== callIds.length) return false;
      for (let k = 0; k < callIds.length; k++) {
        const r = replies[k];
        if (typeof r.tool_call_id !== "string") return false;
        if (r.tool_call_id !== callIds[k]) return false;
      }
      i = j;
    } else if (m.role === "tool") {
      return false;
    } else {
      i++;
    }
  }

  return true;
}

const SHA256_RE = /^[0-9a-f]{64}$/;

function validateAttestations(attestations: Attestation[]): boolean {
  if (!Array.isArray(attestations)) return false;
  if (attestations.length > 100) return false;
  const seen = new Set<string>();
  for (const a of attestations) {
    if (!isPlainObject(a)) return false;
    if (typeof a.toolCallId !== "string" || !ID_RE.test(a.toolCallId)) return false;
    if (seen.has(a.toolCallId)) return false;
    seen.add(a.toolCallId);
    if (typeof a.toolName !== "string") return false;
    if (!validSnapshotOrPath(a.snapshotId)) return false;
    if (!validSnapshotOrPath(a.path)) return false;
    if (!validRange(a.range)) return false;
    if (a.resultStatus !== "ok" && a.resultStatus !== "error" && a.resultStatus !== "truncated") {
      return false;
    }
    if (typeof a.contentSha256 !== "string" || !SHA256_RE.test(a.contentSha256)) return false;
  }
  return true;
}

function argsMatchAttestation(
  argsJson: string,
  att: Attestation
): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson);
  } catch {
    return false;
  }
  if (!isPlainObject(parsed)) return false;
  const keys = Object.keys(parsed);
  if (keys.length !== 3) return false;
  if (!("snapshot_id" in parsed) || !("path" in parsed) || !("range" in parsed)) {
    return false;
  }
  if (parsed.snapshot_id !== att.snapshotId) return false;
  if (parsed.path !== att.path) return false;
  const aKey = canonicalRangeKey(parsed.range);
  const bKey = canonicalRangeKey(att.range);
  if (aKey === null || bKey === null) return false;
  if (aKey !== bKey) return false;
  return true;
}

// NOTE: This helper does NOT authenticate attestations. It must only be used
// with a private, executor-generated ledger. No security claims are made.
export function dedupeAttestedReads(
  messages: ChatMessage[],
  attestations: Attestation[],
  enabled: boolean
): DedupeResult {
  if (!enabled) {
    return { messages, events: [] };
  }

  if (!validateTranscript(messages)) {
    return failOpen(messages);
  }
  if (!validateAttestations(attestations)) {
    return failOpen(messages);
  }

  const attByCallId = new Map<string, Attestation>();
  for (const a of attestations) {
    attByCallId.set(a.toolCallId, a);
  }

  const out: ChatMessage[] = messages.map((m) => ({ ...m }));
  const events: DedupeEvent[] = [];

  interface CacheEntry {
    toolCallId: string;
    content: string;
    bytes: number;
  }
  const cache = new Map<string, CacheEntry>();

  // Observed verified content per identity key, tracked independently of the
  // optimization cache and never cleared across unknown tool barriers. If the
  // same snapshot/path/range ever yields two different verified contents, the
  // transcript is contradictory and we fail open with the original messages.
  const observed = new Map<string, string>();
  let contradiction = false;

  let i = 0;
  while (i < out.length) {
    const m = out[i];
    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const calls = m.tool_calls;
      const replies: ChatMessage[] = [];
      let j = i + 1;
      while (j < out.length && out[j].role === "tool") {
        replies.push(out[j]);
        j++;
      }

      // Conservative barrier: any multi-call assistant batch may execute in
      // parallel, so clear cache and skip all transformations for the batch.
      if (calls.length > 1) {
        cache.clear();
        i = j;
        continue;
      }

      for (let k = 0; k < calls.length; k++) {
        const call = calls[k];
        const reply = replies[k];
        const att = attByCallId.get(call.id);

        const isReadTool = call.function.name === "read_snapshot_file";

        if (!att) {
          cache.clear();
          continue;
        }

        if (att.toolName !== call.function.name) {
          cache.clear();
          continue;
        }

        if (!isReadTool) {
          cache.clear();
          continue;
        }

        if (att.resultStatus !== "ok") {
          cache.clear();
          continue;
        }

        if (!argsMatchAttestation(call.function.arguments, att)) {
          cache.clear();
          continue;
        }

        const content = reply.content;
        if (typeof content !== "string") {
          cache.clear();
          continue;
        }

        const actualHash = sha256Hex(content);
        if (actualHash !== att.contentSha256) {
          cache.clear();
          continue;
        }

        const rangeKey = canonicalRangeKey(att.range);
        if (rangeKey === null) {
          cache.clear();
          continue;
        }

        const cacheKey = JSON.stringify([att.snapshotId, att.path, rangeKey]);

        const priorContent = observed.get(cacheKey);
        if (priorContent === undefined) {
          observed.set(cacheKey, content);
        } else if (priorContent !== content) {
          contradiction = true;
          break;
        }

        const existing = cache.get(cacheKey);

        if (existing && existing.content === content) {
          const beforeBytes = utf8Bytes(content);
          const reference = `[deduped: identical to tool_call_id ${existing.toolCallId}]`;
          const afterBytes = utf8Bytes(reference);
          if (beforeBytes >= MIN_DEDUPE_BYTES && afterBytes < beforeBytes) {
            reply.content = reference;
            events.push({
              beforeBytes,
              afterBytes,
              bytesSaved: beforeBytes - afterBytes,
              profile: PROFILE,
            });
          }
        } else {
          cache.set(cacheKey, {
            toolCallId: call.id,
            content,
            bytes: utf8Bytes(content),
          });
        }
      }

      if (contradiction) break;

      i = j;
    } else {
      i++;
    }
  }

  if (contradiction) {
    return failOpen(messages);
  }

  return { messages: out, events };
}