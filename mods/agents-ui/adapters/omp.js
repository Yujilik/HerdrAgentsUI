// omp (oh-my-pi). omp writes a breadcrumb per terminal,
// ~/.omp/agent/terminal-sessions/<tty>: line 1 the folder, line 2 the session
// file. The session is JSONL: a title slot, a `session` header, then entries
// {type, id, parentId, timestamp}; one `message` entry per whole message.
// See docs/agent-formats.md §4. Pure except for `locate`.

import { toolSummary } from "../core/tools.js";
import { ompSessions } from "../core/sessions.js";

const texts = (content) => (typeof content === "string" ? content : (Array.isArray(content) ? content : [])
  .map((c) => (c?.type === "text" ? c.text : c?.type === "image" ? "[image]" : "")).filter(Boolean).join("\n"));

// The breadcrumb's session file, from its text.
export function breadcrumbFile(text) {
  const line = String(text ?? "").split("\n")[1]?.trim();
  return line && line.endsWith(".jsonl") ? line : null;
}

export const omp = {
  id: "omp",
  name: "omp",
  filter: '"type":"(message|title|compaction|reset_boundary|model_change|custom)"',

  matches(app, programKey) {
    return app === "omp" || app === "oh-my-pi" || programKey === "omp";
  },

  // The other sessions in the folder of the one it has open.
  async sessions({ file }, io) {
    if (!file) return [];
    const dir = file.replace(/\/[^/]+$/, "");
    const r = await io.exec("sh", ["-c", 'for f in "$1"/*.jsonl; do [ -f "$f" ] || continue; printf "%s\\t%s\\n" "$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f")" "$(head -n 2 "$f" | tr "\\n" "\\001")"; done', "sh", dir], { timeout: 15000 });
    return ompSessions(r.stdout.split("\n").filter(Boolean));
  },
  resume: (s) => [{ send: `/resume ${s.id}` }],

  async locate({ pid }, io) {
    if (!pid) return null;
    const tty = (await io.exec("ps", ["-o", "tty=", "-p", String(pid)])).stdout.trim().replace(/^\/dev\//, "").replace(/\//g, "-");
    if (!tty || tty === "??") return null;
    const file = breadcrumbFile(await io.readTextFile(`${io.home}/.omp/agent/terminal-sessions/${tty}`));
    return file ? { file } : null;
  },

  apply(model, d) {
    if (!d || typeof d !== "object") return;
    const ts = d.timestamp ? Date.parse(d.timestamp) : undefined;
    switch (d.type) {
      case "title": if (d.title) model.title = d.title; return;
      case "compaction": model.note("Conversation compacted", { ts, tone: "meta" }); return;
      case "reset_boundary": model.reset(); model.note("Cleared", { ts, tone: "meta" }); return;
      case "model_change": if (d.model) model.model = String(d.model).split("/").pop(); return;
      case "custom": {
        const data = d.data ?? d;
        if (d.customType === "tool_execution_start" && data.toolCallId)
          model.toolCall(data.toolCallId, data.toolName, data.args ?? null, { ts, summary: toolSummary(data.toolName, data.args) });
        return;
      }
      case "message": break;
      default: return;
    }
    const m = d.message;
    if (!m) return;
    if (m.role === "user") {
      const images = Array.isArray(m.content) ? m.content.filter((c) => c?.type === "image").map((c) => (c.data ? { data: c.data, media: c.mimeType ?? c.media_type ?? "image/png" } : {})) : [];
      const text = typeof m.content === "string" ? m.content : (m.content ?? []).filter((c) => c?.type === "text").map((c) => c.text).join("\n");
      model.user(text, { ts, images });
    } else if (m.role === "assistant") {
      if (m.model) model.model = m.model;
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b?.type === "text") model.assistantText(b.text, { ts, group: d.id });
        else if (b?.type === "thinking") model.thinking(b.thinking, { ts });
        else if (b?.type === "toolCall") model.toolCall(b.id, b.name, b.arguments ?? null, { ts, summary: toolSummary(b.name, b.arguments) });
      }
      if (m.stopReason === "error") model.note(m.errorMessage || "The model returned an error", { ts, tone: "error" });
      else if (m.stopReason === "aborted") model.note("Interrupted", { ts, tone: "warn" });
    } else if (m.role === "toolResult") {
      if (!model.tools.has(m.toolCallId)) model.toolCall(m.toolCallId, m.toolName, null, { ts });
      model.toolResult(m.toolCallId, texts(m.content), { error: !!m.isError });
    } else if (m.role === "bashExecution" || m.role === "pythonExecution") {
      const name = m.role === "bashExecution" ? "bash" : "python";
      const input = { command: m.command ?? m.code ?? "" };
      model.toolCall(d.id, name, input, { ts, summary: toolSummary(name, input) });
      model.toolResult(d.id, m.output ?? "", { error: (m.exitCode ?? 0) !== 0 || !!m.cancelled });
    }
  },
};
