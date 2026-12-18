## 111. Self sign-up: free in return for the owner's email list (owner request, 2026-12-18)

The owner: "if they register, I should see whoever is registered ... they are subscribed to my email subscription ... so
that I can send them marketing emails ... the payment is that they have to be part of the email ... I don't want to add
people myself. I want it to be automatic. And I want them to essentially tick in the box where they have to subscribe in
order to use the application." The coordinator told the owner that consent required for use may not count as freely
given under GDPR and recommended a lawyer; the owner decided to go ahead ([ADR-178](DECISIONS.md#adr-178-free-in-return-for-the-owners-email-list)).
This supersedes "no self sign-up" in §3 and in the public pages. The owner's own Add person (§109) is kept as it is.

* **E1. The words.** One string, shown above the box and stored as proof: "Clip Factory is free. The price: you get my
  emails." and the box "Yes, send me emails" (never ticked for the person). Golden copy: `config/signup-consent.json`
  (`version`, `text`, `textHash` = sha256 hex of `text`); `web/src/lib/consent.ts` and the server's `signup/consent.py`
  must equal it (a test on each side). To change the words, raise the version in all three.
* **E2. Sign-up screen.** The sign-in card has a "Sign in | Sign up" slider (hidden while sign-up is closed). Sign up:
  email, a password (the pool's rules, ticked off live), the price card, the box, one "More details" fold (what the
  emails are, how often, that unsubscribing pauses the app, that data stays, links to privacy and terms). The Sign up
  button is off until the box is ticked and a line says "Tick the box to sign up". Then the 6-digit code (with "Send a new
  code", 30 s apart), a celebration, and a sign-in straight to Home. A person who closed the tab uses "I already have a
  code". `GET /v1/signup/status` (public) `{open, full}` decides the slider and the kind cards "Sign-ups are full
  today. Try again tomorrow." and "Sign-ups are paused for now."
* **E3. The server decides, not the screen.** Cognito's SignUp is a public API, so the PreSignUp Lambda (source
  `PreSignUp_SignUp` only) refuses unless the client metadata `{consent: "yes", version, textHash}` matches the server's
  words. Refusals carry a code in the message: `SIGNUP_NO_CONSENT`, `SIGNUP_CLOSED`, `SIGNUP_FULL` (the web reads them
  from Cognito's `UserLambdaValidationException`). PostConfirmation makes `USER#{sub}` / `PROFILE`
  (`source: "signup"`, `listState`, `consent {at, version, textHash, text}`) and `MAILLIST` / `P#{sub}`; the signed-in
  `POST /v1/me/join` does the same once if that was missed.
* **E4. Limits (money is the owner's).** The email code comes before any use. `TENANT` / `SIGNUPCFG` `{open, dailyCap,
  jobLimit}` (ships closed; default cap 20 a day, UTC, attempts count; owner sets them in Settings › People › Sign-ups
  with `GET/PUT /v1/signup/settings`; at most 40 a day). A self-signed person has `jobLimit` from it (the monthly limit of §109 M4 still
  applies). Cognito's own sender allows about 50 emails a day for the whole pool: moving it to SES later is a follow-up.
* **E5. Proof.** Per person: the time, the exact words, the version and hash. No IP address. A re-join adds a new block
  and keeps the old in a short history. Deleting a person removes `PROFILE` and `MAILLIST` and leaves a tombstone with no
  email (sub, consent time, version, hash, unsubscribe and delete times).
* **E6. Unsubscribing.** Every email carries `List-Unsubscribe` (https and, if a reply address is saved, mailto) and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), and a visible link to `/unsubscribe/{token}`. The
  token is `v1.{sub}.{hmac}`: no email, no expiry, constant-time check. Opening the page changes nothing (mail scanners
  open links): one big "Unsubscribe" button does, at once, with no sign-in. Public routes `GET/POST /v1/unsub/{token}`
  (POST also takes the RFC 8058 form body), throttled. An old link says "This link is old". The owner's own test link
  says "That was only a test" and unsubscribes nobody.
* **E7. The pause.** After unsubscribing (or a spam complaint) `listState` is `unsubscribed`: the API answers `403
  list_paused` everywhere except `GET /v1/me/list` and `POST /v1/me/list/join`, and posting jobs stop. The person can
  still sign in and sees one kind screen, "We'll miss you.", the words, and one button "Join the list again", which
  records a new proof and resumes. Nothing is deleted. The owner's "Resume" does not clear it (409 `list_left`).
* **E8. People.** `GET /v1/users` adds per person `list` (`subscribed`, `left`, `none`), `source` (`signup`, `invited`),
  `consentAt`, `consentVersion`, and `summary {total, subscribed, left, invited}`. The page shows "42 people · 38 on the
  list", a filter (All, On the list, Left), one word per row ("On list", "Left list", "Paused", "Invited"), the sign-up
  date, and "Export CSV" built in the browser (cells starting with `= + - @` get a leading apostrophe).
* **E9. Write email.** Settings › Emails (owner only): subject, a small editor (bold, italic, link, list, one heading;
  pasted text is plain), Preview (a sandboxed frame), "Send a test to me", "Send to everyone (N)" behind a sheet that
  says the count. Routes: `GET /v1/mail/status`, `GET/PUT /v1/mail/settings`, `POST /v1/mail/preview|test|send`,
  `GET /v1/mail/campaigns`. The server cleans the HTML again (allowlist, https links only) and refuses to send without
  the owner's postal address. Sending goes through a queue and Amazon SES, skips anyone who left meanwhile, and marks
  bounces and complaints. `mail_not_ready` (409) until set up.
* **E10. Sending needs setup (the owner's alone).** A verified sender domain (DNS) and SES production access. Until they
  exist the screen shows one card, "Sending needs one setup step", with the exact steps (sending domain, copy the DNS
  records, ask AWS for production access, save the postal address) and a "Check again" button. Writing and previewing
  always work. The Terraform sender domain defaults to empty: no SES identity is created while it is.
* **E11. Not done.** Clips Funded for members; Cognito's own mail through SES; a lawyer's review of E1.
