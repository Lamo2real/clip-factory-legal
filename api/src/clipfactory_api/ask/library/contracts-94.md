## 94. Review: Undo after Upload, edit your take, the decision in reach on a phone (owner request, 2026-12-14)

From the finish plan's Review package (ROADMAP phase 2, items 6 and 8). It wins over §55 T8 ("read-only") for takes
that can be drawn again.

**Undo after Upload**

- **U1. The wait.** Upload (or Upload to N) does not send at once. The card leaves with its celebration, and a toast
  "Uploading your clip." with **Undo** shows for 8 s (`UPLOAD_UNDO_MS`, `web/src/lib/uploadUndo.ts`). The confirm
  call goes out only when the 8 s are up.
- **U2. Undo.** Undo inside the 8 s sends nothing. The card comes back where it was, with what was picked.
- **U3. Leaving still uploads.** The wait lives outside the page (like Throw away's, `throwAways.ts`): going to
  another page keeps it, and the clip still goes up when the 8 s are up. Closing or reloading the tab sends it at
  once (the toasts commit on `pagehide`), with `keepalive`, exactly once: the toast commits a single time.
- **U4. Auto-posting never waits on it.** During the wait the clip is held (`POST /hold`, §46.9) so auto-posting does
  not pick it up as well. Undo lets go of the hold. Auto-posting itself has no wait and is not changed.
- **U5. A failed upload** brings the card back with its note (the same words as before), so nothing is lost.
- **U6. Tests.** The mock build sends at once unless a test sets `__cfMockFaults.uploadUndoMs`; the app (no mock)
  always waits 8 s.

**Edit your take**

- **T1. Edit.** Under the hook, the "Your take" line has a small **Edit** button (`aria-label` "Edit your take"). It
  opens one field with the words (up to 90 letters), **Save** and **Cancel**. Enter saves, Escape cancels.
- **T2. The rules are §55 T1's:** 4 to 16 words, up to 90 letters, no # or @, not all capital letters. Emoji and
  unseen characters are taken out. A slip is said under the field and nothing is sent.
- **T3. The API.** `PATCH /v1/clips/{clipId}/take {take}` stores the new words in one new field, `takeEdit`. `take`
  (what the agent wrote) is never changed. The same words change nothing. The original words again put the clip
  back as it was.
- **T4. Drawn again.** The take is in the clip's picture, so the edit is drawn by the agent like a §53 edit
  (`overlay.take`, `overlay.status` working, then ready): the old words are covered by the same box and the new words
  are drawn in it, over the same seconds. A logo or text edit and the take edit keep each other. The card says
  "Drawing it…" and "Your edit is ready." when done. If the drawing fails, the line says so and the clip is unchanged.
- **T5. Which takes.** Only a take whose place was kept (`takeShown`, written by the agent from this change on) can
  be edited. A take a voice says (`takeSpoken`) stays as it is ("A voice already says this take, so it stays as it
  is."), and so does a take on a clip made before this change. Those keep the read-only line of §55 T8.
- **T6. Stored shapes add fields only:** `takeShown {startSec, endSec, bottom}`, `takeEdit` and `overlay.take`.

**The decision in reach, and the copy**

- **D1. Phones (under 768 px).** The decision row (Throw away, Upload) sticks above the tab bar while its card is on
  screen, as a bar the page scrolls under (the tab bar's glass, no blur). Throw away is its bin icon there (its name
  stays for screen readers), so Upload keeps its whole label. At 375x812 both are on the first screen. The bar ends
  short of Ask's circle, which keeps its home spot on the bar's row (§19.8), so Ask never sits on Upload or fades out.
  Under 360 px both do not fit on one row, so the bar takes the card's whole width just above the circle.
- **D2. The video** is at most `min(62dvh, 560px)` tall. "Use my settings" and More details stay as they are (§36).
- **C1.** A clip whose video does not load says "The video could not load." with a **Try again** button, and the
  toast says "This clip's video could not load. Tap Try again."
- **C2.** TikTok's note: "TikTok can take a few minutes to show your clip."
- **C3.** A clip kept for a platform not set up yet: "Saved · Needs setup".
- Tests: `api/tests/test_clips_take.py`, `agent/tests/test_overlay.py`, `agent/tests/test_take.py`,
  `web/test/uploadUndo.test.tsx`, `web/test/takeEdit.test.tsx`, `web/e2e/review-undo-take.spec.ts`. See
  [ADR-159](DECISIONS.md#adr-159-upload-waits-8-s-behind-undo-and-an-edited-take-is-drawn-over-the-old-one).
