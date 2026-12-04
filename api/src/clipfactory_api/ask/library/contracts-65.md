## 65. Hover on glass: light, never a move (owner request, 2026-12-04)

The owner, of the round back button on Library's week (a Mac screenshot showing it split by a hard vertical edge on
hover): "i dont like this hover effect that it has can you make it more astetically pleasing in a different manner".

- **H1. The cause was a bug.** The hover grew the button (`scale(1.06)`, and `scale(0.9)` when pressed); the same
  lifts (`translateY(-2px)`) and presses moved Jobs' rows, Settings' tree and branch cards and the setup cards. A glass
  surface's lens copy is fixed to the window (§63 G12), so a transform on the glass itself shifted the copy against
  its frame and split it along a hard edge. Clips Funded's glass never moved on hover.
- **H2. Glass never moves, grows or shrinks on hover or press.** Round buttons (`.icon-btn`): the whole circle's grey
  lightens a step (`--glass-smoke` 0.80 to 0.75, a registered number so it eases; on the CPU lens an even soft white
  light of the same strength), a soft rim light and a soft outer glow (`--hover-glow`) catch it, and a week arrow's
  chevron nudges 2 px its way. Glass cards: their grey stays (every word keeps AA), a brighter rim light
  (`--light-rim-1-hover`), the glow and a deeper shadow lift them. Pressing dims the grey a little (0.84).
- **H3. Calm and safe.** Eased slow in, slow out; only under `@media (hover: hover)`, so touch never keeps a stuck
  hover; calm motion keeps the light and drops the nudge and the easing. No crisp line, no box, no colour, no cursor
  CSS; the top layer stays the brightest.
- Tests: `web/test/background.test.ts` (no hard lines), `web/e2e/contrast.spec.ts`, `web/e2e/settings-tree.spec.ts`,
  `web/e2e/audit-shell.spec.ts`, `web/e2e/glass-scroll-lock.spec.ts`.
