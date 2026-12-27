import { isSupportedNodeVersion } from "../dist/node-support.js";
import { isPricingProfile, upsertPricingProfile } from "../dist/pricing.js";

const pricingRequirements = String.raw`A valid profile is a non-null object with string id and version each matching the JavaScript regex /^[a-z0-9][a-z0-9._-]{0,63}$/. Its provider must be "claude", "codex", "grok", or "kimi", and its currency must be "USD". Its label must be a string of 1–80 UTF-16 code units without any characters matched by /[\u0000-\u001f\u007f]/. It has a truthy rates value with inputUsdPerMillion, cachedInputUsdPerMillion, cacheCreationUsdPerMillion, and outputUsdPerMillion properties, each a finite number between 0 and 1,000,000 inclusive. reasoningUsdPerMillion may be absent or undefined, and otherwise has the same numeric requirements. Extra properties are allowed on both the profile and its rates.`;

const compactPricingRequirements = String.raw`Non-null object, string id and version each matching /^[a-z0-9][a-z0-9._-]{0,63}$/, provider claude/codex/grok/kimi, currency USD, string label of 1–80 UTF-16 code units excluding /[\u0000-\u001f\u007f]/. Truthy rates with inputUsdPerMillion, cachedInputUsdPerMillion, cacheCreationUsdPerMillion and outputUsdPerMillion each a finite number in [0, 1000000]. reasoningUsdPerMillion is undefined or satisfies the same range and type. Allow extra properties.`;

const versions = [
  "v22.13.0", "v22.12.99", "22.13", "22.999.0", "v23.3.9", "v23.4.0",
  "23.04", "v24.0.0-nightly", "24.-1.0", "99.0", "21.99.99",
  "24", "24.", "22..0", "v24.bad.0", "v24.Infinity", "24.125e-3",
  "24.1e3", "0x18.0", " 24 . 0 .ignored", "v22.0xd.bad", "22.13-rc",
  "22.13.abc", "V24.0", "vv24.0", "", "latest",
];

const baseRates = {
  inputUsdPerMillion: 1.25,
  cachedInputUsdPerMillion: 0,
  cacheCreationUsdPerMillion: 3,
  outputUsdPerMillion: 8,
};

function profile(overrides = {}) {
  return {
    id: "standard",
    provider: "codex",
    version: "v1",
    label: "Standard",
    currency: "USD",
    rates: { ...baseRates },
    ...overrides,
  };
}

const ratesWithoutCachedInput = { ...baseRates };
delete ratesWithoutCachedInput.cachedInputUsdPerMillion;
const profileValues = [
  null, false, 42, "standard", [], {},
  profile(),
  profile({ id: "a" }),
  profile({ id: "a-._9", version: "1.0_test-rc" }),
  profile({ id: "a".repeat(64), version: "0".repeat(64) }),
  profile({ id: "a".repeat(65) }),
  profile({ id: "_standard" }),
  profile({ id: "Standard" }),
  profile({ id: "standard/new" }),
  profile({ version: "0".repeat(65) }),
  profile({ version: "V1" }),
  profile({ version: "" }),
  profile({ version: 1 }),
  profile({ provider: "claude" }),
  profile({ provider: "grok" }),
  profile({ provider: "kimi" }),
  profile({ provider: "Codex" }),
  profile({ provider: "openai" }),
  profile({ label: " " }),
  profile({ label: "" }),
  profile({ label: "linha\nnova" }),
  profile({ label: "rótulo\u007f" }),
  profile({ label: "🌻".repeat(40) }),
  profile({ label: "🌻".repeat(41) }),
  profile({ currency: "usd" }),
  profile({ rates: null }),
  profile({ rates: [] }),
  profile({ rates: ratesWithoutCachedInput }),
  profile({ rates: { ...baseRates, inputUsdPerMillion: -0.01 } }),
  profile({ rates: { ...baseRates, cacheCreationUsdPerMillion: "3" } }),
  profile({ rates: { ...baseRates, cachedInputUsdPerMillion: false } }),
  profile({ rates: { ...baseRates, outputUsdPerMillion: 1_000_000 } }),
  profile({ rates: { ...baseRates, outputUsdPerMillion: 1_000_000.01 } }),
  profile({ rates: { ...baseRates, reasoningUsdPerMillion: null } }),
  profile({ rates: { ...baseRates, reasoningUsdPerMillion: 0 } }),
  profile({ rates: { ...baseRates, reasoningUsdPerMillion: 1_000_000.01 } }),
  profile({ notes: ["regional"], rates: { ...baseRates, extra: 25 } }),
];

