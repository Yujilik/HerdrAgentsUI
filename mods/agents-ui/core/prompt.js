// When an agent waits for the person (Herdr status "blocked"), its terminal
// shows a question with numbered choices. Read them off the screen text so the
// chat can show buttons. Works for Claude Code ("❯ 1. Yes") and Codex
// ("› 1. Yes, proceed (y)"); returns null when no numbered menu is visible.
// Pure.

const OPTION = /^\s*(?:[│┃|]\s*)?([❯›>▶●→])?\s*(\d{1,2})[.)]\s+(.+?)\s*(?:[│┃|]\s*)?$/;
const FRAME = /^[\s╭╮╰╯─━│┃┌┐└┘├┤┬┴┼═║╔╗╚╝-]*$/;

export function parsePrompt(screen) {
  if (!screen) return null;
  const lines = screen.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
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
      options.unshift({ key: m[2], label });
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
  // The question: the nearest meaningful lines above the options.
  const question = [];
  for (let k = i; k >= 0 && question.length < 4; k--) {
    const l = lines[k].replace(/^[\s│┃|]+|[\s│┃|]+$/g, "");
    if (!l || FRAME.test(l)) { if (question.length) break; continue; }
    question.unshift(l);
  }
  return { question: question.join("\n"), options, selected };
}
