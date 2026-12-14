// Codex CLI. Each thread is a rollout file
import { codexSessions } from "../core/sessions.js";
import { permOf } from "../core/controls.js";
// ~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<threadId>.jsonl of
// {timestamp, ordinal, type, payload} records. The chat comes from the
// normalized `event_msg/item_completed` items; raw `response_item` tool calls
// only stand in for a call until its items arrive. See docs/agent-formats.md §2.
// Pure except for `locate`, which gets its I/O passed in.

import { toolSummary } from "../core/tools.js";

// A value as it reads inside a JSON string (C:\\Users on Windows), for grep -F over JSONL.
const jsonText = (s) => JSON.stringify(String(s ?? "")).slice(1, -1);
// A Windows folder with its drive letter's other case (C:\\x -> c:\\x): Codex
// may write either. (Git for Windows' grep -iF aborts, so both are matched.)
const otherDrive = (cwd) => String(cwd ?? "").replace(/^([A-Za-z])(?=:[\\/])/, (d) => (d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()));

// The rollout a Codex process has open, else the one it resumed, else the
// newest for its folder. A rewind (Esc Esc) starts a new segment of the
// thread, rollout-<time>-<thread>_<segment>.jsonl, so `resume` names a thread.
const FIND = `
pid=$1; cwd=$2; want=$3; name=$4 # cwd and name as JSON writes them
alt=\${5:-$2} # the folder with its drive letter's other case (Codex may write c: for C:)
kids=$(pgrep -P "$pid" 2>/dev/null); grand=$(for c in $kids; do pgrep -P "$c" 2>/dev/null; done)
for p in $pid $kids $grand; do
  f=$(lsof -p "$p" -Fn 2>/dev/null | sed -n 's/^n\\(.*\\/sessions\\/.*\\/rollout-.*\\.jsonl\\)$/\\1/p' | head -1)
  [ -n "$f" ] && { echo "$f"; exit 0; }
done
# The thread its terminal's title names ("<thread name> | <folder>").
if [ -n "$name" ]; then
  ids=$(grep -F "\\"thread_name\\":\\"$name\\"" "$HOME/.codex/session_index.jsonl" 2>/dev/null | sed -n 's/^{"id":"\\([^"]*\\)".*/\\1/p' | sort -u)
  found=$(for id in $ids; do ls "$HOME"/.codex/sessions/*/*/*/rollout-*-"$id".jsonl "$HOME"/.codex/sessions/*/*/*/rollout-*-"$id"_*.jsonl 2>/dev/null; done | xargs ls -t 2>/dev/null | while read -r f; do
    head -c 4000 "$f" | head -n 1 | grep -qF -e "\\"cwd\\":\\"$cwd\\"" -e "\\"cwd\\":\\"$alt\\"" && { echo "$f"; break; }
  done)
  [ -n "$found" ] && { echo "$found"; exit 0; }
fi
if [ -n "$want" ]; then ls -t "$HOME"/.codex/sessions/*/*/*/rollout-*-"$want".jsonl "$HOME"/.codex/sessions/*/*/*/rollout-*-"$want"_*.jsonl 2>/dev/null | head -1; exit 0; fi
ls -t "$HOME"/.codex/sessions/*/*/*/rollout-*.jsonl 2>/dev/null | head -20 | while read -r f; do
  head -n 1 "$f" | grep -qF -e "\\"cwd\\":\\"$cwd\\"" -e "\\"cwd\\":\\"$alt\\"" && { echo "$f"; break; }
done
`;

// Every segment of the thread a rollout belongs to: "<name>\t<first ordinal>\t<path>".
const SEGMENTS = `
b=$(basename "$1" .jsonl); th=\${b#rollout-*T??-??-??-}; th=\${th%%_*}
for g in "$HOME"/.codex/sessions/*/*/*/rollout-*-"$th".jsonl "$HOME"/.codex/sessions/*/*/*/rollout-*-"$th"_*.jsonl; do
  [ -f "$g" ] || continue
  printf '%s\t%s\t%s\n' "$(basename "$g")" "$(head -c 400 "$g" | grep -o '"ordinal":[0-9]*' | head -1 | cut -d: -f2)" "$g"
done | sort
`;

// What comes before a segment: a segment starts at the ordinal its rewind cut
// back to, so each earlier one counts up to the lowest start after it.
// `rows` are [name, firstOrdinal, path] in time order. Answers [{ file, until }].
export function segmentsBefore(rows, file) {
  const at = rows.findIndex((r) => r[2] === file);
  if (at <= 0) return [];
  const start = rows.slice(0, at + 1).map((r) => (r[1] === "" || r[1] == null ? NaN : Number(r[1])));
  if (start.some((n) => Number.isNaN(n))) return [];
  const out = [];
  for (let i = 0; i < at; i++) {
    const until = Math.min(...start.slice(i + 1));
    if (until > start[i]) out.push({ file: rows[i][2], until });
  }
  return out;
}

