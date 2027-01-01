# Turns Clip Factory's TikTok helper off on this PC and removes its timer. The Windows twin of uninstall.sh.
#   uninstall.ps1        remove the timer. Keeps the Chrome profiles (the TikTok logins), state, settings and sign-ins,
#                        so install.ps1 brings it back as it was
#   uninstall.ps1 -All   also delete the whole helper folder: profiles, state, settings, sign-ins and the saved login
# Keep this file ASCII (Windows PowerShell 5.1).
param([switch]$All)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

$base = Get-HelperBase
Stop-HelperTimer -Base $base
if (Get-HelperTask) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }

if (-not $All) {
  Write-Host "Stopped. The TikTok logins and settings are kept in $base."
  exit 0
}
if (-not (Test-Path -LiteralPath $base)) { Write-Host 'Nothing to remove.'; exit 0 }
# Only ever the helper's own folder, whatever CF_TT_BASE says.
$ours = @('member', 'state.json', 'app\src\cli.js') | Where-Object { Test-Path -LiteralPath (Join-Path $base $_) }
if (-not $ours) { throw "$base does not look like the helper's folder, so nothing was deleted." }
# Only the helper's own Chrome (its profiles are in this folder), never your everyday Chrome.
$marker = Join-Path $base 'chrome'
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($marker, [StringComparison]::OrdinalIgnoreCase) -ge 0 } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
Set-Location -LiteralPath $env:TEMP
Remove-Item -LiteralPath $base -Recurse -Force
Write-Host 'Removed the helper, its Chrome profiles, its state, its sign-in and the saved TikTok login.'
exit 0
