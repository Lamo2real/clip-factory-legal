## 81. Home's 48-hour views read three values of a post's metrics, not the whole map (2026-12-14)

Under the owner's request "shorten the fetching data time significantly" (§72 to §80). After §80, read-logs from
10:13 to 16:13 UTC on 14 Dec showed `GET /v1/insights/recent` at 358 ms median (7 calls), down from 381. The posts
read was 308 ms (from 364), the readings proved 330 of 333 starts, and the lookups took 23 ms. Six slices side by side
barely helped, so the time was not the page walk. It was what came back: each post's whole `metrics` map, including
the watch graph (`retention`, a list of numbers) and `extra`, parsed for ~445 posts on every ask.

- **M1. Paths, not the map.** The read asks for `metrics.views`, `metrics.metricsUpdatedAt` and `metrics.checkedAt`
  (`recent_views.POST_FIELDS`), the only parts of `metrics` the sum reads. DynamoDB sends back a `metrics` map holding
  only those. A field with a dot is a path in every projected read (`db.projection`). No stored attribute name has a
  dot, so every other read's projection is unchanged.
- **M2. Unchanged:** the same posts, the same sum, the same proof and lookups, and the age slices (§70, §73, §76,
  §80). No table, index or stored-shape change.
- Tests: `api/tests/test_recent_views.py`: posts with a 100-point watch graph and `extra` come back with only those
  three values (and none for a post never read), and the sum is the same as from whole posts.
  `api/tests/test_speed.py`: three paths into `metrics`. The test fake projects a path as DynamoDB does. See
  [ADR-146](DECISIONS.md#adr-146-homes-48-hour-views-read-three-values-of-metrics-not-the-whole-map).
