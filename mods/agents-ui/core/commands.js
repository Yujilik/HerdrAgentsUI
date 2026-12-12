// What the / and $ menus offer, and what each agent's footer says.
//
// The lists are each agent's own menu as its terminal shows it (Codex 0.177,
// OpenCode 2.4, omp 19.5). Claude Code reports its commands itself (see
// catalog.js); CLAUDE_COMMANDS adds the ones it only has in its terminal.
// Skills come from the agents' skill folders. Everything here is pure, so the
// tests run it under Node.

// Claude Code commands that its terminal has and `claude -p` doesn't report.
export const CLAUDE_COMMANDS = [
  ["access", "View the verification programs your account is in"],
  ["add-dir", "Add a working directory"],
  ["agents", "Manage agent configurations"],
  ["artifacts", "Browse your published and shared artifacts"],
  ["autofix-pr", "Monitor and autofix any issues with the current PR"],
  ["branch", "Create a branch of the current conversation at this point"],
  ["btw", "Ask a side question without interrupting Claude"],
  ["bug", "Report a bug or share your session"],
  ["cd", "Move this session to a new working directory"],
  ["chrome", "Open Claude in Chrome settings"],
  ["config", "Open settings"],
  ["context", "Visualize current context usage"],
  ["copy", "Copy the last response to clipboard (/copy 2 for the one before)"],
  ["diff", "Toggle the diff panel showing uncommitted changes"],
  ["exit", "Exit the CLI"],
  ["export", "Export this session to a file or clipboard"],
  ["feedback", "Send feedback to Anthropic or report a bug"],
  ["fork", "Copy this conversation into a new background session and keep working here"],
  ["help", "Show help and available commands"],
  ["hooks", "View hook configurations for tool events"],
  ["ide", "Manage IDE integrations and show status"],
  ["keybindings", "Open your keyboard shortcuts file"],
  ["login", "Sign in with your Anthropic account"],
  ["logout", "Sign out from your Anthropic account"],
  ["memory", "Edit CLAUDE.md files and memory settings"],
  ["mobile", "Show QR code to download the Claude mobile app"],
  ["permissions", "Manage allow and deny tool permission rules"],
  ["plan", "Turn on plan mode or view the plan"],
  ["privacy-settings", "View and update your privacy settings"],
  ["resume", "Resume a previous conversation"],
  ["rewind", "Restore the code and conversation to an earlier point"],
  ["skills", "List available skills"],
  ["status", "Show version, account, model, MCP servers, and setup warnings"],
  ["tasks", "View and manage this session's background work"],
  ["terminal-setup", "Check terminal setup"],
  ["theme", "Change the theme"],
  ["tui", "Set the terminal UI renderer (classic | fullscreen)"],
  ["upgrade", "Upgrade your plan for higher rate limits"],
  ["voice", "Toggle voice mode"],
  ["web-setup", "Set up cloud sessions with your GitHub account"],
  ["workflows", "Browse running and completed workflows"],
];

