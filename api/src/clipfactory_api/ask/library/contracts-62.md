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

**Clip Factory › Library and a clip's page (`web/src/lib/clipDeletes.ts`, `screens/library/DeleteClipButton.tsx`)**

- **C1.** Every kept clip (confirmed, publishing, posted, post-failed, or kept when its job was deleted) has Delete on
  its Library card and at the right end of its page's Back row. The sheet: `Delete “{hook}”?` (60 characters),
  "You can't get it back.", plus X3 with the platforms it is posted on. Then "Clip deleted." with Undo for 5 s. On the
  clip's page, Delete goes back to the Library, and Undo opens the clip again.
- **C2.** `DELETE /v1/clips/{clipId}` → `204`. Any status, the caller's own clip only, and only if its status has not
  changed since it was read. It removes the `CLIP#` item, its S3 files (`jobs/{jobId}/clips/{clipId}/` and the named
  keys), its vector, every `POST#` item of the clip and each post's `STAT#{postId}#` snapshots. Nothing is taken down
  on a platform. `CRSUB#` items stay (as on a job delete). `404` "We could not find that clip." (another owner's, gone,
  or not a clip id). `409`, nothing deleted: "Your Mac is posting this clip right now. Wait until it's done, then try
  again." (a post with `macState` `working`), "This clip is being posted right now. Wait a minute, then try again."
  (`publishing`, or a post `queued`), "This clip just changed. Try again." A clip being posted shows that line at once
  instead of the sheet.

**Clip Factory: things that already had an API but no button**

- **C3. A campaign's logo** (§53): "Remove" next to "Change". The logo goes at once with Undo for 5 s, then
  `DELETE /v1/contentrewards/campaigns/{campaignId}/logo` (keepalive). A new logo picked inside the 5 s cancels it.
- **C4. A platform's developer keys** (Settings › Set up posting): "Remove keys" next to "Change keys". The sheet:
  "Remove your {Platform} keys?", "This also disconnects your {Platform} account (@handle). Setting {Platform} up again
  is long work for a grown-up.", "Keep them" / "Remove". Then `DELETE /v1/setup/{platform}/keys`. No Undo (it
  disconnects).
- **C5. Other notification devices** (Settings › Notifications): a folded "Your other devices (n)" list, each with its
  name, the day it was added and Remove (after a confirm, `DELETE /v1/push/devices/{deviceId}`). This device keeps
  "Turn off here". No fold when there are none.
- **C6. The Whop key** (Get paid › Whop): "Forget my key" (with a confirm) while a key is saved and Whop is not
  connected. `DELETE /v1/getpaid/whop/key` → `204` (also when nothing is saved): it deletes the run-time secret
  `{prefix}whop/app` (created by `PUT /v1/getpaid/whop/key`, never by Terraform), sets `PAYCONN#whop` to
  `not_connected` and drops `keyHint`, `reason`, `connectedAt` and `refreshLeaseUntil`. `PAYOUT#` items stay. `409`
  "Stop Whop first." while connected or needing a reconnect; `404` "Nothing to forget." for another user's secret;
  `503` "Coming soon." while Whop or Content Rewards is off.

**Clips Funded › Review › Posts and a character's AI picture**

- **F1. Posts.** Each row on Review › Posts has "Cancel post" (not sent yet: queued, waiting for room on Clip
  Factory's shared app, or waiting for the Mac) or "Delete" (failed, needs attention, a stopped Mac post, posted).
  Nothing shows while a post is being sent. The sheet: "Cancel the {Platform} post?" with "It won't be posted.", or
  "Delete the {Platform} post?" with X3's line; "Keep it" and the action. A 404 counts as gone.
- **F2.** `DELETE /v1/workspaces/{ws}/publishing/{publishingJobId}` → `204` (`stories` workspaces only, the publishing
  routes' workspace check). One conditional DeleteItem on the status, `updatedAt`, `flowRun` and no `publishHandle`
  as read. Every write of the story flow and the Mac claim needs the item to exist, and a post coming back from its
  wait first takes it with one conditional write (`_take` in `flows/story_flow.py`), so a canceled post never goes
  out. A posted record goes from the app only; the platform is never called and the story's `posted` stays. Deleting
  a Mac job clears the helper's "needs you" hold on it. `404` "We could not find that post." `409` "It is being posted
  right now. Wait a minute, then look again.", "Your Mac is posting it right now. Wait a minute.", or "This post
  changed a moment ago. Look at it again."
- **F3. A character's or vehicle's AI picture.** "Remove" whenever there is one (even with AI pictures switched off).
  The sheet: "It is deleted. You can't get it back. {name} keeps the drawing." `DELETE
  /v1/workspaces/{ws}/characters/{characterId}/portrait` → `204` (again `204` when there is none): every portrait
  asset, every file under its `portrait/` folder, and the `portrait` and `portraitJobId` fields go. `404` for an
  unknown character; `409` "A picture of {name} is being made. Wait until it is done." (conditional on the
  `portraitJobId` read).

**Clips Funded › Library files and chat pictures (`web/src/stories/studio/DeleteFile.tsx`)**

- **F4. A Library file.** Delete on each file a video does not need (`LibraryItem.inUse`, an added field, is false).
  The sheet: `Delete “{file}”?`, "From “{video}”. Only this file goes. You can't get it back."; then Undo for 5 s.
  `DELETE /v1/workspaces/{ws}/library/{assetId}` → `204`: the file's row, then its S3 object only when nothing else
  points to the same key and the key is inside this workspace's folder (an old storyboard's `.writer.json` goes too).
  Deleting the cover a story shows drops its `coverKey` and bumps its version. `404` "We could not find that file."
  (another owner's, a Design with AI picture, a bad id). `409`, nothing deleted: "The video needs this file. Delete the
  whole video in Production instead." (the current final video, storyboard, scene still or clip; any key the story
  names; the writer's newest storyboard), "This is the character's own picture. Change it on the character's page.",
  "This video is being made. Try again when it is done." Deletable: older versions, WebM and MOV copies, covers,
  captions, sounds, copies of character pictures.
- **F5. A chat picture.** Each sent picture has a small round trash ("Remove this picture"); the sheet "Remove this
  picture?", "The words stay. You can't get the picture back.", "Keep it" / "Remove". It then shows as a "Picture
  removed" tile. Take out in the tray also deletes the uploaded file (best effort). `DELETE
  /v1/workspaces/{ws}/chat/{convId}/attachments/{assetId}` → `204`: a waiting picture leaves `uploads` (the `rev`
  checked write), a sent one leaves its message's `attachments` and the message counts it in `picturesRemoved` (an
  added field, only when above 0); then the S3 object goes if it is in that conversation's `chat/` folder. `409` "Wait
  for the answer, or tap Stop." while an answer is being written; `404` "We could not find that picture."

**Left open (owner decisions, not built)**

- **O1.** Taking a live post down on a platform: never done by the app (X3). A clip's or video's post records go with
  it (C2, F2).
- **O2.** The bank-reading app key and app ID (Get paid › Your bank, behind its flag): "Forget my bank" keeps them in
  Secrets Manager on purpose; removing them is left for the owner to ask.
- **O3.** A deleted posted record no longer blocks posting the same video to that platform again.
