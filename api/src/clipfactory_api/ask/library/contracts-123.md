## 123. Where the viewers are (owner request, 2026-12-25)

BR-115, ADR-188.

The owner: "add something to my statistics, which is per platform where I have most, and also in total where I have
most, where my viewers are from ... which countries they're from".

* **123.1 Sources.** Read once a day by the money run, last of all, guarded: a failure costs no other number. Newest
  reading within 35 days is used.

  | Platform | What | `basis` |
  |---|---|---|
  | YouTube | Analytics views by country, 28 days (§117 S8), now the top 45 kept | `views` |
  | Instagram | first that answers: `reached_audience_demographics`, `engaged_audience_demographics` (both `this_month`), `follower_demographics` | `reached`, `engaged`, `followers` |
  | Facebook | first that answers: `total_video_views_by_country_id`, `post_video_view_time_by_country_id` (the 15 most viewed Reels added up), the Page's `page_follows_country` | `views`, `watched`, `followers` |
  | TikTok, X | nothing: their APIs give an app no countries | |

  No new permission. Meta answers only with at least 100 people counted. In production (2026-12-25) it refused both Reel
  numbers and `page_fans_country`, which it removed (2025-11-15) for `page_follows_country`. Logged:
  `money.audience` (it worked: basis, rows), `money.audience_refused`, `money.audience_empty`, `money.audience_keys`.
  YouTube's countries are read when its Shorts or watch-time report answers; a refused Shorts report logs its reason.
  A second run on the same day keeps that day's countries when its own read brings none.
* **123.2 Stored.** Added to `ACCTSTAT#instagram|facebook#{day}`: `audience {basis, asOf, total, rows: [{country,
  count}]}`, at most 45 rows. Only two-letter codes.
* **123.3 Answer.** An added field on `GET /v1/stats`: `viewers {days 28, total {rows: [{country, share}], coverage,
  viewsCovered} | null, platforms: [{platform, state ("ok", "waiting", "not_shared"), basis, asOf, rows}]}`, at most 10
  rows each. `total` weighs each platform's shares by the views our clips gained there in the last 28 days; `viewsCovered` is
  how much of all views those platforms are. Unknown places count in the whole, never as a row. Several platforms and
  no views: `null`.
* **123.4 Card.** After "Views per day": "Where your viewers are", the first country large, the top five over all
  platforms, then each platform's top three with its mark and what was counted. "No countries yet" or "TikTok doesn't
  share countries" instead of a guess. A total with followers in it says "followers", or "viewers and followers"; with only followers shown, the title does too. The fold says the total is an estimate and how much of the views it covers.
