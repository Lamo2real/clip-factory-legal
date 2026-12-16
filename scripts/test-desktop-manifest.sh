#!/usr/bin/env bash
# Unit test for the desktop downloads in .github/workflows/desktop.yml (docs/CONTRACTS.md §12.1, §12.6): the Mac,
# Windows and Linux targets desktop-plan builds, and the downloads/manifest.json and downloads/latest.json that
# desktop-manifest writes. Runs desktop-manifest's step with a fake `aws` first on PATH that answers from a folder
# standing in for the web bucket, and checks the manifest shape the Get the app card reads (web/src/lib/device.ts
# parseManifest): {version, files: {mac?, windows?, linux?: {path, size}}}, a file only when it is in the bucket (never a
# dead link), and latest.json naming only the targets that have the newest version. Never calls AWS; writes only to a
# temporary folder.
# Run: bash scripts/test-desktop-manifest.sh   (ci.yml runs it on every push)
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
workflow="${DESKTOP_YML:-${root}/.github/workflows/desktop.yml}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
ok() { passed=$((passed + 1)); echo "ok   - $1"; }
not_ok() { failed=$((failed + 1)); echo "FAIL - $1" >&2; }

# --- 1. The targets desktop-plan builds -------------------------------------------------------------------------
# The JSON between "targets='[" and "]'" in desktop-plan's plan step.
awk "/^          targets='\\[\$/ { on = 1; print \"[\"; next } on && /^          \\]'\$/ { print \"]\"; exit } on { print }" \
  "$workflow" >"${work}/targets.json"
if ! jq -e 'type == "array" and length > 0' "${work}/targets.json" >/dev/null 2>&1; then
  not_ok "desktop-plan's targets are a JSON list"
  echo "${passed} passed, ${failed} failed"
  exit 1
fi
ok "desktop-plan's targets are a JSON list"

fields='["target","os","rust_targets","args","bundle","update","update_name","update_type","platforms","key","content_type"]'
if jq -e --argjson f "$fields" 'all(.[]; (keys | sort) == ($f | sort) and all(.[]; type == "string"))' \
  "${work}/targets.json" >/dev/null; then
  ok "every target has the same fields, all strings"
else
  not_ok "every target must have exactly ${fields}"
fi

if [ "$(jq -c '[.[].target]' "${work}/targets.json")" = '["mac","windows","linux"]' ]; then
  ok "the targets are mac, windows and linux"
else
  not_ok "the targets must be mac, windows and linux, found $(jq -c '[.[].target]' "${work}/targets.json")"
fi

# The web app only follows same-site paths under /downloads/ (device.ts parseManifest).
if jq -e 'all(.[]; ("/" + .key) | test("^/downloads/[A-Za-z0-9_.-]+$"))' "${work}/targets.json" >/dev/null; then
  ok "every installer key is a path the Get the app card accepts"
else
  not_ok "an installer key is not under downloads/ with a plain file name"
fi

# Mac and Windows stay exactly as they were.
mac_win='[{"target":"mac","os":"macos-latest","rust_targets":"aarch64-apple-darwin,x86_64-apple-darwin","args":"--target universal-apple-darwin --bundles app,dmg","bundle":"src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg","update":"src-tauri/target/universal-apple-darwin/release/bundle/macos/*.app.tar.gz","update_name":"Clip-Factory.app.tar.gz","update_type":"application/gzip","platforms":"darwin-universal darwin-aarch64 darwin-x86_64","key":"downloads/Clip-Factory.dmg","content_type":"application/x-apple-diskimage"},{"target":"windows","os":"windows-latest","rust_targets":"","args":"--bundles nsis","bundle":"src-tauri/target/release/bundle/nsis/*-setup.exe","update":"src-tauri/target/release/bundle/nsis/*-setup.exe","update_name":"Clip-Factory-Setup.exe","update_type":"application/vnd.microsoft.portable-executable","platforms":"windows-x86_64","key":"downloads/Clip-Factory-Setup.exe","content_type":"application/vnd.microsoft.portable-executable"}]'
if [ "$(jq -cS '.[0:2]' "${work}/targets.json")" = "$(jq -cS . <<<"$mac_win")" ]; then
  ok "the Mac and Windows builds are unchanged"
