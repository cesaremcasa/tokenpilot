import vm from "node:vm";
import { isDeepStrictEqual } from "node:util";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function extractSource(answer) {
  return String(answer ?? "").trim().replace(/^\s*```(?:js|javascript)?\s*/i, "").replace(/```\s*$/, "");
}

export function verifyCodingAnswer(answer, task) {
  const source = extractSource(answer);
  if (!source) return { solved: false, failures: ["empty-answer"] };
  const context = vm.createContext({ console: { log() {}, error() {} } });
  try {
    vm.runInContext(`${source}\n;`, context, { timeout: 750 });
  } catch {
    return { solved: false, failures: ["unloadable-answer"] };
  }
  const fn = context[task.name];
  if (typeof fn !== "function") return { solved: false, failures: ["missing-function"] };
  const failures = [];
  for (const [index, fixture] of task.cases.entries()) {
    try {
      const actual = fn(...clone(fixture.args));
      const hosted = actual === undefined ? undefined : JSON.parse(JSON.stringify(actual));
      if (!isDeepStrictEqual(hosted, fixture.expected)) failures.push(`${task.name}#${index}`);
    } catch {
      failures.push(`${task.name}#${index}`);
    }
  }
  return { solved: failures.length === 0, failures };
}
