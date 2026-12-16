## 79. The app feels special: pixel moments and one motion system (owner request, 2026-12-14)

The owner's request: "I want you to use all new skills we have to make the app more special in regards of UX and UI,
this means more robust animations in pixels and etc as you see fit and many more".

This section adds to [§20](#20-action-animations-owner-request-2026-11-16), [§49](#49-numbers-roll-when-they-change-owner-request-2026-11-24)
and [§61](#61-dimensional-system-and-drawn-motion-both-apps-owner-request-2026-11-29). It changes no stored shape and
no API. The owner's own rules win over any design-skill advice: celebrations, glass, the arrow cursor, the AskMark,
Glide and the workspace switch stay. The tokens and classes are in
[UX_DESIGN_SYSTEM.md](UX_DESIGN_SYSTEM.md#one-motion-family-and-pixel-moments); see
[ADR-144](DECISIONS.md#adr-144-pixel-moments-and-one-motion-family).

**The direction.** An edit bay at night: the dark bottle-green glass desk with its loupe (the magnifier glass), bone
paper tags, the vermilion record light, the 9:16 crop frame, and the low-res pixel look of stream overlays. Colour
and richness go only to the clip itself, the win and numbers going up; the chrome stays quiet glass.

- **M1. One easing family.** `--ease-move` (movement, progress, strokes, FLIP, crop marks closing), `--ease-settle`
  (arrivals, fades, exits, hover, colour) and `--ease-pop` (only a press release, the done tick, a badge pop and
  celebrations). The Glide curve, `--ease-unfold`, `linear` for spinners and live sweeps and `steps()` for pixel art
  are kept apart on purpose. Nothing that moves across the screen bounces.
- **M2. Five durations.** `--t-tap` 140, `--t-quick` 200, `--t-move` 360, `--t-long` 600 and `--t-celebrate` 1400 ms.
  The pinned specials keep their values (the 900 ms graph line, the 520 / 240 ms paper plane, the 450 ms app slide,
  the 750 ms roll, the 700 ms progress fill). The older tokens keep their names and values; new code uses the new
  names.
- **M3. Only transform, opacity and colour move** (and a stroke's dash offset). Never width, height, top, left,
  padding, margin, a background position, a shadow's size or a filter. Every transition names its properties.
- **M4. The physical model.** A press pushes down to 0.97 and springs back. An arrival lifts 12 px toward the lamp. A
  yes is set down (8 px), a no is swept off (16 px sideways, scale 0.98). Neighbours close the gap by a transform
  slide, never by height. A refused tap shakes 0, −4, 4, −2, 0 px with the deny sound.
- **M5. Pixel moments only at a success, an arrival or a delete.** Success: `celebrate()` (the crop marks close in,
  a pixel burst of 40, 70 or 120 squares, the success sound when the owner's tap caused it). Arrival: the crop marks
  frame a newly arrived card, no burst. Delete: the card crumbles into 8 px blocks while it is swept off; Undo steps
  it back. Never on the sidebar, the tab bar, the workspace switch or dock, the update bar's chrome, headers, a page
  change, a glass surface, a focus ring, loading, scrolling, hover or a routine toast.
- **M6. The signature: pixel crop marks and the drawn tick.** Four L-brackets of 4 px bone cells (the clip maker's
  9:16 crop frame) snap around a thing at its moment, and every "done" ends in the same hand-drawn checkCircle
  (`<DoneTick>`). Neither is used anywhere else.
- **M7. Reduced motion on both switches** (the system setting and Settings › Look & feel › Motion): no travel, no
  marks, no burst, no shake; ticks, bars and numbers show their end state at once. Every new class has its end state
  under both, and every script effect checks calm itself.
- **M8. Nothing loops unless it is live** (running, thinking, loading, recording, live). A teaching cue plays a fixed
  count (`.once-3`), then rests. A finished progress bar stops its running light.
- **M9. Sounds on taps only**, never on scroll, a poll or a live event; the success sound only when the owner's own
  tap caused the success. Calm motion keeps the sounds.
- **M10. The owner's celebrations stay and grow.** Upload in Review keeps its confetti, the update bar's All set keeps
  its own, and the celebrations of a hit, a skill and a follow keep playing (in the pixel look where §79's areas say
  so).
- **M11. The glass engine is untouched**, and nothing adds a backdrop blur or a tint. The pixel canvas is one fixed
  overlay on the page, never inside a glass element, removed when nothing plays and paused while the tab is hidden.
  Clips Funded never gets a Clip Factory pixel effect: it keeps its own `celebrate()` and engine.
- **M12. Page changes stay still** ([§20.16](#20-action-animations-owner-request-2026-11-16)): no animation on the
  shell, the main column or a page, and no View Transitions.
- **M13. Per area.**
  - **Shell**: the sidebar folds with no layout animation (labels fade, the page slides by transform, the glass rail
    snaps its width in one frame); the collapse button has the tip "Hide menu" / "Show menu"; toasts leave with a
    drop and their neighbours close the gap; a success toast shows the drawn tick; the update bar's glyph becomes an
    up-arrow in a circle; Ask's mark breathes 2 cycles and loops only while thinking; Get the app celebrates when it
    is installed.
  - **Home**: Make clips and a finished upload celebrate; Working now's numbers roll and a finished job ticks, then
    leaves; a new clip lifts into Ready for review with the crop marks; the money goal celebrates once when it is
    crossed; "Pick for me (5–10)" reads "For me" on a narrow phone (the form has no fold, so the range stays in the
    choice's name for screen readers). While jobs run, a one-line live strip at the top shows them, but only when
    Working now starts below the first screen (decided once when Home opens, never on scroll), so a tablet keeps main's
    layout and the Ask button stays clear of "All jobs".
  - **Review**: Upload's crop marks close on it (following it as the page moves), then its own confetti goes off
    (kept, not turned pixel) and the hook slides into the kept row; Use my
    settings shows the drawn tick; Throw away crumbles and Undo steps it back; the counts roll and the nav badge
    matches the header during Undo; a failed Upload shakes.
  - **Library and Jobs**: a finished job's bar turns leaf, its pill draws its tick once; deletes crumble and the list
    closes the gap; filter and sort slide the cards; live arrivals lift in; healthy uploaded rows fold into one line
    with the per-app rows behind "See how it did".
  - **Settings**: saving an Ask key, turning notifications on and picking a sound celebrate; the counts roll; Ask's
    answer holds back half-written markdown and only its first action is the main button; the sparkle next to Ask
    becomes the AskMark; icons get a meaning (a bulb, sliders, a palette); the greeting is "What do you want to do?".
  - **Money**: Refresh rolls the numbers and the success sound plays only after a tap that raised them; auto-posting
    ON celebrates (never changing the setting itself); a goal reached celebrates once, then rests with a quiet rim;
    each place card is a title, a one-word status and one button with the how-to in one fold; "MONTHLY MRR" reads
    "Money each month".
  - **Clips Funded**: its own engine only (count-ups, one leave class, one press, a wiggle on a limit, cross-fades,
    one-line Needs-you banner, an Ideas card with Make the video as its one main button and the rest in one "More"
    fold, Pip at work on a video being made), in its own PR.
- **M14. Kept on purpose** (reported, not changed):
  1. The AskMark itself is unchanged; only its dot rests after 2 breaths unless Ask is thinking.
  2. The update bar's sparkle becomes the up-arrow (the no-sparkle rule names Ask only; recommended).
  3. The sparkle next to Ask in Settings becomes the AskMark (the owner's rule).
  4. Home's and Library's `.stat__dots`: decided by the owner (2026-12-14), they are the last 5 posts
     ([§86](#86-the-5-dots-are-the-last-5-posts-owner-decision-2026-12-14)).
  5. The exclamation marks of a celebration stay ("All set!", "Started!", "Uploading to 4 places!", "You're in!",
     "Connected!", "Copied!", "You follow X now!", the Clips Funded toasts); only Ask's greeting loses its "Hi!".
  6. Glows that carry meaning stay (the overlay's soft light, the live avatar ring, the spotlight ring, the update
     bar's done glow, Clips Funded's logic of light). The Earn card's Ready halo becomes one celebration, then rest.
  7. Page changes stay still, a sheet closes at once, the switch's mark fallbacks stay, Clips Funded's caps captions
     and Pip's loops stay, glass stays everywhere and celebrations stay.
  8. "CR active / CR inactive" stays (the owner's own words, §53).
  9. The copy and layout diets never drop which account, money, public or private, what can't be undone, an error
     and its fix, or a legal line.
  10. Home's drop fill keeps its look; only its place on a phone is fixed (an open question).
  11. Ask's panel over a busy page: the glass engine is off limits, so this is reported only.
  12. The sidebar's glass rail snaps its width in one frame, because clipping or scaling the glass would fight the
      lens.
  13. Review's player is not made sticky on a computer: the owner asked for it to scroll with the page, never sticky
      and never fixed (2026-11-20). (Changed by the owner on 2026-12-16: §102.)
- Tests: `web/test/pixel.test.ts`, `celebrate.test.ts`, `listRise.test.ts`, `leave.test.ts`, `seenOnce.test.ts`, plus
  `calmMotion`, `drawIn`, `motion`, `sendMotion`, `roll` and `designTokens`. Every sample plays at `/__motion` in the
  mock app.
