// Talking to the machine: read new lines of a growing JSONL file, find what a
// terminal is running, send it text and keys. Everything goes through
// Herdr's exec/hc, so `on` (a space's machine) makes it work remotely too.

import { hc } from "herdr";
import { exec } from "./sys.js";

// Reads complete lines appended to `file` since byte `offset`, at most `max`
// bytes per call, keeping only lines matching `filter` (an awk regex).
// Starting at 0 on a big file skips ahead to its last `initial` bytes so a
// long session opens fast. Returns { lines, offset, size, skipped }.
//
// Plain sh + awk in the C locale (lengths in bytes), so no Python or Node is
// needed on the machine the agent runs on (on Windows, Git's bash: see sys.js).
// $6 = 1 drops the first line read (we landed in the middle of one).
const READ = `
f=$1; off=$2; max=$3; initial=$4; re=$5; skip=$6
[ -f "$f" ] || { printf '\\001MISSING\\n'; exit 0; }
size=$(wc -c < "$f" | tr -d ' ')
skipped=0
[ "$off" -gt "$size" ] && { off=0; skip=0; }
if [ "$off" -eq 0 ] && [ "$size" -gt "$initial" ]; then off=$((size - initial)); skip=1; skipped=1; fi
end=$size
[ $((end - off)) -gt "$max" ] && end=$((off + max))
n=$((end - off))
[ "$n" -le 0 ] && { printf '\\001OFF %s %s %s %s\\n' "$off" "$size" "$skipped" "$skip"; exit 0; }
last=$(tail -c +"$end" "$f" | head -c 1 | od -An -tx1 | tr -d ' \\n')
full=0; [ "$last" = "0a" ] && full=1
tail -c +"$((off + 1))" "$f" | head -c "$n" | LC_ALL=C awk -v off="$off" -v full="$full" -v skip="$skip" \\
  -v re="$re" -v size="$size" -v skipped="$skipped" -v n="$n" -v start="$off" '
  function emit(l, i) { if (!(i == 1 && skip == 1) && (re == "" || l ~ re)) print l; off += length(l) + 1 }
  NR > 1 { emit(prev, NR - 1) }
  { prev = $0 }
  END {
    if (NR > 0 && full) emit(prev, NR)
    left = skip
    if (NR > 1 || (NR == 1 && full)) left = 0
    # One line longer than a whole read: step over it and drop its tail next time.
    if (off == start && n > 0) { off = start + n; left = 1 }
    printf "\\001OFF %d %d %d %d\\n", off, size, skipped, left
  }'
`;

export async function readLines(file, offset, { filter = "", max = 3_000_000, initial = 2_500_000, on = null, skipFirst = false } = {}) {
  const r = await exec("sh", ["-c", READ, "sh", file, String(offset), String(max), String(initial), filter, skipFirst ? "1" : "0"], { on, timeout: 20000 });
  const out = r.stdout;
  if (out.startsWith("\u0001MISSING")) return { missing: true, lines: [], offset, size: 0 };
  const at = out.lastIndexOf("\u0001OFF ");
  if (at < 0) throw new Error(r.stderr.trim() || "read failed");
  const [, off, size, skipped, left] = out.slice(at).trim().split(/\s+/);
  const body = out.slice(0, at);
  return {
    lines: body ? body.split("\n").filter(Boolean) : [],
    offset: Number(off),
    size: Number(size),
    skipped: skipped === "1", // the start of the file was left out
    skipFirst: left === "1", // pass back on the next call
  };
}

// The process in the foreground of a terminal (the agent) and its folder.
export async function foreground(terminal) {
  const r = await hc(["get", terminal, "--json"]);
  try {
    const d = JSON.parse(r.stdout);
    return { pid: d.foreground?.pid ?? null, cwd: d.foreground?.cwd ?? d.cwd ?? null, argv: d.foreground?.argv ?? null, created: d.created_ms ?? null, status: d.status ?? null, title: d.title ?? null };
  } catch {
    return null;
  }
}

// Pastes text into the agent and presses Enter (multi-line safe: it's a paste).
export async function sendText(terminal, text) {
  const r = await hc(["send", terminal, text]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || "send failed");
}

// Presses keys: "enter", "esc", "1", "up", "ctrl+c"...
export async function sendKeys(terminal, ...keys) {
  const r = await hc(["keys", terminal, ...keys]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "keys failed");
}

// The terminal's visible screen as text (for approval prompts).
export async function screen(terminal, lines = 40) {
  const r = await hc(["read", terminal, "--lines", String(lines)]);
  return r.code === 0 ? r.stdout : "";
}
