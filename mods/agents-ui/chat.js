// A coding agent's terminal, shown as a conversation.
//
// A pane with props { terminal, kind? } (kind: the adapter id, known before
// the agent reports itself). It finds the agent's own transcript, reads it as
// it grows, and draws it as messages; what you type is pasted into the
// agent's terminal, so the agent itself is untouched and the terminal stays
// one click away.

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, TextView, TextareaState, Textarea, InputState, Input, ScrollHandle, Popup } from "gpui-base";
import { exec, openFile, revealFile, under } from "./sys.js";
import { agents, panes, focused, run, theme, home, appHome, checking, readTextFile, writeTextFile, hc, pickFiles, shared, setShared, nextCommand, layout, layoutOptions, settings, window as appWindow } from "herdr";
import * as fs from "fs/promises";
import { ChatModel, clip } from "./core/model.js";
import { toolLabel } from "./core/tools.js";
import { parsePrompt } from "./core/prompt.js";
import { matchCommands, parseFooter } from "./core/commands.js";
import { TOGGLES, CYCLE, MODES, PERMS, SEND_NOW, stopKeys, switchSteps, toggleSteps, keysFor, matchModel } from "./core/controls.js";
import { editsOf, fileName } from "./core/diff.js";
import { planOf, latestPlan, isAgentTool } from "./core/plan.js";
import { IMAGE, withAttachments, splitAttachments, atToken, matchFiles } from "./core/files.js";
import { pasteImage, thumbOf, pictureOf, sweep, filesIn, isOurs } from "./attach.js";
import { liveOf, caughtUp } from "./core/live.js";
import { loadCatalog } from "./catalog.js";
import { adapterFor, adapterById } from "./adapters/index.js";
import { readLines, foreground, sendText, sendKeys, screen } from "./io.js";
import { pairs, showTerminal } from "./actions.js";

const SENT = "agents-ui.sent"; // localStorage: paths attached from here
const INFO = "agents-ui.info"; // { [terminal]: { title, model } } for the pane header

// True when the shown layout draws this mod as its pane header (the agents-ui
// layout): the header then carries the title and the UI: chat / terminal button.
export function headerIsOurs(node = layout()) {
  if (!node || typeof node !== "object") return false;
  if (node.content?.pane?.header?.content?.mod === "agents-ui") return true;
  return (node.children ?? []).some((c) => headerIsOurs(c));
}

const ICON = (n) => `mods/agents-ui/icons/${n}.svg`;

// Set to true to log to <app home>/data/agents-ui/debug.log.
const DEBUG = false;
let debugBuf = "";
let debugWrite = Promise.resolve();
export function debug(...args) {
  if (!DEBUG || checking()) return;
  debugBuf += new Date().toISOString() + " " + args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ") + "\n";
  const dir = `${appHome()}/data/agents-ui`;
  // One write at a time: two at once would each read the old file and the last would win.
  debugWrite = debugWrite.then(async () => {
    if (!debugBuf) return;
    const add = debugBuf;
    debugBuf = "";
    await fs.mkdir(dir, { recursive: true }).catch(() => {});
    const old = await fs.readFile(`${dir}/debug.log`, "utf8").catch(() => "");
    await fs.writeFile(`${dir}/debug.log`, (old + add).slice(-200000));
  }).catch(() => {});
}
const LOST_MS = 20000; // idle this long without a sent message showing: it didn't arrive
const LOST_KEEP_MS = 10 * 60 * 1000; // then it offers Send again this long
const sleep = (cx, ms) => new Promise((res) => cx.timer.after(ms, () => res()));
const SHOWN_TURNS = 60;
const MONO = "JetBrains Mono";
// Messages, the working line and the composer keep to one centred column, as
// chat apps do. Its width is the layout's "Chat width" option (Settings > Look;
// install.sh declares it): 1 (narrowest) to 5 (the whole pane, null), else 2.
const CHAT_WIDTHS = { 1: 520, 2: 640, 3: 880, 4: 1200, 5: null };
const DEFAULT_WIDTH = "2";
const columnWidth = () => {
  let v = null;
  try { v = layoutOptions()?.chat_width; } catch {}
  return Object.prototype.hasOwnProperty.call(CHAT_WIDTHS, v) ? CHAT_WIDTHS[v] : CHAT_WIDTHS[DEFAULT_WIDTH];
};
const column = (el) => {
  const w = columnWidth();
  return h_flex().w_full().justify_center().child(div().w_full().min_w(0).when(w != null, (d) => d.max_w(w)).child(el));
};
// The space beside the column, the same above and below the messages.
const SIDE = 16;
// The column as drawn: the option's width, or the pane's when that is narrower.
const shownColumn = (paneW) => Math.min(columnWidth() ?? Infinity, paneW ? paneW - 2 * SIDE : Infinity);
// Narrower than the default: the composer's toolbar gives up some text to fit;
// narrower still, the model name shortens more and the context ring loses its number.
const tightColumn = (paneW) => shownColumn(paneW) < CHAT_WIDTHS[DEFAULT_WIDTH];
const narrowColumn = (paneW) => shownColumn(paneW) < 500;
// Pickers that open over the chat stay this wide at most, whatever the column.
const POPUP_MAX = 640;
// The mark on a picker's chosen row, at its right edge (a 12px slot either way,
// so what's left of it stays put): with the ×, switches and slider there.
const checkMark = (t, on) => div().flex_none().w(12).flex().justify_end().child(on ? svg(ICON("check")).size(12).text_color(t.accent) : div());
const TYPEABLE = /^[a-z0-9 /._=:-]+$/;

// A person's message as they typed it: no Markdown, line breaks kept.
const plain = (text) => text.replace(/([\\`*_{}\[\]()#+\-.!|>~<])/g, "\\$1").replace(/\n/g, "  \n");
const fence = (text) => {
  const n = Math.max(3, ...[...String(text).matchAll(/`{3,}/g)].map((m) => m[0].length + 1));
  return "`".repeat(n) + "\n" + text + "\n" + "`".repeat(n);
};
// A colour with an alpha, for a tinted background (a theme colour is "#rrggbb").
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c + a : c);
// A single-answer question loses its pick once "something else" is typed.
const q1 = (a, qi) => (a.multi[qi] ? a.picks[qi] : null);
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const elapsed = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

