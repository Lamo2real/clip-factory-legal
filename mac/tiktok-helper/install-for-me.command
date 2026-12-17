#!/bin/bash
# Clip Factory: TikTok on your Mac. Double-click this file (Settings › TikTok on your Mac has the download).
# It brings everything it needs, checks it, installs the helper, opens one window for you to log in to TikTok, and
# turns the helper on. Nothing is installed outside your own folders; undo it with uninstall.sh in the helper's folder.
#   CF_TT_DRY=1 ./install-for-me.command   says what it would do and changes nothing
set -euo pipefail

REPO="${CF_TT_REPO:-Lamo2real/clip-factory-legal}"
NODE_VERSION="22.12.0"
BASE="${CF_TT_BASE:-$HOME/Library/Application Support/Clip Factory TikTok}"
DRY="${CF_TT_DRY:-}"

say() { printf '\n%s\n' "$*"; }
stop() { say "$*"; [ -n "$DRY" ] || read -r -p "Press Return to close this window. " _ || true; exit 1; }
do_it() { if [ -n "$DRY" ]; then echo "would: $*"; else "$@"; fi; }

say "Clip Factory: TikTok on your Mac"
[ "$(uname -s)" = "Darwin" ] || stop "This is for a Mac. Windows and phones cannot post TikTok yet."
case "$(uname -m)" in
  arm64) arch="arm64" ;;
  x86_64) arch="x64" ;;
  *) stop "This Mac is not one the helper knows yet." ;;
esac
if [ ! -d "/Applications/Google Chrome.app" ] && [ -z "$DRY" ]; then
  open "https://www.google.com/chrome/" || true
  stop "Google Chrome is needed (the helper uses its own private copy of it to post). Install it, then open this file again."
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

say "1 of 4: getting the helper"
do_it curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/main" -o "$work/src.tgz"
if [ -z "$DRY" ]; then
  tar -xzf "$work/src.tgz" -C "$work" '*/mac/tiktok-helper'
  helper="$(find "$work" -type d -path '*/mac/tiktok-helper' | head -1)"
  [ -f "$helper/install.sh" ] || stop "Could not get the helper. Check your internet and open this file again."
fi

say "2 of 4: getting Node (the helper's engine, kept in its own folder)"
node_dir="$BASE/node"
if [ ! -x "$node_dir/bin/node" ]; then
  name="node-v$NODE_VERSION-darwin-$arch"
  do_it curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$name.tar.gz" -o "$work/node.tgz"
  do_it curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" -o "$work/sums.txt"
  if [ -z "$DRY" ]; then
    want="$(grep " $name.tar.gz\$" "$work/sums.txt" | awk '{print $1}')"
    have="$(shasum -a 256 "$work/node.tgz" | awk '{print $1}')"
    [ -n "$want" ] && [ "$want" = "$have" ] || stop "The Node download did not check out. Open this file again in a minute."
    mkdir -p "$node_dir"
    tar -xzf "$work/node.tgz" -C "$node_dir" --strip-components=1
  fi
fi

say "3 of 4: installing"
if [ -n "$DRY" ]; then
  echo "would: CF_TT_NODE=$node_dir/bin/node CF_TT_MEMBER=1 install.sh --no-start"
else
  CF_TT_NODE="$node_dir/bin/node" CF_TT_MEMBER=1 bash "$helper/install.sh" --no-start
fi

say "4 of 4: log in to TikTok"
echo "A Chrome window opens. In it: log in to TikTok (scan the code with the TikTok app on your phone),"
echo "then sign in to Clip Factory in the second tab. The window closes by itself."
if [ -n "$DRY" ]; then
  echo "would: node cli.js setup, then install.sh --start-only"
elif "$node_dir/bin/node" "$BASE/app/src/cli.js" setup; then
  bash "$helper/install.sh" --start-only
  say "Done. Your Mac checks in within a minute. You can close this window."
else
  stop "That did not finish. Open this file again to try once more. Nothing is posted until it does."
fi
[ -n "$DRY" ] || sleep 3
