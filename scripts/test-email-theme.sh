#!/usr/bin/env bash
# The emails' colours (api/src/clipfactory_api/mail/theme.py) must match the web app's tokens. Fails when the file is stale,
# and checks the generator itself on a throwaway tokens file (it must read hex and rgb() values and fail when one is missing).
# Run: bash scripts/test-email-theme.sh   (ci.yml runs every scripts/test-*.sh)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
gen="${root}/scripts/gen-email-theme.py"
fail=0

if python3 "$gen" --check; then
  echo "ok: theme.py is up to date"
else
  echo "FAIL: theme.py is stale"
  fail=1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "${work}/scripts" "${work}/web/src/styles" "${work}/api/src/clipfactory_api/mail"
cp "$gen" "${work}/scripts/"
cat >"${work}/web/src/styles/tokens.css" <<'CSS'
:root {
  --green: #102030;
  --green-deep: #000000;
  --bone: #ffffff;
  --cta-top: rgb(10 20 30 / 0.97);
}
CSS
python3 "${work}/scripts/gen-email-theme.py"
out="${work}/api/src/clipfactory_api/mail/theme.py"
for want in 'BG = "#000000"' 'CARD = "#102030"' 'INK = "#FFFFFF"' 'ACCENT = "#0A141E"'; do
  if grep -qF "$want" "$out"; then echo "ok: $want"; else echo "FAIL: missing $want"; fail=1; fi
done
sed -i.bak '/--bone/d' "${work}/web/src/styles/tokens.css"
if python3 "${work}/scripts/gen-email-theme.py" 2>/dev/null; then
  echo "FAIL: a missing token must stop the generator"
  fail=1
else
  echo "ok: a missing token stops the generator"
fi
exit "$fail"
