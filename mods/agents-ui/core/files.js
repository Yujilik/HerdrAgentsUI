// Files in a message: the @file menu's matching, and the attachments a
// message carries as paths on its last lines. Pure (tested under Node).

export const IMAGE = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i;

// A path as the message carries it: quoted when it has a space.
export const quotePath = (p) => (/\s/.test(p) ? `"${p.replace(/"/g, '\\"')}"` : p);

// The message to send: what was typed, then each attachment on its own line.
export function withAttachments(text, paths) {
  const t = String(text ?? "").replace(/\s+$/, "");
  if (!paths.length) return t;
  return (t ? t + "\n\n" : "") + paths.map(quotePath).join("\n");
}

// Splits attachment paths off the end of a message (the lines after the
// last blank one, when each is an absolute path that `isAttachment` knows).
export function splitAttachments(text, isAttachment) {
  const lines = String(text ?? "").split("\n");
  const files = [];
  while (lines.length) {
    const raw = lines.at(-1).trim();
    const p = /^"(.*)"$/.test(raw) ? raw.slice(1, -1).replace(/\\"/g, '"') : raw;
    if (!/^(\/|[A-Za-z]:[\\/])/.test(p) || !isAttachment(p)) break;
    files.unshift(p);
    lines.pop();
  }
  if (!files.length) return { text: String(text ?? ""), files };
  return { text: lines.join("\n").replace(/\s+$/, ""), files };
}

// The @word being typed at the cursor, if any: { start, end, query }.
export function atToken(value, cursor) {
  const before = String(value ?? "").slice(0, cursor);
  const m = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!m) return null;
  return { start: before.length - m[2].length - 1, end: cursor, query: m[2] };
}

// Files matching a query, best first: a name that starts with it, a name
// that has it, a path that has it, then the letters in order.
export function matchFiles(files, query, limit = 60) {
  const q = String(query ?? "").toLowerCase();
  if (!q) return files.slice(0, limit);
  const scored = [];
  for (const f of files) {
    const low = f.toLowerCase();
    const name = low.slice(Math.max(low.lastIndexOf("/"), low.lastIndexOf("\\")) + 1);
    let s = name.startsWith(q) ? 0 : name.includes(q) ? 1 : low.includes(q) ? 2 : subsequence(low, q) ? 3 : -1;
    if (s < 0) continue;
    scored.push([s, f.length, f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1));
  return scored.slice(0, limit).map((x) => x[2]);
}

function subsequence(s, q) {
  let i = 0;
  for (const c of s) if (c === q[i] && ++i === q.length) return true;
  return false;
}

// A short, stable name for cached copies.
export function hashOf(s) {
  let h = 2166136261;
  const str = String(s);
  const step = Math.max(1, Math.floor(str.length / 4096));
  for (let i = 0; i < str.length; i += step) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + str.length.toString(36);
}
