# Installs (or updates) Clip Factory's TikTok helper for this Windows user, no admin needed. The Windows twin of
# install.sh: copies the helper, installs its one dependency, and sets up a Task Scheduler task that runs it every
# minute while you are signed in to Windows. Safe to run again: Chrome profiles, state, settings and sign-ins are kept.
#   install.ps1              install or update, and start
#   install.ps1 -NoStart     install or update only (an old timer stays off)
#   install.ps1 -StartOnly   turn the timer on (after a setup that worked)
# CF_TT_NODE names the Node to use, CF_TT_MEMBER=1 keeps clips in the helper's own folder, CF_TT_BASE moves the folder,
# CF_TT_DRY=1 only says what it would do. Keep this file ASCII (Windows PowerShell 5.1).
param([switch]$NoStart, [switch]$StartOnly)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

$source = Split-Path -Parent $PSScriptRoot
$base = Get-HelperBase
$app = Join-Path $base 'app'
$envFile = Join-Path $base 'task.env'
$node = $env:CF_TT_NODE
if (-not $node) { $node = Join-Path $base 'node\node.exe' }
if (-not (Test-Path -LiteralPath $node)) {
  $found = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $found) { throw 'Node is missing. Open "Install TikTok on my PC" instead: it brings its own.' }
  $node = $found.Source
}

# The timer: no window ever (conhost --headless), one run at a time, on battery too, only while you are signed in.
function Register-HelperTask {
  $cli = Join-Path $app 'src\cli.js'
  $extra = ''
  if (Test-Path -LiteralPath $envFile) { $extra = '--env-file="' + $envFile + '" ' }
  $line = '--headless "' + $node + '" ' + $extra + '"' + $cli + '" run'
  $action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\conhost.exe') -Argument $line -WorkingDirectory $app
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "The Clip Factory TikTok helper is on (every minute). Log: $base\helper.log"
}

if ($env:CF_TT_DRY) {
  if (-not $StartOnly) { Write-Host "would: copy the helper to $app and run npm ci" }
  if (-not $NoStart) { Write-Host "would: register and start the task '$TaskName'" }
  exit 0
}

if ($StartOnly) {
  Register-HelperTask
  exit 0
}

Stop-HelperTimer -Base $base
New-Item -ItemType Directory -Force -Path $app | Out-Null
if ($env:CF_TT_MEMBER -eq '1') {
  New-Item -ItemType Directory -Force -Path (Join-Path $base 'videos') | Out-Null
  $member = Join-Path $base 'member'
  if (-not (Test-Path -LiteralPath $member)) { New-Item -ItemType File -Path $member | Out-Null }
}

if ([IO.Path]::GetFullPath($source).TrimEnd('\') -ne $app) {
  & "$env:SystemRoot\System32\robocopy.exe" $source $app /MIR /XD node_modules test /NFL /NDL /NJH /NJS /NP | Out-Null
  # robocopy: 0 to 7 are kinds of success.
  if ($LASTEXITCODE -ge 8) { throw "Copying the helper did not work (code $LASTEXITCODE)." }
}

$npm = Join-Path (Split-Path -Parent $node) 'npm.cmd'
if (-not (Test-Path -LiteralPath $npm)) { $npm = 'npm.cmd' }
$env:PATH = (Split-Path -Parent $node) + ';' + $env:PATH
Push-Location -LiteralPath $app
try { Invoke-Native $npm @('ci', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error') } finally { Pop-Location }

# A task has no settings of its own, so moved folders and addresses (tests) go in a file Node reads. Usually none.
$lines = @()
foreach ($name in 'CF_TT_BASE', 'CF_TT_APP_URL', 'CF_TT_DOWNLOADS', 'CF_TT_CHROME') {
  $value = [Environment]::GetEnvironmentVariable($name)
  if ($value) { $lines += "$name=``$value``" }
}
if ($lines.Count -gt 0) {
  [IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
} elseif (Test-Path -LiteralPath $envFile) {
  Remove-Item -LiteralPath $envFile -Force
}

if ($NoStart) {
  Write-Host 'Installed, not turned on yet.'
} else {
  Register-HelperTask
}
exit 0
