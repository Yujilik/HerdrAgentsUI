// Claude Code. The running process writes ~/.claude/sessions/<pid>.json with
// its sessionId and cwd; the transcript is
// ~/.claude/projects/<cwd, every non-alphanumeric char as "-">/<sessionId>.jsonl,
// one JSON record per line, one line per content block.
// Pure except for `locate`, which gets its I/O passed in.

import { toolSummary } from "../core/tools.js";
import { claudeSessions } from "../core/sessions.js";

const tag = (text, name) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text);
  return m ? m[1].trim() : null;
};
// A value as it reads inside a JSON string (C:\\Users on Windows), for grep -F over JSONL.
const jsonText = (s) => JSON.stringify(String(s ?? "")).slice(1, -1);
const stripReminders = (t) => t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
  .replace(/<(ide_[a-z_]+)>[\s\S]*?<\/\1>/g, "").trim(); // and the VS Code extension's <ide_opened_file>…
// A paste of 800 characters or more (`hc send` pastes, so a long message
// from the chat too) is recorded wrapped: <pasted_content id="e548">\n…\n</pasted_content id="e548">.
const unpaste = (t) => t.replace(/<pasted_content id="[^"]*">\n?([\s\S]*?)\n?<\/pasted_content id="[^"]*">/g, "$1");

function resultText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content);
  return content.map((b) => (b?.type === "text" ? b.text : b?.type === "image" ? "[image]" : "")).filter(Boolean).join("\n");
}

