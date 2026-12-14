import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatModel } from "../mods/agents-ui/core/model.js";
import { claude } from "../mods/agents-ui/adapters/claude.js";

const line = (o) => ({ isSidechain: false, timestamp: "2026-12-12T14:00:00Z", ...o });

test("unwraps messages pasted by hc send, keeps accents", () => {
  const m = new ChatModel();
  claude.apply(m, line({ type: "user", uuid: "u1", message: { role: "user", content: '<hc from="t4">Olá, ação e pão</hc>' } }));
  assert.equal(m.items.at(-1).text, "Olá, ação e pão");
});

test("still hides other harness wrappers", () => {
  const m = new ChatModel();
  claude.apply(m, line({ type: "user", uuid: "u2", message: { role: "user", content: "<local-command-caveat>x</local-command-caveat>" } }));
  assert.equal(m.items.filter((i) => i.role === "user").length, 0);
});

test("tool output loses terminal colour codes", () => {
  const m = new ChatModel();
  claude.apply(m, line({ type: "assistant", uuid: "a1", message: { id: "m1", role: "assistant", content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }] } }));
  claude.apply(m, line({ type: "user", uuid: "u3", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "\u001b[1m\u001b[36m.\u001b[39;49m\u001b[0m ok" }] } }));
  assert.equal(m.tools.get("tu1").tool.output, ". ok");
});

test("a message sent while Claude works (a queued_command attachment) shows as the person's", () => {
  const m = new ChatModel();
  const rec = line({ type: "attachment", uuid: "q1", parentUuid: "a1",
    attachment: { type: "queued_command", prompt: "messages reappeared, wth", commandMode: "prompt" } });
  assert.match(JSON.stringify(rec), new RegExp(claude.filter));
  claude.apply(m, rec);
  assert.equal(m.items.at(-1).role, "user");
  assert.equal(m.items.at(-1).text, "messages reappeared, wth");
});
