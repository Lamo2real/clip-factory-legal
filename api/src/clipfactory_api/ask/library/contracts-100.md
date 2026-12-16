## 100. The reel look, made the app's own (owner request, 2026-12-16)

The owner (16 Dec): "make sure to use the same UI and UX and animations as the video but make sure its tailored
towards my app and add a navbar if its for iphone 17 and other monitors should use side bar or top bar make sure its
using the skills we have installed this week and all other skills as well. And the UI and the UX should follow and use
the skills that I have in order to make it as good as possible and un-AI sloppy as possible. It should be really
professional, like a meta developer has developed it."

The direction: the edit bay at night. Build from dark, one accent thing at a time, numbers count up, then hold still.
The signature is **the slate**: step dots over a big mono step number, wherever there are real steps and nowhere else.
This section lands in parts: §100.0 to §100.2 (the tokens and the shared parts, nothing on screen changes yet) first;
each screen's part adds its own subsection (§100.3 the navigation per device, then the screens). ADR-165 to ADR-167.

### 98.0 What this wins over

§100 wins over the older lines it names, and only those: §59 for numbers only (figures, step numbers, counts,
timecodes, scores, tags, tab labels and tiny captions use the mono face; every title and body text stays Fugaz One
and Fraunces); §61's button radius once the screens move (buttons R3 18, the pill stays for the switch, Glide tracks,
tags and the tab highlight); §79's M-tokens are **extended, not replaced**; the "icons only" nav lines of §11
(line ~532) once §100.3 lands (every icon gets its word); §84's phone setup pill once §100.3 lands (the setup chip).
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
  sidebar, 1440×540 the rail) and re-runs on resize and rotation. §100.3 writes it to `<html data-nav>`.
* **P13. Calm motion.** Under both switches every part shows its end state at once: no stagger, no count-up, no
  flash, no sweep (a still lit layer), no stamp.

### 98.3 Navigation per device (Clip Factory)

The owner: "add a navbar if its for iphone 17 and other monitors should use side bar or top bar". The shell writes
`useNavClass()` to `<html data-nav="tabbar | rail | sidebar">` before paint and again on every resize and rotation
(ADR-167). The workspace switch and the Live chip are not moved, resized or restyled (§45.38 S1 to S5):
`app/WorkspaceDock.tsx` is untouched, and the nav makes room around it.

