# Agent transcript formats for the Herdr chat-UI plugin

Researched 2026-12-12: Claude Code 2.1.346, codex-cli 0.163.0, opencode 2.4.3 (service running), omp 19.5.1 (no sessions yet).
Sources: local files and DBs, read-only; the local opencode HTTP API (GET requests only); strings from the omp and herdr binaries; the oh-my-pi `docs/session.md` and `docs/approval-mode.md`.
Tags: **[V]** = verified on disk or live. **[D]** = taken from source or docs, not seen live.

## Normalized item (target)

```ts
type Item = {
  id: string;              // stable per source record (+ block index); lets you upsert
  role: 'user'|'assistant'|'tool'|'system';
  kind: 'text'|'thinking'|'tool_call'|'tool_result'|'image'|'meta';
  text?: string;           // markdown/plain
  tool?: { name: string; callId: string; input_summary: string; input?: any;
           output?: string; status?: 'running'|'ok'|'error'|'awaiting_approval' };
  image?: { mime: string; data?: string; path?: string };
  ts: number;              // epoch ms
  hidden?: boolean;        // meta/injected; show only in a "debug" view
};
```
Rendering rule for all agents: join each `tool_result` to its `tool_call` by `callId`, so a single card goes from running to done.
`input_summary` comes from the tool input: `command` for bash/shell/exec_command, `file_path`/`path` for read/edit/write, `pattern` for grep/glob, `url`/`query` for web tools. Otherwise use the first string field, truncated to about 120 characters.

## 0. Herdr already knows the session (use this first)

Herdr integrations are already installed for claude, codex and opencode (`herdr integration status`). The omp integration is not installed; it would go at `~/.omp/agent/extensions/herdr-omp-agent-state.ts`.
On session start, resume, clear or compact, each integration sends `pane.report_agent_session {pane_id, agent, agent_session_id | agent_session_path, session_start_source}` to the Herdr socket **[V: scripts in ~/.claude/hooks, ~/.codex, ~/.config/opencode]**:
- **claude**: `agent_session_path` = the hook's `transcript_path` (the absolute .jsonl), plus `agent_session_id`.
- **codex**: `agent_session_id` = the thread id only. The script requires `transcript_path` but does not forward it.
- **opencode**: `agent_session_id` = `ses_…`, sent by the TUI plugin `herdr-tui-session.js`. It re-reports when the TUI route changes session and keeps the root of a subagent tree.
- **omp** (once installed): `agent_session_path` = `ctx.sessionManager.getSessionFile()`, else the id.

The core API's `AgentInfo` object carries this as `agent_session: {source, agent, kind: "id"|"path", value}` **[D: JSON schema in the herdr binary]**. Read it with `herdr agent list` / `herdr agent get`, or the socket `agent.list`.
`herdr.d.ts` (`~/.config/herdr-app/herdr.d.ts`) does **not** list `agent_session` on the mod `AgentInfo`. `terminals()` returns `hc ls` records with a `report` field, which might carry it. Check this, and ask Herdr to expose it if it is missing.
Herdr's `AgentStatus` includes **`blocked`** (the agent needs the person). That is the most reliable "waiting for approval" signal for every agent (see §5).
Every algorithm below is a **fallback** for when `agent_session` is absent.

---
## 1. Claude Code

### pid + cwd → transcript
1. Read `~/.claude/sessions/<pid>.json` **[V]**:
   `{"pid":63513,"sessionId":"0ae74d41-…","cwd":"/Users/x","startedAt":…,"procStart":"Sat Dec 12 14:08:18 2026","version":"2.1.346","kind":"interactive","entrypoint":"cli","name":"…","status":"busy"|"idle","updatedAt":…,"statusUpdatedAt":…,"messagingSocketPath":"/tmp/cc-socks/<pid>.sock"}`
   - Compare `procStart` with `ps -o lstart= -p <pid>` so a stale file left by a reused pid is rejected.
   - There is also a `<pid>.<hash>.key` file. Ignore it.
2. The transcript is `~/.claude/projects/<slug>/<sessionId>.jsonl`, where `slug = cwd.replace(/[^A-Za-z0-9]/g,'-')`. Verified on every project folder here, e.g. `/private/tmp/claude-501/s/…/scratchpad` → `-private-tmp-claude-501-s-…-scratchpad`.
   **[D]** For slugs longer than 200 characters, Claude truncates to 200 and appends `-<hash>`. Glob `projects/*/<sessionId>.jsonl` as a fallback.
   Use the pid file's `cwd`, not the pane's live cwd, because the agent may `cd` later.