export class ChatView {
  init(given, cx) {
    this.terminal = given.terminal ?? null;
    this.kind = given.kind ?? null;
    this.born = Date.now();
    debug("init", given);
    this.model = new ChatModel();
    this.sess = null;
    this.err = null;
    this.note = null; // why there's nothing to show yet
    this.prompt = null;
    this.pending = [];
    this.open = new Set(); // expanded tool groups, tools and thinking
    this.copied = null;
    this.hover = null;
    this.limit = SHOWN_TURNS;
    this.follow = true;
    this.seen = 0; // model.version last drawn
    this.scroll = ScrollHandle.new();
    this.cat = null; // models, / commands and skills (catalog.js)
    this.catKey = null;
    this.foot = null; // what the terminal's footer says (parseFooter)
    this.footAt = 0;
    this.local = {}; // what was switched here and the footer doesn't show
    this.panel = null; // "model" | "effort": the picker over the composer
    this.wants = {}; // what a click asked for, shown before the terminal says so
    this.sending = new Set(); // switches still being typed into the terminal
    this.queue = Promise.resolve(); // one switch at a time reaches the terminal
    this.menuSel = 0;
    this.menuFor = null;
    this.menuClosed = null;
    this.input = TextareaState.new({ placeholder: "Message the agent…  ( / for commands )" });
    this.input.set_auto_grow(1, 10);
    // The textarea answers Enter with "submit", after putting its line break
    // in: Enter sends (or picks from the / menu), Shift+Enter keeps the break.
    this.input.on("submit", (e, cx) => { if (!e?.shift) this.enter(cx); });
    this.input.on("change", (_e, cx) => { if (this.input.value().includes("@")) this.loadFiles(cx); cx.notify(); });
    // A paste with no text: the clipboard's image, attached.
    this.input.on("paste_other", (_e, cx) => this.pasteImage(cx));
    this.attach = []; // { path, name, image, thumb } to go with the next message
    // Attachments sent from here, by path; the paths are kept between runs so
    // old messages still draw them.
    this.sent = new Map();
    try { for (const p of JSON.parse(localStorage.getItem(SENT) ?? "[]")) this.sent.set(p, { path: p }); } catch {}
    this.thumbs = new Map(); // image path -> drawable copy (attach.js)
    this.pics = new Map(); // transcript image -> drawable file
    this.jobs = []; // work asked for while drawing, done by the reading loop
    this.filter = InputState.new({ placeholder: "Filter models" });
    this.goalIn = InputState.new({ placeholder: "An objective to keep working toward…" });
    this.goalIn.on("change", (_e, cx) => cx.notify());
    this.goalIn.on("submit", (_e, cx) => this.setGoal(cx));
    // omp's /loop: how many times (or how long), and the prompt.
    this.loopN = InputState.new({ placeholder: "3, 10m…" });
    this.loopP = InputState.new({ placeholder: "A prompt to repeat…" });
    for (const st of [this.loopN, this.loopP]) { st.on("change", (_e, cx) => cx.notify()); st.on("submit", (_e, cx) => this.startLoop(cx)); }
    this.otherIn = [0, 1, 2, 3].map((qi) => {
      const st = InputState.new({ placeholder: "Something else…" });
      st.on("change", (_e, cx) => { const a = this.askState(); if (a && st.value().trim()) a.picks[qi] = q1(a, qi); cx.notify(); });
      return st;
    });
    this.filter.on("change", (_e, cx) => cx.notify());
    // ↑/↓/Tab/Esc move through the / menu while it is open (its wrapper is
    // then "AuiMenu"); otherwise the message box keeps them.
    try {
      cx.bind_keys([
        { keystroke: "up", action: "aui_menu_up", context: "AuiMenu > Input" },
        { keystroke: "down", action: "aui_menu_down", context: "AuiMenu > Input" },
        { keystroke: "tab", action: "aui_menu_tab", context: "AuiMenu > Input" },
        { keystroke: "escape", action: "aui_menu_escape", context: "AuiMenu > Input" },
        { keystroke: "escape", action: "aui_panel_escape", context: "AuiPanel > Input" },
      ]);
    } catch {}
    this.input.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
    if (checking() || !this.terminal) return;
    sweep();
    this.startReading(cx);
    // The palette's "agents-ui.toggle"; in the agents-ui layout the header answers it.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle" && !headerIsOurs() && this.myPane() && focused()?.pane === this.myPane().pane) this.showTerminal();
      }
    });
  }

  myPane() {
    const map = pairs();
    const id = Object.keys(map).find((p) => map[p] === this.terminal);
    return id ? panes().find((p) => p.pane === id) ?? null : null;
  }

  // Title and model, for the pane header.
  publish() {
    const label = this.current().label;
    const info = { title: this.model.title ?? null, model: label ?? (this.model.model ? this.model.model.replace(/^claude-/, "") : null) };
    const all = shared(INFO) ?? {};
    const old = all[this.terminal];
    if (old?.title === info.title && old?.model === info.model) return;
    setShared(INFO, { ...all, [this.terminal]: info });
  }

  agent() {
    return agents().find((a) => a.address === this.terminal) ?? null;
  }

  pane() {
    return panes().find((p) => p.terminal === this.terminal) ?? null;
  }

  // ---- reading ------------------------------------------------------------

  // The reading loop. One runs at a time: starting another (gen) stops the one before.
  startReading(cx) {
    const gen = (this.loopGen = (this.loopGen ?? 0) + 1);
    this.beat = Date.now();
    cx.spawn(async (cx) => this.loop(cx, gen));
  }

  // A loop that stopped beating (a reload of the mod can strand its task, and
  // then the chat never reads again) is replaced the next time the chat draws.
  // A pass can take up to ~40 s (a slow exec times out at 20 s, twice).
  watchLoop(cx) {
    if (checking() || Date.now() - (this.beat ?? Date.now()) < 60000) return;
    debug("loop stalled; restarting", this.terminal);
    this.locateNow = true;
    this.startReading(cx);
  }

  async loop(cx, gen) {
    this.drawV = 0;
    let lastLocate = 0;
    for (;;) {
      if (gen !== this.loopGen) return;
      this.beat = Date.now();
      const status = this.agent()?.status ?? null;
      const before = `${this.model.version}|${status}|${JSON.stringify(this.prompt)}|${this.err}|${this.note}|${JSON.stringify(this.foot)}|${this.catV}|${Object.keys(this.wants).length}|${this.drawV}|${JSON.stringify(this.live)}`;
      try {
        if (this.locateNow || Date.now() - lastLocate > (this.sess ? 4000 : 1500)) {
          this.locateNow = false;
          lastLocate = Date.now();
          await this.locate();
        }
        if (this.sess) await this.pull();
        // While it works, every pass: the reply as it is written, and what
        // it is doing; else the footer every few seconds.
        const kind = this.kindNow();
        if (kind && status !== "blocked" && (status === "working" || Date.now() - this.footAt > 2000)) {
          this.footAt = Date.now();
          const text = await screen(this.terminal, status === "working" ? 200 : 60);
          this.foot = this.readFoot(kind, text);
          const lastUser = this.pending.at(-1)?.text ?? this.model.items.findLast((i) => i.role === "user")?.text ?? null;
          this.live = status === "working" ? liveOf(kind, text, { lastUser }) : null;
        }
        if (status !== "working") this.live = null;
        if (status === "blocked") {
          const text = await screen(this.terminal, 40);
          this.prompt = parsePrompt(text) ?? { question: text.split("\n").filter((l) => l.trim()).slice(-12).join("\n"), options: [], raw: true };
        } else this.prompt = null;
        this.err = null;
      } catch (e) {
        this.err = String(e?.message ?? e);
        debug("loop error", this.err, e?.stack ?? "");
      }
      this.alive = Date.now(); // Herdr answered this pass's calls
      while (this.jobs.length) await this.jobs.shift()();
      if (this.ask?.fresh) { this.ask.fresh = false; for (const st of this.otherIn) st.set_value(""); }
      this.settlePending();
      this.publish();
      const after = `${this.model.version}|${status}|${JSON.stringify(this.prompt)}|${this.err}|${this.note}|${JSON.stringify(this.foot)}|${this.catV}|${Object.keys(this.wants).length}|${this.drawV}|${JSON.stringify(this.live)}`;
      if (after !== before || this.pending.length || status === "working") cx.notify();
      const visible = appWindow()?.visible !== false;
      await sleep(cx, this.jobs.length ? 50 : !visible ? 4000 : status === "working" || status === "blocked" ? 700 : 1600);
    }
  }

  async locate() {
    const ag = this.agent();
    const pane = this.pane();
    const adapter = adapterFor(ag?.app, ag?.program?.key ?? pane?.program?.key) ?? adapterById(this.kind);
    if (!adapter) {
      this.note = ag ? `HerdrAgentsUI can't read ${ag.program?.name ?? ag.app ?? "this agent"} yet.` : "No agent is running in this terminal.";
      return;
    }
    const proc = await foreground(this.terminal);
    if (proc?.cwd) this.cwd = proc.cwd;
    this.loadCat(adapter.id, proc?.cwd ?? null);
    const found = await adapter.locate(proc ?? {}, { readTextFile, home: home(), exec, hc, terminal: this.terminal });
    debug("locate", this.terminal, adapter.id, proc, found);
    if (!found) {
      if (!this.sess) this.note = `Waiting for ${adapter.name} to start a conversation…`;
      return;
    }
    const key = `${adapter.id}:${found.file ?? found.key}`;
    if (this.sess?.key === key) return;
    this.model.reset();
    this.limit = SHOWN_TURNS;
    this.follow = true;
    this.sess = { adapter, ...found, key, offset: 0, skipFirst: false, skipped: false, state: {} };
    this.note = null;
  }

  async pull() {
    const s = this.sess;
    if (s.adapter.poll) {
      await s.adapter.poll(s, this.model, { readTextFile, home: home(), exec, hc });
      return;
    }
    // Earlier segments first (a Codex rewind starts a new file), each up to
    // where the next one cut back to.
    while (s.before?.length) {
      const b = s.before[0];
      b.offset ??= 0;
      const r = await readLines(b.file, b.offset, { filter: s.adapter.filter ?? "", skipFirst: Boolean(b.skipFirst) });
      b.offset = r.offset;
      b.skipFirst = r.skipFirst;
      for (const line of r.lines) {
        let d;
        try { d = JSON.parse(line); } catch { continue; }
        if (!b.keep(d)) continue;
        try { s.adapter.apply(this.model, d, s.state); } catch (e) { this.err = `${s.adapter.name}: ${e?.message ?? e}`; }
      }
      if (r.missing || r.offset >= r.size) s.before.shift();
      else return;
    }
    for (let k = 0; k < 6; k++) {
      const r = await readLines(s.file, s.offset, { filter: s.adapter.filter ?? "", skipFirst: s.skipFirst });
      debug("pull", this.terminal, s.offset, "->", r.offset, r.size, r.lines.length, "items", this.model.items.length);
      if (r.missing) return;
      if (s.offset === 0 && r.skipped) s.skipped = true;
      s.offset = r.offset;
      s.skipFirst = r.skipFirst;
      for (const line of r.lines) {
        let d;
        try { d = JSON.parse(line); } catch { continue; }
        try { s.adapter.apply(this.model, d, s.state); } catch (e) { this.err = `${s.adapter.name}: ${e?.message ?? e}`; }
      }
      if (r.offset >= r.size) return;
    }
  }

  // Messages you sent show at once; they go when the agent's transcript has them.
  // The agent may reword what it was sent: Claude Code turns an image's path
  // into "[Image #1]" at the front. Compare the words, not the attachments.
  settlePending() {
    if (!this.pending.length) return;
    const known = (p) => this.sent.has(p) || isOurs(p);
    // A shell line reads "!ls" as sent, "! ls" as Claude Code records it.
    const words = (text) => splitAttachments(String(text).replace(/\[Image #\d+\]/g, "").replace(/^\s*!\s*/, "!"), known).text
      .split("\n").map((l) => l.trim()).filter((l) => l && !known(l.replace(/^"|"$/g, ""))).join("\n");
    const recent = this.model.items.filter((i) => i.role === "user").slice(-20).map((i) => words(i.text));
    const st = this.agent()?.status;
    const busy = st === "working" || st === "blocked";
    const now = Date.now();
    this.pending = this.pending.filter((p) => {
      if (recent.includes(words(p.text))) return false;
      // While the agent works it may hold a message until its next step, for
      // as long as the turn lasts. Idle a while and still not in its
      // transcript: it never got it. A /command or !shell line shows no
      // message of its own, so it just goes.
      // Before the transcript is found, nothing can show it arrived.
      if (busy || !this.sess) { p.idle = null; return true; }
      p.idle ??= now;
      const gone = now - p.at > LOST_MS && now - p.idle > LOST_MS;
      if (gone && /^[/!]/.test(p.text.trim())) return false;
      p.lost = gone;
      return now - p.idle < LOST_KEEP_MS;
    });
  }

  resend(cx, p) {
    this.pending = this.pending.filter((x) => x !== p);
    this.pending.push({ text: p.text, at: Date.now(), queued: this.queues(p.text) });
    cx.notify();
    cx.spawn(async (cx) => {
      try { await sendText(this.terminal, p.text); }
      catch (e) { this.err = `Couldn't send: ${e?.message ?? e}`; }
      cx.notify();
    });
  }

  dismiss(cx, p) {
    this.pending = this.pending.filter((x) => x !== p);
    cx.notify();
  }

  // The footer, keeping Claude's effort: its "◐ medium · /effort" line goes
  // away a while after the last change.
  readFoot(kind, text) {
    const f = parseFooter(kind, text);
    if (kind === "claude" && f.effort == null && this.foot?.effort) f.effort = this.foot.effort;
    return f;
  }

  kindNow() {
    return this.sess?.adapter?.id ?? this.kind ?? null;
  }

  // Models, commands and skills for this agent in its folder: the kept list at
  // once, then a fresh one when it comes.
  loadCat(kind, cwd) {
    const key = `${kind}|${cwd ?? ""}`;
    // A list without models is asked for again (catalog.js rebuilds it after 30 s).
    if (this.catKey === key && (this.cat?.models?.length || Date.now() - (this.catAt ?? 0) < 30000)) return;
    this.catKey = key;
    this.catAt = Date.now();
    // The reading loop redraws when catV moves.
    const take = (cat) => { if (this.catKey === key && cat) { this.cat = cat; this.catV = (this.catV ?? 0) + 1; } };
    loadCatalog(kind, cwd, take).then(take)
      .catch((e) => debug("catalog", String(e?.message ?? e)));
  }

  // The model, effort and switches in use: the footer when it says, else what
  // was switched here, else the transcript and the agent's defaults.
  current() {
    const kind = this.kindNow();
    const f = this.foot ?? {};
    const models = this.cat?.models ?? [];
    // A model switched here holds until the transcript or footer moves on.
    const said = this.saidModel();
    if (this.local.model && said !== this.local.was) this.local = { ...this.local, model: null };
    const saidM = matchModel(models, said);
    const id = this.wanted("model", saidM?.id ?? null) ?? this.local.model ?? saidM?.id ?? null;
    const m = (id ? models.find((x) => x.id === id) : null) ?? saidM;
    const label = m?.label ?? (said ? said.replace(/^claude-/, "") : null);
    return {
      kind,
      model: m?.id ?? null,
      label,
      efforts: m?.efforts ?? [],
      speed: Boolean(m?.speed),
      effort: this.wanted("effort", f.effort) ?? f.effort ?? this.local.effort ?? this.cat?.effort ?? m?.effort ?? null,
      fast: this.wanted("fast", f.fast) ?? f.fast ?? this.local.fast ?? this.cat?.fast ?? false,
      daybreak: this.wanted("daybreak", f.daybreak) ?? f.daybreak ?? this.local.daybreak ?? false,
      ultracode: this.wanted("ultracode", f.ultracode) ?? f.ultracode ?? this.local.ultracode ?? false,
      mode: this.wanted("mode", f.mode) ?? f.mode ?? null,
      perm: this.wanted("perm", f.perm ?? this.model.perm) ?? f.perm ?? this.local.perm ?? this.model.perm ?? (kind === "codex" ? "ask" : null),
      goal: f.goal === "none" ? null : f.goal ? { ...f.goal, text: f.goal.text ?? this.model.goal?.text ?? this.local.goal?.text ?? null } : this.model.goal ?? this.local.goal ?? null,
      context: f.context ?? null,
      loop: ((w) => (w !== undefined ? w : f.loop ?? null))(this.wanted("loop", f.loop ?? null)),
      lines: f.lines ?? [],
      limit: f.limit ?? null,
    };
  }

  // A click shows at once; the terminal's own word wins once it agrees, or
  // after a few seconds (the command failed, or the terminal never says).
  wanted(field, said) {
    const w = this.wants[field];
    if (!w) return undefined;
    if (said === w.value || Date.now() - w.at > 8000) { delete this.wants[field]; return undefined; }
    return w.value;
  }

  // The model the agent names: its footer, but for Claude the transcript
  // first (its banner keeps the model it started with).
  saidModel() {
    const f = this.foot ?? {};
    return (this.kindNow() === "claude" ? this.model.model ?? f.model : f.model ?? this.model.model) ?? null;
  }

  // Types steps into the agent's terminal (see core/controls.js).
  async runSteps(steps, cx) {
    for (const st of steps) {
      // Typed key by key it takes about a second; hc send waits ~5 s for the
      // terminal to settle. Anything hc keys can't name is pasted.
      if (st.send) await (TYPEABLE.test(st.send) ? sendKeys(this.terminal, ...keysFor(st.send), "enter") : sendText(this.terminal, st.send));
      else if (st.keys) await sendKeys(this.terminal, ...st.keys);
      else if (st.type) await sendKeys(this.terminal, ...keysFor(st.type));
      else if (st.wait) await sleep(cx, st.wait);
    }
  }

  // Claude Code saves a /model or /effort as the default for every new
  // session; a switch made in one chat puts the defaults back.
  async keepClaudeDefaults(cx, fn) {
    const f = `${home()}/.claude/settings.json`;
    const read = () => readTextFile(f).catch(() => null);
    // The defaults as they were before the first of overlapping switches.
    if (!this.claudeBase) {
      const text = await read();
      try { this.claudeBase = { json: JSON.parse(text), users: 0 }; } catch { this.claudeBase = null; }
    }
    const base = this.claudeBase;
    await fn();
    if (!base) return;
    base.users++;
    // Claude saves a moment later, and the effort per model later still: put
    // the keys back each time the file moves, for a few seconds, without
    // holding up the next switch. (A mod's fs writes only under the app's
    // folder; writeTextFile writes anywhere here, if the file is still `now`.)
    cx.spawn(async (cx) => {
      const KEYS = ["model", "effortLevel", "modelSettings"];
      let last = null;
      for (let waited = 0; waited < 8000; waited += 400) {
        await sleep(cx, 400);
        const now = await read();
        if (now == null || now === last) continue;
        last = now;
        try {
          const after = JSON.parse(now);
          let changed = false;
          for (const k of KEYS) {
            if (JSON.stringify(after[k]) === JSON.stringify(base.json[k])) continue;
            if (k in base.json) after[k] = base.json[k]; else delete after[k];
            changed = true;
          }
          if (changed) { const out = JSON.stringify(after, null, 2) + "\n"; await writeTextFile(f, out, now); last = out; }
        } catch {}
      }
      if (--base.users === 0 && this.claudeBase === base) this.claudeBase = null;
    });
  }

  // Shows the change at once and types it into the terminal after any
  // switch still on its way, so clicks never wait on each other.
  enqueue(cx, id, steps) {
    const kind = this.kindNow();
    if (typeof steps !== "function" && !steps.length) return;
    this.sending.add(id);
    const prev = this.queue;
    let done;
    this.queue = new Promise((r) => { done = r; });
    cx.notify();
    cx.spawn(async (cx) => {
      await prev;
      try {
        const go = typeof steps === "function" ? () => steps(cx) : () => this.runSteps(steps, cx);
        if (kind === "claude") await this.keepClaudeDefaults(cx, go); else await go();
      } catch (e) { this.err = `Couldn't switch: ${e?.message ?? e}`; }
      done();
      this.sending.delete(id);
      cx.notify();
      // Read the footer now rather than at the next poll; what it reports
      // after the command is the truth (an agent can refuse a switch).
      await sleep(cx, 400);
      try {
        this.foot = this.readFoot(kind, await screen(this.terminal, 60));
        this.footAt = Date.now();
        if (!this.queueLength()) for (const k of ["effort", "fast", "daybreak", "ultracode", "mode", "perm"]) if (this.foot[k] != null) delete this.wants[k];
        if (!this.queueLength() && this.foot.model) delete this.wants.model;
      } catch {}
      cx.notify();
    });
  }

  queueLength() {
    return this.sending.size;
  }

  switchTo(cx, { model = null, effort = null, label = null }, what) {
    const kind = this.kindNow();
    if (!kind) return;
    const cur = this.current();
    const steps = switchSteps(kind, { model, effort, label, cur: { model: cur.model, effort: cur.effort } });
    if (!steps.length) return;
    this.panel = null;
    const now = Date.now();
    if (model) {
      this.wants.model = { value: model, at: now };
      this.local = { ...this.local, model, was: cur.model === model ? this.local.was : this.saidModel() };
    }
    if (effort) { this.wants.effort = { value: effort, at: now }; this.local = { ...this.local, effort }; }
    this.enqueue(cx, what, steps);
  }

  // Claude and Codex reset the effort with the model: it is kept when the new
  // model has it (Codex otherwise gets the model's default).
  pickModel(cx, m) {
    const kind = this.kindNow(), cur = this.current();
    const keep = cur.effort && (m.efforts ?? []).includes(cur.effort) ? cur.effort : null;
    const effort = kind === "codex" ? keep ?? m.effort ?? null : kind === "claude" ? keep : null;
    this.switchTo(cx, { model: m.id, label: m.label, effort }, "model");
  }

  pickEffort(cx, e) {
    this.switchTo(cx, { effort: e }, "effort");
  }

  flip(cx, tg) {
    const on = !this.current()[tg.id];
    const steps = toggleSteps(this.kindNow(), tg.id, on);
    if (!steps.length) return;
    this.wants[tg.id] = { value: on, at: Date.now() };
    this.local = { ...this.local, [tg.id]: on };
    this.enqueue(cx, tg.id, steps);
  }

  // A picker over the composer: its button opens and closes it; Esc or a
  // press anywhere else closes it too. The keyboard goes to the model filter
  // (or stays in the message box), where Esc is heard.
  openPanel(cx, which) {
    const closedNow = this.panelClosed?.which === which && Date.now() - this.panelClosed.at < 400;
    if (this.panel === which || closedNow) { this.panel = null; this.panelClosed = null; return cx.notify(); }
    this.panel = which;
    if (which === "model" && (this.cat?.models?.length ?? 0) > 10) this.filter.focus(); else this.input.focus();
    cx.notify();
  }

  // The press on a picker's own button also lands outside the picker:
  // remember it so that button closes rather than reopens.
  closePanel(cx) {
    if (!this.panel) return;
    this.panelClosed = { which: this.panel, at: Date.now() };
    this.panel = null;
    cx.notify();
  }

  // Shift+Tab until the footer names the mode picked: a few tenths of a
  // second a step. One that never comes round is remembered as unreachable.
  setMode(cx, id) {
    const kind = this.kindNow();
    this.panel = null;
    // A mode a command turns on and off (omp's /plan): the command of the
    // mode being entered or left. Read before the click shows as wanted.
    const from = this.current().mode;
    const toggle = this.modesFor(kind).find((m) => m.toggle && (m.id === id || m.id === from))?.toggle;
    this.wants.mode = { value: id, at: Date.now() };
    this.enqueue(cx, "mode", async (cx) => {
      // A mode turned on and off by a command (omp's /plan).
      if (toggle) {
        if (parseFooter(kind, await screen(this.terminal, 60)).mode === id) return;
        await sendKeys(this.terminal, ...keysFor(toggle), "enter");
        for (let w = 0; w < 20; w++) { await sleep(cx, 80); if (parseFooter(kind, await screen(this.terminal, 60)).mode === id) return; }
        delete this.wants.mode;
        return;
      }
      // Only these cycle modes with Shift+Tab (in omp it changes the thinking effort).
      if (!["claude", "codex", "opencode"].includes(kind)) { delete this.wants.mode; return; }
      const seen = [];
      for (let i = 0; i < 8; i++) {
        const now = parseFooter(kind, await screen(this.terminal, 60)).mode;
        if (now === id) return;
        if (seen.includes(now)) break; // all the way round
        seen.push(now);
        await sendKeys(this.terminal, "shift+tab");
        // Wait for the footer to move before reading it again.
        for (let w = 0; w < 10; w++) {
          await sleep(cx, 60);
          if (parseFooter(kind, await screen(this.terminal, 60)).mode !== now) break;
        }
      }
      this.unreachable = new Set([...(this.unreachable ?? []), id]);
      delete this.wants.mode;
    });
  }

  // The switches this agent and model have.
  toggles(cur) {
    return (TOGGLES[cur.kind] ?? []).filter((tg) => !tg.needs || cur[tg.needs]);
  }

  // The modes to offer: OpenCode's own agents when it lists them.
  modesFor(kind) {
    if (kind === "opencode" && this.cat?.agents?.length) return this.cat.agents;
    return MODES[kind] ?? [];
  }

  // Codex's /permissions: its menu, the preset's digit, and a yes to the
  // full-access warning.
  setPerm(cx, id) {
    const at = PERMS.findIndex((p) => p.id === id);
    if (at < 0) return;
    this.panel = null;
    this.wants.perm = { value: id, at: Date.now() };
    this.local = { ...this.local, perm: id };
    this.enqueue(cx, "perm", async (cx) => {
      await sendKeys(this.terminal, ...keysFor("/permissions"));
      await sleep(cx, 200);
      await sendKeys(this.terminal, "enter");
      await sleep(cx, 500);
      await sendKeys(this.terminal, String(at + 1));
      if (PERMS[at].confirm) {
        await sleep(cx, 500);
        if (/Enable full access\?/.test(await screen(this.terminal, 30))) await sendKeys(this.terminal, "1");
      }
    });
  }

  // A goal the agent keeps working toward (Codex /goal, omp /goal).
  setGoal(cx, action = null) {
    const kind = this.kindNow();
    const text = action ? "" : this.goalIn.value().trim();
    if (!action && !text) return;
    this.goalIn.set_value("");
    this.panel = null;
    this.local = { ...this.local, goal: action === "clear" ? null : action ? { ...(this.local.goal ?? this.current().goal ?? {}), state: action === "pause" ? "paused" : "active" } : { text, state: "active" } };
    this.follow = true;
    this.enqueue(cx, "goal", async (cx) => {
      if (kind === "omp") {
        // Its /goal asks for the objective in a box of its own.
        await sendKeys(this.terminal, ...keysFor("/goal"), "enter");
        await sleep(cx, 500);
        await hc(["send", "--force", this.terminal, text]);
      } else await sendText(this.terminal, action ? `/goal ${action}` : `/goal ${text}`);
    });
  }

  // ---- earlier conversations ---------------------------------------------

  openHistory(cx) {
    this.openPanel(cx, "history");
    if (this.panel !== "history") return;
    const adapter = this.sess?.adapter ?? adapterById(this.kindNow());
    if (!adapter?.sessions) return;
    const ask = (this.historyAsk = (this.historyAsk ?? 0) + 1);
    this.history = { loading: true, list: this.history?.list ?? [] };
    cx.spawn(async (cx) => {
      let list = [], err = null;
      try { list = await adapter.sessions({ cwd: this.cwd, file: this.sess?.file ?? null }, { readTextFile, home: home(), exec, hc }); }
      catch (e) { err = String(e?.message ?? e); }
      if (ask !== this.historyAsk) return;
      this.history = { list, err };
      cx.notify();
    });
  }

  // The conversation this chat shows.
  isCurrent(s) {
    return Boolean(this.sess && (this.sess.sessionId === s.id || this.sess.file?.includes(s.id)));
  }

  resumeSession(cx, s) {
    const kind = this.kindNow();
    const adapter = this.sess?.adapter ?? adapterById(kind);
    this.panel = null;
    this.model.reset();
    this.pending = [];
    this.live = null;
    this.follow = true;
    this.note = `Opening “${s.title}”…`;
    cx.notify();
    this.enqueue(cx, "resume", async (cx) => {
      try {
        if (kind === "opencode") await this.opencodeResume(cx, s.title);
        else await this.runSteps(adapter.resume(s), cx);
      } catch (e) { this.err = `Couldn't open that conversation: ${e?.message ?? e}`; }
      this.sess = null; // read whichever the agent shows now
      this.locateNow = true;
    });
  }

  // OpenCode's /sessions is a dialog: filter it by a word of the title, then
  // step down to the row that is the title.
  async opencodeResume(cx, title) {
    const T = this.terminal;
    await sendKeys(T, ...keysFor("/sessions"));
    await sleep(cx, 200);
    await sendKeys(T, "enter");
    let open = false;
    for (let i = 0; i < 25 && !open; i++) { await sleep(cx, 100); open = /Search sessions/.test(await screen(T, 0)); }
    if (!open) throw new Error("OpenCode's session list didn't open");
    const word = String(title).toLowerCase().split(/[^a-z0-9._-]+/).filter((w) => w.length >= 3).sort((a, b) => b.length - a.length)[0];
    if (word) { await sendKeys(T, ...keysFor(word)); await sleep(cx, 250); }
    const picked = async () => (await screen(T, 0)).split("\n").map((l) => /^\s*┃ {3}(\S.*?)\s*$/.exec(l)?.[1]).find(Boolean) ?? null;
    let last = null;
    for (let i = 0; i < 30; i++) {
      const at = await picked();
      if (at === String(title).trim()) { await sendKeys(T, "enter"); return; }
      if (i > 0 && at === last) break;
      last = at;
      await sendKeys(T, "down");
      await sleep(cx, 80);
    }
    await sendKeys(T, "esc");
    throw new Error("it isn't in OpenCode's session list");
  }

  historyPanel(t, cur, working) {
    const h = this.history ?? { loading: true, list: [] };
    const ago = (at) => {
      const s = Math.max(0, (Date.now() - at) / 1000);
      return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
    };
    const rows = (h.list ?? []).slice(0, 60).map((s, i) => {
      const at = this.isCurrent(s);
      const can = !at && !working;
      return h_flex().id(`rjc-hist-${i}`).px(10).h(30).gap(8).items_center().rounded(6)
        .when(at, (el) => el.bg(t.selected))
        .when(can, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.resumeSession(cx, s); }))
        .when(!at && working, (el) => el.opacity(0.55).tooltip("Wait for the agent to finish its turn"))
        .child(div().flex_none().w(14).child(at ? svg(ICON("check")).size(12).text_color(t.accent) : div()))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(s.title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(s.at)));
    });
    const empty = h.loading && !rows.length ? h_flex().p(10).gap(8).items_center().text_size(12).text_color(t.dim).child(svg(ICON("spinner")).size(12).spin(900)).child("Reading…")
      : h.err ? div().p(10).text_size(12).text_color(t.blocked).child(h.err)
      : div().p(10).text_size(12).text_color(t.dim).child("No earlier conversations in this folder");
    return v_flex().id("rjc-hist").w(380).max_w(POPUP_MAX).rounded(10).border_1().border_color(t.border).bg(t.raised).p(4).gap(1)
      .on_mouse_down_out((_e, cx) => this.closePanel(cx))
      .child(h_flex().px(10).pt(2).pb(4).items_center()
        .child(div().flex_1().text_size(12).font_semibold().child("Conversations in this folder"))
        .child(div().id("rjc-hist-x").flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.panel = null; cx.notify(); }).child(svg(ICON("x")).size(12))))
      .child(v_flex().id("rjc-hist-list").max_h(320).overflow_y_scrollbar().children(rows.length ? rows : [empty]));
  }

  // omp: /loop <count|duration> <prompt>; /loop again stops it.
  startLoop(cx) {
    const n = this.loopN.value().trim(), prompt = this.loopP.value().trim();
    if (!prompt) return;
    this.loopN.set_value(""); this.loopP.set_value("");
    this.panel = null;
    this.wants.loop = { value: "starting", at: Date.now() };
    this.follow = true;
    this.enqueue(cx, "loop", async () => sendText(this.terminal, ["/loop", n, prompt].filter(Boolean).join(" ")));
  }

  stopLoop(cx) {
    this.wants.loop = { value: null, at: Date.now() };
    this.enqueue(cx, "loop", async () => sendText(this.terminal, "/loop"));
  }

  // ---- the / and $ menu ---------------------------------------------------

  // Open while the box holds only "/word" ($word for Codex skills).
  menu() {
    const raw = this.input.value();
    // @file anywhere: the folder's files.
    const at = atToken(raw, this.input.selected_range()?.start ?? raw.length);
    if (at) {
      if (this.menuClosed === raw || !this.files?.length) return null;
      const rows = matchFiles(this.files, at.query, 60).map((f) => ({ name: f }));
      if (!rows.length) return null;
      if (raw !== this.menuFor) { this.menuFor = raw; this.menuSel = 0; }
      return { mark: "@", rows, sel: Math.min(this.menuSel, rows.length - 1), at };
    }
    if (!this.cat) return null;
    const v = raw.replace(/\n/g, "");
    const m = /^([/$])(\S*)$/.exec(v);
    if (!m || this.menuClosed === v) return null;
    const list = m[1] === "$" ? (this.cat.skills ?? []) : (this.cat.commands ?? []);
    const rows = matchCommands(list, m[2]);
    if (!rows.length) return null;
    if (v !== this.menuFor) { this.menuFor = v; this.menuSel = 0; }
    return { mark: m[1], rows, sel: Math.min(this.menuSel, rows.length - 1) };
  }

  menuKey(cx, k) {
    const m = this.menu();
    if (!m) return;
    if (k === "up" || k === "down") this.menuSel = (m.sel + (k === "up" ? -1 : 1) + m.rows.length) % m.rows.length;
    else if (k === "tab") return this.choose(cx, m.mark, m.rows[m.sel]);
    else if (k === "escape") this.menuClosed = m.mark === "@" ? this.input.value() : this.input.value().replace(/\n/g, "");
    cx.notify();
  }

  // A pick goes into the box, to add what it takes and send.
  choose(cx, mark, row) {
    if (!row) return;
    if (mark === "@") {
      const v = this.input.value(), at = this.menu()?.at;
      if (!at) return;
      const name = /\s/.test(row.name) ? `"${row.name}"` : row.name;
      this.input.set_value("");
      this.input.replace(`${v.slice(0, at.start)}@${name} ${v.slice(at.end).replace(/^ /, "")}`);
      this.input.focus();
      return cx.notify();
    }
    this.input.set_value("");
    this.input.replace(`${mark}${row.name} `);
    this.input.focus();
    this.menuClosed = null;
    cx.notify();
  }

  // Enter: pick from the menu, else send what's typed without Enter's break.
  enter(cx) {
    const m = this.menu();
    if (m) return this.choose(cx, m.mark, m.rows[m.sel]);
    const v = this.input.value();
    const at = this.input.selected_range()?.start ?? v.length;
    if (at > 0 && v[at - 1] === "\n") this.input.set_value(v.slice(0, at - 1) + v.slice(at));
    this.send(cx);
  }

  // ---- acting -------------------------------------------------------------

  send(cx) {
    const typed = this.input.value().replace(/\s+$/, "");
    const files = this.attach;
    if (!typed.trim() && !files.length) return;
    // Attachments go as paths on the message's last lines: every agent
    // reads a file, or looks at an image, given its path.
    const text = withAttachments(typed, files.map((a) => a.path));
    for (const a of files) this.sent.set(a.path, a);
    if (files.length) try { localStorage.setItem(SENT, JSON.stringify([...this.sent.keys()].slice(-300))); } catch {}
    this.input.set_value("");
    this.attach = [];
    const edit = this.editing;
    this.editing = null;
    // A new conversation shows at once: Codex and OpenCode start its file
    // only with its first message.
    const fresh = !files.length && /^\/(new|clear|reset|fresh)\s*$/.test(typed.trim());
    if (fresh) { this.model.reset(); this.pending = []; this.live = null; }
    else this.pending.push({ text, at: Date.now(), queued: this.queues(text) });
    this.follow = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (edit) await (this.kindNow() === "codex" ? this.codexRewindTo(cx, edit) : this.rewindTo(cx, edit.text));
        await sendText(this.terminal, text);
      }
      catch (e) {
        this.err = `Couldn't send: ${e?.message ?? e}`;
        this.pending = this.pending.filter((p) => p.text !== text);
        this.input.set_value(typed);
        this.attach = files;
      }
      cx.notify();
    });
  }

  // ---- attachments --------------------------------------------------------

  async addFiles(cx, paths) {
    for (const path of paths ?? []) {
      if (!path || this.attach.some((a) => a.path === path)) continue;
      const a = { path, name: fileName(path), image: IMAGE.test(path), thumb: null };
      this.attach.push(a);
      cx.notify();
      if (a.image) { a.thumb = await thumbOf(path).catch(() => null); this.thumbs.set(path, a.thumb); cx.notify(); }
    }
    this.input.focus();
  }

  pasteImage(cx) {
    cx.spawn(async (cx) => {
      const file = await pasteImage().catch(() => null);
      if (file) await this.addFiles(cx, [file]);
    });
  }

  pickAttach(cx) {
    cx.spawn(async (cx) => {
      const got = await pickFiles({ prompt: "Attach", multiple: true }).catch(() => null);
      if (got?.length) await this.addFiles(cx, got);
    });
  }

  // The folder's files for the @ menu, fetched when an @ is typed.
  loadFiles(cx) {
    if (!this.cwd || this.filesBusy || (this.filesAt && Date.now() - this.filesAt < 30000 && this.filesCwd === this.cwd)) return;
    this.filesBusy = true;
    const cwd = this.cwd;
    cx.spawn(async (cx) => {
      try { this.files = await filesIn(cwd); this.filesAt = Date.now(); this.filesCwd = cwd; } catch {}
      this.filesBusy = false;
      cx.notify();
    });
  }

  // A drawable copy of an image file, made once. (Asked for while drawing,
  // where no work can start: the reading loop does it.)
  thumbFor(cx, path) {
    if (this.thumbs.has(path)) return this.thumbs.get(path);
    this.thumbs.set(path, null);
    this.jobs.push(async () => { this.thumbs.set(path, await thumbOf(path).catch(() => null)); this.drawn(); });
    return null;
  }

  // Something loaded for a frame already drawn: redraw now if we can, else
  // the reading loop sees drawV move.
  drawn() {
    this.drawV = (this.drawV ?? 0) + 1;
  }

  // A transcript's image as a drawable file, written once.
  picFor(cx, img) {
    if (!img?.data) return null;
    const key = img.data.length + ":" + img.data.slice(0, 64) + img.data.slice(-64);
    if (this.pics.has(key)) return this.pics.get(key);
    this.pics.set(key, null);
    this.jobs.push(async () => { this.pics.set(key, await pictureOf(img).catch(() => null)); this.drawn(); });
    return null;
  }

  keys(cx, ...k) {
    cx.spawn(async (cx) => {
      try { await sendKeys(this.terminal, ...k); } catch (e) { this.err = String(e?.message ?? e); }
      cx.notify();
    });
  }

  interrupt(cx) {
    cx.spawn(async (cx) => { await this.stopTurn(cx); cx.notify(); });
  }

  // Stops the agent's turn with its own keys (OpenCode needs Esc twice).
  async stopTurn(cx) {
    const keys = stopKeys(this.kindNow());
    if (keys.length === 1) { await hc(["interrupt", this.terminal]); return; }
    for (const [i, k] of keys.entries()) { if (i) await sleep(cx, 200); await sendKeys(this.terminal, k); }
  }

  // Messages waiting for the agent's next step, sent now: the turn stops and
  // the agent takes them (see SEND_NOW). Its reply so far stays.
  canSendNow() {
    return this.pending.some((p) => !p.lost && p.queued) && this.agent()?.status === "working" && Boolean(SEND_NOW[this.kindNow()]);
  }

  // A message sent now waits for the agent's next step: it is working. (Not a
  // /command: Claude Code runs those at once, and records nothing.)
  queues(text) {
    return this.agent()?.status === "working" && !/^\//.test(String(text).trim());
  }

  sendNow(cx) {
    const how = SEND_NOW[this.kindNow()];
    if (!how || this.sendingNow) return;
    this.sendingNow = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.stopTurn(cx);
        if (how.then.length) {
          for (let i = 0; i < 40 && this.agent()?.status === "working"; i++) await sleep(cx, 200);
          await sleep(cx, 250);
          await sendKeys(this.terminal, ...how.then);
        }
      } catch (e) {
        this.err = `Couldn't send now: ${e?.message ?? e}`;
      }
      this.sendingNow = false;
      cx.notify();
    });
  }

  showTerminal() {
    showTerminal(this.myPane()?.pane, this.terminal);
  }

  copy(cx, id, text) {
    cx.write_to_clipboard(text);
    this.copied = id;
    cx.notify();
    cx.timer.after(1400, (cx) => { if (this.copied === id) { this.copied = null; cx.notify(); } });
  }

  toggle(cx, id) {
    if (this.open.has(id)) this.open.delete(id); else this.open.add(id);
    cx.notify();
  }

  // ---- drawing ------------------------------------------------------------

  render(cx) {
    this.watchLoop(cx);
    const t = theme();
    const ag = this.agent();
    if (this.model.version !== this.seen || this.pending.length !== this.seenPending) {
      const pos = this.scroll.offset(), view = this.scroll.viewport_size(), all = this.scroll.content_size();
      const atEnd = all.height === 0 || Math.abs(pos.y) + view.height >= all.height - 24;
      if (atEnd) this.follow = true;
      this.seen = this.model.version;
      this.seenPending = this.pending.length;
    }
    const rows = this.rows(t, cx);
    if (this.follow) this.scroll.scroll_to_item(rows.length - 1);
    return v_flex()
      .id("rjc-root")
      .size_full()
      // The pane's width (window px / zoom), so a narrow pane tightens the toolbar too.
      .on_size_change((size, cx) => {
        const w = Math.round(size.width / (Number(settings()?.zoom) || 1));
        if (w !== this.paneW) { this.paneW = w; cx.notify(); }
      })
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(14)
      .when(!headerIsOurs(), (el) => el.child(this.header(t, ag)))
      .child(
        div().flex_1().min_h(0).relative()
          .child(
            v_flex().id("rjc-scroll").size_full().overflow_y_scrollbar().track_scroll(this.scroll)
              .px(SIDE).pt(16).pb(8).gap(16)
              // A wheel up lets go of the bottom at once (otherwise the next
              // redraw pulls the view back down, and it shakes); coming back
              // down to the end follows again.
              .on_scroll_wheel((e, cx) => {
                const up = (e?.delta?.y ?? 0) > 0 || (e?.delta_lines?.y ?? 0) > 0;
                const pos = this.scroll.offset(), view = this.scroll.viewport_size(), all = this.scroll.content_size();
                const atEnd = !up && Math.abs(pos.y) + view.height >= all.height - 24;
                if (this.follow !== atEnd) { this.follow = atEnd; cx.notify(); }
              })
              .children(rows.map((r) => column(r))))
          .when(!this.follow, (el) => el.child(
            div().id("rjc-jump").absolute().bottom(12).right(SIDE).size(30).rounded(15).bg(t.raised).border_1().border_color(t.border)
              .flex().items_center().justify_center().cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => { this.follow = true; cx.notify(); })
              .child(svg(ICON("arrow-down")).size(14).text_color(t.muted)))))
      .child(this.status(t, ag, cx))
      .child(this.composer(t, ag));
  }

  header(t, ag) {
    const p = ag?.program ?? this.pane()?.program;
    const icon = p?.icon ? (p.tint ? svg(p.icon).size(15).text_color(t.foreground) : image(p.icon).w(15).h(15)) : svg(ICON("chat")).size(15).text_color(t.muted);
    const title = this.model.title ?? ag?.title ?? "";
    return h_flex().id("rjc-head").h(40).flex_none().px(14).gap(8).items_center().border_b_1().border_color(t.border).bg(t.chrome)
      .child(div().flex_none().child(icon))
      .child(div().flex_none().font_semibold().text_size(13).child(p?.name ?? "Agent"))
      .when(Boolean(title), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(title)))
      .when(!title, (el) => el.child(div().flex_1()))
      .when(Boolean(this.model.model), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(this.model.model.replace(/^claude-/, ""))))
      .child(h_flex().id("rjc-tui").flex_none().h(26).px(9).gap(6).items_center().rounded(7).cursor_pointer()
        .text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Show the agent's terminal")
        .on_click((_e, cx) => { cx.stop_propagation(); this.showTerminal(); })
        .child(svg(ICON("terminal")).size(13))
        .child("Terminal"));
  }

  rows(t, cx) {
    const out = [];
    if (this.note && !this.model.items.length) out.push(div().py(40).w_full().text_center().text_color(t.dim).child(this.note));
    const turns = this.model.turns();
    const from = Math.max(0, turns.length - this.limit);
    if (this.sess?.skipped || from > 0) {
      out.push(h_flex().w_full().justify_center().child(
        div().id("rjc-more").px(10).py(4).rounded(7).text_size(12).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.muted))
          .when(from > 0, (el) => el.on_click((_e, cx) => { this.limit += SHOWN_TURNS; this.follow = false; cx.notify(); }))
          .child(from > 0 ? `Show ${Math.min(from, SHOWN_TURNS)} earlier` : "Earlier messages aren't loaded")));
    }
    for (const turn of turns.slice(from)) {
      if (turn.kind === "user") out.push(this.userRow(t, cx, turn.item.id, turn.item.text, turn.item.images ?? [], false));
      else if (turn.kind === "note") out.push(this.noteRow(t, turn.item));
      else out.push(this.assistantRow(t, turn));
    }
    // "Send now" goes under the last message that waits for the agent's next step.
    const lastQueued = this.pending.findLast((p) => p.queued && !p.lost);
    for (const [k, p] of this.pending.entries()) out.push(this.userRow(t, cx, `pending-${k}`, p.text, [], p, p === lastQueued));
    const live = this.liveText();
    if (live) out.push(this.liveRow(t, live, Boolean(this.live?.preview)));
    if (this.model.lastTurnMs && this.agent()?.status !== "working" && turns.at(-1)?.kind === "assistant")
      out.push(div().text_size(11.5).text_color(t.dim).mt(-8).child(`Worked for ${elapsed(this.model.lastTurnMs)}`));
    out.push(div().h(1).w_full());
    return out;
  }

  // `sent` is the pending message (see send) while the agent hasn't got it.
  userRow(t, cx, id, text, images, sent, lastPending = false) {
    const pending = Boolean(sent);
    const lost = Boolean(sent?.lost);
    const waiting = this.pending.filter((p) => !p.lost && p.queued).length;
    const hovered = this.hover === id;
    // Files sent from here ride on the message's last lines: drawn, not spelled out.
    const split = splitAttachments(text, (p) => this.sent.has(p) || isOurs(p));
    const files = split.files;
    // Claude Code's stand-ins for the pictures drawn here.
    const body = images.length ? split.text.replace(/\[Image #\d+\]\s?/g, "").trim() : split.text;
    const pics = [
      ...images.map((img, i) => ({ key: `${id}-i${i}`, rel: this.picFor(cx, img), path: null, known: Boolean(img?.data) })),
      ...files.filter((f) => IMAGE.test(f)).map((f, i) => ({ key: `${id}-f${i}`, rel: this.thumbFor(cx, f), path: f, known: true })),
    ];
    const docs = files.filter((f) => !IMAGE.test(f));
    return v_flex().id(`u-${id}`).w_full().items_end().gap(4)
      .on_hover((h, cx) => { const v = h ? id : this.hover === id ? null : this.hover; if (v !== this.hover) { this.hover = v; cx.notify(); } })
      .when(pics.length > 0, (el) => el.child(h_flex().max_w("85%").gap(6).flex_wrap().justify_end()
        .when(pending, (el) => el.opacity(0.6))
        .children(pics.map((p) => this.picture(t, p)))))
      .when(Boolean(body) || docs.length > 0, (el) => el.child(
        v_flex().max_w("85%").min_w(0).px(13).py(8).gap(6).rounded(12).bg(t.raised)
          .when(pending, (el) => el.opacity(0.6))
          .when(docs.length > 0, (el) => el.child(h_flex().gap(6).flex_wrap().children(docs.map((f, i) => this.fileChip(t, `${id}-d${i}`, f)))))
          .when(Boolean(body), (el) => el.child(div().child(body)))))
      .child(h_flex().h(18).gap(6).items_center().text_size(11.5).text_color(t.dim)
        .when(lost, (el) => el.child(div().text_color(t.ansi3).child("Didn't reach the agent"))
          .child(this.rowLink(t, `${id}-again`, "Send again", "Send this message to the agent again", (cx) => this.resend(cx, sent)))
          .child(this.rowLink(t, `${id}-drop`, "Dismiss", "Remove this message from the chat", (cx) => this.dismiss(cx, sent))))
        .when(pending && !lost, (el) => el.child(this.sendingNow ? "Sending now…" : lastPending && this.canSendNow() ? (waiting > 1 ? "These wait for the agent's next step" : "Waits for the agent's next step") : "Sending…"))
        // The agent reads it at its next step; this stops the turn so it reads it now.
        .when(pending && !lost && lastPending && !this.sendingNow && this.canSendNow(), (el) => el.child(
          this.rowLink(t, "rjc-send-now", waiting > 1 ? "Send all now" : "Send now", "Stop the agent's turn so it reads this message now", (cx) => this.sendNow(cx))))
        .when(!pending && hovered && this.canEdit(), (el) => el.child(this.editButton(t, id, body)))
        .when(!pending && hovered, (el) => el.child(this.copyButton(t, `cu-${id}`, text))));
  }

  // An image in a message: a click opens it in the system's viewer.
  picture(t, p) {
    const W = 180, H = 130;
    const file = p.path ?? (p.rel ? `${appHome()}/${p.rel}` : null);
    return div().id(`pic-${p.key}`).w(W).h(H).rounded(10).overflow_hidden().border_1().border_color(t.border).bg(t.surface)
      .flex().items_center().justify_center()
      .when(Boolean(file), (el) => el.cursor_pointer().tooltip(p.path ?? "Open the image")
        .on_click((_e, cx) => { cx.stop_propagation(); openFile(file); }))
      .child(p.rel ? image(p.rel).w(W).h(H) : p.known ? svg(ICON("spinner")).size(14).text_color(t.dim).spin(900)
        : h_flex().gap(6).items_center().text_size(12).text_color(t.dim).child(svg(ICON("image")).size(14)).child("Image"));
  }

  fileChip(t, id, path) {
    return h_flex().id(`fchip-${id}`).h(26).px(8).gap(6).items_center().rounded(7).bg(t.surface).border_1().border_color(t.border)
      .text_size(12).cursor_pointer().tooltip(path).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); revealFile(path); })
      .child(svg(ICON("file")).size(12).text_color(t.muted))
      .child(div().max_w(220).truncate().child(fileName(path)));
  }

  // Editing an earlier message: Claude Code (/rewind) and Codex (Esc Esc)
  // go back to before it.
  canEdit() {
    const st = this.agent()?.status;
    return /^(claude|codex)$/.test(this.kindNow() ?? "") && Boolean(st) && st !== "working" && st !== "blocked";
  }

  editButton(t, id, text) {
    return h_flex().id(`eu-${id}`).gap(4).px(5).h(18).rounded(5).items_center().cursor_pointer().text_size(11.5)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Edit and resend: the conversation goes back to before this message (files stay as they are)")
      .on_click((_e, cx) => { cx.stop_propagation(); this.startEdit(cx, id, text); })
      .child(svg(ICON("pencil")).size(12))
      .child("Edit");
  }

  startEdit(cx, id, text) {
    // How many of your messages come after it: Codex steps back that many.
    const users = this.model.items.filter((i) => i.role === "user");
    const at = users.findIndex((i) => i.id === id);
    this.editing = { id, text, after: at >= 0 ? users.length - 1 - at : 0 };
    this.input.set_value("");
    this.input.replace(text);
    this.input.focus();
    cx.notify();
  }

  // /rewind, up the list to the message, "Restore conversation", then the
  // old text it puts back in the box is cleared.
  async rewindTo(cx, text) {
    const T = this.terminal;
    const norm = (x) => String(x ?? "").replace(/\[Image #\d+\]/g, "").replace(/…/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const want = norm(text).slice(0, 40);
    await sendKeys(T, ...keysFor("/rewind"));
    await sleep(cx, 250);
    await sendKeys(T, "enter");
    let last = null, found = false;
    for (let i = 0; i < 100 && !found; i++) {
      await sleep(cx, i ? 60 : 500);
      const at = (await screen(T, 80)).split("\n").filter((l) => /^ {2,}❯ /.test(l)).at(-1)?.replace(/^\s*❯\s*/, "") ?? "";
      const n = norm(at);
      if (n && (n.startsWith(want.slice(0, Math.min(want.length, n.length))) || want.startsWith(n))) { found = true; break; }
      if (i > 1 && at === last) break; // the top
      last = at;
      await sendKeys(T, "up");
    }
    if (!found) { await sendKeys(T, "esc"); throw new Error("that message isn't in Claude's /rewind list"); }
    await sendKeys(T, "enter");
    await sleep(cx, 400);
    const opts = (await screen(T, 30)).split("\n").map((l) => /^\s*(?:❯\s*)?(\d)\.\s+(.*)$/.exec(l)).filter(Boolean);
    const pick = opts.find((m) => /^Restore conversation\s*$/.test(m[2])) ?? opts.find((m) => /^Restore conversation/.test(m[2]));
    if (!pick) { await sendKeys(T, "esc", "esc"); throw new Error("Claude didn't offer to restore the conversation"); }
    await sendKeys(T, pick[1]);
    // Claude puts the old message back in its box a moment later.
    for (let w = 0; w < 30 && !(await this.agentBox()); w++) await sleep(cx, 100);
    await this.clearAgentInput(cx);
  }

  // Codex: Esc Esc browses your messages from the last one, ← steps back,
  // Enter rewinds there and puts that message back in its box.
  async codexRewindTo(cx, edit) {
    const T = this.terminal;
    const norm = (x) => String(x ?? "").replace(/\[image[^\]]*\]/gi, "").replace(/…/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const want = norm(edit.text).slice(0, 30);
    await sendKeys(T, "esc");
    await sleep(cx, 300);
    await sendKeys(T, "esc");
    let browsing = false;
    for (let i = 0; i < 25 && !browsing; i++) {
      await sleep(cx, 100);
      browsing = (await screen(T, 0)).split("\n").slice(-4).some((l) => /Browsing.*rewind/.test(l));
    }
    if (!browsing) { await sendKeys(T, "esc"); throw new Error("Codex didn't open its message history (Esc Esc)"); }
    for (let i = 0; i < edit.after; i++) { await sendKeys(T, "left"); await sleep(cx, 50); }
    await sendKeys(T, "enter");
    let box = null;
    for (let w = 0; w < 30; w++) {
      await sleep(cx, 100);
      box = norm(await this.codexBox());
      if (box && (box.startsWith(want) || want.startsWith(box))) break;
    }
    const right = box && want && (box.startsWith(want) || want.startsWith(box));
    if (right) await this.clearCodexBox(cx, box);
    if (!right) throw new Error("Codex went back to a different message than the one edited; check its terminal");
  }

  // The text in Codex's box: from its last "› " line to the blank line under it.
  async codexBox() {
    const lines = (await screen(this.terminal, 0)).split("\n");
    const at = lines.findLastIndex((l) => /^› /.test(l));
    if (at < 0) return null;
    const out = [lines[at].slice(2)];
    for (let k = at + 1; k < lines.length && lines[k].trim() && /^ {2}/.test(lines[k]) && !/ · /.test(lines[k]); k++) out.push(lines[k]);
    return out.join(" ").trim();
  }

  // Empties Codex's box of `text`, a line at a time.
  async clearCodexBox(cx, text) {
    if (!text) return;
    const norm = (x) => String(x ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const head = norm(text).slice(0, 12);
    for (let i = 0; i < 40 && norm(await this.codexBox()).startsWith(head); i++) {
      await sendKeys(this.terminal, "ctrl+e", "ctrl+u", "backspace");
      await sleep(cx, 40);
    }
  }

  // What the agent's own message box holds ("" when empty, null if unseen).
  async agentBox() {
    const lines = (await screen(this.terminal, 40)).split("\n");
    const rules = lines.map((l, k) => (/^\s*─{8,}/.test(l) ? k : -1)).filter((k) => k >= 0);
    if (rules.length < 2) return null;
    return lines.slice(rules.at(-2) + 1, rules.at(-1)).join("").replace(/^\s*❯/, "").trim();
  }

  // Empties the agent's own message box, a line at a time.
  async clearAgentInput(cx) {
    for (let i = 0; i < 40 && (await this.agentBox()); i++) {
      await sendKeys(this.terminal, "ctrl+e", "ctrl+u");
      await sleep(cx, 40);
    }
  }

  copyButton(t, id, text) {
    const done = this.copied === id;
    return h_flex().id(id).gap(4).px(5).h(18).rounded(5).items_center().cursor_pointer().text_size(11.5)
      .text_color(done ? t.done : t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.copy(cx, id, text); })
      .child(svg(ICON(done ? "check" : "copy")).size(12))
      .child(done ? "Copied" : "Copy");
  }

  noteRow(t, it) {
    const color = it.tone === "error" ? t.ansi1 : it.tone === "warn" ? t.blocked : t.dim;
    const long = it.text.length > 160 || it.text.includes("\n");
    if (!long) return h_flex().w_full().justify_center().child(div().text_size(12).text_color(color).child(it.text));
    return div().w_full().rounded(8).bg(t.surface).px(10).py(6).text_size(12).text_color(color)
      .child(TextView.markdown(`n-${it.id}`, fence(clip(it.text, 3000))).selectable(true).raw_html(false));
  }

  assistantRow(t, turn) {
    // Consecutive tool calls fold into one row; file edits, plan updates and
    // subagents stand on their own.
    const blocks = [];
    for (const part of turn.parts) {
      if (part.kind === "tool") {
        const edits = editsOf(part.tool.name, part.tool.input);
        if (edits?.length) { blocks.push({ kind: "edit", id: part.id, part, edits }); continue; }
        const plan = planOf(part.tool.name, part.tool.input);
        if (plan) { blocks.push({ kind: "plan", id: part.id, part, plan }); continue; }
        if (isAgentTool(part.tool.name)) { blocks.push({ kind: "agent", id: part.id, part }); continue; }
        if (part.tool.name === "AskUserQuestion") { blocks.push({ kind: "asked", id: part.id, part }); continue; }
        const last = blocks.at(-1);
        if (last?.kind === "tools") last.tools.push(part);
        else blocks.push({ kind: "tools", id: part.id, tools: [part] });
      } else blocks.push(part);
    }
    const id = turn.id;
    const text = turn.parts.filter((p) => p.kind === "text").map((p) => p.text).join("\n\n");
    const hovered = this.hover === id;
    return v_flex().id(`a-${id}`).w_full().gap(8)
      .on_hover((h, cx) => { const v = h ? id : this.hover === id ? null : this.hover; if (v !== this.hover) { this.hover = v; cx.notify(); } })
      .children(blocks.map((b) => (b.kind === "tools" ? this.toolsRow(t, b) : b.kind === "edit" ? this.editBlock(t, b)
        : b.kind === "plan" ? this.planRow(t, b) : b.kind === "agent" ? this.agentRow(t, b.part) : b.kind === "asked" ? this.askedRow(t, b.part)
        : b.kind === "thinking" ? this.thinkingRow(t, b) : this.textBlock(t, b))))
      .when(Boolean(text), (el) => el.child(h_flex().h(18).gap(6).items_center()
        .when(hovered, (el) => el.child(this.copyButton(t, `ca-${id}`, text)))));
  }

  // The reply being written, as the terminal shows it, until the transcript has it.
  liveText() {
    const text = this.live?.text;
    if (!text || this.agent()?.status !== "working") return null;
    let last = null;
    for (let i = this.model.items.length - 1; i >= 0; i--) {
      const it = this.model.items[i];
      if (it.role === "user") break;
      if (it.role === "assistant" && it.kind === "text") { last = it.text; break; }
    }
    return caughtUp(text, last) ? null : text;
  }

  // A preview (omp: thinking and reply look alike on its screen) is dimmed.
  liveRow(t, text, preview = false) {
    return v_flex().id("rjc-live").w_full().gap(4)
      .child(div().w_full().min_w(0).when(preview, (el) => el.text_color(t.muted)).child(TextView.markdown("rjc-live-md", text + " ▍").selectable(true).raw_html(false)));
  }

  textBlock(t, it) {
    return div().w_full().min_w(0).child(TextView.markdown(`md-${it.id}`, it.text).selectable(true).raw_html(false));
  }

  thinkingRow(t, it) {
    const open = this.open.has(it.id);
    return v_flex().w_full().gap(4)
      .child(h_flex().id(`th-${it.id}`).gap(6).items_center().text_size(12.5).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.muted))
        .on_click((_e, cx) => this.toggle(cx, it.id))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12))
        .child(svg(ICON("thinking")).size(12))
        .child("Thinking"))
      .when(open, (el) => el.child(div().ml(23).pl(12).border_l_1().border_color(t.border).text_size(12.5).text_color(t.muted)
        .child(TextView.markdown(`thmd-${it.id}`, it.text).selectable(true).raw_html(false))));
  }

  toolsRow(t, group) {
    const tools = group.tools;
    const open = this.open.has(`g-${group.id}`);
    const running = tools.filter((x) => !x.tool.done);
    const failed = tools.filter((x) => x.tool.error).length;
    const names = [...new Set(tools.map((x) => toolLabel(x.tool.name)))];
    const label = `${tools.length} tool call${tools.length > 1 ? "s" : ""} · ${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""}`;
    const live = running.at(-1);
    return v_flex().w_full().gap(4)
      .child(h_flex().id(`tg-${group.id}`).gap(6).items_center().text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.toggle(cx, `g-${group.id}`))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none())
        .child(svg(ICON("tool")).size(12).flex_none())
        .child(div().flex_none().child(label))
        .when(failed > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`· ${failed} failed`)))
        .when(Boolean(live) && !open, (el) => el
          .child(svg(ICON("spinner")).size(12).flex_none().text_color(t.working).spin(900))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`${toolLabel(live.tool.name)} ${live.tool.summary}`))))
      .when(open, (el) => el.child(v_flex().ml(14).gap(2).children(tools.map((x) => this.toolRow(t, x)))));
  }

  toolRow(t, it) {
    const tool = it.tool;
    const open = this.open.has(it.id);
    const mark = !tool.done ? svg(ICON("spinner")).size(12).text_color(t.working).spin(900)
      : tool.error ? svg(ICON("alert")).size(12).text_color(t.ansi1) : svg(ICON("check")).size(12).text_color(t.dim);
    const input = tool.input == null ? "" : typeof tool.input === "string" ? tool.input
      : tool.input.command ? `$ ${Array.isArray(tool.input.command) ? tool.input.command.join(" ") : tool.input.command}`
      : JSON.stringify(tool.input, null, 2);
    return v_flex().w_full().gap(4)
      .child(h_flex().id(`tr-${it.id}`).gap(6).items_center().text_size(12.5).py(2).cursor_pointer()
        .hover((s) => s.bg(t.hover)).rounded(5).px(4)
        .on_click((_e, cx) => this.toggle(cx, it.id))
        .child(div().flex_none().child(mark))
        .child(div().flex_none().font_medium().text_color(t.foreground).child(toolLabel(tool.name)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(tool.summary || "")))
      .when(open, (el) => el.child(v_flex().ml(22).gap(6).rounded(8).bg(t.surface).border_1().border_color(t.border).px(10).py(8).text_size(12)
        .when(Boolean(input), (el) => el.child(TextView.markdown(`ti-${it.id}`, fence(clip(input, 2000))).selectable(true).raw_html(false)))
        .when(tool.done, (el) => el.child(div().text_color(tool.error ? t.ansi1 : t.muted)
          .child(TextView.markdown(`to-${it.id}`, fence(clip(tool.output || "(no output)", 6000))).selectable(true).raw_html(false))))));
  }

  // ---- file edits, plans, subagents ----------------------------------------

  // A path as the person knows it: from the agent's folder, or from home.
  shortPath(p) {
    const s = String(p ?? "");
    const rel = this.cwd ? under(s, this.cwd) : null;
    if (rel != null) return rel.replace(/\\/g, "/");
    const inHome = under(s, home());
    return inHome != null ? "~/" + inHome.replace(/\\/g, "/") : s;
  }

  editBlock(t, b) {
    return v_flex().w_full().gap(6).children(b.edits.map((f, k) => this.fileCard(t, `${b.id}-${k}`, f, b.part.tool)));
  }

  // One file an edit touched: its name and +/− counts, the changed lines
  // under it (a short change open, a long one a click away).
  fileCard(t, id, f, tool) {
    const key = `d-${id}`;
    const small = f.lines.length <= 24;
    const open = small !== this.open.has(key);
    const rel = this.shortPath(f.path);
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const verb = f.kind === "add" ? "Created" : f.kind === "delete" ? "Deleted" : null;
    const SHOWN = this.open.has(`${key}-all`) ? f.lines.length : 160;
    const lines = f.lines.slice(0, SHOWN);
    const hidden = f.lines.length - lines.length + f.more;
    const mark = !tool.done ? svg(ICON("spinner")).size(12).text_color(t.working).spin(900)
      : tool.error ? svg(ICON("alert")).size(12).text_color(t.ansi1) : null;
    return v_flex().id(`fc-${id}`).w_full().rounded(8).border_1().border_color(t.border).overflow_hidden()
      .child(h_flex().id(`fh-${id}`).h(32).px(10).gap(8).items_center().bg(t.surface).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.toggle(cx, key))
        .when(Boolean(tool.error), (el) => el.tooltip(clip(tool.output || "The edit failed", 400)))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
        .child(svg(ICON(f.kind === "add" ? "file-plus" : "file")).size(13).flex_none().text_color(t.muted))
        .when(Boolean(verb), (el) => el.child(div().flex_none().text_size(12.5).text_color(t.muted).child(verb)))
        .child(div().flex_none().max_w("60%").truncate().text_size(12.5).font_medium().child(fileName(f.path)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(dir))
        .when(f.added > 0, (el) => el.child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.ansi2).child(`+${f.added}`)))
        .when(f.removed > 0, (el) => el.child(div().flex_none().font_family(MONO).text_size(11.5).text_color(t.ansi1).child(`−${f.removed}`)))
        .when(Boolean(mark), (el) => el.child(div().flex_none().child(mark))))
      .when(open && lines.length > 0, (el) => el.child(v_flex().w_full().py(4).border_t_1().border_color(t.border).bg(t.background)
        .child(v_flex().w_full().font_family(MONO).text_size(12).children(lines.map((l) => this.diffLine(t, l))))
        .when(hidden > 0, (el) => el.child(div().id(`fm-${id}`).px(10).pt(4).text_size(11.5).text_color(t.dim)
          .when(f.more === 0, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
            .on_click((_e, cx) => this.toggle(cx, `${key}-all`)))
          .child(`${hidden} more line${hidden === 1 ? "" : "s"}${f.more === 0 ? " · show all" : ""}`)))));
  }

  diffLine(t, l) {
    if (l.k === "@") return div().px(10).py(2).text_size(11).text_color(t.dim).italic().child(l.text);
    const add = l.k === "+", del = l.k === "-";
    const text = l.text.replace(/\t/g, "    ") || " ";
    return h_flex().w_full().items_start()
      .when(add, (el) => el.bg(tint(t.ansi2, "1f")))
      .when(del, (el) => el.bg(tint(t.ansi1, "1f")))
      .child(div().flex_none().w(22).text_center().text_color(add ? t.ansi2 : del ? t.ansi1 : t.dim).child(add ? "+" : del ? "−" : ""))
      .child(div().flex_1().min_w(0).pr(10).text_color(add || del ? t.foreground : t.muted).child(text));
  }

  // A plan update in the conversation: how far along, the list a click away.
  planRow(t, b) {
    const items = b.plan.items;
    const done = items.filter((x) => x.status === "done").length;
    const open = this.open.has(`p-${b.id}`);
    return v_flex().w_full().gap(4)
      .child(h_flex().id(`pr-${b.id}`).gap(6).items_center().text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.toggle(cx, `p-${b.id}`))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none())
        .child(svg(ICON("list")).size(12).flex_none())
        .child(div().flex_none().child(`Updated the plan · ${done}/${items.length} done`)))
      .when(open, (el) => el.child(div().ml(18).child(this.planList(t, b.plan, `pl-${b.id}`))));
  }

  planList(t, plan, id) {
    return v_flex().id(id).gap(3)
      .when(Boolean(plan.note), (el) => el.child(div().text_size(12).text_color(t.muted).pb(2).child(plan.note)))
      .children(plan.items.map((x, i) => {
        const icon = x.status === "done" ? "circle-check" : x.status === "active" ? "circle-dot" : x.status === "cancelled" ? "x" : "circle";
        const color = x.status === "done" ? t.done : x.status === "active" ? t.accent : t.dim;
        const text = x.status === "active" && x.active ? x.active : x.text;
        return h_flex().id(`${id}-${i}`).gap(6).items_start().text_size(12.5)
          .child(div().flex_none().pt(2).child(svg(ICON(icon)).size(12).text_color(color)))
          .child(div().flex_1().min_w(0)
            .text_color(x.status === "active" ? t.foreground : x.status === "todo" ? t.muted : t.dim)
            .when(x.status === "active", (el) => el.font_medium())
            .when(x.status === "done" || x.status === "cancelled", (el) => el.line_through())
            .child(text));
      }));
  }

  // The agent's task list over the composer while it has work left.
  planPanel(t) {
    const plan = this.livePlan();
    if (!plan) return null;
    const done = plan.items.filter((x) => x.status === "done").length;
    const active = plan.items.find((x) => x.status === "active");
    const open = !this.open.has("plan-closed");
    return v_flex().id("rjc-plan").w_full().rounded(10).border_1().border_color(t.border).bg(t.raised).px(10).py(7).gap(6)
      .child(h_flex().id("rjc-plan-h").gap(6).items_center().cursor_pointer().text_size(12.5)
        .on_click((_e, cx) => this.toggle(cx, "plan-closed"))
        .child(svg(ICON("list")).size(12).flex_none().text_color(t.muted))
        .child(div().flex_none().font_semibold().child("Tasks"))
        .child(div().flex_none().text_color(t.dim).child(`${done}/${plan.items.length}`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(!open && active ? active.active ?? active.text : ""))
        .child(this.progress(t, done / plan.items.length))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim)))
      .when(open, (el) => el.child(div().id("rjc-plan-l").w_full().max_h(180).overflow_y_scrollbar().child(div().w_full().flex_none().child(this.planList(t, plan, "rjc-pl")))));
  }

  progress(t, frac) {
    const W = 56;
    return div().flex_none().w(W).h(4).rounded(2).bg(t.border)
      .child(div().h(4).rounded(2).bg(t.done).w(Math.max(frac > 0 ? 4 : 0, Math.round(W * frac))));
  }

  // The latest plan, while some of it is still to do, or the agent is on it.
  livePlan() {
    if (this.planCache?.v === this.model.version) return this.planCache.plan;
    const tools = this.model.items.filter((i) => i.kind === "tool").map((i) => i.tool);
    let plan = latestPlan(tools);
    if (plan && plan.items.every((x) => x.status === "done" || x.status === "cancelled") && this.agent()?.status !== "working") plan = null;
    this.planCache = { v: this.model.version, plan };
    return plan;
  }

  // A question the agent asked, and what came back.
  askedRow(t, it) {
    const tool = it.tool;
    const qs = Array.isArray(tool.input?.questions) ? tool.input.questions : [];
    const asked = qs.map((q) => q.question).filter(Boolean).join(" · ") || "A question";
    // "The user answered: "Q"="A", "Q2"="B". Read the answers…": each answer under its header.
    const out = String(tool.output ?? "");
    const pairs = [...out.matchAll(/"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/g)].map((m) => {
      const q = qs.find((x) => x.question === m[1]);
      return `${q?.header ?? m[1]}: ${m[2]}`;
    });
    const answer = !tool.done ? "" : pairs.length ? pairs.join("  ·  ") : out.replace(/^The user answered[^:]*:\s*/i, "").trim();
    return v_flex().w_full().pl(18).gap(2).text_size(12.5)
      .child(h_flex().gap(6).items_center().text_color(t.muted)
        .child(svg(ICON("question")).size(12).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(asked))
        .when(!tool.done, (el) => el.child(div().flex_none().text_color(t.accent).child("waiting for you"))))
      .when(Boolean(answer), (el) => el.child(div().ml(18).text_color(tool.error ? t.dim : t.foreground).child(clip(answer, 400))));
  }

  // A subagent the agent started: what it was asked, and its answer.
  agentRow(t, it) {
    const tool = it.tool;
    const inp = tool.input && typeof tool.input === "object" ? tool.input : {};
    const title = inp.description ?? inp.name ?? inp.task ?? tool.summary ?? "Subagent";
    const type = inp.subagent_type ?? inp.agent_type ?? inp.agent ?? null;
    const open = this.open.has(it.id);
    const prompt = typeof inp.prompt === "string" ? inp.prompt : typeof inp.message === "string" ? inp.message : null;
    const mark = !tool.done ? svg(ICON("spinner")).size(12).text_color(t.working).spin(900)
      : tool.error ? svg(ICON("alert")).size(12).text_color(t.ansi1) : svg(ICON("check")).size(12).text_color(t.dim);
    return v_flex().w_full().rounded(8).border_1().border_color(t.border).overflow_hidden()
      .child(h_flex().id(`ag-${it.id}`).h(32).px(10).gap(8).items_center().bg(t.surface).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.toggle(cx, it.id))
        .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
        .child(svg(ICON("agent")).size(13).flex_none().text_color(t.accent))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().child(String(title)))
        .when(Boolean(type), (el) => el.child(div().flex_none().px(6).py(1).rounded(5).bg(t.raised).text_size(11).text_color(t.muted).child(String(type))))
        .child(div().flex_none().child(mark)))
      .when(open, (el) => el.child(v_flex().px(12).py(8).gap(8).border_t_1().border_color(t.border).text_size(12.5)
        .when(Boolean(prompt), (el) => el.child(v_flex().gap(3)
          .child(div().text_size(11).font_semibold().text_color(t.dim).child("PROMPT"))
          .child(div().text_color(t.muted).child(TextView.markdown(`agp-${it.id}`, clip(prompt, 3000)).selectable(true).raw_html(false)))))
        .when(tool.done, (el) => el.child(v_flex().gap(3)
          .child(div().text_size(11).font_semibold().text_color(t.dim).child("RESULT"))
          .child(div().text_color(tool.error ? t.ansi1 : t.foreground)
            .child(TextView.markdown(`ago-${it.id}`, clip(tool.output || "(no output)", 8000)).selectable(true).raw_html(false)))))));
  }

  // Subagents still running, over the composer.
  runningAgents(t) {
    if (this.agent()?.status !== "working") return null;
    const live = this.model.items.filter((i) => i.kind === "tool" && !i.tool.done && isAgentTool(i.tool.name));
    if (!live.length) return null;
    return v_flex().id("rjc-agents").w_full().rounded(10).border_1().border_color(t.border).bg(t.raised).px(10).py(6).gap(4)
      .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim)
        .child(svg(ICON("agent")).size(12)).child(`${live.length} subagent${live.length > 1 ? "s" : ""} running`))
      .children(live.slice(-5).map((i) => {
        const inp = i.tool.input && typeof i.tool.input === "object" ? i.tool.input : {};
        const since = i.ts ? elapsed(Date.now() - i.ts) : "";
        return h_flex().id(`rjc-ra-${i.id}`).gap(6).items_center().text_size(12.5)
          .child(svg(ICON("spinner")).size(12).flex_none().text_color(t.working).spin(900))
          .child(div().flex_1().min_w(0).truncate().child(String(inp.description ?? i.tool.summary ?? "Subagent")))
          .when(Boolean(inp.subagent_type), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(inp.subagent_type))))
          .when(Boolean(since), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(since)));
      }));
  }

  // How full the context is, as a ring: the agent's own count when its log
  // has one, else what its footer says.
  contextInfo(cur) {
    const fmt = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
    const c = this.model.context;
    if (c?.used) {
      const big = /\[1m\]|-1m\b/i.test(this.model.model ?? "") || c.used > 200000;
      const win = c.window ?? (cur.kind === "claude" ? (big ? 1000000 : 200000) : null);
      if (win) return { pct: Math.min(100, (c.used / win) * 100), tip: `${fmt(c.used)} of ${fmt(win)} tokens` };
    }
    const f = cur.context;
    if (f && typeof f === "object" && f.pct != null) return { pct: f.pct, tip: f.text ? `${f.text} tokens` : null };
    return null;
  }

  contextRing(t, cur) {
    const c = this.contextInfo(cur);
    if (!c) return null;
    const pct = Math.round(c.pct);
    const color = pct >= 90 ? t.ansi1 : pct >= 75 ? t.blocked : t.muted;
    return h_flex().id("rjc-ctx").flex_none().h(28).px(5).gap(5).items_center().rounded(7).text_size(11.5).text_color(t.dim)
      .hover((s) => s.bg(t.hover))
      .tooltip(`Context ${pct}% full${c.tip ? ` · ${c.tip}` : ""}`)
      .child(svg(ICON(`ring/${Math.max(0, Math.min(20, Math.round(pct / 5)))}`)).size(14).text_color(color))
      .when(!narrowColumn(this.paneW), (el) => el.child(div().text_color(pct >= 75 ? color : t.dim).child(`${pct}%`)));
  }

  // The line between the messages and the composer: an error, the agent gone,
  // or what it's working on. In the messages' column, like everything else.
  status(t, ag, cx) {
    const line = this.statusLine(t, ag);
    return line ? div().px(SIDE).child(column(line)) : div();
  }

  // Herdr's mods can stop getting answers from it (seen after many reloads of
  // a mod in one run): every command, file and terminal call waits forever,
  // so the chat stops updating. Only restarting Herdr ends it.
  stuck() {
    return !checking() && Date.now() - (this.alive ?? this.born) > 75000;
  }

  statusLine(t, ag) {
    if (this.stuck()) return h_flex().py(6).gap(6).items_center().text_size(12).text_color(t.ansi1)
      .child(svg(ICON("alert")).size(12).flex_none())
      .child(div().flex_1().min_w(0).child("Herdr stopped answering this chat, so it can't update. Restarting Herdr fixes it; your terminals keep running."))
      .child(this.smallButton(t, "rjc-restart", "Restart Herdr", () => run("app.restart", {}), true));
    if (this.err) return h_flex().py(6).gap(6).items_center().text_size(12).text_color(t.ansi1)
      .child(svg(ICON("alert")).size(12).flex_none()).child(div().flex_1().min_w(0).truncate().child(this.err));
    if (!ag) return this.sess ? h_flex().py(6).text_size(12).text_color(t.dim).child("The agent isn't running in this terminal now.") : null;
    if (ag.status === "working") {
      const since = ag.since ? elapsed(Date.now() - ag.since) : "";
      const act = this.live?.activity;
      return h_flex().py(6).gap(6).items_center().text_size(12.5).text_color(t.muted)
        .child(svg(ICON("spinner")).size(12).text_color(t.working).spin(900))
        .child(div().flex_none().text_color(t.foreground).child(act?.word ?? "Working"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(act?.detail ? act.detail : since));
    }
    return null;
  }

  // The latest tool call still waiting, if its name matches.
  pendingTool(re) {
    for (let i = this.model.items.length - 1; i >= 0; i--) {
      const it = this.model.items[i];
      if (it.role === "user") return null;
      if (it.kind === "tool" && !it.tool.done) return re.test(it.tool.name) ? it.tool : null;
    }
    return null;
  }

  // Claude Code's AskUserQuestion waiting for an answer.
  pendingAsk() {
    const tool = this.pendingTool(/^AskUserQuestion$/);
    const qs = tool?.input?.questions;
    return Array.isArray(qs) && qs.length ? { tool, qs } : null;
  }

  // What has been picked so far, for the question on screen.
  askState() {
    const ask = this.pendingAsk();
    if (!ask) return null;
    const id = ask.tool.id ?? JSON.stringify(ask.qs).slice(0, 200);
    if (this.ask?.id !== id) {
      // (Drawing can't empty the text boxes: the reading loop does.)
      this.ask = { id, multi: ask.qs.map((q) => Boolean(q.multiSelect)), picks: ask.qs.map((q) => (q.multiSelect ? [] : null)), sending: false, fresh: true };
    }
    return this.ask;
  }

  pickAnswer(cx, qi, k) {
    const a = this.askState();
    if (!a || a.sending) return;
    if (a.multi[qi]) a.picks[qi] = a.picks[qi].includes(k) ? a.picks[qi].filter((x) => x !== k) : [...a.picks[qi], k];
    else { a.picks[qi] = k; this.otherIn[qi]?.set_value(""); }
    cx.notify();
  }

  // Answers as the terminal takes them: a digit picks (or ticks) an option,
  // the one after the options opens "something else", → goes to the next
  // question, and the last tab submits.
  submitAsk(cx) {
    const ask = this.pendingAsk(), a = this.askState();
    if (!ask || !a || a.sending) return;
    a.sending = true;
    cx.notify();
    const answers = ask.qs.map((q, qi) => ({ q, n: (q.options ?? []).length, pick: a.picks[qi], other: this.otherIn[qi]?.value().trim() ?? "" }));
    const prev = this.queue;
    let done;
    this.queue = new Promise((r) => { done = r; });
    cx.spawn(async (cx) => {
      await prev;
      const tail = async () => (await screen(this.terminal, 24));
      try {
        for (const { q, n, pick, other } of answers) {
          const here = async () => (await tail()).includes(String(q.question).slice(0, 40));
          if (q.multiSelect) {
            for (const k of pick) { await sendKeys(this.terminal, String(k + 1)); await sleep(cx, 60); }
            if (other) { await sendKeys(this.terminal, String(n + 1)); await sleep(cx, 150); await hc(["send", "--force", this.terminal, other]); }
            await sleep(cx, 150);
            if (await here()) await sendKeys(this.terminal, "right");
          } else if (other) {
            await sendKeys(this.terminal, String(n + 1));
            await sleep(cx, 150);
            await hc(["send", "--force", this.terminal, other]);
          } else {
            await sendKeys(this.terminal, String(pick + 1));
            await sleep(cx, 200);
            if (await here()) await sendKeys(this.terminal, "enter");
          }
          await sleep(cx, 200);
        }
        if (/Submit answers/.test(await tail())) await sendKeys(this.terminal, "1");
      } catch (e) { this.err = `Couldn't answer: ${e?.message ?? e}`; }
      done();
      cx.notify();
    });
  }

  askCard(t, ask) {
    const a = this.askState();
    const ready = ask.qs.every((q, qi) => (q.multiSelect ? a.picks[qi].length > 0 : a.picks[qi] != null) || this.otherIn[qi]?.value().trim());
    const one = ask.qs.length === 1;
    return v_flex().id("rjc-ask").w_full().rounded(12).border_1().border_color(t.accent + "66").bg(t.surface).overflow_hidden()
      .child(h_flex().px(12).pt(10).pb(2).gap(7).items_center().text_size(12).font_semibold().text_color(t.accent)
        .child(svg(ICON("question")).size(13))
        .child(one ? "A question for you" : `${ask.qs.length} questions for you`))
      .child(div().id("rjc-ask-qs").w_full().max_h(300).overflow_y_scrollbar()
        .child(v_flex().w_full().flex_none().px(12).pb(4).children(ask.qs.map((q, qi) => this.askQuestion(t, a, q, qi, one)))))
      .child(h_flex().px(12).py(6).gap(6).items_center().border_t_1().border_color(t.border)
        .child(div().id("rjc-ask-term").px(8).py(4).rounded(7).cursor_pointer().text_size(12).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.showTerminal(); }).child("Open terminal"))
        .child(div().flex_1())
        .child(div().id("rjc-ask-skip").px(10).py(4).rounded(7).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Esc: decline to answer")
          .on_click((_e, cx) => this.keys(cx, "esc")).child("Skip"))
        .child(h_flex().id("rjc-ask-go").px(12).h(28).gap(6).items_center().rounded(7).text_size(12.5).font_medium()
          .bg(ready ? t.accent : t.raised).text_color(ready ? t.solid_foreground : t.dim)
          .when(ready && !a.sending, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => this.submitAsk(cx)))
          .when(a.sending, (el) => el.child(svg(ICON("spinner")).size(12).spin(900)))
          .child(a.sending ? "Answering…" : "Submit")));
  }

  askQuestion(t, a, q, qi, one) {
    const opts = q.options ?? [];
    const multi = Boolean(q.multiSelect);
    return v_flex().w_full().flex_none().pt(6).gap(2)
      .when(qi > 0, (el) => el.mt(4).border_t_1().border_color(t.border))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(q.header) && !one, (el) => el.child(div().flex_none().px(6).py(1).rounded(5).bg(t.raised).text_size(11).text_color(t.muted).child(String(q.header))))
        .child(div().flex_1().min_w(0).text_size(13.5).font_medium().child(String(q.question ?? "")))
        .when(multi, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("Pick any"))))
      .child(v_flex().gap(1).children(opts.map((o, k) => {
        const on = multi ? a.picks[qi].includes(k) : a.picks[qi] === k;
        const mark = multi
          ? div().size(15).rounded(4).border_1().border_color(on ? t.accent : t.border).bg(on ? t.accent : "#00000000")
            .flex().items_center().justify_center().child(on ? svg(ICON("check")).size(11).text_color(t.solid_foreground) : div())
          : div().size(15).rounded(8).border_1().border_color(on ? t.accent : t.border).flex().items_center().justify_center()
            .child(on ? div().size(7).rounded(4).bg(t.accent) : div());
        // One line each: the label, then its description, cut to fit (whole in the tooltip).
        const desc = o.description && o.description !== o.label ? String(o.description) : null;
        return h_flex().id(`rjc-ask-${qi}-${k}`).h(28).px(8).gap(9).items_center().rounded(7).cursor_pointer()
          .when(on, (el) => el.bg(t.accent + "1a")).hover((s) => s.bg(t.hover))
          .when(Boolean(desc), (el) => el.tooltip(desc))
          .on_click((_e, cx) => this.pickAnswer(cx, qi, k))
          .child(div().flex_none().child(mark))
          .child(div().flex_none().max_w("45%").truncate().text_size(13).child(String(o.label ?? o)))
          .when(Boolean(desc), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(desc)));
      })))
      .child(h_flex().h(28).px(8).gap(9).items_center()
        .child(div().flex_none().w(15).flex().justify_center().child(svg(ICON("pencil")).size(12).text_color(t.dim)))
        .child(div().flex_1().text_size(13).child(Input.new(this.otherIn[qi]))));
  }

  promptCard(t) {
    const p = this.prompt;
    const planTool = this.pendingTool(/^(ExitPlanMode|exit_plan_mode)$/);
    const planText = typeof planTool?.input?.plan === "string" ? planTool.input.plan : null;
    return v_flex().w_full().p(12).gap(8).rounded(12).border_1().border_color(t.blocked + "88").bg(t.surface)
      .child(h_flex().gap(6).items_center().text_size(12).font_semibold().text_color(t.blocked)
        .child(svg(ICON(planText ? "plan" : "alert")).size(13)).child(planText ? "Ready to leave plan mode" : "The agent needs you"))
      .when(Boolean(planText), (el) => el.child(div().id("rjc-plan-md").max_h(320).overflow_y_scrollbar().rounded(8).bg(t.background)
        .border_1().border_color(t.border).px(12).py(8).text_size(13)
        .child(TextView.markdown("rjc-plan-text", planText).selectable(true).raw_html(false))))
      .when(Boolean(p.question), (el) => el.child(div().text_size(13)
        .child(TextView.markdown("rjc-q", p.raw ? fence(p.question) : plain(p.question)).selectable(true).raw_html(false))))
      .child(h_flex().gap(6).flex_wrap()
        .children(p.options.map((o) => {
          // The first of a numbered menu, else the one its cursor is on (Enter's).
          const main = p.cursor ? o.key === p.selected : o.key === "1";
          return div().id(`opt-${o.key}`).px(10).py(5).rounded(8).cursor_pointer().text_size(12.5)
            .bg(main ? t.solid : t.raised).text_color(main ? t.solid_foreground : t.foreground)
            .border_1().border_color(t.border).hover((s) => s.opacity(0.85))
            .on_click((_e, cx) => this.keys(cx, ...(o.keys ?? [o.key])))
            .child(o.label);
        }))
        // A screen with no menu read off it: the keys to answer it anyway.
        .when(Boolean(p.raw), (el) => el.children([["up", "↑", "Move up"], ["down", "↓", "Move down"], ["enter", "Enter", "Confirm what's highlighted"]]
          .map(([k, label, tip]) => div().id(`opt-k-${k}`).px(10).py(5).rounded(8).cursor_pointer().text_size(12.5)
            .bg(t.raised).border_1().border_color(t.border).hover((s) => s.opacity(0.85)).tooltip(tip)
            .on_click((_e, cx) => this.keys(cx, k)).child(label))))
        .child(div().id("opt-esc").px(10).py(5).rounded(8).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.keys(cx, "esc")).child("Esc"))
        .child(div().id("opt-term").px(10).py(5).rounded(8).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.showTerminal(); }).child("Open terminal")));
  }

  composer(t, ag) {
    const working = ag?.status === "working";
    const menu = this.menu();
    const cur = this.current();
    const limit = this.limitShown(cur);
    const blocked = ag?.status === "blocked";
    const ask = blocked ? this.pendingAsk() : null;
    const plan = blocked ? null : this.planPanel(t);
    const agentsNow = this.runningAgents(t);
    const card = ask ? this.askCard(t, ask) : blocked && this.prompt ? this.promptCard(t) : null;
    const col = column;
    return v_flex().flex_none().px(SIDE).pb(12).pt(4).gap(6)
      // Files dropped on the composer are attached.
      .on_drop((e, cx) => this.addFiles(cx, e.paths))
      // Esc closes a picker, from the message box or the model filter.
      .when(Boolean(this.panel), (el) => el.key_context("AuiPanel"))
      .on_action("aui_panel_escape", (_e, cx) => this.closePanel(cx))
      .when(Boolean(card), (el) => el.child(col(card)))
      .when(!blocked && cur.lines.length > 0, (el) => el.child(col(this.statusLines(t, cur.lines))))
      .when(!blocked && Boolean(cur.goal?.text), (el) => el.child(col(this.goalChip(t, cur.goal))))
      .when(!blocked && Boolean(cur.loop), (el) => el.child(col(this.loopChip(t, cur.loop))))
      .when(Boolean(agentsNow), (el) => el.child(col(agentsNow)))
      .when(Boolean(plan) && !menu, (el) => el.child(col(plan)))
      .when(Boolean(menu), (el) => el.child(col(this.menuView(t, menu))))
      .child(col(v_flex().w_full()
        .when(Boolean(limit), (el) => el.child(this.limitBanner(t, limit)))
        .child(v_flex().id("rjc-box").w_full().rounded(12).border_1().border_color(this.focused ? t.accent : t.border).bg(t.surface)
          .when(Boolean(limit), (el) => el.mt(-10))
          .when(Boolean(menu), (el) => el.key_context("AuiMenu"))
          .on_action("aui_menu_up", (_e, cx) => this.menuKey(cx, "up"))
          .on_action("aui_menu_down", (_e, cx) => this.menuKey(cx, "down"))
          .on_action("aui_menu_tab", (_e, cx) => this.menuKey(cx, "tab"))
          .on_action("aui_menu_escape", (_e, cx) => this.menuKey(cx, "escape"))
          .when(Boolean(this.editing), (el) => el.child(h_flex().px(14).pt(9).gap(7).items_center().text_size(12).text_color(t.muted)
            .child(svg(ICON("rewind")).size(12).text_color(t.accent))
            .child(div().flex_1().min_w(0).truncate().child("Editing an earlier message: the conversation goes back to before it"))
            .child(div().id("rjc-edit-x").flex_none().px(6).py(2).rounded(5).cursor_pointer().text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click((_e, cx) => { cx.stop_propagation(); this.editing = null; this.input.set_value(""); cx.notify(); })
              .child("Cancel"))))
          .when(this.attach.length > 0, (el) => el.child(this.attachStrip(t)))
          .child(div().px(14).pt(11).pb(4).child(Textarea.new(this.input).w_full().text_size(14)))
          // Too narrow a pane for one row: the buttons wrap rather than spill out of the box.
          .child(h_flex().px(8).pb(8).pt(2).gap(4).flex_wrap().items_center()
            .children(this.leftTools(t, cur, working))
            .child(div().flex_1())
            .children(this.rightTools(t, cur, working))
            .when(working, (el) => el.child(this.iconButton(t, "rjc-stop", "stop", "Interrupt the agent", (cx) => this.interrupt(cx), { size: 11 })))
            .child(div().id("rjc-send").flex_none().size(28).rounded(7).flex().items_center().justify_center().cursor_pointer()
              .bg(t.accent).hover((s) => s.opacity(0.85)).tooltip("Send (Enter) · new line: Shift+Enter")
              .on_click((_e, cx) => this.send(cx))
              .child(svg(ICON("send")).size(15).text_color(t.solid_foreground)))))));
  }

  // What goes with the next message: image thumbnails and file chips.
  attachStrip(t) {
    const x = (i, over) => div().id(`rjc-attx-${i}`).flex_none().size(18).rounded(9).flex().items_center().justify_center().cursor_pointer()
      .when(over, (el) => el.absolute().top(4).right(4).bg("#000000b0").text_color("#ffffff").hover((s) => s.bg("#000000e0")))
      .when(!over, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .tooltip("Remove")
      .on_click((_e, cx) => { cx.stop_propagation(); this.attach.splice(i, 1); cx.notify(); })
      .child(svg(ICON("x")).size(10));
    return h_flex().px(14).pt(10).gap(6).flex_wrap().items_center()
      .children(this.attach.map((a, i) => a.image
        ? div().id(`rjc-att-${i}`).relative().size(58).rounded(8).overflow_hidden().border_1().border_color(t.border).bg(t.background)
          .flex().items_center().justify_center().tooltip(a.path)
          .child(a.thumb ? image(a.thumb).size(58) : svg(ICON("spinner")).size(14).text_color(t.dim).spin(900))
          .child(x(i, true))
        : h_flex().id(`rjc-att-${i}`).h(30).pl(8).pr(5).gap(6).items_center().rounded(8).bg(t.raised).border_1().border_color(t.border)
          .text_size(12).tooltip(a.path)
          .child(svg(ICON("file")).size(13).flex_none().text_color(t.muted))
          .child(div().max_w(200).truncate().child(a.name))
          .child(x(i, false))));
  }

  // The usage warning to show, if any: what the terminal warns about, else a
  // limit from the log once it passes 75%. A closed one stays closed until the
  // number moves.
  limitShown(cur) {
    const l = cur.limit ?? (this.model.limit?.percent >= 75 ? this.model.limit : null);
    if (!l || this.limitClosed === l.percent) return null;
    if (l.text) return l;
    const win = l.window === 10080 ? "weekly" : l.window === 300 ? "5-hour" : l.window ? `${Math.round(l.window / 60)}-hour` : "usage";
    const when = l.resets ? new Date(l.resets * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
    return { ...l, text: `You've used ${Math.round(l.percent)}% of your ${win} limit${when ? ` · resets ${when}` : ""}` };
  }

  limitBanner(t, l) {
    return h_flex().id("rjc-limit").w_full().px(14).pt(8).pb(18).gap(8).items_start().rounded_t(12)
      .bg(t.blocked + "2e").border_1().border_color(t.blocked + "55").text_size(12.5).text_color(t.blocked)
      .child(div().flex_1().min_w(0).child(l.text))
      .child(div().id("rjc-limit-x").flex_none().mt(2).cursor_pointer().opacity(0.8).hover((s) => s.opacity(1))
        .on_click((_e, cx) => { this.limitClosed = l.percent; cx.notify(); })
        .child(svg(ICON("x")).size(12)));
  }

  iconButton(t, id, icon, tip, click, { on = false, size = 14, busy = false } = {}) {
    return div().id(id).flex_none().size(28).rounded(7).flex().items_center().justify_center()
      .text_color(on ? t.accent : t.muted)
      .when(Boolean(click), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(on ? t.accent : t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); click(cx); }))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(busy ? svg(ICON("spinner")).size(size).spin(900) : svg(ICON(icon)).size(size));
  }

  // Left of the bar: commands, the model and effort, the agent's switches.
  leftTools(t, cur, working) {
    const kind = cur.kind;
    if (!kind) return [];
    const wait = working ? "Wait for the agent to finish its turn" : null;
    const can = !working;
    const out = [this.iconButton(t, "rjc-slash", "slash", "Commands and skills ( / )", (cx) => {
      this.input.set_value(""); this.input.replace("/"); this.input.focus(); cx.notify();
    }), this.iconButton(t, "rjc-attach", "paperclip", "Attach files or images (or paste or drop them here)", (cx) => this.pickAttach(cx))];
    const hist = this.iconButton(t, "rjc-history", "history", "Earlier conversations in this folder", (cx) => this.openHistory(cx), { on: this.panel === "history" });
    out.push(this.floating("rjc-history-pop", hist, "bottom_left", this.panel === "history" ? () => this.historyPanel(t, cur, working) : null));
    const models = this.cat?.models ?? [];
    const name = [cur.label ?? (this.cat ? "Model" : "Model…"), cur.effort ? cap(cur.effort) : null].filter(Boolean).join(" ")
      + (cur.ultracode ? " · Ultracode" : "");
    const busy = this.sending.has("model") || this.sending.has("effort");
    const modelBtn = h_flex().id("rjc-model").flex_none().h(28).px(9).gap(5).items_center().rounded(7).text_size(12.5)
      .bg(this.panel === "model" ? t.selected : t.raised).text_color(t.foreground)
      .when(can && models.length > 0, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.openPanel(cx, "model"); }))
      .tooltip(wait ?? (models.length ? "Model and effort" : "Loading the models…"))
      .when(busy, (el) => el.child(svg(ICON("spinner")).size(11).spin(900)))
      .child(div().truncate().max_w(narrowColumn(this.paneW) ? 90 : tightColumn(this.paneW) ? 130 : 240).child(name));
    // The picker floats over the chat, its corner on the button.
    out.push(this.floating("rjc-model-pop", modelBtn, "bottom_left", this.panel === "model" ? () => this.modelPanel(t, cur) : null));
    for (const tg of this.toggles(cur).filter((x) => !x.panel)) {
      const on = Boolean(cur[tg.id]);
      out.push(this.iconButton(t, `rjc-tg-${tg.id}`, tg.id === "fast" ? "bolt" : "sun",
        wait ?? `${tg.label}: ${on ? "on" : "off"} · ${tg.tip}`, can ? (cx) => this.flip(cx, tg) : null, { on }));
    }
    const ring = this.contextRing(t, cur);
    if (ring) out.push(ring);
    return out;
  }

  // Right of the bar: the permission mode or agent, like the terminal's Shift+Tab.
  rightTools(t, cur, working) {
    if (!cur.mode) return [];
    const kind = cur.kind;
    const modes = this.modesFor(kind);
    const known = modes.find((m) => m.id === cur.mode);
    let label = known ? known.label.replace(/ \(YOLO\)$/, "") : cap(cur.mode.replace(/ mode$/, ""));
    // Codex: the mode, then the permissions preset when it isn't the usual one.
    const perm = kind === "codex" ? PERMS.find((p) => p.id === cur.perm) : null;
    if (perm && perm.id !== "ask") label = cur.mode === "default" ? perm.label : `${label} · ${perm.label}`;
    const tight = tightColumn(this.paneW);
    const btn = h_flex().id("rjc-mode").flex_none().h(28).px(8).gap(5).items_center().rounded(7).text_size(12.5).text_color(t.muted)
      .when(modes.length > 0, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.openPanel(cx, "mode"); }))
      .when(modes.length > 0, (el) => el.tooltip(`${tight ? label + " · " : ""}${CYCLE[kind] ?? "Mode"}${kind === "codex" ? ", permissions and goal" : kind === "omp" ? " and goal" : ""}: choose`))
      .child(svg(ICON(cur.mode === "plan" || cur.mode === "plan mode" || cur.mode === "Plan" ? "plan" : "shield")).size(12))
      // In a narrow column only the icon shows; the tooltip says the mode.
      .when(!tight, (el) => el.child(div().child(label)));
    return [this.floating("rjc-mode-pop", btn, "bottom_right", this.panel === "mode" ? () => this.modePanel(t, cur) : null)];
  }

  // A panel in a layer above the window, pinned by `corner` to its button:
  // opening it moves nothing else.
  floating(id, trigger, corner, panel) {
    return Popup.new(id, trigger).anchor(corner)
      .when(Boolean(panel) && !this.menu(), (el) => el.content(div().pb(8).child(panel())));
  }

  goalChip(t, g) {
    const paused = g.state === "paused";
    const done = /achieved|complete/.test(g.state);
    return h_flex().id("rjc-goal").gap(6).items_center().text_size(11.5).text_color(t.dim)
      .child(svg(ICON(done ? "circle-check" : "target")).size(12).flex_none().text_color(paused ? t.dim : t.done))
      .child(div().flex_none().text_color(paused ? t.dim : t.foreground).child(done ? "Goal achieved:" : paused ? "Goal paused:" : "Goal:"))
      .child(div().flex_1().min_w(0).truncate().child(g.text))
      .tooltip(g.text);
  }

  // Claude Code's status line (a goal, a plugin's state) as it shows it.
  statusLines(t, lines) {
    return h_flex().gap(10).flex_wrap().text_size(11.5).text_color(t.dim)
      .children(lines.slice(0, 4).map((l, i) => {
        const goal = /goal/i.test(l);
        const off = /:\s*off\b/i.test(l);
        return h_flex().id(`rjc-sl-${i}`).gap(5).items_center().max_w("100%")
          .when(goal, (el) => el.child(div().size(6).rounded(3).bg(off ? t.border : t.done)))
          .child(div().truncate().text_color(goal && !off ? t.foreground : t.dim).child(l));
      }));
  }

  menuView(t, m) {
    const SHOWN = 8;
    const from = Math.max(0, Math.min(m.sel - 3, m.rows.length - SHOWN));
    const rows = m.rows.slice(from, from + SHOWN);
    return v_flex().id("rjc-menu").rounded(10).border_1().border_color(t.border).bg(t.raised).py(4)
      .children(rows.map((c, i) => {
        const at = from + i === m.sel;
        return h_flex().id(`rjc-mi-${from + i}`).px(10).py(4).gap(10).items_center().cursor_pointer()
          .when(at, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(cx, m.mark, c))
          .child(div().font_family(MONO).text_size(12.5).text_color(at ? t.foreground : t.muted)
            .when(m.mark === "@", (el) => el.flex_1().min_w(0).truncate()).when(m.mark !== "@", (el) => el.flex_none())
            .child(`${m.mark}${c.name}`))
          .when(Boolean(c.hint), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(c.hint)))
          .when(m.mark !== "@", (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(c.desc ?? "")));
      }))
      .child(h_flex().px(10).pt(4).mt(2).border_t_1().border_color(t.border).text_size(11).text_color(t.dim)
        .child(`${m.rows.length} match${m.rows.length === 1 ? "" : "es"} · ↑↓ move · Enter or Tab pick · Esc close`));
  }

  modelPanel(t, cur) {
    const all = this.cat?.models ?? [];
    const q = this.filter.value().trim().toLowerCase();
    const list = q ? all.filter((m) => `${m.label} ${m.id} ${m.group ?? ""}`.toLowerCase().includes(q)) : all;
    // Any id the agent takes, typed: "claude-opus-4-6", "anthropic/…".
    const typed = this.filter.value().trim();
    if (typed && /^[\w./:[\]-]+$/.test(typed) && !all.some((m) => m.id === typed)) list.push({ id: typed, label: `Use “${typed}”`, efforts: [] });
    const rows = [];
    let group;
    for (const m of list.slice(0, 200)) {
      if (m.group && m.group !== group) {
        group = m.group;
        rows.push(div().px(10).pt(6).pb(2).text_size(11).font_semibold().text_color(t.dim).child(group));
      }
      const at = m.id === cur.model;
      rows.push(h_flex().id(`rjc-m-${m.id}`).px(10).py(3).gap(8).items_center().cursor_pointer().rounded(6)
        .when(at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.pickModel(cx, m))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(m.label))
        .when(m.label !== m.id, (el) => el.child(div().flex_none().max_w(200).truncate().text_size(11).text_color(t.dim).child(m.id)))
        .child(checkMark(t, at)));
    }
    return v_flex().id("rjc-models").min_w(300).max_w(POPUP_MAX).rounded(10).border_1().border_color(t.border).bg(t.raised).p(4).gap(2)
      .on_mouse_down_out((_e, cx) => this.closePanel(cx))
      .child(h_flex().px(10).pt(2).pb(4).gap(8).items_center()
        .child(div().flex_none().text_size(12).font_semibold().child("Model and effort"))
        .when(all.length > 10, (el) => el.child(div().flex_1().child(Input.new(this.filter))))
        .when(all.length <= 10, (el) => el.child(div().flex_1()))
        .child(div().id("rjc-models-x").flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.panel = null; cx.notify(); }).child(svg(ICON("x")).size(12))))
      .child(v_flex().id("rjc-models-list").max_h(240).overflow_y_scrollbar().children(rows.length ? rows : [div().p(10).text_size(12).text_color(t.dim).child("No model matches")]))
      .child(this.options(t, cur));
  }

  // Under the models: the effort as a slider in the model's own words, and
  // the agent's switches.
  options(t, cur) {
    const rows = [];
    if (cur.efforts.length > 1) rows.push(this.optRow(t, `Effort${cur.effort ? ` (${cap(cur.effort)})` : ""}`,
      this.slider(t, cur.efforts, cur.effort, (cx, e) => this.pickEffort(cx, e))));
    for (const tg of this.toggles(cur)) {
      const on = Boolean(cur[tg.id]);
      rows.push(this.optRow(t, tg.label, this.switchEl(t, `rjc-sw-${tg.id}`, on, (cx) => this.flip(cx, tg)), tg.tip));
    }
    if (!rows.length) return div();
    return v_flex().mt(2).pt(4).border_t_1().border_color(t.border).children(rows);
  }

  optRow(t, label, right, tip = null) {
    return h_flex().id(`rjc-opt-${label}`).px(10).h(30).gap(10).items_center()
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(label))
      .child(div().flex_none().child(right));
  }

  // Steps along a track, left to right as the agent lists them; the one in
  // use carries the knob, the ones below it are filled.
  slider(t, values, at, pick) {
    const i = values.indexOf(at);
    return h_flex().h(20).p(2).items_center().rounded(10).bg(t.surface).border_1().border_color(t.border)
      .children(values.map((v, k) => div().id(`rjc-ef-${v}`).w(18).h(14).flex().items_center().justify_center().cursor_pointer()
        .when(k <= i, (el) => el.bg(t.accent + "40"))
        .when(k === 0, (el) => el.rounded_l(7))
        .when(k === i, (el) => el.rounded_r(7))
        .tooltip(cap(v))
        .on_click((_e, cx) => { cx.stop_propagation(); pick(cx, v); })
        .child(k === i ? div().size(12).rounded(6).bg(t.accent) : div().size(4).rounded(2).bg(k < i ? t.accent : t.dim))));
  }

  switchEl(t, id, on, click) {
    return h_flex().id(id).w(28).h(16).p(2).rounded(8).cursor_pointer().items_center()
      .bg(on ? t.accent : t.border).when(on, (el) => el.justify_end())
      .on_click((_e, cx) => { cx.stop_propagation(); click(cx); })
      .child(div().size(12).rounded(6).bg(on ? t.solid_foreground : t.muted));
  }

  modePanel(t, cur) {
    const modes = [...this.modesFor(cur.kind)];
    if (cur.mode && !modes.some((m) => m.id === cur.mode)) modes.push({ id: cur.mode, label: cap(cur.mode) });
    const wide = cur.kind === "codex" || cur.kind === "omp";
    return v_flex().id("rjc-modes").min_w(wide ? 300 : 180).max_w(wide ? 340 : 300).rounded(10).border_1().border_color(t.border).bg(t.raised).p(4).gap(1)
      .on_mouse_down_out((_e, cx) => this.closePanel(cx))
      .child(h_flex().px(10).pt(2).pb(4).items_center()
        .child(div().flex_1().text_size(12).font_semibold().child(CYCLE[cur.kind] ?? "Mode"))
        .child(div().id("rjc-modes-x").flex_none().cursor_pointer().text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { this.panel = null; cx.notify(); }).child(svg(ICON("x")).size(12))))
      .children(modes.map((m) => {
        const at = m.id === cur.mode;
        const off = this.unreachable?.has(m.id);
        return h_flex().id(`rjc-mode-${m.id}`).px(10).h(28).gap(8).items_center().rounded(6).cursor_pointer()
          .when(at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .when(off, (el) => el.opacity(0.5).tooltip("This terminal didn't reach it last time (not allowed?)"))
          .when(Boolean(m.tip) && !off, (el) => el.tooltip(m.tip))
          .on_click((_e, cx) => this.setMode(cx, m.id))
          .child(div().flex_1().text_size(12.5).child(m.label))
          .child(checkMark(t, at));
      }))
      .when(cur.kind === "codex", (el) => el.child(this.panelHead(t, "Permissions")).children(PERMS.map((p) => {
        const at = p.id === cur.perm;
        return h_flex().id(`rjc-perm-${p.id}`).px(10).h(28).gap(8).items_center().rounded(6).cursor_pointer()
          .when(at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).tooltip(p.tip)
          .on_click((_e, cx) => this.setPerm(cx, p.id))
          .child(div().flex_1().text_size(12.5).child(p.label))
          .child(checkMark(t, at));
      })))
      .when(cur.kind === "codex" || cur.kind === "omp", (el) => el.child(this.panelHead(t, "Goal")).child(this.goalRow(t, cur)))
      .when(cur.kind === "omp", (el) => el.child(this.panelHead(t, "Loop")).child(this.loopRow(t, cur)));
  }

  // Repeat a prompt (omp's /loop), or stop the loop that runs.
  loopRow(t, cur) {
    const ready = Boolean(this.loopP.value().trim());
    if (cur.loop) return h_flex().px(10).pb(4).gap(8).items_center().text_size(12.5)
      .child(svg(ICON("loop")).size(12).flex_none().text_color(t.done))
      .child(div().flex_1().min_w(0).truncate().child(cap(cur.loop)))
      .child(this.smallButton(t, "rjc-loop-stop", "Stop", (cx) => this.stopLoop(cx)));
    return h_flex().px(10).pb(4).gap(6).items_center()
      .child(div().w(64).flex_none().text_size(12.5).tooltip("How many times, or for how long (10m, 1h); empty: until you stop it").child(Input.new(this.loopN)))
      .child(div().flex_1().min_w(0).text_size(12.5).child(Input.new(this.loopP)))
      .child(this.smallButton(t, "rjc-loop-go", "Start", (cx) => this.startLoop(cx), ready));
  }

  // A small text link under a message.
  rowLink(t, id, label, tip, click) {
    return div().id(id).px(7).h(18).flex().items_center().rounded(5).cursor_pointer().text_color(t.accent).font_medium()
      .hover((s) => s.bg(t.hover)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); click(cx); }).child(label);
  }

  smallButton(t, id, label, click, primary = false) {
    return div().id(id).flex_none().px(9).h(24).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .bg(primary ? t.accent : t.surface).text_color(primary ? t.solid_foreground : t.muted)
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => { cx.stop_propagation(); click(cx); }).child(label);
  }

  loopChip(t, loop) {
    return h_flex().id("rjc-loopchip").gap(6).items_center().text_size(11.5).text_color(t.dim)
      .child(svg(ICON("loop")).size(12).flex_none().text_color(t.done))
      .child(div().flex_none().text_color(t.foreground).child("Loop:"))
      .child(div().flex_1().min_w(0).truncate().child(loop))
      .child(div().id("rjc-loopchip-stop").flex_none().px(6).py(1).rounded(5).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.stopLoop(cx); }).child("Stop"));
  }

  panelHead(t, text) {
    return div().mt(4).pt(6).px(10).pb(2).border_t_1().border_color(t.border).text_size(11).font_semibold().text_color(t.dim).child(text);
  }

  // Set a goal; pause, resume or clear the one there is (Codex).
  goalRow(t, cur) {
    const g = cur.goal;
    const typed = this.goalIn.value().trim();
    const btn = (id, label, click, primary = false) => div().id(id).flex_none().px(9).h(24).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .bg(primary ? t.accent : t.surface).text_color(primary ? t.solid_foreground : t.muted)
      .hover((s) => s.opacity(0.85)).on_click((_e, cx) => { cx.stop_propagation(); click(cx); }).child(label);
    return v_flex().px(10).pb(4).gap(6)
      .when(Boolean(g), (el) => el.child(h_flex().gap(8).items_center().text_size(12.5)
        .child(svg(ICON("target")).size(12).flex_none().text_color(g.state === "paused" ? t.dim : t.done))
        .child(div().flex_1().min_w(0).truncate().child(g.text ?? "Goal"))
        .when(cur.kind === "codex", (el) => el
          .child(btn("rjc-goal-pause", g.state === "paused" ? "Resume" : "Pause", (cx) => this.setGoal(cx, g.state === "paused" ? "resume" : "pause")))
          .child(btn("rjc-goal-clear", "Clear", (cx) => this.setGoal(cx, "clear"))))))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(12.5).child(Input.new(this.goalIn)))
        .child(btn("rjc-goal-set", g ? "Replace" : "Set goal", (cx) => this.setGoal(cx), Boolean(typed))));
  }

}
