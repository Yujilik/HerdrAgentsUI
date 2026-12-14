// omp (oh-my-pi). omp writes a breadcrumb per terminal,
// ~/.omp/agent/terminal-sessions/<tty>: line 1 the folder, line 2 the session
// file. The session is JSONL: a title slot, a `session` header, then entries
// {type, id, parentId, timestamp}; one `message` entry per whole message.
// See docs/agent-formats.md §4. Pure except for `locate`.

import { toolSummary } from "../core/tools.js";
import { ompSessions } from "../core/sessions.js";

const texts = (content) => (typeof content === "string" ? content : (Array.isArray(content) ? content : [])
  .map((c) => (c?.type === "text" ? c.text : c?.type === "image" ? "[image]" : "")).filter(Boolean).join("\n"));

// Without a breadcrumb (omp names it after the tty, or tmux, kitty, WezTerm,
// Windows Terminal...: a Herdr terminal on Windows has none of them), the
// sessions written since the terminal started whose header (line 2) has its
// folder, newest first (omp makes the file at the first message). Each comes
// as its path, then the start of its last user message, then a \001 line.
const CANDIDATES = `
cwd=$1; alt=$2; since=$3; n=0
ls -t "$HOME"/.omp/agent/sessions/*/*.jsonl 2>/dev/null | head -80 | while read -r f; do
  m=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f")
  [ "$m" -ge "$since" ] || break
  head -n 2 "$f" | grep -qF -e "\\"cwd\\":\\"$cwd\\"" -e "\\"cwd\\":\\"$alt\\"" || continue
  echo "$f"; grep -F '"role":"user"' "$f" | tail -n 1 | cut -c1-3000; printf '\\001\\n'
  n=$((n + 1)); [ "$n" -ge 8 ] && break
done; true`;

// The start of a session's last user message, from its (maybe cut) JSON line:
// its first words, without the <hc> wrapper Herdr's hc send adds.
export function lastAsked(line) {
  const m = /"text":"((?:[^"\\]|\\.)*)/.exec(String(line ?? ""));
  if (!m) return "";
  let t;
  try { t = JSON.parse(`"${m[1]}"`); } catch { t = m[1]; }
  return t.replace(/<\/?hc[^>]*>/g, "").split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 40) ?? "";
}

// Of several sessions in one folder, the one this terminal's screen shows:
// its last message on screen (spacing aside: lines wrap). Else the newest.
export function pickShown(candidates, screenText) {
  const squash = (s) => String(s).replace(/\s+/g, "");
  const shown = squash(screenText);
  return candidates.find((c) => c.asked && shown.includes(squash(c.asked))) ?? candidates[0] ?? null;
}
const jsonText = (s) => JSON.stringify(String(s ?? "")).slice(1, -1);
const otherDrive = (cwd) => String(cwd ?? "").replace(/^([A-Za-z])(?=:[\\/])/, (d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()));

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

  async locate({ pid, cwd, created }, io) {
    if (!pid) return null;
    const windows = /^[A-Za-z]:[\\/]/.test(io.home ?? "");
    if (!windows) {
      const tty = (await io.exec("ps", ["-o", "tty=", "-p", String(pid)])).stdout.trim().replace(/^\/dev\//, "").replace(/\//g, "-");
      // omp names its breadcrumb after the tty and writes it soon: wait for
      // it rather than guess (another omp in the folder may be writing
      // meanwhile). No tty (the process just ended): nothing to read yet.
      // The newest-session guess below is for Windows only.
      if (!tty || tty === "??") return null;
      const file = breadcrumbFile(await io.readTextFile(`${io.home}/.omp/agent/terminal-sessions/${tty}`));
      return file ? { file } : null;
    }
    if (!cwd) return null;
    const since = Math.floor((Number(created) || 0) / 1000) - 5;
    const r = await io.exec("sh", ["-c", CANDIDATES, "sh", jsonText(cwd), jsonText(otherDrive(cwd)), String(Math.max(0, since))], { timeout: 15000 });
    const candidates = r.stdout.split("\u0001\n").map((b) => b.split("\n")).filter((b) => b[0]?.trim())
      .map(([file, user]) => ({ file: file.trim(), asked: lastAsked(user) }));
    if (candidates.length < 2) return candidates[0] ? { file: candidates[0].file } : null;
    // Another omp in this folder may have written since: ask the screen.
    const text = io.terminal && io.hc ? await io.hc(["read", io.terminal, "--lines", "400"]).then((s) => (s.code === 0 ? s.stdout : ""), () => "") : "";
    return { file: pickShown(candidates, text).file };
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
