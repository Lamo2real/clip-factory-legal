## 110. Self-serve: invited people connect and post without the owner (owner request, 2026-12-17)

Invited people connect and post on their own.

The owner's words: invited people use the app "just as I am right now, but for their own tenant", connect their own
platforms and start posting, and ask him nothing. TikTok is the one exception: it posts from the person's own Mac.

* **S1. One button.** A member sees one Connect button per platform: no developer-key steps, no steps ring, no
  mention of the owner. The shared developer apps' gates (`published_app`, `app_live`, `app_review`) are read from the
  owner's setup item (`setup.shared_items`), so YouTube is Ready for a member once it is Ready for the owner. A
  platform whose app the owner has not set up says "{Platform} is not available yet." (never "paste your keys").
  The owner's setup screens, Content Rewards, campaigns, streamer keys and the review words are hidden from members.
* **S2. Job limit.** The message says when jobs come back: "You've used all {n} jobs for this month. They come back on
  {1 Jan}." (`resetsAt` on `/v1/me` `usage` and on the 429's `extra`). Home shows "7 of 20 jobs · back on 1 Jan".
  Nothing says "ask the owner". Not done: refunding failed jobs; metering Ask and analysis.
* **S3. Paused members.** Auto-posting posts nothing for a paused member (`autopost.run_once` returns `off`).
* **S4. TikTok on the person's own Mac.** `POST /v1/tiktok/mac/account {handle}` (the helper calls it after login):
  the handle is claimed per person (`ACCTOWNER` `tiktok#{handle}`); 409 `account_taken` when it is the owner's
  TikTok, one of the owner's helper handles, or another person's. For a member it writes ACCOUNT#tiktok as connected
  with `source: "mac"` and switches TikTok on the Mac on, so no API login is needed. Disconnect forgets it. A Mac-only
  TikTok account is refused with a plain message while its switch is off. The helper posts only that person's clips,
  to the account it is signed in as; a taken handle stops it before any upload. Pairing is the person's own Clip
  Factory sign-in in the helper's second Chrome tab (no code to copy).
* **S5. Helper 1.4.0 and its installer.** `install-for-me.command` (shipped as a zip at
  `/helper/Clip-Factory-TikTok-Helper.zip`, built by `scripts/build-tiktok-installer.sh`, checked by
  `scripts/test-tiktok-installer.sh`) needs no git, Homebrew or Terminal: it checks Chrome, downloads the helper from
  the public repo and a pinned Node (checked against nodejs.org's SHASUMS), runs `install.sh` with `CF_TT_MEMBER=1`
  (a `member` marker; its downloads folder is inside the helper's own folder) and `cli.js setup`. Nothing shows on
  screen in a normal run. Unsigned: the card explains the one Gatekeeper step. From 1.5.0 a Windows PC has its own
  download (§130); phones and Linux read that it needs a Mac or a Windows PC. `MAC_BRAND_FROM` stays 1.3.0 on the
  server (1.4.0 changes no label behaviour).
* **S6. App reviews.** `TENANT/REVIEWS` keeps one word per review (`meta`, `google`, `tiktok`: `todo`, `sent`,
  `approved`); `GET/PUT /v1/users/app-reviews`, owner only. Settings › People › Let anyone connect shows them with a
  Steps link to [APP_REVIEW_KITS.md](APP_REVIEW_KITS.md). Submitting a review, business verification and
  the screencast upload are the owner's alone.
* **S7. Legal and deletion.** The root `privacy.html` and `terms.html` (never moved) and `web/public/legal/*` cover
  other people: each person's data is kept apart, their own tokens and clips, and the owner deletes a person in
  Settings › People (their data and secrets are removed). Meta's data-deletion instructions URL is
  `/legal/privacy.html#delete`; its deauthorize callback is already per person (`hooks_process`).
* **S8. Not done.** Meta works for others only after App Review and Business Verification; Google caps an unverified app
  at about 100 people; X posts spend the owner's credits (no per-person cap, no low-credit alert); no self-serve
  "send me a new code"; Twitch and Kick keys still show "Needs a grown-up" to members.
