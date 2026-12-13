const mediumFiles = {
  "src/session-cache.js": `function solve(session) {
  const totalInput = session.input + session.output;
  if (!totalInput) return null;
  const reuse = Math.round(100 * (session.cached + session.created) / totalInput);
  return { reuse, uncached: 100 - reuse };
}`,
  "docs/measurement.md": `# TokenPilot session cache report

The report describes cache reuse for the recorded session. This is a share of verified input tokens and is separate from a paired-task token reduction.

Input is a JSON object with counters named input, cached, created and output. Input includes cache reads and cache writes. Only input and cached are required for this report. They must be JavaScript safe integers with input > 0 and 0 <= cached <= input. A missing or invalid required counter, a null value or a non-object session returns null. Do not coerce strings or use optional counters to fill gaps.

Return an object with integer fields reuse and uncached. Reuse is the JavaScript Math.round of 100 * cached / input. Uncached is 100 minus the rounded reuse. Cache creation and output have no effect on either percentage.`,
};

function mediumReference(session) {
  const { input, cached } = session ?? {};
  const valid =
    [input, cached].every(Number.isSafeInteger) &&
    input > 0 &&
    cached >= 0 &&
    input >= cached;
  if (!valid) return null;
  const percentage = Math.round((100 * cached) / input);
  return { reuse: percentage, uncached: 100 - percentage };
}

const mediumInputs = [
  { input: 100, cached: 25, created: 10, output: 400 },
  { input: 100, cached: 0, created: 100 },
  { input: 7, cached: 7, output: 9999 },
  { input: 8, cached: 3, created: 2 },
  { input: 8, cached: 1 },
  { input: 200, cached: 199 },
  { input: 0, cached: 0, output: 18 },
  { input: -8, cached: 0 },
  { input: 10, cached: -1 },
  { input: 10, cached: 11 },
  { input: 1.25, cached: 1 },
  { input: 10, cached: 1.25 },
  { input: "100", cached: 20 },
  { input: 100, cached: "20" },
  { input: 10, created: 5 },
  { cached: 5, output: 10 },
  { input: Number.MAX_SAFE_INTEGER, cached: Number.MAX_SAFE_INTEGER },
  { input: Number.MAX_SAFE_INTEGER + 1, cached: 5 },
  { input: 20, cached: null },
  { input: 20, cached: 5, created: "ignored", output: null },
  null,
  [],
];

const agenticFiles = {
  "src/dashboard.js": `function solve(events, scope) {
  return renderDashboard(scope, createCacheSummary(selectRunEvents(events, scope)));
}`,
  "src/select-run.js": `function selectRunEvents(events, scope) {
  const all = events.filter(event => event.provider === scope.provider);
  const runId = scope.runId || all[0]?.runId;
  return { runId, events: all.filter(event => event.runId === runId) };
}`,
  "src/cache-summary.js": `function createCacheSummary(selection) {
  const input = selection.events.reduce((sum, event) => sum + (event.input || 0), 0);
  const reused = selection.events.reduce((sum, event) => sum + (event.cached || 0) + (event.created || 0), 0);
  return {
    runId: selection.runId,
    reuse: input ? Math.round(100 * reused / input) : 0
  };
}`,
  "src/render-dashboard.js": `function renderDashboard(scope, summary) {
  return {
    provider: scope.provider,
    runId: summary.runId || null,
    status: "verified",
    headline: "Cache reuse: " + summary.reuse + "% · Uncached input: " + (100 - summary.reuse) + "%"
  };
}`,
  "docs/measurement.md": `# TokenPilot dashboard contract

tokenpilot shows verified input-cache reuse for a single provider run. It counts only input-cache reads and excludes output tokens and cache creation. It must never use an older measurement to fill a gap in the selected run. This exercise uses synthetic provider events.

## Input and selection

solve(events, scope) receives an array of JSON event objects and a scope object. The event metadata provider, runId and eventId are nonempty strings. seq is a nonnegative safe integer comparable across events. An event's numeric input and cached counters may be missing or invalid. scope.provider is a nonempty string. scope.runId is optional and, if present, is a nonempty string.

selectRunEvents(events, scope) returns { runId, events }. Discard events from other providers. With an explicit runId, select that run even if it has no events. Otherwise select the run of the event with greatest seq among the scoped provider events. For equal seq pick the event appearing later in the array. If nothing matches the provider, use null for runId. Within the selected run keep only one record per eventId, picking greatest seq and then later array position. Different runs and providers may reuse eventId values. Perform selection and deduplication before inspecting counters. Do not mutate input arrays or objects.

## Verification

createCacheSummary(selection) returns { runId, reuse }. If the selected run has no events, reuse is null. Every retained event must have safe-integer input and cached, with 0 <= cached <= input. If any event fails, reuse is null. An individual event can have both counters zero. Add verified input and cached separately. Both sums must remain safe integers and total input must be positive. Otherwise reuse is null. For a verified run, reuse is Math.round(100 * total cached / total input). Never consult output or created counters, even if present.

## Rendering

renderDashboard(scope, summary) returns exactly four fields: provider from scope, runId from summary, status and headline. With a numeric reuse value, status is "verified" and headline is "Cache reuse: X% · Uncached input: Y%" with X equal to reuse and Y equal to 100 minus reuse. For null reuse, status is "unavailable" and headline is "Cache reuse unavailable". Never render raw token counts.`,
};

