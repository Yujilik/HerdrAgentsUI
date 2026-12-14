import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFooter, parseSkills, matchCommands, parseClaudeInit, CODEX_COMMANDS, OMP_COMMANDS, OPENCODE_COMMANDS, CLAUDE_COMMANDS } from "../mods/agents-ui/core/commands.js";
import { switchSteps, toggleSteps, typeable, keysFor, matchModel, TOGGLES } from "../mods/agents-ui/core/controls.js";
import { parseCodexModels, parseOmpModels } from "../mods/agents-ui/core/providers.js";

// Footers as each terminal draws them.
const CLAUDE = `
 ▐▛███▛█   Claude Code v2.1.346
▝▜██████▀  Haiku 5.5 · Claude Ultra
${"─".repeat(60)}
❯ Try "write a test"
${"─".repeat(60)}
  Project goal: off
  ⏵⏵ bypass permissions on (shift+tab to cycle)`;
const CODEX = `• Daybreak on. Applies to new turns.

› Ask Codex to do anything

  GPT-6.3-Astra high fast · /private/tmp/probe
  ← for agents · ? for shortcuts`;
const OPENCODE = `     Build · DeepSeek V4.1 Flash Free · 4.3s · 83.0 tok/s
  ┃
  ┃  Build · Big Pickle OpenCode · low
  ╹▀▀▀▀▀▀▀▀`;
const OMP = ` pi > [med] Opus 5.5 > [T] …/probe > S0.03 >--2%-------:---|-----1M-
╰─`;

test("claude footer: permission mode and status lines", () => {
  const f = parseFooter("claude", CLAUDE);
  assert.equal(f.mode, "bypass permissions");
  assert.equal(f.model, "Haiku 5.5");
  assert.deepEqual(f.lines, ["Project goal: off"]);
});

test("codex footer: model, effort, fast and daybreak", () => {
  const f = parseFooter("codex", CODEX);
  assert.equal(f.model, "GPT-6.3-Astra");
  assert.equal(f.effort, "high");
  assert.equal(f.fast, true);
  assert.equal(f.daybreak, true);
  assert.equal(parseFooter("codex", "  GPT-6.3-Astra medium · ~/x").fast, false);
});

test("opencode footer: agent, model and variant, not a reply's stats line", () => {
  const f = parseFooter("opencode", OPENCODE);
  assert.equal(f.mode, "Build");
  assert.equal(f.model, "Big Pickle OpenCode");
  assert.equal(f.effort, "low");
});

test("omp footer: effort, model and context", () => {
  const f = parseFooter("omp", OMP);
  assert.equal(f.effort, "medium");
  assert.equal(f.model, "Opus 5.5");
  assert.deepEqual(f.context, { pct: 2 });
  assert.equal(f.loop, null);
});

test("omp footer: a running /loop", () => {
  const f = parseFooter("omp", ` - 0s > [high] Opus 5.5 > loop Loop running 1/2 > [T] …/probe > S0.19 >-2%---|---1M-\n╰─`);
  assert.equal(f.loop, "running 1/2");
  assert.equal(f.model, "Opus 5.5");
});

test("a footer that isn't there says nothing", () => {
  for (const k of ["claude", "codex", "opencode", "omp"]) assert.equal(parseFooter(k, "hello").model, null);
});

test("skills from SKILL.md front matter, folded descriptions included", () => {
  const text = "\x1ereview\n---\nname: review\ndescription: \"Code review\"\n---\n# x\n"
    + "\x1efolded\n---\ndescription: >\n  one\n  two\n---\n"
    + "\x1eplain\nno front matter\n"
    + "\x1ereview\n---\nname: review\n---\n";
  assert.deepEqual(parseSkills(text), [
    { name: "review", desc: "Code review" },
    { name: "folded", desc: "one two" },
    { name: "plain", desc: "" },
  ]);
});

test("matching: prefix, then word prefix, then contains, then description", () => {
  const list = [{ name: "review", desc: "" }, { name: "rjs-goal", desc: "" }, { name: "goal", desc: "" }, { name: "x", desc: "set a goal" }, { name: "subgoals", desc: "" }];
  assert.deepEqual(matchCommands(list, "goal").map((c) => c.name), ["goal", "rjs-goal", "subgoals"]);
  assert.deepEqual(matchCommands(list, "set").map((c) => c.name), ["x"]);
  assert.equal(matchCommands(list, "").length, list.length);
});

