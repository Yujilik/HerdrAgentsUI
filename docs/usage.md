# HerdrAgentsUI — full guide

Coding agents in the [Herdr](https://herdr.dev) desktop app as chat windows instead of their terminal UIs. It works with Claude Code, Codex, OpenCode and omp. It reads the transcript each agent already writes and draws it as messages. What you type is pasted into the agent's own terminal, so the agent runs untouched and its terminal is one click away.

Everything lives in this folder: the Herdr mod, its installer, its tests and the research behind the adapters. Needs Herdr, `python3` (the installer; on Windows, `install.ps1` needs no Python but Git for Windows instead) and, for OpenCode, `sqlite3`; Node only to run the tests.

## Install

Herdr must be open.

```bash
./install.sh            # install, build the "Agents UI" layout, switch to it
./install.sh --link     # the mod symlinked to this checkout (development)
./install.sh --refresh  # after a Herdr update: clone Herdr's tab bar again
./install.sh --remove   # take it out, back to Herdr's own layout
# Settings > Look > Agents UI > Chat width: 1 (narrowest) to 5 (the whole pane); 2 is the default
```

The installer clones Herdr's `main` layout as `agents-ui` ("Agents UI") and changes two things. Pane headers become agents-ui's, and the tab bar becomes a clone of Herdr's whose **+** opens agents-ui's menu. It updates the mod's files in place and refuses to replace folders it didn't make. `ctrl-shift-l` or Settings > Look switches back to any other layout.

## Use

- **+** in the tab bar (or the palette's **Chat: new chat or terminal…**):
  - **Terminal** opens a plain shell tab.
  - Under **Start a chat**, each installed agent HerdrAgentsUI can read gets a row: click it for a chat on the model shown, click the model chip to pick another (that starts it), or click `>_` to open the same agent in a plain terminal. Keys `1`–`9` start the rows.
  - Agents it can't read yet are listed as terminal-only.
- Every agent pane's header ends with a **UI: 💬 / </>** button: the lit icon is the view shown (chat or terminal), and a click switches. It works on agents started anywhere, not only from the menu.
- The palette's **Chat: switch this agent between Chat UI and its terminal** does the same for the focused pane. Bind a key to `agents-ui.toggle` in `keys.json` if you want one.

In a chat:

- **Enter** sends, **Shift+Enter** starts a new line.
- Type `/` for the agent's commands and skills (`$` for Codex skills). ↑/↓ move, Enter or Tab puts the pick in the box, Esc closes.
- The bar under the box shows what the agent's terminal shows, and switches it. A click shows at once; the command reaches the terminal right after, one at a time.
  - **Model** (e.g. "Opus 5.5 High") opens the model list: every model the agent reports (Claude Code's older ones too), and anything typed in the filter can be used as an id. Under the list:
    - **Effort**, a slider with the levels that model takes, in the agent's own words (Claude Code and Codex report them per model, omp per model, OpenCode as each model's variants).
    - Switches: **Fast** (Claude Code, Codex, omp), **Daybreak** (Codex), **Ultracode** (Claude Code, this session only).
  - **Fast** and **Daybreak** also sit in the bar as icons.
  - The permission mode (Claude Code: manual, accept edits, plan, auto, bypass) or agent (OpenCode) opens a list; pick one and HerdrAgentsUI presses Shift+Tab until the terminal is there.
  - omp's context use.
- Claude Code's status line (a goal, for example) shows above the box.
- A usage warning shows over the box, as in Claude's apps: Codex's limit from its log once past 75%, or any "used N% of your … limit" warning the agent's terminal shows. × hides it until the number moves.
- **Attachments**: the paperclip picks files, a dropped file or a pasted image (Cmd+V) is added too. Images show as thumbnails; Claude Code receives them as images, the others get the file's path and open it with their own tools (Codex does; a model without vision can't). Type `@` to pick a file of the project (git's files, else the folder's).
- **Edits** show as file cards with their diff: open when short, collapsible, "show all" past 160 lines.
- **Tasks**: the agent's plan or todo list shows above the box with a progress bar; running subagents show as a strip of cards.
- While the agent works, the text it is writing shows as it appears on its screen, with what it is doing in the status bar. omp draws its thinking and its reply alike, so its text shows dimmed, thinking included, until the reply is in its transcript.
- The ring beside the model is the context used.
- **Questions** (Claude Code's AskUserQuestion) show as a card in place of the box: pick options, or write your own under "Something else…", then submit. A plan waiting for approval shows its text in the card.
- **Edit** (Claude Code and Codex, while idle): the pencil on one of your messages puts it back in the box; sending it rewinds the conversation to before it (Claude Code's `/rewind`, Codex's Esc Esc) and sends the new text. Files stay as they are.
- Modes: Codex's Default/Plan and its permissions (ask, auto, full access, read only); omp's plan mode (`/plan`); OpenCode's agents.
- **Goal** (Codex, omp): set one under Goal in the mode list (`/goal`; Codex also pauses and clears it there); the active goal and its state show over the box.
- **Loop** (omp): under Loop in the mode list, a prompt to repeat and how many times or how long (`/loop 3 …`, `/loop 10m …`); while it runs it shows over the box with Stop.
- **Conversations**: the clock lists this agent's earlier conversations in the folder (Claude Code's prompt history, Codex's threads, OpenCode's sessions, omp's session files); a click opens one in the terminal (`/resume <id>`; OpenCode's `/sessions` list). The chat follows when the agent changes conversation, from here or in its terminal (`/clear`, `/new`, `/resume`); `/new` or `/clear` sent from here empties the chat at once.
- The model, mode and conversation lists open over the chat, on their button, and move nothing.

A switch is typed into the agent's terminal as its own command (`/model`, `/effort`, `/effort ultracode on|off`, `/fast`, `/daybreak`; OpenCode's `/models` and `/variants` dialogs). Claude Code saves `/model` and `/effort` as the default for new sessions; HerdrAgentsUI puts your defaults back, so a switch stays in that chat. Codex keeps Fast and Daybreak as its defaults, as it does when you toggle them in its terminal.

