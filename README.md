# HerdrAgentsUI

A chat view for coding agents in the [Herdr](https://herdr.dev) desktop app. It works with Claude Code, Codex, OpenCode and omp.

It reads the transcript each agent already writes and shows it as messages. What you type goes into the agent's own terminal, so the agent runs as usual and its terminal is one click away.

## Platforms

- **macOS:** supported.
- **Linux:** supported, using the same installer. Pasting images into the chat needs `wl-paste` (Wayland) or `xclip` (X11).
- **Windows:** supported natively (no WSL), with its own installer, `install.ps1`. The agents run as ordinary Windows programs. The mod's small helper scripts run in the bash that comes with [Git for Windows](https://git-scm.com), so Git must be installed (Claude Code on Windows needs it anyway). Pasting images uses PowerShell. Herdr set to use WSL isn't supported.

## Requirements

- Herdr desktop app (open while installing)
- `python3` for the installer on macOS and Linux
- On Windows: [Git for Windows](https://git-scm.com) (its bash runs the mod's helpers)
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

On Windows, with Herdr open, run this in PowerShell:

```powershell
git clone https://github.com/Yujilik/HerdrAgentsUI $HOME\HerdrAgentsUI; & $HOME\HerdrAgentsUI\install.ps1
```

If scripts are blocked, run `powershell -ExecutionPolicy Bypass -File $HOME\HerdrAgentsUI\install.ps1` instead. `install.ps1` takes the same `--link`, `--refresh` and `--remove` options. Running `install.sh` from Git Bash also works, because it hands over to `install.ps1`. `--link` uses a directory junction, so it doesn't need admin rights.

## Use

- **+** in the tab bar starts an agent as a chat or a plain terminal.
- **UI: 💬 / </>** in an agent pane's header switches between chat and terminal.
- In the chat, **Enter** sends, **Shift+Enter** adds a new line, and `/` lists the agent's commands.

The full guide, covering every control, the layout and how it works, is in [docs/usage.md](docs/usage.md). Where each agent keeps its sessions is in [docs/agent-formats.md](docs/agent-formats.md).

## Tests

```bash
npm test
```
