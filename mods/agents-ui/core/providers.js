// The agents HerdrAgentsUI opens as a chat: how to start each one on a chosen
// model and how to list its models. The parsers are pure (tested under Node);
// `models(io)` gets Herdr's exec passed in.

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

// Claude Code takes an alias for the newest model of each family. A running
// Claude reports its full list (catalog.js); this is the list before it does.
const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export const CLAUDE_MODELS = [
  { id: "fable", label: "Fable" },
  { id: "opus", label: "Opus" },
  { id: "sonnet", label: "Sonnet" },
  { id: "haiku", label: "Haiku" },
].map((m) => ({ ...m, efforts: CLAUDE_EFFORTS }));

// ~/.codex/models_cache.json: { models: [{ slug, display_name, visibility,
// priority, supported_reasoning_levels: [{ effort }], default_reasoning_level,
// additional_speed_tiers }] }
export function parseCodexModels(text) {
  const d = json(text);
  const list = Array.isArray(d?.models) ? d.models : [];
  return list
    .filter((m) => m?.slug && m.visibility !== "hide")
    .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
    .map((m) => ({
      id: m.slug,
      label: m.display_name || m.slug,
      efforts: (m.supported_reasoning_levels ?? []).map((l) => l?.effort ?? l).filter((e) => typeof e === "string"),
      effort: m.default_reasoning_level ?? null,
      fast: (m.additional_speed_tiers ?? []).includes("fast"),
    }));
}

// `opencode models`: one provider/model per line.
export function parseOpencodeModels(text) {
  return String(text ?? "").split("\n").map((l) => l.trim()).filter((l) => /^[\w.-]+\/\S+$/.test(l))
    .map((id) => ({ id, label: id.split("/").slice(1).join("/"), group: id.split("/")[0] }));
}

// `opencode api model.list` (its running service): { data: [{ id, providerID,
// name, variants: [{ id }], enabled }] }. Variants are the model's efforts,
// in its own words and order.
export function parseOpencodeApiModels(text) {
  const d = json(text);
  const list = Array.isArray(d?.data) ? d.data : [];
  return list.filter((m) => m?.id && m.providerID && m.enabled !== false && m.status !== "deprecated")
    .map((m) => ({ id: `${m.providerID}/${m.id}`, label: m.name || m.id, group: m.providerID,
      efforts: (m.variants ?? []).map((v) => v?.id).filter((v) => typeof v === "string"),
      // OpenCode offers /speed (fast mode) only for a model that has one.
      ...(/"speed"/i.test(JSON.stringify(m)) ? { speed: true } : {}) }));
}

// `opencode api agent.list`: the agents Tab cycles through (primary, shown).
export function parseOpencodeAgents(text) {
  const d = json(text);
  const list = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
  return list.filter((a) => a?.name && a.mode !== "subagent" && !a.hidden)
    .map((a) => ({ id: a.name, label: a.name, tip: a.description ? String(a.description).split(/\.\s/)[0] : null }));
}

// `omp models --json`: { models: [{ provider, kind, id, selector, name, thinking: [effort] }] }
export function parseOmpModels(text) {
  const d = json(text);
  const list = Array.isArray(d?.models) ? d.models : [];
  return list.filter((m) => (m.kind ?? "chat") === "chat" && (m.selector || m.id))
    .map((m) => ({ id: m.selector ?? `${m.provider}/${m.id}`, label: m.name || m.id, group: m.provider,
      efforts: Array.isArray(m.thinking) ? m.thinking.filter((e) => typeof e === "string") : [] }));
}

import { parseClaudeInit } from "./commands.js";

// Claude Code answers an initialize request with its commands (skills and
// plugins included), every model it takes and each one's efforts; no model is
// called. stdin stays open a few seconds for the answer.
const CLAUDE_INIT = `cd "\${1:-$HOME}" 2>/dev/null
(printf '%s\\n' '{"type":"control_request","request_id":"agents-ui","request":{"subtype":"initialize"}}'; sleep 8) |
  claude -p --input-format stream-json --output-format stream-json --verbose --no-session-persistence 2>/dev/null |
  grep '"control_response"'; true`;

export async function claudeInfo(io, cwd) {
  const r = await io.exec("sh", ["-c", CLAUDE_INIT, "sh", cwd ?? ""], { on: io.on, timeout: 30000 }).catch(() => null);
  return parseClaudeInit(r?.stdout ?? "");
}

const out = async (io, cmd, args, timeout = 20000) => {
  const r = await io.exec(cmd, args, { on: io.on, timeout });
  return r.code === 0 ? r.stdout : "";
};

export const PROVIDERS = [
  {
    key: "claude",
    name: "Claude Code",
    icon: "icons/claude.svg",
    run: ["claude"],
    withModel: (run, m) => [...run, "--model", m],
    models: async (io) => (await claudeInfo(io, null))?.models ?? CLAUDE_MODELS,
  },
  {
    key: "codex",
    name: "Codex",
    icon: "icons/codex.svg",
    run: ["codex", "--no-daemon"],
    withModel: (run, m) => [...run, "-m", m],
    models: async (io) => parseCodexModels(await out(io, "sh", ["-c", 'cat "$HOME/.codex/models_cache.json"'])),
  },
  {
    key: "opencode",
    name: "OpenCode",
    icon: "icons/opencode.svg",
    tint: true,
    run: ["opencode"],
    // The TUI has no model flag and its shared background service ignores a
    // client's config, so a chosen model runs on a private server (same database).
    withModel: (run, m) => ["env", `OPENCODE_CONFIG_CONTENT=${JSON.stringify({ model: m })}`, ...run, "--standalone"],
    // Its service lists each model's variants; `opencode models` only the ids.
    models: async (io) => {
      const api = parseOpencodeApiModels(await out(io, "opencode", ["api", "model.list"]));
      return api.length ? api : parseOpencodeModels(await out(io, "opencode", ["models"]));
    },
  },
  {
    key: "omp",
    name: "omp",
    icon: "icons/omp.svg",
    run: ["omp"],
    withModel: (run, m) => [...run, `--model=${m}`],
    models: async (io) => parseOmpModels(await out(io, "omp", ["models", "--json"], 40000)),
  },
];

export const providerFor = (key) => PROVIDERS.find((p) => p.key === key) ?? null;

// The command that starts `provider` (its `run` as Herdr knows it) on `model` (null: its default).
export function startArgv(provider, run, model) {
  const base = run?.length ? run : provider.run;
  return model ? provider.withModel(base, model) : base;
}
