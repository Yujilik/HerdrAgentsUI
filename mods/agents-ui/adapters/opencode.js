// OpenCode. A background service owns ~/.local/share/opencode/opencode.db;
// a session is rows of `session_message` (ordered by `seq`) whose assistant
// parts are inline in `data.content` or in `session_part` rows. Rows are
// rewritten in place while a reply streams, so this adapter polls: when the
// session's newest `time_updated` moves, it rebuilds the chat with stable ids.
// See docs/agent-formats.md §3. `applyMessage` is pure.

import { toolSummary } from "../core/tools.js";

const DB = (home) => `${home}/.local/share/opencode/opencode.db`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

// Read-only queries, as JSON rows: with the sqlite3 program, else Node's own
// SQLite (22.13 and newer), which OpenCode installed through npm brings along.
const NODE_SQL = `const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.argv[1], { readOnly: true });
process.stdout.write(JSON.stringify(db.prepare(process.argv[2]).all()));`;
const SQL = `
db=$1; query=$2
if command -v sqlite3 >/dev/null 2>&1; then exec sqlite3 -json "file:$db?mode=ro" "$query"; fi
if command -v node >/dev/null 2>&1; then exec node --no-warnings -e "$3" "$db" "$query"; fi
echo "Reading OpenCode's sessions needs sqlite3 or Node.js 22.13+" >&2; exit 127`;

async function sql(io, query) {
  const r = await io.exec("sh", ["-c", SQL, "sh", DB(io.home), query, NODE_SQL], { timeout: 15000 });
  if (r.code !== 0) {
    const err = r.stderr.trim();
    throw new Error(/node:sqlite|ERR_UNKNOWN_BUILTIN_MODULE/.test(err) ? "Reading OpenCode's sessions needs sqlite3 or Node.js 22.13+" : (err.split("\n").find((l) => /^\w*Error\b/.test(l)) ?? err.split("\n")[0]) || "Couldn't read OpenCode's sessions");
  }
  return r.stdout.trim() ? JSON.parse(r.stdout) : [];
}

