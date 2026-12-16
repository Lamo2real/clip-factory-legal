## 87. Linux download: an AppImage in Get the app (2026-12-14)

The ROADMAP's "Linux download". §12.1 already let the Get the app card offer `/downloads/Clip-Factory.AppImage` on
Linux "if listed"; nothing built it, so Linux always got the browser install. Now desktop.yml builds it beside the Mac
and Windows apps.

- **L1. The build.** desktop-plan's targets gain `linux`: runner `ubuntu-22.04` (the oldest Ubuntu with WebKitGTK
  4.1, since an AppImage needs a glibc at least as new as the one it was built with), `tauri build --bundles
  appimage`, x86_64. The build job installs Tauri's Linux libraries (the list ci.yml's desktop job uses, plus `file`
  and `xdg-utils`) on Linux only, and sets `APPIMAGE_EXTRACT_AND_RUN=1` (the bundler's own tools are AppImages and the
  runners have no FUSE). Like the others it has no OIDC token and `continue-on-error`: a failed Linux build never
  stops the Mac or Windows app, and the previous AppImage stays in place.
- **L2. The file.** `desktop-upload` copies it to `downloads/Clip-Factory.AppImage` (`application/vnd.appimage`,
  `attachment`), with the same `source-hash` and `updater` metadata. All three targets are rebuilt together, as
  before, so the first release after this builds Mac and Windows again once (a new version with the same app). A leg
  whose build or upload fails writes `downloads/updates/<target>.failed` (metadata `source-hash`: the source it
  tried), and `desktop-plan` does not count that target as stale while the source is the same. So a failing Linux
  build never rebuilds Mac and Windows under a new version on every deploy; the next change to `desktop/`, the icon
  or the address tries again (`scripts/test-desktop-manifest.sh` checks it).
- **L3. The manifest.** `desktop-manifest` adds `files.linux: {path: "/downloads/Clip-Factory.AppImage", size}` when
  the file is in the bucket, never otherwise (no dead link). The shape is §12.1's; `device.ts` already reads it.
  `manifest_inputs` (both jobs) also covers the AppImage and `downloads/updates/linux.json`.
- **L4. Updates.** With the signing key, Tauri signs the AppImage itself (`.AppImage.sig`). It is stored like the
  Windows installer, under `downloads/updates/<version>/Clip-Factory.AppImage`, with the pointer
  `downloads/updates/linux.json` (`platforms: ["linux-x86_64"]`), and `latest.json` names `linux-x86_64` when Linux
  has the newest version (§12.6: a target that is behind is left out). The app replaces its own AppImage and asks to
  restart, as on Mac.
- **L5. The card.** On Linux, Get the app shows **Download for Linux**, "The Linux app (AppImage) · size", and the
  first-time hint "If it won't open: right-click it, Properties, and allow it to run as a program." (a downloaded
  AppImage has no permission to run). ChromeOS keeps the browser install. Ask's `get-app-browser` guide (Linux,
  ChromeOS) still says to follow the steps the card shows, which stays true.
- **Unchanged:** the Mac and Windows builds, keys and file names; no AWS resource (the files go to the existing web
  bucket under `downloads/`).
- Tests: `scripts/test-desktop-manifest.sh` (ci.yml's scripts job): the three targets and their fields, Mac and
  Windows exactly as before, the Linux libraries step, `manifest_inputs` in both jobs, and desktop-manifest's step run
  against a fake bucket (all three files; no AppImage, no linux entry; a Linux build that is behind is left out of
  `latest.json`). `web/test/device.test.ts`: the AppImage plan and its hint. See
  [ADR-152](DECISIONS.md#adr-152-the-linux-download-is-an-appimage-built-on-the-oldest-ubuntu-with-webkitgtk-41).
