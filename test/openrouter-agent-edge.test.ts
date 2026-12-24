import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  openRouterAgentStep,
  type OpenRouterAgentMessage,
  type OpenRouterAgentTool,
} from "../src/openrouter-agent.js";

const KEY = "sk-test-key";

const usage = (over: Record<string, unknown> = {}) => ({
  prompt_tokens: 100,
  completion_tokens: 20,
  total_tokens: 120,
  cost: 0.0012,
  ...over,
});

const okResponse = (over: Record<string, unknown> = {}, choiceOver: Record<string, unknown> = {}) => ({
  model: "anthropic/claude-sonnet",
  provider: "Anthropic",
  usage: usage(),
  choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Done." }, ...choiceOver }],
  ...over,
});

const toolCallResponse = (calls: unknown[], over: Record<string, unknown> = {}) =>
  okResponse(over, {
    finish_reason: "tool_calls",
    message: { role: "assistant", content: null, tool_calls: calls },
  });

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

const readBody = (call: unknown[]) =>
  JSON.parse((call[1] as RequestInit).body as string) as Record<string, unknown>;

const weatherTool: OpenRouterAgentTool = {
  type: "function",
  function: { name: "get_weather", parameters: { type: "object", properties: {} } },
};

const weatherCall = (id: string, args = "{}") => ({
  id,
  type: "function",
  function: { name: "get_weather", arguments: args },
});

const baseOptions = (over: Record<string, unknown> = {}) => ({
  key: KEY,
  model: "anthropic/claude-sonnet",
  provider: "anthropic",
  expectedProviderName: "Anthropic",
  maxTokens: 512,
  maxInputUsdPerMillion: 5,
  maxOutputUsdPerMillion: 25,
  messages: [{ role: "user", content: "hi" }] as readonly OpenRouterAgentMessage[],
  mode: "observe" as const,
  ...over,
});

describe("openRouterAgentStep edge cases", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects duplicate tool call ids within one response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(toolCallResponse([weatherCall("call_1"), weatherCall("call_1")])),
    );
    await expect(
      openRouterAgentStep(baseOptions({ tools: [weatherTool], parallelToolCalls: true })),
    ).rejects.toThrow("did not return a successful agent step");
  });

  it("rejects a response tool call id reused from earlier assistant history", async () => {
    fetchMock.mockResolvedValue(jsonResponse(toolCallResponse([weatherCall("call_old")])));
    const messages: OpenRouterAgentMessage[] = [
      { role: "user", content: "first" },
      { role: "assistant", content: null, tool_calls: [weatherCall("call_old")] },
      { role: "tool", tool_call_id: "call_old", content: "sunny" },
      { role: "user", content: "again" },
    ];
    await expect(
      openRouterAgentStep(baseOptions({ tools: [weatherTool], messages })),
    ).rejects.toThrow("did not return a successful agent step");
  });

  it("rejects multiple tool calls when parallelToolCalls is false", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(toolCallResponse([weatherCall("call_1"), weatherCall("call_2")])),
    );
    await expect(
      openRouterAgentStep(baseOptions({ tools: [weatherTool], parallelToolCalls: false })),
    ).rejects.toThrow("did not return a successful agent step");
  });

  it("rejects a tool call whose function differs from an explicit tool_choice", async () => {
    const otherTool: OpenRouterAgentTool = {
      type: "function",
      function: { name: "get_time", parameters: { type: "object", properties: {} } },
    };
    fetchMock.mockResolvedValue(
      jsonResponse(
        toolCallResponse([
          { id: "call_t", type: "function", function: { name: "get_time", arguments: "{}" } },
        ]),
      ),
    );
    await expect(
      openRouterAgentStep(
        baseOptions({
          tools: [weatherTool, otherTool],
          toolChoice: { type: "function", function: { name: "get_weather" } },
        }),
      ),
    ).rejects.toThrow("did not return a successful agent step");
  });

  it("forwards reasoning, toolChoice, parallelToolCalls, temperature and full tool history", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    const messages: OpenRouterAgentMessage[] = [
      { role: "user", content: "weather?" },
      { role: "assistant", content: null, tool_calls: [weatherCall("call_a")] },
      { role: "tool", tool_call_id: "call_a", content: "sunny" },
    ];
    await openRouterAgentStep(
      baseOptions({
        messages,
        tools: [weatherTool],
        toolChoice: "auto",
        parallelToolCalls: true,
        temperature: 0.3,
        reasoning: { effort: "low" },
      }),
    );
    const body = readBody(fetchMock.mock.calls[0]);
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.tool_choice).toBe("auto");
    expect(body.parallel_tool_calls).toBe(true);
    expect(body.temperature).toBe(0.3);
    expect(body.messages).toEqual(messages);
    expect(body.tools).toEqual([weatherTool]);
  });

  it("sanitizes cyclic JSON serialization errors without leaking details", async () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    const messages: OpenRouterAgentMessage[] = [{ role: "user", content: "x", extra: cyclic }];
    await expect(openRouterAgentStep(baseOptions({ messages }))).rejects.toThrow(
      "OpenRouter agent step request could not be serialized.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects cached tokens greater than input tokens as invalid usage", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        okResponse({
          usage: usage({ prompt_tokens_details: { cached_tokens: 500 } }),
        }),
      ),
    );
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "invalid usage",
    );
    expect(onVerifiedUsage).not.toHaveBeenCalled();
  });

  it("rejects a model mismatch but still reports consistent usage", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse({ model: "openai/gpt-4o" })));
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "did not return a successful agent step",
    );
    expect(onVerifiedUsage).toHaveBeenCalledWith(expect.objectContaining({ prompt: 100, output: 20 }));
  });
});
