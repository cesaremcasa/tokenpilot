function cases(reference, inputs) {
  return inputs.map((args) => ({ args, expected: reference(...args) }));
}

function isSupportedNodeVersion(version) {
  if (typeof version !== "string") return false;
  const match = /^v?(\d+)\.(\d+)(?:\.|$)/.exec(version);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return (major === 22 && minor >= 13) || (major === 23 && minor >= 4) || major >= 24;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function uniqueStable(values) {
  return [...new Set(values)];
}

function chunk(values, size) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

function parseQuery(query) {
  const result = {};
  for (const part of query.replace(/^\?/, "").split("&").filter(Boolean)) {
    const [rawKey, rawValue = ""] = part.split("=");
    result[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue);
  }
  return result;
}

function slugify(value) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function flatten(values) {
  return values.flatMap((value) => Array.isArray(value) ? flatten(value) : [value]);
}

function range(start, end) {
  const result = [];
  for (let value = start; value < end; value += 1) result.push(value);
  return result;
}

function invert(object) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [String(value), key]));
}

function pick(object, keys) {
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(object, key)).map((key) => [key, object[key]]));
}

function omit(object, keys) {
  const skip = new Set(keys);
  return Object.fromEntries(Object.entries(object).filter(([key]) => !skip.has(key)));
}

function groupBy(values, key) {
  const result = {};
  for (const value of values) {
    const group = String(value[key]);
    result[group] = [...(result[group] ?? []), value];
  }
  return result;
}

function zip(left, right) {
  return left.slice(0, Math.min(left.length, right.length)).map((value, index) => [value, right[index]]);
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function countBy(values) {
  const result = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}

function startsWithAny(value, prefixes) {
  return prefixes.some((prefix) => value.startsWith(prefix));
}

function padCenter(value, width) {
  if (value.length >= width) return value;
  const total = width - value.length;
  const left = Math.floor(total / 2);
  return `${" ".repeat(left)}${value}${" ".repeat(total - left)}`;
}

function deepEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export const tasks = [
  {
    name: "isSupportedNodeVersion",
    signature: "function isSupportedNodeVersion(version)",
    spec: "Return true for Node versions 22.13+, 23.4+, or 24+. Accept an optional leading v. Otherwise return false.",
    cases: cases(isSupportedNodeVersion, [["v22.13.0"], ["22.12.99"], ["23.4.0"], ["24.0.0"], ["latest"]])
  },
  {
    name: "clamp",
    signature: "function clamp(value, min, max)",
    spec: "Return value limited to the inclusive range min..max.",
    cases: cases(clamp, [[5, 0, 10], [-2, 0, 10], [12, 0, 10]])
  },
  {
    name: "median",
    signature: "function median(values)",
    spec: "Return the median of a non-empty numeric array. Average the two middle values when the length is even.",
    cases: cases(median, [[[3, 1, 2]], [[4, 1, 3, 2]]])
  },
  {
    name: "uniqueStable",
    signature: "function uniqueStable(values)",
    spec: "Return the input values with later duplicates removed, preserving first-seen order.",
    cases: cases(uniqueStable, [[["a", "b", "a", "c", "b"]]])
  },
  {
    name: "chunk",
    signature: "function chunk(values, size)",
    spec: "Split the array into consecutive chunks of the given size. The last chunk may be smaller.",
    cases: cases(chunk, [[[1, 2, 3, 4, 5], 2]])
  },
  {
    name: "parseQuery",
    signature: "function parseQuery(query)",
    spec: "Parse a URL query string into an object. Ignore a leading ?. Decode URI components.",
    cases: cases(parseQuery, [["?a=1&b=two"], ["x=hello%20world"]])
  },
  {
    name: "slugify",
    signature: "function slugify(value)",
    spec: "Lowercase the string, replace non-alphanumeric runs with hyphens, and trim leading or trailing hyphens.",
    cases: cases(slugify, [["Hello, World!"], ["  Token Pilot  "]])
  },
  {
    name: "flatten",
    signature: "function flatten(values)",
    spec: "Flatten a nested array of depth-unbounded arrays into a single array, preserving order.",
    cases: cases(flatten, [[[1, [2, [3, 4]], 5]]])
  },
  {
    name: "range",
    signature: "function range(start, end)",
    spec: "Return integers from start inclusive to end exclusive.",
    cases: cases(range, [[2, 5], [0, 0]])
  },
  {
    name: "invert",
    signature: "function invert(object)",
    spec: "Return a new object whose keys are the original values converted to strings and whose values are the original keys.",
    cases: cases(invert, [[{ a: 1, b: 2 }]])
  },
  {
    name: "pick",
    signature: "function pick(object, keys)",
    spec: "Return a new object containing only the requested keys that exist on the input.",
    cases: cases(pick, [[{ a: 1, b: 2, c: 3 }, ["c", "a", "z"]]])
  },
  {
    name: "omit",
    signature: "function omit(object, keys)",
    spec: "Return a new object without the listed keys.",
    cases: cases(omit, [[{ a: 1, b: 2, c: 3 }, ["b"]]])
  },
  {
    name: "groupBy",
    signature: "function groupBy(values, key)",
    spec: "Group array objects by the given key. Preserve encounter order inside each group.",
    cases: cases(groupBy, [[[{ type: "a", n: 1 }, { type: "b", n: 2 }, { type: "a", n: 3 }], "type"]])
  },
  {
    name: "zip",
    signature: "function zip(left, right)",
    spec: "Pair elements from two arrays up to the shorter length.",
    cases: cases(zip, [[[1, 2, 3], ["a", "b"]]])
  },
  {
    name: "sum",
    signature: "function sum(values)",
    spec: "Return the sum of a numeric array. An empty array sums to 0.",
    cases: cases(sum, [[[1, 2, 3]], [[]]])
  },
  {
    name: "countBy",
    signature: "function countBy(values)",
    spec: "Count occurrences of each string in the array.",
    cases: cases(countBy, [[["a", "b", "a"]]])
  },
  {
    name: "startsWithAny",
    signature: "function startsWithAny(value, prefixes)",
    spec: "Return true if the string starts with any of the given prefixes.",
    cases: cases(startsWithAny, [["tokenpilot", ["token", "pilot"]], ["cache", ["token"]]])
  },
  {
    name: "padCenter",
    signature: "function padCenter(value, width)",
    spec: "Pad a string with spaces to the given width, centering the original text. Extra space goes to the right.",
    cases: cases(padCenter, [["ab", 5], ["abcd", 3]])
  },
  {
    name: "deepEqual",
    signature: "function deepEqual(left, right)",
    spec: "Return true when JSON.stringify of both values is identical.",
    cases: cases(deepEqual, [[{ a: 1 }, { a: 1 }], [[1, 2], [1, 3]]])
  },
  {
    name: "isPricingId",
    signature: "function isPricingId(value)",
    spec: "Return true only for a string matching /^[a-z0-9][a-z0-9._-]{0,63}$/.",
    cases: [
      { args: ["standard"], expected: true },
      { args: ["Standard"], expected: false },
      { args: ["a".repeat(65)], expected: false }
    ]
  }
];

export const references = {
  isSupportedNodeVersion,
  clamp,
  median,
  uniqueStable,
  chunk,
  parseQuery,
  slugify,
  flatten,
  range,
  invert,
  pick,
  omit,
  groupBy,
  zip,
  sum,
  countBy,
  startsWithAny,
  padCenter,
  deepEqual,
  isPricingId(value) {
    return typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value);
  }
};