else
  not_ok "the Mac or Windows build changed"
fi

if jq -e '.[] | select(.target == "linux")
    | (.os | startswith("ubuntu-")) and (.args == "--bundles appimage")
      and (.bundle | endswith(".AppImage")) and (.update == .bundle)
      and .key == "downloads/Clip-Factory.AppImage" and .platforms == "linux-x86_64"' \
  "${work}/targets.json" >/dev/null; then
  ok "linux builds an AppImage on Ubuntu, served as downloads/Clip-Factory.AppImage (update: linux-x86_64)"
else
  not_ok "the linux target must build --bundles appimage on Ubuntu to downloads/Clip-Factory.AppImage"
fi

# desktop-plan checks every target, not a fixed count.
if grep -q 'for i in 0 1; do' "$workflow"; then
  not_ok "desktop-plan only checks the first two targets"
else
  ok "desktop-plan checks every target"
fi

# The Linux build installs the web view libraries, and only on Linux.
if awk '/^  desktop:$/ { on = 1; next } on && /^  [a-z-]+:$/ { exit } on { print }' "$workflow" \
  | grep -A3 "Linux build dependencies" | grep -q "if: runner.os == 'Linux'"; then
  ok "the desktop build installs Tauri's Linux libraries on Linux only"
else
  not_ok "the desktop build must install Tauri's Linux libraries (if: runner.os == 'Linux')"
fi

# --- 2. desktop-manifest against a fake bucket --------------------------------------------------------------------
# The step's script: the lines under its "run: |", without their 10 spaces of indentation.
awk '/- name: rewrite downloads\/manifest.json and refresh CloudFront$/ { step = 1; next }
  step && /^        run: \|$/ { on = 1; next } on && /^          / { print substr($0, 11); next } on && /^$/ { print ""; next }
  on { exit }' "$workflow" >"${work}/manifest.sh"
[ -s "${work}/manifest.sh" ] || { not_ok "desktop-manifest's rewrite step was not found"; exit 1; }

# Every installer and pointer desktop-plan builds is in manifest_inputs (both jobs carry the same function).
for key in $(jq -r '.[] | .key, "downloads/updates/\(.target).json"' "${work}/targets.json"); do
  if [ "$(grep -c "${key//./\\.}" <<<"$(awk '/manifest_inputs\(\) \{/,/^ *\}$/' "$workflow")")" -ge 2 ]; then
    ok "manifest_inputs in desktop-plan and desktop-manifest covers ${key}"
  else
    not_ok "manifest_inputs must list ${key} in both desktop-plan and desktop-manifest"
  fi
done

mkdir -p "${work}/bin"
cat >"${work}/bin/aws" <<'FAKE'
#!/usr/bin/env bash
# A fake aws: the web bucket is the folder $BUCKET_DIR, one file per key.
printf '%s\n' "$*" >>"$AWS_CALLS"
arg() { local want="$1"; shift; while [ "$#" -gt 1 ]; do [ "$1" = "$want" ] && { printf '%s' "$2"; return; }; shift; done; }
case "$1 $2" in
  "s3api head-object")
    file="${BUCKET_DIR}/$(arg --key "$@")"
    [ -f "$file" ] || { echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2; exit 254; }
    case "$(arg --query "$@")" in
      ContentLength) wc -c <"$file" | tr -d ' ' ;;
      ETag) printf '"%s"\n' "$(cksum <"$file" | cut -d' ' -f1)" ;;
      # S3 metadata lives beside the bucket, in $META_DIR (one JSON file per key), so it never changes an ETag.
      Metadata) cat "${META_DIR:-/nonexistent}/$(arg --key "$@")" 2>/dev/null || echo '{}' ;;
      Metadata.inputs) jq -r '.inputs // "None"' "${META_DIR:-/nonexistent}/$(arg --key "$@")" 2>/dev/null || echo None ;;
      "") echo '{}' ;;
      *) echo "fake aws: unexpected query: $*" >&2; exit 2 ;;
    esac ;;
  "s3 cp")
    if [ "$3" = "-" ]; then
      key="${4#s3://*/}"; mkdir -p "$(dirname "${BUCKET_DIR}/${key}")"; cat >"${BUCKET_DIR}/${key}"
    else
      key="${3#s3://*/}"; [ -f "${BUCKET_DIR}/${key}" ] || exit 1; cat "${BUCKET_DIR}/${key}"
    fi ;;
  "cloudfront create-invalidation") echo "I-FAKE" ;;
  *) echo "fake aws: unexpected call: $*" >&2; exit 2 ;;
