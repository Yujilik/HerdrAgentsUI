// Running programs here or on a space's machine, the same way on every OS.
//
// The mod's helpers are short POSIX sh scripts (tail a transcript, list
// sessions...). On macOS and Linux they run as they are. On Windows they run
// natively, without WSL, in Git for Windows' bash: the agents and their files
// stay Windows ones (C:\Users\...), bash and its tools (awk, tail, find) read
// them where they are. Every other program also starts through that bash,
// with the person's whole PATH: Herdr's own environment has only the
// system's, so `claude`, `codex` or `opencode` would not be found.

import { exec as herdrExec, home } from "herdr";

// This computer is Windows (Herdr's home is a drive path).
export const isWindows = () => /^[A-Za-z]:[\\/]/.test(String(home() ?? ""));

// `on` is a space's machine; null or empty is this computer.
const windowsHere = (on) => !on && isWindows();

// Programs Windows starts itself (no bash, no PATH lookup needed).
const NATIVE = new Set(["git", "hc", "cmd", "powershell", "explorer"]);

// A Windows PATH (C:\a;C:\b) as bash's (/c/a:/c/b).
export const unixPath = (list) => String(list ?? "").split(";").map((p) => p.trim()).filter(Boolean)
  .map((p) => p.replace(/^([A-Za-z]):/, (_, d) => "/" + d.toLowerCase()).replace(/\\/g, "/").replace(/\/+$/, ""))
  .filter((p) => !p.includes(":"))
  .join(":");

const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

let found = null;
let path = { at: 0, prefix: null, pending: null };
const PATH_MS = 30 * 1000; // a program installed meanwhile is found within this

// The line that gives bash the person's PATH, read again every PATH_MS.
async function pathPrefix() {
  if (path.prefix != null && Date.now() - path.at < PATH_MS) return path.prefix;
  path.pending ??= (async () => {
    // The PATH people get in a new terminal: the machine's, then their own.
    const env = await herdrExec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"], { timeout: 15000 }).catch(() => null);
    const extra = env?.code === 0 ? unixPath(env.stdout) : "";
    if (extra || path.prefix == null) path = { at: Date.now(), prefix: extra ? `PATH="$PATH:"${quote(extra)}; export PATH\n` : "", pending: null };
    else path = { ...path, at: Date.now(), pending: null };
    return path.prefix;
  })();
  return path.pending;
}

// { bash, prefix }: Git's bash.exe and the line that gives it the person's PATH.
async function windowsShell() {
  const bash = await gitBash();
  return bash ? { bash, prefix: await pathPrefix() } : null;
}

function gitBash() {
  found ??= (async () => {
    const at = await herdrExec("git", ["--exec-path"], { timeout: 10000 }).catch(() => null);
    const root = at?.code === 0 ? at.stdout.trim().replace(/[\\/](?:mingw64|mingw32|clangarm64|ucrt64)[\\/]libexec[\\/]git-core$/i, "") : null;
    const tries = [root && `${root}/bin/bash.exe`, "C:/Program Files/Git/bin/bash.exe", `${home()}/scoop/apps/git/current/bin/bash.exe`,
      `${home()}/AppData/Local/Programs/Git/bin/bash.exe`].filter(Boolean);
    let bash = null;
    for (const p of tries) {
      if (await herdrExec(p, ["-c", "exit 0"], { timeout: 10000 }).then((r) => r.code === 0, () => false)) { bash = p; break; }
    }
    return bash;
  })();
  // Not found: look again next time (Git may get installed meanwhile).
  found.then((s) => { if (!s) found = null; }, () => { found = null; });
  return found;
}

// UTF-8 text as base64.
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function utf8(text) {
  const out = [];
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
export function base64(text) {
  const b = utf8(text);
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=");
  }
  return out;
}

// One bash command line that runs `script` with `args` as $1, $2...
// Windows command lines don't carry every argument intact (Herdr's exec splits
// ones with spaces or quotes and halves doubled backslashes), so script and
// arguments travel as base64 and bash decodes them.
export const bashLine = (prefix, script, args) =>
  `eval "$(printf %s ${base64(`${prefix}set -- ${args.map(quote).join(" ")}\n${script}`)} | base64 -d)"`;

// Herdr's exec, with "sh" and other Unix programs working on Windows too.
export async function exec(cmd, args = [], opts = {}) {
  if (!windowsHere(opts?.on) || NATIVE.has(String(cmd).toLowerCase())) return herdrExec(cmd, args, opts);
  const sh = await windowsShell();
  if (!sh) throw new Error("HerdrAgentsUI on Windows needs Git for Windows (https://git-scm.com): its bash runs the chat's helpers");
  // sh -c SCRIPT NAME ARGS...: NAME is $0, which the scripts don't use.
  const line = cmd === "sh" && args[0] === "-c" ? bashLine(sh.prefix, args[1], args.slice(3))
    : bashLine(sh.prefix, 'exec "$@"', [cmd, ...args]);
  return herdrExec(sh.bash, ["-c", line], opts);
}

// A value as it reads inside a JSON string ("C:\\Users\\..."), for grep -F over JSONL.
export const jsonText = (s) => JSON.stringify(String(s ?? "")).slice(1, -1);

// Opens a file with its app.
export function openFile(file) {
  if (isWindows()) return herdrExec("cmd", ["/c", "start", "", file.replace(/\//g, "\\")]).catch(() => {});
  return exec("sh", ["-c", 'open "$1" 2>/dev/null || xdg-open "$1"', "sh", file]).catch(() => {});
}

// Shows a file in the file manager.
export function revealFile(file) {
  if (isWindows()) return herdrExec("explorer", [`/select,${file.replace(/\//g, "\\")}`]).catch(() => {});
  return exec("sh", ["-c", 'open -R "$1" 2>/dev/null || xdg-open "$(dirname "$1")"', "sh", file]).catch(() => {});
}

// What's left of `path` under the folder `root` (either slash), or null.
export function under(path, root) {
  const p = String(path ?? ""), r = String(root ?? "").replace(/[\\/]+$/, "");
  if (!r || p.length <= r.length + 1 || !/[\\/]/.test(p[r.length])) return null;
  const head = p.slice(0, r.length);
  return (isWindows() ? head.toLowerCase() === r.toLowerCase() : head === r) ? p.slice(r.length + 1) : null;
}
