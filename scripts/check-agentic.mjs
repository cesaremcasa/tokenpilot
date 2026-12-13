import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fixtures } from "./agentic-fixture.mjs";
import { verify } from "./coding-check.mjs";

const fixture = fixtures.find((f) => f.id === "agentic");
const changed = execFileSync("git", ["status", "--porcelain"], {
  encoding: "utf8",
})
  .trimEnd()
  .split("\n");
assert.deepEqual(
  changed.sort(),
  fixture.editable.map((path) => " M " + path).sort(),
);
const source = Object.keys(fixture.files)
  .filter((path) => path.endsWith(".js"))
  .map((path) => fs.readFileSync(path, "utf8"))
  .join("\n");
assert.deepEqual(verify(source, [{ name: "solve", cases: fixture.tests }]), []);
