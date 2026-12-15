## 85. Type, spacing and colour come from the tokens (2026-12-14)

Under the owner's request to finish the project and meet the business requirements (UX-01, the design system). A
design audit found sizes, weights and colours written by hand beside the tokens. Visual only: no screen, word or
stored shape changes.

- **T1. Font sizes are tokens.** In `screens.css`, `settings.css`, `setup.css`, `help.css`, `ask.css` and `bank.css`
  every font size is a `--fs-*` token, a size in `em` relative to its parent, or `1rem` on an input (so iOS never
  zooms it). Off-scale sizes snap to the nearest step. Big numbers and the Review hook keep their sizes as new tokens
  in `tokens.css`: `--fs-hook`, `--fs-stat`, `--fs-stat-wide` and `--fs-number`.
- **T2. Weights on the scale.** 800 becomes 750 and 550 becomes 600 in those files.
- **T3. Spacing.** Home's money, followers and hit tiles pad by `--s1`; the hero's gap is the page gap `--s16`.
- **T4. Colour.** New `--amber` (`#f6c945`) and `--amber-rgb`: the days-left ring's warn fill uses it
  (`--tint-amber` keeps its written rgb, which a contrast test reads). The ended ring's track uses `--vermilion-rgb`.
- **T5. Words.** The money goal's "or" is lowercase at weight 650 with no tracking. Ask's Sources title and the Live
  pill on Following have no letter-spacing.
- **T6. Motion names.** `--ease-spring` is `var(--ease-pop)` and `--ease-settle` is `var(--ease-out)`: one curve
  each, the same values as before.
- **Unchanged:** Ask's bouncing thinking dots (the contract asks for them), the glass, the cursor, Glide and celebrations.
- Tests: `web/test/typeTokens.test.ts` fails on a literal font size, an 800 or 550 weight, or a hand-written amber or
  ended red in those files. See [ADR-150](DECISIONS.md#adr-150-font-sizes-are-tokens-checked-by-a-unit-test).
