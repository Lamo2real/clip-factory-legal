## 117. Stats: reach, learnings and forecast (owner request, 2026-12-21)

BR-109, ADR-182.

The owner asked for a page that measures the new metrics and, per platform, how many views, subscribers, followers and
likes they will get, forecasted, and on what it is based.

* **S1. Route.** `GET /v1/stats?days=28` (`days` 7, 28 or 90, else 400), owner only (it shows AI cost), in
  `routes/kpis.py`. One JSON answer: `generatedAt`, `days`, `platforms` (posted to in the window, in the order youtube,
  tiktok, instagram, facebook, x), `cadence`, `reach`, `daily`, `efficiency`, `learn`, `journey`, `forecast`. Computed on
  read from posts, `STAT#` snapshots, `ACCTSTAT#` days, jobs and clips; nothing new is stored.
* **S2. Reach.** `totalViews`, `clipsPosted`, `viewsPerClip`, `followersGained` (YouTube `subscribersGained`, Facebook
  `followsGained`, plus the `ACCTSTAT` difference). Each rate is `{value 0..1, coverage: Platform[], views}`, weighted by
  views over the platforms that report it: `engagementRate` (likes + comments + shares + saves, over views), `shareRate`,
  `linkClickRate` (X only), `hookRate` (YouTube and Facebook retention curve at 3 s; Instagram 1 minus the skip rate),
  `completionRate` (X `playback100`, YouTube `avgViewPercent`, the end of a retention curve). TikTok gives no watch
  data: it is left out and the screen says so, never guessed. No platform reporting a rate: `null`.
* **S3. Daily.** `daily[]` has every day of the window, zeros included, oldest first: `{day, byPlatform, total,
  cumulative}`, from the growth between each post's latest snapshot per day. Snapshots live 90 days, so 90 is the
  longest window.
* **S4. Efficiency.** `aiDollars` (`job.aiCost`, USD, never converted), `costPer1000Usd`, `paidPer1000Usd`,
  `paidEquivalentUsd` (views / 1,000 x the owner's ads price), `sourceHours`, `viewsPerSourceHour`, `clipsMade`,
  `clipsPublished`, `publishedShare`, `minutesPerClip`, `editingMinutesSaved` (an estimate).
* **S5. Learn.** Groups `{key, label, clips, views, viewsPerClip, lift, completion, engagementRate, shareRate}` by hook
  (`momentType`), by length (`under-20`, `20-30`, `30-45`, `over-45`) and by creator (`creatorKey`); `topClips` (at most
  8, by views, each on its best platform).
* **S6. Journey.** Seven steps `{key, value, target, better, state}` (`on_track`, `watch`, `no_data`): onboard (median
  hours to the first clip, 24, lower), ingest (source hours in 30 days, 5), create (approval %, 60), publish (clips per
  week, 6), perform (completion %, 35), learn (views-per-clip lift % over the first 14 days, 20), grow (our cost per
  1,000 views as % of the ads price, 50, lower; `no_data` without one).
* **S7. Forecast.** Per platform for views, followers (from `ACCTSTAT`) and likes: a linear and an exponential fit on the
  last 28 to 90 days, the one with the smaller error on the held-out last 7 days wins, its growth is damped so it never
  runs away, and an 80 % band comes from the residuals. Answer: `{platform, metric, state, needDays, now, in30, in90,
  low30, high30, low90, high90, method, growthPerWeek, basedOnDays, history (at most 90), future (90 days)}`. Fewer
  than 14 days: `state "not_enough"` with the days still needed.
* **S8. Benchmarks and page.** Setting `statsBenchmarks {paidPer1000Usd: null or 0 < x <= 100, editMinutesPerClip 1 to
  240, default 20}`, additive, saved with `PUT /v1/settings`; no ads price leaves that card asking for one. Page `/stats` (chart
  icon): a summary line, KPI tiles, views per day (stacked bars and a running total), efficiency, what it learns,
  journey, forecast cards with a band and a folded "Based on". Words: "per 1,000 views", never "CPM"; status in one word.
* **S9. Not done.** Results by market (no platform gives country data), link clicks beyond X, audiences or personas (the
  creator is the closest segment).
