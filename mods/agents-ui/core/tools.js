// One line that says what a tool call did, from its name and input,
// across agents ("Bash" / "shell" / "exec_command" all read the same way).
// Pure.

const base = (p) => (typeof p === "string" ? p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : "");
const first = (s, n = 120) => {
  if (typeof s !== "string") return "";
  const line = s.split("\n").find((l) => l.trim()) ?? "";
  return line.length > n ? line.slice(0, n - 1) + "…" : line;
};

export function toolSummary(name, input) {
  const n = String(name ?? "").toLowerCase();
  const i = input && typeof input === "object" ? input : {};
  const cmd = Array.isArray(i.command) ? i.command.join(" ") : i.command ?? i.cmd;
  if (/^(bash|shell|exec_command|local_shell|run|terminal)$/.test(n) || (cmd && !i.file_path))
    return first(i.description) || first(typeof cmd === "string" ? cmd.replace(/^(bash|sh|zsh) -lc /, "") : "");
  if (/^(read|view|read_file|cat)$/.test(n)) return base(i.file_path ?? i.path ?? i.filePath);
  if (/^(write|create|write_file)$/.test(n)) return base(i.file_path ?? i.path ?? i.filePath);
  if (/^(edit|multiedit|str_replace|apply_patch|patch|edit_file)$/.test(n)) {
    if (i.file_path || i.path || i.filePath) return base(i.file_path ?? i.path ?? i.filePath);
    const m = /\*\*\* (?:Update|Add|Delete) File: (.+)/.exec(typeof input === "string" ? input : i.input ?? i.patch ?? "");
    return m ? base(m[1]) : "";
  }
  if (/^(grep|glob|search|find|rg)$/.test(n)) return first(i.pattern ?? i.query ?? "") + (i.path ? ` in ${base(i.path)}` : "");
  if (/^(webfetch|fetch|web_fetch)$/.test(n)) return first(i.url ?? "");
  if (/^(websearch|web_search)$/.test(n)) return first(i.query ?? "");
  if (/^(task|agent|subagent)$/.test(n)) return first(i.description ?? i.prompt ?? "");
  if (/^(todowrite|todo|update_plan)$/.test(n)) return "updated the plan";
  for (const v of Object.values(i)) if (typeof v === "string" && v.trim()) return first(v);
  return "";
}

// A readable name for the tool row.
export function toolLabel(name) {
  const n = String(name ?? "tool");
  const map = { exec_command: "Shell", local_shell: "Shell", shell: "Shell", bash: "Bash", apply_patch: "Edit", update_plan: "Plan", web_search: "Search" };
  if (map[n]) return map[n];
  if (n.startsWith("mcp__")) return n.split("__").slice(1).join(" · ");
  return n.charAt(0).toUpperCase() + n.slice(1);
}
