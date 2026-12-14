// How each agent takes a model, an effort or a toggle while it runs: as steps
// for its terminal. A step is { send: text } (pasted, then Enter), { keys:
// [...] } (named keys), { type: text } (typed key by key, for a dialog's
// search box) or { wait: ms }. Pure, so the tests run it under Node.

// The keys that stop an agent's turn. OpenCode wants Esc twice (the first
// only arms it); the rest stop on one.
export const stopKeys = (kind) => (kind === "opencode" ? ["esc", "esc"] : ["esc"]);

// "Send now" for a message typed while the agent works, which it would only
// read at its next step. Stopping the turn sends it: Claude Code and OpenCode
// then send what they queued themselves, omp puts it back in its input box,
// where Enter sends it. Codex has none: it takes such a message at once.
// (Measured against each CLI; see docs/agent-formats.md.)
export const SEND_NOW = { claude: { then: [] }, opencode: { then: [] }, omp: { then: ["enter"] } };

// The switches the composer offers next to the model, by agent.
export const TOGGLES = {
  claude: [
    { id: "fast", label: "Fast", tip: "Fast mode: quicker output, more usage" },
    { id: "ultracode", label: "Ultracode", tip: "Multi-agent workflows for every task, this session only", panel: true },
  ],
  codex: [
    { id: "fast", label: "Fast", tip: "Fast service tier: about 2x speed, more usage" },
    { id: "daybreak", label: "Daybreak", tip: "Broader access for cybersecurity work (new turns)" },
  ],
  omp: [{ id: "fast", label: "Fast", tip: "Fast mode" }],
  // Only for a model with a fast speed (OpenCode lists /fast for it alone).
  opencode: [{ id: "fast", label: "Fast", tip: "Fast speed: quicker output, more usage", needs: "speed" }],
};

// The modes Shift+Tab cycles through, as the footer names them, for the
// mode picker. A mode the terminal never reaches (bypass, when it isn't
// allowed) is greyed once a pick has gone all the way round.
export const MODES = {
  claude: [
    { id: "manual mode", label: "Manual (ask before edits)" },
    { id: "accept edits", label: "Accept edits" },
    { id: "plan mode", label: "Plan" },
    { id: "auto mode", label: "Auto" },
    { id: "bypass permissions", label: "Bypass permissions (YOLO)" },
  ],
  opencode: [
    { id: "Build", label: "Build" },
    { id: "Plan", label: "Plan" },
  ],
  // Codex: Shift+Tab between its collaboration modes.
  codex: [
    { id: "default", label: "Default" },
    { id: "plan", label: "Plan" },
  ],
  // omp: /plan turns plan mode on and off.
  omp: [
    { id: "default", label: "Default" },
    { id: "plan", label: "Plan", toggle: "/plan" },
  ],
};

// Codex's /permissions presets, in its menu's order (digit = position).
export const PERMS = [
  { id: "ask", label: "Ask for approval", tip: "Edit the workspace and run commands; ask for the internet or edits outside it" },
  { id: "auto", label: "Approve for me", tip: "Ask only for actions that look unsafe" },
  { id: "full", label: "Full access", tip: "Edit anything and use the network without asking", confirm: true },
  { id: "read", label: "Read only", tip: "Read the workspace; ask before any edit or network use" },
];

// Codex's preset from a turn's settings (turn_context).
export function permOf(p) {
  const sb = p?.sandbox_policy?.type ?? p?.sandbox_policy;
  if (sb === "danger-full-access") return "full";
  if (sb === "read-only") return "read";
  if (p?.approvals_reviewer && p.approvals_reviewer !== "user") return "auto";
  return sb ? "ask" : null;
}

// Shift+Tab in each terminal: what it cycles, for the mode chip.
export const CYCLE = {
  claude: "Permission mode",
  opencode: "Agent",
  codex: "Mode",
  omp: "Mode",
};

// The steps that turn a toggle on or off.
export function toggleSteps(kind, id, on) {
  if (id === "fast" && kind === "claude") return [{ send: `/fast ${on ? "on" : "off"}` }];
  if (id === "ultracode" && kind === "claude") return [{ send: `/effort ultracode ${on ? "on" : "off"}` }];
  if (id === "fast") return [{ send: "/fast" }];
  if (id === "daybreak" && kind === "codex") return [{ send: "/daybreak" }];
  return [];
}

// Keys `hc keys` can type into a search box: letters, digits and spaces.
// A few words are enough to pick one model out of a list.
export function typeable(text) {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).slice(0, 3).join(" ");
}

// The steps that switch the running agent to `model` and/or `effort`; `cur`
// is { model, effort } as shown now (Codex needs both in one command, and a
// model change resets its effort). `label` is the model's display name.
export function switchSteps(kind, { model = null, effort = null, label = null, cur = {} } = {}) {
  const steps = [];
  if (kind === "codex") {
    // One command for both; an effort alone goes with the current model.
    const m = model ?? cur.model;
    if (!m) return [];
    return [{ send: `/model ${m}${effort ? ` --reasoning=${effort}` : ""}` }];
  }
  if (kind === "claude" || kind === "omp") {
    if (model) steps.push({ send: `/model ${model}` });
    if (model && effort) steps.push({ wait: 1200 });
    if (effort) steps.push({ send: `/effort ${effort}` });
    return steps;
  }
  if (kind === "opencode") {
    // Its commands take no arguments: they open a dialog with a search box.
    if (model) steps.push({ send: "/models" }, { wait: 700 }, { type: typeable(label ?? model.split("/").pop()) }, { wait: 500 }, { keys: ["enter"] });
    if (model && effort) steps.push({ wait: 900 });
    if (effort) steps.push({ send: "/variants" }, { wait: 700 }, { type: typeable(effort) }, { wait: 500 }, { keys: ["enter"] });
    return steps;
  }
  return steps;
}

// The keys `hc keys` takes for a typed string.
export const keysFor = (text) => [...String(text ?? "")].map((c) => (c === " " ? "space" : c));

// The catalog model a footer or transcript names. Footers say it their own
// way: Codex its display name, omp the name without the vendor ("Opus 5.5"
// for "Claude Opus 5.5"), OpenCode the name and then the provider ("Big
// Pickle OpenCode"), Claude's transcript the full id behind an alias.
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
export function matchModel(models, name) {
  if (!name || !models?.length) return null;
  const n = norm(name);
  const exact = models.find((m) => m.id === name || m.resolved === name || norm(m.label) === n);
  if (exact) return exact;
  let best = null, size = 0;
  for (const m of models) {
    for (const k of [m.label, m.id, m.id?.split("/").pop()]) {
      const x = norm(k);
      if (x.length > size && (n.startsWith(x) || x.endsWith(n))) { best = m; size = x.length; }
    }
  }
  return best;
}
