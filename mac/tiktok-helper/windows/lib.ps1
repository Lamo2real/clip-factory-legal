# Shared by install.ps1 and uninstall.ps1 (Windows PowerShell 5.1). Keep this file ASCII.
$TaskName = 'Clip Factory TikTok helper'

function Get-HelperBase {
  $folder = $env:CF_TT_BASE
  if (-not $folder) { $folder = Join-Path $env:LOCALAPPDATA 'Clip Factory TikTok' }
  return [IO.Path]::GetFullPath($folder).TrimEnd('\')
}

# Runs a program and stops when it fails. Its own warnings on stderr are not failures.
function Invoke-Native {
  param([string]$File, [string[]]$Arguments)
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $File @Arguments } finally { $ErrorActionPreference = $old }
  if ($LASTEXITCODE -ne 0) { throw "$(Split-Path -Leaf $File) did not finish (code $LASTEXITCODE)." }
}

function Get-HelperTask {
  return Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

# Is a helper run (a tick, a setup window, a check) going on now?
function Test-HelperBusy {
  param([string]$Base)
  $pidFile = Join-Path $Base 'run.lock\pid'
  if (Test-Path -LiteralPath $pidFile) {
    $lockPid = 0
    $text = Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ([int]::TryParse([string]$text, [ref]$lockPid) -and $lockPid -gt 0) {
      $owner = Get-Process -Id $lockPid -ErrorAction SilentlyContinue
      if ($owner -and $owner.ProcessName -eq 'node') { return $true }
    }
  }
  $code = Join-Path $Base 'app\src\cli.js'
  $running = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($code, [StringComparison]::OrdinalIgnoreCase) -ge 0 }
  return [bool]$running
}

# No new runs from now, then wait for the one going on. It is never killed: it may be in the middle of a post.
function Stop-HelperTimer {
  param([string]$Base)
  $task = Get-HelperTask
  if ($task) { Disable-ScheduledTask -TaskName $TaskName | Out-Null }
  $until = (Get-Date).AddMinutes(60)
  $told = $false
  while (Test-HelperBusy -Base $Base) {
    if (-not $told) { Write-Host 'The helper is posting right now. Waiting for it to finish...'; $told = $true }
    if ((Get-Date) -gt $until) {
      if ($task) { Enable-ScheduledTask -TaskName $TaskName | Out-Null }
      throw 'The helper is still busy. Nothing was changed. Try again in a little while.'
    }
    Start-Sleep -Seconds 3
  }
}
