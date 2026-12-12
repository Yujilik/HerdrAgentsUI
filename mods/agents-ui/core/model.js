// The chat as a list of items, the same for every agent. Adapters turn an
// agent's own records into calls on this model; the view only reads `items`.
//
// Item shapes (all have `id`, `role`, `kind`, optional `ts` in ms):
//   { role: "user",      kind: "text",     text, images? }
//   { role: "assistant", kind: "text",     text }
//   { role: "assistant", kind: "thinking", text }
//   { role: "assistant", kind: "tool",     tool: { id, name, input, summary, output, error, done } }
//   { role: "system",    kind: "note",     text, tone?: "info" | "warn" | "error" }
//
// Pure: no Herdr imports, so it runs under Node for tests.

export class ChatModel {
  constructor() {
    this.reset();
  }

  reset() {
    this.items = [];
    this.tools = new Map(); // tool id -> item
    this.seq = 0;
    // Bumps on every change, a reset too (never back to 0): the view re-renders on it.
    this.version = (this.version ?? 0) + 1;
    this.title = null;
    this.model = null;
    this.lastTurnMs = null;
    this.limit = null; // the agent's usage limit, when its log says
    this.context = null; // { used, window }: tokens in the last request
    this.goal = null; // Codex: { text, state } of its thread's goal
    this.perm = null; // Codex: its permissions preset (core/controls.js PERMS)
  }

  push(item) {
    item.id = item.id ?? `i${++this.seq}`;
    this.items.push(item);
    this.version++;
    return item;
  }

  user(text, { ts, images, id } = {}) {
    const clean = (text ?? "").replace(/\s+$/, "");
    if (!clean && !(images && images.length)) return null;
    return this.push({ id, role: "user", kind: "text", text: clean, images: images ?? [], ts });
  }

  // Consecutive assistant text with the same `group` (one API message) is
  // joined, so a reply streamed as several blocks reads as one.
  assistantText(text, { ts, group, id } = {}) {
    if (!text || !text.trim()) return null;
    const last = this.items[this.items.length - 1];
    if (group && last && last.role === "assistant" && last.kind === "text" && last.group === group) {
      last.text += (last.text.endsWith("\n") ? "" : "\n\n") + text;
      this.version++;
      return last;
    }
    return this.push({ id, role: "assistant", kind: "text", text, group, ts });
  }

  // Replaces the text of an existing item (agents that rewrite a part in place).
  setText(id, text) {
    const it = this.items.find((i) => i.id === id);
    if (!it || it.text === text) return;
    it.text = text;
    this.version++;
  }

  // Takes an item out (a placeholder the agent's own record replaces).
  remove(id) {
    const at = this.items.findIndex((i) => i.id === id);
    if (at < 0) return;
    const [it] = this.items.splice(at, 1);
    if (it.tool?.id) this.tools.delete(it.tool.id);
    this.version++;
  }

  thinking(text, { ts, id } = {}) {
    if (!text || !text.trim()) return null;
    return this.push({ id, role: "assistant", kind: "thinking", text: text.trim(), ts });
  }

  toolCall(toolId, name, input, { ts, summary, id } = {}) {
    if (toolId && this.tools.has(toolId)) {
      const it = this.tools.get(toolId);
      it.tool.input = input ?? it.tool.input;
      it.tool.summary = summary ?? it.tool.summary;
      this.version++;
      return it;
    }
    const it = this.push({
      id,
      role: "assistant",
      kind: "tool",
      ts,
      tool: { id: toolId, name: name || "tool", input: input ?? null, summary: summary ?? "", output: null, error: false, done: false },
    });
    if (toolId) this.tools.set(toolId, it);
    return it;
  }

  toolResult(toolId, output, { error = false } = {}) {
    const it = toolId ? this.tools.get(toolId) : null;
    if (!it) return null;
    it.tool.output = stripAnsi(output ?? "");
    it.tool.error = !!error;
    it.tool.done = true;
    this.version++;
    return it;
  }

  note(text, { ts, tone = "info", id } = {}) {
    if (!text) return null;
    return this.push({ id, role: "system", kind: "note", text, tone, ts });
  }

  // Groups for the view: a user message, an assistant turn (its texts,
  // thinking and tool calls in order), or a note.
  turns() {
    const out = [];
    let cur = null;
    for (const it of this.items) {
      if (it.role === "assistant") {
        if (!cur) { cur = { kind: "assistant", id: it.id, parts: [] }; out.push(cur); }
        cur.parts.push(it);
      } else {
        cur = null;
        out.push({ kind: it.role === "user" ? "user" : "note", id: it.id, item: it });
      }
    }
    return out;
  }
}

// Tool output can be huge (a whole file). Keep what's worth showing.
// Terminal colour codes, which tools print, are noise in a chat.
export const stripAnsi = (t) => String(t).replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "");

export function clip(text, max = 4000) {
  if (text == null) return "";
  const s = typeof text === "string" ? text : JSON.stringify(text, null, 2);
  if (s.length <= max) return s;
  const head = s.slice(0, Math.floor(max * 0.7));
  const tail = s.slice(-Math.floor(max * 0.2));
  return `${head}\n… ${s.length - head.length - tail.length} more characters …\n${tail}`;
}
