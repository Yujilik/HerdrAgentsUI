// Switching an agent between its terminal and its chat, and starting new chats.
//
// A chat is a pane of this mod (props { terminal, kind }) split beside the
// agent's terminal in the same tab and zoomed over it, so the agent runs
// untouched. Switching zooms the other pane of the pair. shared(PAIRS) maps
// each chat pane to its terminal. Herdr applies pane and tab commands on its
// next frame, so each step waits for the result to show up in panes().

import { panes, agents, run, shared, setShared } from "herdr";
import { adapterFor } from "./adapters/index.js";

const PAIRS = "agents-ui.panes";

// chat pane id -> terminal address, without chats that are gone.
export function pairs() {
  const all = panes();
  const map = { ...(shared(PAIRS) ?? {}) };
  for (const p of Object.keys(map)) if (!all.some((x) => x.pane === p && x.mod === "agents-ui")) delete map[p];
  return map;
}

export const terminalOf = (chatPane) => pairs()[chatPane] ?? null;

export function chatOf(terminal) {
  const map = pairs();
  const term = panes().find((p) => p.terminal === terminal);
  const id = Object.keys(map).find((p) => map[p] === terminal);
  return id ? panes().find((p) => p.pane === id && (!term || p.tab === term.tab)) ?? null : null;
}

// The agent a terminal pane runs, if HerdrAgentsUI can read it.
export function chatKind(pane) {
  if (!pane?.terminal) return null;
  const ag = agents().find((a) => a.address === pane.terminal);
  return adapterFor(ag?.app ?? pane.app, ag?.program?.key ?? pane.program?.key)?.id ?? null;
}

const frame = (cx) => new Promise((res) => cx.timer.after(50, () => res()));
async function waitFor(cx, find, ms = 8000) {
  for (let t = 0; t <= ms; t += 50) {
    const v = find();
    if (v) return v;
    await frame(cx);
  }
  return null;
}

// Puts `pane` in front: zoomed over the rest of its tab, with the keyboard.
function front(pane) {
  if (pane.zoomed) run("pane.focus", { pane: pane.pane });
  else run("pane.zoom", { pane: pane.pane });
}

// The agent in `terminal` as a chat: its chat pane, made the first time.
export async function showChat(cx, terminal, kind = null) {
  let chat = chatOf(terminal);
  if (!chat) {
    const term = panes().find((p) => p.terminal === terminal);
    if (!term) throw new Error("This agent has no pane to open a chat beside");
    const before = new Set(panes().map((p) => p.pane));
    run("pane.split", { pane: term.pane, direction: "right", mod: "agents-ui", props: { terminal, kind: kind ?? chatKind(term) } });
    chat = await waitFor(cx, () => panes().find((p) => !before.has(p.pane) && p.mod === "agents-ui"));
    if (!chat) throw new Error("Herdr didn't open the chat pane");
    setShared(PAIRS, { ...pairs(), [chat.pane]: terminal });
  }
  front(chat);
}

// A chat pane's agent, back as its terminal.
export function showTerminal(chatPane, terminal = terminalOf(chatPane)) {
  if (!terminal) return;
  const term = panes().find((p) => p.terminal === terminal);
  if (term) front(term);
  else run("terminal.peek", { terminal });
}

// Whichever of the pair `pane` is, the other one.
export async function toggle(cx, pane) {
  if (!pane) return;
  if (pane.mod === "agents-ui") return showTerminal(pane.pane);
  if (pane.terminal && chatKind(pane)) return showChat(cx, pane.terminal);
}

// A new tab running `argv`; as a chat unless `asChat` is false.
export async function startAgent(cx, { space, argv, kind, asChat = true }) {
  const before = new Set(panes().map((p) => p.pane));
  run("tab.new", { space, argv });
  if (!asChat) return;
  const term = await waitFor(cx, () => panes().find((p) => !before.has(p.pane) && p.terminal));
  if (!term) throw new Error("Herdr didn't open the agent's tab");
  await showChat(cx, term.terminal, kind);
}
