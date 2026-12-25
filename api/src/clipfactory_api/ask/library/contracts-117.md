## 117. Stats: reach, learnings and forecast (owner request, 2026-12-21)

BR-109, ADR-182.

The Statistics tab: buyers' numbers and a forecast.
Only real numbers are shown; missing data says so in one short line.

* **S1. Route.** `GET /v1/stats?days=28` (`days` 7, 28 or 90, else 400), owner only (it shows AI cost), in
  `routes/kpis.py`. One JSON answer: `generatedAt`, `days`, `platforms` (posted to in the window, in the order youtube,
  tiktok, instagram, facebook, x), `cadence`, `reach`, `daily`, `efficiency`, `learn`, `journey`, `forecast`, `markets`.
  Computed on read from posts, `STAT#` snapshots, `ACCTSTAT#` days, jobs and clips.
* **S2. Reach.** `totalViews`, `clipsPosted`, `viewsPerClip`, `followersGained` (YouTube `subscribersGained`, Facebook
  `followsGained`, plus the `ACCTSTAT` difference). Each rate is `{value 0..1, coverage: Platform[], views}`, weighted by
  views over the platforms that report it: `engagementRate` (likes + comments + shares + saves, over views), `shareRate`,
  `linkClickRate` (X only), `hookRate` (YouTube and Facebook retention curve at 3 s; Instagram 1 minus the skip rate),
  `completionRate` (watched to the end: X `playback100`; YouTube and Facebook the end of the watch curve). YouTube's
  average percent watched is **not** used: it is not the share who finished, so it flattered the rate. No curve: left
  out. TikTok gives no watch data: left out and the screen says so. No platform reporting a rate: `null`.
  `previousViews`: views in the equally long period just before; `null` for 90 days, or when the first real post is
  later than that period's first day. `milestone {views, days} | null`: the largest of 1K, 5K, 10K, 25K, 50K, 100K,
  250K, 500K, 1M, 2.5M, 5M, 10M, 25M, 50M, 100M the window's running total reached, and the days it took (day 1 is the
  window's first day, or the first real post's day when later).
* **S3. Daily.** `daily[]` has every day of the window, zeros included, oldest first: `{day, byPlatform, total,
  cumulative}`, from the growth between each post's latest snapshot per day. Snapshots live 90 days, so 90 is the
  longest window.
