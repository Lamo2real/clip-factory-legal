## 83. Platform sign-ins are kept alive every day (2026-12-14)

From the build plan "finish the project" (phase 2, item 3 in ROADMAP). Google drops a refresh token that is not used
for 6 months, and TikTok's refresh token lives 365 days. Before this, a token was refreshed only when a post or a
number read needed it, so a quiet stretch could end in "Connect again".

- **K1. Where it runs.** In the daily 05:00 UTC run of `cf-prod-learn` (§16.12), first, before any model call. No
  new EventBridge rule. `cf-prod-learn` gets `SECRET_PREFIX` and the same secret grants as `cf-prod-stats`:
  `secretsmanager:GetSecretValue` on `{prefix}*`, `secretsmanager:PutSecretValue` on `{prefix}*/token-*` only, and
  the `NoBankSecrets` Deny (§40.5.11). It never creates or deletes a secret. All in-place role and env changes.
- **K2. What is refreshed.** YouTube, TikTok and X (the platforms that refresh; Instagram and Facebook use a Page
  token that does not expire). Only an Account with `status: "connected"`. A token is due when it was not refreshed
  for 30 days (`refreshedAt` in the token secret, or the Account's `connectedAt` when it never was), or when its
  refresh token ends within 30 days (TikTok's `refreshExpiresAt`). Due tokens go through the normal refresh
  (`SecretsTokenProvider`, §17.6): the 30-second lease for TikTok and X, re-checked under the lease, and the new
  secret written before anything else.
- **K3. Pace.** At most one refresh per platform every 30 days while the owner is idle, so about 12 a year. An X
  refresh is a call to X's token endpoint only, never a read or a post, so X's paid-call budget is untouched.
- **K4. Failures.** A refused refresh token marks the Account `needs_reconnect` with `reason: "token_dead"` (the
  owner sees "Connect again"). The secret stays. A busy or slow platform, or a held lease, is `failed` for today and
  tried again tomorrow; the Account is unchanged. One platform never stops the others, and the keep-alive never stops
  the lessons.
- **K5. Owners.** The token secrets are app-wide, so each platform is looked at once, at the first owner whose Account
  is connected. Owners come from `TOKENOWNERS` plus every other owner list (the poll index, `AUTOPOSTOWNERS`,
  `MONEYOWNERS`, `CROWNERS`), one Query each, never a Scan. Each one found is added to `TOKENOWNERS`
  (`pk TOKENOWNERS`, `sk USER#{userId}`, `type: "tokenowner"`, a new item), so an owner who stops posting is still
  kept alive.
- **K6. Stored shapes.** Additive only: `refreshedAt` in the token secret (written on every refresh) and the
  `TOKENOWNERS` items. The daily run's summary log gains `tokens` (platform → `refreshed`, `fresh`,
  `not_connected`, `dead` or `failed`).
- **K7. Clips Funded.** Not covered here: its own tokens live under its own workspace secrets and are untouched.
- Tests: `api/tests/test_token_keepalive.py` (a fake clock: refreshed, skipped and failed tokens, a year of daily
  runs, the lease, the owner lists) and `infra/modules/stats/tests/stats.tftest.hcl` (the learn role's exact secret
  statements and env). See
  [ADR-148](DECISIONS.md#adr-148-platform-sign-ins-are-kept-alive-by-the-daily-run-every-30-days).
