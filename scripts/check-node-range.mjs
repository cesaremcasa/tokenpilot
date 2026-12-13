import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { verify } from "./coding-check.mjs";

assert.equal(
  execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
  "M src/node-support.ts",
);
const source = fs.readFileSync("src/node-support.ts", "utf8");
const code = ts
  .transpile(source, {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  })
  .replace(/^import .*$/gm, "");
const positive = [
  "22.13",
  "v22.13.0",
  "022.013",
  "23.4",
  "v24.0.0-nightly",
  "25.00",
  "24.1.extra",
  "99.1",
];
const negative = [
  "22.12",
  "23.3",
  "21.99",
  "24",
  "24.",
  "v24.",
  "24.-1",
  "24.+2",
  "24.1e3",
  "24.0x1",
  "0x18.0",
  " 24.0",
  "24.0 ",
  "24.0\n",
  "24.０",
  "vv24.1",
  "V24.1",
  "24..0",
  "",
  ".4",
];
const cases = [...positive, ...negative].map((version) => ({
  args: [version],
  expected: positive.includes(version),
}));
assert.deepEqual(verify(code, [{ name: "isSupportedNodeVersion", cases }]), []);