3. Subagents are written to separate files, not inline **[V]**:
   - `projects/<slug>/<sessionId>/subagents/agent-<agentId>.jsonl`, plus `agent-<id>.meta.json` = `{agentType, description, toolUseId, model…}`.
   - Workflow agents go in `subagents/workflows/wf_*/agent-*.jsonl`.
   - All lines there have `isSidechain:true`. The main files here contain 0 sidechain lines.
   - Link a subagent to its parent's Task/Agent `tool_use.id` through `meta.json.toolUseId`.
4. `/clear` creates a new sessionId. `/resume` and `claude -r` switch the session.
   The pid file's `sessionId` is rewritten in place, along with `updatedAt` and `sessionSince` **[V: field present]**.
   Two live pids can point at the same sessionId **[V: 63513 and 78247 here]**.
   Re-read the pid file on every poll (it is cheap) or watch it, and switch files when `sessionId` changes.
   A new session's .jsonl may not exist until its first line is written.

### Line types (`type` field) **[V counts across 6 transcripts]**
Lines that carry conversation have `uuid, parentUuid, timestamp (ISO), sessionId, cwd, isSidechain, isMeta?, message`.
- **`user`**, where `message.content` is a string or a block array:
  - A plain string or `[{type:"text"}]` without `isMeta` is a **user text** item.
  - **Exceptions** (match string prefixes):
    - `<command-name>/x</command-name><command-message>…</command-message><command-args>…</command-args>` is a slash command. Show it as a user item `/x args`. With `isMeta:true` it is a skill or command expansion; hide it.
    - `<local-command-stdout>…</local-command-stdout>` and `<local-command-stderr>`: system/meta, render the text.
    - `<local-command-caveat>…`: hide.
    - `<bash-input>`, `<bash-stdout>`, `<bash-stderr>` (from `!` shell mode): show as a tool item named `bash`.
    - `<task-notification>…</task-notification>`: system/meta ("background task done").
    - `[Request interrupted by user]` and `[Request interrupted by user for tool use]`: system/meta. These carry `interruptedMessageId`.
  - A `[{type:"tool_result", tool_use_id, content: string | [{type:"text"},{type:"image"}], is_error?}]` block is a **tool_result**.
    The line also carries a structured `toolUseResult` (for example `{stdout, stderr, interrupted}` for Bash, or `{filePath, structuredPatch}` for Edit), which is better for rendering.
    The line also carries `sourceToolAssistantUUID` and `permissionDecision`.
  - `{type:"image", source:{type:"base64", media_type, data}}` blocks are user images.
  - `isMeta:true` marks injected context (skill bodies, reminders): hidden.
- **`assistant`**: **one line per content block** **[V]**. Every block of one API response has the same `message.id` and `requestId`, and 1–5 lines per id were seen.
  `message.content[0]` is one of:
  - `{type:"text", text}`
  - `{type:"thinking", thinking, signature}`. **`thinking` is often `""`** (redacted, signature only) **[V]**; render a collapsed "Thinking…" with `thinkingDurationMs` if present.
  - `{type:"redacted_thinking"}` **[D]**
  - `{type:"tool_use", id, name, input}`

  `message.model`, `message.stop_reason` (`tool_use|end_turn`), and `usage`.
  Upsert by `message.id + block index`.
- **`system`**: subtypes seen are `turn_duration` (`durationMs`; use as a turn-end marker), `stop_hook_summary`, and `away_summary` (`content`).
  **[D]** `compact_boundary` (`compactMetadata:{trigger,preTokens}`) is a system/meta divider "Conversation compacted". It is followed by a `user` line with `isCompactSummary:true` (the summary text; collapse it). Very old files have `{"type":"summary","summary","leafUuid"}` lines.
- **`attachment`** (`attachment.type` = hook_success, environment, edited_text_file, queued_command, date, skill_listing…):
  - Hide all of them, except `queued_command`, which is a user message typed while the agent was busy and can be shown.
- **Ignore**: `api-request`, `api-request-blob`, `api-request-route`, `api-request-shape`, `last-prompt`, `atis-latch`, `session-owner`, `data-flow-records`, `mode`, `permission-mode`, `queue-operation`, `file-history-snapshot`, `file-history-delta`, `tools-used`, `cost-state`, `derived-from`.
  - Exception: `ai-title` (`aiTitle`) gives the chat title.

