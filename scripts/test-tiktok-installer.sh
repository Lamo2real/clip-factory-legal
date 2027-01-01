#!/bin/bash
# The download in Settings › TikTok on your Mac must be the installer in the repo, and executable.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
zip="$root/web/public/helper/Clip-Factory-TikTok-Helper.zip"
[ -f "$zip" ] || { echo "FAIL: $zip is missing (run scripts/build-tiktok-installer.sh)"; exit 1; }
inside="$(unzip -p "$zip" "Install TikTok on my Mac.command")"
[ "$inside" = "$(cat "$root/mac/tiktok-helper/install-for-me.command")" ] || { echo "FAIL: the zip is out of date (run scripts/build-tiktok-installer.sh)"; exit 1; }
unzip -Z "$zip" | grep -q "^-rwx" || { echo "FAIL: the installer in the zip is not executable"; exit 1; }
bash -n "$root/mac/tiktok-helper/install-for-me.command" || { echo "FAIL: installer has a syntax error"; exit 1; }
bash -n "$root/mac/tiktok-helper/install.sh" || { echo "FAIL: install.sh has a syntax error"; exit 1; }
echo "ok: the TikTok installer download matches the repo"

win="$root/mac/tiktok-helper/windows"
win_zip="$root/web/public/helper/Clip-Factory-TikTok-Helper-Windows.zip"
cmd_name="Install TikTok on my PC.cmd"
[ -f "$win_zip" ] || { echo "FAIL: $win_zip is missing (run scripts/build-tiktok-installer.sh)"; exit 1; }
[ "$(unzip -Z1 "$win_zip")" = "$cmd_name" ] || { echo "FAIL: the Windows zip must hold only $cmd_name"; exit 1; }
[ "$(unzip -p "$win_zip" "$cmd_name" | tr -d '\r')" = "$(tr -d '\r' < "$win/$cmd_name")" ] || { echo "FAIL: the Windows zip is out of date (run scripts/build-tiktok-installer.sh)"; exit 1; }
unzip -p "$win_zip" "$cmd_name" | awk '!/\r$/ { bad = 1 } END { exit bad || NR == 0 }' || { echo "FAIL: the .cmd in the zip needs CRLF line ends"; exit 1; }
for file in "$win/$cmd_name" "$win"/*.ps1; do
  # Windows PowerShell 5.1 reads a file without a byte mark in the PC's own code page: plain ASCII only.
  if LC_ALL=C tr -d '\11\12\15\40-\176' < "$file" | grep -q .; then echo "FAIL: $file is not plain ASCII"; exit 1; fi
  if grep -q "Set-ExecutionPolicy" "$file"; then echo "FAIL: $file changes the PC's script rules"; exit 1; fi
done
for file in install-for-me.ps1 install.ps1 uninstall.ps1 lib.ps1; do
  [ -f "$win/$file" ] || { echo "FAIL: windows/$file is missing"; exit 1; }
done
grep -q -- "-ExecutionPolicy Bypass -File" "$win/$cmd_name" || { echo "FAIL: the .cmd must start the installer with Bypass for that one run"; exit 1; }
grep -q "mac/tiktok-helper/windows/install-for-me.ps1" "$win/$cmd_name" || { echo "FAIL: the .cmd fetches the wrong installer"; exit 1; }
echo "ok: the Windows TikTok installer download matches the repo"
