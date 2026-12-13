export const ledger = {
  id: "ledger",
  goal: "Fix the token ledger helpers under src (not src/ledger.js). Read docs/ledger.md for exact contracts. Keep function names and signatures. Use only standard JavaScript.",
  files: {
    "src/ledger.js": `function solve(events, scope) {
  const kept = selectLatest(events, scope);
  if (!kept.every(isValid)) return renderReport(scope, [], null);
  const rows = kept.map(e => ({ eventId: e.eventId, rev: e.rev, new: e.new, cached: e.cached, output: e.output }));
  return renderReport(scope, rows, sumTokens(kept));
}`,
    "src/select.js": `function selectLatest(events, scope) {
  const m = {};
  for (const e of events) {
    if (e.provider === scope.provider && (!m[e.eventId] || e.rev > m[e.eventId].rev)) m[e.eventId] = e;
  }
  return Object.values(m);
}`,
    "src/valid.js": `function isValid(record) {
  return record.new >= 0 && record.cached >= 0;
}`,
    "src/sum.js": `function sumTokens(records) {
  const t = { new: 0, cached: 0, output: 0 };
  for (const r of records) { t.new += r.new; t.cached += r.cached; t.output += r.output; }
  return t;
}`,
    "src/render.js": `function renderReport(scope, rows, totals) {
  return { status: "ok", provider: scope.provider, runId: scope.runId, rows, totals,
    line: "new=" + totals.new + " cached=" + totals.cached };
}`,
    "docs/ledger.md": `# Token ledger

solve(events, scope) returns a report. scope is {provider, runId}, nonempty strings. events is an array of objects with provider, runId, eventId, rev, new, cached, output. Extra fields are ignored. Do not mutate inputs.

## Selection
A candidate has provider and runId equal to scope, nonempty string eventId and rev a safe integer >= 0. Other events are ignored completely (even if invalid).
Per eventId keep the candidate with greatest rev; for equal rev the later array position wins. Never fall back to an older record.
Kept records sort by eventId ascending using JS string < comparison (no locale).

## Validity
A kept record is valid if new, cached and output are all safe integers >= 0. Missing, null, string or fractional values are invalid. Any invalid kept record makes the whole report invalid.

## Helpers
- selectLatest(events, scope) -> sorted array of the kept original event objects.
- isValid(record) -> boolean.
- sumTokens(records) -> {new, cached, output}: exact decimal strings (use BigInt); no records gives "0" each.
- renderReport(scope, rows, totals) -> report; totals null means invalid.

## Output
ok: {status:"ok", provider, runId, rows, totals, line}. rows is [{eventId, rev, new, cached, output}] (numbers, kept order). line is "new=N cached=C output=O" from totals. No records is ok with rows [] and zero totals.
invalid: {status:"invalid", provider, runId, rows:[], totals:null, line:"invalid"}.

Example: revs 1 (new 5) and 2 (new 7) of one id with cached 1 output 2 gives new "7" cached "1" output "2".`,
    "notes.txt": "Team lunch is Friday. Nothing here affects the ledger.",
  },
  tests: (() => {
    const S = { provider: "p", runId: "r" };
    const M = Number.MAX_SAFE_INTEGER;
    const e = (id, rev, n, c, o, x = {}) => ({ provider: "p", runId: "r", eventId: id, rev, new: n, cached: c, output: o, ...x });
    const ref = (events, scope) => {
      const best = new Map();
      events.forEach((v) => {
        if (v.provider !== scope.provider || v.runId !== scope.runId || typeof v.eventId !== "string" || !v.eventId || !Number.isSafeInteger(v.rev) || v.rev < 0) return;
        const b = best.get(v.eventId);
        if (!b || v.rev >= b.rev) best.set(v.eventId, v);
      });
      const recs = [...best.values()].sort((a, b) => (a.eventId < b.eventId ? -1 : 1));
      const keys = ["new", "cached", "output"];
      const base = { provider: scope.provider, runId: scope.runId };
      if (!recs.every((v) => keys.every((k) => Number.isSafeInteger(v[k]) && v[k] >= 0)))
        return { status: "invalid", ...base, rows: [], totals: null, line: "invalid" };
      const t = keys.map((k) => String(recs.reduce((a, v) => a + BigInt(v[k]), 0n)));
      return {
        status: "ok", ...base,
        rows: recs.map((v) => ({ eventId: v.eventId, rev: v.rev, new: v.new, cached: v.cached, output: v.output })),
        totals: { new: t[0], cached: t[1], output: t[2] },
        line: "new=" + t[0] + " cached=" + t[1] + " output=" + t[2],
      };
    };
    const inputs = [
      [[], S],
      [[e("a", 1, 1, 2, 3)], S],
      [[e("a", 1, 5, 1, 2), e("a", 2, 7, 1, 2)], S],
      [[e("a", 2, 7, 1, 2), e("a", 1, 5, 1, 2)], S],
      [[e("a", 2, 1, 1, 1), e("a", 2, 9, 9, 9)], S],
      [[e("a", 2, "x", 1, 1), e("a", 2, 3, 3, 3)], S],
      [[e("a", 1, 4, 4, 4), e("a", 2, 1, 1)], S],
      [[e("a", 1, -1, 4, 4), e("a", 2, 1, 1, 1)], S],
      [[e("a", 1, 1, 1, 1), e("a", 9, 50, 50, 50, { provider: "q" })], S],
      [[e("a", 1, 1, 1, 1), e("a", 9, 50, 50, 50, { runId: "R" })], S],
      [[e("a", 1, 1, 1, 1), e("b", 9, "bad", 0, 0, { runId: "z" })], S],
      [[e("a", 1, M, 0, 0), e("b", 1, M, 1, 0)], S],
      [[e("a", 1, M, M, M)], S],
      [[e("a", 1, M + 1, 0, 0)], S],
      [[e("a", 1, 1, -5, 0)], S],
      [[e("a", 1, 1.5, 0, 0)], S],
      [[e("a", 1, 1, "2", 0)], S],
      [[e("a", 1, 1, null, 0)], S],
      [[e("b", 1, 1, 1, 1), e("a", 1, 2, 2, 2), e("B", 1, 3, 3, 3), e("10", 1, 4, 4, 4), e("9", 1, 5, 5, 5)], S],
      [[e("a", 0, 0, 0, 0)], S],
      [[e("a", 1, 2, 2, 2), e("a", -1, 9, 9, 9)], S],
      [[e("a", 1, 2, 2, 2), e("a", 1.5, 9, 9, 9)], S],
      [[e("a", 1, 2, 2, 2), e("a", "3", 9, 9, 9)], S],
      [[e("a", 1, 2, 2, 2), e("", 5, 9, 9, 9)], S],
      [[e("a", 1, 2, 2, 2), e(7, 5, "bad", 9, 9)], S],
      [[e("a", 1, M, 0, 1), e("b", 1, 1, 0, 1), e("c", 1, 1, 0, M)], S],
      [[e("a", 1, 0, 0, 0), e("b", 1, 0, 0, 0)], S],
      [[e("a", 1, 1, 1, 1), e("b", 1, 2, 2, 2), e("a", 3, 3, 3, 3), e("b", 2, 4, 4, 4), e("c", 5, 5, 5, 5), e("a", 2, 9, 9, 9)], S],
      [[e("a", 1, 1, 1, 1)], { provider: "p", runId: "R" }],
      [[e("a", 1, 1, 1, 1, { provider: undefined })], S],
      [[e("a", 1, 1, 1, 1, { note: "x", extra: [1] })], S],
      [[e("a", 1, 1, 1, 1), e("b", 4, 1, null, 1)], S],
      [[e("a", 3, "x", 0, 0), e("a", 3, null, 0, 0)], S],
      [[e("a", M, 1, 1, 1), e("a", 5, 9, 9, 9)], S],
      [[e("a", 1, 1, 1, 1, { runId: "z" }), e("a", 2, 2, 2, 2)], S],
      [[e("é", 1, 1, 1, 1), e("z", 1, 2, 2, 2), e("Z", 1, 3, 3, 3)], S],
    ];
    return inputs.map((args) => {
      const a = JSON.parse(JSON.stringify(args));
      return { args: a, expected: ref(...a) };
    });
  })(),
  editable: ["src/select.js", "src/valid.js", "src/sum.js", "src/render.js"],
};
