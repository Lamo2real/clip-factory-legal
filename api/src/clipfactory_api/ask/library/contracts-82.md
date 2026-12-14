## 82. Clip Factory's shell on a phone, and a focus ring that reads (2026-12-14)

From the design review of the finish plan (package 10), under the owner's rules: the workspace switch "should be in
the same place no matter what" (§45.38 S1), no band across the top of a phone, ever (§11.1), and kid-proof keyboard
use. Wins over §11.1's phone pill strip, §45.38 S2's known limit and §17.13's phone glass bar.

- **P1. The pill in the top bar's row.** Below 768 px, while the "Set up posting" pill shows, the page starts on the
  top line (`--todo-top: 0`) and the pill sits in Clip Factory's top bar row: 4 px after the logo (which gives the
  pill its name's room), never closer than 4 px to the shell's switch (`--ws-topbar-w`, `layout.css`). Under 375 px
  the logo gives way too. The pill keeps its words and its count ("Set up posting 0/5"), drops its ring and is a step
  smaller (14 px words), still 48 px tall. "All set!" stands in the same place. So the toggle and the Live chip are at
  the same place in both apps with the pill on screen too (`e2e/stories-switch-place.spec.ts`). Once the owner's
  setup is finished the top bar is as before (the brand keeps its name).
- **P2. No band on a phone.** `.setup-todo-bar` is never drawn below 768 px, scrolled or not. The pill floats alone
  on its own float glass; Tab and a `#part` link scroll a control to below it (`scroll-padding-top`). From 768 px the
  strip and its glass bar are unchanged.
- **P3. One switch box.** On a phone `.ws-switch-host--topbar` is as wide as its own two parts (`flex: none`), so its
  box, not only its parts, has the same top and left in both apps.
- **F1. The ring reads by itself.** The global `:focus-visible` outline is bone (2.5 px, offset 0, inside the
  `--focus` shadow's bone band), so where a control's own shadow replaces the shadow ring it still reads on green glass
  and on a vermilion button. The call to action (`.btn--primary`, `.btn--action`) now draws `--focus` in front of its
  own light. Keyboard only: nothing shows at rest or on a tap.
- **F2. Small fixes.** The call to action's shadow is the shared light (`--light-rim-2`, `--light-shade-2`) plus one
  glow whose size never changes on hover. The sidebar's "jobs working" dot wears the progress bar's tip colour
  (`--vermilion-light`), not the call-to-action red. A running timeline step keeps its beat and loses its pulsing
  ring (no rings). The Split screen chip has a 44 px tap area (grown upwards, so it never covers the count's buttons).
  Font sizes in `components.css` sit on the type scale (`--fs-*`; the 16 px field rule stays), and weight 550 is 600.
- Tests: `e2e/phone-shell.spec.ts` (375 and 320 px: the switch host's box is the same on `/` and `/stories` with the
  pill in the row, clear of the logo and the switch; no band at any scroll; Tab onto Make clips shows the bone outline
  and the `--focus` ring); `e2e/setup-todo.spec.ts`, `e2e/stories-switch-place.spec.ts`, `e2e/edges.spec.ts` (the
  bar's soft edge, now at 800 px). See
  [ADR-147](DECISIONS.md#adr-147-the-phone-setup-pill-shares-the-top-bar-row).
