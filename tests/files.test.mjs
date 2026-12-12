import { test } from "node:test";
import assert from "node:assert/strict";
import { withAttachments, splitAttachments, atToken, matchFiles, quotePath, hashOf } from "../mods/agents-ui/core/files.js";

test("attachments ride on the message's last lines and come back off it", () => {
  const sent = withAttachments("look at these ", ["/a/shot.png", "/b/my notes.txt"]);
  assert.equal(sent, 'look at these\n\n/a/shot.png\n"/b/my notes.txt"');
  const known = new Set(["/a/shot.png", "/b/my notes.txt"]);
  assert.deepEqual(splitAttachments(sent, (p) => known.has(p)), { text: "look at these", files: ["/a/shot.png", "/b/my notes.txt"] });
  assert.deepEqual(splitAttachments("/a/shot.png", (p) => known.has(p)), { text: "", files: ["/a/shot.png"] });
  // A path the person typed themselves stays text.
  assert.deepEqual(splitAttachments("see\n/etc/hosts", (p) => known.has(p)), { text: "see\n/etc/hosts", files: [] });
  assert.equal(withAttachments("hi", []), "hi");
  assert.equal(quotePath("/x y"), '"/x y"');
});

test("the @word at the cursor", () => {
  assert.deepEqual(atToken("fix @src/ma", 11), { start: 4, end: 11, query: "src/ma" });
  assert.deepEqual(atToken("@", 1), { start: 0, end: 1, query: "" });
  assert.equal(atToken("mail me@home", 12), null);
  assert.equal(atToken("@done and more", 14), null);
});

test("files match by name first, then path, then letters in order", () => {
  const files = ["src/core/model.js", "src/main.js", "docs/maintaining.md", "tests/model.test.mjs", "README.md"];
  assert.deepEqual(matchFiles(files, "model"), ["src/core/model.js", "tests/model.test.mjs"]);
  assert.deepEqual(matchFiles(files, "ma").slice(0, 2), ["src/main.js", "docs/maintaining.md"]);
  assert.ok(matchFiles(files, "srcmjs").includes("src/main.js"));
  assert.equal(matchFiles(files, "").length, 5);
  assert.equal(hashOf("abc"), hashOf("abc"));
  assert.notEqual(hashOf("abc"), hashOf("abd"));
});