function userString(model, text, ts) {
  text = unpaste(text);
  const cmd = tag(text, "command-name");
  if (cmd) {
    const args = tag(text, "command-args");
    return model.user(`${cmd.startsWith("/") ? cmd : "/" + cmd}${args ? " " + args : ""}`, { ts });
  }
  const out = tag(text, "local-command-stdout") ?? tag(text, "local-command-stderr");
  if (out != null) return out ? model.note(out, { ts, tone: "meta" }) : null;
  const bash = tag(text, "bash-input");
  if (bash != null) return model.user("! " + bash, { ts });
  const so = tag(text, "bash-stdout"), se = tag(text, "bash-stderr");
  if (so != null || se != null) {
    const body = [so, se].filter(Boolean).join("\n");
    return body ? model.note(body, { ts, tone: se ? "warn" : "meta" }) : null;
  }
  if (/^\[Request interrupted by user/.test(text)) return model.note("Interrupted", { ts, tone: "warn" });
  // Text pasted by `hc send` from another terminal arrives as <hc from="tN">…</hc>.
  const clean = stripReminders(text).replace(/^<hc\b[^>]*>([\s\S]*)<\/hc>$/, "$1").trim();
  if (!clean || /^<[a-z-]+[\s>]/.test(clean)) return null; // other harness wrappers
  return model.user(clean, { ts });
}

// A person's prompt (not a tool result, not Claude's own bookkeeping).
const isPrompt = (d) => {
  if (d.type !== "user" || d.isMeta) return false;
  const c = d.message?.content;
  return typeof c === "string" || (Array.isArray(c) && c.some((b) => b?.type === "text" || b?.type === "image"));
};

export const claude = {
  id: "claude",
  name: "Claude Code",
  // Lines worth decoding; everything else in the file is bookkeeping. A
  // message typed while Claude works is an attachment, a queued_command.
  filter: '"type":"(user|assistant|system|ai-title|queued_command)"',

  matches(app, programKey) {
    return app === "claude-code" || programKey === "claude";
  },

  // { pid, cwd } -> { file, sessionId } or null. io: { readTextFile, home }
  // Earlier conversations in the folder, from the prompt history.
  async sessions({ cwd }, io) {
    if (!cwd) return [];
    const dir = `${io.home}/.claude/projects/${cwd.replace(/[^a-zA-Z0-9]/g, "-")}`;
    const [r, ls] = await Promise.all([
      io.exec("sh", ["-c", 'tail -n 6000 "$HOME/.claude/history.jsonl" 2>/dev/null | grep -F "\\"project\\":\\"$1\\""', "sh", jsonText(cwd)], { timeout: 15000 }),
      io.exec("sh", ["-c", 'ls "$1" 2>/dev/null', "sh", dir], { timeout: 15000 }),
    ]);
    const have = new Set(ls.stdout.split("\n").map((f) => f.replace(/\.jsonl$/, "")));
    return claudeSessions(r.stdout.split("\n"), cwd, (id) => have.has(id));
  },
  resume: (s) => [{ send: `/resume ${s.id}` }],

  async locate({ pid }, io) {
    if (!pid) return null;
    const raw = await io.readTextFile(`${io.home}/.claude/sessions/${pid}.json`);
    if (!raw) return null;
    let s;
    try { s = JSON.parse(raw); } catch { return null; }
    if (!s.sessionId || !s.cwd) return null;
    const slug = s.cwd.replace(/[^a-zA-Z0-9]/g, "-");
    return { file: `${io.home}/.claude/projects/${slug}/${s.sessionId}.jsonl`, sessionId: s.sessionId, title: s.name ?? null };
  },

  // Records chain by parentUuid. A rewind (/rewind, Esc Esc) sends the next
  // prompt from an earlier record: the branch after it is dropped from view.
  // (Only a prompt can fork: parallel tool results each name their own call.)
  // Attachments chain too, so a message queued in a dropped branch goes with it.
  apply(model, d, state = {}) {
    if (!d || typeof d !== "object" || d.isSidechain || !d.uuid || !/^(user|assistant|system|attachment)$/.test(d.type)) return this.record(model, d);
    state.order ??= [];
    state.at ??= {};
    state.made ??= {};
    const p = d.parentUuid;
    if (isPrompt(d) && p && state.order.length && p !== state.order.at(-1) && p in state.at) {
      const cut = state.at[p] + 1;
      for (const u of state.order.slice(cut)) {
        for (const id of state.made[u] ?? []) model.remove(id);
        delete state.made[u];
        delete state.at[u];
      }
      state.order.length = cut;
    }
    const before = model.items.length;
    this.record(model, d);
    state.at[d.uuid] = state.order.length;
    state.order.push(d.uuid);
    const made = model.items.slice(before).map((i) => i.id);
    if (made.length) state.made[d.uuid] = made;
  },

  record(model, d) {
    if (!d || typeof d !== "object") return;
    if (d.isSidechain) return; // a subagent's own conversation
    const ts = d.timestamp ? Date.parse(d.timestamp) : undefined;

    if (d.type === "ai-title") { if (d.aiTitle) model.title = d.aiTitle; return; }

    // Sent while it was working: Claude reads it at its next step.
    if (d.type === "attachment") {
      const a = d.attachment;
      if (a?.type !== "queued_command") return;
      if (typeof a.prompt === "string") return userString(model, a.commandMode === "bash" ? `<bash-input>${a.prompt}</bash-input>` : a.prompt, ts);
      // Content blocks (text, images), as the VS Code extension queues them.
      if (Array.isArray(a.prompt)) return this.record(model, { type: "user", timestamp: d.timestamp, message: { role: "user", content: a.prompt } });
      return;
    }

    if (d.type === "system") {
      if (d.subtype === "compact_boundary") model.note("Conversation compacted", { ts, tone: "meta" });
      else if (d.subtype === "turn_duration" && d.durationMs) model.lastTurnMs = d.durationMs;
      else if (d.subtype === "api_error" || d.level === "error") model.note(d.content || "API error", { ts, tone: "error" });
      return;
    }

    const m = d.message;
    if (!m) return;

    if (d.type === "user") {
      if (d.isMeta || d.isCompactSummary || d.isVisibleInTranscriptOnly) return;
      if (typeof m.content === "string") return userString(model, m.content, ts);
      if (!Array.isArray(m.content)) return;
      const texts = [];
      const pics = [];
      for (const b of m.content) {
        if (b?.type === "tool_result") model.toolResult(b.tool_use_id, resultText(b.content), { error: b.is_error });
        else if (b?.type === "text") texts.push(b.text);
        else if (b?.type === "image") pics.push(b.source?.type === "base64" ? { data: b.source.data, media: b.source.media_type } : {});
      }
      const images = pics.length;
      const text = texts.join("\n");
      if (text || images) {
        if (/^\[Request interrupted by user/.test(text)) return model.note("Interrupted", { ts, tone: "warn" });
        const clean = stripReminders(unpaste(text));
        if (clean || images) model.user(clean, { ts, images: pics });
      }
      return;
    }

    if (d.type === "assistant") {
      if (m.model) model.model = m.model;
      // What the last request held: the context in use.
      const u = m.usage;
      if (u && typeof u.input_tokens === "number") {
        const used = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
        if (used !== model.context?.used) { model.context = { used, window: null }; model.version++; }
      }
      const blocks = Array.isArray(m.content) ? m.content : [];
      for (const b of blocks) {
        if (b?.type === "text") model.assistantText(b.text, { ts, group: m.id });
        else if (b?.type === "thinking") model.thinking(b.thinking, { ts });
        else if (b?.type === "tool_use") model.toolCall(b.id, b.name, b.input, { ts, summary: toolSummary(b.name, b.input) });
      }
    }
  },
};
