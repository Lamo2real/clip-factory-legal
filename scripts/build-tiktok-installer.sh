#!/bin/bash
# Builds web/public/helper/Clip-Factory-TikTok-Helper.zip: the one file a person downloads in Settings › TikTok on
# your Mac (docs/CONTRACTS.md §110). It holds mac/tiktok-helper/install-for-me.command, kept executable (a zip keeps
# the permission; a plain download would not), under the name they double-click. It lives in web/public/helper, not in
# downloads/: the web upload never touches downloads/ (the desktop installers' prefix). Run it after changing that script;
# scripts/test-tiktok-installer.sh checks the zip still matches.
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
