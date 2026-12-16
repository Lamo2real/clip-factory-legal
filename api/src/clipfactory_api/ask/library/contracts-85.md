## 85. Toasts wait while you read them, sounds wait for the first tap, big files and short jobs say so (2026-12-14)

Under the owner's request to "fulfill the business requirements ... and then finish the project" (finish plan,
package 13). Every part keeps what was there; nothing owner-requested is taken away. Click sounds stay on taps only
and every celebration stays.

- **T1. A toast holds its time while you read it.** While the mouse is on a toast (a real move onto it, not a toast
  that slid in under a pointer standing still) or the keyboard is in it (Tab to Undo or the close X), its time stands
  still. That includes an Undo toast's commit timer and its countdown bar along the bottom edge (`.is-paused`,
  `animation-play-state: paused`). When both have left it goes on with the time it had left. A finger never holds a
  toast. Closing the page inside the Undo window still carries out the action (unchanged). `ToastClock` in
  `Toasts.tsx`.
- **T2. No audio before the first tap.** The sound engine builds its `AudioContext` only once the page has had a tap
  or a key press (`navigator.userActivation.hasBeenActive`; browsers without it behave as before). A sound asked for
  before that (an error toast while a screen loads) is silent, so Chrome no longer warns "The AudioContext was not
  allowed to start". The phone buzz on Android waits for the first tap the same way.
- **T3. Home's hit cheer only after a tap.** The success sound for a hit seen for the first time (Home's "A hit!"
  tile) played as Home loaded, the one sound that played on page load. Before the page's first tap it now stays
  silent: the confetti still bursts at once. A cheer saved for the next tap would land on top of whatever that tap
  does (two sounds for one tap), so it is not saved. A hit that arrives after a tap cheers at once, as before.
- **T4. With Sounds off, a card tap still picks (UX-15 AC6).** Tapping a sound card in Settings › Look & feel ›
  Sounds while Sounds is off picks it silently: the **Picked** badge moves to it and draws its tick, `aria-pressed`
  follows, and the pick saves. Nothing plays and the number sends out no rings. The "Sounds are off" note and its
  **Turn sounds on** button stay. The toast "Sounds are off. Turn them on to hear it first." is gone (the note already
  says it). This matches §15.3 (previews stay silent while Sounds is off) and UX_DESIGN_SYSTEM.md.
- **T5. Too big to read (BR-33 AC4).** A chip for a picture over 3.75 MB (3,932,160 bytes) or a PDF over 4.5 MB
  (4,718,592 bytes) says "Too big to read, saved" after its size. These are the model's own limits that the agent
  already skips at (`agent/src/clipfactory_agent/attachments.py`). `canRead(type, size)` and `unreadLine` in
  `web/src/lib/attachments.ts`. Other kinds keep "Saved, but Clip Factory can't read this kind of file." (§52 F6).
- **T6. A short job says so (BR-04 AC2, web part).** A finished job with `job.shortOf` set (a number above 0: how many
  clips short of its minimum; the agent's part adds the field) shows one plain note under its steps: "This video only
  had 3 good moments." (1: "only had 1 good moment"; 0: "had no good moments"). Without the field (an agent from
  before it, or enough clips) nothing shows. `JobShortNote` in `JobNote.tsx`. Stored shapes: `shortOf` is a new
  optional field only.
- Tests: `web/test/toastPause.test.tsx`, `web/test/sound.test.ts` (no context before the first tap),
  `web/test/attachments.test.tsx` (the limits), `web/test/jobNote.test.tsx` (`JobShortNote`) and
  `web/e2e/settings-tree.spec.ts` (a card tap with Sounds off picks silently). See
  [ADR-150](DECISIONS.md#adr-150-toasts-pause-while-read-audio-waits-for-the-first-tap).
