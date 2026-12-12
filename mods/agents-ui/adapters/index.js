// Which adapter reads which agent. An adapter is
//   { id, name, matches(app, programKey), locate(proc, io) -> session | null,
//     filter?, apply(model, record, state) }               for JSONL transcripts, or
//   { ..., poll(session, model, io) -> changed: boolean }  for anything else.
// `proc` is { pid, cwd, argv, created } of the terminal's foreground program;
// `io` is { readTextFile, exec, hc, home }. `id` matches core/providers.js keys.
import { claude } from "./claude.js";
import { codex } from "./codex.js";
import { opencode } from "./opencode.js";
import { omp } from "./omp.js";

export const ADAPTERS = [claude, codex, opencode, omp];

export function adapterFor(app, programKey) {
  return ADAPTERS.find((a) => a.matches(app ?? "", programKey ?? "")) ?? null;
}

export const adapterById = (id) => ADAPTERS.find((a) => a.id === id) ?? null;
