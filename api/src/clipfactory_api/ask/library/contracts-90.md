## 90. Post the waiting clips (ROADMAP phase 2 item 1, P2-1, 2026-12-14)

Under the owner's request to "fulfill the business requirements ... and then finish the project". Connecting a place
already sends the clips that wait for it (the release of §17.6). It stops when the answer's time runs out
(`release.CLIP_SECONDS`), and it skips a clip that was still posting. The clips left over waited until the owner
pressed Try again on each one. Now one tap sends them all.

- **W1. Where.** The connected platform's **When it's done** card (`setup/WaitingClips.tsx`, under the account row)
  shows "{n} clips waiting" and **Post the waiting clips**, only while a clip waits and the account is `connected`
  (not while it needs Connect again or is being disconnected). With nothing waiting the row is not there. The button
  is the `action` look, never the vermilion: the page keeps its one main button (Back to …, or Connect again).
- **W2. The tap is the owner's Upload.** Nothing is sent without it. `POST /v1/setup/{platform}/waiting`
  (`routes/waiting.py`) runs the release of §17.6 (`release.release_waiting`, Try again's steps: `release.restart`,
  then `release.start_flow`), **newest first** (clip ids are ULIDs), within the same 25 s answer time. It counts and
  sends the same posts as the release: `pending_integration`, the clip `posted`, `confirmed` or `failed`, no campaign
  post (§39.3), and TikTok only with the owner's choice (§17.8).
- **W3. Same account.** `GET /v1/setup/{platform}/waiting` answers `{ platform, clips, account? }`. `account` is a
  16-character stand-in for the connected account (`sha256("{platform}|{accountId}")`, so the internal `accountId`
  never leaves the API, §17.4), present only while connected. The tap sends `{ "account" }` back. A mismatch, or a
  place no longer connected, is 409 `conflict` ("The connected account changed. Look at the page again." /
  "{Platform} is not connected. Press Connect again.") and sends nothing. The check runs again before each clip
  (`still_same`); a Connect again to another account mid-run stops the rest (`release.account_changed`). Only Clip
  Factory's own `ACCOUNT#` and `POST#` items are read, so a Clip Factory clip only goes to Clip Factory's account
  (hard rule 1).
- **W4. The answer.** `{ platform, sent, left }`. The toast says "Posting {n} clips on {Platform}." and, when time
  ran out, adds "Tap again for the other {left}." A tap that sent something celebrates (pixel burst and the success
  sound); one that found nothing says "Nothing new to post."
- **W5. Unchanged.** Auto-posting (§46): its switch, schedule, runs and items are never read or written here. The
  release on connect, Try again and Post now, every stored shape, and the table. No new item or field. The routes go
  through the existing `ANY /v1/{proxy+}`, so nothing changes in infra. Like every `/v1/setup*` route, both answer
  503 `unavailable` while posting setup is off.
- Tests: `api/tests/test_waiting.py` (the count, newest first, auto-posting items unchanged, the account check at the
  tap and before each clip, TikTok without a choice, the body), `api/tests/test_http.py` (route table), and
  `web/test/waitingClips.test.tsx` (the row, the tap, the error, the words, the mock). See
  [ADR-155](DECISIONS.md#adr-155-post-the-waiting-clips-reuses-the-release-newest-first-with-an-account-stand-in).
