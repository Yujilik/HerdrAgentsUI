// What a running agent can be switched to and asked for: its models (with
// their effort levels), its / commands and its skills. Loaded once per agent
// and folder; the last answer is kept on disk so the menus open at once.

import { home, appHome, checking } from "herdr";
import { exec } from "./sys.js";
import * as fs from "fs/promises";
import { CLAUDE_COMMANDS, CODEX_COMMANDS, OMP_COMMANDS, OPENCODE_COMMANDS, parseSkills } from "./core/commands.js";
import { providerFor, CLAUDE_MODELS, claudeInfo, parseOpencodeAgents } from "./core/providers.js";

const FILE = () => `${appHome()}/data/agents-ui/catalog.json`;
const FRESH_MS = 10 * 60 * 1000;
// A list without models (the agent wasn't found, or didn't answer) is asked again soon.
const EMPTY_MS = 30 * 1000;
const freshFor = (cat) => (cat?.models?.length ? FRESH_MS : EMPTY_MS);
const cmd = ([name, desc]) => ({ name, desc, kind: "cmd" });

// Each folder holding <skill>/SKILL.md, or <command>.md with `md`, printed as
// \x1e<name>\n<head of the file> records for parseSkills.
const LIST = `for d in "$@"; do
  case "$d" in md:*) d=\${d#md:}; [ -d "$d" ] || continue
    for f in "$d"/*.md; do [ -f "$f" ] && { printf '\\036%s\\n' "$(basename "$f" .md)"; head -n 25 "$f"; }; done ;;
  *) [ -d "$d" ] || continue
    for f in "$d"/*/SKILL.md; do [ -f "$f" ] && { printf '\\036%s\\n' "$(basename "$(dirname "$f")")"; head -n 25 "$f"; }; done ;;
  esac
done; true`;

async function skills(dirs) {
  const r = await exec("sh", ["-c", LIST, "sh", ...dirs], { timeout: 15000 }).catch(() => null);
  return r?.code === 0 ? parseSkills(r.stdout) : [];
}

async function claudeCatalog(cwd) {
  let settings = {};
  try { settings = JSON.parse(await fs.readFile(`${home()}/.claude/settings.json`, "utf8")); } catch {}
  const info = await claudeInfo({ exec }, cwd ?? home());
  const have = new Set((info?.commands ?? []).map((c) => c.name));
  return {
    models: info?.models?.length ? info.models : CLAUDE_MODELS,
    commands: [...(info?.commands ?? []).map((c) => ({ ...c, kind: "cmd" })), ...CLAUDE_COMMANDS.filter(([n]) => !have.has(n)).map(cmd)],
    skills: [],
    fast: info?.fast ?? null,
    effort: typeof settings.effortLevel === "string" ? settings.effortLevel : null,
    complete: Boolean(info),
  };
}

async function build(kind, cwd) {
  const h = home();
  const io = { exec, on: null };
  const models = async () => (await providerFor(kind)?.models(io).catch(() => [])) ?? [];
  if (kind === "claude") return claudeCatalog(cwd);
  if (kind === "codex") {
    const [list, sk, prompts] = await Promise.all([
      models(),
      skills([`${h}/.codex/skills`, `${h}/.codex/skills/.system`, `${h}/.agents/skills`, ...(cwd ? [`${cwd}/.agents/skills`, `${cwd}/.codex/skills`] : [])]),
      skills([`md:${h}/.codex/prompts`]),
    ]);
    return { models: list, commands: [...CODEX_COMMANDS.map(cmd), ...prompts.map((p) => ({ ...p, name: `prompts:${p.name}`, kind: "prompt" }))], skills: sk.map((s) => ({ ...s, kind: "skill" })), complete: true };
  }
  if (kind === "omp") {
    const [list, sk] = await Promise.all([
      models(),
      skills([`${h}/.omp/agent/skills`, `${h}/.agents/skills`, ...(cwd ? [`${cwd}/.agents/skills`, `${cwd}/.omp/skills`] : [])]),
    ]);
    return { models: list, commands: [...OMP_COMMANDS.map(cmd), ...sk.map((s) => ({ ...s, name: `skill:${s.name}`, kind: "skill" }))], skills: [], complete: true };
  }
  if (kind === "opencode") {
    const [list, mine, agents] = await Promise.all([
      models(),
      skills([`md:${h}/.config/opencode/command`, `md:${h}/.config/opencode/commands`, ...(cwd ? [`md:${cwd}/.opencode/command`, `md:${cwd}/.opencode/commands`] : [])]),
      exec("opencode", ["api", "agent.list"], { cwd: cwd ?? h, timeout: 20000 }).then((r) => parseOpencodeAgents(r.stdout), () => []),
    ]);
    return { models: list, agents, commands: [...OPENCODE_COMMANDS.map(cmd), ...mine.map((c) => ({ ...c, kind: "prompt" }))], skills: [], complete: true };
  }
  return { models: [], commands: [], skills: [], complete: true };
}

let disk = null;
const loading = new Map();

async function readDisk() {
  if (disk) return disk;
  try { disk = JSON.parse(await fs.readFile(FILE(), "utf8")); } catch { disk = {}; }
  return disk;
}

// The last catalog for this agent and folder, or null.
export async function cachedCatalog(kind, cwd) {
  const all = await readDisk();
  return all[`${kind}|${cwd ?? ""}`]?.cat ?? null;
}

// A fresh catalog (or the kept one, if recent); `onUpdate(cat)` hears of a newer one.
export async function loadCatalog(kind, cwd, onUpdate) {
  if (checking() || !kind) return null;
  const key = `${kind}|${cwd ?? ""}`;
  const all = await readDisk();
  const kept = all[key];
  if (kept && Date.now() - kept.at < freshFor(kept.cat)) return kept.cat;
  if (!loading.has(key)) {
    loading.set(key, build(kind, cwd).then(async (cat) => {
      loading.delete(key);
      // Claude didn't answer: keep the last good list.
      if (!cat.complete && kept) return kept.cat;
      let at = Date.now();
      // No models this time (the agent wasn't found, or didn't list them):
      // the last ones stay, with what's new otherwise, and are asked again soon.
      if (!cat.models?.length && kept?.cat?.models?.length) { cat = { ...cat, models: kept.cat.models }; at -= FRESH_MS - EMPTY_MS; }
      all[key] = { at, cat };
      await fs.mkdir(`${appHome()}/data/agents-ui`, { recursive: true }).catch(() => {});
      await fs.writeFile(FILE(), JSON.stringify(all)).catch(() => {});
      return cat;
    }, (e) => { loading.delete(key); throw e; }));
  }
  const fresh = loading.get(key);
  if (kept) { fresh.then((c) => onUpdate?.(c)).catch(() => {}); return kept.cat; }
  return fresh;
}
