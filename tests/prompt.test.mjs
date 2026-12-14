import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePrompt } from "../mods/agents-ui/core/prompt.js";

test("claude permission menu", () => {
  const s = `
╭────────────────────────────────────────╮
│ Bash command                           │
│   rm -rf build                         │
│ Do you want to proceed?                │
│ ❯ 1. Yes                               │
│   2. Yes, and don't ask again for rm   │
│   3. No, and tell Claude what to do    │
│      differently (esc)                 │
╰────────────────────────────────────────╯`;
  const p = parsePrompt(s);
  assert.deepEqual(p.options.map((o) => o.key), ["1", "2", "3"]);
  assert.equal(p.options[0].label, "Yes");
  assert.equal(p.selected, "1");
  assert.match(p.question, /Do you want to proceed\?/);
});

test("codex approval", () => {
  const s = `Would you like to run the following command?\n\n  $ npm test\n\n› 1. Yes, proceed (y)\n  2. Yes, and don't ask again for this command (p)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel`;
  const p = parsePrompt(s);
  assert.equal(p.options.length, 3);
  assert.equal(p.options[0].label, "Yes, proceed");
  assert.equal(p.options[2].label, "No, and tell Codex what to do differently");
});

test("no menu", () => {
  assert.equal(parsePrompt("hello\n1. just a list in output\nmore"), null);
  assert.equal(parsePrompt(""), null);
});

test("claude computer use dialog: a menu without numbers", () => {
  const s = `────────────────────────────────────────────
  Computer use needs macOS permissions
   Accessibility: ✘ not granted
   In System Settings, turn on Herdr, then select "Try again".
   ❯ Open System Settings → Accessibility
     Try again
  enter to confirm · esc to cancel`;
  const p = parsePrompt(s);
  assert.deepEqual(p.options.map((o) => o.label), ["Open System Settings → Accessibility", "Try again"]);
  assert.deepEqual(p.options.map((o) => o.keys), [["enter"], ["down", "enter"]]);
  assert.equal(p.selected, "1");
  assert.match(p.question, /Computer use needs macOS permissions/);
});

test("cursor menu: options above the cursor go up", () => {
  const p = parsePrompt(" Allow Claude to control this computer?\n   Allow for this session\n   Allow once\n ❯ Deny\n");
  assert.deepEqual(p.options.map((o) => o.keys), [["up", "up", "enter"], ["up", "enter"], ["enter"]]);
  assert.equal(p.selected, "3");
});

test("an input line with a cursor is no menu", () => {
  assert.equal(parsePrompt('❯ Try "fix typecheck errors"\n────\n  Raiju goal: off'), null);
});
