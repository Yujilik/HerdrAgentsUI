// What the agent is writing right now, read off its screen: agents put a
// reply in their transcript only once a block is done, so a long answer
// would otherwise appear all at once. Also the activity line ("Pondering…
// 12s · ↓ 1.2k tokens"). Pure (tested under Node).

const RULE = /^\s*─{8,}/;
// Claude Code's spinner: "✻ Pondering… (12s · ↓ 1.2k tokens · thinking)".
const CLAUDE_SPIN = /^([✻✽✶✳✢·*∗])\s+([^\s(][^(]*?…)\s*(?:\((.*)\))?\s*$/;
// Codex: "• Working (5s • esc to interrupt)", "◦ Thinking (3s …)".
const CODEX_SPIN = /^[•◦]\s+(Working|Thinking|Planning|Reasoning|Running|Exploring)\b[^()]*\((.*)\)\s*$/;
const CLAUDE_TOOL = /^⏺\s+[\w.:-]+\(.*\)\s*$/;

const tidy = (screen) => String(screen ?? "").split("\n").filter((l) => !/^\[hc\]/.test(l)).map((l) => l.replace(/\s+$/, ""));

// Lines a terminal wrapped become one again: a line carries on in the next
// when the next one's first word wouldn't have fitted on it. The wrap width is
// the text's width on screen (`width`), or the widest line, if wider.
function unwrap(lines, width = 0) {
  const w = Math.max(width, ...lines.map((l) => l.length));
  const out = [];
  let last = ""; // the previous line as drawn
  for (const l of lines) {
    const word = l.trim().split(/\s+/)[0] ?? "";
    const item = /^\s*(?:[-*•]|\d+[.)])\s/.test(l);
    if (l.trim() && last.trim() && !item && last.length + 1 + word.length > w) out[out.length - 1] += " " + l.trim();
    else out.push(l.trim() ? l : "");
    last = l;
  }
  while (out.length && !out.at(-1).trim()) out.pop();
  return out.join("\n").trim();
}

function claudeLive(lines) {
  // Above the message box (its top rule is the second-last rule).
  const rules = lines.map((l, i) => (RULE.test(l) ? i : -1)).filter((i) => i >= 0);
  const width = (rules.length ? lines[rules.at(-1)].length : 120) - 2;
  const end = rules.length >= 2 ? rules.at(-2) : rules.length ? rules.at(-1) : lines.length;
  const above = lines.slice(0, end);
  let activity = null;
  for (let i = above.length - 1; i >= 0 && i >= above.length - 6; i--) {
    const m = CLAUDE_SPIN.exec(above[i]);
    if (m && !/^(Brewed|Baked|Churned|Cooked|Worked|Crunched|Sautéed|Cogitated)\b.* for /.test(m[2])) { activity = { word: m[2], detail: m[3] ?? null }; break; }
  }
  const lastUser = above.findLastIndex((l) => /^❯\s/.test(l));
  const lastDot = above.findLastIndex((l) => /^⏺(\s|$)/.test(l));
  if (lastDot < 0 || lastDot < lastUser) return { text: null, activity };
  if (CLAUDE_TOOL.test(above[lastDot]) || /^\s+⎿/.test(above[lastDot + 1] ?? "")) return { text: null, activity };
  const body = [];
  for (let i = lastDot; i < above.length; i++) {
    const l = above[i];
    if (i > lastDot && (CLAUDE_SPIN.test(l) || /^\s+⎿/.test(l) || /^[❯⏺]/.test(l))) break;
    body.push(i === lastDot ? l.replace(/^⏺\s?/, "") : l.replace(/^ {2}/, ""));
  }
  return { text: unwrap(body, width) || null, activity };
}

function codexLive(all) {
  // Above its box: the last "› " line is the box itself, not your message.
  const boxAt = all.findLastIndex((l) => /^›/.test(l));
  const lines = boxAt >= 0 ? all.slice(0, boxAt) : all;
  let activity = null;
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 12; i--) {
    const m = CODEX_SPIN.exec(lines[i]);
    if (m) { activity = { word: m[1] + "…", detail: m[2].replace(/\s*•?\s*esc to interrupt\s*/, "").trim() || null }; break; }
  }
  const lastUser = lines.findLastIndex((l) => /^›\s/.test(l) && !/^›\s*$/.test(l));
  const width = Math.max(...all.map((l) => l.length)) - 4;
  let start = -1;
  for (let i = lines.length - 1; i > lastUser; i--) {
    if (/^•\s/.test(lines[i]) && !CODEX_SPIN.test(lines[i])) { start = i; break; }
  }
  // Your message and the reply's first line scrolled away: the reply fills the screen.
  const top = start < 0 && lastUser < 0;
  if (top) start = lines.findIndex((l) => /^ {2}\S/.test(l));
  if (start < 0 || (!top && /^•\s+(Ran|Explored|Edited|Added|Deleted|Read|Searched|Updated Plan|Called|Waited)\b/.test(lines[start]))) return { text: null, activity };
  const body = [];
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (i > start && (/^[•◦›]/.test(l) || CODEX_SPIN.test(l) || /^\s*[─━]{8,}/.test(l))) break;
    body.push(i === start && !top ? l.replace(/^•\s?/, "") : l.replace(/^ {2}/, ""));
  }
  return { text: unwrap(body, width) || null, activity };
}

