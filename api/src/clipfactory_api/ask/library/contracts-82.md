## 82. Instagram and Facebook Disconnect also removes the app (2026-12-14)

Business requirement P2-4: Disconnect of Instagram or Facebook ends the app's access in the owner's Facebook account
too, not only in Clip Factory. Wins over §17.4's "the user token is dropped" and the line in `docs/SECURITY.md`.

- **R1. The user token is kept.** At Connect, the long-lived user token (the `fb_exchange_token` answer; the
  short-lived one is still never kept) is a new key `userAccessToken` in the **same** token secret
  `cf-prod/platforms/{instagram|facebook}/token`, next to `pageAccessToken`, `pageId`, (`igUserId`) and `userId`.
  With several Pages it waits in `…/pending` with the Page tokens and goes into the chosen one's token secret.
  Only added to the secret's JSON: no key is renamed or removed, no new secret, no Terraform. Publishing and stats
  still use only the Page token. Never in DynamoDB, logs, responses or URLs.
- **R2. Disconnect removes the app.** `DELETE [hidden]`
  with the user token as `Authorization: Bearer` (`oauth/providers.remove_meta_app`), before the token and pending
  secrets are deleted. The same runs on Delete keys and when new app keys replace old ones (with the **old** keys,
  §17.4). The answer is logged as `oauth.meta_app_removal` with `result` `removed`, `refused`, `failed`,
  `no_user_token` (connected before §82) or `no_keys`.
- **R3. Never cut the other one off.** When Clip Factory's other Meta platform (Instagram for Facebook and back) is
  still connected through the same Meta app (`clientId`) and the same Facebook user (`userId`, or either unknown),
  one removal would end its Page token too. Then only this platform's token secret goes (`result`
  `kept_for_other`); the last of the two to disconnect removes the app.
- **R4. The owner's step stays the fallback.** Disconnect always finishes (`204`, Account `not_connected`), whatever
  Meta answers, and with no user token (a connection from before §82, or a user token past its 60 days) nothing is
  called. Removing the app in Facebook's Business Integrations settings stays the owner's own step then. Reconnecting
  once keeps the user token from then on.
- **R5. Clips Funded is unchanged** (§45.13.6, hard rule 1): it always has its own Meta app and never calls a revoke.
  Its token and pending secrets never keep a user token (`providers.without_user_token`), so nothing it holds could
  ever end Clip Factory's grant, and Clip Factory's removal reads only Clip Factory's own secrets.
- **R6. Unchanged:** the same-account check at connect and before every upload, the Connect and choose flows, the
  Page tokens, and every other platform's revoke.
- Tests: `api/tests/test_setup_routes.py` (removal with `appsecret_proof`, a refused, failed or unanswered removal
  still disconnects, no user token calls nothing, the shared grant waits for the last one, another user or app goes
  ahead, new keys remove with the old ones); `api/tests/test_oauth_callback.py` (the user token kept, the short one
  never); `api/tests/test_ws_callback.py` (Clips Funded never keeps one). See
  [ADR-147](DECISIONS.md#adr-147-meta-disconnect-removes-the-app-with-a-kept-user-token).
