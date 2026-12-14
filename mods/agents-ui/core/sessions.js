// Earlier conversations in a folder, from what each agent keeps anyway.
// Each answers [{ id, title, at }] (at: epoch ms), newest first. Pure.

const by = (rows) => [...rows.values()].sort((a, b) => b.at - a.at);
const short = (t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
// A prompt as a title: without image stand-ins and attached files' paths.
const titled = (t) => short(String(t ?? "").replace(/\[Image #\d+\]/g, " ").replace(/(^|\s)"?(?:\/[^\s"]+\/|[A-Za-z]:[\\/][^\s"]+[\\/])[^\s"]+"?/g, " "));

// Claude Code: ~/.claude/history.jsonl, one line per prompt typed:
// { display, timestamp, project, sessionId }. The title is the first prompt
// that isn't a / command; sessions with none (only commands) are left out,
// as are those whose transcript is gone (`exists(id)`).
export function claudeSessions(lines, cwd, exists = () => true) {
  const out = new Map();
  for (const line of lines) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (!d?.sessionId || d.project !== cwd) continue;
    const s = out.get(d.sessionId) ?? { id: d.sessionId, title: null, at: 0 };
    const text = titled(d.display);
    if (!s.title && text && !text.startsWith("/")) s.title = text;
    s.at = Math.max(s.at, Number(d.timestamp) || 0);
    out.set(d.sessionId, s);
  }
  return by(out).filter((s) => s.title && exists(s.id)).map((s) => ({ id: s.id, title: s.title, at: s.at }));
}

// Codex: "<mtime seconds>\t<thread id>" per rollout of the folder, and
// ~/.codex/session_index.jsonl ({ id, thread_name }, the last name wins).
export function codexSessions(rolloutRows, indexLines) {
  const names = new Map();
  for (const line of indexLines) {
    try { const d = JSON.parse(line); if (d?.id && d.thread_name) names.set(d.id, short(d.thread_name)); } catch {}
  }
  const out = new Map();
  for (const row of rolloutRows) {
    const [secs, id] = row.split("\t");
    if (!id) continue;
    const at = Number(secs) * 1000 || 0;
    const s = out.get(id);
    if (!s || at > s.at) out.set(id, { id, title: names.get(id) ?? "Untitled", at });
  }
  return by(out);
}

// omp: "<mtime seconds>\t<first two lines>" per session file: a title record,
// then { type: "session", id }.
export function ompSessions(rows) {
  const out = new Map();
  for (const row of rows) {
    const [secs, ...rest] = row.split("\t");
    let id = null, title = null;
    for (const part of rest.join("\t").split("\u0001")) {
      try {
        const d = JSON.parse(part);
        if (d?.type === "title") title = short(d.title) || null;
        if (d?.type === "session") { id = d.id ?? null; title ??= short(d.title) || null; }
      } catch {}
    }
    if (id) out.set(id, { id, title: title ?? "Untitled", at: Number(secs) * 1000 || 0 });
  }
  return by(out);
}
