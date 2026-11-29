## 60. Real liquid glass: every blur becomes a lens (owner request, 2026-11-29)

ADR-117. The owner, with a picture "Left: CSS blur. Right: real liquid glass.": *"I'd like you to exchange every single
spot where we use css blur to real glass like in the right side of the image"*. Wins over §22's "at most three
refracting surfaces", ADR-87 rule 7 and the `#cf-refract` filter. Only how glass is drawn changes; colours, veils
and words stay.

- **L1. The lens.** `web/src/lib/liquidGlass.ts`: each surface gets its own SVG filter with a displacement map drawn
  at its own size and corner radius. The map bends what is behind it inwards in a rim band, most at the very edge
  (never folding: depth at most 0.48 of the band), plus a gentle magnifier across the middle, and its blue channel is
  a light from the top left, faint at the bottom right. Filter: map, light frost, displace, specular, composite. No
  turbulence. Same size and shape share one filter. The map is used only once decoded. Never animated; rebuilt only
  when a size changes. A re-render that rewrites a surface's class gets its lens back at once; a hidden pane (the other
  app at rest) keeps its lens, so the slide between the apps never pops from blur to lens. Each surface's default tail
  is resolved on the surface itself, so a layer planned for white keeps brightness 1 under the lens.
- **L2. Which surfaces.** `app/useLiquidGlass.ts` gives `.lg-on` and `--lg-url` to every surface that drew its own
  `backdrop-filter`: `.glass` panes, `.btn--glass`, `.chip`, `.ws-switch`, `.ws-round`, the Live chip, `.ws-menu`,
  `.drop-layer--clips`. Glass inside glass and the title plates stay as they are. The switch bends the same in both
  apps (§45.38 holds).
- **L2a. Clips Funded.** `stories/glass/lens.ts` runs the same primitive on its own glass (`.is-liquid`,
  `--st-lens-url`): cards, heroes and the rail in every look, and every other surface where its own filter blurs;
  bars, sheets, the top bar, the pinned action bar and the drop layer first. Same budget (24 surfaces, 12 windows;
  was 6 rims). The filter only bends and lights: each surface keeps its own tint (the old veil inside the filter and
  `--st-tint-lens` are gone), and the dimming comes after the lens, so every floor measured over white holds. Tokens
  as Clip Factory's (heroes spec 0.48). WebKit: `--st-blur` 32 to 14 px, `--st-blur-float` 40 to 20 px, a stronger
  bevel and `--st-refract-edge`. Details in its GLASS-CONTRACT.md.
- **L3. Where it runs.** Chromium (`html.refract`: Chrome, Edge, the Windows app). Not in the desktop window's
  see-through look (the desktop is behind the page), not with reduced transparency or more contrast.
