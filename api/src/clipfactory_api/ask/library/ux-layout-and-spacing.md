## Layout and spacing

Sizes are the codes of the drawing sheets.

- Lengths come from `web/src/styles/dimensions.css`: the same codes as the drawing sheets in `docs/design/drawings`
  (S spacing, H heights, Z squares, B border, W widths, R radii, T touch, V1 viewport margin). Clips Funded's own values
  sit on `.stories-app`. The older names below are aliases of those codes.
- Spacing scale (px): 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 48, 64 (`--s1` … `--s16`). The older `--space-1` …
  `--space-8` (4 to 64) are aliases.
- Radii come from the scale below. Every `border-radius` uses a token (or `calc()` on one for the inner corner of a
  padded box); only hairline bars and tiny thumbs under 8 px, circles (`50%`) and `inherit` stay literal.
  `web/test/designTokens.test.ts` fails on any other hard-coded radius.

| Token | Value | Use |
|---|---|---|
| `--r-xs` | `10px` | Small chips, thumbs and inputs inside rows |
| `--r-sm` | `var(--r8)` | 12 px. Inputs, buttons inside cards, small tiles |
| `--r-md` | `var(--r3)` | 18 px. Cards, chat bubbles, list rows |
| `--r-lg` | `var(--r5)` | 26 px. Panels and glass surfaces (the `.glass` default) |
| `--r-xl` | `var(--r1)` | 34 px. Hero cards and the clip page's big panels |
| `--r-pill` | `var(--r4)` | 999 px. Pills, chips and pill buttons |

- Content max width 1240 px (W6; Clips Funded 1180), centred. Page gutter `--gutter`: `clamp(16px, 3.2vw, 36px)`.
- **One text line down the left of a page.** Panels pad their sides by `--inset`; words that sit loose on the page
  (the page title and its line, breadcrumbs, back links, headings and lines between panels, the review count, a
  skill's meta line) start `--loose-x` in (the panel's 1 px rim plus `--inset`), so their first letter lines up with
  the first letter inside the panels below, in every look and at every width. Cards pad their sides by `--inset` too
  (branch cards, the Home hero, the Get the app banner, job rows, the views total, Library cards, Review cards), so
  their icon tile, thumbnail or first word sits on the same line; the breadcrumb's first word too (`e2e/text-line.spec.ts`
  checks it at 320, 390, 768 and 1440 px). Boxes (panels, buttons, pick-one tracks, the Back pill) keep the page edge.

| Token | Value | Use |
|---|---|---|
| `--inset` | `var(--s1)` | `clamp(16px, 2.6vw, 24px)`. A panel's side padding: where words start inside it |
| `--loose-x` | `calc(var(--inset) + var(--bw))` | Where loose words start: a panel's rim plus `--inset` |
- Grid: one column on phones; cards in rows of 2 from 768 px, 3 from 1100 px (`repeat(auto-fill, minmax(min(100%, 300px), 1fr))`).
- Breakpoints: phone < 768 px, tablet 768–1099 px, desktop ≥ 1100 px.

### Dimension tokens

The codes of the drawing sheets ([docs/design/drawings](design/drawings/index.html), [the code map](design/drawings/README.md)),
with the rules in [CONTRACTS §61](CONTRACTS.md#61-dimensional-system-and-drawn-motion-both-apps-owner-request-2026-11-29).
Values are Clip Factory / Clips Funded (one value = shared); phones first, computer from 768 px.

| Code | Variable | Value | Role |
|---|---|---|---|
| S1 | `--s1` | clamp(16, 2.6vw, 24) / clamp(16, 1.6vw, 28) | container pad (= `--inset`) |
| S2 to S8 | `--s2` … `--s8` | 12, 10, 8, 14, 6, 4, 2 | inner pad, stack gap, least gap FLEX to HUG, lead gap, inner inset, control inset, hair gap |
| S9 to S16 | `--s9` … `--s16` | 16, 20, 24, 28, 32, 48, 64, page gap clamp(18, 2.6vw, 28) | |
| B, BW, B2 | `--b`, `--bw`, `--b2` | 1 / 0, 1, 2 | border a nested corner clears; width to write; focus ring |
| T1, T2, TC | `--t1`, `--t2`, `--tc` | 44, 48, 48 phone / 44 computer | least tap target |
| H3 to H9 | `--h3` … `--h9` | 48, 44, 48, 54, 28, 24, 66 | button, small control, input, main button, chip, badge, tab bar |
| Z1 to Z8 | `--z1` … `--z8` | TC, 48, 56, 64, 24, 28, 32, 40 | icon button, round button, big mark, thumb, tick, small mark, small round, tile mark |
| I1 to I6 | `--i1` … `--i6` | 16, 18, 20, 22, 24, 28 | icon sizes |
| W1 to W11 | `--w1` … `--w11` | 560, 440, 460, 640, 820, 1240 / 1180, 300, 252, 80, 260, 304 | sheet, small sheet, form, reading, wide, page, card least, sidebar, collapsed, folders, setup list |
| R1, R5, R3, R8 | `--r1`, `--r5`, `--r3`, `--r8` | 34 / 20, 26 / 20, 18 / 14, 12 / 10 | container, panel, control, small tile |
| R2, R6 | `--r2`, `--r6` | R1 − B − S6, R5 − B − S6 | a child hugging a container's or panel's corner |
| R7, R10, R11 | `--r7`, `--r10`, `--r11` | R3 − S7, R3 − S6, R5 − S7 | options in a track, a row's corner child, options in a panel track |
| R4, R9 | `--r4`, `--r9` | 999 (h ÷ 2), 6 | pill, tiny |
| R-ws | `--r-ws`, `--r-ws-in` | 18, 14 | the workspace switch, never overridden (§45.38) |
| V1, MH | `--v1`, `--mh` | 12 phone / 14, 100dvh − 2·V1 | distance from the window's edges, max height |
| L1 to L4 | `--l1-y` … `--l4-e3` | Y, BL, SP; E1 = BL + SP − Y, E2 = BL + SP, E3 = BL + SP + Y | shadow geometry and the room it needs |

Slots are HUG, FLEX or FILL. A nested corner is R_outer − B − inset (only for a child that truly hugs the corner).
Tap targets never shrink; a smaller drawing grows its hit area instead.

**Layout inspiration** (the "Sorrel" reference): a big serif italic headline on a green hero card, pill buttons beside
it, a row of cards below, and a rating-style stat block (for example "8 clips waiting · 3 jobs running · 24 posted").
The person in the reference image is not used.
