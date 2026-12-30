import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  dedupeAttestedReads,
  type ChatMessage,
  type Attestation,
  type ToolCall,
} from "../src/trusted-read-dedupe.js";

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function makeContent(bytes: number, seed = "x"): string {
  // ASCII so byte length === char length
  return seed.repeat(bytes);
}

interface Fixture {
  messages: ChatMessage[];
  attestations: Attestation[];
}

interface ReadSpec {
  id: string;
  snapshotId: string;
  path: string;
  range: unknown;
  content: string;
  status?: string;
  toolName?: string;
  hashOverride?: string;
  argsOverride?: Record<string, unknown>;
}

function makeReadCall(spec: ReadSpec): ToolCall {
  const args = spec.argsOverride ?? {
    snapshot_id: spec.snapshotId,
    path: spec.path,
    range: JSON.stringify(spec.range),
  };
  return {
    id: spec.id,
    type: "function",
    function: {
      name: spec.toolName ?? "read_snapshot_file",
      arguments: JSON.stringify(args),
    },
  };
}

function makeAttestation(spec: ReadSpec): Attestation {
  return {
    toolCallId: spec.id,
    toolName: spec.toolName ?? "read_snapshot_file",
    snapshotId: spec.snapshotId,
    path: spec.path,
    range: JSON.stringify(spec.range),
    resultStatus: spec.status ?? "ok",
    contentSha256: spec.hashOverride ?? sha256Hex(spec.content),
  };
}

