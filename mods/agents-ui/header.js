// The pane header of the agents-ui layout (props { pane, terminal }, one copy
// per pane): what the pane shows, its folder and branch, the agent's status,
// and for an agent HerdrAgentsUI can read (and for its chat) a "UI: 💬 / </>"
// switch, always last so it never moves. Split, zoom and close show on hover, left of it.
// It also answers the palette's "agents-ui.toggle" when its pane has the keyboard.

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { under } from "./sys.js";
import { panes, focused, run, theme, home, shared, nextCommand, notify } from "herdr";
import { chatKind, terminalOf, toggle, showChat, showTerminal } from "./actions.js";

const ICON = (n) => `mods/agents-ui/icons/${n}.svg`;
const PANE_ICON = (n) => `mods/pane/${n}.svg`; // Herdr's own pane icons

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  const rest = under(cwd, h);
  return cwd === h ? "~" : rest != null ? "~/" + rest.replace(/\\/g, "/") : cwd;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// On a program's own background (a full-screen TUI), text in black or white,
// whichever reads better, and the accents in that ink.
function onBackground(t, bg) {
  const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255);
  const lum = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
  const ink = (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? 0 : 255;
  const mix = (w) => "#" + rgb.map((c) => Math.round(c * 255 + (ink - c * 255) * w).toString(16).padStart(2, "0")).join("");
  const fg = mix(1);
  return { ...t, foreground: fg, muted: fg, dim: mix(0.75), hover: mix(0.12), selected: mix(0.16), border: mix(0.25), accent: fg, working: fg, blocked: fg, done: fg };
}

export class HeaderView {
  init(given, cx) {
    this.paneId = given.pane;
    this.hovered = false;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // panes()[i].focused is each tab's focused pane; focused() is the window's.
        const me = focused()?.pane === this.paneId ? panes().find((p) => p.pane === this.paneId) : null;
        if (c === "toggle" && me) {
          try { await toggle(cx, me); }
          catch (e) { notify({ title: "HerdrAgentsUI", body: String(e?.message ?? e), level: "error", timeout: 4000 }); }
        }
      }
    });
  }

  act(cx, fn) {
    cx.spawn(async (cx) => {
      try { await fn(cx); }
      catch (e) { notify({ title: "HerdrAgentsUI", body: String(e?.message ?? e), level: "error", timeout: 4000 }); }
    });
  }

  button(t, id, path, command, args, tip) {
    return div().id(id).p(3).rounded(4).text_color(t.dim).tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(path).size(14));
  }

  // One button, "UI: 💬 / </>": the view shown is lit; a click switches to the other.
  switcher(t, chatShown, onChat, onTerminal) {
    const mark = (ic, on) => div().flex_none().p(3).rounded(4).when(on, (el) => el.bg(t.selected).text_color(t.foreground))
      .child(svg(ICON(ic)).size(12));
    return h_flex().id(`rjh-sw-${this.paneId}`).flex_none().h(22).pl(7).pr(2).gap(2).items_center().rounded(6)
      .border_1().border_color(t.border).text_size(11.5).font_medium().text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(chatShown ? "Show the terminal" : "Show as a chat")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (chatShown) onTerminal(cx); else onChat(cx); })
      .child(div().mr(2).child("UI:"))
      .child(mark("chat", chatShown))
      .child(div().text_color(t.border).child("/"))
      .child(mark("code", !chatShown));
  }

  render() {
    const all = panes();
    const p = all.find((x) => x.pane === this.paneId);
    if (!p) return div();
    const bg = p.program_background;
    const t = bg ? onBackground(theme(), bg) : theme();

    const isChat = p.mod === "agents-ui";
    const terminal = isChat ? terminalOf(p.pane) : p.terminal;
    const term = isChat ? all.find((x) => x.terminal === terminal) : p;
    const kind = isChat ? (terminal ? "chat" : null) : chatKind(p);
    const info = isChat ? (shared("agents-ui.info") ?? {})[terminal] ?? {} : {};
    const prog = (isChat ? term?.program : p.program) ?? null;

    // A program that sets no title leaves the terminal's address ("t16"): not a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = p.name || (isChat ? prog?.name ?? "Chat" : ((prog?.agent || prog?.shell) && prog.name) || title || prog?.name || "terminal");
    const pic = icon(prog, 14, p.focused ? t.foreground : t.dim) ?? (isChat ? svg(ICON("chat")).size(14).text_color(t.dim) : null);
    const detail = isChat ? info.title ?? folder(term?.cwd) : p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd);
    const st = (isChat ? term?.status : p.status) ?? null;
    // A chat zoomed over its own terminal is one view, not a zoom to undo.
    const others = all.filter((o) => o.tab === p.tab && o.pane !== p.pane);
    const pairOnly = others.length === 1 && (isChat ? others[0].terminal === terminal : others[0].mod === "agents-ui" && terminalOf(others[0].pane) === p.terminal);

    return h_flex().id(`rjh-${this.paneId}`).size_full().px(14).gap(8).items_center()
      .when(!bg, (el) => el.bg(t.background))
      .text_size(12.5)
      .on_hover((h, cx) => { this.hovered = h; cx.notify(); })
      .on_click(() => run("pane.focus", { pane: this.paneId }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || bg ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(220).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed && !pairOnly, (el) => el.child(h_flex().id(`rjh-zoomed-${this.paneId}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover((s) => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane: this.paneId }); })
        .child(svg(PANE_ICON("unzoom")).size(12))
        .child(`Zoomed · ${others.length + 1} panes`)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(detail ?? ""))
      .when(Boolean(isChat && info.model), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(info.model)))
      .when(st === "working", (el) => el.child(svg(ICON("spinner")).size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", (el) => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, (el) => el
        .child(this.button(t, `rjh-r-${this.paneId}`, PANE_ICON("split-right"), "pane.split", { direction: "right", pane: this.paneId }, "Split right"))
        .child(this.button(t, `rjh-d-${this.paneId}`, PANE_ICON("split-down"), "pane.split", { direction: "down", pane: this.paneId }, "Split down"))
        .when(!pairOnly, (el) => el.child(this.button(t, `rjh-z-${this.paneId}`, PANE_ICON(p.zoomed ? "unzoom" : "zoom"), "pane.zoom", { pane: this.paneId }, p.zoomed ? "Unzoom" : "Zoom")))
        .child(this.button(t, `rjh-x-${this.paneId}`, PANE_ICON("close"), "pane.close", { pane: this.paneId }, "Close")))
      .when(Boolean(kind), (el) => el.child(this.switcher(t, isChat,
        (cx) => this.act(cx, (cx) => showChat(cx, p.terminal, kind)),
        () => showTerminal(p.pane, terminal))));
  }
}
