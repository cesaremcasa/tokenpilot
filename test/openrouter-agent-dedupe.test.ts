import { describe, expect, it, vi, afterEach } from "vitest";
import {
  openRouterAgentStep,
  CHAT_COMPLETIONS_URL,
  BALANCED_CODING_PROFILE,
  type OpenRouterAgentStepOptions,
} from "../src/openrouter-agent.js";

function bigContent(seed: string): string {
  return `${seed}:` + "x".repeat(600);
}

function makeAssistant(id: string, fixtureId: string) {
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id,
        type: "function",
        function: {
          name: "read_immutable_fixture",
          arguments: JSON.stringify({ fixture_id: fixtureId }),
        },
      },
    ],
  };
}

function makeTool(id: string, content: string) {
  return { role: "tool", tool_call_id: id, content };
}

function baseMessages() {
  const content = bigContent("fixture-a");
  return [
    { role: "system", content: "sys" },
    { role: "user", content: "hi" },
    makeAssistant("call_1", "fixture-a"),
    makeTool("call_1", content),
    makeAssistant("call_2", "fixture-a"),
    makeTool("call_2", content),
  ];
}

function okResponse() {
  return {
    model: "test/model",
    provider: "TestProvider",
    usage: {
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      cost: 0.001,
    },
    choices: [
      {
        finish_reason: "stop",
        message: { role: "assistant", content: "done" },
      },
    ],
  };
}

function baseOptions(
  overrides: Partial<OpenRouterAgentStepOptions> = {},
): OpenRouterAgentStepOptions {
  return {
    key: "test-key",
    model: "test/model",
    provider: "testprovider",
    expectedProviderName: "TestProvider",
    maxTokens: 1024,
    maxInputUsdPerMillion: 1,
    maxOutputUsdPerMillion: 1,
    messages: baseMessages(),
    mode: "observe",
    ...overrides,
  };
}

function mockFetchOnce() {
  const calls: Array<{ url: string; body: string }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: String(init?.body ?? "") });
    return new Response(JSON.stringify(okResponse()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("openRouterAgentStep contextDedupe integration", () => {
  it("defaults to disabled and sends baseline payload unchanged", async () => {
    const { calls } = mockFetchOnce();
    const options = baseOptions();
    const result = await openRouterAgentStep(options);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(CHAT_COMPLETIONS_URL);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toEqual(options.messages);
    expect(result.receipt.contextDedupe).toEqual({
      applied: 0,
      bytesSaved: 0,
    });
    expect(result.receipt.profile).toBeUndefined();
  });

  it("does not transform when contextDedupe is explicitly false", async () => {
    const { calls } = mockFetchOnce();
    const options = baseOptions({ contextDedupe: false });
    await openRouterAgentStep(options);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toEqual(options.messages);
  });

  it("transforms outgoing payload only when contextDedupe is true", async () => {
    const { calls } = mockFetchOnce();
    const options = baseOptions({ contextDedupe: true });
    const result = await openRouterAgentStep(options);

    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toHaveLength(options.messages.length);
    // First result preserved verbatim.
    expect(sent.messages[3].content).toBe(options.messages[3].content);
    // Duplicate replaced with reference.
    expect(sent.messages[5].content).toContain("call_1");
    expect(sent.messages[5].content).toContain("identical result");
    expect(sent.messages[5].tool_call_id).toBe("call_2");

    // Original input not mutated.
    expect(options.messages[5].content).toBe(bigContent("fixture-a"));

    // Telemetry receipt reports applied count and bytes saved, no content.
    expect(result.receipt.contextDedupe.applied).toBe(1);
    expect(result.receipt.contextDedupe.bytesSaved).toBeGreaterThan(0);
    expect(result.receipt.contextDedupe.profile).toBe("read_immutable_fixture_dedup_v1");
    expect(result.receipt.profile).toBeUndefined();
    expect(JSON.stringify(result.receipt)).not.toContain("xxxx");
  });

  it("reports zero savings when nothing eligible", async () => {
    const { calls } = mockFetchOnce();
    const messages = [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
    ];
    const options = baseOptions({ messages, contextDedupe: true });
    const result = await openRouterAgentStep(options);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toEqual(messages);
    expect(result.receipt.contextDedupe).toEqual({
      applied: 0,
      bytesSaved: 0,
    });
    expect(result.receipt.contextDedupe.profile).toBeUndefined();
    expect(result.receipt.profile).toBeUndefined();
  });

  it("fails open when messages structure is incompatible", async () => {
    const { calls } = mockFetchOnce();
    const messages = [
      { role: "assistant", content: null, tool_calls: "not-an-array" },
      makeAssistant("call_1", "fixture-a"),
      makeTool("call_1", bigContent("fixture-a")),
      makeAssistant("call_2", "fixture-a"),
      makeTool("call_2", bigContent("fixture-a")),
    ];
    const options = baseOptions({ messages, contextDedupe: true });
    const result = await openRouterAgentStep(options);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toEqual(messages);
    expect(result.receipt.contextDedupe).toEqual({
      applied: 0,
      bytesSaved: 0,
    });
  });

  it("preserves balanced mode instruction and profile alongside dedupe", async () => {
    const { calls } = mockFetchOnce();
    const options = baseOptions({ mode: "balanced", contextDedupe: true });
    const result = await openRouterAgentStep(options);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages[0].content).toContain("minimal, correct edits");
    expect(result.receipt.instructionSent).toBe(true);
    expect(result.receipt.profile).toBe(BALANCED_CODING_PROFILE);
    expect(result.receipt.contextDedupe.applied).toBe(1);
    expect(result.receipt.contextDedupe.profile).toBe("read_immutable_fixture_dedup_v1");
  });

  it("rejects invalid contextDedupe option type", async () => {
    mockFetchOnce();
    const options = baseOptions({
      contextDedupe: "yes" as unknown as boolean,
    });
    await expect(openRouterAgentStep(options)).rejects.toThrow(
      "Invalid OpenRouter agent step options.",
    );
  });

  it("fails open on interleaved tool responses when contextDedupe is true", async () => {
    const { calls } = mockFetchOnce();
    const content = bigContent("fixture-a");
    const messages = [
      makeAssistant("call_1", "fixture-a"),
      makeAssistant("call_2", "fixture-a"),
      makeTool("call_1", content),
      makeTool("call_2", content),
    ];
    const options = baseOptions({ messages, contextDedupe: true });
    const result = await openRouterAgentStep(options);
    const sent = JSON.parse(calls[0].body);
    expect(sent.messages).toEqual(messages);
    expect(result.receipt.contextDedupe).toEqual({
      applied: 0,
      bytesSaved: 0,
    });
  });

  it("fails open on null array elements when contextDedupe is true", async () => {
    const { fetchMock } = mockFetchOnce();
    const content = bigContent("fixture-a");
    const messages = [
      null,
      makeAssistant("call_1", "fixture-a"),
      makeTool("call_1", content),
      makeAssistant("call_2", "fixture-a"),
      makeTool("call_2", content),
    ] as unknown as OpenRouterAgentStepOptions["messages"];
    const options = baseOptions({ messages, contextDedupe: true });
    await expect(openRouterAgentStep(options)).rejects.toThrow(
      "Invalid OpenRouter agent step options.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed options array [null] before any request", async () => {
    const { calls, fetchMock } = mockFetchOnce();
    const options = [null] as unknown as OpenRouterAgentStepOptions;
    await expect(openRouterAgentStep(options)).rejects.toThrow(
      "Invalid OpenRouter agent step options.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});
