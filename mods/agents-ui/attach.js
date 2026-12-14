// Attachments: a pasted image saved as a file, copies that image() can draw
// (it reads only under the app's folder), and the files of a folder for the
// @file menu.

import { appHome } from "herdr";
import { exec, isWindows } from "./sys.js";
import * as fs from "fs/promises";
import { IMAGE, hashOf } from "./core/files.js";

const DIR = "data/agents-ui";
const abs = (rel) => `${appHome()}/${rel}`;

// The clipboard's image as a PNG file: macOS through AppleScript, Linux
// through wl-paste or xclip, Windows through PowerShell. Its path, or null
// when it holds no image.
const PASTE = `f="$1"
if command -v osascript >/dev/null 2>&1; then
  osascript -e "set f to open for access POSIX file \\"$f\\" with write permission" -e 'write (the clipboard as «class PNGf») to f' -e 'close access f' >/dev/null 2>&1
elif command -v wl-paste >/dev/null 2>&1; then
  wl-paste --type image/png > "$f" 2>/dev/null
elif command -v xclip >/dev/null 2>&1; then
  xclip -selection clipboard -t image/png -o > "$f" 2>/dev/null
fi
[ -s "$f" ] && exit 0
rm -f "$f"; exit 1`;

// Windows: the clipboard's bitmap, saved as PNG to $env:AGENTS_UI_FILE.
const PASTE_WINDOWS = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$i = [System.Windows.Forms.Clipboard]::GetImage()
if ($i) { $i.Save($env:AGENTS_UI_FILE, [System.Drawing.Imaging.ImageFormat]::Png); exit 0 }
exit 1`;

export async function pasteImage() {
  await fs.mkdir(abs(`${DIR}/attach`), { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
  const file = abs(`${DIR}/attach/pasted-${stamp}-${Math.random().toString(36).slice(2, 6)}.png`);
  if (isWindows()) {
    // -STA: the clipboard needs a single-threaded apartment.
    const ps = `$env:AGENTS_UI_FILE = '${file.replace(/'/g, "''")}'\n${PASTE_WINDOWS}`;
    const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-Command", ps], { timeout: 15000 }).catch(() => null);
    return r?.code === 0 ? file : null;
  }
  const r = await exec("sh", ["-c", PASTE, "sh", file], { timeout: 10000 });
  return r.code === 0 ? file : null;
}

// True for a file this mod saved (a pasted image).
export const isOurs = (p) => String(p).startsWith(abs(`${DIR}/attach/`));

// A path image() can draw for an image file: itself when under the app's
// folder, else a copy kept there.
const thumbs = new Map();
export async function thumbOf(path) {
  if (!IMAGE.test(path)) return null;
  const root = appHome() + "/";
  if (path.startsWith(root)) return path.slice(root.length);
  if (thumbs.has(path)) return thumbs.get(path);
  const ext = (/\.[a-z0-9]+$/i.exec(path)?.[0] ?? ".png").toLowerCase();
  const rel = `${DIR}/thumbs/${hashOf(path)}${ext}`;
  await fs.mkdir(abs(`${DIR}/thumbs`), { recursive: true });
  let out = null;
  // Herdr may not let a mod read a file outside home (a screenshot in /var/folders):
  // cp can. Windows has no cp outside Git's bash; there home holds what's pasted.
  try {
    if (isWindows()) { await fs.writeFile(abs(rel), await fs.readFile(path)); out = rel; }
    else if ((await exec("cp", [path, abs(rel)])).code === 0) out = rel;
  } catch {}
  thumbs.set(path, out);
  return out;
}

// An image a transcript holds as base64, as a file image() can draw.
const pics = new Map();
export async function pictureOf(img) {
  if (!img?.data) return null;
  const key = hashOf(img.data);
  if (pics.has(key)) return pics.get(key);
  const ext = { "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" }[img.media] ?? ".png";
  const rel = `${DIR}/pics/${key}${ext}`;
  pics.set(key, null);
  try {
    await fs.mkdir(abs(`${DIR}/pics`), { recursive: true });
    await fs.writeFile(abs(rel), Buffer.from(img.data, "base64"));
    pics.set(key, rel);
    return rel;
  } catch {
    return null;
  }
}

// Saved images and copies older than a week go.
export function sweep() {
  exec("sh", ["-c", 'for d in attach thumbs pics; do [ -d "$1/$d" ] && find "$1/$d" -type f -mtime +7 -delete; done; true', "sh", abs(DIR)]).catch(() => {});
}

// The files of a folder, for the @file menu: git's list (tracked and new,
// not ignored), else a walk that skips hidden folders. Kept 30 seconds.
const lists = new Map();
export async function filesIn(cwd) {
  if (!cwd) return [];
  const kept = lists.get(cwd);
  if (kept && Date.now() - kept.at < 30000) return kept.files;
  let r = await exec("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd, timeout: 8000 }).catch(() => null);
  if (!r || r.code !== 0) r = await exec("sh", ["-c", "find . -mindepth 1 -type d \\( -name '.*' -o -name node_modules \\) -prune -o -type f -print 2>/dev/null | head -20000 | sed 's|^\\./||'"], { cwd, timeout: 8000 }).catch(() => null);
  const files = r?.code === 0 ? r.stdout.split("\n").filter(Boolean).slice(0, 20000) : [];
  lists.set(cwd, { at: Date.now(), files });
  return files;
}
