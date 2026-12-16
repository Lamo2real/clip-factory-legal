## 91. Best time to post, weekly totals kept for good, and compare two clips (2026-12-14)

Under the owner's request to "fulfill the business requirements ... and then finish the project" (ROADMAP Later,
numbers). Read only for the owner: nothing here posts, and auto-posting never reads it.

- **N1. Best time to post.** Once a day, before the day-7 learning (§16.12), `cf-prod-learn` (`numbers.py`, called from
  `weekly.handle` on the scheduled event) writes one `BESTTIME` item per owner (`pk USER#{userId}`, `sk "BESTTIME"`,
  `type "besttime"`, `platforms`, `updatedAt`, no `ttl`; rewritten each day). Per app: the UTC hour of `postedAt` whose
  posted posts of the last 90 days have the highest median **day-7 views** (the frozen number §16.12 picks from the
  STAT# snapshots). An app needs 6 measured posts and the hour at least 2; ties go to more posts, then the earlier
  hour. With an answer: `{hourUtc, views, typical, posts, measured, lift}` (`views` the hour's median, `typical` the
  app's, `lift` their ratio to one decimal or `null` below 1.1, worked out on the server so the web never divides views).
  Without: `{measured, needed}`.
- **N2. Weekly totals.** The same run writes `TOTALWEEK#{week}` (ISO week in UTC, Monday to Monday; `type
  "weektotal"`, `week`, `from`, `to`, `posts`, `views`, `day7Views`, `measured`, `platforms: {app: {posts, views,
  day7Views, measured}}`, `final`, `updatedAt`, **no `ttl`**) for every week with posted posts. `views` sums each post's
  latest `metrics.views`. A week is rewritten each day until 31 days after its end (past the 30-day poll window), then
  written once more with `final: true` and never again, so a later disconnect never empties an old week. STAT#
  snapshots still expire after 90 days; these stay. A Private test run's posts (`postOptions.test = "private"`, §46.8)
  never count, the same as the 5 dots (§86).
- **N3. Safe by shape.** Both are new item types under the owner. No existing item, field or index changes; the
  `TOTALWEEK#` and `BESTTIME` keys match none of the broadcast stream's prefixes (§6), so they never reach the web
  socket. One owner's failure is logged (`numbers.owner_failed`) and never stops the others or the learning; the daily
  report gains `numbers: {owners, weeks, failed}`.
- **N4. `GET /v1/numbers`** (JWT, `routes/numbers.py`): `{numbers: {bestTimes: [{platform, ...N1}] in STATS_ORDER,
  bestTimesAt, weeks: [newest first, at most 26]}}`. Before the first run: empty lists and `bestTimesAt: null`.
- **N5. Clip page.** After New followers: **Best time to post** (one line per app with measured posts: "TikTok: about
  7 pm · 1.8× your usual views", the hour in the owner's own clock; or "4 more posts to know"; a "How it works" fold
  that says it is only a tip and auto-posting keeps the owner's times), **Your weeks** (the newest 8 weeks as bars, 5 on a phone,
  this week lighter and labelled "Now", each spoken for screen readers), and a folded **Compare with another clip**
  (up to 6 posted clips to tap; then Views, Likes, Comments and Shares side by side, the larger in bold, and "Pick
  another"). Files: `web/src/screens/clip/ClipNumbers.tsx`, `ClipCompare.tsx`, `numbers.ts`,
  `web/src/styles/clip-numbers.css`.
- **N6. Not done here.** Auto-posting does not use the best hour (that would change the owner's schedule). Offering it
  as a choice that starts off is left for a later request.
- Tests: `api/tests/test_numbers.py` (best hour, ties, too few posts, weekly totals, final weeks never rewritten, no
  `ttl`, one owner failing, the scheduled run, the route), `web/test/clipNumbers.test.tsx`. See
  [ADR-156](DECISIONS.md#adr-156-best-hour-and-weekly-totals-are-written-by-the-daily-learn-run-not-read-from-snapshots-on-request).
