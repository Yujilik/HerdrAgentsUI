import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLines } from "../mods/agents-ui/io.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rjhc-"));
const f = path.join(tmp, "t.jsonl");

test("reads complete lines incrementally, holds a partial last line", async () => {
  fs.writeFileSync(f, '{"type":"user","t":"olá"}\n{"type":"x"}\n{"type":"assist');
  let r = await readLines(f, 0, { filter: '"type":"(user|assistant)"' });
  assert.deepEqual(r.lines, ['{"type":"user","t":"olá"}']);
  const firstTwo = Buffer.byteLength('{"type":"user","t":"olá"}\n{"type":"x"}\n');
  assert.equal(r.offset, firstTwo);
  fs.appendFileSync(f, 'ant","t":"ação"}\n');
  r = await readLines(f, r.offset, { filter: '"type":"(user|assistant)"' });
  assert.deepEqual(r.lines, ['{"type":"assistant","t":"ação"}']);
  assert.equal(r.offset, fs.statSync(f).size);
  r = await readLines(f, r.offset, {});
  assert.deepEqual(r.lines, []);
});

test("big file starts near the end and drops the cut line", async () => {
  const line = (i) => JSON.stringify({ type: "user", i, pad: "x".repeat(50) }) + "\n";
  fs.writeFileSync(f, Array.from({ length: 1000 }, (_, i) => line(i)).join(""));
  const r = await readLines(f, 0, { initial: 1000 });
  assert.equal(r.skipped, true);
  for (const l of r.lines) JSON.parse(l); // every line whole
  assert.equal(JSON.parse(r.lines.at(-1)).i, 999);
  assert.equal(r.offset, fs.statSync(f).size);
});

test("a line longer than one read is stepped over", async () => {
  fs.writeFileSync(f, '{"a":1}\n' + '{"big":"' + "y".repeat(5000) + '"}\n{"b":2}\n');
  let off = 0, skip = false, got = [];
  for (let k = 0; k < 10 && off < fs.statSync(f).size; k++) {
    const r = await readLines(f, off, { max: 1000, initial: 1e9, skipFirst: skip });
    got.push(...r.lines); off = r.offset; skip = r.skipFirst;
  }
  assert.deepEqual(got, ['{"a":1}', '{"b":2}']);
});

test("missing file", async () => {
  const r = await readLines(path.join(tmp, "nope.jsonl"), 0);
  assert.equal(r.missing, true);
});
