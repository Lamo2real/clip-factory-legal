## 70. Home's views: the last 48 hours (owner request, 2026-12-09)

The owner, of Home's views card ("282.2K · views after 48 hours"): "Are you sure that this … actually is after 48
hours, or is it something that's bugged? And if it's not 48 hours, then make sure that it is in the last 48 hours."
It was not: Home summed every post's latest views (all time). Now the card shows the views gained in the last 48
hours. This wins over §12.5 and any earlier text about this card.

- **The number** (`GET /v1/insights/recent`, `api/src/clipfactory_api/recent_views.py`): summed over posts, each
  post's latest `metrics.views` minus its views at the window's start (`now − 48 h`), never below 0.
  - The start is the newest `STAT#` snapshot (§16.3, hourly, kept 90 days) at or before then that carries views.
  - A post posted inside the window by Clip Factory or the Mac starts at 0. A post the owner marked "It's on TikTok"
    (`by` "you" without `via` "mac") never does: its `postedAt` is the tap, so its start is read like an older post's.
  - A post with no snapshot carrying views before the window (first read late, or views that came only with
    Instagram's or Facebook's slow insights) starts at its first snapshot inside the window that carries views, so a
    view that may be older than the window is never counted.
  - The start is the last reading before the window, which for an older post read every few hours (§16.3 tiers) can
    be up to about 6 hours before it: such a post may count a little more than 48 hours. Older posts gain few views.
  - A post whose numbers were not read inside the window (`metricsUpdatedAt` older) adds 0. Posts older than
    `pollWindowDays` (30) are no longer read (§16.3), so they add 0 even if people still watch them: the card shows
    what the app saw.
  - Only posts read inside the window cost a read: one Query (newest first, 5 items). Only when none of those
    carries views, a filtered look further back (up to 200 items), then the window side, oldest first. 8 posts side
    by side.
- **The card.** The label is "views in the last 48 hours". The line under it says "across N posts", N being the posts
  that gained views in the window; with none, "No new views yet". The odometer roll, the one-line fit (§12.5) and
  "Could not get the numbers right now. Check back later." stay. Library's total and `GET /v1/insights` are unchanged
  (all time).
- **Mock.** `web/src/lib/viewsLately.ts` does the same sum over the mock's snapshots.
- Stored shapes are unchanged; no new AWS resource (the route is served by `ANY /v1/{proxy+}`). [ADR-129](DECISIONS.md#adr-129-homes-views-in-the-last-48-hours-come-from-the-stat-snapshots-read-on-request).
- Tests: `api/tests/test_recent_views.py`, `web/test/viewsLately.test.ts`, `web/test/shellAudit.test.tsx`,
  `web/test/homeError.test.tsx`.
