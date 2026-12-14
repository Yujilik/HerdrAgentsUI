#!/bin/sh
# Installs HerdrAgentsUI into the Herdr app (Herdr must be open).
#   install.sh           copy the mod, build the "Agents UI" layout, switch to it
#   install.sh --link    the same, with the mod symlinked to this checkout (development)
#   install.sh --refresh also clone Herdr's tab bar again (after a Herdr update)
#   install.sh --remove  take it all out and switch back to Herdr's own layout
#
# The layout is Herdr's `main`, cloned here, with two changes: pane headers are
# agents-ui's (they carry the "UI: chat / terminal" button) and the tab bar is a
# clone of Herdr's whose + opens agents-ui's menu. Both clones are made from the
# Herdr installed here. An update replaces the mod's files in place: a mod
# folder that every pane header uses is never deleted while Herdr shows it.
set -eu
here=$(cd "$(dirname "$0")" && pwd)

# Windows (Git Bash, MSYS, Cygwin): the native installer does it.
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    ps=powershell.exe; command -v pwsh.exe >/dev/null 2>&1 && ps=pwsh.exe
    exec "$ps" -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$here/install.ps1")" "$@" ;;
esac

home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
mode=${1:-copy}
mark=.herdr-agents-ui
layout="$home/layouts/agents-ui.json"

[ -d "$home" ] || { echo "No Herdr app home at $home (open Herdr once first)"; exit 1; }
command -v herdr-app >/dev/null 2>&1 || { echo "herdr-app is not on PATH"; exit 1; }
herdr-app status >/dev/null 2>&1 || { echo "Herdr isn't running: open it, then run this again"; exit 1; }

# Removes a mod folder only if this installer made it (a link, or one carrying the mark).
drop() {
  d="$home/mods/$1"
  [ -e "$d" ] || [ -L "$d" ] || return 0
  if [ -L "$d" ] || [ -f "$d/$mark" ]; then rm -rf "$d"
  else echo "Refusing to replace $d: HerdrAgentsUI didn't install it"; exit 1; fi
}


if [ "$mode" = "--remove" ]; then
  [ "$(herdr-app status | python3 -c 'import json,sys; print(json.load(sys.stdin).get("layout",""))')" = agents-ui ] \
    && herdr-app do layout.switch --name main >/dev/null
  rm -f "$layout" "$home/layouts/agents-ui.error"
  drop agents-ui; drop agents-ui-tabs
  echo "removed HerdrAgentsUI; Herdr is back on its own layout"
  exit 0
fi

dest="$home/mods/agents-ui"
case "$mode" in
  --link)
    [ -L "$dest" ] || { drop agents-ui; ln -s "$here/mods/agents-ui" "$dest"; }
    echo "linked agents-ui" ;;
  copy|--refresh)
    if [ -L "$dest" ]; then rm "$dest"; fi
    if [ -d "$dest" ] && [ ! -f "$dest/$mark" ]; then echo "Refusing to replace $dest: HerdrAgentsUI didn't install it"; exit 1; fi
    mkdir -p "$dest"
    # Files that left the source go; the rest is overwritten in place.
    (cd "$dest" && find . -type f -name '*.js' -o -type f -name '*.svg' -o -type f -name '*.json') | while read -r f; do
      case "$f" in ./jsconfig.json) continue ;; esac
      [ -e "$here/mods/agents-ui/$f" ] || rm -f "$dest/$f"
    done
    cp -R "$here/mods/agents-ui/." "$dest/"; touch "$dest/$mark"
    echo "copied agents-ui" ;;
  *) echo "usage: install.sh [--link | --refresh | --remove]"; exit 2 ;;
esac

# The tab bar: a clone of Herdr's, its + pointed at agents-ui's menu.
tabs=sheet-tabs
if [ -f "$home/mods/agents-ui-tabs/$mark" ] && [ "$mode" != --refresh ] && grep -q 'mod: "agents-ui"' "$home/mods/agents-ui-tabs/main.js"; then
  tabs=agents-ui-tabs; echo "kept agents-ui-tabs (--refresh clones Herdr's tab bar again)"
elif drop agents-ui-tabs && herdr-app do mod.clone '{"name":"sheet-tabs","as":"agents-ui-tabs"}' >/dev/null; then
  touch "$home/mods/agents-ui-tabs/$mark"
  if python3 - "$home/mods/agents-ui-tabs/main.js" <<'EOF'
import re, sys
path = sys.argv[1]
src = open(path, encoding="utf-8").read()
new, n = re.subn(r'openOverlay\(\{ mod: "new-menu"[^}]*\}\)', 'openOverlay({ mod: "agents-ui", kind: "popup", width: 320, height: 540 })', src)
if n != 1:
    sys.exit(1)
open(path, "w", encoding="utf-8").write(new)
EOF
  then tabs=agents-ui-tabs; echo "made agents-ui-tabs (Herdr's tab bar, + opens the chat menu)"
  else drop agents-ui-tabs; echo "warning: this Herdr's tab bar changed; + keeps Herdr's menu (use the palette's 'Chat: new chat or terminal…')"
  fi
else
  echo "warning: couldn't clone Herdr's tab bar; + keeps Herdr's menu"
fi

# The layout: Herdr's main, cloned once, then pointed at agents-ui's pieces.
shown=$(herdr-app status | python3 -c 'import json,sys; print(json.load(sys.stdin).get("layout",""))')
if [ ! -f "$layout" ]; then herdr-app do layout.clone '{"name":"main","as":"agents-ui"}' >/dev/null
elif [ "$shown" != agents-ui ]; then herdr-app do layout.switch --name agents-ui >/dev/null; fi
python3 - "$layout" "$tabs" <<'EOF'
import json, sys
path, tabs = sys.argv[1], sys.argv[2]
tree = json.load(open(path, encoding="utf-8"))
found = {"header": 0}
def walk(node):
    if not isinstance(node, dict):
        return
    content = node.get("content") or {}
    header = ((content.get("pane") or {}).get("header") or {}).get("content")
    if isinstance(header, dict) and header.get("mod") in ("sheet-pane", "agents-ui"):
        header["mod"] = "agents-ui"
        header.pop("props", None)
        found["header"] += 1
    if content.get("mod") in ("sheet-tabs", "agents-ui-tabs"):
        content["mod"] = tabs
    for child in node.get("children") or []:
        walk(child)
walk(tree)
if not found["header"]:
    sys.exit("Herdr's main layout has no sheet-pane header to replace; agents-ui can't add its switch")
tree["title"] = "Agents UI"
# Settings > Look: how wide the chat's column is (chat.js reads it with layoutOptions()).
tree.setdefault("options", {})["chat_width"] = {
    "kind": "choice", "label": "Chat width",
    "description": "How wide the chat's messages and message box are: 1 is narrowest, 5 fills the pane.",
    "default": "2",
    "choices": [{"value": str(n), "label": str(n)} for n in range(1, 6)],
}
with open(path, "w", encoding="utf-8") as out:
    json.dump(tree, out, indent=2, ensure_ascii=False)
    out.write("\n")
EOF
echo "layout agents-ui (\"Agents UI\") is on; ctrl-shift-l or Settings > Look switch layouts"

sleep 1
[ -f "$home/layouts/agents-ui.error" ] && { echo "layout error:"; cat "$home/layouts/agents-ui.error"; exit 1; }
for m in agents-ui "$tabs"; do
  [ "$m" = sheet-tabs ] && continue
  herdr-app check "$home/mods/$m" >/dev/null 2>&1 && echo "check ok: $m" || { echo "check FAILED: $m"; herdr-app check "$home/mods/$m"; exit 1; }
done
