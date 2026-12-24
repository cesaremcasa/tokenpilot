import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  openRouterAgentStep,
  BALANCED_CODING_INSTRUCTION,
  BALANCED_CODING_PROFILE,
  type OpenRouterAgentStepOptions,
  type OpenRouterAgentMessage,
  type OpenRouterAgentTool,
} from "../src/openrouter-agent.js";

const KEY = "sk-test-key";

const baseMessages: readonly OpenRouterAgentMessage[] = [
  { role: "user", content: "Fix the bug in parser.ts" },
];

const baseOptions = (
  over: Partial<OpenRouterAgentStepOptions> = {},
): OpenRouterAgentStepOptions => ({
  key: KEY,
  model: "anthropic/claude-sonnet",
  provider: "anthropic",
  expectedProviderName: "Anthropic",
  maxTokens: 512,
  maxInputUsdPerMillion: 5,
  maxOutputUsdPerMillion: 25,
  messages: baseMessages,
  mode: "observe",
  ...over,
});

const usage = (over: Record<string, unknown> = {}) => ({
  prompt_tokens: 100,
  completion_tokens: 20,
  total_tokens: 120,
  cost: 0.0012,
  ...over,
});

const okResponse = (
  over: Record<string, unknown> = {},
  choiceOver: Record<string, unknown> = {},
) => ({
  model: "anthropic/claude-sonnet",
  provider: "Anthropic",
  usage: usage(),
  choices: [
    {
      finish_reason: "stop",
      message: { role: "assistant", content: "Done." },
      ...choiceOver,
    },
  ],
  ...over,
});

const toolCallResponse = (calls: unknown[], over: Record<string, unknown> = {}) =>
  okResponse(over, {
    finish_reason: "tool_calls",
    message: { role: "assistant", content: null, tool_calls: calls },
  });

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type RequestBody = {
  messages: unknown[];
  tool_choice?: unknown;
  tools?: unknown[];
  provider: unknown;
  max_tokens: number;
  usage: unknown;
};

const readBody = (call: unknown[]): RequestBody =>
  JSON.parse((call[1] as RequestInit).body as string) as RequestBody;

const weatherTool: OpenRouterAgentTool = {
  type: "function",
  function: { name: "get_weather", parameters: { type: "object", properties: {} } },
};

const weatherCall = (id: string, args = "{}") => ({
  id,
  type: "function",
  function: { name: "get_weather", arguments: args },
});

