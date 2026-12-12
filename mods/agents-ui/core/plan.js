// The agent's task list, from the tool calls that write it: Claude Code's
// TodoWrite, OpenCode's todowrite, omp's todo, Codex's update_plan. Each
// call holds the whole list, so the last one wins. Pure (tested under Node).

const STATUS = { completed: "done", complete: "done", done: "done", in_progress: "active", inprogress: "active", active: "active", running: "active", pending: "todo", todo: "todo", not_started: "todo", cancelled: "cancelled", canceled: "cancelled" };
const norm = (s) => STATUS[String(s ?? "").toLowerCase().replace(/[\s-]+/g, "_")] ?? "todo";

// One call's list: [{ text, status: "done" | "active" | "todo" | "cancelled" }], or null.
export function planOf(name, input) {
  if (!input || typeof input !== "object") return null;
  const n = String(name ?? "").toLowerCase();
  if (!/^(todowrite|todo_write|todo|todos|update_plan|plan|write_todos)$/.test(n)) return null;
  const list = Array.isArray(input.todos) ? input.todos : Array.isArray(input.plan) ? input.plan : Array.isArray(input.items) ? input.items : null;
  if (!list) return null;
  const items = list.map((x) => typeof x === "string" ? { text: x, status: "todo" } : {
    text: String(x?.content ?? x?.step ?? x?.text ?? x?.title ?? x?.task ?? ""),
    active: x?.activeForm ?? null,
    status: norm(x?.status ?? (x?.done || x?.completed ? "completed" : "pending")),
  }).filter((x) => x.text);
  return items.length ? { items, note: typeof input.explanation === "string" ? input.explanation : null } : null;
}

// The latest list among tool calls in order: [{ name, input }].
export function latestPlan(tools) {
  for (let i = tools.length - 1; i >= 0; i--) {
    const p = planOf(tools[i].name, tools[i].input);
    if (p) return p;
  }
  return null;
}

// Tools that run another agent: Claude Code's Agent/Task, Codex's
// spawn_agent, omp's task, workflows.
export const isAgentTool = (name) => /^(agent|task|spawn_agent|subagent|delegate|workflow)$/i.test(String(name ?? ""));