esac
FAKE
chmod +x "${work}/bin/aws"

# run_manifest <case>: runs the step against ${work}/<case>/bucket from the repository root.
run_manifest() {
  local dir="${work}/$1"
  : >"${dir}/calls"
  (cd "$root" && PATH="${work}/bin:${PATH}" BUCKET_DIR="${dir}/bucket" AWS_CALLS="${dir}/calls" \
    WEB_BUCKET=web DISTRIBUTION_ID=E123 GITHUB_STEP_SUMMARY="${dir}/summary" \
    bash -euo pipefail "${work}/manifest.sh") >"${dir}/out" 2>&1
}
pointer() { # pointer <case> <target> <version> <platforms...>
  local dir="${work}/$1/bucket/downloads/updates" target="$2" version="$3"; shift 3
  mkdir -p "$dir"
  jq -n --arg v "$version" --arg t "$target" --arg p "$*" \
    '{version: $v, url: "https://app.example/downloads/updates/\($v)/\($t)", signature: "sig-\($t)", platforms: ($p | split(" "))}' \
    >"${dir}/${target}.json"
}
installer() { mkdir -p "${work}/$1/bucket/downloads"; head -c "$3" /dev/zero >"${work}/$1/bucket/downloads/$2"; }

# Case all: all three installers and pointers, same version.
installer all Clip-Factory.dmg 300
installer all Clip-Factory-Setup.exe 200
installer all Clip-Factory.AppImage 100
pointer all mac 1.42.0 darwin-universal darwin-aarch64 darwin-x86_64
pointer all windows 1.42.0 windows-x86_64
pointer all linux 1.42.0 linux-x86_64
if run_manifest all; then
  ok "desktop-manifest runs against the fake bucket"
else
  not_ok "desktop-manifest failed: $(cat "${work}/all/out")"
fi
manifest="${work}/all/bucket/downloads/manifest.json"
want='{"version":"1.42.0","files":{"mac":{"path":"/downloads/Clip-Factory.dmg","size":300},"windows":{"path":"/downloads/Clip-Factory-Setup.exe","size":200},"linux":{"path":"/downloads/Clip-Factory.AppImage","size":100}}}'
if [ -f "$manifest" ] && [ "$(jq -cS . "$manifest")" = "$(jq -cS . <<<"$want")" ]; then
  ok "manifest.json lists mac, windows and linux with their paths and sizes"
else
  not_ok "manifest.json: want ${want}, got $(cat "$manifest" 2>/dev/null || echo none)"
fi
if jq -e '(.platforms | keys) == ["darwin-aarch64","darwin-universal","darwin-x86_64","linux-x86_64","windows-x86_64"]
    and .platforms["linux-x86_64"].signature == "sig-linux" and .version == "1.42.0"' \
  "${work}/all/bucket/downloads/latest.json" >/dev/null 2>&1; then
  ok "latest.json offers the update to Mac, Windows and Linux apps"
else
  not_ok "latest.json must name every platform: $(cat "${work}/all/bucket/downloads/latest.json" 2>/dev/null || echo none)"
fi
if grep -q -- '--paths /downloads/\*' "${work}/all/calls"; then
  ok "CloudFront is refreshed for /downloads/*"
else
  not_ok "desktop-manifest must refresh /downloads/*"
fi
if grep -q -- '--metadata inputs=[0-9a-f]\{32\}' "${work}/all/calls"; then
  ok "manifest.json records what it was written from"
else
  not_ok "manifest.json must carry the inputs metadata"
fi

