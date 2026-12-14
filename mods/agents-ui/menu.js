// The new-tab menu of the agents-ui layout (the tab bar's +, or the palette's
// "Chat: new chat…"). Props { overlay }.
//
//   Terminal                         a plain shell tab, as Herdr's own menu
//   Start a chat                     each installed agent HerdrAgentsUI reads:
//     Claude Code   [opus ⌄]  [>_]   click: a chat on the model shown;
//                                    the chip: pick another model (starts it);
//                                    >_: the same agent in a plain terminal
//   Other agents                     installed agents it can't read: terminal only
//   New space / worktree             as Herdr's own menu

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { exec } from "./sys.js";
import { theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, keys, window, shared, setShared, notify } from "herdr";
import { PROVIDERS, startArgv } from "./core/providers.js";
import { startAgent } from "./actions.js";

const CACHE = "agents-ui.menu"; // { [machine]: { agents, omp, models: { key: [...] } } }
const PICK = "agents-ui.pick"; // { key: model id } last model chosen per agent
const ICON = (n) => `mods/agents-ui/icons/${n}.svg`;
const ROW = 31;

function shortcut(action) {
  const k = keys().find((b) => b.section === "global" && b.action === action)?.keys;
  if (!k) return "";
  const mac = window()?.platform === "macos";
  const sym = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", secondary: "⌘" } : { ctrl: "Ctrl+", alt: "Alt+", shift: "Shift+", cmd: "Super+", secondary: "Ctrl+" };
  return k.split(" ")[0].split("-").map((p, i, a) => (i < a.length - 1 ? sym[p] ?? p : p.length === 1 ? p.toUpperCase() : p)).join("");
}

export class MenuView {
  init(given, cx) {
    this.overlay = given.overlay;
    const space = spaces().find((s) => s.active);
    this.space = space?.id ?? null;
    this.on = space?.machine ?? null;
    this.where = this.on ?? "";
    const cached = (shared(CACHE) ?? {})[this.where] ?? {};
    this.agents = cached.agents ?? [];
    this.omp = cached.omp ?? false;
    this.models = cached.models ?? {};
    this.checked = false;
    this.expanded = null;
    this.filter = "";
    this.busy = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.search = InputState.new({ placeholder: "Filter models…" });
    this.search.on("change", (_e, cx) => { this.filter = this.search.value(); cx.notify(); });
    cx.spawn(async (cx) => this.refresh(cx));
  }

  save() {
    setShared(CACHE, { ...(shared(CACHE) ?? {}), [this.where]: { agents: this.agents, omp: this.omp, models: this.models } });
  }

  async refresh(cx) {
    try { this.agents = await knownAgents({ on: this.on }); } catch { /* keep the cached list */ }
    try { this.omp = (await exec("sh", ["-c", "command -v omp"], { on: this.on })).code === 0; } catch { this.omp = false; }
    this.checked = true;
    cx.notify();
    await Promise.all(this.providers().map(async ({ p }) => {
      try {
        const list = await p.models({ exec, on: this.on });
        if (list.length) { this.models = { ...this.models, [p.key]: list }; cx.notify(); }
      } catch { /* the agent's default model still works */ }
    }));
    this.save();
  }

  // Installed agents HerdrAgentsUI can read, with how Herdr starts each.
  providers() {
    return PROVIDERS.map((p) => {
      const known = this.agents.find((a) => a.key === p.key);
      const installed = p.key === "omp" ? this.omp || !!known?.installed : !!known?.installed;
      return installed ? { p, run: known?.run, icon: known?.icon ?? p.icon, tint: known?.tint ?? !!p.tint } : null;
    }).filter(Boolean);
  }

  others() {
    return this.agents.filter((a) => a.installed && !PROVIDERS.some((p) => p.key === a.key));
  }

  pick(key) {
    return (shared(PICK) ?? {})[key] ?? null;
  }