Trimmed examples **[V]**:
```
{"type":"user","uuid":"d1d2…","parentUuid":"cde2…","timestamp":"2026-12-12T14:11:18.263Z","isSidechain":false,"message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user for tool use]"}]},"interruptedMessageId":"msg_011C…"}
{"type":"assistant","uuid":"8228…","parentUuid":"90c5…","requestId":"req_011C…","message":{"id":"msg_011C…","model":"claude-opus-5-5","role":"assistant","stop_reason":"tool_use","content":[{"type":"tool_use","id":"toolu_01TD…","name":"Bash","input":{"command":"ls -la …"}}]}}
{"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_01TD…","type":"tool_result","content":"total 344\n…"}]},"toolUseResult":{"stdout":"total 344…","stderr":"","interrupted":false},"sourceToolAssistantUUID":"8228…"}
{"type":"system","subtype":"turn_duration","durationMs":101664,"messageCount":121,"timestamp":"…","isMeta":false}
```

### Streaming
- There is **no partial text**. A block appears only as a complete line. In 2.1.346, every block line already carries the final `stop_reason` **[V]**, which points to flushing at the end of each API response.
- A `tool_use` line is on disk **before** the tool runs. Its `tool_result` comes when the tool finishes, so you can show "running" in between.
- For live token streaming, only the terminal (or `messagingSocketPath`, undocumented) has it.

---
## 2. Codex CLI (0.163)

### pid + cwd → rollout
1. Take the Herdr `agent_session` id (the thread id), then: `sqlite3 "file:$HOME/.codex/state_5.sqlite?mode=ro" "select rollout_path from threads where id=?"` **[V]**.
   - `threads` columns that matter: `id, rollout_path, cwd, source ('cli'|'vscode'|'exec'|'{"subagent":{…}}'), created_at_ms, updated_at_ms, recency_at_ms, title, preview, first_user_message, cli_version, model, approval_mode, archived, attached_thread_parent_id, history_mode`.
   - DB files are `state_5.sqlite` plus `-wal`; open with `mode=ro`.
2. Without an id, look up threads with `cwd = <cwd>`, `archived=0`, `source='cli'`, no subagent source, and `created_at_ms >= process start - 5s`; take the newest by `updated_at_ms`.
   - Check `ps -o args= -p <pid>` for `resume <id>` / `--resume` / `fork` and prefer an explicit id.
   - **[D, unverified, since no codex was running]** `lsof -p <pid> -Fn | grep -E '/sessions/.*/rollout-.*\.jsonl$'`. The writer keeps the rollout open. The binary also has a writer-lock dir `~/.codex/thread-writer-locks/` (`writer_lock.rs`), containing only `.coordination.lock` while idle.
3. Rollout files are at `~/.codex/sessions/YYYY/MM/DD/rollout-<localtime>-<threadId>.jsonl`.
   **Inactive rollouts get compressed to `.jsonl.zst`** **[V: 171 of 172 files]** and `threads.rollout_path` still says `.jsonl`.
   Try the path, then the path + `.zst` (decompress with `zstd -dc`). A live session is always plain `.jsonl`.
   You can also glob `sessions/*/*/*/rollout-*-<id>.jsonl*`.
4. `/new` or `/resume` inside the TUI changes the thread, which means a new rollout file. Herdr re-reports through the `SessionStart` hook; in the fallback path, re-run step 2.
   Subagent threads are separate rollouts. Link them with the `thread_spawn_edges(parent_thread_id, child_thread_id, status)` table.
   `~/.codex/session_index.jsonl` only holds `{id, thread_name, updated_at}` (rename history).
   - **[V 0.177.3]** In daemon mode (`codex` without `--no-daemon`) the app-server daemon, not the TUI's process tree, holds the rollout open, so `lsof` on the TUI finds nothing. The TUI titles its terminal `<thread name> | <folder>`: look the name up in `session_index.jsonl`, then take that thread's newest rollout whose first line has the folder's `cwd`. `/new` writes no file until its first message; `/resume <thread id>` works with an id.
6. **[V 0.177.3] Rewind (Esc Esc, then ←/→ between your messages and Enter) starts a new segment of the thread**: `rollout-<time>-<thread>_<segment>.jsonl`, whose `session_meta` carries the same thread id. Its records go on from the `ordinal` the rewind cut back to (0 when it went back to the first message), and nothing before it is copied. To show the thread, read each earlier segment up to the lowest first `ordinal` of the segments after it, then the newest segment. Enter puts the rewound message back in the box. The screen says "Conversation reverted to this point. File changes are unchanged."
5. `~/.codex/thread_history_1.sqlite` (`thread_items(thread_id, turn_id, item_id, rollout_ordinal, item_type, item_json…)`) is a lazily built **projection** of rollouts. Do not rely on it for live data.
   It is WAL with no -shm here, so it opens only with `?mode=ro&immutable=1`.

