## 129. Statistics reads a little (2026-12-26)

Same answer, small read.

`GET /v1/stats` read every `STAT#` snapshot of every post and was throttled.

* `STATDAY#{postId}` keeps each day's last views and likes. `days`: `YYYY-MM-DD` (UTC) → `"time views likes"`
  (`-` = not said; two more times when views or likes are from an earlier reading). `to`: newest reading held. `from`:
  whole from here (`""`: from the first snapshot). `rev`: written only if unchanged. `ttl`: `to` + 90 days.
* The stats Lambda adds each snapshot right after its `STAT#` put. A later reading of a day wins; an older one never
  replaces it. A failed write is logged; the next one moves `from` past the gap.
* Older posts are summarised by that Lambda (50 a run) and by the daily run (first half of its time; owners with no
  polled post, from its owner lists, after everyone's work).
* The route reads `STATDAY#`, and `STAT#` only for what a summary lacks: 4 posts at once, 30,000 items a second,
  20 seconds, then 503. Days older than the snapshots' 90 are left out. A posted post that never had a snapshot
  gets an empty summary from the daily run, so it is not read again.
* YouTube disconnect, clip delete and member removal delete it with the snapshots.
* Any AWS throttle answers 503 `busy` with `retryAfter` and `Retry-After`, not 500.
* The page: live messages and the poll load at most once in 30 s; after failures 1, 2, 4, then 5 minutes. The last
  numbers stay. The poll: every 15 minutes while live, else every minute. Behind Clips Funded it does not load; it
  asks once on return.
* One post's failed summary never stops the next (`statdays.post_failed`; five in a row end that run's part). Logged
  as counts: `statdays.backfill`, `stats.statday_missing` (posts, items, ms).
