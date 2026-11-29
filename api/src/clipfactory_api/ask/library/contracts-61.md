## 61. Dimensional system and drawn motion, both apps (owner request, 2026-11-29)

ADR-118. Sizes are tokens; entries are drawn.

The owner asked to apply the dimensional-drawing and dimensional-drawing-motion principles (dimensional-drawing by Enes
Ozturk, MIT) to every suitable part of Clip Factory and Clips Funded, with no bugs. The apps keep their own colours,
Clip Factory's bottle-green see-through liquid glass (§60), Clips Funded's palette and the shared fonts (§59). Only the
drawing sheets in `docs/design/drawings/` are monochrome. Only geometry (spacing, sizes, radii, border widths,
shadow geometry), touch targets and motion change; no glass recipe changes.

**Sizes (`web/src/styles/dimensions.css`, loaded by `main.tsx` right after `tokens.css`)**

- **D1. One code per size.** S spacing (S1 to S16), H heights (H1 to H10), Z squares, I icons, B / BW / B2 borders,
  W widths, R radii, T touch, V1 viewport margin, MH max height, L1 to L4 shadow geometry (Y offset, BL blur, SP
  spread) and their envelopes. A sheet's code is the same token in lower case: `S1` is `--s1`. A screen that needs a
  new size adds a token; it never writes a new bare length (drawing positions, logo sizes and centring margins excepted).
- **D2. Two scopes.** Clip Factory's values (and every shared one) are on `:root`; Clips Funded's own values are on
  `.stories-app` (S1, B, W6, R1, R3, R5, R8, L1 to L4), in Clips Funded's own lazily loaded
  `web/src/stories/styles/dimensions.css` (Clip Factory's first download never carries them, §45.17). Derived tokens
  are declared on `:root` and again on `.stories-app` there, so they work out again with Clips Funded's values. B is 1 in Clip Factory and 0 in Clips Funded (its edge is painted inside
  the box); `--bw` (1 px) is what border and outline declarations write, so no box moves.
- **D3. Derivations (tested in both scopes).** R2 = R1 − B − S6 (CF 27, CS 14); R6 = R5 − B − S6 (19 / 14); R7 = R3 −
  S7; R10 = R3 − S6; R11 = R5 − S7; R4 = h ÷ 2 (pills, written 999); H10 = H9 − 2·S6; H1 = H2 = 2·S1 + H3; MH = 100dvh
  − 2·V1 (100vh fallback); E1 = BL + SP − Y (room above), E2 = BL + SP (each side), E3 = BL + SP + Y (below). A
  scroller or clipping parent leaves E2 at its sides and E3 below its last card, so no shadow is cut; a floating layer
  plus its envelope fits inside MH.
- **D4. Nested corners.** A child that truly hugs its parent's corner (its edge within twice the inset of the corner)
  has radius R_outer − B − inset; other children keep their radius. The radius ladder is Clip Factory 34 / 26 / 18 / 12
  (R1 / R5 / R3 / R8), Clips Funded 20 / 20 / 14 / 10.
- **D5. Touch.** T1 = 44 is the least tap target everywhere, T2 = 48 on phones (< 768 px); TC is the one in force at
  the width. A drawing smaller than the target grows its hit area (padding, `min-height`, an `::after` with a negative
  inset). No target ever shrinks.
- **D6. Viewport.** V1 is 12 on phones and 14 from 768 px (the sidebar, Clips Funded's rail, the tab bars' sides).
  Phones stay edge to edge: no top band (V1t = 0 on phones).
- **D7. Page width and gutters follow the code.** W6 is 1240 in Clip Factory and 1180 in Clips Funded; the page
  gutter is `clamp(16px, 3.2vw, 36px)`.
- **D8. Slots.** Every row in a drawing is HUG (sized by its content), FLEX (takes the rest, may shrink with
  `min-width: 0`) or FILL (the full width of its parent), with at least S4 between a FLEX and a HUG slot.
- **D9. Snaps.** Only the snaps the spec lists move a value, each by 2 px or less (18 → 20, 3 → 4, 5 → 6, 7 → 8,
  22 → 24, 46 → 48, `--r-xs` 10 → 12, the +1 nested fixes). Layouts stay where they were.
- **D10. Shared parts.** A component used by both apps (Toasts, Sheet, Dropdown, Glide, the drop layer) takes the host
  app's tokens. The workspace switch and the Live chip use their own shared tokens (`--r-ws`, `--r-ws-in`) and stay
  pixel-identical in both apps (§45.38).

**Motion (`web/src/styles/draw.css`, `web/src/lib/drawIn.tsx`)**

