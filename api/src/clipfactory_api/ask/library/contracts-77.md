## 77. Make more like a hit: when a clip goes viral, study it and make 1 more like it (owner request, 2026-12-14)

A hit gets one more like it.

The owner's request: "every time you upload and something goes viral, then that doesn't matter which platform it is,
as long as it goes viral, then I need you to study that viral video and then try to upload a similar video again, or
similar edited video again, and just following that structure."

This section adds to [§16.12](#1612-learn-from-results-creator-lessons-from-day-7-numbers-owner-request-2026-11-18),
[§46.5](#465-which-clips-autopostpickpy) and
[§57](#57-reference-videos-edit-like-these-owner-request-2026-11-28); only §46.5's order gains one rule. Clip Factory
only: it reads `USER#{u}` posts, clips and jobs, never a Clips Funded item.

**How each part is met.** "Every time": automatic, on by default, each hit handled once. "Doesn't matter which
platform": each post is judged against its own platform, a hit on any one triggers, a clip makes at most one
follow-up. "Goes viral": an early check (S2) with the day-7 winner as the backstop. "Study": a blueprint plus the hit
as a reference video (S3). "A similar video": a new moment from the same source video; "or similar edited video": the
same moment cut again (S4). "Following that structure": the blueprint steers the pick and length, and the hit's own
style is pinned for the render. "Upload": it lands in Review and goes up only through the owner's Upload or the
auto-posting he already set (S5).

- **S1. What the owner sees** (word for word):
  - **Home**, after the Ready for review row: a tile **A *hit*!** (`data-help="home-viral"`), hidden when there is no
    hit or the load fails. Up to 3 rows: the cover, the views rolling with "views on" and the platform's mark, a
    one-word status and one line ("{multiple}x your normal." or nothing), and at most one small button:

    | State | Status | Button |
    |---|---|---|
    | making | Making… | Watch (the job) |
    | ready | Ready | See it (Review, at the clip) |
    | posted | Posted | See it (the clip's page) |
    | waiting | Waiting | none |
    | no_video | Waiting | Make clips (Home); line "Add a new video to make more like it." |
    | off | Off | Make one |

    One fold, **Why**: "Same kind of moment. Same start. About the same length. Nothing posts without you." With
    auto-posting on, the last sentence is "It goes out with your auto-posting.", unless a shown hit's follow-up is a
    re-edit (`same_moment`, never auto-posted, S5): then it stays "Nothing posts without you." The first sight of each hit plays the
    usual confetti and success sound (none with reduced motion); seen hits are kept in `cf.viral.celebrated` (at
    most 50).
  - **Review**: a follow-up clip has one more tag, "Like your hit", or "New edit of your hit" for a re-edit, with an
    up-trend mark (never a sparkle). Its picked-for line is "Like your hit: 1.2M views on TikTok" or "New edit of your
    hit: 1.2M views on TikTok".
  - **Settings › Clip making › What it learned**: the first row, **Make more like a hit** (`viral-more`), a switch that
    saves at once. "When a clip goes viral, it makes 1 more for Review." Fold: "Nothing posts without you or your
    auto-posting. Up to 3 a day." The intro adds "A clip that takes off early is checked after 1 to 3 days."
  - **Settings › Notifications**: **A clip is a hit** (`notify-viral`). **Reference videos**: a "Hit" tag on a viral
    reference. **Auto-posting**, Next up: "Clips like your hits go first. Then the oldest."
- **S2. Went viral** (constants in `api/src/clipfactory_api/learning_rules.py` only):
  - **The early number**: the views of the first real views reading taken at an age in [E, 1.25·E] after `postedAt`,
    with E = 24 h for YouTube, TikTok and X, and 72 h for Instagram and Facebook (Meta's views lag up to 48 h). The
    stats refresh freezes it inline when it reads views in that window; later than 1.25·E it is "missing" for good.
    The daily run rebuilds missing ones from `STAT#` readings (at most 300 posts per owner per run); those backfilled
    numbers are never judged. A post the owner marked as posted himself (`by: "you"`, not his Mac) is "skipped": its
    time is his tap, not the platform's.
  - **The early check**: §16.12's judge on the early numbers with stricter values: 3x the median (`EARLY_RATIO`), z
    3.0 and at least 1,000 views, per creator, else across all, per platform. With no baseline yet, an early number
    of 50,000 or more is a hit (scope "floor"). Each post is judged once, within 3 days of its freeze.
  - **The backstop**: a day-7 winner (§16.12, unchanged) with at least 1,000 day-7 views.
  - **Never a hit**: a private test post, a post not public to everyone, a YouTube upload whose own choice
    (`postOptions.privacy`, §36.3) was unlisted or private (a campaign post always went up public), a post not
    `posted`, or older than the baseline window. Platforms are never added up.
  - **When**: the stats tick that froze a number kicks the learn Lambda for that owner at once; the daily run is the
    safety net. So a hit is seen about 24 to 30 h after posting (YouTube, TikTok, X) and 72 to 90 h (Instagram,
    Facebook), against 8.5 to 9.5 days for day 7.
- **S3. Study.**
  - **The blueprint**, built by code from the stored Clip, Job and Post: the kind of moment, length, layout, hook and
    its words, words per second, the first word's time, score, posting hour, summary, picked-for, "your take", the
    source span, the creator and the source title (texts at most 200 characters).
  - **The hit as a reference video**: on the first try the agent copies the posted clip file to `refs/` as a §57
    reference named "Your hit · {Platform}" with `origin: {kind: "viral", …}` and waits up to 5 minutes for its
    analysis; past that the job goes on and the analysis still finishes (ready or failed). At most 3 viral references are kept (the oldest go); they never count in the owner's 10, the owner's own
    references win any tie, and each can be deleted like any reference.
- **S4. Make 1 more.**
  - **The source**: `same_video`, the hit's own source video: a link always (kept files first, else downloaded
    again), an upload for 13 days after its job started. Otherwise `no_source`: nothing starts and Home says "Add a
    new video to make more like it."
  - **The job**: one clip (`target {min: 1, max: 1}`), the original's notes and language, never campaign, remake,
    split screen or attachments. The agent reuses the original's words and loudness, adds a `<your_hit>` section to
    the prompt (at most 1,200 characters), keeps the length within 0.8 to 1.2 of the hit's, never reuses a part
    already cut from that video, and picks a moment scoring 6 or more, the hit's kind of moment first. None good
    enough: the same moment is cut again as a new edit (`same_moment`).
  - **Caps** (automatic starts only): 3 a day per owner, 1 a day per creator, 1 making at once, none while the owner
    has 2 jobs queued or running. A capped hit waits for a later run. 2 tries per hit; a failed or lost job gets one retry. A follow-up job still
    queued with no flow 10 minutes after it started never started: it is marked failed first (so it never runs
    later), then it counts as a failed job.
  - **States** of a hit: queued, making, ready, posted, no_source, off (the switch was off when it was found; turning
    it back on starts no old hit), stopped (none found, the job failed twice, the owner canceled or deleted the job or
    threw the clip away: never made again by itself) and expired (queued for 7 days, or found more than 14 days after posting).
  - The kill switch `VIRAL_FOLLOW_UP` (learn Lambda env, "on" in prod) must be "on" for any automatic start; off,
    hits are still judged and recorded.
- **S5. Posting.** A follow-up clip is a normal Review clip. It goes up only through the owner's Upload, or the
  auto-posting he already turned on. Clip Factory never turns auto-posting on or off and never changes its schedule,
  `everyHours` or `perRun`. §46.5's order gains one first rule: follow-ups of a new moment go first, then the order
  as before. A re-edit (`same_moment`) never goes up by auto-posting: it waits with "It's a new edit of a clip
  already up. It waits for you." (platforms punish re-uploads); Upload still works.
- **S6. The API** (word for word in the mock API too):
  - `GET /v1/viral` → 200 `{on, hits}`: hits found in the last 14 days, newest first, at most 3, never stopped or
    expired. `ViralHit = {clipId, platform, views?, multiple?, check: "early"|"day7", hours, foundAt, state:
    "making"|"ready"|"posted"|"waiting"|"no_video"|"off", hook?, coverUrl? (1 h), followUp?: {jobId, clipId?, mode?:
    "new_moment"|"same_moment"}}` (`mode` once the clip exists); queued shows as "waiting", no_source as "no_video",
    and it is read live, without waiting for the learn run: a making job that is ready with its clip shows "ready", a
    making job that failed or was canceled shows "waiting", and a ready follow-up whose clip is posted shows "posted".
  - `POST /v1/viral/{clipId}/make` → 202 `{jobId}`, the owner's own tap (no caps), only from off, stopped or
    expired. 404 "That clip is gone."; 409 "It's already making one." (queued, making, ready or posted); 409 "No
    video left to use. Make clips." (no source).
  - `PUT /v1/settings` takes `viralFollowUp: {on: bool}`, merged like `tiktokMac`; anything else is 400
    "viralFollowUp has a setting Clip Factory does not know."
- **S7. Push** (rides on the job's change, no new filter): when a follow-up job starts running, "Your clip is a hit on
  {Platform}! Making 1 more like it." (once per hit, on the first run only, `notify.viral`, on by default). When it is ready: "1 more like your hit
  is ready. Tap to look." (`notify.ready`).
- **S8. Stored shapes** (fields and items added only, nothing renamed):
  - Post (internal): `early`, `earlyAt`, `earlyHours`, `earlyState` (frozen, missing, skipped), `earlySource`,
    `earlyCheckedAt`, `earlyVerdict {scope, winner, baseline, median?, judgedAt}`.
  - `USER#{u}` / `VIRAL#{clipId}` (no ttl, put once per clip): the hit's ids, platform, check, scope, hours, views,
    median, multiple, foundAt, hook, momentType, creator, coverKey, `blueprint`, `alsoOn` (one row per other platform),
    `state`, `reason`, `refId`, `tries`, `followUpJobId`, `followUpClipId`, `startedAt`.
  - `USER#{u}` / `VIRALDAY#{date}` and `VIRALDAY#{date}#{creatorKey}`: day counters (`n`, ttl 3 days).
  - Job: public `followUpOf {clipId, jobId, postId, platform}`, internal `followUp` (the blueprint, `avoid` spans, at
    most 50, `refId`, `makeRef`). Clip: public `followUpOf {…, mode: "new_moment"|"same_moment"}`. Reference: `origin
    {kind: "viral", clipId, postId, platform}`. Settings: `viralFollowUp: {on: true}`, `notify.viral: true`.
  - Infra, in place: the learn Lambda gets `JOB_FLOW_ARN` and `VIRAL_FOLLOW_UP` and may invoke the job flow; the stats
    Lambda gets `LEARN_FUNCTION_ARN` and may invoke learn. No table, index, bucket, pool, secret or stream change.
- **S9. Disconnect.** Disconnecting YouTube (§17.6) also removes the early fields from its posts, the numbers
  (`views`, `median`, `multiple`) from YouTube hits and the YouTube rows of `alsoOn`. The follow-up job, its clip
  and the reference stay: they are the owner's own content.
- **Not in this section** (later, if the owner asks): a similar clip from the creator's newest video through Follow
  (Follow does not start jobs yet), a money cap, saving unused candidates, numbers for TikTok API-path posts before
  TikTok approves the app (until then only Mac posts and "It's on TikTok" posts can be hits, the latter at day 7),
  marks on Library and the clip page, and a YouTube upload that went up unlisted or private through the My settings
  default (`youtubePrivacy`) with no choice of its own: that default is not stored on the post, so it can count.
- Tests: `api/tests/test_viral_early.py`, `test_viral_follow_up.py` and `test_viral_route.py`, plus the learn,
  settings, reference, auto-posting pick, push and job tests; `agent/tests/test_followup.py` and
  `test_editstyle.py`; `web/test/viral.test.ts`, `web/test/refVideos.test.ts` and `web/e2e/viral.spec.ts`. See
  [ADR-142](DECISIONS.md#adr-142-a-viral-clip-is-judged-early-and-gets-one-similar-clip-for-review).