### Records: `{"timestamp", "ordinal", "type", "payload"}` **[V]**
Codex 0.146+ writes **both** raw model items (`response_item`) and normalized UI items (`event_msg` with `type:"item_completed"`).
**Render from `item_completed`.** Use `response_item` only to show calls that are in flight. The old `event_msg` types `user_message`, `agent_message`, `exec_command_end`, etc. do not occur in any rollout here.

| record | render |
|---|---|
| `session_meta` `{id, session_id, cwd, cli_version, source, originator, model_provider, history_mode, base_instructions…}` | header (cwd, version); drop `base_instructions` |
| `turn_context` `{turn_id, cwd, approval_policy, sandbox_policy, model, effort…}` | meta: model/approval mode |
| `world_state`, `token_usage_record`, `inter_agent_communication_metadata`, `event_msg/thread_settings_applied` | ignore |
| `event_msg/token_count` `{info:{total_token_usage, last_token_usage, model_context_window}}` | context meter only |
| `event_msg/task_started` `{turn_id, started_at, model_context_window}` | turn start → spinner on |
| `event_msg/task_complete` `{turn_id, last_agent_message, duration_ms}` / `turn_aborted` `{reason:"interrupted"}` | turn end; aborted → system "Interrupted" |
| `compacted` `{message, replacement_history[…]}` + `item_completed ContextCompaction` | system divider "Context compacted" |
| `item_completed` **UserMessage** `{content:[{type:"text",text}|{type:"image",image_url:"data:image/png;base64,…"}]}` | user text / image |
| **AgentMessage** `{content:[{type:"Text",text}], phase:"commentary"|"final_answer"}` | assistant text (commentary can be dimmed) |
| **Reasoning** `{summary_text:[], raw_content:[]}` | thinking (show summary_text; often empty → "Thinking…") |
| **CommandExecution** `{command:[…,"-lc","echo x"], cwd, parsed_cmd, status, aggregated_output, exit_code, duration}` | tool `shell`, input=last argv, output=aggregated_output |
| **FileChange** `{changes:{"<path>":{type:"update"|"add"|"delete", unified_diff}}}` | tool `edit`, output=diff |
| **McpToolCall** `{server, tool, arguments, status, result:{content:[…]}}` | tool `server.tool` |
| **WebSearch** / **Extension**(`kind:"web.search"`) `{query, action, results}` | tool `web_search` |
| **ImageView** `{path:"file:///…png"}` | image (local path) |
| **CollabAgentToolCall** / **SubAgentActivity** `{agent_path, kind, agent_thread_id}` | tool `agent` (link child thread) |
| **HookPrompt** `{fragments:[{text, hookRunId}]}` | system/meta (hook-injected prompt) |
| `response_item/message` role `user`/`developer` | **skip**: injected context (`<environment_context>`, AGENTS.md, skills); the real user text is the UserMessage item |
| `response_item/custom_tool_call` `{call_id, name:"exec", input:"<JS code-mode script>"}` and `function_call` `{call_id, name, namespace, arguments}` | create a pending tool card (status running) until the matching `*_output` (`call_id`) arrives; then replace with the semantic item(s) above |
| `response_item/reasoning` `{summary:[{type:"summary_text",text}], encrypted_content}` / `agent_message` (inter-agent, encrypted) | skip (duplicates Reasoning item / unreadable) |

Example lines **[V, trimmed]**:
```
{"timestamp":"2026-12-12T14:11:10.174Z","ordinal":10,"type":"event_msg","payload":{"type":"item_completed","thread_id":"01a26a97-…","turn_id":"01a26a97-e22b…","item":{"type":"UserMessage","id":"01a26a97-e8dc…","content":[{"type":"text","text":"Rode 'echo teste' e depois responda só: oi","text_elements":[]}]},"started_at_ms":1797084670174,"completed_at_ms":1797084670174}}
{"ordinal":13,"type":"response_item","payload":{"type":"custom_tool_call","status":"completed","call_id":"call_ab78…","name":"exec","input":"const result = await tools.exec_command({cmd:\"echo teste\"}); text(result.output);\n"}}
{"ordinal":15,"type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","id":"exec-4be4…","command":["/bin/zsh","-lc","echo teste"],"status":"completed","aggregated_output":"teste\n","exit_code":0}}}
{"ordinal":20,"type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"oi"}],"phase":"final_answer"}}}
{"ordinal":24,"type":"event_msg","payload":{"type":"task_complete","turn_id":"01a26a97-e22b…","last_agent_message":"oi","duration_ms":8745}}
```

### Streaming
Lines are appended when an item **completes**. Nothing is written per delta, and no `item_started` events are persisted.
- A long command shows up only as its `custom_tool_call` until it finishes.
- `ordinal` is monotonic, so use it as the id and cursor. Tail by byte offset.

---
## 3. OpenCode (2.4.3)

