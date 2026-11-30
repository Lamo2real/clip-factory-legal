## 63. Clear glass, no blur (owner request, 2026-11-29)

ADR-122. Clear glass, no blur.

The owner sent the request again with three more pictures (blue stripes, a code editor, a city at night;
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
- **G2. The lens, strong, as in the pictures.** The whole pane curves like a thick lens: a band of 160 px (at most half
  the short side, so a card bends right across), depth 64 (inside the 0.48 fold), magnifier 32, spec as §60 L5; small
  controls band 14, depth 6.5, mag 3. The rim bends along a corner at least as round as the band (a sharper corner
  would turn the bend 90 degrees at its diagonal: a seam). A prism fringe at the rim (`--lg-fringe`, 0.16, small
  controls 0.1): red bends that much more, blue that much less. No frost. The bend is the same under the scrim (G4)
  as around it: a bend that changed at a plate's edge smeared the backdrop into streaks around the words (owner,
  2026-11-30); the scrim's tint and dimming keep them readable. These are the clear glass's own numbers
  (`--lg-band-clear`, `--lg-depth-clear`, `--lg-mag-clear`); Chromium's lens over the page, which keeps a pane's whole
  tint, keeps §60 L5's (band 34, at most a quarter of the short side, depth 16, mag 12; floats 36 and 17), so its rim
  light never lies under a word.
