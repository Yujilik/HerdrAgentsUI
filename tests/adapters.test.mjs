import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatModel } from "../mods/agents-ui/core/model.js";
import { codex, resumeId } from "../mods/agents-ui/adapters/codex.js";
import { omp, breadcrumbFile } from "../mods/agents-ui/adapters/omp.js";
import { applyMessage, sessionArg } from "../mods/agents-ui/adapters/opencode.js";
import { adapterFor, adapterById } from "../mods/agents-ui/adapters/index.js";

const ev = (ordinal, payload) => ({ timestamp: "2026-12-12T14:11:10.174Z", ordinal, type: "event_msg", payload });
const ri = (ordinal, payload) => ({ timestamp: "2026-12-12T14:11:12.805Z", ordinal, type: "response_item", payload });
const done = (item) => ({ type: "item_completed", item });

test("codex: a turn reads as user, reply, one shell call", () => {
  const m = new ChatModel(), st = {};
  codex.apply(m, { type: "turn_context", payload: { model: "gpt-6.1-sol" } }, st);
  codex.apply(m, ev(10, done({ type: "UserMessage", id: "u", content: [{ type: "text", text: "Rode 'echo teste', ação" }] })), st);
  codex.apply(m, ev(11, done({ type: "AgentMessage", id: "a1", content: [{ type: "Text", text: "Vou executar o comando." }], phase: "commentary" })), st);
  codex.apply(m, ri(13, { type: "custom_tool_call", call_id: "c1", name: "exec", input: "await tools.exec_command({cmd:\"echo teste\"})" }), st);
  assert.equal(m.items.at(-1).tool.done, false); // shows as running until the item lands
  codex.apply(m, ev(15, done({ type: "CommandExecution", id: "x1", command: ["/bin/zsh", "-lc", "echo teste"], aggregated_output: "teste\n", exit_code: 0 })), st);
  codex.apply(m, ri(16, { type: "custom_tool_call_output", call_id: "c1", output: [{ type: "input_text", text: "Script completed" }] }), st);
  codex.apply(m, ev(18, done({ type: "Reasoning", id: "r", summary_text: [], raw_content: [] })), st);
  codex.apply(m, ev(20, done({ type: "AgentMessage", id: "a2", content: [{ type: "Text", text: "oi" }], phase: "final_answer" })), st);
  codex.apply(m, ev(24, { type: "task_complete", duration_ms: 8745 }), st);

  assert.equal(m.model, "gpt-6.1-sol");
  assert.deepEqual(m.items.map((i) => i.kind), ["text", "text", "tool", "text"]);
  assert.equal(m.items[0].text, "Rode 'echo teste', ação");
  const tool = m.items[2].tool;
  assert.equal(tool.name, "shell");
  assert.equal(tool.summary, "echo teste");
  assert.equal(tool.output, "teste\n");
  assert.equal(m.lastTurnMs, 8745);
});

test("codex: a call with no semantic item keeps its own output", () => {
  const m = new ChatModel(), st = {};
  codex.apply(m, ri(1, { type: "function_call", call_id: "f1", name: "read_file", arguments: '{"path":"/a/b.txt"}' }), st);
  codex.apply(m, ri(2, { type: "function_call_output", call_id: "f1", output: "contents" }), st);
  assert.equal(m.items.length, 1);
  assert.equal(m.items[0].tool.summary, "b.txt");
  assert.equal(m.items[0].tool.output, "contents");
});

test("codex: resume id from argv", () => {
  assert.equal(resumeId(["codex", "resume", "01a26a97-dd68-7ac2-9cd9-06381a8dbc08"]), "01a26a97-dd68-7ac2-9cd9-06381a8dbc08");
  assert.equal(resumeId(["codex", "--no-daemon"]), null);
});

