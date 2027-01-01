# CI only (ci.yml, windows-helper): a real install from this checkout into a folder with spaces, the timer, one real
# tick, and uninstall. A small local server stands in for Clip Factory, so nothing real is contacted and there is no
# sign-in: the tick must end asking for one. It removes the helper's task, so it refuses to run outside CI.
$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true') { throw 'smoke.ps1 only runs in CI.' }
. (Join-Path $PSScriptRoot 'lib.ps1')

function Assert([bool]$Ok, [string]$What) {
  if (-not $Ok) { throw "FAIL: $What" }
  Write-Host "ok: $What"
}
function Get-Ticks {
  $code = Join-Path $base 'app\src\cli.js'
  return @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($code, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
}
function Wait-Until([scriptblock]$Check, [int]$Seconds) {
  $until = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $until) {
    if (& $Check) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}
function Invoke-Script([string]$File, [string[]]$Arguments) {
  Invoke-Native 'powershell.exe' (@('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $File) + $Arguments)
}

$root = Join-Path $env:RUNNER_TEMP 'tt smoke'
$env:CF_TT_BASE = Join-Path $root 'Clip Factory TikTok'
$env:CF_TT_SOURCE = Split-Path -Parent $PSScriptRoot
$env:CF_TT_NO_SETUP = '1'
$base = Get-HelperBase
New-Item -ItemType Directory -Force -Path $root | Out-Null

# The stand-in: config.json answers late, so a tick is still running when the task is started a second time.
$port = 8765
$env:CF_TT_APP_URL = "http://127.0.0.1:$port"
$server = Join-Path $root 'server.js'
@'
const http = require("node:http");
const url = "http://127.0.0.1:8765";
http.createServer((req, res) => {
  if (req.url !== "/config.json") { res.writeHead(404); return res.end(); }
  setTimeout(() => res.end(JSON.stringify({ region: "eu-north-1", userPoolClientId: "ci", apiUrl: url + "/api" })), 20000);
}).listen(8765, "127.0.0.1");
'@ | Set-Content -LiteralPath $server -Encoding ASCII
$fake = Start-Process -FilePath 'node.exe' -ArgumentList ('"' + $server + '"') -PassThru -WindowStyle Hidden

$install = Join-Path $PSScriptRoot 'Install TikTok on my PC.cmd'
$installed = Join-Path $base 'app\windows\install.ps1'
$uninstall = Join-Path $base 'app\windows\uninstall.ps1'
try {
  # An empty line in, so a "press any key" after a failure can never hang the job.
  '' | & $install
  Assert ($LASTEXITCODE -eq 0) 'the installer finished'
  Assert (Test-Path -LiteralPath (Join-Path $base 'node\node.exe')) 'its own Node is there'
  Assert (Test-Path -LiteralPath (Join-Path $base 'app\node_modules\playwright-core')) 'the dependency is installed'
  Assert (Test-Path -LiteralPath (Join-Path $base 'member')) 'the member marker is there'
  Assert (-not (Get-HelperTask)) 'no timer before setup'

  Invoke-Script $installed @('-StartOnly')
  $task = Get-HelperTask
  Assert ([bool]$task) 'the task is registered'
  Assert ([string]$task.Settings.MultipleInstances -eq 'IgnoreNew') 'a run that is still going is not started again'
  Assert ([string]$task.Principal.RunLevel -eq 'Limited') 'no admin rights'
  Assert ([string]$task.Principal.LogonType -eq 'Interactive') 'only while signed in'
  Assert ($task.Actions[0].Execute -like '*conhost.exe' -and $task.Actions[0].Arguments -like '--headless *') 'no console window'
  Assert (-not $task.Settings.StopIfGoingOnBatteries -and -not $task.Settings.DisallowStartIfOnBatteries) 'runs on battery'

  if (-not (Wait-Until { @(Get-Ticks).Count -ge 1 } 30)) {
    # A runner with nobody signed in cannot run an Interactive task. Only this test then runs it without a session.
    Write-Host '::warning::The Interactive task did not start on this runner; trying it as S4U.'
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    Set-ScheduledTask -TaskName $TaskName -Principal (New-ScheduledTaskPrincipal -UserId $user -LogonType S4U) | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    Assert (Wait-Until { @(Get-Ticks).Count -ge 1 } 30) 'the task started the helper'
  }
  Start-ScheduledTask -TaskName $TaskName
  Start-Sleep -Seconds 3
  Assert (@(Get-Ticks).Count -eq 1) 'it is not running twice'

  $log = Join-Path $base 'helper.log'
  Assert (Wait-Until { (Test-Path -LiteralPath $log) -and (Select-String -LiteralPath $log -SimpleMatch 'event.signin' -Quiet) } 90) 'one tick ran and asked for a sign-in'
  Assert (-not (Select-String -LiteralPath $log -SimpleMatch 'cli.error' -Quiet)) 'without an error'

  # An update: the timer stays off until setup works again.
  '' | & $install
  Assert ($LASTEXITCODE -eq 0) 'a second run (update) finished'
  Assert ([string](Get-HelperTask).State -eq 'Disabled') 'the timer is off until setup works'
  Invoke-Script $installed @('-StartOnly')

  Invoke-Script $uninstall @()
  Assert (-not (Get-HelperTask)) 'uninstall removed the task'
  Assert (Test-Path -LiteralPath (Join-Path $base 'state.json')) 'and kept the state'
  Invoke-Script $uninstall @('-All')
  Assert (-not (Test-Path -LiteralPath $base)) 'uninstall -All removed the folder'
} finally {
  $log = Join-Path $base 'helper.log'
  if (Test-Path -LiteralPath $log) { Write-Host '--- helper.log'; Get-Content -LiteralPath $log }
  if (Get-HelperTask) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Stop-Process -Id $fake.Id -Force -ErrorAction SilentlyContinue
}
Write-Host 'ok: the Windows install smoke test passed'
