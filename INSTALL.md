# Installing HerdrAgentsUI

Steps for a person or a coding agent. Run them in a terminal on the machine where the Herdr desktop app runs.

## 1. Check the requirements

HerdrAgentsUI runs on macOS, Linux and Windows. On Windows it runs natively; don't install it inside WSL. On Windows, use the PowerShell steps marked **Windows** below.

```bash
herdr-app status >/dev/null && echo "Herdr ok" || echo "MISSING: Herdr"
for c in python3 git sqlite3; do command -v $c >/dev/null || echo "MISSING: $c"; done
```

Each missing piece prints a `MISSING:` line.

**Windows** (PowerShell):

```powershell
if (Get-Command herdr-app -ErrorAction SilentlyContinue) { "Herdr ok" } else { "MISSING: Herdr" }
foreach ($c in 'git', 'sqlite3') { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { "MISSING: $c" } }
```

On Windows, Python isn't needed. Git for Windows is required: its bash runs the mod's helpers. If `git` is missing, stop and ask the user to install it from https://git-scm.com.

- If Herdr is missing, stop. Ask the user to install Herdr from https://herdr.dev and open it. Herdr must stay open while the installer runs.
- If `python3` or `git` is missing, stop and ask the user to install it.
- If only `sqlite3` is missing, carry on and tell the user. It is needed only for OpenCode chats.
- On Linux, if neither `wl-paste` nor `xclip` is installed, carry on and tell the user. Without one of them, images can't be pasted into the chat.

## 2. Get or update the code

```bash
if [ -d ~/HerdrAgentsUI/.git ]; then git -C ~/HerdrAgentsUI pull --ff-only
else git clone https://github.com/Yujilik/HerdrAgentsUI ~/HerdrAgentsUI; fi
```

## 3. Run the installer

```bash
~/HerdrAgentsUI/install.sh
```

**Windows** (PowerShell; step 2 is the same `git` commands with `$HOME\HerdrAgentsUI`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File $HOME\HerdrAgentsUI\install.ps1
```

The install worked if the installer exits with status 0 and its last lines start with `check ok:`. Herdr is then on the "Agents UI" layout: the installer switches to it by itself and prints `layout agents-ui ("Agents UI") is on`.

A line starting with `warning:` doesn't mean the install failed: the chat works, and only the tab bar's + keeps Herdr's own menu. Tell the user about the warning.

If the installer prints `Refusing to replace …`, stop. It means a mod of the same name already exists that this installer didn't make. Show the message to the user and don't delete that folder yourself.

On any other error, show the user the installer's output.

## 4. Tell the user how to use it

- The **+** button in the tab bar starts an agent as a chat.
- The **UI: 💬 / </>** button in an agent pane's header switches that pane between chat and terminal.

## Update and uninstall

- **Update:** repeat steps 2 and 3.
- **After a Herdr update**, if the tab bar's + stops opening the chat menu, run `~/HerdrAgentsUI/install.sh --refresh`.
- **Uninstall:** `~/HerdrAgentsUI/install.sh --remove`.
- On Windows, use `install.ps1` with the same options.
