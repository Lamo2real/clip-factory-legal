## 82. Webhooks check their signatures and act on removed posts and removed apps (2026-12-14)

Roadmap phase 2, item 2 (P2-2). Replaces §14.3's phase-1 line "`verify_signature` returns `"unverified"` for every
platform" and "Nothing else runs inline". Everything else of §14.3 stays.

- **W1. The secret.** `cf-prod-hooks` reads the platform's app keys secret `cf-prod/platforms/{platform}/app` (it
  already may, §17.9; cached 5 minutes). Meta (Instagram, Facebook) and TikTok sign with the saved `clientSecret`
  (Meta's App secret, TikTok's Client secret). X signs with the app's consumer secret, an optional `consumerSecret`
  field in that secret (X's OAuth 2 Client Secret is a different key). YouTube's hub has no secret. No secret saved,
  or the secret cannot be read → `"unverified"`: the event is stored as before and nothing acts on it, so no real event
  is lost while the keys are missing.
- **W2. The checks** (`hooks.verify_signature(platform, headers, raw_body, secret, now)`, constant-time compares):
  - Meta: `x-hub-signature-256: sha256=<hex HMAC-SHA256(raw body)>`. With no such header, a form body
    `signed_request=<b64url sig>.<b64url payload>` (Meta's deauthorize callback, which may point at
    `/hooks/facebook` or `/hooks/instagram`) is checked as HMAC-SHA256 of the payload part.
  - TikTok: `tiktok-signature` (or `x-tiktok-signature`): `t=<unix seconds>,s=<hex HMAC-SHA256("{t}.{raw body}")>`,
    and `t` within 5 minutes of now (an older delivery is a replay).
  - X: `x-twitter-webhooks-signature: sha256=<base64 HMAC-SHA256(raw body)>`.
  - With a secret saved, a wrong or missing signature is `"invalid"` → `401 unauthorized`, nothing stored.
- **W3. X's CRC.** `GET /hooks/x?crc_token=…` with the consumer secret saved → `200 {"response_token":
  "sha256=<base64 HMAC-SHA256(crc_token)>"}`; a missing or over-512-character token → `400 bad_request`. With no
  consumer secret it stays `501 not_implemented`, as does TikTok's GET (TikTok has no GET check).
- **W4. Acting on a signed event** (`hooks_process.process`, only for `"valid"`; never raises). The owner is the
  `userId` saved in the app keys secret. Only the owner's own account is matched: the Account item's `accountId`
  (Facebook Page, TikTok open id, X user), or for Meta's deauthorize the Facebook user (`userId`) in the place's token
  secret.
  - **Post taken down**: a Facebook Page `feed` change with `verb: "remove"` (`post_id`, or `video_id`; the part
    after `_` of a feed id too), TikTok `post.publish.no_longer_publicaly_available` (TikTok's spelling; the corrected
    one is accepted too) with `content.publish_id`, X `tweet_delete_events`. The owner's Post on that platform whose
    `platformPostId` or `statsId` matches gets **`removedAt`** (new field, set once, public in the Post shape and the
    web `Post` type). Its `status` and every other field stay.
  - **App removed**: Meta's deauthorize (each Meta place on the same App ID whose token belongs to that Facebook user),
    TikTok `authorization.removed`, X `user_event.revoke`. A **connected** Account becomes `needs_reconnect` with
    `reason: "token_dead"` (the app already says "Connect again") and **`appRemovedAt`** (new field). An Account in
    any other state, or a missing one, is left alone (never created).
  - Instagram sends no take-down event, and YouTube stays unverified, so neither changes anything.
- **W5. The hook item** gains `handled` (new field, a list of short notes: `post_removed:{n}`, `account_revoked`,
  `account_revoked:{place}`, `no_match`, `no_owner`, `error`) when the event was acted on. `tiktok-signature` joins
  the kept headers.
- **W6. Unchanged:** the URLs, the 256 KB limit, the 14-day TTL, Meta's and YouTube's GET checks, Twitch and Kick
  (§24.4), the OAuth callback. No IAM change: the role already reads the `app` and `token` secrets, queries and
  updates `USER#` items (§17.9, §24). No table, index or secret is created, replaced or removed.
- Tests: `api/tests/test_hooks_signatures.py` (good, bad and missing signatures per platform, the signed request, a
  replayed TikTok stamp, the CRC reply, each effect, other accounts untouched, no secret → unverified and nothing
  acted on). See [ADR-147](DECISIONS.md#adr-147-webhooks-are-checked-with-the-saved-app-keys-and-acted-on-inline).
