## Self sign-up and the email list (CONTRACTS §112)

- **The check is on the server.** Cognito's SignUp is a public API, so the PreSignUp Lambda refuses a sign-up unless the
  exact consent words (version and hash) were sent, and while sign-up is closed or the day's cap is used up.
- **Public routes.** `GET /v1/signup/status` and `GET/POST /v1/unsub/{token}` need no sign-in, are throttled, and
  never return an email. A GET never unsubscribes (mail scanners open links); the POST does.
- **The unsubscribe token** is `v1.{sub}.{hmac}` with a key in Secrets Manager, purpose-bound, constant-time checked;
  it holds no email and no expiry, because an unsubscribe link must keep working.
- **Abuse limits (no paid features).** Email code before any use, the per-person job limit, the owner's daily cap
  (attempts count), Cognito's own rate limits, and the owner's switch. A bot can use up a day's cap; the owner can raise
  it. Cognito's own sender allows about 50 emails a day for the whole pool.
- **Mail HTML** is re-cleaned on the server (allowlist, https links only) and previewed in a frame with no permissions.
  The People CSV is built in the browser and escapes cells that start with `= + - @`.
- **Data kept.** The consent proof has no IP address. A deleted person leaves a tombstone with no email.