export const CODEX_COMMANDS = [
  ["agents", "open the agent command center"],
  ["app", "continue this session in the Desktop app"],
  ["approve", "approve one retry of a recent auto-review denial"],
  ["archive", "archive this session"],
  ["btw", "start a side conversation"],
  ["cd", "change the current working directory"],
  ["clear", "clear the terminal and start a new chat"],
  ["compact", "summarize conversation to prevent hitting the context limit"],
  ["config", "configure Codex preferences"],
  ["copy", "copy the last response or part of it"],
  ["daemon", "Manage the local background server"],
  ["daybreak", "Enable broader access for cybersecurity work"],
  ["delete", "permanently delete this session"],
  ["diff", "show git diff (including untracked files)"],
  ["exit", "exit Codex"],
  ["experimental", "toggle experimental features"],
  ["export", "export the conversation as markdown"],
  ["fast", "2x speed, increased usage"],
  ["feedback", "send logs to maintainers or save a ZIP"],
  ["fork", "fork the current chat"],
  ["goal", "set or view the goal for a long-running task"],
  ["hooks", "view and manage lifecycle hooks"],
  ["ide", "include current selection, open files, and other context from your IDE"],
  ["import", "import setup, this project, and recent chats from Claude Code"],
  ["init", "create an AGENTS.md file with instructions for Codex"],
  ["keymap", "remap TUI shortcuts"],
  ["logout", "log out of Codex"],
  ["mcp", "list MCP tools; /mcp verbose or /mcp login <name> [--environment <id>]"],
  ["memories", "configure memory use and generation"],
  ["mention", "mention a file"],
  ["model", "choose what model and reasoning effort to use"],
  ["new", "start a new chat during a conversation"],
  ["permissions", "choose what Codex is allowed to do"],
  ["pets", "choose or hide the terminal pet"],
  ["plan", "switch to Plan mode"],
  ["plugins", "browse plugins"],
  ["presets", "run or save reusable prompts and slash commands"],
  ["ps", "list background terminals"],
  ["pwd", "show the current working directory"],
  ["quit", "exit Codex"],
  ["raw", "toggle raw scrollback mode for copy-friendly terminal selection"],
  ["rc", "manage remote control for the local background server"],
  ["recap", "summarize the current conversation now"],
  ["rename", "rename the current thread"],
  ["resume", "resume a saved chat"],
  ["review", "review my current changes and find issues"],
  ["side", "start a side conversation"],
  ["skills", "use skills to improve how Codex performs specific tasks"],
  ["status", "show current session configuration and token usage"],
  ["statusline", "configure which items appear in the status line"],
  ["stop", "stop all background terminals"],
  ["subagents", "switch between this session's subagents"],
  ["theme", "choose a syntax highlighting theme"],
  ["title", "configure which items appear in the terminal title"],
  ["tui", "choose the TUI mode for the next launch"],
  ["usage", "view account usage or use a usage limit reset"],
  ["vim", "toggle Vim mode for the composer"],
  ["voice", "start or stop voice; use /voice settings to choose a voice"],
  ["warnings", "view retained warnings and diagnostic details"],
  ["worktree", "start or continue a conversation in a new worktree"],
];

export const OPENCODE_COMMANDS = [
  ["agents", "Switch agent"],
  ["auth", "Connect an integration"],
  ["automation", "create an automation, or list, pause, resume and delete t"],
  ["btw", "One-shot answer from the session's context without adding"],
  ["cd", "Change working directory"],
  ["clear", "Clear session"],
  ["connect", "Connect an integration"],
  ["continue", "Switch session"],
  ["debug", "View debug info"],
  ["diff", "Open diff viewer"],
  ["editor", "Open editor"],
  ["effort", "Switch model variant"],
  ["exit", "Exit the app"],
  ["goal", "keep working until an objective is met [pause|resume|clear]"],
  ["help", "Help"],
  ["highlights", "Show release highlights"],
  ["init", "guided AGENTS.md setup"],
  ["login", "Connect an integration"],
  ["mcps", "MCP servers"],
  ["models", "Switch model"],
  ["new", "New session"],
  ["open", "Open session or project"],
  ["pair", "Pair device"],
  ["plugins", "Plugins"],
  ["project", "Open session or project"],
  ["projects", "Open session or project"],
  ["q", "Exit the app"],
  ["quit", "Exit the app"],
  ["reload", "Reload configuration"],
  ["restart", "Restart service"],
  ["resume", "Switch session"],
  ["review", "review changes [commit|branch|pr], defaults to uncommitte"],
  ["sessions", "Switch session"],
  ["settings", "Open settings"],
  ["skills", "Skills"],
  ["stats", "Usage statistics"],
  ["status", "View status"],
  ["themes", "Switch theme"],
  ["thinking", "Switch model variant"],
  ["update", "Update OpenCode"],
  ["usage", "View usage"],
  ["variants", "Switch model variant"],
  ["web", "Pair device"],
  ["worktrees", "Manage workspaces"],
];

