const API_URL = "https://openrouter.ai/api/v1";
const MODEL_ID = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;
const PROVIDER_SLUG = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i;

export interface OpenRouterModel {
  id: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  tools: boolean;
}

export interface OpenRouterRequest {
  key: string;
  model: string;
  prompt: string;
  maxTokens: number;
  maxInputUsdPerMillion: number;
  maxOutputUsdPerMillion: number;
  provider?: string;
  effort?: "none" | "low" | "medium" | "high";
  onIncomplete?: (metrics: Omit<OpenRouterCompletion, "answer">) => void;
}

export interface OpenRouterCompletion {
  answer: string;
  provider: string;
  model: string;
  input: number;
  output: number;
  total: number;
  cost: number;
  cached?: number;
  reasoning?: number;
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

function pricePerMillion(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
    return undefined;
  }
  const price = Number(value) * 1_000_000;
  return nonnegativeNumber(price) ? price : undefined;
}

async function request(path: "/models" | "/chat/completions", options?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(path === "/models" ? 15_000 : 120_000),
    });
  } catch {
    throw new Error("OpenRouter request failed or timed out.");
  }
  if (!response.ok) {
    throw new Error(`OpenRouter returned HTTP ${response.status}.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("OpenRouter response could not be read as JSON.");
  }
}

export async function listModels(): Promise<OpenRouterModel[]> {
  const data = record(await request("/models"))?.data;
  if (!Array.isArray(data)) throw new Error("OpenRouter returned an invalid model catalog.");

  const models: OpenRouterModel[] = [];
  for (const item of data) {
    const model = record(item);
    if (typeof model?.id !== "string" || !MODEL_ID.test(model.id)) continue;
    const pricing = record(model.pricing);
    const inputUsdPerMillion = pricePerMillion(pricing?.prompt);
    const outputUsdPerMillion = pricePerMillion(pricing?.completion);
    if (inputUsdPerMillion === undefined || outputUsdPerMillion === undefined) continue;
    models.push({
      id: model.id,
      inputUsdPerMillion,
      outputUsdPerMillion,
      tools: Array.isArray(model.supported_parameters) && model.supported_parameters.includes("tools"),
    });
  }
  return models;
}

export async function complete(options: OpenRouterRequest): Promise<OpenRouterCompletion> {
  const { key, model, prompt, maxTokens, maxInputUsdPerMillion, maxOutputUsdPerMillion, provider } = options;
  if (!key || /\s/.test(key)) throw new Error("A valid OpenRouter API key is required.");
  if (
    !MODEL_ID.test(model) || !prompt.trim() || !tokenCount(maxTokens) || maxTokens === 0 ||
    !nonnegativeNumber(maxInputUsdPerMillion) || !nonnegativeNumber(maxOutputUsdPerMillion) ||
    (provider !== undefined && !PROVIDER_SLUG.test(provider))
  ) {
    throw new Error("Invalid OpenRouter completion options.");
  }

  const response = record(await request("/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      max_tokens: maxTokens,
      ...(options.effort ? { reasoning: { effort: options.effort } } : {}),
      stream: false,
      usage: { include: true },
      provider: {
        allow_fallbacks: false,
        require_parameters: true,
        max_price: { prompt: maxInputUsdPerMillion, completion: maxOutputUsdPerMillion },
        ...(provider === undefined ? {} : { only: [provider] }),
      },
    }),
  }));

  if (!response || response.error != null || response.model !== model) {
    throw new Error("OpenRouter did not return a successful completion for the requested model.");
  }
  const choice = Array.isArray(response.choices) ? record(response.choices[0]) : undefined;
  const answer = record(choice?.message)?.content;
  if (typeof response.provider !== "string" || !response.provider.trim()) {
    throw new Error("OpenRouter did not return a provider.");
  }
  const usage = record(response.usage);
  const input = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  const total = usage?.total_tokens;
  const cost = usage?.cost;
  if (
    !tokenCount(input) || !tokenCount(output) || !tokenCount(total) ||
    input + output !== total || !nonnegativeNumber(cost)
  ) {
    throw new Error("OpenRouter did not return consistent token counts and cost.");
  }

  const cached = record(usage?.prompt_tokens_details)?.cached_tokens;
  const reasoning = record(usage?.completion_tokens_details)?.reasoning_tokens;
  if ((cached != null && (!tokenCount(cached) || cached > input)) ||
      (reasoning != null && (!tokenCount(reasoning) || reasoning > output))) {
    throw new Error("OpenRouter returned inconsistent token details.");
  }

  const metrics = {
    provider: response.provider, model, input, output, total, cost,
    ...(cached == null ? {} : { cached }),
    ...(reasoning == null ? {} : { reasoning }),
  };
  if (typeof answer !== "string" || !answer.trim() || choice?.error != null ||
      choice?.finish_reason === "error" || choice?.finish_reason === "length") {
    options.onIncomplete?.(metrics);
    throw new Error("OpenRouter did not return a complete answer.");
  }
  return { answer, ...metrics };
}