- **G3. Every pane on the backdrop bends a copy of it, in every browser.** Safari, the iPhone app, the Mac app's
  WKWebView (and Firefox) cannot bend what is behind a surface, and an SVG filter on an element runs on the CPU there
  (measured: about 220 ms a frame for a page of cards). Both apps own what is behind their glass, so wherever WebGL
  runs (Chromium too, so the glass looks the same everywhere) each pane on the backdrop carries a canvas with the
  page's own backdrop in it, bent on the GPU by the very same lens (`lib/mirrorGlass.ts`, `lib/lensGL.ts`, one WebGL
  context per app): the backdrop's layers read as computed (`lib/glassMirror.ts`: Clip Factory's backdrop, its living
  glows as their pictures where they are in their drift, the owner's picture with its veil, the Colours; Clips Funded's
  stage), painted once into a picture (`lib/backdropRaster.ts`, as CSS paints them: px, %, vw, vh, vmin, vmax, calc(),
  colours fading through their own alpha) and drawn again only when the look, the picture or the window changes, or
  when a glow has drifted (every 6 s while nothing moves). A surface is drawn again only when it moved or changed: a
  scroll event comes just before its frame, so a card is drawn where it is in that frame; a sheet sliding in is
  followed frame by frame; a fixed bar never again. In Chromium the glass over the page (G5) keeps the backdrop-filter
  lens, which bends the page itself. WebGL drawn by the CPU (SwiftShader, llvmpipe: a machine without a GPU, a VM, the
  test runners) would cost more than the lens shows: there it stays off, and every pane keeps the lens or tint it had
  (Chromium's in one pass, no fringe: every pass is drawn on the CPU there). The page never waits to find out. WebKit
  asks WebGPU for a real adapter once the page is idle (no WebGL context made where there is none), then times one
  WebGL draw (WebKit names every renderer "Apple GPU"; a GPU draws it in about a millisecond, the CPU in tens). A
  WebKit without WebGPU (Safari before 26, a test runner) makes no WebGL to find out and keeps the tint.
  Chromium, which bends with its own lens anyway, asks no GPU at all (waking the GPU process on a machine without one
  makes every frame late) and takes a capable device as having one: more than 4 cores and 4 GB, no Save-Data. The
  answer is kept for the next visit.
- **G4. Clear glass, a scrim only under the words.** (Owner, again: the right side of the pictures, glass you can
  clearly see through.) A pane's tint (its measured veil and light, `inherit`, above the canvas) lies only where
  something is read or tapped: under its words, icons, pictures, fields, controls and any filled box or glass inside
  it, and under the shell's switch and Live chip where they float over a pane, as tight plates, never a wash (owner,
  2026-11-30: the wide soft scrim read as frost): one per line of words, 4 px round it (5 for words of 28 px or more,
  or italic), an icon 3 px, a progress ring a round plate; a picture its own box; a control, field or filled box its own
  shape and corners plus 2 px. Each plate's edge steps out in a 3 px ramp (three quarters, a half, a quarter of the
  tint), no blur (`lib/glassScrim.ts`, drawn again when its content or size changes; the lens reads it as a canvas at
  one px per CSS px, the tint's mask as the same plates in SVG, so no picture is encoded on the page's thread). A box
  inside a pane whose rows scroll (the setup column's rows on a short screen, a sideways list) is one plate, its own box
  at full tint, since the browser scrolls it ahead of any script; what a box cuts off lays no plate. Everywhere else the pane is
  clear glass: the bent backdrop, bright (its dimming only under the scrim), no tint. Under every
  word the veil and the dimming are exactly what every AA floor is worked out for, and the rim light stays off there,
  so nothing lighter than what was measured ever lies under a word (`e2e/contrast.spec.ts` and
  `e2e/stories-glass.spec.ts` measure it; their scan counts the lens as the pane's backdrop, never a picture;
  `e2e/webkit-glass.spec.ts` reads each pane's scrim and checks full tint under every line of words). Inside clear glass a
  plain row (Clip Factory's setup rows, posts, similar clips, rewards lines and hints; Clips Funded's Needs you rows,
  videos being made and numbers) has no fill of its own: its bevel lifts it, its words keep their plates; a row whose
  colour means something (ready, sent, failed, try again) keeps it. A scrim
  is drawn at most every 150 ms (words that change in place and outgrow their plates: at most every 100 ms), again when
  a font arrives, a lift or the dock's unfolding ends. A pane with something sticky in it keeps its whole tint (what
  sticks moves under it with every scroll), and so does a pane while a row moves into place inside it (a lift), until
  it lands. Past
  400 marks (a long list) a pane keeps its whole tint. The canvas lies under
  every layer of the pane, the negative ones (a focus ring, a found setting's light) too. A pane's light
  from above (ADR-87) still lies over the whole pane, above the tint; over a flat backdrop its top no longer always
  reads brighter than its bottom (that depends on where its words are), the one place clear glass and the old light
  rule pull apart, and the owner's latest ask wins.
- **G5. Which surfaces, budget.** The same lists as §60 L2 and L2a. In WebKit these keep their glass without a canvas:
  small controls (glass buttons, chips, the round toggle, the Live chip, Clips Funded's control glass) and anything
  under 40 px (React writes their words in place, and a lens that small shows nothing); a surface that scrolls its own
  content (the canvas would scroll away with it); and glass that lies over the page rather than straight on the
  backdrop: the bars the page scrolls under, the floating layers and dialogs (sheets, toasts, menus, the Ask panel and
  launcher, the setup list's pill and panel, the Markup editor, the picture viewer, Money's dock, Jobs' select bar, the
  drop layer), a `<details>` (closed, it hides the canvas) and the switch on the sidebar (the canvas holds the backdrop only, so over the page it
  would hide what lies under it). The setup list as a column beside the page (a wide screen) is a pane on the
  backdrop (the page is padded clear of it), so it is clear glass. Those show the page through their tint, sharp, as Chromium's show it bent. Budget:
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
- **G10. A magnifying glass (the owner, 2026-11-30, with two pictures: "it might be glassy, but it's still blurry. I
  want it to be liquid, see-through, glassy, almost like a increasing glass ... the kind of thing that detectives
  have").** Every pane on the backdrop is a thick convex lens: the backdrop is zoomed 1.32 times at its middle
  (`--lg-zoom-clear`), easing towards its rim (`--lg-barrel-clear` 0.45: barrel), so its lines bow outwards at the
  edges and corners, on top of the rim's bend, fringe and light. Crystal clear: no tint across the pane at all (the
  scrim under the words, G4, keeps every floor: tight plates, a 3 px edge), and the title plates are clear glass
  too (their green only under their words). Chromium's own lens zooms 1.18 (`--lg-zoom`, `--lg-barrel` 0.3) where it
  bends a pane on a GPU; without one its lens bends at the rim only. Glass over the page (bars, sheets, menus,
  toasts, the switch, small controls) magnifies nothing: the page moving under it would swim. The zoom and the bend
  are the same under the words; nothing animates.
- **G9. Darker bars (the owner, 2026-11-29: "Yes, darker bars").** With no blur, page words read through the bars the
  page scrolls under. Those bars (the phone's tab bar, the update bar, Jobs' select bar;
  Clips Funded's tab bar, compose bar and pinned action bar) lay a darker shade under their tint, below their top
  light (`--bar-shade`, `--st-bar-shade`: clear for the top 10 px, 0.88 from 20 px down), so the words behind barely
  show and the top of every bar stays the brightest layer. They keep their lens, fringe and rim light; every other
  pane stays clear. The phone's setup bar keeps its tint: it melts into the page below it, and a darker band would
  draw an edge there (`e2e/edges.spec.ts`). `e2e/refract.spec.ts` (words under the tab bar held back, never blurred).
- **G8. Tests.** `web/test/mirrorGlass.test.ts` (reading the backdrop, the shader is Chromium's lens, the tint over
  the copy, no blur), `web/test/liquidGlass.test.ts` (the fringe), `web/test/background.test.ts` (no `--glass-blur`
  and no blur in any `backdrop-filter`), `web/test/storiesLens.test.ts`, `web/test/switchGlass.test.ts`,
  `web/e2e/refract.spec.ts` (words under a bar are bent, never blurred).