export const OMP_COMMANDS = [
  ["add-dir", "Add a workspace directory to this session (multi-root)"],
  ["advisor", "Let a stronger model advise at key moments"],
  ["agents", "Open the agents hub (per-agent model, prewalk, and advisor)"],
  ["annotate", "Annotate a diff or text from a file, prompt, latest reply, or session (bundled)"],
  ["autoresearch", "Toggle builtin autoresearch mode, or pass off / clear, or a goal message."],
  ["branch", "Rewind to a previous message, keeping the old path as a branch"],
  ["browser", "Choose how the browser tool runs"],
  ["btw", "Ask a side question, or browse this session's BTW history"],
  ["changelog", "Show changelog entries"],
  ["cleanse", "Detect and fix project diagnostics with weighted parallel subagents"],
  ["clear", "Drop context, keep the session"],
  ["collab", "Share this session live through an encrypted link"],
  ["commit", "Commit only the changes this agent and its subagents made"],
  ["compact", "Summarize the conversation to free context"],
  ["computer", "Toggle computer use for this session"],
  ["context", "Show context usage"],
  ["copy", "Pick text or code from the conversation to copy"],
  ["debug", "Open debug tools selector"],
  ["delete", "Delete the current session and start a new one"],
  ["dirs", "List this session's workspace directories"],
  ["dump", "Copy session transcript to clipboard (and write LLM request JSON to tmp)"],
  ["effort", "Set the thinking effort"],
  ["exit", "Exit the application"],
  ["export", "Export session to HTML file"],
  ["extended-context", "Toggle the extended context window"],
  ["extensions", "Open Extension Control Center dashboard"],
  ["fast", "Toggle fast mode"],
  ["force", "Choose which tools are active"],
  ["forget-approvals", "Forget every file and folder approval Ask and remember has recorded"],
  ["fork", "Fork this session, or open it in a multiplexer pane or window"],
  ["fresh", "Start fresh in this session"],
  ["git", "Open the git UI (split diff viewer, staging, commit composer)"],
  ["goal", "Set, pause or clear a goal the agent works toward"],
  ["green", "Generate a prompt to iterate on CI failures until the branch is green (bundled)"],
  ["guided-goal", "Have the agent interview you in chat, then set up goal mode"],
  ["handoff", "Compact with a handoff summary, or export a model-free continuation brief with --local"],
  ["hotkeys", "Show all keyboard shortcuts"],
  ["hub", "Open the live Agent Hub (subagents, including finished ones)"],
  ["init", "Generate AGENTS.md for current codebase"],
  ["jobs", "List background jobs"],
  ["join", "Join a shared collab session"],
  ["leave", "Leave collab: not in collab"],
  ["live", "Start Codex-backed realtime voice mode"],
  ["local", "Open a session local:// file in $EDITOR (picker when no name given)"],
  ["login", "Sign in to a provider"],
  ["logout", "Logout from OAuth provider"],
  ["loop", "Run a prompt on a loop"],
  ["marketplace", "Manage marketplace plugin sources and installed plugins"],
  ["mcp", "Manage MCP servers (add, list, remove, test)"],
  ["memory", "Inspect and operate memory maintenance"],
  ["model", "Switch the model"],
  ["modelpreset", "Use or save a model preset"],
  ["move", "Move the current session to a different directory"],
  ["new", "Start a new session"],
  ["omfg", "Forge a TTSR rule from a complaint to stop a recurring behavior"],
  ["open", "Open the last link from the conversation in your browser (or pick one with /copy)"],
  ["pause", "Freeze all agents (main, subagents, advisor) until resumed"],
  ["perf", "Show the CPU sampling report: top CPU eaters and worst stalls"],
  ["pin", "Pin or unpin a session at the top of the resume list"],
  ["plan", "Toggle plan mode"],
  ["plan-review", "Plan review: plan mode inactive"],
  ["plugins", "View and manage installed plugins"],
  ["prewalk", "Arm, restart, or cancel a one-shot model handoff"],
  ["queue", "Queue a message for after the agent yields"],
  ["quit", "Quit the application"],
  ["ratchet", "Build (or reuse) an eval for an LLM flow, then hillclimb it unattended"],
  ["record", "Start or stop recording this screen to a replayable file (omp play)"],
  ["reload-plugins", "Reload plugin skills, commands, agents, and MCP (restart for extension hooks/tools)"],
  ["remove-dir", "Remove a workspace directory from this session"],
  ["rename", "Rename the current session (omit title to generate)"],
  ["restart", "Restart omp with the same launch flags, resuming this session and its running subagents"],
  ["resume", "Resume a different session"],
  ["retry", "Retry the last failed agent turn"],
  ["review", "Launch interactive code review (bundled)"],
  ["sampling", "Show or set sampling overrides for this session (provider support varies)"],
  ["schedule", "Send a prompt later: after a duration, at a time, or when the rate limit resets"],
  ["secrets", "Manage saved and session secrets (list, add, rm)"],
  ["security", "Plan, run, inspect, import, and compare OMP-native security scans"],
  ["session", "Session management commands"],
  ["settings", "Open settings menu"],
  ["setup", "Open provider setup"],
  ["shake", "Drop heavy content from context (tool results, large blocks)"],
  ["share", "Share session via an encrypted link (share server or secret gist)"],
  ["skillful", "Toggle skill listing"],
  ["skills", "Search, install, and update registry skills; review learned skills"],
  ["slow", "Toggle slow mode: flex tier on OpenAI/Google; on Anthropic, continue at low priority after the Claude session limit"],
  ["ssh", "Manage SSH hosts (add, list, remove)"],
  ["stats", "Launch the local stats dashboard"],
  ["switch", "Switch the model"],
  ["tan", "Run a full background agent on tangential work"],
  ["todo", "Show the todo list"],
  ["tools", "Choose active tools"],
  ["trace", "Open this session's trace in the stats dashboard"],
  ["tree", "Navigate session tree (switch branches)"],
  ["ultrafast", "Toggle ultrafast mode"],
  ["unpin", "Unpin a session from the top of the resume list"],
  ["usage", "Show provider usage and limits"],
  ["vibe", "Toggle vibe mode"],
  ["wt", "Move this session into a new worktree, changes included"],
];

