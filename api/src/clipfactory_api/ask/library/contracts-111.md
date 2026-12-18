## 111. Graphite: a calm, mature palette for Clip Factory (owner request, 2026-12-18)

The owner, on a call (speech to text): "redesign the entire Clip Factory application. To use more of a traditional tone
of style ... the logo and all the fonts should be the same, it's just the color around it that should be different. I
want it to be like a senior meta developer has developed it, with a Nike senior designer almost ... all the buttons,
the navigation bar should be more smooth, it should be very fast ... I shouldn't have to click one button like a
navigation bar button. And then wait 2 3 seconds in order for it to actually navigate. It should be instant."
("Traditional" is read as a classic, neutral, restrained tone.) This § wins over every older colour rule, including
[theme-bottle-green.md](theme-bottle-green.md), §11, §22.3 and §63's backdrop numbers.

* **G1. The colour around the logo changes, nothing else of the brand.** The logo (`ClipMark`, `web/brand/`) and every
  font stay exactly as they are. The logo tile keeps its bone and green (`--logo-tile`, `--green`): they are brand
  colours, not surroundings.
* **G2. The backdrop is Graphite.** Field `#232831` to `#111418` (the radial lift and the 160 degree gradient in
  `glass.css .backdrop`, `BRAND_MESH.field`). Five soft blobs, no green and no red: slate `rgb(74 88 110)` at 0.8,
  steel `rgb(110 122 142)` at 0.4, stone `rgb(128 130 134)` at 0.26, a breath of bone at 0.06 and a deep slate shade
  `rgb(44 52 68)` at 0.6. The two soft lenses glow bone (0.06), not vermilion or leaf. The glass is still the one grey
  smoke (§63 G14), so panes, rows, pills and words are unchanged.
* **G3. One loud colour.** Vermilion stays the call to action and badges only (it was never a surrounding). Success
  green (`--green-leaf`) and amber stay as meanings, never as a surface.
* **G4. The phone's ground.** The body, `theme-color` and the manifest are `#2A303A`, the backdrop's top row as it is
  drawn, so there is still no band across the top (§103 P1).
* **G5. Checks.** The AA maths in `lib/background.ts` works out the veil from the new mesh: the lightest spot is
  lower than before (luminance 0.232, was 0.252), so every pane keeps AA. `BRAND_BRIGHTNESS` is 0.90, what shows
  through a pane 0.72. Glass, `<Glide>`, celebrations and click sounds are kept; none clashes with Graphite.
  Clips Funded (`web/src/stories/`) keeps its own colours.
* **G6. Tap to page is measured on the real app.** `lib/tabTiming.ts` keeps, as numbers only, the time from a press on a
  sidebar or bottom-bar tab to the lit tab (`lit`) and to the page in place (`page`) in `window.__cfTabTimes` (last 50).
  A page whose code has not arrived in 120 ms shows its skeleton at once instead of leaving the old page up.
  Targets: under 100 ms on a computer, under 200 ms on a phone. Measured on the mock app with `scripts/measure-tabs.mjs`
  (WebKit, 300 ms per call): page 48 to 95 ms on both sizes, the tab lit in 13 to 15 ms.