// OpenCode keeps a folder as it was given (C:/Users/... on Windows, where
// Herdr says C:\Users\...): its spellings, for `directory in (...)`.
export function folderSpellings(cwd) {
  if (!/^[A-Za-z]:/.test(cwd)) return [cwd];
  const out = new Set();
  for (const p of [cwd, cwd.replace(/\\/g, "/"), cwd.replace(/\//g, "\\")]) {
    out.add(p[0].toUpperCase() + p.slice(1));
    out.add(p[0].toLowerCase() + p.slice(1));
  }
  return [...out];
}
const inFolder = (cwd) => `directory in (${folderSpellings(String(cwd)).map(q).join(", ")})`;

// `opencode -s <id>` / `--session <id>` names its session.
export function sessionArg(argv) {
  if (!Array.isArray(argv)) return null;
  const i = argv.findIndex((a) => a === "-s" || a === "--session");
  return i >= 0 && /^ses_/.test(argv[i + 1] ?? "") ? argv[i + 1] : null;
}

const partText = (content) => (Array.isArray(content) ? content : [])
  .map((c) => (c?.type === "text" ? c.text : c?.type === "file" ? `[${c.name ?? c.uri ?? "file"}]` : "")).filter(Boolean).join("\n");

// One `session_message` row (data parsed) and its part rows, onto the model.
export function applyMessage(model, row, parts = []) {
  const d = row.data ?? {};
  const ts = d.time?.created ?? row.time_created;
  const id = row.id;
  switch (row.type) {
    case "user": {
      const images = (d.files ?? []).filter((f) => String(f?.mime ?? "").startsWith("image/")).map(() => ({}));
      model.user(d.text ?? "", { ts, images, id });
      return;
    }
    case "assistant": {
      if (d.model?.id) model.model = d.model.id;
      const content = Array.isArray(d.content) && d.content.length ? d.content : parts;
      content.forEach((p, i) => {
        const pid = `${id}:${i}`;
        if (p?.type === "text") model.assistantText(p.text, { ts, group: id, id: pid });
        else if (p?.type === "reasoning") model.thinking(p.text, { ts, id: pid });
        else if (p?.type === "tool") {
          const st = p.state ?? {};
          const input = typeof st.input === "string" ? json(st.input) ?? st.input : st.input ?? null;
          const callId = p.id ?? p.call_id ?? pid;
          model.toolCall(callId, p.name, input, { ts, summary: toolSummary(p.name, input), id: pid });
          if (st.status === "completed" || st.status === "error")
            model.toolResult(callId, partText(st.content) || (st.error ? String(st.error) : ""), { error: st.status === "error" });
        }
      });
      if (d.error) model.note(typeof d.error === "string" ? d.error : d.error.message ?? d.error.data?.message ?? "The model returned an error", { ts, tone: "error", id: `${id}:err` });
      return;
    }
    case "shell": {
      const input = { command: d.command ?? "" };
      model.toolCall(id, "shell", input, { ts, summary: toolSummary("shell", input), id });
      if (d.status && d.status !== "running") model.toolResult(id, d.output ?? "", { error: (d.exit ?? 0) !== 0 || d.status !== "exited" });
      return;
    }
    case "compaction":
      model.note("Conversation compacted", { ts, tone: "meta", id });
      return;
    case "idle":
      if (d.outcome === "interrupted") model.note("Interrupted", { ts, tone: "warn", id });
      else if (d.outcome === "failed") model.note(d.error?.message ?? d.error ?? "The turn failed", { ts, tone: "error", id });
      return;
  }
}

export const opencode = {
  id: "opencode",
  name: "OpenCode",

  matches(app, programKey) {
    return app === "opencode" || programKey === "opencode";
  },

  // The session named on the command line, else the one most recently used in
  // this folder since the terminal started (a fresh TUI has none until you write).
  async sessions({ cwd }, io) {
    if (!cwd) return [];
    const rows = await sql(io, `select id, title, time_updated from session_v2 where ${inFolder(cwd)} and parent_id is null and time_archived is null order by time_updated desc limit 40`);
    return rows.map((r) => ({ id: r.id, title: r.title || "Untitled", at: Number(r.time_updated) || 0 }));
  },
  // Its /sessions takes no id: chat.js picks from its dialog.

  async locate({ cwd, argv, created, title }, io) {
    if (!cwd) return null;
    // Its terminal's title names the session it shows: "OC | <title>".
    const shown = /^OC \| (.+?)…?$/.exec(title ?? "")?.[1];
    if (shown) {
      const rows = await sql(io, `select id from session_v2 where ${inFolder(cwd)} and parent_id is null and time_archived is null
        and substr(title, 1, ${[...shown].length}) = ${q(shown)} order by time_updated desc limit 1`);
      if (rows[0]?.id) return { key: rows[0].id, sessionId: rows[0].id };
    }
    const named = sessionArg(argv);
    if (named) return { key: named, sessionId: named };
    const since = Math.max(0, (created ?? 0) - 5000);
    const rows = await sql(io, `select id from session_v2 where ${inFolder(cwd)} and parent_id is null and time_archived is null
      and max(coalesce(time_viewed,0), time_updated) >= ${since} order by max(coalesce(time_viewed,0), time_updated) desc limit 1`);
    return rows[0]?.id ? { key: rows[0].id, sessionId: rows[0].id } : null;
  },

  async poll(s, model, io) {
    const sid = q(s.sessionId);
    const [stamp] = await sql(io, `select (select max(time_updated) from session_message where session_id=${sid}) m,
      (select max(time_updated) from session_part where session_id=${sid}) p,
      (select title from session_v2 where id=${sid}) title`);
    const key = `${stamp?.m}|${stamp?.p}|${stamp?.title}`;
    if (s.state.stamp === key) return false;
    s.state.stamp = key;
    const rows = (await sql(io, `select id, type, seq, time_created, data from session_message where session_id=${sid} order by seq desc limit 400`)).reverse();
    const partRows = await sql(io, `select message_id, ordinal, type, data from session_part where session_id=${sid} order by message_id, ordinal`);
    const parts = new Map();
    for (const p of partRows) {
      if (!parts.has(p.message_id)) parts.set(p.message_id, []);
      parts.get(p.message_id).push({ type: p.type, ...(json(p.data) ?? {}) });
    }
    model.reset();
    model.title = stamp?.title ?? null;
    for (const r of rows) applyMessage(model, { ...r, data: json(r.data) ?? {} }, parts.get(r.id) ?? []);
    return true;
  },
};
