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
  when a size changes.
- **L2. Which surfaces.** `app/useLiquidGlass.ts` gives `.lg-on` and `--lg-url` to every surface that drew its own
  `backdrop-filter`: `.glass` panes, `.btn--glass`, `.chip`, `.ws-switch`, `.ws-round`, the Live chip, `.ws-menu`,
  `.drop-layer--clips`. Glass inside glass and the title plates stay as they are. The switch bends the same in both
  apps (§45.38 holds).
- **L2a. Clips Funded.** `stories/glass/lens.ts` runs the same primitive on its own glass (`.is-liquid`,
  `--st-lens-url`): cards, heroes and the rail in every look, and every other surface where its own filter blurs;
  bars, sheets, the top bar, the pinned action bar and the drop layer first. Same budget (12 surfaces, 2.5 windows;
  was 6 rims). The filter only bends and lights: each surface keeps its own tint (the old veil inside the filter and
  `--st-tint-lens` are gone), and the dimming comes after the lens, so every floor measured over white holds. Tokens
  as Clip Factory's (heroes spec 0.48). WebKit: `--st-blur` 32 to 14 px, `--st-blur-float` 40 to 20 px, a stronger
  bevel and `--st-refract-edge`. Details in its GLASS-CONTRACT.md.
- **L3. Where it runs.** Chromium (`html.refract`: Chrome, Edge, the Windows app). Not in the desktop window's
  see-through look (the desktop is behind the page), not with reduced transparency or more contrast.
- **L4. Budget.** At most 12 surfaces and 2.5 window areas bend on one screen, none over 1.4 MP. Bars and floating
  layers come first (sidebar, tab bar, top bar, update bar, setup rail and bar, Ask launcher and panel, sheets,
  toasts, Money's dock, the switch, its list, the Live chip), then the page's surfaces in document order. Never chosen
  by scroll. Past the budget a surface keeps CSS glass. At most two new maps are drawn a frame, and drawn maps are
  kept for when a page comes back, so a page load never hitches. Measured (GPU Chromium, 1440 px, scrolling Home,
  Library and Review with the backdrop moving): 60 fps, the same as the old blur.
- **L5. Tokens, top layer brightest.** `html.refract .lg-on.lg-on { backdrop-filter: var(--lg-url) var(--lg-tail) }`;
  each surface keeps its own tail (saturate, brightness), so every contrast worked out for it holds. Panes: band 34,
  depth 16, mag 12, frost 1.5, spec 0.42. Bars the page scrolls under: frost 5, spec 0.5. Floating layers: band 36,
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