// OpenCode: messages hang off "┃" bars, the reply is indented under them, and
// the box at the bottom ends in "╹▀▀▀". Between your last message and the box:
// "+ 2 thoughts" and "Build · model · 8s" lines, tools, the "⠴ Thinking…"
// spinner, and the text being written last.
const OC_MARK = /^\s*(?:\+ \d+ \w|[\u2800-\u28ff]|[→✓✗✕⚙$●◆◇▶►✱⏺•]\s)/;
const OC_FOOT = / · \d+(?:\.\d+)?m?s(?: · |$)/;

function opencodeLive(all) {
  const bottom = all.findLastIndex((l) => /^\s*╹▀/.test(l));
  if (bottom < 0) return { text: null, activity: null };
  // A wide terminal gets a sidebar on the right: keep to the box's width.
  const right = all[bottom].lastIndexOf("▀") + 1;
  const lines = all.map((l) => l.slice(0, right).replace(/\s+$/, ""));
  const width = 0; // its margins vary: the widest line tells
  let box = bottom;
  while (box > 0 && /^\s*┃/.test(lines[box - 1])) box--;
  const above = lines.slice(0, box);
  const lastUser = above.findLastIndex((l) => /^\s*┃/.test(l));
  let activity = null;
  let body = [];
  for (let i = lastUser + 1; i < above.length; i++) {
    const l = above[i];
    const spin = /^\s*[\u2800-\u28ff]\s+(.+?)\s*$/.exec(l);
    if (spin) { activity = { word: spin[1], detail: null }; body = []; continue; }
    if (OC_MARK.test(l) || OC_FOOT.test(l)) { body = []; continue; }
    body.push(l.replace(/^ {5}/, ""));
  }
  while (body.length && !body[0].trim()) body.shift();
  return { text: unwrap(body, width) || null, activity };
}

// omp draws your message, its thinking and its reply alike (only colour tells
// them apart), so what follows your message is shown as a preview, thinking
// and all, until the transcript has the reply. Its status line: "Esc Working…".
function ompLive(lines, lastUser) {
  const status = lines.findLastIndex((l) => /^\s+Esc\s+\S/.test(l));
  const foot = lines.findLastIndex((l) => / > \[\w+\] /.test(l));
  const end = status >= 0 ? status : foot >= 0 ? foot : -1;
  if (end < 0) return { text: null, activity: null };
  let activity = null;
  if (status >= 0) {
    const word = lines[status].replace(/^\s+Esc\s+/, "").split(/\s{2,}/)[0].trim();
    const secs = /^\s*\S\s+(\d+(?:\.\d+)?m?s)\s+>/.exec(lines[status + 1] ?? "");
    activity = { word, detail: secs ? secs[1] : null };
  }
  const head = String(lastUser ?? "").split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 40) ?? "";
  const at = head ? lines.slice(0, end).findLastIndex((l) => l.trim().startsWith(head)) : -1;
  // Your message scrolled away: all of the screen is the reply. Not found and
  // the start banner still there: nothing written yet.
  if (at < 0 && lines.slice(0, end).some((l) => /^\s+v\d+\.\d+\.\d+\s*$/.test(l))) return { text: null, activity };
  const width = Math.max(...lines.map((l) => l.length)) - 2;
  let body = [];
  for (let i = at + 1; i < end; i++) {
    const l = lines[i];
    if (/^\s*[╭╰│├└┌┃]/.test(l)) { body = []; continue; }
    body.push(l.replace(/^ /, ""));
  }
  while (body.length && !body[0].trim()) body.shift();
  return { text: unwrap(body, width) || null, activity, preview: true };
}

// { text, activity: { word, detail }, preview? } — text and activity may be
// null. `lastUser`: your last message, which omp's screen can't tell apart.
export function liveOf(kind, screen, { lastUser = null } = {}) {
  const lines = tidy(screen);
  if (kind === "claude") return claudeLive(lines);
  if (kind === "codex") return codexLive(lines);
  if (kind === "opencode") return opencodeLive(lines);
  if (kind === "omp") return ompLive(lines, lastUser);
  return { text: null, activity: null };
}

// True when the transcript already holds (the start of) what the screen shows.
export function caughtUp(live, last) {
  const norm = (s) => String(s ?? "").replace(/[`*_#>\s]+/g, " ").trim().toLowerCase();
  const a = norm(live), b = norm(last);
  if (!a) return true;
  return b.length > 0 && (b.startsWith(a.slice(0, 60)) || b.includes(a.slice(0, 60)));
}
