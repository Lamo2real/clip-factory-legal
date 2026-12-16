## 98. The reel look, made the app's own (owner request, 2026-12-16)

The owner (16 Dec): "make sure to use the same UI and UX and animations as the video but make sure its tailored
towards my app and add a navbar if its for iphone 17 and other monitors should use side bar or top bar make sure its
using the skills we have installed this week and all other skills as well. And the UI and the UX should follow and use
the skills that I have in order to make it as good as possible and un-AI sloppy as possible. It should be really
professional, like a meta developer has developed it."

The direction: the edit bay at night. Build from dark, one accent thing at a time, numbers count up, then hold still.
The signature is **the slate**: step dots over a big mono step number, wherever there are real steps and nowhere else.
This section lands in parts: §98.0 to §98.2 (the tokens and the shared parts, nothing on screen changes yet) first;
each screen's part adds its own subsection (§98.3 the navigation per device, then the screens). ADR-163 to ADR-165.

### 98.0 What this wins over

§98 wins over the older lines it names, and only those: §59 for numbers only (figures, step numbers, counts,
timecodes, scores, tags, tab labels and tiny captions use the mono face; every title and body text stays Fugaz One
and Fraunces); §61's button radius once the screens move (buttons R3 18, the pill stays for the switch, Glide tracks,
tags and the tab highlight); §79's M-tokens are **extended, not replaced**; the "icons only" nav lines of §11
(line ~532) once §98.3 lands (every icon gets its word); §84's phone setup pill once §98.3 lands (the setup chip).
Kept without change: the glass engine (zero blur, no tint, no backdrop saturate), the text floor `--fs-xs`, no edges
at rest, the plain arrow cursor, still page changes, both calm switches, the "!" in celebration toasts (stamps never
have one), the background's current drift (the stage goes under it), Clips Funded's own orange `#FF8A3D`, the
posting defaults and auto-posting, and the separate accounts of each app.

### 98.1 Tokens

In `web/src/styles/tokens.css`, next to the §79 family; every older name keeps its value until its file moves. Phones
first; the `min-width: 1024px` block holds the computer sizes. Every token is in `docs/UX_DESIGN_SYSTEM.md`.

* **T1. The mono face.** `--font-num`: JetBrains Mono (OFL, the npm package `@fontsource-variable/jetbrains-mono`,
  imported once in `web/src/main.tsx`, its Latin file precached), then the system monospaces, then Fraunces.
  `--num-figures: tabular-nums lining-nums` on every use, with the dotted zero kept (`"zero" 0`). Weights: 500 for
  labels, 600 for figures, 700 for the slate number and the stamp (the §89 scale has no 800).
* **T2. Type scale.** `--fs-tab` and `--fs-cap` are `var(--fs-xs)` (0.78rem, the kid-proof floor; the direction's
  11 and 12 px go up to it), `--fs-meta` `var(--fs-small)` (14), `--fs-title` 22 / 24, `--fs-page` 32 / 40,
  `--fs-figure` 48 / 56 (a count stat), `--fs-slate` 40 / 56 (the slate number), `--fs-hero-figure` 72 / 96 (one per
  app at most). The direction's names `--fs-stat`, `--fs-hero` and `--fs-body` were already taken with other values,
  so the new ones are `--fs-figure` and `--fs-hero-figure`, and body stays `--fs-body` 1rem.
* **T3. Colour.** `--cta-flat` (`--vermilion-deep`, white on it 5.68:1) and `--cta-flat-hover` `#d2301f` for the one
  main button's flat fill (the old gradient `--cta` keeps its value until the screens move); `--stage` `#070a09`,
  `--stage-floor` and `--stage-lamp` (the still desk, its green floor light and one record light); `--dot-off`,
  `--dot-done`, `--dot-now`; `--cell-off`, `--cell-on`; `--bar-off`; `--accent-plate` `rgb(42 14 8 / 0.92)`;
  `--accent-glow` (a fixed 18 px glow; only its opacity ever moves). `--ink-meta` is **not** added (captions stay
  full bone and get their hierarchy from size).
* **T4. Measured** (`lib/background.ts` through the one 0.80 smoke, `web/test/glassInk.test.ts`):
  vermilion on a pane over the stage 3.68:1 (large text only: the slate number and figures); over a white picture
  1.76:1, so there the slate number is bone and the current dot keeps the accent; `--vermilion-light` on the accent
  plate 6.56:1 over the stage and 6.32:1 over white; bone at 0.6 on a dimmed card 3.09:1 over white, so a pick dims
  its cover only, never its words; the direction's `--dot-off` 0.18 was 1.49:1 over white, so `--dot-off` and
  `--bar-off` are bone 0.55, the least at 3:1 over both.
* **T5. Spacing** `--g1` to `--g16` on a 4 px grid (4, 8, 12, 16, 20, 24, 32, 40, 48, 64). The older `--s*` codes stay.
* **T6. Radii.** No new radius token: the radius test allows only the R codes. The 28 tile's 8 is written
  `calc(var(--r8) - var(--s7))`, the 96 tile's 20 `calc(var(--r5) - var(--s6))`, a cell and a bar top a literal 2 px.
