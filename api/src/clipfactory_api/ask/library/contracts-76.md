## 76. Home's 48-hour views keep their readings as one text value (owner request, 2026-12-14)

The owner's request "shorten the fetching data time significantly" (§72, §73, §74), after the production numbers of
13 and 14 Dec. §73 keeps each post's readings for Home's views card on the post as `viewsSeen`, a list of
`[at, views, n]`. Once every post's list reached back 48 hours, `GET /v1/insights/recent` went from 1,792 ms to 704 ms
median, still not well under 200 ms. Every full read of the owner's posts (`/v1/posts`, `/v1/clips`, `/v1/insights`)
also grew slower each day, by about 250 ms, as the lists grew: a list comes back as three typed values per reading,
up to 200 readings per post.

- **R1. The readings are one text value.** `viewsSeenText` holds the same readings, oldest first: `at views n` per
  reading, `;` between them. `at`, `views` and `n` and the rules that keep, cap and prove them are §73's, unchanged.
  It is half the bytes of the list and one value to unpack instead of up to 600.
- **R2. Moving over.** The stats Lambda writes `viewsSeenText` and removes `viewsSeen` in the same UpdateItem as the
  snapshot, taking the readings from the text, else from the list. A post moves over at its next reading. A post that
  is no longer read keeps its list, and the reader still understands it. Only the text is read when both are there.
- **R3. Same answers.** A start is taken from the readings only when §73 proves it. Any piece of the text that can't
  be read stops the proof, and the post takes the Query path as before. Forgetting a post's numbers and "It's on TikTok" drop
  `viewsSeenText` with the rest of the readings.
- **R4. Numbers in the log.** Each call logs one `views.recent` line with numbers only: `posts`, `fresh`, `read`,
  `proved`, `looked`, `postsMs` and `lookMs`. read-logs prints their averages and medians under "Speed: Home's 48-hour
  views".
- **R5. Stored shapes** only gain `viewsSeenText`. `viewsSeen` is an internal field, which the writer moves into the
  text. No table, index or infrastructure change, and nothing the app shows changes.
- Tests: `api/tests/test_recent_views.py` (the writer, the move, the same start from text and list, a broken piece,
  and 20 random histories whose sum equals the snapshots' alone, some with old lists) and `api/tests/test_speed.py`.
  See [ADR-141](DECISIONS.md#adr-141-homes-48-hour-views-keep-their-readings-as-one-text-value).
