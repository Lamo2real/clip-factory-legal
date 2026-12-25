## 128. Press once (2026-12-25)

Never twice.

### Lost replies (2026-12-23)

The Mac may retry a lost pressing reply twice before clicking (§47). The step accepts optional
`retryPress: true` only with pressing and an attempt. Recheck ownership, posting switches, campaign,
account, label and privacy. A recorded server press stays find-only on later ticks. A confirmed Studio
link survives a failed completion request for that clip, account, device and attempt only.

### A press is remembered (2026-12-25)

On 23 Dec the helper made a new post (`post`, not `find`) of a clip whose Post button it had pressed the day before.
The claim read only the job, and a fresh claim wiped the ledger's press. It adds to §47.6, helper 1.4.1.

A clip or job **may have been pressed** when the job says `pressedBefore`, or the Mac's ledger holds a press
(`maybePressedAt`, carried over every claim; also an older `pressedAt` or `earlier` ids). A pressing the server never
agreed to (`authorization_failed`) is not a press. A `pressedAt` job is still never posted (§47.6).

Before any new post of such a clip the helper reads Studio › Posts, scrolled to its end:

* A row holds it: its link is reported as done. Nothing is uploaded.
* The list is unreadable (no rows and no "no posts" line, a row without words, or no end): nothing is uploaded. After three
  tries it stops: "Your Mac couldn't read your TikTok posts, so it didn't press Post again. Tap Try again."
* Clearly not there, and the owner asked: it posts. "Asked" is the server's `pressedBefore` with its late enough
  Try again (§47.3), or `againAt` at least `FIND_FOR_MS` after a press only the Mac remembers.
* Clearly not there, and he did not ask: it stops with "Your Mac may have pressed Post for this before and doesn't
  see it on TikTok. Check your TikTok. Not there? Tap Try again."
* A Clips Funded row with its caption that may be an older story's (further down the list, or the Mac's ledger lost
  the press) is not reported: it stops with "Your TikTok has a post with these words, so your Mac didn't press Post.
  Your story there? Tap It's on TikTok."
* A stopped Clips Funded post with `pressedBefore` offers It's on TikTok, and a Try again that asks first.

| Interrupted | What happens next |
|---|---|
| Before `pressing` (crash, sign-out, no network, Mac off) | No press. The Mac resumes or retries the post. |
| `pressing` sent, the server never agreed | No click. Clip Factory's post is resumed; if the server did record it, only looked for. |
| The same in a Clips Funded lane, or a crash before the answer | Only looked for; after 30 minutes the owner is asked. |
| Server agreed, then crash or sign-out before or after the click | Only looked for; after 30 minutes the owner is asked. |
| The done report is lost (Clip Factory) | The kept link is sent again; nothing is uploaded. |
| A new day, any number of restarts | The press does not expire. |
| The Mac's state file is lost | A `pressedAt` post is never claimed again (the owner answers it). `pressedBefore` still looks first. |

Each Mac keeps its own ledger and each person's queue is their own (§110): a member's helper never reads, claims or
retries the owner's post. Offline coverage: `mac/tiktok-helper/test/tick-token.test.js`, `test/plan.test.js`,
`api/tests/test_tiktok_mac.py`.
