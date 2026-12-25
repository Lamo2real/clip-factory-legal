## 122. If you were monetized (owner request, 2026-12-24)

What each platform would have paid.

BR-114, ADR-187.

The owner: "i also want you to include how much i would have earned if i was monitized for each platform and a total
across all platforms, based on ad sense or whatver its called per 1000 views".

**122.1 The line.** A hypothetical, only on Statistics, always titled "If you were monetized" and called an estimate,
never added to or shown beside real money. §25 stays as written everywhere else. The server does the maths; the web
only formats.

**122.2 Rates.** One table, `api/src/clipfactory_api/ifmonetized.py`, checked 2026-12-24: US dollars to the creator per
1,000 public views of a short clip. No platform publishes a fixed rate; these are estimates from public sources.

| Platform | Low | Typical | High | Counts | Program |
|---|---|---|---|---|---|
| `youtube` | 0.01 | 0.05 | 0.10 | every clip | YouTube Partner Program |
| `tiktok` | 0.15 | 0.34 | 0.85 | 60 s or longer | Creator Rewards, not open in Sweden |
| `instagram` | 0.01 | 0.03 | 0.15 | every clip | Reels bonus, invite only |
| `facebook` | 0.01 | 0.05 | 0.30 | 10 s or longer | Content Monetization, invite only |
| `x` | 0.003 | 0.01 | 0.10 | every clip | Original Content Rewards, least certain |

Sources:
<https://support.google.com/youtube/answer/12504220>,
<https://air.io/en/air-data-findings/youtube-shorts-rpm-vs-long-form-how-much-do-shorts-earn-in-2026>,
<https://www.tiktok.com/legal/page/global/tiktok-creator-rewards-program-eea/en>,
<https://www.vidpal.ai/blog/tiktok-creator-rewards-rpm-how-much-per-1000-views-2026>,
<https://creators.instagram.com/bonuses>,
<https://abondy.app/guides/instagram-monetization-countries>,
<https://creators.facebook.com/blog/new-tips-to-help-you-earn-on-facebook-content-monetization/>,
<https://insighthive.app/blog/how-much-do-facebook-reels-pay/>,
<https://help.x.com/en/using-x/original-content-rewards>,
<https://climbx.so/blog/x-original-content-rewards-3m-impressions>.

**122.3 Answer.** An added field on `GET /v1/stats` (§117):
`ifMonetized {asOf, currency "USD", total {low, typical, high}, allTime {low, typical, high} | null, rows: [{platform,
views, paidViews, low, typical, high, ratePer1000, minClipSeconds, tooShortViews, ifLongerUsd, program, note
("invite_only", "not_in_country" or null), sources}]}`.
- `views` is the platform's views gained in the window, the sum of `daily[].byPlatform`, so it matches the hero and the
  chart. Rows: platforms with views, in the order youtube, tiktok, instagram, facebook, x. No views: zero totals, no
  rows. `total` is the sum of the rows. Amounts are not rounded to zero.
- `paidViews` are the views that count. Under a platform's minimum length, or of unknown length (also weekly totals of
  deleted posts), they are `tooShortViews` and not paid. `ifLongerUsd` is the typical rate on them, only when above
  zero, and is in no total.
- `allTime` uses the same rules on the lifetime views of every post still stored (deleted posts are not in it), each
  post at least what it gained in the window. It is `null` with no such post, or when the window uses a deleted post's
  weekly total.
- Computed on read; nothing is stored.

**122.4 Card.** On Statistics after the five small figures, before "Views per day": "If you were monetized", "An
estimate, in US dollars", the total ("Last N days, about $...", "Between ... and ...", "All posts still in the app: about $..." when known), a row per platform
(share bar, typical amount, rate per 1,000 views), "These programs pay for original videos. Reused clips may earn
nothing.", and a fold "How we work it out" with the sum, ranges, programs, invite only and not open in Sweden,
"Checked 24 Dec 2026", the source links (new tab, 44 px) and a link to Money for money really earned. TikTok with only
too-short views shows $0.00 and what the views would have made if from clips that long. The total is set in smaller type than
the page's views figure. Two decimals under $100; above zero and under one
cent "less than 1¢". Not in Save PDF. Without the field there is no card.

**122.5 Also.** On phones the finish-rate percentages under "by clip length" end at the bar's right edge.