test("claude initialize reply: commands, models with efforts, fast", () => {
  const reply = JSON.stringify({ type: "control_response", response: { response: {
    commands: [{ name: "goal", description: "Set a goal (user)", argumentHint: "[x]" }],
    models: [{ value: "default" }, { value: "opus", displayName: "Opus 5.5", resolvedModel: "claude-opus-5-5", supportedEffortLevels: ["low", "max"] }],
    fast_mode_state: "off", current_permission_mode: "default",
  } } });
  const info = parseClaudeInit(`{"type":"system"}\n${reply}\n`);
  assert.deepEqual(info.commands, [{ name: "goal", desc: "Set a goal", hint: "[x]" }]);
  assert.deepEqual(info.models, [{ id: "opus", label: "Opus 5.5", resolved: "claude-opus-5-5", efforts: ["low", "max"] }]);
  assert.equal(info.fast, false);
  assert.equal(parseClaudeInit("nothing"), null);
});

test("static menus hold the commands the composer relies on", () => {
  const names = (l) => l.map(([n]) => n);
  for (const n of ["model", "fast", "daybreak", "goal"]) assert.ok(names(CODEX_COMMANDS).includes(n), n);
  for (const n of ["model", "effort", "goal", "fast"]) assert.ok(names(OMP_COMMANDS).includes(n), n);
  for (const n of ["models", "variants", "goal"]) assert.ok(names(OPENCODE_COMMANDS).includes(n), n);
  assert.ok(names(CLAUDE_COMMANDS).includes("permissions"));
});

test("switch steps: each agent's way", () => {
  assert.deepEqual(switchSteps("codex", { effort: "high", cur: { model: "gpt-x" } }), [{ send: "/model gpt-x --reasoning=high" }]);
  assert.deepEqual(switchSteps("codex", { model: "gpt-y", cur: { model: "gpt-x", effort: "ultra" } }), [{ send: "/model gpt-y" }]);
  assert.deepEqual(switchSteps("codex", { effort: "high" }), []);
  assert.deepEqual(switchSteps("claude", { model: "opus", effort: "max" }), [{ send: "/model opus" }, { wait: 1200 }, { send: "/effort max" }]);
  assert.deepEqual(switchSteps("omp", { effort: "high" }), [{ send: "/effort high" }]);
  const oc = switchSteps("opencode", { model: "opencode/big-pickle", label: "big-pickle" });
  assert.deepEqual(oc[0], { send: "/models" });
  assert.deepEqual(oc.find((s) => s.type), { type: "big pickle" });
  assert.deepEqual(oc.at(-1), { keys: ["enter"] });
});

test("toggles", () => {
  assert.deepEqual(toggleSteps("claude", "fast", true), [{ send: "/fast on" }]);
  assert.deepEqual(toggleSteps("codex", "daybreak", true), [{ send: "/daybreak" }]);
  assert.deepEqual(toggleSteps("opencode", "fast", true), [{ send: "/fast" }]);
  // OpenCode has a fast speed only for some models: the switch says which.
  assert.deepEqual(TOGGLES.opencode.map((t) => [t.id, t.needs]), [["fast", "speed"]]);
});

test("typing into a search box: letters, digits and spaces only", () => {
  assert.equal(typeable("GPT-6.3 Astra (new) extra words"), "gpt 6 3");
  assert.deepEqual(keysFor("a b"), ["a", "space", "b"]);
});

test("a footer's model name finds the catalog model", () => {
  const omp = [{ id: "anthropic/claude-opus-5", label: "Claude Opus 5" }, { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5" }];
  assert.equal(matchModel(omp, "Opus 5.5").id, "anthropic/claude-opus-5-5");
  assert.equal(matchModel([{ id: "opencode/big-pickle", label: "big-pickle" }], "Big Pickle OpenCode").id, "opencode/big-pickle");
  assert.equal(matchModel([{ id: "haiku", label: "Haiku 5.5", resolved: "claude-haiku-5-5" }], "claude-haiku-5-5").id, "haiku");
  assert.equal(matchModel([{ id: "gpt-6.3-astra", label: "GPT-6.3-Astra" }], "GPT-6.3-Astra").id, "gpt-6.3-astra");
  assert.equal(matchModel(omp, "Sonnet 9"), null);
});

test("model lists carry their effort levels", () => {
  const codex = parseCodexModels(JSON.stringify({ models: [{ slug: "a", display_name: "A", visibility: "list",
    supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }], default_reasoning_level: "low", additional_speed_tiers: ["fast"] }] }));
  assert.deepEqual(codex[0], { id: "a", label: "A", efforts: ["low", "high"], effort: "low", fast: true });
  const omp = parseOmpModels(JSON.stringify({ models: [{ provider: "p", id: "m", selector: "p/m", name: "M", thinking: ["low", "max"] }] }));
  assert.deepEqual(omp[0].efforts, ["low", "max"]);
});

