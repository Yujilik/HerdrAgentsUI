// HerdrAgentsUI: coding agents in Herdr as chat windows instead of their TUIs.
//
// One mod, four parts, chosen by the props Herdr gives each copy (a mod can't
// import another mod's files, so they share this folder):
//   { pane, terminal }   the agents-ui layout's pane header        header.js
//   { terminal, kind? }  a chat pane beside an agent's terminal  chat.js
//   { overlay }          the new-tab menu (+, or the palette)    menu.js
// The palette's "agents-ui.toggle" reaches the shown copies; the focused pane's
// header (or, outside the agents-ui layout, its chat) switches it.

import { View, div } from "gpui-kit";
import { props } from "herdr";
import { HeaderView } from "./header.js";
import { ChatView, debug } from "./chat.js";
const BUILD = Math.random().toString(36).slice(2, 6);
import { MenuView } from "./menu.js";

export default class RjChat extends View {
  init(p, cx) {
    const given = props() ?? p ?? {};
    this.made = BUILD;
    debug("main init", BUILD, given);
    this.part = given.pane ? new HeaderView() : given.terminal ? new ChatView() : given.overlay ? new MenuView() : null;
    this.part?.init(given, cx);
  }

  render(cx) {
    if (this.seenBuild !== BUILD) { this.seenBuild = BUILD; debug("main render", BUILD, "made under", this.made, "chat of this build", this.part instanceof ChatView); }
    return this.part ? this.part.render(cx) : div();
  }
}
