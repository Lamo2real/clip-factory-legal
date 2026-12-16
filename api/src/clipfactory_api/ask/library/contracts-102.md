## 102. A new, simpler logo for both apps and the desktop app (owner request, 2026-12-16)

The owner, 2026-12-16: "also redsign the logo like a apple designed or nike designer, like a senior, with simplicity
in mind, that means the desktop app as well".

The logo is **the cut frame** (ADR-170): one 9:16 crop frame, the shape every clip is cut to, drawn in one stroke and
cut open on the right. Its top-right corner is lifted out as a square record light, so the frame reads as a C. One
idea, straight edges and square corners, two colours, no gradient, glow, shadow, sparkle or type. It replaces the
italic Times "C" with its dot everywhere the mark was drawn. Wins over §17.2's icon description and every older
description of the "C" mark; the wordmarks ("Clip *Factory*", "Clips *Funded*") and the workspace switch's place,
size and see-through glass (§45.38) are unchanged.

- **L1. Geometry** (a 1024 canvas, grid unit u = 12): stroke T = 96 (8u) on the stem and every bar; the frame 324 x 576
  (27u x 48u, 9:16) with its top-left at (386, 224); the top arm ends one stroke past the stem (to 578); the light is
  T x T at (614, 224), set G = 36 (3u) clear of the top arm, so W = 3T + G; the bottom arm runs the full width. The
  mark sits DX = 36 right of the canvas centre so it looks centred. `ClipMark.tsx` holds the two paths
  (`MARK_FRAME`, `MARK_LIGHT`); `web/brand/construction.png` is the drawing.
- **L2. In the app.** One markup (`ClipMark`, `MarkGlyph`) for every mark: the sidebar and phone top bar brand, the
  start-up card, sign-in, the bank-done card, the Get the app picture and the workspace switch's round toggle. The
  tile's `color` paints the frame and `--mark-light` the light. Clip Factory: the bone tile (`--logo-tile`), the green
  frame, the vermilion light. Clips Funded: the same mark in its own colours, as the owner asked on 22-23 Nov ("the
  same logo as clip factory but with the colors in clip factory stories"): the cream tile, now one flat `#fff3e4`,
  the espresso frame and the orange `#ff8a3d` light.
- **L3. App icons** (`web/brand/clip-factory/*.svg`, rendered by `npm run icons`, `web/scripts/gen-icons.mjs`): the
  bone frame and vermilion light on a flat bottle-green `#0F372B` body with superellipse (n = 5) corners. The PWA icons
  (192, 512), the maskable 512 (the mark inside the safe circle, full bleed), the iPhone home-screen icon (180, full
  bleed), `favicon.svg`, `favicon.ico` (16, 32, 48) and the platforms' 1024 icon (`brand/clip-factory-1024.png`). The
  16 and 32 px favicons are redrawn on whole pixels (the 16 px C one pixel wider, the 32 px with a 2 px gap before the
  light), never scaled down.
- **L4. The desktop app.** `desktop/src-tauri/icons` holds the set drawn from the macOS master (an 824 body on the 1024
  canvas, Apple's icon grid, the mark 5 % larger), with `icon.icns` and an `icon.ico` of 16 to 256 px whose 16 and 32
  are the hinted favicons. The set is committed and no build regenerates it: desktop.yml's "icons from the web app
  icon" step is gone, and `desktop/scripts/make-icons.sh` is for a hand run only (it would drop the hinting). A
  changed icon changes `desktop/**`, so the next deploy rebuilds the installers and the installed apps update.
- **L5. Clips Funded's own letter.** `web/brand/clips-funded/` also holds an "F" version (the same frame, its second
  bar in the middle) that tells the two apps apart at 16 px. It is not used: the owner's 22 Nov rule (one mark, two
  colourings) holds until the owner chooses otherwise.
- **Checks:** `test/workspaceMark.test.tsx` (the geometry, one markup, the colours) and `e2e/workspace-mark.spec.ts`
  (the drawn frame and its colours in both apps, the toggles, the start-up card) changed on purpose, the same checks
  on the new mark; `test/background.test.ts` reads the flat cream tile.
