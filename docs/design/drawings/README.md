# Dimensional drawings

Spec sheets for the main parts of both apps, drawn in the Apple style: one monochrome title block and one dense
drawing sheet per part. They show **how a part is built**: its slots, spacing, heights, radii, layers and shadow
room. They do not show content. Every size is a named variable, never a bare number. When the source does not define
a value, the sheet says `[TBD]` instead of guessing.

Only the sheets are grey. The app keeps its colours, Clip Factory's bottle-green see-through glass, Clips Funded's own
palette and its fonts.

Open [index.html](index.html) to see every sheet on one page. It starts with a 10 second anatomy film of the review
card: lines draw in, the camera pulls back, the layers lift into an exploded view and the full sheet resolves. With
reduced motion turned on, it shows the last frame and plays only when you press **Play**.

## The sheets

| App | File | Drawing | Dwg no. |
|---|---|---|---|
| Clip Factory | [cf-card.html](cf-card.html) | Content card (list row and media card) | UI-CARD-001 |
| Clip Factory | [cf-sheet.html](cf-sheet.html) | Sheet (modal, scrim, viewport placement) | UI-SHEET-001 |
| Clip Factory | [cf-sidebar.html](cf-sidebar.html) | Navigation rail and phone tab bar | UI-NAV-001 |
| Clip Factory | [cf-buttons.html](cf-buttons.html) | Buttons and chips | UI-BTN-001 |
| Clip Factory | [cf-glide.html](cf-glide.html) | Pick-one bar with the sliding highlight | UI-SEG-001 |
| Clip Factory | [cf-review.html](cf-review.html) | Review card | UI-CARD-010 |
| Clips Funded | [cs-card.html](cs-card.html) | Content card | UI-CARD-002 |
| Clips Funded | [cs-sheet.html](cs-sheet.html) | Sheet | UI-SHEET-001 |
| Clips Funded | [cs-rail.html](cs-rail.html) | Navigation frame (rail, top bar, tab bar, more sheet) | UI-NAV-002 |
| Clips Funded | [cs-buttons.html](cs-buttons.html) | Controls (buttons, pills, chips, switch, pick-one track) | UI-CTRL-002 |
| Clips Funded | [cs-review.html](cs-review.html) | Queue card | UI-CARD-011 |
| Both | [shared-switch.html](shared-switch.html) | Workspace switch (identical in both apps, CONTRACTS §45.38) | UI-SWITCH-001 |

## How the codes map to `web/src/styles/dimensions.css`

A code on a sheet is the same token in the stylesheet, written in lower case with two dashes: `S1` is `--s1`, `H6` is
`--h6`, `R2` is `--r2`.

| Code | Means | In dimensions.css |
|---|---|---|
| S1 to S16 | Spacing (S1 container pad, S6 inner inset, S7 control inset) | `--s1` … `--s16` |
| B, BW, B2 | Border a nested corner must clear; the width to write; focus ring | `--b`, `--bw`, `--b2` |
| H1 to H10 | Heights (H3 action, H5 input, H6 main button, H9 tab bar) | `--h1` … `--h10` |
| Z1 to Z8, I1 to I6 | Square sizes and icon sizes | `--z1` … `--z8`, `--i1` … `--i6` |
| W1 to W11 | Widths | `--w1` … `--w11` |
| R1 to R11 | Radii. Nested: R2 = R1 − B − S6. Pill: R4 = h ÷ 2 | `--r1` … `--r11`, `--r-ws`, `--r-ws-in` |
| T1, T2, TC | Touch minimum (44, phones 48, the one in force) | `--t1`, `--t2`, `--tc` |
| V1, MH | Viewport margin; max height MH = 100vh − 2·V1 | `--v1`, `--v1t`, `--mh` |
| Y, BL, SP | Shadow offset, blur, spread of a layer | `--l1-y`, `--l1-bl`, `--l1-sp` (L1 to L4) |
| E1, E2, E3 | Shadow room: E1 = BL + SP − Y (top), E2 = BL + SP (side), E3 = BL + SP + Y (bottom) | `--l1-e1` … `--l4-e3` |
| HUG, FLEX, FILL | Slot behaviour: sized by content, takes the rest, full width of the parent | not a token |

Clip Factory's values sit on `:root`. Clips Funded's own values sit on `.stories-app` (B = 0 there, because its edge
is painted inside the box). Derived tokens such as `--r2` and the envelopes are worked out again inside
`.stories-app`. Some sheets also use local codes for one part only (for example `WM` media width, `HC` checks row,
`G1` column gap on the review card); each sheet's own tables define them.

## Editing

Each sheet is a standalone HTML file: change the numbers in its script and its tables together. `index.html` is
generated from the twelve sheets: it copies each title block, SVG and script in, scopes the CSS under `.s-<sheet>` and
renames the SVG ids (`<sheet>-sh1`, `<sheet>-ar`, `<sheet>-hat`) so nothing collides. Rebuild it after editing a sheet.

## Credit and licence

The drawing method, the drawing kit and the motion film are adapted from **dimensional-drawing by Enes Ozturk, MIT**
(the `dimensional-drawing` and `dimensional-drawing-motion` skills). The MIT credit is kept in a comment at the top of
every sheet and of `index.html`.