# Case nolinux: the Linux build has not reached the bucket (or failed): no linux entry, never a dead link.
installer nolinux Clip-Factory.dmg 300
installer nolinux Clip-Factory-Setup.exe 200
pointer nolinux mac 1.42.0 darwin-universal
pointer nolinux windows 1.42.0 windows-x86_64
run_manifest nolinux || not_ok "desktop-manifest failed without a linux build: $(cat "${work}/nolinux/out")"
if jq -e '(.files | keys) == ["mac","windows"]' "${work}/nolinux/bucket/downloads/manifest.json" >/dev/null 2>&1; then
  ok "with no AppImage in the bucket, manifest.json has no linux entry"
else
  not_ok "manifest.json lists a file that is not in the bucket: $(cat "${work}/nolinux/bucket/downloads/manifest.json" 2>/dev/null)"
fi

# Case behind: the Linux build failed this time, so its pointer is an older version: Linux apps are not offered
# another target's version, and the older AppImage stays downloadable.
installer behind Clip-Factory.dmg 300
installer behind Clip-Factory.AppImage 100
pointer behind mac 1.43.0 darwin-universal
pointer behind linux 1.42.0 linux-x86_64
run_manifest behind || not_ok "desktop-manifest failed with a linux build behind: $(cat "${work}/behind/out")"
if jq -e '(.platforms | keys) == ["darwin-universal"] and .version == "1.43.0"' \
  "${work}/behind/bucket/downloads/latest.json" >/dev/null 2>&1 \
  && jq -e '(.files | keys) == ["linux","mac"]' "${work}/behind/bucket/downloads/manifest.json" >/dev/null 2>&1; then
  ok "a Linux build that is behind is left out of latest.json but stays a download"
else
  not_ok "latest.json must name only the newest version's targets: $(cat "${work}/behind/bucket/downloads/latest.json" 2>/dev/null)"
fi

# --- 3. desktop-plan against a fake bucket ------------------------------------------------------------------------
# A target whose build of this same source failed (desktop-upload's downloads/updates/<target>.failed mark) is not
# rebuilt, so a failing Linux leg never gives the Mac and Windows apps a new version on every deploy.
awk '/- name: which installers need a build$/ { step = 1; next }
  step && /^        run: \|$/ { on = 1; next } on && /^          / { print substr($0, 11); next } on && /^$/ { print ""; next }
  on { exit }' "$workflow" >"${work}/plan.sh"
