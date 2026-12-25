## 119. Mac sign-in (2026-12-23)

Setup checks the sign-in.

On explicit `setup` under the run lock, version 1.4.1 checks the saved Clip Factory sign-in with a real refresh
before opening Chrome. A successful refresh keeps any rotation. Only `SignInNeeded` opens the Clip Factory
sign-in tab, including when a stored refresh token has expired. A network or service error stops setup without
clearing the saved sign-in. Account matching, TikTok sessions, workspace setup and background ticks are unchanged.

Offline coverage lives in `mac/tiktok-helper/test/setup-auth.test.js`.
