# Installs HerdrAgentsUI into the Herdr app on Windows (Herdr must be open).
# Native Windows: no WSL, no Python. Works in Windows PowerShell 5.1 and PowerShell 7.
#   install.ps1            copy the mod, build the "Agents UI" layout, switch to it
#   install.ps1 --link     the same, with the mod linked (a junction) to this checkout (development)
#   install.ps1 --refresh  also clone Herdr's tab bar again (after a Herdr update)
#   install.ps1 --remove   take it all out and switch back to Herdr's own layout
#
# The same steps as install.sh (see there): the layout is Herdr's `main`, cloned,
# with agents-ui's pane headers and a clone of Herdr's tab bar whose + opens
# agents-ui's menu. The mod's helpers run in Git for Windows' bash, so Git is required.

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$appHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config\herdr-app' }
$mode = if ($args.Count -gt 0) { [string]$args[0] } else { 'copy' }
$mark = '.herdr-agents-ui'
$layout = Join-Path $appHome 'layouts\agents-ui.json'
$utf8 = New-Object System.Text.UTF8Encoding $false

function Fail($msg) { Write-Host $msg; exit 1 }

if (-not (Test-Path -LiteralPath $appHome -PathType Container)) { Fail "No Herdr app home at $appHome (open Herdr once first)" }
$herdrApp = (Get-Command herdr-app -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $herdrApp) { Fail 'herdr-app is not on PATH' }

# herdr-app.exe is a GUI program: PowerShell neither waits for it nor keeps its
# output, so it runs here through .NET. Returns { code, out }.
function Herdr {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $herdrApp
  $psi.Arguments = ($args | ForEach-Object { '"' + ([string]$_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }) -join ' '
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $err = $p.StandardError.ReadToEndAsync()
  $out = $p.StandardOutput.ReadToEnd()
  $p.WaitForExit()
  return [pscustomobject]@{ code = $p.ExitCode; out = ($out + $err.Result) }
}
function Shown {
  $r = Herdr status
  if ($r.code -ne 0) { return $null }
  try { return [string](($r.out | ConvertFrom-Json).layout) } catch { return '' }
}
if ($null -eq (Shown)) { Fail "Herdr isn't running: open it, then run this again" }

$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) { Fail 'Git for Windows is needed (https://git-scm.com): the chat runs its helpers in its bash' }
$gitRoot = (& git --exec-path) -replace '[\\/](mingw64|mingw32|clangarm64|ucrt64)[\\/]libexec[\\/]git-core$', ''
if (-not (Test-Path -LiteralPath (Join-Path $gitRoot 'bin\bash.exe')) -and -not (Test-Path 'C:\Program Files\Git\bin\bash.exe')) {
  Fail "Git's bash.exe wasn't found next to git ($gitRoot): install Git for Windows from https://git-scm.com"
}

function IsLink($d) {
  $i = Get-Item -LiteralPath $d -Force -ErrorAction SilentlyContinue
  return $i -and ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)
}
# Removes a link only, never what it points at.
function RemoveLink($d) { cmd /c rmdir "$d" | Out-Null }

# Removes a mod folder only if this installer made it (a link, or one carrying the mark).
function Drop($name) {
  $d = Join-Path $appHome "mods\$name"
  if (-not (Test-Path -LiteralPath $d)) { return }
  if (IsLink $d) { RemoveLink $d }
  elseif (Test-Path -LiteralPath (Join-Path $d $mark)) { Remove-Item -LiteralPath $d -Recurse -Force }
  else { Fail "Refusing to replace ${d}: HerdrAgentsUI didn't install it" }
}

if ($mode -eq '--remove') {
  if ((Shown) -eq 'agents-ui') { Herdr do layout.switch --name main | Out-Null }
  Remove-Item -LiteralPath $layout, (Join-Path $appHome 'layouts\agents-ui.error') -Force -ErrorAction SilentlyContinue
  Drop 'agents-ui'; Drop 'agents-ui-tabs'
  Write-Host "removed HerdrAgentsUI; Herdr is back on its own layout"
  exit 0
}

$src = Join-Path $here 'mods\agents-ui'
$dest = Join-Path $appHome 'mods\agents-ui'
switch ($mode) {
  '--link' {
    if (-not (IsLink $dest)) { Drop 'agents-ui'; New-Item -ItemType Junction -Path $dest -Target $src | Out-Null }
    Write-Host 'linked agents-ui'
  }
  { $_ -in 'copy', '--refresh' } {
    if (IsLink $dest) { RemoveLink $dest }
    if ((Test-Path -LiteralPath $dest) -and -not (Test-Path -LiteralPath (Join-Path $dest $mark))) { Fail "Refusing to replace ${dest}: HerdrAgentsUI didn't install it" }
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    # Files that left the source go; the rest is overwritten in place (Herdr may be showing the mod).
    Get-ChildItem -LiteralPath $dest -Recurse -File -Include *.js, *.svg, *.json | ForEach-Object {
      $rel = $_.FullName.Substring($dest.Length + 1)
      if ($rel -ne 'jsconfig.json' -and -not (Test-Path -LiteralPath (Join-Path $src $rel))) { Remove-Item -LiteralPath $_.FullName -Force }
    }
    Copy-Item -Path (Join-Path $src '*') -Destination $dest -Recurse -Force
    New-Item -ItemType File -Force -Path (Join-Path $dest $mark) | Out-Null
    Write-Host 'copied agents-ui'
  }
  default { Write-Host 'usage: install.ps1 [--link | --refresh | --remove]'; exit 2 }
}