test("a usage warning in the terminal becomes the banner, not a status line", () => {
  const f = parseFooter("claude", `${"─".repeat(30)}\n❯\n${"─".repeat(30)}\n  You've used 96% of your weekly limit · resets Sun 13:00\n  Project goal: off`);
  assert.deepEqual(f.limit, { percent: 96, text: "You've used 96% of your weekly limit · resets Sun 13:00" });
  assert.deepEqual(f.lines, ["Project goal: off"]);
});

test("ultracode: toggled through /effort, read from Claude's own words", () => {
  assert.deepEqual(toggleSteps("claude", "ultracode", true), [{ send: "/effort ultracode on" }]);
  const box = `${"─".repeat(30)}\n❯\n${"─".repeat(30)}`;
  assert.equal(parseFooter("claude", `Ultracode on (this session only): x\n${box}`).ultracode, true);
  assert.equal(parseFooter("claude", `Ultracode on (this session only)\nUltracode off. Effort stays high\n${box}`).ultracode, false);
  assert.equal(parseFooter("claude", `Ultracode isn't available on Haiku\n${box}`).ultracode, false);
  assert.equal(parseFooter("claude", box).ultracode, undefined);
});

test("claude: the effort line and the box's ultracode label", () => {
  const text = `                    ◐ medium · ultracode · /effort\n${"─".repeat(20)} ultracode ─\n❯\n${"─".repeat(30)}\n  ⏸ manual mode on`;
  const f = parseFooter("claude", text);
  assert.equal(f.effort, "medium");
  assert.equal(f.ultracode, true);
  assert.equal(f.mode, "manual mode");
});

test("codex permissions from a turn's settings, goals from the screen", async () => {
  const { permOf, PERMS } = await import("../mods/agents-ui/core/controls.js");
  const { goalOf, parseFooter } = await import("../mods/agents-ui/core/commands.js");
  assert.equal(permOf({ sandbox_policy: { type: "workspace-write" }, approvals_reviewer: "user" }), "ask");
  assert.equal(permOf({ sandbox_policy: { type: "danger-full-access" } }), "full");
  assert.equal(permOf({ sandbox_policy: { type: "read-only" } }), "read");
  assert.equal(permOf({ sandbox_policy: { type: "workspace-write" }, approvals_reviewer: "auto_review" }), "auto");
  assert.deepEqual(PERMS.map((p) => p.id), ["ask", "auto", "full", "read"]);
  assert.equal(goalOf(["• Usage: /goal [<objective>|clear|edit|pause|resume] No goal is currently set."]), "none");
  const screen = ["• Goal active Objective: ship the parser", "• ok", "› Ask Codex to do anything", "  GPT-6.1-Sol · /x", "  ← for agents · ? for shortcuts            Goal achieved (4s)"];
  assert.deepEqual(goalOf(screen), { text: "ship the parser", state: "achieved" });
  assert.deepEqual(goalOf(["  ← for agents            Goal paused (1m)"]), { text: null, state: "paused" });
  const codex = parseFooter("codex", "› Ask Codex\n\n  GPT-6.1-Sol medium · /tmp/x\n  ← for agents · ? for shortcuts      Plan mode (⇧tab to cycle) · f2");
  assert.equal(codex.mode, "plan");
  assert.equal(parseFooter("codex", "  GPT-6.1-Sol xhigh · /tmp/x\n  ← for agents").mode, "default");
  assert.equal(parseFooter("omp", " pi > [high] Opus 5.5 > Plan > [T] …/x > (sub) >-2%---:|---1M-").mode, "plan");
  assert.equal(parseFooter("omp", " pi > [high] Opus 5.5 > [T] …/x > (sub) >-2%---:|---1M-").mode, "default");
});

test("send now and stop keys, as measured against each CLI", async () => {
  const { SEND_NOW, stopKeys } = await import("../mods/agents-ui/core/controls.js");
  assert.deepEqual(stopKeys("opencode"), ["esc", "esc"]); // one Esc only arms it
  assert.deepEqual(stopKeys("claude"), ["esc"]);
  assert.equal(SEND_NOW.codex, undefined); // Codex takes a mid-turn message at once
  assert.deepEqual(SEND_NOW.omp.then, ["enter"]); // omp puts it back in the input box
  assert.deepEqual(SEND_NOW.claude.then, []);
});
