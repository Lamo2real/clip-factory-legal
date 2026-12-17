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
