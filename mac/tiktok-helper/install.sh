#!/bin/bash
# Installs (or updates) Clip Factory's TikTok helper on this Mac. Copies the helper out of the repo, installs its one
# dependency, and loads the launchd job. Safe to run again: the Chrome profile, state and settings are kept.
#   ./install.sh            install or update, and start the job
#   ./install.sh --no-start install or update only (the job is not loaded)
#   ./install.sh --start-only  load the job only (after a setup that worked)
# 1.4.0 (§110): CF_TT_NODE names the Node to use (the person's installer brings its own, so no brew and no Node
# needed), and CF_TT_MEMBER=1 marks a person's own Mac (their clips stay in the helper's own folder, not Downloads).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
base="${CF_TT_BASE:-$HOME/Library/Application Support/Clip Factory TikTok}"
app="$base/app"
plist="$HOME/Library/LaunchAgents/com.clipfactory.tiktok-helper.plist"
node="${CF_TT_NODE:-$(command -v node || true)}"
[ -n "$node" ] || { echo "Node is missing (brew install node)." >&2; exit 1; }
PATH="$(dirname "$node"):$PATH"

if [ "${1:-}" = "--start-only" ]; then
  launchctl bootout "gui/$(id -u)/com.clipfactory.tiktok-helper" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$plist"
  echo "Clip Factory TikTok helper is running (every minute). Log: $base/helper.log"
  exit 0
fi

mkdir -p "$app"
if [ "${CF_TT_MEMBER:-}" = "1" ]; then
  mkdir -p "$base/videos"
  : > "$base/member"
fi
rsync -a --delete --exclude node_modules --exclude test "$here/" "$app/"
(cd "$app" && npm ci --omit=dev --no-audit --no-fund --silent)

sed -e "s#@NODE@#$node#g" -e "s#@APP@#$app#g" -e "s#@BASE@#$base#g" \
  "$here/launchd/com.clipfactory.tiktok-helper.plist" > "$plist"

launchctl bootout "gui/$(id -u)/com.clipfactory.tiktok-helper" 2>/dev/null || true
if [ "${1:-}" != "--no-start" ]; then
  launchctl bootstrap "gui/$(id -u)" "$plist"
  echo "Clip Factory TikTok helper is running (every minute). Log: $base/helper.log"
else
  echo "Installed, not started. Start it: launchctl bootstrap gui/$(id -u) \"$plist\""
fi