// The folder's rollouts: "<mtime seconds>\t<thread id>".
const LIST = `
cwd=$1; alt=\${2:-$1} # see FIND
ls -t "$HOME"/.codex/sessions/*/*/*/rollout-*.jsonl 2>/dev/null | head -400 | while read -r f; do
  head -c 4000 "$f" | head -n 1 | grep -qF -e "\\"cwd\\":\\"$cwd\\"" -e "\\"cwd\\":\\"$alt\\"" || continue
  b=$(basename "$f" .jsonl); th=\${b#rollout-*T??-??-??-}; th=\${th%%_*}
  printf '%s\t%s\n' "$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f")" "$th"
done
`;

// Codex titles its terminal "<thread name> | <folder>".
export function threadName(title, cwd) {
  const m = /^(.+) \| ([^|]+)$/.exec(String(title ?? "").trim());
  if (!m) return null;
  const folder = String(cwd ?? "").split("/").filter(Boolean).pop();
  return folder && m[2].trim() !== folder ? null : m[1].trim() || null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// `codex resume <id>` names its thread.
export function resumeId(argv) {
  if (!Array.isArray(argv)) return null;
  const i = argv.findIndex((a) => a === "resume" || a === "--resume");
  return i >= 0 && UUID.test(argv[i + 1] ?? "") ? argv[i + 1] : null;
}

const texts = (content) => (Array.isArray(content) ? content : [])
  .map((c) => (typeof c === "string" ? c : c?.text ?? "")).filter(Boolean).join("\n");

function outputText(output) {
  if (typeof output === "string") return output;
  if (Array.isArray(output)) return texts(output);
  return output == null ? "" : JSON.stringify(output);
}

// A semantic item replaces the placeholder of the raw call that produced it.
function replacePlaceholder(model, state) {
  const open = state.open;
  if (!open) return;
  const it = model.tools.get(open);
  if (it) model.remove(it.id);
  state.replaced.add(open);
  state.open = null;
}

function item(model, it, ts, state) {
  switch (it?.type) {
    case "UserMessage": {
      const text = texts((it.content ?? []).filter((c) => c?.type === "text"));
      const images = (it.content ?? []).filter((c) => c?.type === "image" || c?.type === "LocalImage" || c?.type === "Image").map((c) => {
        const url = c.image_url ?? c.url ?? "";
        const m = /^data:([^;]+);base64,(.*)$/s.exec(url);
        return m ? { data: m[2], media: m[1] } : c.path ? { path: c.path } : {};
      });
      return model.user(text, { ts, images });
    }
    case "AgentMessage":
      return model.assistantText(texts(it.content), { ts, group: it.id });
    case "Reasoning": {
      const text = [...(it.summary_text ?? []), ...(it.raw_content ?? [])].map((x) => (typeof x === "string" ? x : x?.text ?? "")).join("\n");
      return model.thinking(text, { ts });
    }
    case "CommandExecution": {
      replacePlaceholder(model, state);
      const cmd = Array.isArray(it.command) ? it.command.at(-1) : it.command;
      const input = { command: cmd };
      model.toolCall(it.id, "shell", input, { ts, summary: toolSummary("shell", input) });
      return model.toolResult(it.id, it.aggregated_output ?? "", { error: it.exit_code != null && it.exit_code !== 0 });
    }
    case "FileChange": {
      replacePlaceholder(model, state);
      const changes = it.changes && typeof it.changes === "object" ? it.changes : {};
      const paths = Object.keys(changes);
      const input = { path: paths[0] ?? "", changes };
      const summary = paths.length > 1 ? `${paths.length} files` : toolSummary("edit", input);
      model.toolCall(it.id, "edit", input, { ts, summary });
      const diff = paths.map((p) => `${changes[p]?.type ?? "update"} ${p}\n${changes[p]?.unified_diff ?? ""}`).join("\n");
      return model.toolResult(it.id, diff, { error: it.status === "failed" });
    }
    case "McpToolCall": {
      replacePlaceholder(model, state);
      const name = `mcp__${it.server}__${it.tool}`;
      model.toolCall(it.id, name, it.arguments ?? null, { ts, summary: toolSummary(it.tool, it.arguments) });
      return model.toolResult(it.id, outputText(it.result?.content ?? it.error ?? ""), { error: it.status === "failed" || !!it.error });
    }
    case "WebSearch": {
      replacePlaceholder(model, state);
      model.toolCall(it.id, "web_search", { query: it.query }, { ts, summary: toolSummary("web_search", { query: it.query }) });
      return model.toolResult(it.id, "");
    }
    case "ContextCompaction":
      return model.note("Conversation compacted", { ts, tone: "meta" });
  }
  return null;
}

export const codex = {
  id: "codex",
  name: "Codex",
  filter: '"type":"(event_msg|response_item|turn_context)"',

  matches(app, programKey) {
    return app === "codex" || programKey === "codex";
  },

  async sessions({ cwd }, io) {
    if (!cwd) return [];
    const [list, index] = await Promise.all([
      io.exec("sh", ["-c", LIST, "sh", jsonText(cwd), jsonText(otherDrive(cwd))], { timeout: 20000 }),
      io.exec("sh", ["-c", 'tail -n 4000 "$HOME/.codex/session_index.jsonl" 2>/dev/null'], { timeout: 15000 }),
    ]);
    return codexSessions(list.stdout.split("\n").filter(Boolean), index.stdout.split("\n"));
  },
  resume: (s) => [{ send: `/resume ${s.id}` }],

  async locate({ pid, cwd, argv, title }, io) {
    if (!pid) return null;
    const name = threadName(title, cwd);
    const r = await io.exec("sh", ["-c", FIND, "sh", String(pid), jsonText(cwd), resumeId(argv) ?? "", name ? jsonText(name) : "", jsonText(otherDrive(cwd))], { timeout: 15000 });
    const file = r.stdout.trim().split("\n")[0];
    if (!file) return null;
    const seg = await io.exec("sh", ["-c", SEGMENTS, "sh", file], { timeout: 15000 });
    const rows = seg.stdout.split("\n").filter(Boolean).map((l) => l.split("\t"));
    const before = segmentsBefore(rows, file).map((b) => ({ file: b.file, keep: (d) => !(d?.ordinal >= b.until) }));
    return { file, before };
  },

  apply(model, d, state = {}) {
    const p = d?.payload;
    if (!p) return;
    state.replaced ??= new Set();
    const ts = d.timestamp ? Date.parse(d.timestamp) : undefined;

    if (d.type === "turn_context") {
      if (p.model) model.model = p.model;
      const perm = permOf(p);
      if (perm && perm !== model.perm) { model.perm = perm; model.version++; }
      return;
    }

    if (d.type === "response_item") {
      if (p.type === "custom_tool_call" || p.type === "function_call") {
        const input = p.type === "custom_tool_call" ? p.input : (() => { try { return JSON.parse(p.arguments); } catch { return p.arguments; } })();
        model.toolCall(p.call_id, p.name, input, { ts, summary: toolSummary(p.name, input) });
        state.open = p.call_id;
      } else if (p.type === "custom_tool_call_output" || p.type === "function_call_output") {
        if (state.open === p.call_id) state.open = null;
        if (!state.replaced.has(p.call_id)) model.toolResult(p.call_id, outputText(p.output));
      }
      return;
    }

    if (d.type !== "event_msg") return;
    if (p.type === "item_completed") return item(model, p.item, ts, state);
    if (p.type === "task_complete" && p.duration_ms) model.lastTurnMs = p.duration_ms;
    // The usage limit Codex is counting against: { percent, window (minutes), resets (s) }.
    // A goal set, paused or met: { text, state } for the composer's goal line.
    if (p.type === "thread_goal_updated" && p.goal) {
      const g = { text: p.goal.objective ?? null, state: String(p.goal.status ?? "active").toLowerCase() };
      if (JSON.stringify(g) !== JSON.stringify(model.goal)) { model.goal = g.state === "cleared" ? null : g; model.version++; }
      return;
    }
    const rl = p.type === "token_count" ? p.rate_limits?.primary : null;
    if (rl && typeof rl.used_percent === "number") {
      const next = { percent: rl.used_percent, window: rl.window_minutes ?? null, resets: rl.resets_at ?? null };
      if (JSON.stringify(next) !== JSON.stringify(model.limit)) { model.limit = next; model.version++; }
    }
    else if (p.type === "turn_aborted") model.note("Interrupted", { ts, tone: "warn" });
    // The context in use: the last request's tokens in the model's window.
    const info = p.type === "token_count" ? p.info : null;
    if (info?.last_token_usage && info.model_context_window) {
      const used = info.last_token_usage.total_tokens ?? 0;
      if (used !== model.context?.used) { model.context = { used, window: info.model_context_window }; model.version++; }
    }
    // The plan it keeps (update_plan): { explanation, plan: [{ step, status }] }.
    if (p.type === "plan_update" && Array.isArray(p.plan)) {
      const id = `plan-${(state.plans = (state.plans ?? 0) + 1)}`;
      model.toolCall(id, "update_plan", { explanation: p.explanation ?? null, plan: p.plan }, { ts, summary: "updated the plan" });
      model.toolResult(id, "");
    }
  },
};
