## 62. Real glass everywhere, no blur (owner request, 2026-11-29)

ADR-120. The owner sent the request again with three more pictures (blue stripes, a code editor, a city at night;
the right side of each is the target): *"exchange every single spot where we use css blur to real glass like in the
right side of the image. This goes for all pages' UI clip factory and clips funded, and you will not miss a single
spot."* The target: a sharp, clear middle with no blur, the backdrop bent strongly at the rim and corners like a thick
lens, a rainbow fringe where the colours split at the rim, and a bright rim light. Wins over §60 L1's frost, L5's
numbers and L6 (WebKit's CSS glass and the rejected copy and WebGL). Colours, veils and words stay.

- **G1. No blur.** No `blur()` in any UI style of either app: not in a `backdrop-filter`, not in a lens, not on an
  element (`--glass-blur`, `--st-blur` and `--st-blur-float` are gone; a glass surface's own filter is its saturation
  and dimming only). What is left, on purpose: Clip Factory's living backdrop's glows (`.blob`, `filter: blur(56px)`:
  the backdrop itself, which the glass bends, not glass; lib/blurredBlob.ts reads that number for the phone's status
  bar), the soft edges of `box-shadow`s (the lit bevel, never a drawn line), feature queries, and words in comments
  and tests about the old blur.
- **G2. The lens, stronger.** Band 60 (at most a third of the short side), depth 22 (well inside the 0.48 fold, so the rim bends strongly without smearing),
  magnifier 18, spec as §60 L5; small controls band 14, depth 6.5, mag 3. A prism fringe at the rim (`--lg-fringe`,
  0.16, small controls 0.1): red bends that much more, blue that much less; the middle bends nothing, so it never
  splits and stays sharp. Chromium: three displacement passes (red, green, blue) and the specular light, no frost.
- **G3. WebKit bends too.** Safari, the iPhone app, the Mac app's WKWebView (and Firefox) cannot bend what is behind
  a surface, and an SVG filter on an element runs on the CPU there (measured: about 220 ms a frame for a page of
  cards). Both apps own what is behind their glass, so each bending surface carries a canvas with the page's own
  backdrop in it, bent on the GPU by the very same lens (`lib/mirrorGlass.ts`, `lib/lensGL.ts`, one WebGL context
  for the page): the backdrop's layers read as computed (`lib/glassMirror.ts`: Clip Factory's backdrop, its living
  glows as their pictures where they are in their drift, the owner's picture with its veil, the Colours; Clips
  Funded's stage), painted once into a picture (`lib/backdropRaster.ts`) and drawn again only when the look, the
  picture or the window changes, or every 6 s while nothing moves (the drift). A surface is drawn again only when it
  moved or changed: a scroll event comes just before its frame, so a card is drawn where it is in that frame; a sheet
  sliding in is followed frame by frame; a fixed bar never again.
- **G4. Words stay readable.** The canvas lies under the surface's words; above it the surface's own tint and inner
  light (CSS `inherit`), so every veil and every contrast worked out over the backdrop holds over the copy, with the
  surface's own saturation and dimming applied in the lens. The tint thins out over the outermost 14 px
  (`--lg-clear`, inside every surface's padding, where no word is), so the rim shows its bend, fringe and light
  clearly. Over a photo the veils stay as thick as AA needs over white (§45 and §22 numbers), so the bend shows most
  at the rim and through the tint. That is the one place the references and the kid-proof floors pull apart, and the
  floors win.
- **G5. Which surfaces, budget.** The same lists as §60 L2 and L2a. In WebKit these keep their glass without a canvas:
  small controls (glass buttons, chips, the round toggle, the Live chip, Clips Funded's control glass) and anything
  under 40 px (React writes their words in place, and a lens that small shows nothing); a surface that scrolls its own
  content (the canvas would scroll away with it); and glass that lies over the page rather than straight on the
  backdrop: the bars the page scrolls under, the floating layers and dialogs (sheets, toasts, menus, the Ask panel and
  launcher, the setup list, pill and panel, the Markup editor, the picture viewer, Money's dock, Jobs' select bar, the
  drop layer), a `<details>` (closed, it hides the canvas) and the switch on the sidebar (the canvas holds the backdrop only, so over the page it
  would hide what lies under it). Those show the page through their tint, sharp, as Chromium's show it bent. Budget:
  24 surfaces and 8 window areas on a computer, 16 and 4 on a phone; a low-power device (4 cores or fewer, 4 GB or
  less, Save-Data) bends Clips Funded's first 12, never none. A device whose frames come late while the lenses follow a scroll draws them at a
  lower resolution (2 to 0.75 canvas px per CSS px, one step at a time, never back up in a session); a 30 fps frame
  cap (iOS Low Power Mode) is not slow. No WebGL: the surface keeps its tint and lit bevel. A lost context is made
  again (at most every 10 s) and given back when the watcher stops. Each app's lens copies its own backdrop only, and
  keeps its last pictures while the other app is on screen; during the slide between the apps nothing is drawn again,
  so the pictures slide with their panes. The canvas is the surface's last child, shielded from the page's rules for
  its children, so no layout moves.
- **G6. The see-through window.** The desktop is not part of the page: no canvas, no web filter (§60 L10 holds). The
  closest honest glass: the clear middle (the window's own glass), the lit bevel and a faint prism fringe on the rim
  (`--prism-rim`, Clips Funded's `--st-refract-edge` in its window look), soft, never a drawn line.
- **G7. Calm.** Reduced transparency and more contrast: no lens anywhere, solid glass (§60 L3). Reduced motion: the
  lens never animates on its own anyway; it only follows what moves.
- **G8. Tests.** `web/test/mirrorGlass.test.ts` (reading the backdrop, the shader is Chromium's lens, the tint over
  the copy, no blur), `web/test/liquidGlass.test.ts` (the fringe), `web/test/background.test.ts` (no `--glass-blur`
  and no blur in any `backdrop-filter`), `web/test/storiesLens.test.ts`, `web/test/switchGlass.test.ts`,
  `web/e2e/refract.spec.ts` (words under a bar are bent, never blurred).