[ -s "${work}/plan.sh" ] || { not_ok "desktop-plan's plan step was not found"; exit 1; }
plan_env=(SOURCES_HASH=abc APP_URL=https://app.example MEDIA_HOST=media.example SIGNING=true RUN_NUMBER=50 TOOLS_CHANGED=true)
plan_hash="$(printf '%s %s %s' abc https://app.example media.example | sha256sum | cut -c1-32)"
meta() { mkdir -p "$(dirname "${work}/$1/meta/$2")"; printf '%s\n' "$3" >"${work}/$1/meta/$2"; }
# plan_case <case>: Mac and Windows built from this source with their pointers; Linux never reached the bucket.
plan_case() {
  installer "$1" Clip-Factory.dmg 300
  installer "$1" Clip-Factory-Setup.exe 200
  pointer "$1" mac 1.42.0 darwin-universal
  pointer "$1" windows 1.42.0 windows-x86_64
  meta "$1" downloads/Clip-Factory.dmg "{\"source-hash\":\"${plan_hash}\",\"updater\":\"true\"}"
  meta "$1" downloads/Clip-Factory-Setup.exe "{\"source-hash\":\"${plan_hash}\",\"updater\":\"true\"}"
}
run_plan() {
  local dir="${work}/$1"
  : >"${dir}/calls"; : >"${dir}/output"
  (cd "$root" && env PATH="${work}/bin:${PATH}" BUCKET_DIR="${dir}/bucket" META_DIR="${dir}/meta" AWS_CALLS="${dir}/calls" \
    WEB_BUCKET=web GITHUB_OUTPUT="${dir}/output" GITHUB_STEP_SUMMARY="${dir}/summary" "${plan_env[@]}" \
    bash -euo pipefail "${work}/plan.sh") >"${dir}/out" 2>&1
}
matrix_of() { sed -n 's/^matrix=//p' "${work}/$1/output"; }

plan_case linuxnew
run_plan linuxnew || not_ok "desktop-plan failed: $(cat "${work}/linuxnew/out")"
if [ "$(matrix_of linuxnew | jq -c '[.[].target]' 2>/dev/null)" = '["mac","windows","linux"]' ]; then
  ok "a Linux installer never tried builds every app once"
else
  not_ok "with no AppImage yet, every target must be built: $(matrix_of linuxnew)"
fi

plan_case linuxfailed
mkdir -p "${work}/linuxfailed/bucket/downloads/updates"
printf '%s\n' "$plan_hash" >"${work}/linuxfailed/bucket/downloads/updates/linux.failed"
meta linuxfailed downloads/updates/linux.failed "{\"source-hash\":\"${plan_hash}\"}"
run_plan linuxfailed || not_ok "desktop-plan failed: $(cat "${work}/linuxfailed/out")"
if [ "$(matrix_of linuxfailed)" = '[]' ] && grep -q "Clip-Factory.AppImage: build failed last time, not rebuilt" "${work}/linuxfailed/summary"; then
  ok "an AppImage whose build of this source failed rebuilds nothing, so Mac and Windows keep their version"
else
  not_ok "a failed Linux build must not rebuild Mac and Windows: matrix $(matrix_of linuxfailed)"
fi

plan_case linuxolder
meta linuxolder downloads/updates/linux.failed '{"source-hash":"0123456789abcdef0123456789abcdef"}'
mkdir -p "${work}/linuxolder/bucket/downloads/updates"; echo old >"${work}/linuxolder/bucket/downloads/updates/linux.failed"
run_plan linuxolder || not_ok "desktop-plan failed: $(cat "${work}/linuxolder/out")"
if [ "$(matrix_of linuxolder | jq -c '[.[].target]' 2>/dev/null)" = '["mac","windows","linux"]' ]; then
  ok "a failed build of an older source is tried again once desktop/ changes"
else
  not_ok "a failure mark for another source must not stop the build: $(matrix_of linuxolder)"
fi

# desktop-upload writes the mark only when the build job itself failed (its desktop-build-failed-<target> artifact),
# never for an upload or download error. The patterns are the workflow's literal text.
# shellcheck disable=SC2016
upload_job="$(awk '/^  desktop-upload:$/ { on = 1; next } on && /^  [a-z-]+:$/ { exit } on { print }' "$workflow")"
build_job="$(awk '/^  desktop:$/ { on = 1; next } on && /^  [a-z-]+:$/ { exit } on { print }' "$workflow")"
# shellcheck disable=SC2016
if grep -A12 "name: mark the failed build" <<<"$upload_job" | grep -qF 'downloads/updates/${TARGET}.failed' \
  && grep -A1 "name: mark the failed build" <<<"$upload_job" | grep -qF "if: failure() && steps.build_failed.outcome == 'success'" \
  && grep -A4 -- "- id: build_failed" <<<"$upload_job" | grep -qF 'continue-on-error: true' \
  && grep -A6 -- "- id: build_failed" <<<"$upload_job" | grep -qF 'name: desktop-build-failed-${{ matrix.target }}' \
  && grep -B2 -A3 'name: desktop-build-failed-${{ matrix.target }}' <<<"$build_job" | grep -qF 'if: failure()'; then
  ok "desktop-upload marks only a failed build with the source it tried"
else
  not_ok "desktop-upload must write downloads/updates/<target>.failed only when the build job failed for that target"
fi

# The manifest's shape is the one device.ts parseManifest reads (the web unit test covers the reading side).
if grep -q '"mac", "windows", "linux"' "${root}/web/src/lib/device.ts"; then
  ok "the Get the app card reads mac, windows and linux from the manifest"
else
  not_ok "web/src/lib/device.ts parseManifest must read the linux entry"
fi

echo "${passed} passed, ${failed} failed"
[ "$failed" -eq 0 ]