### Architecture
- The TUI (`opencode`) is a client. A background service (`opencode serve --service`, pid 77847 here) owns the DB and the HTTP API.
- `opencode --standalone` runs a private in-process server, which uses the **same** DB.
- Service discovery: `~/.local/state/opencode/service.json` = `{"id","version","url":"http://127.0.0.1:49374","pid":77847,"password":"…"}` **[V]** (or `opencode service status` prints the URL).
- Auth: **HTTP Basic, user `opencode`, password from service.json** (200 with Basic, 401 without or with Bearer) **[V]**. `opencode api GET <path>` does this for you.
- `~/.config/opencode/service.json` holds the same password.

### pid → session
1. The Herdr `agent_session` id (`ses_…`).
2. Fallback: check argv (`ps -o args=`) for `-s/--session <id>` or `-c`.
3. Fallback: `select id from session_v2 where directory=:cwd and parent_id is null and time_archived is null order by max(coalesce(time_viewed,0), time_updated) desc limit 1`.
   - The TUI calls `POST /api/session/{id}/view` when it opens a session, which sets `time_viewed`.
   - `GET /api/session?directory=<cwd>&limit=…` gives the same list.
   - `GET /api/session/active` returns `{data:{<sessionID>: status}}` for sessions that are busy right now (`{}` when idle) **[V]**.
   - **[V 2.4.3]** Switching sessions in the TUI (`/sessions`) does not set `time_viewed`. The TUI titles its terminal `OC | <session title>`, so match that title among the folder's sessions first. `/new` creates its session only with the first message. `/sessions` takes no id: it opens a list to filter by typing, and the selected row is drawn with a `┃` bar.
4. There is no pid, lock or state file per TUI process (`~/.local/state/opencode/locks` is empty). The TUI can switch sessions freely, which is why the Herdr plugin re-reports.

### SQLite: `~/.local/share/opencode/opencode.db` (WAL). Open `file:…?mode=ro` **[V schema]**
- `session_v2(id 'ses_…', project_id, workspace_id, parent_id, fork_session_id, slug, directory, path, title, version, agent, model, cost, tokens_*, time_created, time_updated, time_busy, time_idle, time_viewed, idle_outcome, time_compacting, time_archived, …)`. All times are epoch ms.
  - Busy means `time_busy > coalesce(time_idle,0)`.
  - `parent_id` marks a subagent child session.
- `project(id, worktree, vcs, name, time_active…)` and `project_directory(project_id, directory)`. Not needed when you match `session_v2.directory`.
- `session_message(id 'msg_…', session_id, type, seq, time_created, time_updated, data JSON)`.
  - `type` is one of `user|assistant|synthetic|system|skill|shell|compaction|idle|model-switched|agent-switched|location-switched`.
  - `seq` is the per-session durable event sequence (gappy), so order by `seq`.