// ---- skills ---------------------------------------------------------------

// A skill folder listing: records split by \x1e, each "<dir name>\n<the
// first lines of its SKILL.md or command .md>". Answers [{ name, desc }].
export function parseSkills(text) {
  const out = [];
  for (const rec of String(text ?? "").split("\x1e").slice(1)) {
    const nl = rec.indexOf("\n");
    const dir = (nl < 0 ? rec : rec.slice(0, nl)).trim();
    const fm = frontMatter(nl < 0 ? "" : rec.slice(nl + 1));
    const name = (fm.name || dir).trim();
    if (name && !out.some((s) => s.name === name)) out.push({ name, desc: fm.description ?? "" });
  }
  return out;
}

function frontMatter(text) {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") return {};
  const out = {};
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const m = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    let v = m[2].trim();
    if (/^[>|][-+]?$/.test(v)) {
      const more = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) more.push(lines[++i].trim());
      v = more.join(" ");
    }
    out[m[1]] = v.replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  return out;
}

// ---- matching -------------------------------------------------------------

// Typed after "/" or "$": names that start with it, then a word of the name
// that does, then names that contain it; descriptions only when no name
// matches. Shorter names first.
export function matchCommands(list, query) {
  const q = String(query ?? "").toLowerCase();
  if (!q) return [...list].sort((a, b) => a.name.localeCompare(b.name));
  const rank = (c) => {
    const n = c.name.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if (n.split(/[-:_.]/).some((w) => w.startsWith(q))) return 2;
    if (n.includes(q)) return 3;
    return (c.desc ?? "").toLowerCase().includes(q) ? 4 : 9;
  };
  const ranked = list.map((c) => [rank(c), c]).filter(([r]) => r < 9);
  // A description counts only when no name matches.
  const named = ranked.some(([r]) => r < 4);
  return ranked.filter(([r]) => !named || r < 4)
    .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || a[1].name.localeCompare(b[1].name))
    .map(([, c]) => c);
}

// ---- Claude Code's own report ---------------------------------------------

