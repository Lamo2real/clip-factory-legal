## 59. One type pair: Clip Factory uses Clips Funded's fonts (owner request, 2026-11-29)

The owner (29 Nov): "I like the font combination, the exact same font on the exact same places for clips funded. I
want you to use those and implement them for and overwrite the font that we use currently in Clip Factory. Please do
that right away." Wins over §45.39's "Clip Factory keeps Inter and Times" and its loading rule. ADR-116.

* **T1. Role for role.** Clip Factory's font tokens (`web/src/styles/tokens.css`) are Clips Funded's own stacks
  (`web/src/stories/styles/glass-tokens.css`), so the same kind of text uses the same font in both apps:

  | role | Clip Factory before | now (both apps) |
  |---|---|---|
  | Large text: page titles, hero, H1 and H2, big numbers, card titles and hooks, empty-state titles (`--font-display`) | Times New Roman / Tinos, often italic | **Fugaz One** (one upright weight), as `--st-font-display` |
  | Smaller text: body, H3, labels, buttons, chips, captions, inputs, hints, toasts, small numbers (`--font-ui`) | Inter Variable | **Fraunces** (variable weight and optical size), as `--st-font` |
  | The logo: the "C" mark, "Clip *Factory*", "Clips *Funded*" (`--font-mark`, new) | Times New Roman / Tinos, italic "C" and second word | unchanged: Times New Roman / Tinos, as `--st-font-mark` |
  | The workspace switch and its Live chip (`--font-shell`, new) | Inter Variable | unchanged: Inter Variable, the same in both apps (§45.38) |

  Sizes, weights, colours and layout stay as they were, with three fixes for the wider face: Home's hero line takes
  Clips Funded's own hero size (`--fs-hero` = `--st-fs-hero`), so on a tablet it no longer pushes Home's "All jobs"
  under the Ask button; the clamped Fugaz One hooks (`.week-card__hook`, `.lib-card__hook`) get a line height of 1.35
  (Fugaz One's ascent and descent come to about 1.46 em) so the clamp never cuts their last line's tails; and the Live chip (`.live-dot`) keeps the switch's Inter
  everywhere, so it is the same chip whether Clips Funded is on or off. Both faces are roman only, as in Clips Funded: the words
  that were set in italic in a heading, a hook, a quote or a date (`<em>` in page titles, `.swash`, the review and
  library hooks, the week quote, the help panel title, `.md__img`) are upright now; only the logo keeps its italics.
* **T2. One copy, loaded once.** The faces are declared once, in `web/src/styles/fonts.css` (moved from
  `web/src/stories/styles/`), which `web/src/main.tsx` imports into the main stylesheet, so they are on the page
  from the first paint in both apps and no face ever arrives while either app is on screen; `index.html` preloads
  `Fraunces-latin.woff2` and `FugazOne-Regular.woff2`. The files stay where they were (`web/public/fonts/stories/`,
  the folder name is internal: ADR-85), precached by the service worker. `web/src/stories/fonts.ts`
  (`addStoriesFonts`) is gone: Clips Funded's look does not change. The faces carry no `--st-` name or `st-` class,
  so ci.yml's "Clips Funded is not in the main bundle" check holds. Inter stays bundled for the switch and Tinos for
  the logo. The public pages (§17.3) use the same stacks and files.
* **T3. Clips Funded unchanged.** None of its tokens, sizes or rules changes; the switch is the same element in the
  same font in both apps. Shell parts outside both apps that used the shell's `--font-ui` (the toasts' box, the
  update bar) are in Fraunces now in both apps, the font Clips Funded's own toasts already used.
* **Known limit.** Fraunces and Fugaz One have no tabular figures, so a number that ticks while it is on screen in
  Clip Factory (a progress percent, a timer) keeps each digit's own width; `tabular-nums` stays in the rules and takes
  effect only where the fallback font has them. Clips Funded's fix (a box as wide as the widest value, §45.39) is the
  follow-up where a ticking number makes what is beside it move.
* **Tests.** `web/test/storiesStyles.test.ts` holds Clip Factory's tokens equal to Clips Funded's, the switch on
  Inter, the faces in `src/styles/fonts.css` and the preloads; `web/test/storiesGlassMerge.test.ts` that no Stories
  file declares a face and the main stylesheet does; `web/test/workspaceMark.test.tsx` the logo on `--font-mark`;
  `web/e2e/stories-fonts.spec.ts` Clip Factory's toasts in Fraunces; `web/e2e/stories-switch-slide.spec.ts` that no
  face is added while Clip Factory is on screen or by the slide.