test("omp: messages, tool call and result, error stop", () => {
  const m = new ChatModel();
  const msg = (id, message) => ({ type: "message", id, parentId: null, timestamp: "2026-02-16T10:21:00.000Z", message });
  omp.apply(m, { type: "title", title: "Fix login" });
  omp.apply(m, msg("a", { role: "user", content: "liste os arquivos" }));
  omp.apply(m, msg("b", { role: "assistant", model: "claude-sonnet-4-5", content: [{ type: "thinking", thinking: "ls" }, { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } }], stopReason: "toolUse" }));
  omp.apply(m, msg("c", { role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "a.txt" }], isError: false }));
  omp.apply(m, msg("d", { role: "assistant", content: [{ type: "text", text: "Só a.txt." }], stopReason: "error", errorMessage: "overloaded" }));
  assert.equal(m.title, "Fix login");
  assert.equal(m.model, "claude-sonnet-4-5");
  assert.deepEqual(m.items.map((i) => i.kind), ["text", "thinking", "tool", "text", "note"]);
  assert.equal(m.tools.get("t1").tool.output, "a.txt");
  assert.equal(m.items.at(-1).tone, "error");
});

test("omp: breadcrumb names the session file", () => {
  assert.equal(breadcrumbFile("/Users/x/app\n/Users/x/.omp/agent/sessions/-app/s.jsonl\nfresh\ncwdstat 1 2\n"), "/Users/x/.omp/agent/sessions/-app/s.jsonl");
  assert.equal(breadcrumbFile("/Users/x\n"), null);
});

test("opencode: inline content, part rows, shell and idle", () => {
  const m = new ChatModel();
  applyMessage(m, { id: "msg_1", type: "user", data: { text: "whoami" } });
  applyMessage(m, { id: "msg_2", type: "assistant", data: { model: { id: "big-pickle" }, content: [
    { type: "reasoning", text: "a shell command" },
    { type: "tool", id: "call_1", name: "shell", state: { status: "completed", input: { command: "whoami" }, content: [{ type: "text", text: "me\n" }] } },
  ] } });
  applyMessage(m, { id: "msg_3", type: "assistant", data: { content: [] } }, [{ type: "text", text: "`me`" }]);
  applyMessage(m, { id: "msg_4", type: "idle", data: { outcome: "interrupted" } });
  assert.equal(m.model, "big-pickle");
  assert.deepEqual(m.items.map((i) => i.kind), ["text", "thinking", "tool", "text", "note"]);
  assert.equal(m.tools.get("call_1").tool.output, "me\n");
  assert.equal(m.items[3].text, "`me`");
  assert.equal(m.items[3].id, "msg_3:0"); // stable across rebuilds
});

test("opencode: session from argv", () => {
  assert.equal(sessionArg(["opencode", "-s", "ses_abc"]), "ses_abc");
  assert.equal(sessionArg(["opencode"]), null);
});

test("every agent finds its adapter by report or program", () => {
  assert.equal(adapterFor("claude-code", "")?.id, "claude");
  assert.equal(adapterFor("", "codex")?.id, "codex");
  assert.equal(adapterFor("opencode", "")?.id, "opencode");
  assert.equal(adapterFor("", "omp")?.id, "omp");
  assert.equal(adapterFor("", "nvim"), null);
  assert.equal(adapterById("omp")?.id, "omp");
});

test("a reset never sends the version back", () => {
  const m = new ChatModel();
  m.user("a");
  const v = m.version;
  m.reset();
  assert.ok(m.version > v);
});

test("claude: a rewound branch leaves the view", async () => {
  const { claude } = await import("../mods/agents-ui/adapters/claude.js");
  const { ChatModel } = await import("../mods/agents-ui/core/model.js");
  const m = new ChatModel(), st = {};
  const rec = (uuid, parentUuid, type, content) => claude.apply(m, { uuid, parentUuid, type, message: type === "user" ? { role: "user", content } : { id: uuid, role: "assistant", content } }, st);
  rec("u1", null, "user", "first");
  rec("a1", "u1", "assistant", [{ type: "text", text: "one" }]);
  rec("u2", "a1", "user", "second");
  rec("a2", "u2", "assistant", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }, { type: "tool_use", id: "t2", name: "Read", input: { file_path: "/x" } }]);
  // Parallel results each name their own call: not a rewind.
  rec("r1", "a2", "user", [{ type: "tool_result", tool_use_id: "t1", content: "ok" }]);
  rec("r2", "a2", "user", [{ type: "tool_result", tool_use_id: "t2", content: "ok" }]);
  assert.equal(m.items.length, 5);
  // A prompt sent from after a1: "second" and its tools go.
  rec("u3", "a1", "user", "second, edited");
  assert.deepEqual(m.items.map((i) => i.text ?? i.tool?.name), ["first", "one", "second, edited"]);
});
