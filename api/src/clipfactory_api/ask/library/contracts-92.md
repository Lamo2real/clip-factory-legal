## 92. Money chart and number displays read right (2026-12-14)

From the design audit's dataviz findings (build plan package 14), under the owner's request to finish the project.
Visual only: no stored shape, route or table changes. Wins over §27.4 and §79 where they differ.

- **D1. A one-app chart takes the colour of the app that has the money.** With YouTube and Facebook picked and only
  Facebook earning, the bars are Facebook's leaf, never YouTube's bone (`appsWithMoney`, `MoneyChart.tsx`).
- **D2. Tabular digits by box.** The owner's faces (Fugaz One, Fraunces) carry no tabular figures, so
  `tabular-nums` did nothing. Every digit of a `Roll` (at rest and while rolling) and of the Money count-up sits in a
  box `--digit-w` wide, centred (`.dg`, `styles/roll.css`). `--digit-w-display` is 0.67 em (Fugaz One's widest digit
  is 0.661 em) and `--digit-w-ui` 0.74 em (Fraunces's widest is 0.731 em at wght 900, opsz 9), measured from the font
  files. The count-up is held at its final width from the first frame by empty, unread ghosts (`CountFixed`); its
  text stays the number. The fonts are unchanged.
- **D3. Bars stand on the baseline.** Only a bar's top corners are rounded (`topRoundedBar`); in a stack only the
  highest piece that is really there. A stacked day the apps are still counting keeps the faint "partial" look.
- **D4. Each app's part.** With two apps' money the tip and "Show as a list" give each app's part
  ("YouTube $1.69, Facebook $0.20").
- **D5. "Top day" (or "Top week")** is written before the highest amount over the chart.
- **D6. The change chip says what it compares with:** "vs last 30 days" (or 7) beside the pill, in the quiet ink.
  Not for New. The screen reader sentence is unchanged.
- **D7.** KPI cards pad `var(--s9)` all round. Money's title is "Money.".
- **D8. Facebook's leaf in the window and picture looks** is a step lighter (78 % leaf, 22 % white), never a casing
  (no visible edges). Against YouTube's bone the dataviz validator gives ΔE about 17 for normal vision and 13 under
  colour blindness.
- **D9. The watch curve has a crosshair.** A pointer, a tap or the arrow keys pick the nearest point of "How long
  people watch": a thin line, a dot on the curve and a small glass tip ("0:20 · 57% still watching"), mirrored in a
  polite live line. The y-axis labels are centred on their values.
- **D10. Sparklines start at 0** (views from 50 to 100 are not drawn as a climb from nothing). The lines' origin dot
  is the lines' own ink (`var(--line)`).
- Kept: the success sound and the chip's bump, the count-up, the roll and its pop, Glide, the arrow cursor.
- Tests: `web/test/moneyChart.test.tsx` (platforms [youtube, facebook] with only Facebook money, partial stacks, round
  tops, each app's part, Top day), `web/test/moneyDash.test.ts` (`chipVs`, `topRoundedBar`, `appsWithMoney`),
  `web/test/roll.test.tsx` (digit boxes, ghosts), `web/test/perfLines.test.ts` (sparklines from 0),
  `web/test/engagement.test.ts` (`nearestPoint`). See
  [ADR-157](DECISIONS.md#adr-157-tabular-digits-by-box-because-the-owners-faces-have-no-tabular-figures).