  start(cx, entry, model, asChat) {
    if (this.busy) return;
    if (model !== undefined) setShared(PICK, { ...(shared(PICK) ?? {}), [entry.p.key]: model });
    const m = model !== undefined ? model : this.pick(entry.p.key);
    this.busy = `Starting ${entry.p.name}…`;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await startAgent(cx, { space: this.space, argv: startArgv(entry.p, entry.run, m), kind: entry.p.key, asChat }); }
      catch (e) { notify({ title: `Couldn't start ${entry.p.name}`, body: String(e?.message ?? e), level: "error", timeout: 5000 }); }
      closeOverlay(this.overlay);
    });
  }

  closing(fn) {
    return () => { closeOverlay(this.overlay); fn(); };
  }

  row(t, id, icon, label, onClick, hint = "", extra = null) {
    return h_flex().id(id).h(ROW).px(9).gap(10).rounded(7).items_center().flex_none().cursor_pointer()
      .text_color(t.foreground).hover((s) => s.bg(t.selected))
      .on_click((_e, cx) => onClick(cx))
      .child(div().w(14).flex_none().flex().justify_center().child(icon))
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(Boolean(extra), (el) => el.child(extra))
      .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(hint)));
  }

  heading(t, text) {
    return div().flex_none().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child(text);
  }

  agentIcon(t, e) {
    return e.icon ? (e.tint ? svg(e.icon).size(14).text_color(t.foreground) : image(e.icon).size(14)) : svg(ICON("chat")).size(14).text_color(t.foreground);
  }

  providerRow(t, e, i) {
    const key = e.p.key;
    const list = this.models[key] ?? [];
    const picked = this.pick(key);
    const label = picked ? list.find((m) => m.id === picked)?.label ?? picked.split("/").pop() : "Default";
    const open = this.expanded === key;
    const chip = h_flex().id(`rjm-model-${key}`).flex_none().max_w(120).h(22).px(7).gap(4).items_center().rounded(6)
      .text_size(11.5).text_color(open ? t.foreground : t.muted).bg(open ? t.selected : t.background).border_1().border_color(t.border)
      .hover((s) => s.text_color(t.foreground)).tooltip("Choose the model")
      .on_click((_e, cx) => { cx.stop_propagation(); this.expanded = open ? null : key; this.filter = ""; this.search.set_value(""); cx.notify(); })
      .child(div().min_w(0).truncate().child(label))
      .child(svg(ICON("chevron-down")).size(11).flex_none());
    const term = div().id(`rjm-term-${key}`).flex_none().p(4).rounded(5).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Open in a terminal instead")
      .on_click((_e, cx) => { cx.stop_propagation(); this.start(cx, e, undefined, false); })
      .child(svg(ICON("terminal")).size(13));
    return this.row(t, `rjm-${key}`, this.agentIcon(t, e), e.p.name, (cx) => this.start(cx, e, undefined, true),
      i < 9 ? String(i + 1) : "", h_flex().gap(4).items_center().child(chip).child(term));
  }

  modelList(t, e) {
    const key = e.p.key;
    const all = [{ id: null, label: "Default" }, ...(this.models[key] ?? [])];
    const f = this.filter.trim().toLowerCase();
    const shown = f ? all.filter((m) => `${m.label} ${m.id ?? ""} ${m.group ?? ""}`.toLowerCase().includes(f)) : all;
    // Any id the agent takes, typed: "claude-opus-4-6", "anthropic/…".
    const typed = this.filter.trim();
    if (typed && /^[\w./:[\]-]+$/.test(typed) && !all.some((m) => m.id === typed)) shown.push({ id: typed, label: `Use “${typed}”` });
    const picked = this.pick(key);
    const out = [];
    let group;
    for (const m of shown.slice(0, 200)) {
      if (m.group && m.group !== group) { group = m.group; out.push(div().flex_none().px(9).pt(6).pb(2).text_size(10.5).text_color(t.dim).child(group)); }
      out.push(h_flex().id(`rjm-m-${key}-${m.id ?? "default"}`).flex_none().h(26).px(9).gap(8).items_center().rounded(6).cursor_pointer()
        .text_size(12.3).text_color(t.foreground).hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => this.start(cx, e, m.id, true))
        .child(div().w(12).flex_none().child(m.id === picked ? svg(ICON("check")).size(12).text_color(t.accent) : div()))
        .child(div().flex_1().min_w(0).truncate().child(m.label))
        .when(m.id && m.id !== m.label, (el) => el.child(div().flex_none().max_w(110).truncate().text_size(10.5).text_color(t.dim).child(m.id.split("/").pop()))));
    }
    if (!this.models[key]) out.push(div().px(9).py(4).text_size(11.5).text_color(t.dim).child("Loading models…"));
    else if (!shown.length) out.push(div().px(9).py(4).text_size(11.5).text_color(t.dim).child("No model matches"));
    return v_flex().flex_none().ml(24).mr(4).mb(4).p(3).rounded(8).bg(t.background).border_1().border_color(t.border)
      .when(all.length > 10, (el) => el.child(div().flex_none().p(3).child(Input.new(this.search).h(26).px(8).rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.foreground))))
      .child(v_flex().id(`rjm-list-${key}`).max_h(220).overflow_y_scrollbar().children(out));
  }

  render() {
    const t = theme();
    if (this.busy) return h_flex().size_full().bg(t.popover).p(14).gap(8).items_center().justify_center().text_size(12.8).text_color(t.muted)
      .child(svg(ICON("spinner")).size(13).text_color(t.working).spin(900)).child(this.busy);
    const providers = this.providers();
    const others = this.others();
    const focusedCwd = panes().find((p) => p.focused)?.cwd;
    const body = [];
    providers.forEach((e, i) => {
      body.push(this.providerRow(t, e, i));
      if (this.expanded === e.p.key) body.push(this.modelList(t, e));
    });
    if (!providers.length) body.push(div().px(9).py(6).text_size(12).text_color(t.dim)
      .child(this.checked ? "No agent HerdrAgentsUI can read is installed (Claude Code, Codex, OpenCode, omp)." : "Checking installed agents…"));
    if (others.length) {
      body.push(this.heading(t, "Other agents · terminal"));
      for (const a of others) body.push(this.row(t, `rjm-o-${a.key}`, this.agentIcon(t, a), a.name, this.closing(() => run("tab.new", { space: this.space, argv: a.run }))));
    }
    return v_flex().id("rjm").size_full().min_h(0).bg(t.popover).p(5).text_size(12.8)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt || !/^[1-9]$/.test(e.key)) return;
        const entry = providers[Number(e.key) - 1];
        if (entry) this.start(cx, entry, undefined, true);
      })
      .child(this.row(t, "rjm-terminal", svg("icons/shell.svg").size(14).text_color(t.foreground), "Terminal",
        this.closing(() => run("tab.new", { space: this.space })), shortcut("tab.new")))
      .child(this.heading(t, "Start a chat"))
      .child(v_flex().id("rjm-body").flex_1().min_h(0).overflow_y_scrollbar().children(body))
      .child(div().flex_none().h(1).mx(4).my(5).bg(t.border))
      .child(this.row(t, "rjm-space", svg("mods/workspace-chrome/plus.svg").size(14).text_color(t.foreground), "New space",
        this.closing(() => run("space.new")), shortcut("space.new")))
      .when(Boolean(this.space), (el) => el
        .child(this.row(t, "rjm-wt-new", svg("mods/workspace-chrome/branch.svg").size(14).text_color(t.foreground), "New worktree…",
          this.closing(() => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: this.space, folder: focusedCwd, action: "new" } }))))
        .child(this.row(t, "rjm-wt-open", svg("mods/workspace-chrome/branch.svg").size(14).text_color(t.foreground), "Open worktree…",
          this.closing(() => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: this.space, folder: focusedCwd, action: "open" } })))));
  }
}