function agenticReference(events, scope) {
  const ranked = events
    .map((event, position) => ({ event, position }))
    .filter(({ event }) => event.provider === scope.provider)
    .sort(
      (left, right) =>
        right.event.seq - left.event.seq || right.position - left.position,
    );
  const runId = scope.runId ?? ranked[0]?.event.runId ?? null;
  const ids = new Set();
  const selected = ranked.filter(({ event }) => {
    if (event.runId !== runId || ids.has(event.eventId)) return false;
    ids.add(event.eventId);
    return true;
  });
  const counters = selected.map(({ event }) => [event.input, event.cached]);
  const totalInput = counters.reduce(
    (acc, [input]) => acc + (Number.isSafeInteger(input) ? input : 0),
    0,
  );
  const totalCached = counters.reduce(
    (acc, [, cached]) => acc + (Number.isSafeInteger(cached) ? cached : 0),
    0,
  );
  const valid =
    totalInput > 0 &&
    [totalInput, totalCached].every(Number.isSafeInteger) &&
    counters.every(
      ([input, cached]) =>
        [input, cached].every(Number.isSafeInteger) &&
        cached >= 0 &&
        input >= cached,
    );
  const report = { provider: scope.provider, runId };
  if (!valid)
    return {
      ...report,
      status: "unavailable",
      headline: "Cache reuse unavailable",
    };
  const reuse = Math.round((100 * totalCached) / totalInput);
  return {
    ...report,
    status: "verified",
    headline: `Cache reuse: ${reuse}% · Uncached input: ${100 - reuse}%`,
  };
}

function event(runId, eventId, seq, input, cached, overrides = {}) {
  return {
    provider: "codex",
    runId,
    eventId,
    seq,
    input,
    cached,
    ...overrides,
  };
}

const old = event("older", "first", 1, 100, 70);
const first = event("recent", "first", 8, 8, 1, { created: 7, output: 25 });
const second = event("recent", "second", 4, 3, 3);
const other = event("other", "first", 99, 90, 90, { provider: "claude" });
const agenticInputs = [
  [[], { provider: "codex" }],
  [[], { provider: "codex", runId: "empty" }],
  [[other], { provider: "codex" }],
  [[old, first, other, second], { provider: "codex" }],
  [[other, first, old, second], { provider: "codex", runId: "older" }],
  [[other, first, old, second], { provider: "claude" }],
  [[other, first, old, second], { provider: "grok", runId: "recent" }],
  [[first, event("recent", "first", 7, 90, 90), second], { provider: "codex" }],
  [[first, event("recent", "first", 8, 20, 0), second], { provider: "codex" }],
  [[first, event("newer", "substep", 8, 12, 12)], { provider: "codex" }],
  [[event("newer", "substep", 8, 12, 12), first], { provider: "codex" }],
  [[old, event("recent", "first", 8, 10, null)], { provider: "codex" }],
  [[first, event("recent", "second", 9, 10, 11)], { provider: "codex" }],
  [[first, event("recent", "first", 9, 8, "1"), second], { provider: "codex" }],
  [
    [event("recent", "first", 7, 8, null), first, second],
    { provider: "codex" },
  ],
  [[event("recent", "zero", 10, 0, 0), first], { provider: "codex" }],
  [[event("recent", "zero", 10, 0, 0)], { provider: "codex" }],
  [
    [event("recent", "first", 1, 100, 0, { created: 100 })],
    { provider: "codex" },
  ],
  [
    [event("recent", "first", 1, Number.MAX_SAFE_INTEGER, 1), second],
    { provider: "codex" },
  ],
  [[event("recent", "first", 1, 1, -1)], { provider: "codex" }],
  [
    [
      {
        provider: "codex",
        runId: "recent",
        eventId: "first",
        seq: 2,
        input: 40,
      },
    ],
    { provider: "codex" },
  ],
  [[first, { ...first, provider: "kimi", cached: 3 }], { provider: "kimi" }],
];

function referenceTests(reference, inputs) {
  return inputs.map((args) => ({ args, expected: reference(...args) }));
}

export const fixtures = [
  {
    id: "medium",
    goal: "Fix the TokenPilot session cache percentages in src/session-cache.js. Read docs/measurement.md for the counter contract. Keep the solve(session) entrypoint and use only standard JavaScript.",
    files: mediumFiles,
    tests: referenceTests(
      mediumReference,
      mediumInputs.map((input) => [input]),
    ),
    editable: ["src/session-cache.js"],
  },
  {
    id: "agentic",
    goal: "Fix the TokenPilot dashboard so it reports cache reuse for the correct provider run. Read docs/measurement.md and trace the pipeline from src/dashboard.js. Edit the three helpers under src while keeping their function names and argument/result contracts. Keep the dashboard entrypoint unchanged. Use only standard JavaScript.",
    files: agenticFiles,
    tests: referenceTests(agenticReference, agenticInputs),
    editable: [
      "src/select-run.js",
      "src/cache-summary.js",
      "src/render-dashboard.js",
    ],
  },
];
