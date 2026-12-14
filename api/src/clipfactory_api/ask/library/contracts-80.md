## 80. Home's 48-hour views read the posts in age slices side by side (2026-12-14)

Under the owner's request "shorten the fetching data time significantly" (§72 to §76). After §76, on 14 Dec
`GET /v1/insights/recent` took 381 ms at the median. The readings proved 329 of 330 starts, and the single lookup
took 0 ms, but reading the owner's ~440 posts took 364 ms. DynamoDB reads each post whole, whatever comes back, so one
Query walked several pages one after another.

- **V1. Age slices, side by side.** A post's id is a ULID that starts with the time it was made, so the `POST#` range
  is cut 1, 3, 7, 14 and 30 days back (`SLICE_DAYS`) into six slices that meet end to end, from `POST#` to above every
  `POST#` key. They are read at once on the shared pool (§72), each one following its own pages, with the same
  fields as before. A cut is shorter than any id, so no post sits on one. A post whose id is not a ULID still falls in
  exactly one slice.
- **V2. Unchanged:** the same posts in the same order (newest first), the same sum, the same proof from the readings
  and the same lookups (§70, §73, §76). No table, index or stored-shape change. Only this route reads this way.
- Tests: `api/tests/test_recent_views.py`: the slices meet end to end and cover every key, and the sliced read
  returns exactly what the one Query returns (posts of every age, ids a millisecond either side of each cut, ids
  that are not ULIDs, a snapshot in the same partition, three items a page). `api/tests/test_speed.py`: six slice
  reads with the same fields, side by side. See
  [ADR-145](DECISIONS.md#adr-145-homes-48-hour-views-read-the-posts-in-age-slices-side-by-side).
