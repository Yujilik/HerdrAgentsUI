import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDiff, fold, parseUnified, editsOf } from "../mods/agents-ui/core/diff.js";
import { planOf, latestPlan, isAgentTool } from "../mods/agents-ui/core/plan.js";
import { parseFooter } from "../mods/agents-ui/core/commands.js";

const ks = (lines) => lines.map((l) => l.k + l.text).join("|");

test("line diff keeps what didn't change", () => {
  assert.equal(ks(lineDiff("a\nb\nc\n", "a\nB\nc\n")), " a|-b|+B| c");
  assert.equal(ks(lineDiff("", "x")), "+x");
});

test("folding keeps three lines of context", () => {
  const old = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
  const neu = old.replace("l10", "L10");
  const f = fold(lineDiff(old, neu));
  assert.equal(f[0].k, "@");
  assert.equal(f[0].text, "7 unchanged lines");
  assert.equal(f.filter((l) => l.k === " ").length, 6);
});

test("edits: Claude Edit, Write, MultiEdit; OpenCode edit; Codex changes; apply_patch", () => {
  const e = editsOf("Edit", { file_path: "/a/x.js", old_string: "a\nb", new_string: "a\nc" })[0];
  assert.equal(e.path, "/a/x.js");
  assert.deepEqual([e.added, e.removed], [1, 1]);
  assert.equal(editsOf("Write", { file_path: "/n.md", content: "1\n2\n" })[0].added, 2);
  assert.equal(editsOf("MultiEdit", { file_path: "/m", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d" }] })[0].added, 2);
  assert.equal(editsOf("edit", { filePath: "/o", oldString: "x", newString: "y" })[0].removed, 1);
  const cx = editsOf("edit", { path: "p", changes: { "/p.rs": { type: "update", unified_diff: "--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n ctx" } } })[0];
  assert.equal(ks(cx.lines), "-old|+new| ctx");
  const patch = "*** Begin Patch\n*** Update File: src/a.py\n@@\n-x = 1\n+x = 2\n*** Add File: b.txt\n+hi\n*** End Patch";
  assert.deepEqual(editsOf("apply_patch", { input: patch }).map((f) => [f.path, f.added, f.removed]), [["src/a.py", 1, 1], ["b.txt", 1, 0]]);
  assert.equal(editsOf("Bash", { command: "ls" }), null);
  assert.equal(ks(parseUnified("@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n c")), "-a|+b|@⋯| c");
});

test("plans: TodoWrite, update_plan, todowrite; the last one wins", () => {
  const todo = planOf("TodoWrite", { todos: [{ content: "Read", status: "completed", activeForm: "Reading" }, { content: "Write", status: "in_progress" }] });
  assert.deepEqual(todo.items.map((i) => i.status), ["done", "active"]);
  assert.deepEqual(planOf("update_plan", { explanation: "why", plan: [{ step: "s1", status: "pending" }] }), { items: [{ text: "s1", active: null, status: "todo" }], note: "why" });
  assert.equal(planOf("Bash", { todos: [] }), null);
  const last = latestPlan([{ name: "todowrite", input: { todos: [{ content: "old" }] } }, { name: "Read", input: {} }, { name: "todowrite", input: { todos: [{ content: "new" }] } }]);
  assert.equal(last.items[0].text, "new");
  assert.ok(isAgentTool("Agent") && isAgentTool("spawn_agent") && !isAgentTool("Bash"));
});

test("opencode footer: context tokens and share", () => {
  const f = parseFooter("opencode", "  ┃  Build · Big Pickle OpenCode\n  /tmp/x        9.9K (5%)  ctrl+p commands");
  assert.deepEqual(f.context, { pct: 5, text: "9.9K" });
});
