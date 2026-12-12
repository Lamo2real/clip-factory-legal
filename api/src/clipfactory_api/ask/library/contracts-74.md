## 74. The Mac's queue and the auto-posting page read only what they use (owner request, 2026-12-12)

The owner's request "shorten the fetching data time significantly" (§72, §73), after the production numbers of
12 Dec. Two routes read every clip or post the owner ever made, whole, on every request:
- `GET /v1/tiktok/mac`: the Mac helper reads it about once a minute, 460 ms median.
- `GET /v1/autopost`: 730 ms median.

Nothing they answer changes. This section adds to §72 and §73; nothing of either changes.

- **The Mac's queue** (`tiktok_mac.queue`, also behind claim and the helper's checks) asks DynamoDB only for the
  posts whose `macState` is `working` or `waiting`. The rest of its rule is checked on what comes back, as before:
  TikTok, a Mac post, auto-posted ones only while auto-posting is on, labelled ones only for a helper that can
  claim them.
- **The auto-posting page** (`GET /v1/autopost`) reads four things side by side:
  - Review's clips, whole (picked out in the query, `status` = `review`). The pick reads them as before.
  - Every clip, with only the fields the page reads (`CLIP_FIELDS`).
  - Every post, with only the fields the page reads (`POST_FIELDS`).
  - The auto-posting state.
- No table or index change, and no stored shape changes. Auto-posting's switch, schedule, pick and every rule are
  untouched, and so is the same-account check.
- Tests: `api/tests/test_fast_mac_autopost_reads.py` compares both routes' answers with the ones the same data gives
  when every query reads whole items and every item (the reads before this section), over 40 mixed owners. Dropping
  any field from either list, or a Mac state from the queue's, fails it. See
  [ADR-139](DECISIONS.md#adr-139-the-macs-queue-and-the-auto-posting-page-read-only-what-they-use).
