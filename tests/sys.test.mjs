import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { base64, bashLine, unixPath, jsonText } from "../mods/agents-ui/sys.js";
import { splitAttachments } from "../mods/agents-ui/core/files.js";
import { fileName } from "../mods/agents-ui/core/diff.js";

const NASTY = ['"type":"(user|x)"', "a b", "C:\\Users\\x y\\", 'q\\"q', "it's", "", "tab\there", "ünï ✓ 🐑", "\\\\server\\share", "$HOME `x`"];

test("base64 matches Node's for UTF-8 text", () => {
  for (const s of ["", "a", "ab", "abc", "abcd", ...NASTY]) assert.equal(base64(s), Buffer.from(s, "utf8").toString("base64"));
});

test("bashLine: script and arguments arrive intact", () => {
  const line = bashLine("x=1\n", 'printf "[%s]\\n" "$x" "$@"', NASTY);
  assert.match(line, /^eval "\$\(printf %s [A-Za-z0-9+/=]+ \| base64 -d\)"$/);
  let out;
  try { out = execFileSync("bash", ["-c", line], { encoding: "utf8" }); } catch { return; } // no bash here
  assert.deepEqual(out.split("\n").filter((l, i, a) => i < a.length - 1), ["[1]", ...NASTY.map((a) => `[${a}]`)]);
});

test("unixPath: a Windows PATH as bash's", () => {
  assert.equal(unixPath("C:\\Users\\me\\bin;;D:\\tools\\\r\n"), "/c/Users/me/bin:/d/tools");
});

test("jsonText: how JSONL spells a Windows folder", () => {
  assert.equal(jsonText("C:\\Users\\me"), "C:\\\\Users\\\\me");
  assert.equal(jsonText("/home/me"), "/home/me");
});

test("attachments and file names with Windows paths", () => {
  const { text, files } = splitAttachments('look\n\nC:\\pics\\a.png\n"C:/My Pics/b.png"', () => true);
  assert.equal(text, "look");
  assert.deepEqual(files, ["C:\\pics\\a.png", "C:/My Pics/b.png"]);
  assert.equal(fileName("C:\\Users\\me\\x.js"), "x.js");
});

test("OpenCode folders match however Windows spells them", async () => {
  const { folderSpellings } = await import("../mods/agents-ui/adapters/opencode.js");
  assert.deepEqual(folderSpellings("/home/me/x"), ["/home/me/x"]);
  const w = folderSpellings("C:\\Users\\me\\x");
  for (const s of ["C:\\Users\\me\\x", "C:/Users/me/x", "c:/Users/me/x", "c:\\Users\\me\\x"]) assert.ok(w.includes(s), s);
});

test("omp on Windows: the session its terminal shows", async () => {
  const { lastAsked, pickShown } = await import("../mods/agents-ui/adapters/omp.js");
  const line = JSON.stringify({ type: "message", message: { role: "user", content: [{ type: "text", text: '<hc from="t5">Reply with only\nthe word MANGO.</hc>' }] } });
  assert.equal(lastAsked(line), "Reply with only");
  assert.equal(lastAsked(line.slice(0, -12)), "Reply with only"); // a line cut short still gives its start
  const c = [{ file: "new", asked: "Write a story" }, { file: "old", asked: "Reply with only" }];
  assert.equal(pickShown(c, " > Reply with\n   only the word MANGO.\n MANGO").file, "old"); // wrapped on screen
  assert.equal(pickShown(c, "nothing of either").file, "new");
});
