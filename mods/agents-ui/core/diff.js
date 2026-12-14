// File edits as line diffs to draw. Each agent describes an edit its own
// way: Claude Code (Edit, MultiEdit, Write), OpenCode (edit, write), omp
// (edit, write), Codex (a FileChange's unified diffs, or apply_patch text).
// Pure, so the tests run it under Node.

const MAX_LINES = 400; // drawn per file; the rest is counted
const CONTEXT = 3; // unchanged lines kept around a change

const pick = (o, keys) => { for (const k of keys) if (typeof o?.[k] === "string") return o[k]; return null; };
const PATH = ["file_path", "filePath", "path", "file", "target_file"];
const OLD = ["old_string", "oldString", "old_text", "oldText", "old"];
const NEW = ["new_string", "newString", "new_text", "newText", "new"];
const BODY = ["content", "contents", "text", "file_text"];

const splitLines = (s) => { const l = String(s ?? "").split("\n"); if (l.at(-1) === "") l.pop(); return l; };

// Line diff of two texts: [{ k: " " | "-" | "+", text }]. An LCS when it is
// small enough, else all of the old then all of the new.
export function lineDiff(a, b) {
  const A = splitLines(a), B = splitLines(b);
  let p = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let s = 0;
  while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
  const a2 = A.slice(p, A.length - s), b2 = B.slice(p, B.length - s);
  const mid = [];
  if (a2.length * b2.length <= 250000) {
    const n = a2.length, m = b2.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a2[i] === b2[j]) { mid.push({ k: " ", text: a2[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) mid.push({ k: "-", text: a2[i++] });
      else mid.push({ k: "+", text: b2[j++] });
    }
    while (i < n) mid.push({ k: "-", text: a2[i++] });
    while (j < m) mid.push({ k: "+", text: b2[j++] });
  } else {
    for (const t of a2) mid.push({ k: "-", text: t });
    for (const t of b2) mid.push({ k: "+", text: t });
  }
  return [...A.slice(0, p).map((text) => ({ k: " ", text })), ...mid, ...A.slice(A.length - s).map((text) => ({ k: " ", text }))];
}

// Keeps CONTEXT unchanged lines around each change; a longer run becomes
// one { k: "@", text: "N unchanged lines" } marker.
export function fold(lines) {
  const keep = lines.map(() => false);
  lines.forEach((l, i) => {
    if (l.k === " " || l.k === "@") return;
    for (let d = -CONTEXT; d <= CONTEXT; d++) if (lines[i + d]) keep[i + d] = true;
  });
  const out = [];
  let run = 0;
  const flush = () => { if (run) out.push({ k: "@", text: `${run} unchanged line${run === 1 ? "" : "s"}` }); run = 0; };
  lines.forEach((l, i) => { if (keep[i] || l.k === "@") { flush(); out.push(l); } else run++; });
  flush();
  return out;
}

// A unified diff's hunks as lines (headers dropped, "@@" kept as markers).
export function parseUnified(text) {
  const out = [];
  for (const l of String(text ?? "").split("\n")) {
    if (/^(---|\+\+\+|diff |index |\\ No newline)/.test(l)) continue;
    if (l.startsWith("@@")) { if (out.length) out.push({ k: "@", text: "⋯" }); continue; }
    if (l[0] === "+" || l[0] === "-" || l[0] === " ") out.push({ k: l[0], text: l.slice(1) });
  }
  return out;
}

// apply_patch text: "*** Update File: p", "*** Add File: p", "*** Delete File: p".
function parsePatch(text) {
  const files = [];
  let cur = null;
  for (const l of String(text ?? "").split("\n")) {
    const m = /^\*\*\* (Update|Add|Delete) File: (.+)$/.exec(l);
    if (m) { cur = { path: m[2].trim(), kind: m[1].toLowerCase(), lines: [] }; files.push(cur); continue; }
    if (!cur || l.startsWith("***")) continue;
    if (l.startsWith("@@")) { if (cur.lines.length) cur.lines.push({ k: "@", text: "⋯" }); continue; }
    if (l[0] === "+" || l[0] === "-" || l[0] === " ") cur.lines.push({ k: l[0], text: l.slice(1) });
  }
  return files;
}

function finish(path, lines, kind = "update") {
  const added = lines.filter((l) => l.k === "+").length;
  const removed = lines.filter((l) => l.k === "-").length;
  const shown = lines.slice(0, MAX_LINES);
  return { path, kind, lines: shown, added, removed, more: Math.max(0, lines.length - shown.length) };
}

// The edits a tool call made: [{ path, kind, lines, added, removed, more }],
// or null when it isn't an edit.
export function editsOf(name, input) {
  const n = String(name ?? "").toLowerCase();
  if (!input) return null;
  if (typeof input === "string" && /\*\*\* (Update|Add|Delete) File:/.test(input))
    return parsePatch(input).map((f) => finish(f.path, f.lines, f.kind));
  if (typeof input !== "object") return null;
  if (n === "apply_patch" || typeof input.patch === "string" || typeof input.input === "string" && /\*\*\* Begin Patch/.test(input.input))
    return parsePatch(input.patch ?? input.input).map((f) => finish(f.path, f.lines, f.kind));
  // Codex FileChange: { changes: { path: { type, unified_diff } } }
  if (input.changes && typeof input.changes === "object" && !Array.isArray(input.changes))
    return Object.entries(input.changes).map(([p, c]) => finish(p, parseUnified(c?.unified_diff ?? c?.diff ?? ""), c?.type ?? "update"));
  const path = pick(input, PATH);
  if (!path) return null;
  if (/^(edit|str_replace|replace|str_replace_editor|search_replace)$/.test(n) || pick(input, OLD) != null) {
    const o = pick(input, OLD), w = pick(input, NEW);
    if (o == null && w == null) return null;
    return [finish(path, fold(lineDiff(o ?? "", w ?? "")))];
  }
  if (/^(multiedit|multi_edit)$/.test(n) && Array.isArray(input.edits)) {
    const lines = [];
    input.edits.forEach((e, i) => {
      if (i) lines.push({ k: "@", text: "⋯" });
      lines.push(...fold(lineDiff(pick(e, OLD) ?? "", pick(e, NEW) ?? "")));
    });
    return [finish(path, lines)];
  }
  if (/^(write|create|write_file|create_file)$/.test(n)) {
    const body = pick(input, BODY);
    if (body == null) return null;
    return [finish(path, splitLines(body).map((text) => ({ k: "+", text })), "add")];
  }
  return null;
}

export const fileName = (p) => String(p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? String(p ?? "");
