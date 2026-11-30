### Sources (checked on 21 Nov 2026)

Each step above was written from Content Rewards' own app (its screens and site code of 21 Nov 2026), its help
pages and its API docs, and Whop's docs. Uncertain details are worded as "If you see…" on the cards. What could not
be checked before the first real Connect is listed in CONTRACTS §38.21.

**Content Rewards, the app**
- [Sign in and sign up](https://contentrewards.com/login), [Discover](https://contentrewards.com/c/discover),
  a campaign page (`https://contentrewards.com/c/campaigns/{id}`), [Settings](https://contentrewards.com/c/settings)
  (**Accounts**, **Connected apps**), [Earnings](https://contentrewards.com/c/earnings),
  [Submissions](https://contentrewards.com/c/submissions), and the terms ([contentrewards.com/terms](https://contentrewards.com/terms))
- [FTC compliance](https://contentrewards.com/ftc-compliance) ("#Ad" near the start, words on the video, a spoken
  disclosure, the platform's paid-partnership switch)

**Content Rewards help pages**
- [Connect your social accounts](https://help.contentrewards.com/en/articles/16746780-connect-your-social-accounts) and
  [Your account shows as not linked](https://help.contentrewards.com/en/articles/16817242-your-account-shows-as-not-linked)
- [Find and apply to a campaign](https://help.contentrewards.com/en/articles/16817237-find-and-apply-to-a-campaign)
- [Submit a video](https://help.contentrewards.com/en/articles/15319814-submit-a-video)
- [Approval and review](https://help.contentrewards.com/en/articles/15319801-approval-and-review) and
  [When a clip is rejected for fake views](https://help.contentrewards.com/en/articles/15319803-when-a-clip-is-rejected-for-fake-views)
- [Payouts](https://help.contentrewards.com/en/articles/15319815-payouts),
  [Withdraw your earnings](https://help.contentrewards.com/en/articles/16817239-withdraw-your-earnings) and
  [Reading your payout statement](https://help.contentrewards.com/en/articles/16829643-reading-your-payout-statement)
- [The campaign ended, paused or ran out of budget](https://help.contentrewards.com/en/articles/16829640-the-campaign-ended-paused-or-ran-out-of-budget)
- [What happened to your previous version submissions and payouts](https://help.contentrewards.com/en/articles/16829642-what-happened-to-your-previous-version-submissions-and-payouts)
  (Content Rewards has been its own app since August 2026; Whop still pays out)

**Content Rewards API docs** (alpha, API version 2026-10-01)
- [MCP server](https://docs.contentrewards.com/api-reference/mcp) (the sign-in pilot: "if sign-in says your account
  can't connect apps, email support"; sign in again after 90 days, or after 30 days unused),
  [Scopes](https://docs.contentrewards.com/api-reference/scopes),
  [Errors](https://docs.contentrewards.com/api-reference/errors), [Rate limits](https://docs.contentrewards.com/api-reference/rate-limits),
  [Versioning](https://docs.contentrewards.com/api-reference/versioning) and the tool list
  ([mcp-tools.json](https://docs.contentrewards.com/mcp-tools.json): `list_my_campaigns`, `create_my_submission`,
  `list_my_submissions`, `get_my_balance`, `list_my_payouts`)
- The sign-in server's own description, [id.contentrewards.com/.well-known/oauth-authorization-server](https://id.contentrewards.com/.well-known/oauth-authorization-server)
  (the scopes, PKCE S256 only, apps that register themselves, computer-only return addresses)

**Whop** (its screens were not seen)
- [Payout methods](https://docs.whop.com/manage-your-business/manage-payouts/payout-methods),
  [Set up payouts](https://docs.whop.com/manage-your-business/manage-payouts/set-up-payouts),
  [Pay your team](https://docs.whop.com/manage-your-business/manage-payouts/pay-your-team) (**Profile** › **Balance**),
  [Troubleshoot payouts](https://docs.whop.com/manage-your-business/manage-payouts/troubleshoot-payouts),
  [Fees](https://docs.whop.com/payments-and-billing/fees/fees),
  [Enable 2FA](https://docs.whop.com/account-settings/account-security/enable-2fa) and
  [Identity verification](https://docs.whop.com/developer/verification/overview)

**Paid partnership on each platform**
- YouTube: [Add paid product placements](https://support.google.com/youtube/answer/154235) and
  [Videos: insert](https://developers.google.com/youtube/v3/docs/videos/insert) (`paidProductPlacementDetails`)
- X: [Create a post](https://docs.x.com/x-api/posts/create-post) (`paid_partnership`)
- TikTok: [Content Sharing Guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines) (Branded content,
  the owner's own tap) and [Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post)
- Instagram and Facebook: [Content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing)
  (no paid-partnership field for this kind of app)

---