- **L4. Budget.** At most 24 surfaces and 12 window areas bend on one screen (off-screen glass costs nothing to
  paint), none over 1.4 MP; in practice every visible surface bends. Bars and floating
  layers come first (sidebar, tab bar, top bar, update bar, setup rail and bar, Ask launcher and panel, sheets,
  toasts, Money's dock, the switch, its list, the Live chip), then the page's surfaces in document order. Never chosen
  by scroll. Past the budget a surface keeps CSS glass. At most two new maps are drawn a frame, and drawn maps are
  kept for when a page comes back, so a page load never hitches. Measured (GPU Chromium, 1440 px, scrolling Home,
  Library and Review with the backdrop moving): 60 fps, the same as the old blur.
- **L5. Tokens, top layer brightest.** `html.refract .lg-on.lg-on { backdrop-filter: var(--lg-url) var(--lg-tail) }`;
  each surface keeps its own tail (saturate, brightness), so every contrast worked out for it holds. Panes: band 34
  (never more than a quarter of the short side, so a short banner keeps a clear middle), depth 16, mag 12, frost 1.5,
  spec 0.42; over the owner's photo the frost is 3.5 (a busy photo never fights the words). The sidebar and Clips
  Funded's rail (nothing scrolls under them): clear, spec 0.5. Bars the page scrolls under: frost 5, spec 0.5. Floating layers: band 36,
  depth 17, frost 4, spec 0.6. Small controls: band 14, depth 6.5, mag 3, frost 1, spec 0.55.
- **L6. WebKit.** Safari, the iPhone app and the Mac app ignore `url()` in `backdrop-filter`, so they get CSS glass:
  much less frost (base blur 24 to 12 px, floating layers and bars 28 to 20 (they sit over words), over a photo 18 to 10, glass buttons
  14 to 8, chips 12 to 8, the switch, its toggle and Live chip 14 to 12 (§45.38 S5 keeps 12 to 16), its list 20 to
  12) and a soft lit bevel and rim of box-shadows in the rim tokens (bright top left, faint bottom right, no 1 px line). Rejected: a bent copy of the backdrop (it
  re-filters every frame, shows almost nothing over the app's smooth backdrop, can't copy the desktop, and fixed
  filtered layers made the Mac app blink, PR #238) and WebGL (same, plus a canvas per surface).
- **L7. Kept.** The desktop sidebar draws no backdrop-filter (no blinking); reduced transparency is solid; contrast
  floors stay (the veils carry AA, not the blur); nothing animates a filter; the cursor rule.
- **L8. Tests.** `web/e2e/refract.spec.ts` (every bending surface has its own lens, within budget, bars first, the
  title plates none), `web/test/liquidGlass.test.ts` (the map), the CSS tests on the new numbers.
- **L9. Clips Funded's rail answers a hover as Clip Factory's sidebar (owner, 2026-11-29: "why is the hovering effect
  on the side bar in this clips funded slower than clip factory? fix it and make it as performant as clip factory's").**
  Its CSS was not slower (160 ms against the sidebar's 260 ms): each hover repainted the rail's glass under the row
  (its large soft bevel and sheen shadows, and on main its lens with a 28 px blur inside the filter). Now a row's hover
  light is a layer of its own that only fades (`::before`, opacity, `will-change: opacity`), with the sidebar's exact
  timing (`--dur-2`, `--ease-out`), so the rail is never repainted on hover. Measured with a pointer sweep (8 rows,
  6 rounds, 1440 px): Chromium 60 fps in both apps before and after, event-to-paint p95 Clips Funded 40-56 ms before,
  24-48 ms after (Clip Factory 48-56 ms); WebKit (Playwright) 17 ms median frames in both, worst frame 19-29 ms before
  and 24-27 ms after (noise; Playwright's WebKit paints no backdrop blur, so the Mac app's cost is not measured here).
- **L10. The see-through window is drawn one way on every frame (owner, 2026-11-29, Review in the Mac app: "When I
  scroll the image or in the sidebar, it's just bugging out. Sometimes it's clear, sometimes it's darker... I cannot
  tolerate any bugs in the application whatsoever").** Cause: in WKWebView every `backdrop-filter` is a native backdrop
  layer, and WebKit regroups and re-samples them as content scrolls under or past them (the review cards, the playing
  video, the setup rail, the update bar, the switch and the Live chip over the sidebar), so a pane was drawn one way on
  one frame and another on the next: a dark solid green, then clear. #238 took the sidebar's own filter away, but the
  ones around and over it stayed. In this look no web filter can see the desktop (it is behind the page, under the
  window's own glass), so they only ever blurred the page's own transparent backdrop. Now nothing on the page draws one
  there (`html.see-through body *`, both apps; Clips Funded's own pages already drew none). The switch family's
  `brightness(0.9)` is the same pixels as a 10 % black under its fill, so there its black fill `a` is drawn as
  `0.1 + 0.9 a`: every word keeps the AA its tests work out. `e2e/see-through-still.spec.ts` (WebKit and Chromium):
  no filter anywhere, and the sidebar and the setup rail keep one look over 16 scrolled frames.