describe("openRouterAgentStep", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("observe mode sends messages unchanged; balanced prepends the instruction", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    await openRouterAgentStep(baseOptions({ mode: "observe" }));
    const observeBody = readBody(fetchMock.mock.calls[0]);
    expect(observeBody.messages).toEqual(baseMessages);

    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    const res = await openRouterAgentStep(baseOptions({ mode: "balanced" }));
    const balancedBody = readBody(fetchMock.mock.calls[1]);
    expect(balancedBody.messages[0]).toEqual({
      role: "system",
      content: BALANCED_CODING_INSTRUCTION,
    });
    expect(balancedBody.messages.slice(1)).toEqual(baseMessages);
    expect(res.receipt.profile).toBe(BALANCED_CODING_PROFILE);
    expect(res.receipt.instructionSent).toBe(true);
  });

  it("enforces provider routing ceilings and pinning", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    await openRouterAgentStep(baseOptions());
    const body = readBody(fetchMock.mock.calls[0]);
    expect(body.provider).toEqual({
      only: ["anthropic"],
      allow_fallbacks: false,
      require_parameters: true,
      max_price: { prompt: 5, completion: 25 },
    });
    expect(body.max_tokens).toBe(512);
    expect(body.usage).toEqual({ include: true });
  });

  it("returns a complete stop response and reports verified usage", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    const onVerifiedUsage = vi.fn();
    const res = await openRouterAgentStep(baseOptions({ onVerifiedUsage }));
    expect(res.message).toEqual({ role: "assistant", content: "Done." });
    expect(res.receipt).toMatchObject({
      prompt: 100,
      output: 20,
      total: 120,
      cost: 0.0012,
      provider: "Anthropic",
    });
    expect(onVerifiedUsage).toHaveBeenCalledWith({
      prompt: 100,
      output: 20,
      total: 120,
      cost: 0.0012,
    });
  });

  it("rejects an incomplete finish but still reports usage", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        okResponse({}, { finish_reason: "length", message: { role: "assistant", content: "trunc" } }),
      ),
    );
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "did not return a successful agent step",
    );
    expect(onVerifiedUsage).toHaveBeenCalledTimes(1);
    expect(onVerifiedUsage).toHaveBeenCalledWith(expect.objectContaining({ output: 20 }));
  });

  it("rejects reasoning_tokens greater than output tokens as invalid usage", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        okResponse({ usage: usage({ completion_tokens_details: { reasoning_tokens: 999 } }) }),
      ),
    );
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "invalid usage",
    );
    expect(onVerifiedUsage).not.toHaveBeenCalled();
  });

  it("rejects tool calls when tool_choice is none", async () => {
    fetchMock.mockResolvedValue(jsonResponse(toolCallResponse([weatherCall("call_1")])));
    await expect(
      openRouterAgentStep(baseOptions({ tools: [weatherTool], toolChoice: "none" })),
    ).rejects.toThrow("did not return a successful agent step");
    expect(readBody(fetchMock.mock.calls[0]).tool_choice).toBe("none");
  });

  it("rejects a response whose provider does not match the expected name", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse({ provider: "OpenAI" })));
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "did not return a successful agent step",
    );
    expect(onVerifiedUsage).toHaveBeenCalledTimes(1);
  });

  it("accepts a valid tool call matching offered tools", async () => {
    const calls = [weatherCall("call_1", '{"city":"Oslo"}')];
    fetchMock.mockResolvedValue(jsonResponse(toolCallResponse(calls)));
    const res = await openRouterAgentStep(baseOptions({ tools: [weatherTool] }));
    expect(res.message.tool_calls).toEqual(calls);
    expect(res.message.content).toBeNull();
  });

  it("rejects a tool call to an unoffered function", async () => {
    const calls = [
      { id: "call_2", type: "function", function: { name: "delete_all", arguments: "{}" } },
    ];
    fetchMock.mockResolvedValue(jsonResponse(toolCallResponse(calls)));
    await expect(openRouterAgentStep(baseOptions({ tools: [weatherTool] }))).rejects.toThrow(
      "did not return a successful agent step",
    );
  });

  it("rejects tool_choice required when the model stops with no tool calls", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    await expect(
      openRouterAgentStep(baseOptions({ tools: [weatherTool], toolChoice: "required" })),
    ).rejects.toThrow("did not return a successful agent step");
  });

  it("accepts stop with an empty tool_calls array when no tool is required", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        okResponse({}, {
          finish_reason: "stop",
          message: { role: "assistant", content: "No tools needed.", tool_calls: [] },
        }),
      ),
    );
    const res = await openRouterAgentStep(baseOptions({ tools: [weatherTool], toolChoice: "auto" }));
    expect(res.message.content).toBe("No tools needed.");
    expect(res.message.tool_calls).toEqual([]);
  });

  it("rejects a specific required function when the model stops without calling it", async () => {
    fetchMock.mockResolvedValue(jsonResponse(okResponse()));
    await expect(
      openRouterAgentStep(
        baseOptions({
          tools: [weatherTool],
          toolChoice: { type: "function", function: { name: "get_weather" } },
        }),
      ),
    ).rejects.toThrow("did not return a successful agent step");
  });
});
describe("openRouterAgentStep reasoningTokens", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const reasoningUsage = (reasoning: unknown) =>
    okResponse({
      usage: usage({ completion_tokens_details: { reasoning_tokens: reasoning } }),
    });

  it("includes reasoningTokens in callback and receipt when provider returns it", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(reasoningUsage(5)));
    const onVerifiedUsage = vi.fn();
    const res = await openRouterAgentStep(baseOptions({ onVerifiedUsage }));
    expect(onVerifiedUsage).toHaveBeenCalledTimes(1);
    expect(onVerifiedUsage).toHaveBeenCalledWith(
      expect.objectContaining({ output: 20, reasoningTokens: 5 }),
    );
    expect(res.receipt.reasoningTokens).toBe(5);
  });

  it("accepts reasoningTokens equal to output tokens", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(reasoningUsage(20)));
    const onVerifiedUsage = vi.fn();
    const res = await openRouterAgentStep(baseOptions({ onVerifiedUsage }));
    expect(onVerifiedUsage).toHaveBeenCalledWith(
      expect.objectContaining({ reasoningTokens: 20 }),
    );
    expect(res.receipt.reasoningTokens).toBe(20);
  });

  it("omits reasoningTokens entirely when absent (no synthesized zero)", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(okResponse()));
    const onVerifiedUsage = vi.fn();
    const res = await openRouterAgentStep(baseOptions({ onVerifiedUsage }));
    expect(onVerifiedUsage).toHaveBeenCalledTimes(1);
    const arg = onVerifiedUsage.mock.calls[0][0];
    expect(arg).not.toHaveProperty("reasoningTokens");
    expect(res.receipt).not.toHaveProperty("reasoningTokens");
  });

  it("keeps cached behavior unchanged alongside reasoningTokens", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(
        okResponse({
          usage: usage({
            prompt_tokens_details: { cached_tokens: 40 },
            completion_tokens_details: { reasoning_tokens: 3 },
          }),
        }),
      ),
    );
    const onVerifiedUsage = vi.fn();
    const res = await openRouterAgentStep(baseOptions({ onVerifiedUsage }));
    expect(onVerifiedUsage).toHaveBeenCalledWith(
      expect.objectContaining({ cached: 40, reasoningTokens: 3 }),
    );
    expect(res.receipt.cached).toBe(40);
    expect(res.receipt.reasoningTokens).toBe(3);
  });

  it.each([
    ["greater than output", 999],
    ["negative", -1],
    ["non-integer", 1.5],
  ])("rejects reasoning_tokens %s as invalid usage", async (_label, value) => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(reasoningUsage(value)));
    const onVerifiedUsage = vi.fn();
    await expect(openRouterAgentStep(baseOptions({ onVerifiedUsage }))).rejects.toThrow(
      "invalid usage",
    );
    expect(onVerifiedUsage).not.toHaveBeenCalled();
  });
});
