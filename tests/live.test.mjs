import { test } from "node:test";
import assert from "node:assert/strict";
import { liveOf, caughtUp } from "../mods/agents-ui/core/live.js";

const W = 60;
const rule = "─".repeat(W);

test("claude: the reply under ⏺ and the spinner", () => {
  const screen = [
    "❯ Tell me about tea",
    "",
    "⏺ Tea began in China, where",
    "  people boiled leaves.",
    "",
    "✢ Shimmying… (3s · ↓ 40 tokens)",
    rule,
    "❯ ",
    rule,
  ].join("\n");
  const r = liveOf("claude", screen);
  assert.equal(r.text, "Tea began in China, where\npeople boiled leaves.");
  assert.deepEqual(r.activity, { word: "Shimmying…", detail: "3s · ↓ 40 tokens" });
});

test("codex: the reply under • and the working line", () => {
  const screen = [
    "› Tell me about tea",
    "",
    "• Tea began in China.",
    "",
    "• Working (4s • esc to interrupt)",
    "",
    "› Ask Codex to do anything",
  ].join("\n");
  const r = liveOf("codex", screen);
  assert.equal(r.text, "Tea began in China.");
  assert.equal(r.activity.word, "Working…");
});

const ocBox = ["  ┃", "  ┃", "  ┃  Build · Some Model OpenCode", "  ╹" + "▀".repeat(W), "   ■⬝⬝⬝ esc interrupt"];

test("opencode: the text being written after the last thought line", () => {
  const screen = [
    "  ┃",
    "  ┃  Tell me about dogs",
    "  ┃",
    "     + 1 thought",
    "     Dogs come from wolves that came close",
    "     to camps.",
    "",
    "     They helped hunt",
    ...ocBox,
  ].join("\n");
  const r = liveOf("opencode", screen);
  // The first line ran to the widest: "to" carries it on.
  assert.equal(r.text, "Dogs come from wolves that came close to camps.\n\nThey helped hunt");
});

test("opencode: a finished reply (its model line) and the thinking spinner give no text", () => {
  const done = ["  ┃  Hi", "  ┃", "     Hello!", "     Build · Some Model · 2.1s · 40 tok/s", ...ocBox].join("\n");
  assert.equal(liveOf("opencode", done).text, null);
  const thinking = ["  ┃  Hi", "  ┃", "     ⠴ Thinking…", ...ocBox].join("\n");
  const r = liveOf("opencode", thinking);
  assert.equal(r.text, null);
  assert.deepEqual(r.activity, { word: "Thinking…", detail: null });
});

test("opencode: a sidebar on a wide terminal is left out", () => {
  const pad = (l) => l.padEnd(W + 8) + "Sidebar tip";
  const screen = ["  ┃  Hi", "  ┃", "     ⠏ Thinking…", ...ocBox].map(pad).join("\n");
  const r = liveOf("opencode", screen);
  assert.equal(r.text, null);
  assert.deepEqual(r.activity, { word: "Thinking…", detail: null });
});

test("omp: what follows your message is a preview, with the elapsed time", () => {
  const screen = [
    " Tell me about tea, briefly.",
    "",
    "",
    " The user wants a short answer.",
    "",
    " Tea began in China.",
    "",
    "  Esc Working…                                 🍵 TEA: history",
    " | 5s > [high] Some Model > [T] ~/project > S0.01 >--------",
    "╰─",
  ].join("\n");
  const r = liveOf("omp", screen, { lastUser: "Tell me about tea, briefly." });
  assert.equal(r.text, "The user wants a short answer.\n\nTea began in China.");
  assert.deepEqual(r.activity, { word: "Working…", detail: "5s" });
  assert.equal(r.preview, true);
});

test("omp: nothing yet while its start banner shows and your message isn't found", () => {
  const screen = ["                v19.5.1", "", "  Esc Working…", " / 1s > [high] Some Model > x"].join("\n");
  assert.equal(liveOf("omp", screen, { lastUser: "something else" }).text, null);
});

test("codex: paragraphs it streams without a blank line stay apart; wrapped lines join", () => {
  const screen = [
    "  the chocolate stayed a costly thing for a long time and a sign of",
    "  wealth.",
    "  In the 19th century, factories",
    "",
    "› Ask Codex to do anything",
    "  Some-Model high · ~/project",
  ].join("\n");
  assert.equal(liveOf("codex", screen).text, "the chocolate stayed a costly thing for a long time and a sign of wealth.\nIn the 19th century, factories");
});

test("caughtUp: the transcript already holds the start of the live text", () => {
  assert.equal(caughtUp("Tea began in China.", "Tea began in China. It spread."), true);
  assert.equal(caughtUp("Tea began in China.", "Something older"), false);
});
