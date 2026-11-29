## 62. Delete everything, both apps (owner request, 2026-11-29)

ADR-120. Everything the owner makes can be deleted, with one pattern.

The owner, on Clips Funded › Production: "why cant i delete them ?" and "fix that too", and earlier the same day: "it
should be really easy to do CRUD on everything here. So create, read, update, delete, everything. Nothing should not
be deletable."

**The pattern (both apps)**

- **X1. One Delete per card.** A trash icon plus the word "Delete" (or "Remove" for a part of something), never an icon
  alone. It sits with the card's other buttons and is never the main (orange) button.
- **X2. Ask first.** A glass sheet titled `Delete “{name}”?` (or `Delete {n} videos?`) says in one line what goes and
  that it can't be got back, then "Keep it" and "Delete". Escape, a tap outside and Close are "Keep it".
- **X3. Posted things stay posted.** Deleting something that was posted adds "This only removes it from the app. It
  stays on {platforms}." Nothing is ever unposted or taken down on a platform.
- **X4. Undo where it is cheap.** The item leaves the list at once with a "Deleted “{name}”." toast and Undo for 5 s;
  the real DELETE runs when the toast goes. No Undo when waiting would cost money (a video being made) or when the
  page the item lived on is left at once (a video's own page): the delete runs straight after the sheet.
- **X5. Scoped.** Every delete is the owner's own item in its own workspace only. A Clips Funded delete never touches
  Clip Factory's items, another workspace, the table, the user pool, the secrets or the bucket themselves.
- **X6. Looks.** Liquid glass sheets and bars (`.st-glass--float`), the drawn arrival motion (`lift-in`, §61), no
  celebration on a delete, and the cursor never changes.

**Clips Funded › Production (`web/src/stories/studio/DeleteVideos.tsx`)**

- **P1.** Every video card (Being made, Not made yet, Made; drafts already had Delete, §45.47) has Delete beside Move
  and Open / Watch it. A video's own page has a Delete pill in its header.
- **P2. Pick several.** A "Pick several" button in the header puts a round tick on every card and a floating glass bar
  at the bottom ("{n} picked", "Delete {n}", "Done"). Delete {n} opens one sheet listing the names (up to 6, then "and
  {n} more").
- **P3. Being made.** The sheet adds "It stops being made first." The delete runs at once: `DELETE
  /v1/workspaces/{ws}/stories/{storyId}` (§45.5) cancels the job and stops its agent session outright before the files
  go, so the run spends nothing more.
- **P4. What goes** (unchanged API, §45.5): the story, its production jobs, its assets and every S3 file under the
  story's prefix; the series and the idea forget it. Publishing jobs and posts already on platforms stay (X3).
- **P5.** A 404 on the delete counts as deleted. A failed delete brings the card back with "That video could not be
  deleted. Try again." (or "{n} videos could not be deleted. Try again.").
