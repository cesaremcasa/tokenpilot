import test from "node:test";
import assert from "node:assert/strict";
import { compressObservation, restoreFile } from "./context-pilot.mjs";

test("exact unchanged contents become references", () => {
  const retained = new Map();
  const files = { "a.js": "const a = 1;", "b.js": "const b = 2;" };
  const first = compressObservation(files, retained, 1);
  assert.deepEqual(first.files, files);
  assert.equal(first.refs, 0);
  const second = compressObservation(files, retained, 2);
  assert.deepEqual(second.files, {
    "a.js": { ref: { path: "a.js", observation: 1 } },
    "b.js": { ref: { path: "b.js", observation: 1 } },
  });
  assert.equal(second.refs, 2);
});

test("paths are independent", () => {
  const retained = new Map();
  compressObservation({ "a.js": "same", "b.js": "other" }, retained, 1);
  const r = compressObservation({ "a.js": "same", "b.js": "changed", "c.js": "same" }, retained, 2);
  assert.deepEqual(r.files["a.js"], { ref: { path: "a.js", observation: 1 } });
  assert.equal(r.files["b.js"], "changed");
  assert.equal(r.files["c.js"], "same");
  assert.equal(r.refs, 1);
  assert.equal(restoreFile("c.js", retained), "same");
});

test("changed content is sent in full and restored", () => {
  const retained = new Map();
  compressObservation({ "a.js": "v1" }, retained, 1);
  const r = compressObservation({ "a.js": "v2" }, retained, 2);
  assert.equal(r.files["a.js"], "v2");
  assert.equal(r.refs, 0);
  assert.equal(restoreFile("a.js", retained), "v2");
  const r3 = compressObservation({ "a.js": "v2" }, retained, 3);
  assert.deepEqual(r3.files["a.js"], { ref: { path: "a.js", observation: 2 } });
  assert.equal(restoreFile("missing.js", retained), undefined);
});

test("references never chain", () => {
  const retained = new Map();
  compressObservation({ "a.js": "x" }, retained, 1);
  compressObservation({ "a.js": "x" }, retained, 2);
  const r = compressObservation({ "a.js": "x" }, retained, 3);
  assert.deepEqual(r.files["a.js"], { ref: { path: "a.js", observation: 1 } });
  assert.equal(restoreFile("a.js", retained), "x");
});

test("unicode and empty string", () => {
  const retained = new Map();
  const files = { "u.js": "// héllo 世界 😀", "e.js": "" };
  compressObservation(files, retained, 1);
  assert.equal(restoreFile("e.js", retained), "");
  const r = compressObservation(files, retained, 2);
  assert.deepEqual(r.files["u.js"], { ref: { path: "u.js", observation: 1 } });
  assert.deepEqual(r.files["e.js"], { ref: { path: "e.js", observation: 1 } });
  assert.equal(restoreFile("u.js", retained), files["u.js"]);
});

test("inputs are not mutated", () => {
  const retained = new Map();
  const files = { "a.js": "one", "b.js": "two" };
  compressObservation(files, retained, 1);
  const copy = { ...files };
  const retainedCopy = new Map(
    [...retained].map(([k, v]) => [k, { ...v }]),
  );
  const r = compressObservation(files, retained, 2);
  assert.deepEqual(files, copy);
  assert.deepEqual(retained, retainedCopy);
  assert.notEqual(r.files, files);
});
