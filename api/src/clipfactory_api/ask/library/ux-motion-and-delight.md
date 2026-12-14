## Motion and delight

Calm, eased motion and a few delights.

- Durations: the five steps of [one motion family](#one-motion-family-and-pixel-moments) below. Buttons press to
  `scale(0.97)` (`--tap-scale`) and spring back on `--ease-pop` when let go: the press release is one of the few
  things allowed to overshoot.
- **Delight moments** (the "dopamine hits"), only these:
  - Confirm a clip: a short burst of vermilion and green confetti from the button, the card slides away, the badge counts down.
  - A job finishes: the progress ring fills and glows once; a toast "8 clips are ready to review".
  - A skill is added (written or uploaded): success sound, confetti, the toast "Your skill is ready. Clip Factory will
    use it every time.", and the new row lifts into place.
  - An update is installed: the Reload progress bar ([the reload curve](#the-reload-curve)) ends in a small sparkle.
  - A hit: the first time Home shows a clip in **A *hit*!**, confetti and the success sound play once per hit
    (remembered in `cf.viral.celebrated`), then the views roll in
    ([CONTRACTS §77](CONTRACTS.md#77-make-more-like-a-hit-when-a-clip-goes-viral-study-it-and-make-1-more-like-it-owner-request-2026-12-14)).
- **Numbers roll.** A number that changes while it is on screen rolls like an odometer: digits slide up when it
  grew and down when it shrank, 750 ms, `--ease-in-out`, never on first load, no sound
  ([CONTRACTS §49](CONTRACTS.md#49-numbers-roll-when-they-change-owner-request-2026-11-24)).
- Reduced motion (system `prefers-reduced-motion` or `reduceMotion` in Settings): no confetti, no drifting backdrop,
  fades only (action motions too, see below), and numbers swap with no roll.

### One motion family and pixel moments

Rules in [CONTRACTS §79](CONTRACTS.md#79-the-app-feels-special-pixel-moments-and-one-motion-system-owner-request-2026-12-14)
([ADR-144](DECISIONS.md#adr-144-pixel-moments-and-one-motion-family)). New code uses only these names; the older
tokens below keep their names and values. Only transform, opacity and colour move (plus a stroke's dash offset).

| Token | Value | Use |
|---|---|---|
| `--ease-settle` | `cubic-bezier(0.16, 1, 0.3, 1)` | arrivals, fades, exits, hover and colour |
| `--ease-pop` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | only a press release, the done tick, a badge pop and celebrations |
| `--t-tap` | `140ms` | a press, a toggle, a colour step, a label fade |
| `--t-quick` | `200ms` | an exit, a tooltip, a toast leaving, words cross-fading |
| `--t-move` | `360ms` | an arrival, a FLIP, a sheet step, the "no" sweep |
| `--t-long` | `600ms` | a tick drawing, a progress step, a count-up |
| `--t-celebrate` | `1400ms` | the whole win: crop marks, pixel burst, drawn tick, rest |
| `--tap-scale` | `0.97` | how far a press pushes down |
| `--d-nudge` | `4px` | a tooltip rising, words changing, a tick settling |
| `--d-drop` | `8px` | a yes set down, a toast leaving |
| `--d-sweep` | `16px` | a no or a delete swept off |
| `--px-cell` | `4px` | one pixel cell, the page grid |
| `--px-frame` | `66ms` | one pixel-art frame (15 fps); UI transforms still run every frame |

- Movement, progress, strokes, FLIP and crop marks closing use `--ease-move` (below). Kept apart on purpose: the
  pick-one bars' Glide curve, `--ease-unfold` for folds, `linear` only for spinners and live sweeps, `steps()` only
  for pixel art.
- Pinned specials stay: `--dur-draw-long` 900 ms, `--dur-3` 520 ms, the paper plane's 520 / 240 ms, the app slide
  450 ms, a roll 750 ms, the progress fill 700 ms. A list staggers 50 ms over its first 6 items, capped at 200 ms.
- Pops: 1.04 for ticks and icons, 1.12 for count badges and rolled numbers, never more. Hover is a light step only:
  no scale on cards, at most 1.05 on a small icon.
- **The physical model.** A press pushes down (`.tap`, `.btn`). Release springs back. An arrival lifts toward the
  lamp (`.lift-in`, 12 px up). A yes is set down (8 px drop), a no is swept off (16 px sideways, scale 0.98)
  (`useLeave`, `.is-leaving--yes / --no / --quiet`). Neighbours close the gap by a transform slide (`useListRise`),
  never by animating height. A refused tap shakes 0, −4, 4, −2, 0 px over `--act-fail` (`.is-refused`).

**Pixel moments** (`lib/pixel.ts`, `lib/celebrate.ts`, `styles/pixel.css`). The edit bay's own look: low-res 4 px
cells, like a stream overlay. The signature is the **pixel crop marks** (four L-brackets of bone cells, the 9:16 crop
frame) and **the drawn tick** (`<DoneTick>`, the checkCircle drawing its line, then one small pop).

- Allowed only at three moments. **Success** (`celebrate(el, { size, tap, once })`: the marks close in on what was
  tapped, a pixel burst goes off, the success sound plays when the owner's tap caused it). **Arrival** (the marks
  frame a newly arrived card, `cropMarks(el, "arrive")`, no burst). **Delete** (`pixelDissolve(el)`: the card
  crumbles into 8 px blocks while it is swept off; Undo is `pixelReturn(el)`).
- Never on chrome (the sidebar, the tab bar, the workspace switch, headers), glass surfaces, focus rings, loading,
  scrolling, hover, a page change or a routine toast. Never over Clips Funded, which keeps its own celebrations.
- Celebrations stay the owner's dopamine: sizes small (40 squares), medium (70) and big (120). Upload in Review keeps
  its ribbon confetti and the update bar's All set keeps its own.
- The canvas is one fixed overlay on the page (never inside a glass element), removed when nothing plays, paused
  while the tab is hidden.

**Shared classes**: `.tap` (a press for anything that is not a `.btn`), `.is-new` (one bone hairline on a live
arrival), `.badge-pop.is-popping`, `.is-refused`, `[data-tip]` (the tooltip rises 4 px as it shows), `.swap-text`
(new words fade up), `.done-sweep` (one bone light crosses once), `.once-3` (a teaching cue plays 3 times, then
rests), `.done-tick`, `.roll--pop` (`<Roll pop>`), `.progress.is-done` (the bar turns leaf and its running light
stops). Numbers that Roll cannot split (cents, percentages) count with `useCountUp`; live arrivals lift with
`useLiveArrival`. Try each one at `/__motion` in the mock app.

**Calm motion** (both switches): no travel, no marks, no burst, no shake; ticks and bars show their end state at
once; sounds still play on taps. Nothing loops unless it is live (running, thinking, loading, recording, live).

### Drawn motion (entries, `draw.css`, `lib/drawIn.tsx`)

Rules in [CONTRACTS §61](CONTRACTS.md#61-dimensional-system-and-drawn-motion-both-apps-owner-request-2026-11-29): one
thing leads, movement and strokes ease in and out, fades ease out, no bounce, strokes before fills, layers lift
bottom to top, off under calm motion.

| Token | Value | Use |
|---|---|---|
| `--ease-move` | `cubic-bezier(0.65, 0, 0.35, 1)` | every move, scale, stroke and progress fill |
| `--ease-fade` | `cubic-bezier(0.16, 1, 0.3, 1)` | every fade |
| `--dur-scrim` | `160ms` | a scrim fading in (it leads) |
| `--dur-fade` | `200ms` | words, labels, fills |
| `--dur-lift` | `360ms` | a sheet, card, toast or bar lifting into place |
| `--dur-draw` | `600ms` | an icon or tick drawing itself |
| `--dur-draw-long` | `900ms` | a graph line |
| `--stagger` | `50ms` | between list items (index `--i`), capped by `--stagger-max` 200 ms (every arrival lands by 560 ms) |
| `--stagger-draw` | `80ms` | between lines of one drawing |
| `--lift-y` | `12px` | how far below its place a layer starts |

- Classes: `.draw-in` (an SVG whose shapes carry `pathLength="1"`), `.lift-in`, `.lift-stagger` (with `--i`),
  `.fade-in`, and the sheet order `.seq-surface`, `.seq-head`, `.seq-body`. In React: `<DrawIn>`, `useDrawIn(ref)`,
  and `drawProgress(t, start, dur)` for anything frame-driven.
- Draw-in only on small SVGs (ticks, empty icons, rings, graph lines), never on brand marks.
- An entry runs on the glass surface itself and fills `backwards` only, or the glass stops blurring.
- Review's "Checks before posting" fold opens with "How a clip works", a 3.6 s film of the card drawing itself
  (plays once per device, Replay after; calm motion shows the last frame).

### Action motion (every action button acts out what it does)

The owner asked for it: "Most buttons in the application should have that: the animation of sending a paper plane
or adding something." Every button that **does** something plays one small motion on its own glyph that shows what
just happened: the plane flies, the plus pops, the bin is tossed, the arrow spins. The full contract (API, every
control in the app and its kind) is [CONTRACTS.md §20](CONTRACTS.md#20-action-animations-owner-request-2026-11-16);
this is the designer's summary.

**Rules**
- **Decoration, never a gate.** The action happens at the tap; the motion starts in the same tick. Nothing
  (navigation, a request, a toast) ever waits for it. If the tap removes the button, the motion is simply cut.
- **One meaning per motion.** A flying plane always means "sent", a tossed bin always "thrown away". A child learns
  it once.
- **Small and inside the button.** Only the glyph moves (transform and opacity). The label never moves or gets
  covered, the button never changes size, nothing leaves its box at rest. Inside a normal pill a flying glyph fades
  out before the edge; it never looks swallowed.
- **Moving around and closing stay quiet.** Links, tabs, back, Close, Cancel, Not now keep the press feedback only.
- **Failure never looks like success.** A failed action shakes its glyph gently (±4 px, vermilion for the first half,
  320 ms) with the error sound once; no ring, tick, confetti or success sound. A refused action (Upload with a caption
  that is too long) only shakes.
- **Undo** plays the motion backwards on the button (360 ms), or, when the button is gone, the item that comes back
  fades and grows in (`.is-returning`).
- **Sounds do not change**: the click sound still plays on a click only (never on scroll, a touch scroll that starts
  on a button plays nothing), success where a real result arrives, the error sound on a failure. No new sounds and
  no new confetti: confetti stays for wins.

**Tokens** (`web/src/styles/motion.css` `:root`, mirrored in `web/src/lib/motion.ts`; a unit test keeps them equal)

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | every "go": fly, drop, slide, spin |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | every "pop" with overshoot: plus, tick, star, heart, return |
| `--act-press` | 180 ms | toggle bump, blink, the stepper number |
| `--act-short` | 360 ms | add, clear, paste, copy, next / prev |
| `--act-mid` | 480 ms | keep, save, upload, download, delete, connect, play, the success ring |
| `--act-long` | 600 ms | refresh, check (retry 560) |
| `--act-fail` | 320 ms | the failure shake |
| `--act-rewind` | 360 ms | the Undo rewind and `.is-returning` |
| `--act-fade` | 240 ms | the reduced-motion stand-in, the nudge |

Send keeps the paper plane's own timings: 520 ms flight with its trail, 240 ms return, 300 ms fade under reduced
motion (`--send-fade`, also for a labelled send button). A labelled send flies mostly up (+8 / −16 px, 18 px trail)
so its glyph fades out before it reaches the button's words; only the icon-only paper plane flies the full +34 / −30 px.

**The kinds**

| Kind | Glyph | What it does | Used by (examples) |
|---|---|---|---|
| `send` | paper plane or the button's icon | flies off up and right with a trail, a fresh one fades back | Make clips, Ask Send, Review Upload, TikTok Upload, Ask Clip Factory |
| `keep` | heart | pops and floats up with a bone ring | (kept for later use; Review Upload plays `send` since §33) |
| `add` / `remove` | plus / minus | plus turns 90° and pops; minus squashes | steppers, Write a skill |
| `delete` | bin | tips and drops, fresh one | Remove, skill Delete |
| `throw` | bin | tossed up and away from the label, fresh one | Throw away |
| `clear` | x | turns and shrinks away, fresh one | Clear link, Cancel upload |
| `save` / `tick` | check | pops in with a ring / pops without one | Save keys, Save skill / I did this, chips |
| `upload` / `download` | arrows | shoots up / drops, fresh one | file pickers (when the file arrives) / Get the app |
| `copy` / `paste` | copy / paste | a ghost sheet slides off / drops in | Copy chips / Paste |
| `refresh` / `retry` / `undo` | arrows | one turn clockwise / one turn back with a spring / a half turn back | Refresh numbers / Try again / Not done yet |
| `connect` / `disconnect` | link / log out | squeezes and snaps with a ring / slides out and back | Connect, Sign in / Sign out, Disconnect |
| `check` | check circle | a two-ring radar | Check it |
| `star` | star | spins and pops on with a ring; settles off | Best this week |
| `play` / `stop` | volume / stop | sound rings / the square shrinks | sound cards / Stop job |
| `next` / `prev` | chevrons | slides out the way it points, fresh one in (down for Show older jobs) | week arrows, Show older jobs |
| `nudge` | chevron | 4 px and back: "nothing further that way" | Later week on the newest week |
| `toggle` | the chosen label | bumps 1.06 | Segmented, device chips |
| `blink` | eye | closes and opens | Show / Hide password |

State-driven turns (no kind): expand chevrons turn 90° and the sidebar icon 180°, 240 ms, both ways.

**Reduced motion** (Settings › Look & feel › Motion › Reduce motion, or the system `prefers-reduced-motion`)
- Every kind becomes a 240 ms fade: the glyph dips to 0.45 opacity and tints green. No rotate, translate or scale, no
  rings, ghost or trail. Send keeps its 300 ms fade. The nudge does nothing.
- A failure is a vermilion tint only; Undo is the same fade; chevrons switch angle at once.
- The switch applies to the very next tap, without a reload.

**Building it**: `act="keep"` on a `Button` or `LinkButton` is enough for most buttons; a screen takes a handle from
`useAction(kind)` when it must call `fail()` or `rewind()` later, and passes `playOnClick={false}` when the motion
belongs to a later moment (a file arriving, a keep starting). A raw `<button>` wraps its icon in `<ActGlyph>`. Do not
hand-roll a new animation per button; add a kind to `motion.css` and `lib/motion.ts` instead. Try every kind at
`/__motion` in the mock app (`npm run dev:mock`).

### Sliding highlights and the cursor

* **Glide.** In every pick-one bar (segmented bars, Library's view tabs, the sidebar, the phone tab
  bar) the chosen highlight slides to the new choice on a spring and stretches a little on the way (CONTRACTS §20.13).
  It never slides on resize, and jumps under Reduce motion.
* **The cursor is always the arrow.** Never `cursor: pointer`, never an I-beam, never a wait or not-allowed cursor.
  Pressable things show themselves on hover (CONTRACTS §20.14). Every new control needs a visible hover state.
* **Ask mark.** Ask Clip Factory uses its own mark (chat bubble, play button, vermilion dot), never a generic AI sparkle
  (CONTRACTS §20.15).