function buildFixture(specs: ReadSpec[]): Fixture {
  const messages: ChatMessage[] = [];
  const attestations: Attestation[] = [];

  for (const spec of specs) {
    messages.push({
      role: "assistant",
      content: null,
      tool_calls: [makeReadCall(spec)],
    });
    messages.push({
      role: "tool",
      tool_call_id: spec.id,
      name: spec.toolName ?? "read_snapshot_file",
      content: spec.content,
    });
    attestations.push(makeAttestation(spec));
  }

  return { messages, attestations };
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe("dedupeAttestedReads", () => {
  it("replaces only the later identical read output and preserves original content/ids", () => {
    const content = makeContent(1024, "a");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const originalMessages = deepClone(messages);
    const originalAttestations = deepClone(attestations);

    const result = dedupeAttestedReads(messages, attestations, true);

    // Input not mutated
    expect(messages).toEqual(originalMessages);
    expect(attestations).toEqual(originalAttestations);

    // First read preserved
    const firstTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_1"
    );
    expect(firstTool?.content).toBe(content);

    // Second read replaced
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(
      "[deduped: identical to tool_call_id call_1]"
    );

    // IDs preserved
    expect(secondTool?.tool_call_id).toBe("call_2");
    expect(secondTool?.name).toBe("read_snapshot_file");

    // Event recorded
    expect(result.events).toHaveLength(1);
    const ev = result.events[0];
    expect(ev.beforeBytes).toBe(1024);
    expect(ev.afterBytes).toBe(
      Buffer.byteLength("[deduped: identical to tool_call_id call_1]", "utf8")
    );
    expect(ev.bytesSaved).toBe(ev.beforeBytes - ev.afterBytes);
    expect(ev.profile).toBe("attested-read-dedupe-v1");
  });

  it("accepts a successful source containing a warning", () => {
    const content = makeContent(1024, "w");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    // Add a warning field to the first tool message
    const firstTool = messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_1"
    );
    if (firstTool) {
      firstTool.warning = "some warning";
    }

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(
      "[deduped: identical to tool_call_id call_1]"
    );
    expect(result.events).toHaveLength(1);
  });

  it("does not trigger when attestation is untrusted (missing)", () => {
    const content = makeContent(1024, "u");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    // Remove attestation for call_2
    const filtered = attestations.filter((a) => a.toolCallId !== "call_2");
    const result = dedupeAttestedReads(messages, filtered, true);

    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("does not trigger when hash mismatches", () => {
    const content = makeContent(1024, "h");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
        hashOverride: sha256Hex("different"),
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("does not trigger when tool name mismatches", () => {
    const content = makeContent(1024, "n");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
        toolName: "other_tool",
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("does not trigger when status is not ok", () => {
    const content = makeContent(1024, "s");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
        status: "truncated",
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("does not trigger when snapshot/path/range mismatch", () => {
    const content = makeContent(1024, "m");

    // snapshot mismatch
    {
      const { messages, attestations } = buildFixture([
        {
          id: "call_1",
          snapshotId: "snap_1",
          path: "/file.txt",
          range: { start: 0, end: 1024 },
          content,
        },
        {
          id: "call_2",
          snapshotId: "snap_2",
          path: "/file.txt",
          range: { start: 0, end: 1024 },
          content,
        },
      ]);
      const result = dedupeAttestedReads(messages, attestations, true);
      const secondTool = result.messages.find(
        (m) => m.role === "tool" && m.tool_call_id === "call_2"
      );
      expect(secondTool?.content).toBe(content);
      expect(result.events).toHaveLength(0);
    }

    // path mismatch
    {
      const { messages, attestations } = buildFixture([
        {
          id: "call_1",
          snapshotId: "snap_1",
          path: "/file.txt",
          range: { start: 0, end: 1024 },
          content,
        },
        {
          id: "call_2",
          snapshotId: "snap_1",
          path: "/other.txt",
          range: { start: 0, end: 1024 },
          content,
        },
      ]);
      const result = dedupeAttestedReads(messages, attestations, true);
      const secondTool = result.messages.find(
        (m) => m.role === "tool" && m.tool_call_id === "call_2"
      );
      expect(secondTool?.content).toBe(content);
      expect(result.events).toHaveLength(0);
    }

    // range mismatch
    {
      const { messages, attestations } = buildFixture([
        {
          id: "call_1",
          snapshotId: "snap_1",
          path: "/file.txt",
          range: { start: 0, end: 1024 },
          content,
        },
        {
          id: "call_2",
          snapshotId: "snap_1",
          path: "/file.txt",
          range: { start: 0, end: 2048 },
          content,
        },
      ]);
      const result = dedupeAttestedReads(messages, attestations, true);
      const secondTool = result.messages.find(
        (m) => m.role === "tool" && m.tool_call_id === "call_2"
      );
      expect(secondTool?.content).toBe(content);
      expect(result.events).toHaveLength(0);
    }
  });

  it("does not trigger when content mismatches", () => {
    const contentA = makeContent(1024, "a");
    const contentB = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(contentB);
    expect(result.events).toHaveLength(0);
  });

  it("treats a nontrusted tool between reads as a barrier", () => {
    const content = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    // Insert a nontrusted tool call between the two reads
    const barrierCall: ToolCall = {
      id: "call_barrier",
      type: "function",
      function: {
        name: "some_other_tool",
        arguments: JSON.stringify({ foo: "bar" }),
      },
    };
    const barrierAssistant: ChatMessage = {
      role: "assistant",
      content: null,
      tool_calls: [barrierCall],
    };
    const barrierReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_barrier",
      name: "some_other_tool",
      content: "barrier result",
    };

    // messages currently: [assistant(call_1), tool(call_1), assistant(call_2), tool(call_2)]
    // Insert barrier between tool(call_1) and assistant(call_2)
    const newMessages: ChatMessage[] = [
      messages[0],
      messages[1],
      barrierAssistant,
      barrierReply,
      messages[2],
      messages[3],
    ];

    const result = dedupeAttestedReads(newMessages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("fails open on interleaving malformed histories", () => {
    const content = makeContent(1024, "f");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    // Malformed: tool reply without preceding assistant tool_calls
    const malformed: ChatMessage[] = [
      { role: "tool", tool_call_id: "call_1", content },
      ...messages,
    ];

    const result = dedupeAttestedReads(malformed, attestations, true);
    expect(result.events).toHaveLength(0);
    // Messages returned unchanged (same reference)
    expect(result.messages).toBe(malformed);
  });

  it("fails open on duplicate tool call IDs", () => {
    const content = makeContent(1024, "d");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    expect(result.events).toHaveLength(0);
    expect(result.messages).toBe(messages);
  });

  it("fails open on duplicate attestation IDs", () => {
    const content = makeContent(1024, "a");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const dupAttestations = [...attestations, { ...attestations[0] }];
    const result = dedupeAttestedReads(messages, dupAttestations, true);
    expect(result.events).toHaveLength(0);
    expect(result.messages).toBe(messages);
  });

  it("counts UTF-8 bytes correctly", () => {
    // Multi-byte characters: "é" is 2 bytes in UTF-8
    const content = "é".repeat(600); // 1200 bytes
    expect(Buffer.byteLength(content, "utf8")).toBe(1200);

    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1200 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1200 },
        content,
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    expect(result.events).toHaveLength(1);
    const ev = result.events[0];
    expect(ev.beforeBytes).toBe(1200);
    expect(ev.afterBytes).toBe(
      Buffer.byteLength("[deduped: identical to tool_call_id call_1]", "utf8")
    );
    expect(ev.bytesSaved).toBe(ev.beforeBytes - ev.afterBytes);
  });

  it("does nothing when disabled", () => {
    const content = makeContent(1024, "z");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, false);
    expect(result.events).toHaveLength(0);
    expect(result.messages).toBe(messages);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
  });
});

  it("fails open on NUL-delimiter collision across snapshot/path", () => {
    const content = makeContent(1024, "q");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap\u0000a",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap",
        path: "a\u0000/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const result = dedupeAttestedReads(messages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });

  it("fails open on malformed assistant tool_calls nonarray", () => {
    const content = makeContent(1024, "r");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const malformed: ChatMessage[] = [
      {
        role: "assistant",
        content: null,
        tool_calls: "not-an-array" as unknown as ToolCall[],
      },
      ...messages,
    ];

    const result = dedupeAttestedReads(malformed, attestations, true);
    expect(result.events).toHaveLength(0);
    expect(result.messages).toBe(malformed);
  });

  it("fails open on invalid role", () => {
    const content = makeContent(1024, "v");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const malformed: ChatMessage[] = [
      ...messages,
      { role: "bogus" as unknown as ChatMessage["role"], content: "x" },
    ];

    const result = dedupeAttestedReads(malformed, attestations, true);
    expect(result.events).toHaveLength(0);
    expect(result.messages).toBe(malformed);
  });

  it("treats a batch with one good read plus unknown tool as a barrier", () => {
    const content = makeContent(1024, "k");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content,
      },
    ]);

    const unknownCall: ToolCall = {
      id: "call_unknown",
      type: "function",
      function: {
        name: "unknown_tool",
        arguments: JSON.stringify({ foo: "bar" }),
      },
    };

    // Batch assistant message containing both a good read and an unknown tool
    const batchAssistant: ChatMessage = {
      role: "assistant",
      content: null,
      tool_calls: [
        makeReadCall({
          id: "call_batch_read",
          snapshotId: "snap_1",
          path: "/file.txt",
          range: { start: 0, end: 1024 },
          content,
        }),
        unknownCall,
      ],
    };
    const batchReadReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_batch_read",
      name: "read_snapshot_file",
      content,
    };
    const batchUnknownReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_unknown",
      name: "unknown_tool",
      content: "unknown result",
    };

    // messages: [assistant(call_1), tool(call_1), assistant(call_2), tool(call_2)]
    // Insert batch between tool(call_1) and assistant(call_2)
    const newMessages: ChatMessage[] = [
      messages[0],
      messages[1],
      batchAssistant,
      batchReadReply,
      batchUnknownReply,
      messages[2],
      messages[3],
    ];

    const result = dedupeAttestedReads(newMessages, attestations, true);
    const secondTool = result.messages.find(
      (m) => m.role === "tool" && m.tool_call_id === "call_2"
    );
    expect(secondTool?.content).toBe(content);
    expect(result.events).toHaveLength(0);
  });


  it("fails open with zero events on A,B,B contradiction for same identity", () => {
    const contentA = makeContent(1024, "a");
    const contentB = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
      {
        id: "call_3",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
    ]);

    const originalMessages = deepClone(messages);
    const result = dedupeAttestedReads(messages, attestations, true);

    expect(result.events).toHaveLength(0);
    expect(result.messages).toEqual(originalMessages);
    expect(messages).toEqual(originalMessages);
  });

  it("fails open with zero events on A,A,B contradiction even after tentative dedupe", () => {
    const contentA = makeContent(1024, "a");
    const contentB = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_3",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
    ]);

    const originalMessages = deepClone(messages);
    const result = dedupeAttestedReads(messages, attestations, true);

    expect(result.events).toHaveLength(0);
    expect(result.messages).toEqual(originalMessages);
    expect(messages).toEqual(originalMessages);
  });

  it("fails open with zero events on A,A then mixed batch [same identity B, unknown]", () => {
    const contentA = makeContent(1024, "a");
    const contentB = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
    ]);

    const batchReadSpec: ReadSpec = {
      id: "call_batch_read",
      snapshotId: "snap_1",
      path: "/file.txt",
      range: { start: 0, end: 1024 },
      content: contentB,
    };
    const unknownCall: ToolCall = {
      id: "call_unknown",
      type: "function",
      function: {
        name: "unknown_tool",
        arguments: JSON.stringify({ foo: "bar" }),
      },
    };
    const batchAssistant: ChatMessage = {
      role: "assistant",
      content: null,
      tool_calls: [makeReadCall(batchReadSpec), unknownCall],
    };
    const batchReadReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_batch_read",
      name: "read_snapshot_file",
      content: contentB,
    };
    const batchUnknownReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_unknown",
      name: "unknown_tool",
      content: "unknown result",
    };

    const newMessages: ChatMessage[] = [
      messages[0],
      messages[1],
      messages[2],
      messages[3],
      batchAssistant,
      batchReadReply,
      batchUnknownReply,
    ];
    const newAttestations: Attestation[] = [
      ...attestations,
      makeAttestation(batchReadSpec),
    ];

    const originalMessages = deepClone(newMessages);
    const originalAttestations = deepClone(newAttestations);
    const result = dedupeAttestedReads(newMessages, newAttestations, true);

    expect(result.events).toHaveLength(0);
    expect(result.messages).toEqual(originalMessages);
    expect(newMessages).toEqual(originalMessages);
    expect(newAttestations).toEqual(originalAttestations);
  });

  it("fails open with zero events on A,B,B contradiction across an unknown tool barrier", () => {
    const contentA = makeContent(1024, "a");
    const contentB = makeContent(1024, "b");
    const { messages, attestations } = buildFixture([
      {
        id: "call_1",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentA,
      },
      {
        id: "call_2",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
      {
        id: "call_3",
        snapshotId: "snap_1",
        path: "/file.txt",
        range: { start: 0, end: 1024 },
        content: contentB,
      },
    ]);

    const barrierCall: ToolCall = {
      id: "call_barrier",
      type: "function",
      function: {
        name: "some_other_tool",
        arguments: JSON.stringify({ foo: "bar" }),
      },
    };
    const barrierAssistant: ChatMessage = {
      role: "assistant",
      content: null,
      tool_calls: [barrierCall],
    };
    const barrierReply: ChatMessage = {
      role: "tool",
      tool_call_id: "call_barrier",
      name: "some_other_tool",
      content: "barrier result",
    };

    // messages: [assistant(call_1), tool(call_1), assistant(call_2), tool(call_2), assistant(call_3), tool(call_3)]
    // Insert barrier between tool(call_1) and assistant(call_2)
    const newMessages: ChatMessage[] = [
      messages[0],
      messages[1],
      barrierAssistant,
      barrierReply,
      messages[2],
      messages[3],
      messages[4],
      messages[5],
    ];

    const originalMessages = deepClone(newMessages);
    const result = dedupeAttestedReads(newMessages, attestations, true);

    expect(result.events).toHaveLength(0);
    expect(result.messages).toEqual(originalMessages);
    expect(newMessages).toEqual(originalMessages);
  });
