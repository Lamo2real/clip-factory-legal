## 85. The 5 dots are the last 5 posts (owner decision, 2026-12-14)

Asked whether the 5 dots under Home's and Library's views number should be his last 5 posts or go, the owner
(2026-12-14): "Last 5 posts". Until then the dots meant nothing (§79 M14 item 4).

- **D1. One dot per clip.** A post, for the owner, is one clip, however many apps it went to: the posts are grouped by
  `clipId` and their `metrics.views` summed (a post not read yet adds 0). Newest on the left, at most 5. A clip's
  time is its first post's (`postedAt`, else the time its numbers were read).
- **D2. Only real posts.** `status` "posted", or "mac" with numbers. Never a Private test run's post (§46.8), never a
  queued, failed or waiting one, never one with neither `postedAt` nor a reading time. Library also leaves out the
  clips deleted on this device, as its totals do; a deleted clip's posts are gone on the server.
- **D3. Bright or dim.** Bright (the existing vermilion) when the clip's summed views are at or above the median of the
  clips posted in the last 30 days, the 5 themselves included (an even count takes the middle two's average), and only when it has at least one view, so posts not read yet never all show bright. Dim:
  the same dot filled with `--ink-3` at low opacity (no ring: no visible edges), no colour of its own. Fewer than 5 posted clips show that
  many dots; none show none (the row keeps its height, so the card never jumps).
- **D4. Where the numbers come from.** Home: `GET /v1/insights/recent` adds `lastFive: [{clipId, views, good}]`, newest
  first (additive; the 48-hour sum, `views` and `posts` are unchanged). It is worked out from the posts the route
  already reads (§80); the read adds only `clipId`, `status` and the path `postOptions.test` (§81), never a whole map.
  `api/src/clipfactory_api/last_five.py`. Library: the same rule on its own posts, client-side,
  `web/src/lib/lastFive.ts`; the mock API uses it too, so `npm run dev:mock` shows the same dots.
- **D5. Kid-proof and quiet.** No new words on the card. The dots are one image for a screen reader with one short
  text, the same as their title: "Last 5 posts: 3 did well" ("Last post: …" for one). No new motion, no cursor rule.
- Tests: `api/tests/test_last_five.py` (grouping, the median, at most 5, real posts only, the route),
  `api/tests/test_recent_views.py` and `api/tests/test_speed.py` (the route's new field, the read's small new paths),
  `web/test/lastFive.test.ts` (grouping, the median, fewer than 5, test posts and deleted clips left out). See
  [ADR-150](DECISIONS.md#adr-150-the-5-dots-are-the-last-5-posts-judged-against-the-30-day-median).