- **M1. One thing leads.** Each sequence has one leader; the next part starts when it is 50 to 75 % done.
- **M2. Curves.** Movement, scale and strokes use `--ease-move` (`cubic-bezier(0.65, 0, 0.35, 1)`, slow in and slow
  out); fades use `--ease-fade` (`cubic-bezier(0.16, 1, 0.3, 1)`). A layer that moves and fades runs two animations,
  one per property. Linear only for a countdown (the Undo timer) and a line's first 12 % show ramp.
- **M3. Durations.** `--dur-scrim` 160, `--dur-fade` 200, `--dur-lift` 360, `--dur-draw` 600, `--dur-draw-long` 900 ms;
  `--stagger` 50 ms, `--stagger-draw` 80 ms, capped at `--stagger-max` 200 ms (a nested list caps its whole wait at
  it), so every arrival has landed by 560 ms; a layer starts `--lift-y` 12 px low and moves alone (no scale), so a
  control is never under its touch floor mid-lift. A glass surface (or anything holding one) lifts on its transform
  alone, at full strength from its first frame, so a page never goes see-through as it opens (§20.16).
- **M4. No bounce.** Nothing overshoots on surfaces, cards, lists, toasts, bars, hovers or presses. Kept on purpose:
  the send flight and the action glyphs (§19, §20), a refused drop's shake, and the story engine's motion inside
  Clips Funded's videos.
- **M5. Strokes before fills.** A line draws (`pathLength="1"`, dash offset 1 → 0) and its fill fades in after 60 % of
  the stroke; dots and words fade in after the last line.
- **M6. Layers lift in order,** bottom to top, so the brightest (top) layer arrives last. Sheets: the scrim fades,
  the sheet lifts, then its header, then its rows. Toasts: one moves at a time and the Undo timer starts once it
  has landed. Update bar: the bar, then its words, then Later, then Reload.
- **M7. Pure and interruptible.** Motion is a function of time: CSS transitions or Web Animations from the current
  value, never a frame loop writing styles React owns. Confetti and the star burst step by elapsed ms.
- **M8. Cheap.** Only `transform` and `opacity` (plus `stroke-dashoffset` and `fill-opacity` on small SVGs) animate;
  never width, height, top, left, margin, padding, filter, backdrop-filter, clip-path or box-shadow on a large area, and
  no lasting `will-change`. Progress fills move by `scaleX` on `--ease-move`. Scroll stays at 60 fps.
- **M9. Glass stays live.** An entry animation runs on the glass surface itself, never on a wrapper around it, and
  fills `backwards` only (never `both` or `forwards`): a finished opacity animation would keep the parent as the
  backdrop root and the glass would stop blurring the page.
- **M10. Once per arrival.** Lists lift on first arrival only, never on re-render, a filter or sort change or scroll,
  and only the cards on screen take a turn; a card added later shows at rest.
- **M11. Calm motion.** The OS's reduced motion and the app's own switch (`html.reduce-motion`, `lib/motion.ts`,
  `calmNow()`) both show the end state at once: no draw-in, lift, stagger or slide.
- **M12. Sounds and cursor.** Motion never plays a sound (taps only) and never changes the cursor.

**Where it is used**

- **U1. Draw-in** only on small SVGs and never on brand marks (ClipMark, PlatformMark, the workspace mark): ticks and
  done checks, empty-state icons, the drop glyph, the setup and bank rings, the update bar's spark, Get the app's
  device glyph, the performance lines, the watch line and sparklines, the Money card's sparkline.
- **U2. Lift** on cards, rows and sections in reading order across Home, Jobs, the job page, Review, Library, This week,
  the Clip page, Money, Get paid, Your bank, Campaigns, the finder, Settings and setup, and in Clips Funded's screens;
  bars grow from their baseline (Money's chart). The sidebar's collapse is not changed in this round.
- **U3. The clip film.** At the top of Review's "Checks before posting" fold, "How a clip works": a 3.6 s drawing of
  one review card (outline, 9:16 video, name and main button, then the words "Video", "Name", "Post" on leader
  lines, holding to 3.6 s). It plays the first time the fold is opened on this device, then shows its last frame;
  Replay (44 px, 48 on phones) plays it again; closing the fold stops it. No sound. Calm motion: the last frame, no
  Replay.
- **U4. The sheets.** `docs/design/drawings/` holds the monochrome spec sheets (`index.html` shows all twelve and the
  10 s anatomy film, `README.md` maps the codes). Changing a token changes its sheets in the same PR.
- **U5. Tests.** `web/test/drawIn.test.ts` (curves, purity, no overshoot, compositor-only keyframes, both calm
  switches), `web/test/designTokens.test.ts` (radii come from the scale, every code is defined),
  `web/test/styleFloors.test.ts` and the e2e `settle()` wait (every entry ends within 650 ms).
