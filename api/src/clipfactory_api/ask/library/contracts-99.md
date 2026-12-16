## 99. Clips Funded: the reel look's tokens and parts (owner request 2026-12-16)

The owner, 2026-12-16: "make sure to use the same UI and UX and animations as the video but make sure its tailored
towards my app and add a navbar if its for iphone 17 and other monitors should use side bar or top bar make sure its
using the skills we have installed this week and all other skills as well. And the UI and the UX should follow and use
the skills that I have in order to make it as good as possible and un-AI sloppy as possible. It should be really
professional, like a meta developer has developed it."

Clips Funded's half of the reel look's foundation: its tokens and its own parts, the twins of Clip Factory's (§98),
on its own accent `--st-accent` `#FF8A3D` (kept, ADR-76). Nothing changes on screen yet: no screen uses the parts
until the Clips Funded shell and page packages. Additive only: no route, stored shape or AWS resource changes, and
every internal `stories` name stays (ADR-85). Wins over nothing older; §79's motion family and §63 G14's one grey
glass hold.

- **S1. Tokens** (`stories/styles/glass-tokens.css`, section 14, on `.stories-app`):
  - Figures: `--st-font-num` "JetBrains Mono Variable", then "JetBrains Mono", then Clips Funded's own Fraunces
    stack; `--st-num-figures` `tabular-nums lining-nums` on every use. Only for figures, step numbers, counts,
    timecodes, scores, tags, tab labels and tiny captions; never for titles or body text. The font itself is the
    shell's (loaded once by the app entry, §98), so nothing new loads on the first slide in (§45.38 S3).
  - Sizes: `--st-fs-tab` and `--st-fs-cap` are `--st-fs-min` (13 px, Clips Funded's own floor, never lower);
    `--st-fs-meta` 14; `--st-fs-title` 22 / 24; `--st-fs-stat` 48 / 56; `--st-fs-slate` 40 / 56; `--st-fs-stamp`
    22 / 28 (phone / 1024 px and wider).
  - Colours: `--st-dot-off` cream at 0.4 (3:1 as a mark on the glass over the stage, measured), `--st-dot-done` the
    light ink, `--st-dot-now` the accent, `--st-dot-fail` coral; `--st-accent-plate` `rgb(46 22 6 / 0.92)` with
    `--st-accent-light` `#FFB27A` as the accent's small words (4.5:1 and more over the stage and over a white
    picture); `--st-glow-pick` `0 0 18px` accent at 0.45, the only reel glow, a fixed size whose opacity flashes once.
    The slab's faces and light are tokens too (`--st-slab-*`).
  - The 4 px grid `--st-g1` to `--st-g16`, and motion: `--st-dur-pop` 140, `--st-dur-arrive` 200, `--st-dur-count`
    750, `--st-dur-flash-hold` 400, `--st-dur-fade` 360, `--st-dur-sweep` 1200, `--st-stagger-list` 60,
    `--st-stagger-hero` 120 ms, `--st-ease-count` `cubic-bezier(0.25, 1, 0.5, 1)`. Both calm switches (the device and
    Clips Funded's own Motion switch, `html.reduce-motion`) set every one of them to 0.
  - Radii come from Clips Funded's own scale only (its style test): tiles 28 `--st-r-tiny`, 40 and 44
    `--st-r-inner`, 56 `--st-r-control`, 96 `--st-r-surface`; the tag `--st-r-round`; the stamp `--st-r-tiny`.
- **S2. StepDots.** One dot a step (8 px, 10 from 1024 px; 6 in the row form), done, now, off or failed. `role="img"`
  with "Setup, step 3 of 11: Connect Instagram"; never the only carrier (03/11 or the step's name is beside them).
  Only the dot that becomes current moves.
- **S3. SlateHeader.** Dots, 36 / 40 px, the step number `03/11` in the accent (the light ink in a picture or the
  see-through window), the 44 / 56 icon tile, the title (Fraunces 600) and one mono caption of at most 6 words. The
  number is hidden from readers (the dots read the step). Left aligned; centred only in a hero or an empty state. The
  row form: the small dots and `04/06` on one line, then the title and one status word. It builds (tile +120, title
  +200, caption +260 ms) only when asked.
- **S4. CountStat.** A mono label, the figure (mono 600) and one change line with its arrow and its words. No
  sparkline, icon or mini bars. It counts up from 0 the first time it is seen, once a session per stat (session
  storage `cf.st.reelSeen`), in 750 ms on the ease-out quart, dim (0.45) at its start; later values count from the
  old one. The moving figure is hidden from readers; one hidden line says the final value ("Views: 18,600").
- **S5. IconTile.** 28, 40, 44, 56 or 96, the glass row step (`--st-fill-control`), no edge, no shadow; hidden from
  readers unless it is given a name. Pressed with its button: 0.97.
- **S6. Tag.** 28 tall, mono, the glass row step; the one accent tag of a view is the plate and the accent's light
  words. Never a button.
- **S7. Stamp.** `POSTED` or `MADE`, never an exclamation mark. A plate and its word only, with no border in any state
  (the no-edges tests read the CSS without running it); rotated −8°, in 200 ms after the cheer, out as the
  celebration ends (1.4 s), then `onDone`. Hidden from readers (the toast says it). At most one a view, beside the
  celebration, never over the button that caused it.
- **S8. BuildIn.** Cards arrive (opacity and a 12 px rise, 200 ms) 60 ms apart (hero 120, recap all at once), the 8th
  and every later one together. Only when data arrives: the first load when its owner passes `play`, then a new item
  alone. Never on a page change, a tab switch, a filter or a sort; a render with the same items does nothing and an
  arrived item keeps its place (never replayed or cut).
- **S9. PickOne.** Card sets (ideas, characters, vehicles, a Review's platforms). Pick one is a `radiogroup` of
  `radio`s, one Tab stop, the arrow keys move and choose (`roving.ts`); pick any (`mode="any"`, Upload to stays pick
  any) is a `group` of `checkbox`es whose arrows only move. Space and Enter pick as every button does. The chosen
  card lifts to the lighter grey glass (`--st-selected`) with a small accent dot at its top right, and its glow
  flashes once (140 in, 400 hold, 360 out; none in calm motion). In pick one the others' covers
  (`.st-reel-pick__cover`) dim to 0.6; their words never dim, because a whole card at 0.6 over a white picture would
  drop its words under AA (measured). Small pick-one bars keep Glide.
- **S10. IsoSlab.** Three isometric layers (the script, the scenes, the video), `role="img"` with its words. Empty: still,
  in the glass's own greys. Loading: `aria-busy`, the layers arrive 120 ms apart, the top one fills with the accent
  and a light sweeps across it, the only loop, and only while loading (a still lit layer in calm motion). Done: the
  sweep stops and a tick draws.
- **S11. Apart.** The parts live in `web/src/stories/glass/reel/`, their CSS in `stories/styles/st-reel.css`
  (loaded by `stories.css`), and import nothing of Clip Factory's reel parts (`web/src/components/reel/`).
- **S12. Not twinned here:** FillGrid and BeatBars (Clip Factory's figures for its moments and money) and the hero
  figure size. A Clips Funded screen that needs one adds its twin with the screen.
- **Checks:** `web/test/storiesReelParts.test.tsx` (roles, labels, calm motion, the count's 750 ms ease and its once
  a session, the build-in's cap and stillness, the pick's keys, the measured contrast); `storiesStyles.test.ts`,
  `storiesGlass.test.tsx`, `storiesLens.test.ts`, `storiesMotion.test.tsx` and `shellApart.test.tsx` unchanged.
  Spec sheet: `docs/design/reel/clips-funded-parts.html`.