const standard = profile();
const revised = profile({ version: "v2", label: "Standard revised" });
const custom = profile({ id: "custom", label: "Custom" });
const claude = profile({ provider: "claude", label: "Claude Standard" });
const grok = profile({ provider: "grok", label: "Grok Standard" });
const kimi = profile({ provider: "kimi", label: "Kimi Standard" });

function config(pricingProfiles, overrides = {}) {
  return { version: 2, defaultMode: "balanced", activePricing: {}, pricingProfiles, ...overrides };
}

const upserts = [
  [config([]), standard],
  [config([custom]), standard],
  [config([standard]), revised],
  [config([standard]), standard],
  [config([standard, custom]), revised],
  [config([custom, standard]), revised],
  [config([claude, standard, custom]), revised],
  [config([claude, custom]), standard],
  [config([standard, claude]), claude],
  [config([standard, claude, standard, custom, standard]), revised],
  [config([custom, standard, custom]), revised],
  [config([claude, kimi, grok, standard]), profile({ provider: "grok", version: "v3" })],
  [config([standard], { activePricing: { codex: "standard", claude: "legacy" } }), revised],
  [config([standard], { activePricing: { codex: "standard" } }), custom],
  [config([], { defaultMode: "off", notes: { tags: ["fixture"] } }), kimi],
  [config([custom], { defaultMode: "observe" }), profile({
    id: "regional.2",
    rates: { ...baseRates, reasoningUsdPerMillion: 0, additionalData: { values: [20] } },
    rawLabels: [{ locale: "en", name: "Standard" }],
  })],
];

function referenceCases(reference, inputs) {
  return inputs.map((args) => ({ args, expected: reference(...args) }));
}

export const tasks = [
  {
    name: "isSupportedNodeVersion",
    signature: "function isSupportedNodeVersion(version)",
    spec: "Accept an optional single lowercase v at the very start. After it, require major and minor to be nonempty runs of ASCII decimal digits separated by one dot, where minor is followed by the end of the string or a dot. Leading zeros are allowed and values are read as decimal numbers. Ignore everything after the dot that follows minor. Return true for major 22 with minor at least 13, major 23 with minor at least 4, or major 24 and above with any integer minor. Return false in every other case.",
    compact: "Accept optional leading lowercase v, then nonempty ASCII decimal digit major and minor separated by a dot, with minor ending at end or a dot. Leading zeros allowed. Ignore text after that dot. True for 22 with minor >=13, 23 with minor >=4, or major >=24. Otherwise false.",
    cases: referenceCases(isSupportedNodeVersion, versions.map((version) => [version])),
  },
  {
    name: "isPricingProfile",
    signature: "function isPricingProfile(value)",
    spec: `Return a boolean indicating whether the input is a valid TokenPilot pricing profile. ${pricingRequirements} Leave the input unchanged.`,
    compact: `Return whether the profile is valid. ${compactPricingRequirements} Do not mutate input.`,
    cases: referenceCases(isPricingProfile, profileValues.map((value) => [value])),
  },
  {
    name: "upsertPricingProfile",
    signature: "function upsertPricingProfile(config, profile)",
    spec: `Validate the incoming profile before updating the config. ${pricingRequirements} On invalid input throw an Error with the message "Invalid pricing profile". The config has a pricingProfiles array. Return a shallow copy of the config, replacing that array with a new array that leaves out every entry with both the same provider and id as the incoming profile. Keep other entries in their original order and by reference. Append a deep clone of the incoming profile, including any extra properties. Preserve other config properties, including activePricing. Leave both inputs unchanged.`,
    compact: `Validate the profile. ${compactPricingRequirements} Throw Error("Invalid pricing profile") on failure. Shallow-copy config and replace pricingProfiles with a new array that omits all entries matching both provider and id, keeps other entries by reference and in order, and appends a deep clone of profile. Leave both inputs and activePricing unchanged.`,
    cases: [...referenceCases(upsertPricingProfile, upserts),
      ...[null, {}, profile({currency:"EUR"})].map(value=>({args:[upserts[0][0],value],throws:"Invalid pricing profile"}))],
  },
];