* **N1. Phone tab bar** (under 768 px). A floating glass bar 62 tall, a pill, `left/right: max(16px, safe area)`,
  `bottom: max(8px, safe-area-inset-bottom − 10px)` (24 px on an iPhone 17, so its top is at 788 of 874). Five tabs:
  **Home, Review, Library, Money, More** (the owner's answer, 2026-12-16). Each tab is an icon 24 and its word under it
  (mono, `--fs-tab`, on the `--fs-xs` floor; 600 when chosen); every tab is at least 48 × 48. The chosen tab has
  `aria-current="page"`, the Glide lens (52 × 54, the lighter glass) and the 6 px accent dot on the lens's top edge.
  The Review badge stays (`--vermilion-deep`, a mono count). Below 360 px the sides are 8 px and the Ask circle 56.
* **N2. More.** A button (`aria-haspopup="dialog"`) that opens a bottom sheet titled More: a 3-column grid of
  IconTile 44 with a word under each, rows 88 tall: **Jobs** (with "N working" while jobs run), **Settings**, then
  **Get the app** while the app is not installed. A real dialog: focus goes in, Tab stays inside, Escape, a tap on
  the scrim or a choice closes it, and focus goes back to More. More is the lit tab while Jobs, Settings or Get the
  app is open.
* **N3. Ask's circle** (phones). The launcher is a 62 px glass circle at the bar's right end, 8 px after it, on the
  same bottom line, with the AskMark and the word "Ask" (mono). The update bar and a page dock sit above both; the
  circle no longer moves up for them. Its fade over a small control (dodge.ts, §19.8) is unchanged. Tablets and
  computers keep the Ask pill where it was.
* **N4. Rail** (768 to 1023 wide, or a window 560 or less tall). The menu starts folded (80 wide) until the owner
  folds or opens it himself (`prefs.sidebarChosen`; a fold saved before this section counts as his choice); from then
  on his choice holds at every size. Folded, every item keeps its word under its IconTile 28 (mono `--fs-tab`); the
  row stays 48 tall (the dock is placed against it). "Get the app" reads "Get app" on the rail. The accent dot sits at
  the tile's top right.
* **N5. Sidebar** (1024 and up, 561 and more tall). 252 wide. Order: **Home, Review, Library, Jobs, Money, Settings**.
  Each row is an IconTile 28 and its word; the chosen row has the Glide lens and the 6 px accent dot left of its tile,
  replacing the vermilion bar. Counts are mono. The foot is as before: the dock, Get the app, "N jobs working".
* **N6. The setup chip.** The "Set up posting" pill keeps its words and its count at every width (a dot or a number
  alone does not say what it is; `setup-todo.spec.ts` "at 320 px the pill still says what it is"). Its ring becomes
  the StepDots (one per platform, the next one lit), shown where there is room (768 and up); the count is mono, bone
  on the row step, no longer vermilion, so the screen's one accent thing is its main button (ADR-166).
* **N7. Page room.** On a phone the page keeps its old bottom room (the bar sits lower now, so there is more air), and
  `scroll-padding-bottom` is the bar, its float and 24 px, so a focused field never sits under the bar.
* **N8. Not yet** (each needs `app/WorkspaceDock.tsx`, which this section may not touch): a phone on its side wider
  than 767 px (an iPhone 17 at 874 × 402) is `data-nav="tabbar"` but still shows the rail or sidebar, because the dock
  places the switch by width alone; the rail opening as a sheet with a scrim on a tablet; 44 px sidebar rows.

### 98.4 Home and the setup slate (Clip Factory)

The owner's words above, on Home. Build from dark, one accent thing: **Make clips** is Home's one vermilion thing at
rest (ADR-166). `screens/home/Home.tsx`, `components/SetupTodo.tsx`, `styles/screens.css` (Home), `styles/setup-todo.css`.

* **H1. The lead pane** stays the one green glass pane (`.hero`, the magnifier, unchanged). Its title is "Clips worth
  posting" in Fugaz with no full stop and no swash (the clip frame is the signature now); its line is "Paste a link.
  You pick the best clips." Phones, in this order: the title, the form, the setup slate, the next clip, Working now.
  From 600 px of Home (`@container home`): the form beside the next clip (the side runs the form's whole height),
  then Working now beside the slate; with setup done Working now takes the whole width. Nothing made yet, or Home
  could not load (`hero--bare`): one column, Working now under the form, as wide as it.
* **H2. The next clip** (`.next-clip`, a raised card like the form): the newest clip in Review with a cover, in its
  9:16 frame with the crop marks (four bone corner ticks, 14 × 1.5 px, drawn as backgrounds: the frame, never an
  edge) and where it starts in the video on a dark plate (`at 1:12:43`, mono); then "Next to check" (mono, the card's
  heading), its hook, its score as a CountStat ("9/10", counted up once a session, the final value at once under calm
  motion), its length and kind as two neutral tags, and one glass **Check it** that opens it in Review. On a computer
  (1100 px and up) the frame leads the owner's fan of the three newest covers (they still deal in and spring open
  under the pointer, `home-fan.spec.ts`; the next clip is in the middle place, on top); below that the frame stands
  alone. No cover yet: no card.
* **H3. The form.** Every field and option stays. Make clips is a flat `--cta-flat` fill with no glow at rest (hover
  `--cta-flat-hover`, press `--cta-pressed`). Paste is the secondary glass button (`--fill`, the raise), no longer
  vermilion, and so is Get the app's **Show me** in its banner on Home (its words and Not now unchanged).
* **H4. Working now.** Each job is the slate's row form: the source's IconTile 40, the title, the step dots (one per
  step the job lists, the running one lit; waiting is step 0) with the mono pair (`07/10`), the live line, the mono
  percent and the eased bar (kept: the owner's eased progress bars). The head shows the mono count ("2 jobs") and All
  jobs. A job that comes in while the card is on screen rises in once (BuildIn's arrival); the jobs there when Home
  opens stay still. A finished job keeps its tick, its small win and its lift away (§79 H3).
* **H5. The setup slate.** On Home the setup list (§17.13) is one card in the pane's flow (`data-mode="slate"`), never
  the column or the pill, so Home keeps all its width at every size: the step dots ("Step 3 of 5: Set up
  Instagram") and its heading "Set up posting" (mono), the step number `03/05` (mono 700, bone: Make clips is the
  accent, so the current dot carries the colour), the next place's IconTile 44 with "Set up Instagram" and its one
  line, then one glass **Set up** and its **Skip**. Every place, each with its own Set up and Skip, is in the fold
  "Every place" with the count (`2/5`). Skip asks first (Keep it first and focused), the celebration ("All set!", the
  tick, confetti, the sound) and the slide-away are the same; the card lifts away upward, never sideways. A skip
  from the card moves focus to the next place's Set up. Every other page keeps the column (1440 px and up) or the
  chip (§100.3 N6). Home renders `<SetupSlot />`; the list draws into it while it is on screen.
* **H6. Words and figures.** Home's titles have no full stop ("Ready for review", "Your money", "Your followers",
  "Your streamers", "Your campaigns"; "A hit!" keeps its "!", a celebration word). Figures on Home are the mono face
  with each rolling digit in a 0.6 em box (the views total, a cover's length and score, the percent, follower and
  hit counts).
* **H7. Kept as they were:** Get the app's banner, the live strip under the title on smaller screens, Ready for
  review's row of 2 to 6 covers and its views total with the last five dots, A hit!, Your money (its goal bar),
  Your followers, Your streamers and Your campaigns.
* **Tests:** `e2e/setup-todo.spec.ts` (Home's slate card; the pill and column tests run on Library, where they
  live now), `e2e/home-fit.spec.ts` (`data-mode` is `slate` at every width), `e2e/money.spec.ts` and
  `e2e/followers.spec.ts` (titles without a full stop), `e2e/helpers.ts` `openTodo` (opens the slate's fold on Home).

### 98.5 Jobs and Library

The reel's slate, beat bars and iso slab on Jobs, a job's page and the Library. Nothing here changes what a job, a
clip or a post does: Select, Delete with Undo, Stop, Try again, Use a video file, the live updates, the filters, the
sort, the posting rows, TikTok's own row (§47.4), Content Rewards lines and Like clips that did well all stay.

* **J1. A job's row is a compact slate.** Over its title: five step dots and the mono `03/05`. The ten pipeline steps
  group into five phases: *Get the video* (resolve, download), *Find moments* (transcribe, analyze, watch, select),
  *Cut* (render, checklist), *Captions* (captions), *Finish* (finalize); a step added later takes the phase of the
  step before it (`lib/jobProgress.ts` `jobPhase`, pinned in `test/jobProgress.test.ts`). The phase is that of the
  first step not done or skipped; a ready job shows every dot done (`05/05`); a failed job's dot is the fail mark,
  always beside its error line. The current dot is vermilion only while the job is working (a live thing), bone
  otherwise, so a list at rest keeps one accent thing, Make clips. The status word, the bar, the live line, the clip
  count and the cost stay; counts and the cost are mono. Done (§79 L1) is unchanged: the bar turns leaf, the tick
  draws and the bar leaves.
* **J2. A job's page opens on its moments**, once it has clips with a place in the video: a Moments panel with the
  beat bars, then `• N moments found`, then the timeline with a ring under each clip that can be opened. The data is
  the job's clips only: one bar per 30 s of the video (a multiple of 30 s on a long video, so the bars fit the
  panel's measured width: 6 + 4 px a bar under 768 px, 10 + 6 px and 160 tall from 768, at most 60), its height the
  best score of a clip starting there; empty stretches are zero bars. A bar with a clip waiting in Review or kept is
  vermilion and its ring opens that clip (§16.8's place for it); a thrown-away clip's bar is neutral, with no ring.
  Three ticks (start, middle, end). `role="img"` with "N moments along the 4 h 40 min video", and a hidden table
  with every clip's time and score. It plays once a session per job; calm motion shows it at once.
* **J3. A job making its first clip** shows the iso slab, loading (the top layer sweeps while it works, M8), over the
  Clips section's line, with `aria-busy`.
* **L1. Library cards.** The cover is 9:16 (96 wide on a phone, 112 from 768). Under the hook: the clip's length as a
  mono tag (`0:39`, read as "Length 0:39") beside its state, which is mono too. Totals keep rolling (`Roll`) in mono.
  One card a row on a phone: two across would cut the posting rows short (TikTok's row is never cut, §47.4).
* **L2. Filters and sort are unchanged** (Glide, `listRise`'s close-the-gap slide). Cards lift in only on arrival.
* **L3. Nothing uploaded yet** (wins over §11's "Nothing kept yet + Go to Review"): the iso slab at rest, "No clips
  yet", one line and one button. While clips wait in Review the line says how many and the button is **Go to Review**;
  with nothing in Review it is **Make clips** (Home), so the one next step never leads to an empty page. In a window
  700 px or less tall the slab is left out, so the button stays in view above the tab bar.

### 98.6 Review

The reel's clip card, made Review's own. Nothing here changes what is posted, where, or when: the posting defaults,
TikTok's own sheet and rows (`TikTokSheet.tsx`, `TikTokPrivacy.tsx`, `TikTokCommercial.tsx`, §17.8) and auto-posting
are untouched.

* **V1. The card.** Over the name, a mono caption "Clip 1 of 7" (its place in the list). Under the name, one row of
  mono tags (`<Tag>`, never tappable): the score `9/10`, the length `0:39`, the moment (Chaos), the layout (Facecam on
  top), and Like your hit when it follows a hit. The top card's score is the screen's one accent tag
  (`--vermilion-light` on `--accent-plate`); the cards below keep it neutral. Screen readers hear "Score 9/10" and
  "Length 0:39". The 9:16 cover, Your take, the summary, Why and the source line stay as they were. The count line
  ("5 clips waiting") and Checks before posting's "4 of 5 passed" are mono.
* **V2. One main action.** Use my settings stays the main (vermilion) button until it is tapped, then Upload is; the
  order of the card's parts is unchanged, so TikTok's lines stay right above Upload (§17.8). Only places that are set
  up get a chip (§33).
* **V3. Upload to stays pick-any.** A tap that turns a chip on flashes the accent once (a fixed 18 px glow on its
  `::after`, 140 ms in, 400 ms held, 360 ms out); nothing dims and nothing else changes. The chip's check is a small
  square tile (radius 6), bone with a dark tick when on, instead of the round disc. Calm motion: no flash.
* **V4. Which account.** Under the chips, one mono caption names the account each chosen place posts to, in the
  places' order: "TikTok @lamo.clips · Instagram @lamo.clips" (from the setup check's `account.handle`). A place whose
  account name is not known is left out of the line; none known shows no line.
* **V5. Place rows.** Each row's mark sits in a 40 px IconTile (PlatformMark `tile`), one glass step brighter than the
  row. PlatformMark's other users keep their own wrappers until their own packages move them to the tile.
* **V6. Upload's win.** Kept in full: the crop marks close in on Upload, then its confetti; then the stamp `UPLOADED`
  (`<Stamp>`, no "!", aria-hidden, no taps) beside the button, 16 px over it (or under it when the button is near the
  top of the screen), never on it, in its own layer so it stays while the card leaves. At most one on the page: a new
  upload replaces it. It leaves with the celebration (1.4 s). The toast keeps its words and its "!" ("Uploading to 2
  places!", §79 M14.5). Calm motion: no stamp; the toast at once.
* **V7. The recap.** When the last clip is done (All done!), above it: the tiles (IconTile 96, 64 on a phone) of every
  place this visit's uploads went to, all at once (0 ms stagger), and one mono line "4 places · 7 clips". A clip only
  saved for setup, or a failed post, is not counted.
* **V8. Sizes.** A phone keeps one column; the decision row (Throw away, Upload) stays pinned 8 px over the tab bar
  (§100.3 N1) and now takes the card's whole width, since Ask's circle sits on the bar's own row. With the update bar it
  sits over that. From a 560 px wide card (a tablet with the rail) the clip and its places sit side by side, the clip's
  column 180 to 220 px; from 820 px as before (§94).

### 98.7 Money, Settings and Ask

The reel look on the money dashboard (`/money`), the Settings money card, Settings' group and section cards, and Ask's
field. Nothing here changes a number, a money rule (§25, §27, §39), the posting defaults or auto-posting. §100.7 wins
over the lines it names: §27.4's chart colours (one app's money coloured by that app) and its 180 / 240 / 280 heights,
and §25.7's "with a 30-day sparkline" on the Settings money card.

* **M1. Money figures are mono.** Every KPI amount (`.dash-num`) and the Settings money card's "This month" figure use
  `--font-num` at 600 with tabular lining figures (`--num-figures`), −0.02em. Monthly, the one count stat, is
  `--fs-figure` (48 on a phone, 56 from 1024) and still the biggest of the KPI figures; while All your money is on the
  page it stays one size smaller than All your money's total (§39.2 wins, so there it is `--fs-h1`). It still counts up
  once from 0, now on the count stat's curve (750 ms, `--ease-count`); calm motion shows the final amount at once. The
  period under each card's name ("Last 30 days") is a mono caption (`--fs-cap`); a sentence ("Apps only. …") never is.
* **M2. The chart is beat bars.** 96 tall on a phone, 160 from 768. One app's money is one neutral series
  (`--bar-off`) with the latest day, today, in vermilion (`--vermilion`, `.is-beat`); a today with no money draws no
  accent. Two or more apps' money stays stacked in their two tones with the legend (identity is data, never the accent).
  Gaps 4 on a phone and up to 10 wider (never more than 40 % of a slot), so the marks stay thin. A 1 px baseline at
  bone 0.10, no gridlines, at most three mono dates under it (the first, the middle and the last). The bars rise as a
  wave, 30 ms apart (`--stagger-bar`, the last by 600 ms), each in `--t-quick`; calm motion draws them at once.
  "Top day", the tip, the arrow keys, the live line and "Show as a list" are unchanged.
* **M3. The nearest goal fills cell by cell.** "No money yet" shows the nearest goal as a `<FillGrid>` (one cell per
  unit up to 120, else 1/120 each, the first time it is seen this session), running across the card's width in 10 px
  cells (12 from 768) rather than rows of 6, so a 120-cell goal is a few rows, not a tall column. The words above it
  ("X: 120 / 500 verified followers") say the number, and the `progressbar` around it keeps its name and value. No
  cell is the accent here: nothing was just added.
* **M4. The Settings money card keeps its sparkline.** Each card is the label, the mono figure and the platform's
  estimate tag, with the last 30 days as the small line under it (§25.7, the owner's request of 2026-11-18, kept on
  purpose). The money dashboard's one chart shows the same days. The "2–3 days behind · checked 2 h ago" line stays.
* **M5. Settings cards use icon tiles.** A group's icon sits on a 56 tile and a section's on a 44 tile (§100.2 P4: the
  row glass, no edge, no shadow), replacing the lit discs. The folder panel marks where you are with a 6 px bone dot
  (the main menu's mark, §100.3), so the screen's one accent thing stays the shell's.
* **M6. Ask's placeholder types once.** The first time Ask opens in a session its placeholder types itself in, 40 ms
  a character, then rests; every later open, and calm motion, show the whole words at once. If the words change while
  it types (the full assistant switching on, a picture added), the new words carry on from the part they share. The
  words are the ones §28 pins ("Ask me anything", "Ask me how to do something", "Ask about your picture", "Ask about
  your files"); the field's name never changes, so nothing is announced while it types. The AskMark is unchanged.
* **M7. Not yet** (each lives in a file this part may not touch): the `SAVED` stamp on the Ask key, notifications and
  sound (`AskBranch.tsx`, `NotifyBranch.tsx`, `SoundsBranch.tsx`); folding "not available" places into one quiet line
  on Settings › Money (`MoneyBranch.tsx`, which still shows several vermilion buttons).
* **M8. All your money and the page titles (review pass, 2026-12-16).** All your money's title is Fraunces 600 at the
  card-title size, its "Total" label 600, and the total the page's one mono hero figure (700, -0.02em). A place that
  reports nothing and sent nothing (not available, coming soon) is one quiet line with no fill, its "How" fold and
  button kept. The money header runs the cards' full width. Page titles have no full stop on every page: "Money",
  "Yes or no, clip by clip", "Make it yours" (this wins over §92 D7's "Money.").
* **M9. Section titles and the setup list (review pass).** The display face is for page titles and the hero only:
  Home's, Library's and Settings' section and card titles are Fraunces 600 at `--fs-h3`, and so are Library's card
  titles (whole words wrap). Library's big figures sit tight in the mono face like Home's. Every Set up in the setup
  list is glass, so the page beside it keeps its own one vermilion button (the list itself stays, §100.4 H5).
