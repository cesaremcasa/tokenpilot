export const independentPricingTask = {
  name: "isPricingProfile",
  cases: [
    { args: [p()], expected: true },
    { args: [p({ id: "a", version: "0", rates: rates({ inputUsdPerMillion: 0, cachedInputUsdPerMillion: 0, cacheCreationUsdPerMillion: 0, outputUsdPerMillion: 0 }) })], expected: true },
    { args: [p({ id: "a".repeat(64) })], expected: true },
    { args: [p({ id: "a".repeat(65) })], expected: false },
    { args: [null], expected: false },
    { args: [p({ id: "Abc" })], expected: false },
    { args: [p({ version: "1.0.0-beta_2" })], expected: true },
    { args: [p({ version: "" })], expected: false },
    { args: [p({ provider: "grok" })], expected: true },
    { args: [p({ currency: "EUR" })], expected: false },
    { args: [p({ label: "x".repeat(80) })], expected: true },
    { args: [p({ label: "x".repeat(81) })], expected: false },
    { args: [p({ label: "\u0007bell" })], expected: false },
    { args: [p({ label: "x\u007F" })], expected: false },
    { args: [p({ label: "价格 🚀" })], expected: true },
    { args: [p({ rates: rates({ inputUsdPerMillion: -1 }) })], expected: false },
    { args: [p({ rates: rates({ outputUsdPerMillion: 1000000 }) })], expected: true },
    { args: [p({ rates: rates({ outputUsdPerMillion: 1000001 }) })], expected: false },
    { args: [p({ rates: omit(rates(), "cachedInputUsdPerMillion") })], expected: false },
    { args: [p({ rates: rates({ reasoningUsdPerMillion: "abc" }) })], expected: false }
  ]
};

function rates(o = {}) {
  return { inputUsdPerMillion: 1, cachedInputUsdPerMillion: 0.5, cacheCreationUsdPerMillion: 1.25, outputUsdPerMillion: 5, ...o };
}

function p(o = {}) {
  return { id: "p1", version: "1.0.0", provider: "claude", currency: "USD", label: "Default", rates: rates(), ...o };
}

function omit(o, k) {
  const c = { ...o };
  delete c[k];
  return c;
}