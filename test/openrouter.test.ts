import { afterEach, describe, expect, it, vi } from "vitest";
import { complete, listModels } from "../src/openrouter.js";

const options = {
  key: "fixture-key",
  model: "example/model:free",
  prompt: "fixture prompt",
  maxTokens: 100,
  maxInputUsdPerMillion: 0.25,
  maxOutputUsdPerMillion: 1,
};

const usage = {
  prompt_tokens: 20,
  completion_tokens: 10,
  total_tokens: 30,
  cost: 0.000015,
};

const result = {
  model: options.model,
  provider: "Example Provider",
  choices: [{ message: { content: "fixture answer" }, finish_reason: "stop" }],
  usage,
};

function stubResponse(response: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(Response.json(response, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("OpenRouter API", () => {
  it("discovers models without credentials and converts USD per token to USD per million", async () => {
    const fetchMock = stubResponse({
      data: [
        { id: "example/model", pricing: { prompt: "0.00000025", completion: "1e-6" }, supported_parameters: ["tools"] },
        { id: "example/free:free", pricing: { prompt: "0", completion: "0" } },
        { id: "example/missing-price", pricing: { prompt: "0" } },
        { id: "example/invalid-price", pricing: { prompt: "", completion: "0" } },
      ],
    });

    await expect(listModels()).resolves.toEqual([
      { id: "example/model", inputUsdPerMillion: 0.25, outputUsdPerMillion: 1, tools: true },
      { id: "example/free:free", inputUsdPerMillion: 0, outputUsdPerMillion: 0, tools: false },
    ]);
    expect(fetchMock).toHaveBeenCalledWith("https://openrouter.ai/api/v1/models", {
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  it("sends nonstreaming chat with price caps and an optional provider allowlist", async () => {
    const fetchMock = stubResponse(result);
    await expect(complete({ ...options, provider: "example/fp8" })).resolves.toEqual({
      answer: "fixture answer",
      model: options.model,
      provider: "Example Provider",
      input: 20,
      output: 10,
      total: 30,
      cost: 0.000015,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init).toMatchObject({
      method: "POST",
      headers: { Authorization: "Bearer fixture-key", "Content-Type": "application/json" },
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
    expect(JSON.parse(init.body)).toEqual({
      model: options.model,
      messages: [{ role: "user", content: "fixture prompt" }],
      max_tokens: 100,
      stream: false,
      usage: { include: true },
      provider: {
        allow_fallbacks: false,
        require_parameters: true,
        max_price: { prompt: 0.25, completion: 1 },
        only: ["example/fp8"],
      },
    });
  });

  it.each(["low", "medium"] as const)("requests explicit %s reasoning only in a configured trial", async effort => {
    const mock = stubResponse(result);
    await complete({ ...options, effort });
    expect(JSON.parse(mock.mock.calls[0][1].body).reasoning).toEqual({ effort });
  });

  it("retains verified usage alone when the response hits the token limit", async () => {
    const onIncomplete = vi.fn();
    stubResponse({ ...result, choices: [{ finish_reason: "length", message: { content: "partial" } }] });
    await expect(complete({ ...options, onIncomplete })).rejects.toThrow("complete answer");
    expect(onIncomplete).toHaveBeenCalledWith({
      provider: result.provider, model: result.model, input: 20, output: 10, total: 30, cost: usage.cost
    });
  });

  it("preserves observed zero cache hits and reasoning tokens without counting cache writes", async () => {
    const fetchMock = stubResponse({
      ...result,
      usage: {
        ...usage,
        cost: 0,
        prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 4 },
        completion_tokens_details: { reasoning_tokens: 5 },
      },
    });
    await expect(complete(options)).resolves.toMatchObject({ cached: 0, reasoning: 5, cost: 0 });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).provider).not.toHaveProperty("only");
  });

  it.each([
    { ...result, model: "example/other" },
    { ...result, usage: { ...usage, cost: undefined } },
    { ...result, usage: { ...usage, prompt_tokens: "20" } },
    { ...result, usage: { ...usage, total_tokens: 40 } },
    { ...result, usage: { ...usage, prompt_tokens_details: { cached_tokens: 21 } } },
  ])("rejects a mismatched completion or unverifiable usage", async (response) => {
    stubResponse(response);
    await expect(complete(options)).rejects.toThrow("OpenRouter");
  });

  it("keeps provider and transport errors out of diagnostics", async () => {
    stubResponse({ error: { message: "fixture-key and fixture prompt" } }, 402);
    await expect(complete(options)).rejects.toThrow(/^OpenRouter returned HTTP 402\.$/);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fixture-key")));
    await expect(complete(options)).rejects.toThrow(/^OpenRouter request failed or timed out\.$/);
  });

  it("rejects invalid options before making a request", async () => {
    const fetchMock = stubResponse(result);
    await expect(complete({ ...options, model: "model-without-author" })).rejects.toThrow("Invalid OpenRouter");
    await expect(complete({ ...options, maxInputUsdPerMillion: -1 })).rejects.toThrow("Invalid OpenRouter");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
