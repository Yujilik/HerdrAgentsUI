# HerdrAgentsUI

A chat view for coding agents in the [Herdr](https://herdr.dev) desktop app. It works with Claude Code, Codex, OpenCode and omp.

It reads the transcript each agent already writes and shows it as messages. What you type goes into the agent's own terminal, so the agent runs as usual and its terminal is one click away.

## Platforms

- **macOS:** supported.
- **Linux:** supported, using the same installer. Pasting images into the chat needs `wl-paste` (Wayland) or `xclip` (X11).
- **Windows:** not supported yet. The mod runs its file reads and lookups through `sh` and Unix tools, and on Windows Herdr's app folder stays a Windows path even when it uses WSL, so the mod needs a Windows port before an installer would help.

## Requirements

- Herdr desktop app (open while installing)
- `python3` for the installer
- `sqlite3` for OpenCode
- Node.js, only to run the tests

## Install

On macOS or Linux, with Herdr open, run:

```bash
git clone https://github.com/Yujilik/HerdrAgentsUI ~/HerdrAgentsUI && ~/HerdrAgentsUI/install.sh
```

Or ask your coding agent:

> Install HerdrAgentsUI by following https://github.com/Yujilik/HerdrAgentsUI/blob/main/INSTALL.md

To update, run `git -C ~/HerdrAgentsUI pull && ~/HerdrAgentsUI/install.sh`. To uninstall, run `~/HerdrAgentsUI/install.sh --remove`.

## Use

- **+** in the tab bar starts an agent as a chat or a plain terminal.
- **UI: 💬 / </>** in an agent pane's header switches between chat and terminal.
- In the chat, **Enter** sends, **Shift+Enter** adds a new line, and `/` lists the agent's commands.

The full guide, covering every control, the layout and how it works, is in [docs/usage.md](docs/usage.md). Where each agent keeps its sessions is in [docs/agent-formats.md](docs/agent-formats.md).

## Tests

```bash
npm test
```