# The tab bar: a clone of Herdr's, its + pointed at agents-ui's menu.
$tabs = 'sheet-tabs'
$tabsDir = Join-Path $appHome 'mods\agents-ui-tabs'
$tabsMain = Join-Path $tabsDir 'main.js'
if ((Test-Path -LiteralPath (Join-Path $tabsDir $mark)) -and $mode -ne '--refresh' -and (Test-Path -LiteralPath $tabsMain) -and
    ([IO.File]::ReadAllText($tabsMain).Contains('mod: "agents-ui"'))) {
  $tabs = 'agents-ui-tabs'; Write-Host "kept agents-ui-tabs (--refresh clones Herdr's tab bar again)"
} else {
  Drop 'agents-ui-tabs'
  $cloned = Herdr do mod.clone --name sheet-tabs --as agents-ui-tabs
  if ($cloned.code -eq 0 -and (Test-Path -LiteralPath $tabsMain)) {
    New-Item -ItemType File -Force -Path (Join-Path $tabsDir $mark) | Out-Null
    $js = [IO.File]::ReadAllText($tabsMain)
    $re = [regex]'openOverlay\(\{ mod: "new-menu"[^}]*\}\)'
    if ($re.Matches($js).Count -eq 1) {
      $js = $re.Replace($js, 'openOverlay({ mod: "agents-ui", kind: "popup", width: 320, height: 540 })')
      [IO.File]::WriteAllText($tabsMain, $js, $utf8)
      $tabs = 'agents-ui-tabs'; Write-Host "made agents-ui-tabs (Herdr's tab bar, + opens the chat menu)"
    } else {
      Drop 'agents-ui-tabs'
      Write-Host "warning: this Herdr's tab bar changed; + keeps Herdr's menu (use the palette's 'Chat: new chat or terminal...')"
    }
  } else {
    Write-Host "warning: couldn't clone Herdr's tab bar; + keeps Herdr's menu"
  }
}

# The layout: Herdr's main, cloned once, then pointed at agents-ui's pieces.
$shown = Shown
if (-not (Test-Path -LiteralPath $layout)) { Herdr do layout.clone --name main --as agents-ui | Out-Null }
elseif ($shown -ne 'agents-ui') { Herdr do layout.switch --name agents-ui | Out-Null }
if (-not (Test-Path -LiteralPath $layout)) { Fail "couldn't clone Herdr's main layout" }

$tree = [IO.File]::ReadAllText($layout) | ConvertFrom-Json
$script:headers = 0
function Walk($node) {
  if ($node -isnot [pscustomobject]) { return }
  $content = $node.content
  if ($content -is [pscustomobject]) {
    $header = $content.pane.header.content
    if ($header -is [pscustomobject] -and @('sheet-pane', 'agents-ui') -contains $header.mod) {
      $header.mod = 'agents-ui'
      $header.PSObject.Properties.Remove('props')
      $script:headers++
    }
    if (@('sheet-tabs', 'agents-ui-tabs') -contains $content.mod) { $content.mod = $tabs }
  }
  foreach ($child in @($node.children)) { Walk $child }
}
Walk $tree
if ($script:headers -eq 0) { Fail "Herdr's main layout has no sheet-pane header to replace; agents-ui can't add its switch" }
$tree | Add-Member -NotePropertyName title -NotePropertyValue 'Agents UI' -Force
# Settings > Look: how wide the chat's column is (chat.js reads it with layoutOptions()).
if ($tree.options -isnot [pscustomobject]) { $tree | Add-Member -NotePropertyName options -NotePropertyValue ([pscustomobject]@{}) -Force }
$tree.options | Add-Member -NotePropertyName chat_width -Force -NotePropertyValue ([pscustomobject][ordered]@{
  kind = 'choice'; label = 'Chat width'; description = "How wide the chat's messages and message box are: 1 is narrowest, 5 fills the pane."; default = '2'
  choices = @(1..5 | ForEach-Object { [pscustomobject][ordered]@{ value = "$_"; label = "$_" } })
})
[IO.File]::WriteAllText($layout, ($tree | ConvertTo-Json -Depth 100) + "`n", $utf8)
Write-Host 'layout agents-ui ("Agents UI") is on; ctrl-shift-l or Settings > Look switch layouts'

Start-Sleep -Seconds 1
$err = Join-Path $appHome 'layouts\agents-ui.error'
if (Test-Path -LiteralPath $err) { Write-Host 'layout error:'; Get-Content -LiteralPath $err; exit 1 }
foreach ($m in @('agents-ui', $tabs)) {
  if ($m -eq 'sheet-tabs') { continue }
  $r = Herdr check (Join-Path $appHome "mods\$m")
  if ($r.code -eq 0) { Write-Host "check ok: $m" } else { Write-Host "check FAILED: $m"; Write-Host $r.out; exit 1 }
}
