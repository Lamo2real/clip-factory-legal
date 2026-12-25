## 119. Mac sign-in (2026-12-23)

Setup checks the sign-in.

On explicit `setup` under the run lock, version 1.4.1 checks the saved Clip Factory sign-in with a real refresh
before opening Chrome. A successful refresh keeps any rotation. Only `SignInNeeded` opens the Clip Factory
sign-in tab, including when a stored refresh token has expired. A network or service error stops setup without
clearing the saved sign-in. Account matching, TikTok sessions, workspace setup and background ticks are unchanged.

From 1.4.2 the sign-in survives a bad network: the access token is kept in the login keychain until 2 minutes
before it ends (same sign-in and app config only; a 401 or a new setup renews it), a lost refresh reply is asked for
again with the same token inside the 10 second grace period (a refusal never is), a failed keychain write is retried (and once more before the command ends),
and `token.lock` lets one process swap at a time.

Offline coverage: `mac/tiktok-helper/test/setup-auth.test.js`, `test/sign-in-kept.test.js`.
