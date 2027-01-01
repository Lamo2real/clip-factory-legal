#!/bin/bash
# Builds web/public/helper/Clip-Factory-TikTok-Helper.zip: the one file a person downloads in Settings › TikTok on
# your Mac (docs/CONTRACTS.md §110). It holds mac/tiktok-helper/install-for-me.command, kept executable (a zip keeps
# the permission; a plain download would not), under the name they double-click. It lives in web/public/helper, not in
# downloads/: the web upload never touches downloads/ (the desktop installers' prefix). Run it after changing that script;
# scripts/test-tiktok-installer.sh checks the zip still matches.
# Clip-Factory-TikTok-Helper-Windows.zip is the same for a Windows PC: only the .cmd, with CRLF line ends. The .cmd
# fetches install-for-me.ps1 from main, so an old download never installs with old steps, and it still works when it is
# double-clicked inside the zip (Windows then takes out that one file only). Run this after changing the .cmd.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/web/public/helper/Clip-Factory-TikTok-Helper.zip"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$root/mac/tiktok-helper/install-for-me.command" "$work/Install TikTok on my Mac.command"
chmod 755 "$work/Install TikTok on my Mac.command"
mkdir -p "$(dirname "$out")"
rm -f "$out"
# -X: no extra file attributes, so the same input always gives the same bytes.
(cd "$work" && TZ=UTC touch -t 202601010000 "Install TikTok on my Mac.command" && zip -X -q "$out" "Install TikTok on my Mac.command")
echo "Built $out"

win_out="$root/web/public/helper/Clip-Factory-TikTok-Helper-Windows.zip"
win_name="Install TikTok on my PC.cmd"
# Made CRLF here, whatever line ends the checkout has.
awk '{ sub(/\r$/, ""); printf "%s\r\n", $0 }' "$root/mac/tiktok-helper/windows/$win_name" > "$work/$win_name"
rm -f "$win_out"
(cd "$work" && chmod 644 "$win_name" && TZ=UTC touch -t 202601010000 "$win_name" && zip -X -q "$win_out" "$win_name")
echo "Built $win_out"