- `session_part(message_id, session_id, ordinal, type 'text'|'reasoning'|'tool', call_id, time_created, time_updated, data JSON)`. This holds the assistant content parts in the current "part rows" mode (experimental flag `part_rows`, on by default).
  - Older messages (this DB's only session, written by 2.3.2) keep the parts inline in `session_message.data.content` and have 0 part rows.
  - **Reader rule:** `content = data.content` if it is non-empty, else the `session_part` rows ordered by `ordinal`.
- `permission` = saved allow/deny rules (not pending requests). `event` / `event_sequence` = the durable event log (event rows were empty here). `session_inbox` = queued prompts.

### Message JSON (`data`) by type **[V example + OpenAPI `/openapi.json`]**
- **user**: `{time:{created}, text, files?:[{data(base64), mime, source, name?}], agents?, skills?}`. This gives user text, plus image items for `mime` starting with `image/`.
- **assistant**: `{time:{created, firstToken, streamed, completed}, agent, model:{id,providerID}, content:[part…], finish:"stop"|"tool-calls"|"length"|"error"…, tokens, cost, error?, retry?}`.
  `completed` is absent while the message is streaming. Parts:
  - `{type:"text", text}`
  - `{type:"reasoning", text, time:{created,completed}}`. Skip `native`, which duplicates the provider payload.
  - `{type:"tool", id, name, state, time:{created, ran, completed}}`, where `state` is one of:
    - `{status:"streaming", input:"<partial json string>"}`
    - `{status:"running", input:{…}, metadata}`
    - `{status:"completed", input, content:[{type:"text",text}|{type:"file",uri,mime,name}], metadata:{exit, truncated}}`
    - `{status:"error", input, error, content?}`
- **shell** (user `!cmd`): `{shellID, command, status:"running"|"exited"|"timeout"|"killed", exit, output}`. Show as a tool item named `shell`.
- **synthetic** / **system** / **skill**: `{text, description?}`. Show as system/meta (skill: "Skill <name>").
- **compaction**: `{status:"running"|"completed"|"failed", reason:"auto"|"manual", summary}`. System divider; the summary is collapsible.
- **idle**: `{outcome:"succeeded"|"failed"|"interrupted", error?}`. Turn end; "interrupted" or "failed" become system items.
- **model-switched**, **agent-switched**, **location-switched**: system/meta.

Example **[V, trimmed]**:
```
session_message {"id":"msg_1f7d55c38001…","type":"assistant","seq":7,"data":{"time":{"created":1795159317563,"firstToken":…,"completed":1795159322382},"agent":"build","model":{"id":"big-pickle","providerID":"opencode"},"content":[{"type":"reasoning","text":"The user typed \"whoami\"…","time":{…}},{"type":"tool","id":"chatcmpl-tool-9646…","name":"shell","state":{"status":"completed","input":{"command":"whoami"},"content":[{"type":"text","text":"<user>\n"}],"metadata":{"exit":0,"truncated":false}},"time":{"created":…,"ran":…,"completed":…}}],"finish":"tool-calls","tokens":{…}}}
session_message {"id":"msg_1f7d57b48001…","type":"idle","seq":23,"data":{"time":{"created":1795159325512},"outcome":"succeeded"}}
```

### Incremental updates
- **Cheapest live path: SSE** `GET {url}/api/event` (Basic auth; optional `?types=a,b` filter). It carries:
  - Token deltas: `session.text.delta`, `session.reasoning.delta`, `session.tool.input.delta`
  - Block boundaries: `session.text.started/ended`, `session.reasoning.*`, `session.tool.input.started/ended`, `session.tool.called/progress/success/failed`
  - Steps and execution: `session.step.*`, `session.execution.started/succeeded/failed/interrupted`, `session.idle`
  - Compaction: `session.compaction.*`
  - Content: `session.message.content.updated` (full assistant content replace)
  - Approvals and questions: `permission.asked/replied`, `form.created/replied/cancelled`
  - Session changes: `session.created/renamed/deleted/forked`
  - Every event has `data.sessionID` (`assistantMessageID`, `ordinal`, and so on for deltas).
- **REST snapshot:** `GET /api/session/{id}/message?order=asc&limit=…&cursor=…` returns `{data:[Message…], cursor:{previous,next}}`. The default order is newest first. Message objects have the shape above, with `type` inline.
- **DB polling (no server needed):**
  - `select … from session_message where session_id=? and (seq>? or time_updated>?)`
  - plus `select … from session_part where session_id=? and time_updated>?`
  - Poll when the `opencode.db-wal` mtime or size changes.
  - Rows are written at block boundaries: a text part is inserted empty at `text.started` and gets its full text at `text.ended`. Deltas are not durable **[D: projector code]**.

---
## 4. OMP / oh-my-pi (19.5.1)

`~/.omp` does not exist yet (not logged in). Everything here is **[D]**, from `docs/session.md` in can1357/oh-my-pi and the omp binary.

### pid → session file
1. The Herdr `agent_session` path, once the omp integration is installed (`herdr integration install omp`).
2. **Terminal breadcrumb**, which is the best fallback: `~/.omp/agent/terminal-sessions/<ttyid>`.
   - `ttyid` = `ttyname(0)` without `/dev/`, with `/` replaced by `-`. For example `ps -o tty= -p <pid>` → `ttys012` gives the file `terminal-sessions/ttys012`.
   - Without a tty, omp uses `tmux-$TMUX_PANE`, `zellij-…`, `kitty-$KITTY_WINDOW_ID`, `wezterm-…`, `apple-$TERM_SESSION_ID`, or `wt-…`.
   - Content: line 1 = cwd, line 2 = absolute session file path, then optional lines `fresh` (lazy session, file not written yet) and `cwdstat <dev> <ino>`.
   - omp rewrites it on new, resume or switch, so it follows `/new` and `/resume`.
3. argv: `--session-dir`, `--session-id <uuid>`, `-r/--resume <id|path>`, `--restore <path>`, `--profile <name>` (a different agent dir), `--no-session` (nothing persisted).
4. Fallback: newest `*.jsonl` by mtime in `~/.omp/agent/sessions/<encoded-cwd>/`. `omp session lease --json -- <id>…` reports which ids a running omp holds; ownership goes through a daemon, not lock files.
   - **Encoded cwd** (from realpath): under `$HOME` → `-` + the path relative to home, with `/\:` → `-` (so `~` → `-` and `~/src/app` → `-src-app`). Under `os.tmpdir()` → `-tmp-<rel>`. Anything else → `--<abs path without leading /, separators → ->--`.
   - **Note:** started in `~`, omp switches to a temp dir unless `--allow-home` is given, so the process cwd may not equal the pane cwd. Trust the breadcrumb or header `cwd`.
5. The agent dir respects `PI_CODING_AGENT_DIR` / `PI_CONFIG_DIR` / `--profile`, and may move under XDG dirs once `XDG_*_HOME` is set up.
   `OMPCODE=1` is set in omp's child shells (a nested omp should not claim the pane).
   `~/.omp/debug/<pid>.ready` exists for running omp processes, but it does not name the session.

### File format (JSONL, session version 3)
- **Line 1** = a fixed 256-byte **title slot**, rewritten in place: `{"type":"title","v":1,"title":"…","source":"auto"|"user","updatedAt":"…","pad":"   …"}`. Legacy files may lack it.
  - Because of the in-place rewrite, a tailer must **not** treat changes inside the first 256 bytes as appends. Re-read line 1 separately.
- **Line 2** = header `{"type":"session","version":3,"id":"<uuidv7>","timestamp":"ISO","cwd":"/abs","title"?,"parentSession"?,"forkTrigger"?,…}`.
- File name: `<timestamp>_<sessionId>.jsonl`. A session stays memory-only until its first assistant message (or `/new`) creates the file.
- Then entries follow, each with `{type, id(8 hex), parentId|null, timestamp ISO}`. They form a **tree**: the active branch is the parentId chain from the **last physical entry**. Render that path, not raw file order, if branches exist.

| entry `type` | render |
|---|---|
| `message` + `message.role:"user"` `content: string \| [{type:"text",text} \| {type:"image",data,mimeType}]` | user text / image |
| `message` role `assistant` `{content:[{type:"text",text} \| {type:"thinking",thinking,thinkingSignature?} \| {type:"toolCall",id,name,arguments}], api, provider, model, usage, stopReason:"stop"\|"length"\|"toolUse"\|"error"\|"aborted", errorMessage?, timestamp(ms)}` | assistant text / thinking / tool_call; `error`/`aborted` → system item |
| `message` role `toolResult` `{toolCallId, toolName, content:[text\|image], details?, isError, timestamp}` (camelCase role!) | tool_result |
| `message` role `bashExecution` `{command, output, exitCode, cancelled, truncated, excludeFromContext?}` (user `!cmd`) / `pythonExecution` | tool `bash`/`python` |
| `message` role `fileMention` `{files:[…]}` / `developer` / `custom`/`hookMessage` | meta (hidden or "Attached @file") |
| `custom_message` `{customType, content, display, attribution}` | show if `display` true (system) |
| `compaction` `{summary, shortSummary, firstKeptEntryId, tokensBefore}` | system divider + collapsible summary |
| `branch_summary` `{fromId, summary}` | system meta |
| `reset_boundary` (`/clear`) | system divider "Cleared"; hide earlier items |
| `model_change` `{model:"prov/id", role}`, `thinking_level_change`, `mode_change {mode}`, `service_tier_change`, `title_change {title}` | meta chips |
| `custom` `customType:"tool_approval_requested"` `{toolCallId, toolName, approvalMode, reason}` / `"tool_approval_resolved"` `{toolCallId, approved, reason}` | **approval state** on the tool card |
| `custom` `tool_execution_start` `{toolCallId, toolName, startedAt, args}` | tool card → running |
| `custom` `session_exit`, `model_usage`, `ttsr_injection`, `credential_pin`, `session_init`, `label`, other `custom` | ignore |

Images may be externalized as `blob:sha256:<hash>`. The blob lives in `~/.omp/agent/blobs/<sha256>`.
Subagent (task) sessions live in the session's artifacts dir `<file without .jsonl>/…jsonl`.
Example (shape from the docs, trimmed):
```
{"type":"message","id":"a1b2c3d4","parentId":"9f8e7d6c","timestamp":"2026-02-16T10:21:00.000Z","message":{"role":"assistant","provider":"anthropic","model":"claude-sonnet-4-5","content":[{"type":"toolCall","id":"toolu_…","name":"bash","arguments":{"command":"ls"}}],"stopReason":"toolUse","timestamp":1760000000000}}
```
### Streaming
"Streaming partial text is not persisted until the completed message is appended." That means one line per **whole message**, not per block. Appends are synchronous after the lazy-create gate.
`custom tool_execution_start` gives an early "running" signal before the `toolResult` arrives.

---
## 4b. Messages sent while the agent works, and "Send now"

Measured on Windows, December 2026 (Claude Code 2.1.346, Codex 0.177.4, OpenCode, omp 19.6.1), by pasting a second message while the agent wrote a long answer, then pressing its stop key:

| Agent | A message sent mid-turn | What stopping the turn does to it | Stop keys |
|---|---|---|---|
| Claude Code | Queued ("ctrl+enter to send now"). Logged only as `queue-operation`; the `queued_command` attachment comes when it is delivered. | Sent at once. | Esc |
| Codex | Taken at once (a steer): the turn stops and the message is answered. | No queue, so no "Send now". | Esc |
| OpenCode | Queued (`session_inbox`). | Sent at once. One Esc only arms the interrupt. | Esc, Esc |
| omp | Held under "Steering". Written to the session only when delivered. | Put back in the input box; Enter sends it. | Esc, then Enter |

`core/controls.js` (`SEND_NOW`, `stopKeys`) holds this table.

**omp on Windows:** omp names its breadcrumb (`terminal-sessions/<id>`) after the tty, or after `ZELLIJ_PANE_ID`, `TMUX_PANE`, `CMUX_SURFACE_ID`, `KITTY_WINDOW_ID`, `WEZTERM_PANE`, `TERM_SESSION_ID` or `WT_SESSION`. A Herdr terminal on Windows has none of them, so there is no breadcrumb. The session file is `~/.omp/agent/sessions/<folder relative to home, "/" as "-">/<time>_<id>.jsonl`, made at the first message, with the real `cwd` in its line 2 (`type: session`). The adapter then takes the newest one written since the terminal started whose `cwd` matches.

## 5. Approval / permission prompts

| agent | what the TUI shows | in transcript? |
|---|---|---|
| Claude | An inline "Do you want to …? 1 Yes / 2 Yes, don't ask again / 3 No" box under the tool call | **No.** The `tool_use` line exists and no `tool_result` arrives until the user answers. A denial gives `tool_result is_error` saying the user rejected it. The pid-file `status` showed only busy/idle here. Use Herdr `blocked`. |
| Codex | An approval overlay (run command / apply patch: yes, always, no) | **No** approval records in 172 rollouts (mostly `approval_policy:"never"`). The `custom_tool_call`/`function_call` is present with no output. Use Herdr `blocked`. |
| OpenCode | A permission panel (allow once / always / reject) and question forms | **Not in session_message**, but live via API: `GET /api/permission/request` (pending, all sessions), `GET /api/session/{id}/permission`, `GET /api/session/{id}/form`, and SSE `permission.asked/replied` and `form.created`. The tool part stays `running`. |
| OMP | An approval dock (Approve / Approve once / Deny…); default mode is `yolo`, so it rarely appears | **Yes.** A `custom tool_approval_requested` entry is written **before** the prompt opens; pending until `tool_approval_resolved` or a `toolResult` with the same `toolCallId`. |

## 6. Recommended algorithms

**resolve(agent, pid, cwd, paneAgentSession?)**
```
if paneAgentSession: path-kind → use path; id-kind → map id (codex: threads.rollout_path(+.zst); opencode: id as-is; claude: glob projects/*/<id>.jsonl)
claude:   j = ~/.claude/sessions/<pid>.json (check procStart) → projects/slug(j.cwd)/j.sessionId.jsonl ; re-check j.sessionId every poll
codex:    argv resume id → else lsof rollout → else state_5.threads(cwd, source='cli', created>=pstart) newest
opencode: argv -s id → else session_v2(directory=cwd, parent_id null) by max(time_viewed,time_updated); prefer ids in /api/session/active
omp:      tty=ps -o tty= → ~/.omp/agent/terminal-sessions/<tty> line2 → else argv → else newest *.jsonl in sessions/<encoded cwd>
```
**tail(file)** for JSONL agents (claude, codex, omp):
- Keep a byte offset. On each fs event or poll, read new bytes and split on `\n`. Keep any trailing partial line for the next read and parse each complete line.
- If the size shrinks or the inode changes (atomic rewrite: omp compaction/move, codex compression after exit), re-read the whole file and rebuild.
- For omp, also re-read the title slot.

**line → items** (dispatch tables above):
- Emit items with stable ids: claude `uuid` (or `message.id#i`), codex `ordinal`, opencode `msg_id/ordinal`, omp `entry.id#blockIndex`.
- Upsert tool cards by `callId`.
- Hide `meta` items by default.
- Turn-end markers drive the "agent is working" spinner: claude `system/turn_duration` or `stop_reason:end_turn`; codex `task_complete`/`turn_aborted`; opencode `idle`; omp `assistant.stopReason != toolUse`.
- Herdr's `AgentStatus` is the source of truth for working/blocked/idle.
