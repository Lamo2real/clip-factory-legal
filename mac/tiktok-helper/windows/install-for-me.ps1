# Clip Factory: TikTok on your PC. "Install TikTok on my PC.cmd" runs this. It brings everything it needs, checks it,
# installs the helper, opens one window for you to log in to TikTok, and turns the helper on. No admin; everything
# stays in your own folders; undo it with windows\uninstall.ps1 in the helper's app folder. Safe to run again.
#   CF_TT_DRY=1          say what it would do and change nothing
#   CF_TT_SOURCE=folder  install from a copy of the project instead of downloading it
#   CF_TT_NO_SETUP=1     (tests) no log-in window, and the timer is not turned on
# Windows PowerShell 5.1. Keep this file ASCII.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repo = $env:CF_TT_REPO
if (-not $repo) { $repo = 'Lamo2real/clip-factory-legal' }
$nodeVersion = '22.12.0'
$base = $env:CF_TT_BASE
if (-not $base) { $base = Join-Path $env:LOCALAPPDATA 'Clip Factory TikTok' }
$base = [IO.Path]::GetFullPath($base).TrimEnd('\')
$dry = [bool]$env:CF_TT_DRY
$work = $null
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'

function Say([string]$Text) { Write-Host ''; Write-Host $Text }
function Get-File([string]$Url, [string]$OutFile) {
  Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $OutFile
}
function Invoke-Tar([string[]]$Arguments) {
  & $tar @Arguments
  if ($LASTEXITCODE -ne 0) { throw 'Unpacking a download did not work.' }
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Say 'Clip Factory: TikTok on your PC'

  if ([Environment]::OSVersion.Version.Build -lt 17763) { throw 'This PC is too old. The helper needs Windows 10 (2018) or newer.' }
  $cpu = $env:PROCESSOR_ARCHITEW6432
  if (-not $cpu) { $cpu = $env:PROCESSOR_ARCHITECTURE }
  if ($cpu -eq 'AMD64') { $arch = 'x64' }
  elseif ($cpu -eq 'ARM64') { $arch = 'arm64' }
  else { throw 'This PC is not one the helper knows yet.' }

  $chromes = @($env:CF_TT_CHROME)
  foreach ($root in $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) {
    if ($root) { $chromes += Join-Path $root 'Google\Chrome\Application\chrome.exe' }
  }
  if (-not $dry -and -not ($chromes | Where-Object { $_ -and (Test-Path -LiteralPath $_) })) {
    try { Start-Process 'https://www.google.com/chrome/' } catch { Write-Host 'Get it at google.com/chrome' }
    throw 'Google Chrome is needed (the helper uses its own private copy of it to post). Install it, then open this file again.'
  }

  if (-not $dry) {
    $work = Join-Path $env:TEMP ('cf-tiktok-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
  }

  Say '1 of 4: getting the helper'
  $helper = $null
  if ($env:CF_TT_SOURCE) {
    foreach ($folder in $env:CF_TT_SOURCE, (Join-Path $env:CF_TT_SOURCE 'mac\tiktok-helper')) {
      if (Test-Path -LiteralPath (Join-Path $folder 'windows\install.ps1')) { $helper = (Resolve-Path -LiteralPath $folder).ProviderPath; break }
    }
    if (-not $helper) { throw 'CF_TT_SOURCE holds no helper.' }
  } elseif ($dry) {
    Write-Host "would: download $repo (main)"
  } else {
    $archive = Join-Path $work 'src.tgz'
    Get-File "https://codeload.github.com/$repo/tar.gz/refs/heads/main" $archive
    Invoke-Tar @('-xzf', $archive, '-C', $work, '*/mac/tiktok-helper')
    $helper = Get-ChildItem -LiteralPath $work -Directory |
      ForEach-Object { Join-Path $_.FullName 'mac\tiktok-helper' } |
      Where-Object { Test-Path -LiteralPath (Join-Path $_ 'windows\install.ps1') } |
      Select-Object -First 1
    if (-not $helper) { throw 'Could not get the helper. Check your internet and open this file again.' }
  }

  Say '2 of 4: getting Node (the helper''s engine, kept in its own folder)'
  $nodeDir = Join-Path $base 'node'
  $node = Join-Path $nodeDir 'node.exe'
  if (-not ((Test-Path -LiteralPath $node) -and (Test-Path -LiteralPath (Join-Path $nodeDir 'npm.cmd')))) {
    $name = "node-v$nodeVersion-win-$arch"
    if ($dry) {
      Write-Host "would: download $name.zip from nodejs.org, check it, unpack it to $nodeDir"
    } else {
      $zip = Join-Path $work "$name.zip"
      $sums = Join-Path $work 'sums.txt'
      Get-File "https://nodejs.org/dist/v$nodeVersion/$name.zip" $zip
      Get-File "https://nodejs.org/dist/v$nodeVersion/SHASUMS256.txt" $sums
      $want = Get-Content -LiteralPath $sums |
        Where-Object { $_.EndsWith("  $name.zip") } |
        ForEach-Object { ($_ -split '\s+')[0] } |
        Select-Object -First 1
      $have = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
      if (-not $want -or $want -ne $have) { throw 'The Node download did not check out. Open this file again in a minute.' }
      # Unpacked beside its final place and then renamed, so half a Node is never taken for a whole one.
      $fresh = Join-Path $base 'node.new'
      if (Test-Path -LiteralPath $fresh) { Remove-Item -LiteralPath $fresh -Recurse -Force }
      New-Item -ItemType Directory -Force -Path $fresh | Out-Null
      Invoke-Tar @('-xf', $zip, '-C', $fresh, '--strip-components=1')
      if (Test-Path -LiteralPath $nodeDir) { Remove-Item -LiteralPath $nodeDir -Recurse -Force }
      Rename-Item -LiteralPath $fresh -NewName 'node'
    }
  }

  Say '3 of 4: installing'
  if ($dry) {
    Write-Host 'would: windows\install.ps1 -NoStart'
  } else {
    $env:CF_TT_NODE = $node
    $env:CF_TT_MEMBER = '1'
    & (Join-Path $helper 'windows\install.ps1') -NoStart
    if ($LASTEXITCODE -ne 0) { throw 'Installing did not work.' }
  }

  Say '4 of 4: log in to TikTok'
  Write-Host 'A Chrome window opens. In it: log in to TikTok (scan the code with the TikTok app on your phone),'
  Write-Host 'then sign in to Clip Factory in the second tab. The window closes by itself.'
  if ($dry) {
    Write-Host 'would: node cli.js setup, then windows\install.ps1 -StartOnly'
  } elseif ($env:CF_TT_NO_SETUP) {
    Write-Host 'Skipped (CF_TT_NO_SETUP). The helper is not turned on.'
  } else {
    $ErrorActionPreference = 'Continue'
    & $node (Join-Path $base 'app\src\cli.js') setup
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { throw 'Logging in did not finish. Nothing is posted until it does.' }
    & (Join-Path $helper 'windows\install.ps1') -StartOnly
    if ($LASTEXITCODE -ne 0) { throw 'Turning the helper on did not work.' }
    Say 'Done. Your PC checks in within a minute. Keep it on, awake and signed in. You can close this window.'
  }
  $result = 0
} catch {
  Say $_.Exception.Message
  $result = 1
} finally {
  if ($work -and (Test-Path -LiteralPath $work)) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
}
exit $result
