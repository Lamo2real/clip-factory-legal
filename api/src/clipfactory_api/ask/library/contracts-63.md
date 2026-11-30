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
  would turn the bend 90 degrees at its diagonal: a seam). No frost. (The fringe share, the scrim and these depths are
  replaced by G11's calm lens: a fixed 1 to 2 px rim fringe, the band and depth capped by the short side.) These are the clear glass's own numbers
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
- **G4. Clear glass, a scrim only under the words.** (Replaced by G11 below: no scrim, no plates, one even neutral
  smoke per pane; `lib/glassScrim.ts` is gone. Kept here for its history.) (Owner, again: the right side of the pictures, glass you can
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
- **G5. Which surfaces, budget.** The same lists as §60 L2 and L2a. (G11 adds the word-group panes, `MIRROR_PLATES`, as
  mirrored glass.) In WebKit these keep their glass without a canvas:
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
  have").** Every pane on the backdrop is a thick convex lens: the backdrop is zoomed 1.5 times at its middle
  (`--lg-zoom-clear`), easing towards its rim (`--lg-barrel-clear` 0.3: barrel), so its lines bow outwards at the
  edges and corners, on top of the rim's bend, fringe and light. (1.32, then 1.42 and 0.45 until 2026-11-30: too
  faint over a smooth photo, and the stronger barrel squeezed a small pane's road sideways into streaks.) (Its "no tint across the pane", the scrim and the
  title plates are replaced by G11: one even neutral smoke per pane, no plates.) Chromium's own lens zooms 1.18 (`--lg-zoom`, `--lg-barrel` 0.3) where it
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
  `web/e2e/refract.spec.ts` (words under a bar are bent, never blurred). The page marks when every lens is drawn
  (`html[data-lens-ready]` and a `lens-ready` event, `lib/lensReady.ts`; off at once when the page changes), and the
  lens tests wait for it, never a timer.
- **G11. Smoked neutral glass, a calm lens (the owner, 2026-11-30, looking at the Mac app over a car photo: "it's just
  making it so corrupt ... so boxy around the text. Why is it green behind those texts? I mean, I just said glassy
  ... remove the green part ... Even when I hover ... an expanding green background around the three thumbnails";
  wins over G2's fringe numbers, G4 and G10's "no tint across the pane").**
  - *One even smoke per pane, no shapes.* (Replaced by G14: one fixed grey for every pane, no per-pane solving.) No
    scrim, no plates, no masks, no box around words.
  - *Words carry themselves.* Words in glass are bone or cream with a crisp 1 px dark shadow and a soft wide dark glow
    (`--text-glow`, Clips Funded `--st-words-halo`: `0 1px 0 rgb(0 0 0 / .55), 0 0 14px rgb(0 0 0 / .35)`), text-shadow
    only; dark words on bone and meaning fills get none. The AA floors are carried by the smoke itself, measured with
    the words made clear and no shadow.
  - *One pane per group of words.* A row's heading, line and button share one column-wide pane (Home's rows; the
    week's arrows and title; its star line and count line), never a box per line (`MIRROR_PLATES`,
    app/useLiquidGlass.ts: on WebKit they are magnifying glass with the even smoke). Small word-sized controls (back
    link, breadcrumbs, the phone's brand name, updated time) keep pills the size of their words, as buttons do.
  - *No green on glass.* Pane tints, fills, chips, pills, hovers and selected states on glass, the darker bars (G9,
    kept) and the desktop window's glass tint are neutral smoke. Meaning colours stay (Make clips and Set up
    vermilion, ready leaf, errors, the Review count, Paste, money), and the logo keeps the brand green. Drag-and-drop
    feedback is not a meaning colour: every drop state is a bone glow or the hover fill. Platform marks' cut-out is
    `#1c1c1c`/`#262626`, the review player's ground `#0b0b0b`. Clips Funded's mint stays on its state chips (badges). The AA maths
    (`lib/background.ts`, `stories/look.ts`) still measure over the old bottle green and espresso, each a touch
    lighter than the smoke the CSS ships, so every veil they work out holds over the smoke.
  - *A calm lens.* The magnifier (G10) and the rim's bow stay; the rim's fold factor is 0.36; the band is at most 0.28
    of the short side (0.25 for other glass), the depth at most 0.12 of it, 24 px and 0.2 of the band (the rim's
    steepest slope `RIM_SLOPE` 0.4: no streaks in a pane's foot over a road's grain), the barrel at most zoom − 1, the
    zoom measured by the half-diagonal (never sheared on a wide row), and the whole shift held softly under 48 px.
    The prism fringe is a fixed 1 to 2 px split along the rim's normal in its outer 10 px only (`--lg-fringe-px`; an
    old `--lg-fringe` share reads as share × 10 px), never across the content and never with how far the picture
    moves (Chromium: a still rim map, `lensRimUrl`, read by the red and blue passes). No rainbow smears.
  - *Hover is light and lift, never a shape.* A hover on glass brightens words and rim and may lift (Clip Factory:
    a small `translateY`/`scale`, eased slow in and slow out, none with calm motion); it never paints a new
    background (Clips Funded's rows and text links take only a faint neutral white light, `--st-hover-light`, 0.07).
    Home's fanned covers lift and scale with a light rim, no shape grows round them. Clips Funded's glass keeps its
    own rule (no glass moves on hover): light only.
  - Tests: `web/test/mirrorGlass.test.ts` (the smoke solver and its CSS), `web/test/liquidGlass.test.ts` (the calm
    lens), `web/test/storiesGlassMerge.test.ts` (neutral tinted tiles), `web/e2e/webkit-glass.spec.ts` (every mirrored
    pane one even neutral smoke; over a white picture bone keeps AA under every word).
- **G12. Lens fixed to the background on scroll (the owner, 2026-11-30: "It should be fixed on the background").**
  The GPU copy is a window-fixed canvas the pane only clips (`OVERSCAN` past it): a frame scrolled ahead of the page
  slides the pane over a still picture. Test: `web/e2e/glass-scroll-lock.spec.ts`. WebKit drops a canvas's picture
  when its layer is rebuilt: a pane back on screen (IntersectionObserver), the page shown again and the end of the
  slide between the apps draw it again.
- **G13. Ink that follows the backdrop.** (Replaced by G14 the same day: the owner does not want words or glass that
  change colour. No `data-ink`, no smoke ramp.)
- **G14. One grey glass (the owner, 2026-11-30, of the Money pane: "I don't like when it changes color ... please keep
  this and implement it for any other place, every single other place"; both apps; wins over G11's smoke and G13).**
  - *One grey.* Every pane, bar, sidebar, rail, card, row, pill, secondary button, the workspace switch and the Live
    chip is neutral grey 44 (`--smoke-rgb`) at ONE fixed smoke, `--glass-smoke` **0.80**, whatever is under it, in
    every look: no ramp, no per-pane or per-look veil, no `brightness()` and no `saturate()` (`--glass-brightness` 1,
    `--glass-saturate` 1; the smoke is the only dimming). The live Money pane measured 0.72; 0.80 is the least single
    value, with margin, at which the smallest words on the lightest things on a pane (the switch's chosen face, a step
    number) keep 4.5:1 over a white picture or striped wallpaper (0.75 gave 4.17:1, 0.80 gives 4.81:1). Clips Funded
    reads the same token (`--st-veil-one`); its surfaces are the same flat smoke under the same 14 px top light.
  - *Over the page, one denser level.* Sheets, the Ask panel, toasts, the setup panel, menus and lists, and the bars
    (G9) lay the same grey at one fixed `--glass-smoke-over` 0.88, so the page's words never read through a
    question. One level for every overlay, never per pane.
  - *Lighter grey inside.* Rows, secondary buttons, nested cards and the selected pill are one step of lighter grey
    glass (row smoke 0.34 under a bone lift 0.13; selected 0.15); Clips Funded's chosen pick-one pill adds 0.08 more.
    Never a darker well, except real text fields and tracks.
  - *Words always light.* Text is the light ink (bone or cream) everywhere and never switches. Links are the light
    ink with an underline. Tinted words stay only on chips and badges with a tinted fill; words on a solid meaning
    colour (Clips Funded's status tags, the action button) are dark. Meaning colours stay on primary buttons, status
    badges and errors; nothing else on glass is green, brown or amber.
  - *Scrollbars* (the owner, 2026-11-30: "it should be gray ... blend in"): every scrollbar in both apps is a thin
    rounded neutral grey thumb (`--scrollbar-thumb`, white 0.24; 0.38 on hover) on a clear track, in Chromium and
    Firefox (`scrollbar-color`) and WebKit (`::-webkit-scrollbar`). With a mouse the page's gutter shows the window's
    neutral ground (#141414), never the bottle green; phones keep the backdrop's top edge for a bounce (§11.1).
  - *Kept.* The magnifier (G10), the fixed background and scroll lock (G12), the darker bars (G9), the switch's place
    and size (§45.38), Glide. The mirror gives its budget to panes on screen first, and copies tall panes (up to
    4.5 Mpx) too.
  - Tests: `web/test/glassInk.test.ts`, `web/test/background.test.ts`, `web/test/storiesLight.test.ts`,
    `web/e2e/webkit-glass.spec.ts`, `web/e2e/contrast.spec.ts`.