Where the lists come from: Claude Code reports its commands, skills, models and efforts itself (`claude -p` answers an initialize request, no model is called); OpenCode's service lists its models with their variants (`opencode api model.list`). The Codex, OpenCode and omp commands are their menus as of Codex 0.177, OpenCode 2.4 and omp 19.5; their skills and custom commands are read from their folders (`~/.codex/skills`, `~/.agents/skills`, `~/.codex/prompts`, `~/.config/opencode/command`, and the project's own). The lists are kept for 10 minutes in `<Herdr home>/data/agents-ui/catalog.json`.

How it works: a chat is a pane of the `agents-ui` mod split beside the agent's terminal in the same tab and zoomed over it. Switching zooms the other pane.

## Models

| Agent | Models listed from | Started as |
| --- | --- | --- |
| Claude Code | the aliases `fable`, `opus`, `sonnet`, `haiku` | `claude --model <alias>` |
| Codex | `~/.codex/models_cache.json` (listed ones) | `codex --no-daemon -m <model>` |
| OpenCode | `opencode models` | `OPENCODE_CONFIG_CONTENT={"model":…} opencode --standalone` (the shared background service ignores a client's model) |
| omp | `omp models --json` (chat models) | `omp --model=<provider/model>` |

**Default** starts the agent with no model flag. The last model picked for each agent is remembered.

## Layout

| Path | What it is |
| --- | --- |
| `install.sh` | Installer: the mod, the `agents-ui-tabs` clone, the `agents-ui` layout. |
| `install.ps1` | The same installer for Windows (PowerShell); `install.sh` hands over to it under Git Bash. |
| `mods/agents-ui/sys.js` | Running programs: on Windows, the helper scripts go through Git for Windows' bash with the person's whole PATH. |
| `mods/agents-ui/main.js` | Entry point: picks the part from the copy's props (a mod can't import another mod's files, so it is one mod). |
| `mods/agents-ui/header.js` | Pane header (`{pane, terminal}`): name, folder and branch, status, split/zoom/close on hover, and last (so it never moves) the `UI: 💬 / </>` button. |
| `mods/agents-ui/chat.js` | Chat pane (`{terminal, kind}`): finds and polls the transcript, draws messages, tools, thinking, the agent's pending question, and the composer. |
| `mods/agents-ui/menu.js` | New-tab menu (`{overlay}`): agents, models, terminal, new space and worktree. |
| `mods/agents-ui/actions.js` | Opening a chat beside a terminal, switching back, starting an agent tab. |
| `mods/agents-ui/io.js` | Shell-side I/O: incremental JSONL reads with `sh`+`awk`, `hc` calls to read the screen and send text and keys. |
| `mods/agents-ui/attach.js` | Attachments: pasted images, thumbnails, the project's files for `@`; old files are deleted after 7 days. |
| `mods/agents-ui/catalog.js` | Each agent's models, / commands and skills for the composer, kept on disk for 10 minutes. |
| `mods/agents-ui/core/` | Runtime-independent logic: `model.js` (the conversation), `tools.js` (tool summaries), `prompt.js` (numbered menus on screen), `providers.js` (agents, model lists, start commands), `commands.js` (/ menus, skills, footer parsing), `controls.js` (how each agent takes a model, effort, switch, mode or permission), `diff.js` (edit diffs), `plan.js` (tasks and subagents), `files.js` (attachments and `@` paths), `live.js` (the text being written, read from the screen), `sessions.js` (earlier conversations). |
| `mods/agents-ui/adapters/` | One file per agent: where its transcript is and how its records become messages. `index.js` documents the interface. |
| `docs/agent-formats.md` | Where each agent keeps its sessions and their record formats: the spec the adapters follow. |
| `tests/` | `npm test` (or `node --import ./tests/setup.mjs --test tests/*.test.mjs`) from this folder. `tests/setup.mjs` stands in for Herdr's `herdr` module under Node. |

When an agent changes its transcript format, only its adapter changes; add the new record shape to its test. Checked live on 2026-12-13 with Claude Code 2.1.346, Codex 0.177.3, OpenCode 2.4.3 and omp 19.5.1.
