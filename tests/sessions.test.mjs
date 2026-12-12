import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeSessions, codexSessions, ompSessions } from "../mods/agents-ui/core/sessions.js";
import { segmentsBefore, threadName } from "../mods/agents-ui/adapters/codex.js";

test("claude: sessions of the folder, titled by their first prompt, newest first", () => {
  const line = (sessionId, display, timestamp, project = "/p") => JSON.stringify({ sessionId, display, timestamp, project });
  const list = claudeSessions([
    line("a", "/model haiku", 1),
    line("a", "[Image #1]Fix the login bug /p/shots/one.png", 2),
    line("a", "and the tests", 5),
    line("b", "Write the docs", 3),
    line("c", "/clear", 9), // only commands: nothing to go back to
    line("d", "Elsewhere", 7, "/other"),
    line("e", "Gone", 8), // its transcript was deleted
    "not json",
  ], "/p", (id) => id !== "e");
  assert.deepEqual(list, [
    { id: "a", title: "Fix the login bug", at: 5 },
    { id: "b", title: "Write the docs", at: 3 },
  ]);
});

test("codex: a thread's segments are one entry, named from the index", () => {
  const list = codexSessions(
    ["100\tt1", "300\tt2", "200\tt1"],
    [JSON.stringify({ id: "t1", thread_name: "Old name" }), JSON.stringify({ id: "t1", thread_name: "Fix login" })],
  );
  assert.deepEqual(list, [
    { id: "t2", title: "Untitled", at: 300000 },
    { id: "t1", title: "Fix login", at: 200000 },
  ]);
});

test("omp: the title record, then the session header", () => {
  const row = (secs, title, id) => `${secs}\t${JSON.stringify({ type: "title", title })}\u0001${JSON.stringify({ type: "session", id })}\u0001`;
  assert.deepEqual(ompSessions([row(10, "Tea history", "s1"), row(20, "", "s2")]), [
    { id: "s2", title: "Untitled", at: 20000 },
    { id: "s1", title: "Tea history", at: 10000 },
  ]);
});

test("codex: a rewound thread reads each earlier segment up to where the next one starts", () => {
  const rows = [["r-1", "0", "/a"], ["r-2", "0", "/b"], ["r-3", "22", "/c"]];
  // The first rewind went back to the start: nothing of /a is kept.
  assert.deepEqual(segmentsBefore(rows, "/c"), [{ file: "/b", until: 22 }]);
  assert.deepEqual(segmentsBefore(rows, "/a"), []);
  assert.deepEqual(segmentsBefore([["r-1", "", "/a"], ["r-2", "5", "/b"]], "/b"), []); // no ordinals: older Codex
});

test("codex: its terminal title names the thread", () => {
  assert.equal(threadName("Fix login | project", "/home/me/project"), "Fix login");
  assert.equal(threadName("project", "/home/me/project"), null);
  assert.equal(threadName("Fix | other", "/home/me/project"), null);
});
