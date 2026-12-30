import type { Provider } from "./types.js";
import { codexModelFromArgs } from "./optimization.js";

const SAFE_IDENTITY = /^[A-Za-z0-9._:+/-]{1,128}$/;

export interface ComparisonIdentity {
  model?: string;
  reasoningEffort?: string;
}

function safeIdentity(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return SAFE_IDENTITY.test(trimmed) ? trimmed : undefined;
}

function optionValue(args: readonly string[], flags: readonly string[]): string | undefined {
  const values: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === "--") break;
    for (const flag of flags) {
      if (token === flag && args[index + 1] !== undefined && !args[index + 1].startsWith("-")) {
        values.push(args[index + 1]);
        index += 1;
      } else if (token.startsWith(`${flag}=`)) {
        values.push(token.slice(flag.length + 1));
      }
    }
  }
  const unique = [...new Set(values.map((value) => safeIdentity(value)).filter((value): value is string => Boolean(value)))];
  return unique.length === 1 ? unique[0] : undefined;
}

function codexReasoningEffort(args: readonly string[]): string | undefined {
  const values: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === "--") break;
    let raw: string | undefined;
    if ((token === "--config" || token === "-c") && args[index + 1] !== undefined) {
      raw = args[index + 1];
      index += 1;
    } else if (token.startsWith("--config=")) {
      raw = token.slice("--config=".length);
    } else if (token.startsWith("-c=")) {
      raw = token.slice("-c=".length);
    }
    if (!raw) continue;
    const match = /^\s*model_reasoning_effort\s*=\s*"?([A-Za-z0-9._:+-]+)"?\s*$/.exec(raw);
    if (match) values.push(match[1]);
  }
  const unique = [...new Set(values.map((value) => safeIdentity(value)).filter((value): value is string => Boolean(value)))];
  return unique.length === 1 ? unique[0] : undefined;
}

/**
 * Records only explicit, content-free launch identities used later as
 * comparison keys. Missing or ambiguous selectors stay absent.
 */
export function comparisonIdentity(provider: Provider, args: readonly string[]): ComparisonIdentity {
  if (provider === "codex") {
    return {
      model: safeIdentity(codexModelFromArgs(args)),
      reasoningEffort: codexReasoningEffort(args)
    };
  }
  if (provider === "claude") {
    return {
      model: optionValue(args, ["--model"]),
      reasoningEffort: optionValue(args, ["--effort"])
    };
  }
  if (provider === "grok") {
    return {
      model: optionValue(args, ["--model"]),
      reasoningEffort: optionValue(args, ["--effort", "--reasoning-effort"])
    };
  }
  return {};
}