* **S4. Efficiency.** `aiDollars` (`job.aiCost`, USD, never converted), `costPer1000Usd`, `paidPer1000Usd`,
  `paidEquivalentUsd` (views / 1,000 x the owner's ads price), `sourceHours`, `viewsPerSourceHour`, `clipsMade`,
  `clipsPublished`, `publishedShare`, `minutesPerClip`, `editingMinutesSaved` (an estimate). Cost and source hours are
  all videos started in the window or behind a clip posted in it, unposted spend included; views are those clips'.
  `clipsPublished` counts clips made in the window that are posted ("New clips posted").
* **S5. Learn.** Groups `{key, label, clips, views, viewsPerClip, lift, completion, completionClips, engagementRate, shareRate}` by hook
  (`momentType`), by length (`under-20`, `20-30`, `30-45`, `over-45`), by creator (`creatorKey`) and `byAudience` (the
  audience the owner gave each creator, most views per clip first; creators without one are left out and counted in
  `creatorsWithoutAudience`). `topClips`: at most 8, by views, each with its creator's `audience` and its most viewed
  platform; `hookRate` and `completion` come from the most viewed post that has them. `completionClips` is how many of a group's clips fed its finish rate, shown
  beside it ("from 1 of 12 clips") when not all did.
* **S6. Journey.** Seven steps `{key, value, target, better, state}` (`on_track`, `watch`, `no_data`): onboard (median
  hours to the first clip, 24, lower), ingest (source hours in 30 days, 5), create (approval %, 60), publish (clips per
  week, 6), perform (completion %, 35), learn (views-per-clip lift % over the first 14 days, 20), grow (our cost per
  1,000 views as % of the ads price, 50, lower; `no_data` without one). A missed target's number is never rounded onto
  the target. A rate shown in two places (finish rate, price as % of ads) uses one formatter in both, one decimal under
  10 % or where whole percents would read as reached, and never "0%" for something above zero.
* **S7. Forecast.** Per platform for views, followers (from `ACCTSTAT`) and likes: a linear and an exponential fit on the
  last 14 to 90 days, the one with the smaller error on the held-out last 7 days wins, its growth is damped so it never
  runs away, and an 80 % band comes from the residuals. The guess also gains at most three times the recent daily gain
  (the smaller of the last 7 and 14 days' averages, so a spike followed by a flat week is not carried on), and a curved
  fit's band reaches at most twice the guess. When that cap bites, the band reaches down to today and up by no more
  than the guess's own gain. Answer: `{platform, metric, state, needDays, now, in30, in90, low30, high30, low90,
  high90, method, growthPerWeek, capped, basedOnDays, history (at most 90), future (90 days)}`. `growthPerWeek` is the guess's
  own average over its first 30 days, `null` when the cap held them back. `capped` is true when a cap held back any of the
  90 days, also later than the first 30; then, or with no growth, the page claims no odds for the band.
  Fewer than 14 days: `state "not_enough"` with the days still needed.
* **S8. Settings, markets and page.**
  * Settings, additive, saved with `PUT /v1/settings`, clear 400s. `statsBenchmarks {paidPer1000Usd: null or
    0 < x <= 100, editMinutesPerClip 1 to 240 (default 20), paidByCountry}`; `paidByCountry` maps an upper-case ISO
    3166 alpha-2 code to a price, 0 < x <= 100, `null` removes, at most 30. `statsAudiences {creatorKey: label}`,
    merged per key, `null` or `""` removes, label trimmed, 1 to 40 characters, at most 200.
  * `markets {platform "youtube", days 28, asOf, rows: [{country, views, share, avgWatched, engagementRate,
    paidPer1000Usd}]} | null`: YouTube Analytics by country, last 28 days (`yt-analytics.readonly`), read once a day
    by the money run and added to the YouTube `ACCTSTAT` item; an error leaves it out and keeps the other numbers. Top
    10 countries by views; `share` is of all countries' views; the price is the country's, else the general one.
  * Page `/stats`, called "Statistics" (chart icon), period picker by the title: (1) views, the largest, with the
    change on the period before, the milestone and the running total; (2) views per clip, cost per 1,000 views (or
    "Set ads price"), finish rate; (3) hook rate, engagement, share rate, followers gained, link clicks, then "If you were monetized" (§122); (4) views per
    day ("Posts every N h" only while auto-posting is on, not on Practice, with a place to post to); (5) cost and value, with the benchmark editor; (6) what works: audiences ("Add audiences" when none), finish by
    length, hook type, creators, top clips; (7) journey; (8) markets: cost against each country's ads price and a table
    (our cost is the same everywhere and is for the chosen period); (9) forecast, one card with a platform picker (its views and likes are all-time totals and say so); (10) "What the words mean".
    "Save PDF" prints a white landscape A4 handout with period and date, with every platform's forecast. The "No numbers
    yet" page shows only before anything was ever posted or made; a quiet period says "Nothing in the last N days". Words: "per 1,000 views", never "CPM".
* **S9. Not done.** Country numbers from platforms other than YouTube, link clicks beyond X, personas (an audience is
  the owner's own label, not measured).

**Day card (owner request, 2026-12-24).** Pointing at, tapping or arrowing to a day in "Views per day" shows a card: the
date, the day's views large, one row per platform of the legend (its mark in its series colour, its name, its views; a
row at 0 stays, quiet) and "Total so far" with the line's key. It sits beside the bar, towards the chart's roomier half,
and never over it; where the chart is too narrow (phones) it sits above the chart, with marks standing for the names. It
glides between days (none under reduced motion) and never leaves the chart's sides. The polite live line says the same in
words. Hidden in Save PDF.
