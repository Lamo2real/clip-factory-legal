## 78. Home's views card works its number out again at most every 30 seconds (2026-12-14)

The coordinator's decision, under the owner's request "shorten the fetching data time significantly" (§72 to §76) and
the overnight full control the owner gave. On 13 Dec, Home asked `GET /v1/insights/recent` 425 times in 90 minutes:
it worked the views card out again on every live `post` event, and while the stats refresh each post read is one.

- **T1. At most every 30 seconds.** A live `post` event or a resync works the card out again at once when the last
  time was 30 seconds ago or more (`VIEWS_EVERY_MS`). Inside the 30 seconds, every event joins one call made when
  they end, so the newest number still shows. Nothing more runs once the events stop.
- **T2. Unchanged:** the card's number still rolls to the new total (`Roll`). Home's first load, its lists, the jobs
  poll and a resync's reload of the lists are as before. No server, API or stored-shape change.
- Tests: `web/test/homeViewsThrottle.test.tsx`: the throttle itself (at once, one trailing call, nothing when quiet,
  and cancel), and Home under 90 seconds of `post` events with a resync among them (45 asks before, 4 now). See
  [ADR-143](DECISIONS.md#adr-143-homes-views-card-is-worked-out-again-at-most-every-30-seconds).