// The stream-json lines `claude -p` prints after an initialize request.
export function parseClaudeInit(text) {
  for (const line of String(text ?? "").split("\n")) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    const r = d?.type === "control_response" ? d.response?.response : null;
    if (!r?.commands) continue;
    const commands = r.commands.filter((c) => c?.name).map((c) => ({
      name: c.name,
      desc: String(c.description ?? "").replace(/\s*\((user|project|plugin[^)]*)\)\s*$/, ""),
      hint: c.argumentHint ?? "",
    }));
    const models = (r.models ?? []).filter((m) => m?.value && m.value !== "default")
      .map((m) => ({ id: m.value, label: m.displayName ?? m.value, resolved: m.resolvedModel ?? null, efforts: m.supportedEffortLevels ?? [] }));
    return { commands, models, fast: r.fast_mode_state === "on", mode: r.current_permission_mode ?? null };
  }
  return null;
}

// ---- footers --------------------------------------------------------------

const EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra", "persistent"]);
const effortWord = (w) => (w === "med" ? "medium" : w);

// What the agent's terminal shows under its prompt: { model, effort, fast,
// mode, context, lines }. `lines` are other status lines worth showing as
// they are (Claude Code's status line: a goal, a plugin's state).
// A goal the agent says it is working toward. Codex prints "Goal active
// Objective: <text>" when one is set and keeps "Goal active (12s)" / "Goal
// achieved (4s)" at the right of its footer. { text, state } or null; "none"
// when it says there is none.
const GOAL_STATE = "active|paused|achieved|complete|completed|cleared|blocked|budget limited";
export function goalOf(lines) {
  let text = null, state = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].replace(/^[\s•◦│┃|>]+/, "").trim();
    if (!text && !state && /No goal is (?:currently )?set|Goal cleared/i.test(l)) return "none";
    const set = new RegExp(`^Goal (${GOAL_STATE})\\s+Objective:\\s*(.+)$`, "i").exec(l);
    if (set) { text ??= set[2].trim(); state ??= set[1].toLowerCase(); break; }
    const foot = new RegExp(`\\bGoal (${GOAL_STATE})\\b(?:\\s*\\(([^)]*)\\))?\\s*$`, "i").exec(l);
    if (foot && !state) state = foot[1].toLowerCase();
  }
  if (state === "cleared") return "none";
  return text || state ? { text, state: state ?? "active" } : null;
}