* **T7. Motion.** `--stagger-list` 60, `--stagger-hero` 120, `--stagger-bar` 30, `--cell-step` 10 ms,
  `--ease-count` `cubic-bezier(0.25, 1, 0.5, 1)` and `--t-count` 750 ms. `useCountUp` gets `ease: "count"`
  (750 ms on that curve, landing on the exact value); its default stays `--ease-move` over 600 ms.

### 98.2 The shared parts

`web/src/components/reel/` and `web/src/styles/reel.css` (imported once in `main.tsx`); nothing mounts them yet.
Clips Funded gets its own twins on its own tokens; neither app imports the other's (ADR-76). Each part's anatomy,
sizes and states are in `docs/UX_DESIGN_SYSTEM.md` ("The reel parts") with a spec sheet in `docs/design/reel/`.

* **P1. StepDots.** 3 to 11 dots (8 px, 10 on computers, 6 in a chip): done bone, now vermilion, not reached a faint
  fill, failed vermilion-deep with a notch. `role="img"` with "Step 3 of 5: Cut"; the mono `03/05` or the step name
  is always beside it. Only the dot that becomes current moves (140 ms).
* **P2. SlateHeader.** Dots, then the number `03` with `/05` (`--fs-slate`; bone, and vermilion only with `accent`
  when the slate is the screen's one accent thing with no main button showing, and then only over the stage), the
  icon tile, the title, a mono caption; or the compact row (dots and `03/05`, then the title and one
  word). Its build: dots and number at 0, tile +120, title +200, caption +260 ms.
* **P3. CountStat.** A mono label, the figure (scaling down with its own width, so it never runs off), the change in words with ▲ (leaf) or ▼ (vermilion-light). No
  sparkline, icon or bars inside it. It counts up from 0 the first time it is seen in a session (`lib/seenStat.ts`:
  IntersectionObserver plus sessionStorage), 750 ms on `--ease-count` from bone 0.45, then changes roll (`Roll`). The
  figure is `aria-hidden`; a hidden line holds the label and the final value.
* **P4. IconTile** 28, 40, 44, 56 and 96, the row glass, no border or shadow; a platform's mark keeps its colours.
* **P5. Tag** 28 tall, mono, never tappable; one accent tag per view at most (`--vermilion-light` on the plate).
  **Caption**: mono `--fs-cap`, one line, at most six words.
* **P6. Stamp.** UPLOADED, POSTED, ALL SET, SAVED or COPIED, mono 700 uppercase on the accent plate, turned −8°,
  **no border** (the no-edges tests read the CSS), from celebrate +200 ms to the end of `--t-celebrate`. At most one
  per view, never over the button that caused it, `aria-hidden`. Calm motion: none. No "!".
* **P7. BuildIn.** Items rise in 60 ms apart (the 9th and later with the 8th) only when data **arrives** after the
  list is on screen, or on a mount the caller marks as the first load. A page change, a re-render with the same
  keys, a filter or a sort never plays it. `stagger="none"` for a recap row.
* **P8. FillGrid.** A real count only: one cell per unit up to 120, else 1/120 each; rows of 6 on a phone and 12 from
  768; the newest cell vermilion; 10 ms a cell, at most 600 ms, 200 ms after its counter. `aria-hidden`.
* **P9. PickOne.** Pick-one (`radiogroup`) and pick-any (`group` of checkboxes: Review's Upload to stays pick-any).
  Arrow keys move, Space or Enter picks. A pick lifts the card (`--selected`) and flashes the glow once (140 in, 400
  held, 360 out), then a vermilion dot rests at its top right. Pick-one dims the other covers to 0.6, never their
  words; pick-any dims nothing.
* **P10. BeatBars.** One real series (moment scores, or money per day), neutral bars with the beats vermilion, a
  baseline, at most 3 ticks, no gridlines; the caption, then a timeline with a ring per cut (44 px tap targets that
  open the clip). `role="img"` with a summary and a hidden table of the beats; a tip on hover or tap. The timeline
  is a 2 px fill drawn by its scale; each ring is an SVG stroke, which the edge scan already skips (`e2e/edges.ts`
  reads no element inside an `svg`), so `edges.ts` needs no opt-out. The figure is marked `data-edge-ok="chart"`.
* **P11. IsoSlab.** Three isometric layers (video, moments, clips): empty still; loading the layers fade in and the
  top one sweeps while loading (a live loop, M8); done the done tick draws. `role="img"` with its state in words.
* **P12. Navigation class.** `lib/navClass.ts` `useNavClass()` works out `tabbar | rail | sidebar` from the size and
  the pointer (DESIGN_DIRECTION §6; 402×874 and 874×402 on a phone are the tab bar, 768×1024 the rail, 1440×900 the
  sidebar, 1440×540 the rail) and re-runs on resize and rotation. §98.3 writes it to `<html data-nav>`.
* **P13. Calm motion.** Under both switches every part shows its end state at once: no stagger, no count-up, no
  flash, no sweep (a still lit layer), no stamp.
