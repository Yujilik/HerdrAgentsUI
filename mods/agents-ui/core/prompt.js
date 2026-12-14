// When an agent waits for the person (Herdr status "blocked"), its terminal
// shows a question with numbered choices. Read them off the screen text so the
// chat can show buttons. Works for Claude Code ("❯ 1. Yes") and Codex
// ("› 1. Yes, proceed (y)"), and for menus without numbers where a cursor
// marks the choice and Enter picks it (Claude Code's computer use dialog:
// "❯ Allow" over "  Deny"). Each option carries the keys that pick it.
// Returns null when no menu is visible. Pure.

const OPTION = /^\s*(?:[│┃|]\s*)?([❯›>▶●→])?\s*(\d{1,2})[.)]\s+(.+?)\s*(?:[│┃|]\s*)?$/;
const FRAME = /^[\s╭╮╰╯─━│┃┌┐└┘├┤┬┴┼═║╔╗╚╝-]*$/;

// The question: the nearest meaningful lines above line `i`. A dialog
// (`whole`) is read up to its top rule, paragraphs and all.
function questionAbove(lines, i, whole = false) {
  const question = [];
  for (let k = i, n = 0; k >= 0 && n < 6; k--) {
    const l = lines[k].replace(/^[\s│┃|]+|[\s│┃|]+$/g, "");
    const rule = /[─━═]{3}/.test(l) && FRAME.test(l);
    if (!l || FRAME.test(l)) {
      if (question.length && (!whole || rule)) break;
      if (question.length && question[0] !== "") question.unshift("");
      continue;
    }
    question.unshift(l);
    n++;
  }
  while (question[0] === "") question.shift();
  return question.join("\n");
}

export function parsePrompt(screen) {
  if (!screen) return null;
  const lines = screen.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  return numberedMenu(lines) ?? cursorMenu(lines);
}

// "❯ 1. Yes" / "  2. No": a digit picks an option.
function numberedMenu(lines) {
  // The last run of numbered lines (allowing wrapped continuation lines).
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (OPTION.test(lines[i])) { end = i; break; }
  if (end < 0) return null;
  const options = [];
  let i = end;
  let selected = null;
  for (; i >= 0; i--) {
    const m = OPTION.exec(lines[i]);
    if (m) {
      const label = m[3].replace(/\s+\((?:y|n|p|a|esc|enter|shift\+tab)\)$/i, "").trim();
      options.unshift({ key: m[2], label, keys: [m[2]] });
      if (m[1]) selected = m[2];
      continue;
    }
    // A continuation of the option below (indented, not a frame line).
    if (/^\s{4,}\S/.test(lines[i]) && !FRAME.test(lines[i]) && options.length) continue;
    break;
  }
  if (options.length < 2) return null;
  const nums = options.map((o) => Number(o.key));
  if (nums[0] !== 1 || nums.some((n, k) => n !== k + 1)) return null;
  return { question: questionAbove(lines, i), options, selected };
}

// "❯ Allow" / "  Deny": no numbers; the cursor marks one option, the others
// start in the same column. Picking one moves the cursor there, then Enter.
const CURSOR = /^(\s*(?:[│┃|]\s*)?)([❯›▶→])(\s+)(\S.*)$/;
function cursorMenu(lines) {
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (CURSOR.test(lines[i])) { at = i; break; }
  if (at < 0) return null;
  const m = CURSOR.exec(lines[at]);
  const col = m[1].length + m[2].length + m[3].length;
  const tidy = (t) => t.replace(/\s*[│┃|]\s*$/, "").trim();
  // Another option: blank (or frame) up to the column, text starting right there.
  const option = (l) => (l.length > col && /^[\s│┃|]*$/.test(l.slice(0, col)) && l[col] !== " " ? tidy(l.slice(col)) : null);
  let top = at, bottom = at;
  while (top > 0 && option(lines[top - 1])) top--;
  while (bottom < lines.length - 1 && option(lines[bottom + 1])) bottom++;
  if (bottom === top) return null;
  const labels = lines.slice(top, bottom + 1).map((l, k) => (top + k === at ? tidy(m[4]) : option(l)));
  const sel = at - top;
  const options = labels.map((label, k) => ({
    key: String(k + 1), label,
    keys: [...Array(Math.abs(k - sel)).fill(k > sel ? "down" : "up"), "enter"],
  }));
  return { question: questionAbove(lines, top - 1, true), options, selected: String(sel + 1), cursor: true };
}