export function parseFooter(kind, screen) {
  const lines = String(screen ?? "").split("\n").map((l) => l.replace(/\s+$/, ""));
  const out = { model: null, effort: null, fast: null, mode: null, context: null, lines: [] };
  // A usage warning the terminal shows: "You've used 96% of your weekly limit · resets …".
  const warn = lines.map((l) => l.trim()).filter((l) => /used (?:over )?\d+% of your [\w -]+limit/i.test(l)).at(-1);
  if (warn) {
    const pct = /(\d+)%/.exec(warn);
    out.limit = { percent: Number(pct[1]), text: warn.replace(/^[^A-Za-z]+/, "").replace(/\s*[│┃]\s*$/, "") };
  }
  if (kind === "claude") {
    // The banner names the model before the transcript does: "Haiku 5.5 · Claude Max".
    const v = lines.findIndex((l) => /Claude Code v\d/.test(l));
    if (v >= 0 && lines[v + 1]) out.model = lines[v + 1].replace(/^[\s▐▛█▜▌▝▘▀▄▙▟▞▚]+/, "").split(" · ")[0].trim() || null;
    let border = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (/^\s*─{8,}\s*$/.test(lines[i])) { border = i; break; }
    if (border < 0) return out;
    out.mode = "default"; // no mode line: it asks before edits
    // "◐ medium · ultracode · /effort": the effort in use, shown after a change.
    const ef = lines.map((l) => /^\s*\S\s+([a-z]+)((?:\s+·\s+[a-z]+)*)\s+·\s+\/effort\s*$/.exec(l)).filter(Boolean).at(-1);
    if (ef) out.effort = ef[1];
    // The box's top border carries "ultracode" while it is on.
    const top = lines.slice(0, border).filter((l) => /^\s*─{8,}/.test(l)).at(-1);
    // Ultracode is per session; Claude says so when it changes ("Ultracode on
    // (this session only)", "Ultracode off", "Ultracode isn't available on …").
    const uc = lines.map((l) => /Ultracode (?:is )?(on|off)\b|Ultracode (isn't) available/.exec(l)).filter(Boolean).at(-1);
    if (uc) out.ultracode = uc[1] === "on";
    if (top && /─ ultracode ─/.test(top)) out.ultracode = true;
    for (const raw of lines.slice(border + 1)) {
      const l = raw.trim();
      if (!l) continue;
      const m = /^(?:⏵⏵|⏸)\s*(.+?)\s+on\b/.exec(l);
      if (m) { out.mode = m[1]; continue; }
      if (/for shortcuts$|^esc to /.test(l)) continue;
      if (/used (?:over )?\d+% of your/i.test(l)) continue; // shown as the usage banner
      out.lines.push(l);
    }
    return out;
  }
  if (kind === "codex") {
    const line = lines.filter((l) => /^\s+\S.*\s·\s+[~/]/.test(l)).at(-1);
    if (!line) return out;
    const words = line.trim().split(/\s+·\s+/)[0].split(/\s+/);
    if (words.at(-1) === "fast") { out.fast = true; words.pop(); } else out.fast = false;
    if (EFFORTS.has(words.at(-1))) out.effort = words.pop();
    out.model = words.join(" ") || null;
    const day = lines.map((l) => /Daybreak (?:is |has been turned )?(on|off)\b/.exec(l)?.[1]).filter(Boolean).at(-1);
    if (day) out.daybreak = day === "on";
    // Under the model line: "Plan mode (⇧tab to cycle)" while planning.
    const below = lines.slice(lines.lastIndexOf(line) + 1);
    out.mode = below.some((l) => /\bPlan mode\b/.test(l)) ? "plan" : "default";
    out.goal = goalOf(lines);
    // "Permission selection requested: Read Only": the preset just picked.
    const perm = lines.map((l) => /Permission selection requested:\s*(.+?)\s*$/.exec(l)?.[1]).filter(Boolean).at(-1);
    if (perm) out.perm = { "ask for approval": "ask", "approve for me": "auto", "full access": "full", "read only": "read" }[perm.toLowerCase()] ?? null;
    return out;
  }
  if (kind === "opencode") {
    const line = lines.filter((l) => /┃\s+\S/.test(l) && l.includes(" · ")).at(-1);
    if (!line) return out;
    const parts = line.replace(/^.*?┃\s+/, "").split(/\s+·\s+/);
    out.mode = parts[0] || null;
    out.model = parts[1] || null;
    if (parts[2] && /^[\w-]+$/.test(parts[2])) out.effort = parts[2];
    // "9.9K (5%)": the context in use.
    const ctx = lines.map((l) => /(\d+(?:[.,]\d+)?[KkMm]?)\s+\((\d+)%\)/.exec(l)).filter(Boolean).at(-1);
    if (ctx) out.context = { pct: Number(ctx[2]), text: ctx[1] };
    return out;
  }
  if (kind === "omp") {
    const line = lines.filter((l) => /\s>\s\[\w+\]\s.+?\s>/.test(l)).at(-1);
    if (!line) return out;
    const m = /\[(\w+)\]\s+(.+?)\s+>/.exec(line);
    out.effort = effortWord(m[1]);
    out.model = m[2];
    const c = /-(\d+)%-/.exec(line);
    if (c) out.context = { pct: Number(c[1]) };
    // " pi > [high] Opus 5.5 > Plan > …": plan mode is a segment of its own.
    out.mode = /\s>\s+Plan\s+>/.test(line) ? "plan" : "default";
    out.goal = goalOf(lines);
    // "… > loop Loop running 1/2 > …" while /loop repeats a prompt.
    const loop = /\s>\s+loop\s+(.+?)\s+>/.exec(line);
    out.loop = loop ? loop[1].replace(/^Loop\s+/, "") : null;
    return out;
  }
  return out;
}
