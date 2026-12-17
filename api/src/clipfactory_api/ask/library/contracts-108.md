## 108. Tab changes, the server side: age slices, smaller reads, gzip (owner request, 2026-12-17)

The owner (17 Dec): "make the app way faster ... at least 4 to 5 times faster." §107 is the web side. This is the API's.
The logs (three hours, warm calls) showed the slow routes: `GET /v1/clips` 869 ms (p50), `/v1/weeks/{week}` 650,
`/v1/insights` 580, `/v1/posts` 564, `/v1/contentrewards/submissions` 487 (asked once per campaign, all at the same
moment), `/v1/money/clips` 490, `/v1/accounts/tiktok/creator-info` 464. Every call was already a Query (no Scan has ever
been used); the time was in walking an owner's whole `CLIP#` and `POST#` range one 1 MB page after another, in reading
every attribute of every item, and in reads that waited for each other. Nothing here changes a response shape, a stored
item or the table (no new index, nothing that costs money).

* **S1. Age slices, read at once.** `ranges.py` cuts an owner's `CLIP#`, `POST#` or `CRSUB#` range by age (a ULID starts
  with its time): 9 slices at 1, 3, 7, 14, 30, 60, 120 and 240 days, meeting end to end, so together they hold exactly
  the items one Query holds, in the same order (`ranges.slices`, `calls`, `joined`; §80 did this for Home's views).
  Each slice is its own Query on the shared pool (`together`, at most 8 at a time). Used by: `GET /v1/clips`,
  `GET /v1/posts`, `GET /v1/insights`, `GET /v1/weeks/{week}` (and `PUT .../best`, the weekly learner and Ask's week
  numbers through `weeks.week_entries`), `GET /v1/money/clips` and the Content Rewards lines. The calls are built at the
  route's top level and joined after, because a `together` inside a pool thread runs its calls in turn.
* **S2. Only the attributes a route shows (ProjectionExpression).** `db.Store.query_between_all` takes `fields`,
  `where_in` and `consistent`. The long internal attributes of a post (`viewsSeenText`, `viewsSeen`, `statsId`,
  `platformPostId`, `gsi2*`, the whole `postOptions` ...) are never read by a list:
  * `posts.PUBLIC_READ_FIELDS` (`/v1/posts`, `/v1/insights`): exactly what `public_post` reads.
  * `posts.VIEWS_FIELDS` (the Review, Library and Home clip lists): `type`, `clipId`, `status`, `metrics.views`, all
    that `totalViews` needs.
  * `weeks.POST_FIELDS` (This week): the four totals, the three `extra` counts that stand in for views (§21.3), and the
    fields that place and group a post. Only the kept statuses of clips come back (`where_in`).
  * `money.clips.POST_FIELDS` (`/v1/money/clips`): place, views, `revenue`, `revenueWindows`.
  * `SUB_POST_FIELDS` (the Content Rewards lines): what `submissions.public` and `made_up` read.
  A new field a response starts to show must be added to its list in the same change (`test_fast_api_reads.py` compares
  each route's answer with the answer from whole items).
* **S3. This week reads everything at once.** The week's own item, the clip and post slices and each platform's
  reported days (`money.view.week_revenue_reads`, five reads that ran one after another) are one `together`; the one
  dependent read (the picked learning) follows.
* **S4. Many campaigns, one call.** `GET /v1/contentrewards/submissions?campaignIds=a,b,c` (1 to 50 ids, any case)
  answers `{"submissions": [...]}`: each campaign's lines (newest first) one campaign after the other, in the order
  given, a repeated id once: exactly the lists `?campaignId=` gives, joined. It reads the owner's `CRSUB#` items, the
  posts and the clips once and the campaigns side by side, so asking for ten campaigns costs what asking for one
  costs. `?campaignId=` and `?clipId=` stay, and `?campaignId=` is the same code with one id. Library's
  `useSubmissions` (`web/src/lib/contentRewards.ts`) makes the one call; an API that answers it with an error gets
  the old one call per campaign.
* **S5. Two Secrets Manager reads at once.** `SecretsTokenProvider.credentials` reads the platform's app keys and its
  token side by side (both `fresh`, so a refreshed token is still seen): creator-info and every upload.
* **S6. gzip.** The HTTP API does not compress, so the Lambda does: an answer of 1,024 characters or more goes out
  gzipped (base64, `isBase64Encoded`, `content-encoding: gzip`, `vary: accept-encoding`) when the request says
  `accept-encoding: gzip` (every browser does). The Review list is about a fifth of its size. Errors and short
  answers stay plain. CORS is unchanged (API Gateway's `max_age` is 3,600 s; browsers keep a preflight for at most
  2 h anyway, so nothing there is slow).
* **S7. Start work moves to the start.** On the API function (`_HANDLER` is `clipfactory_api.http.handler`) the routes
  are imported and the app built (clients, Content Rewards deps) while the container starts (Lambda's init phase has
  extra CPU and is not part of any request), not in the first request. A failure there is logged
  (`http.warm_failed`) and the first request builds it as before.
* **S8. Not done, on purpose.** Provisioned concurrency (costs money). A global secondary index (not needed:
  every read is by key range). Caching TikTok's creator info (TikTok's rules want it fresh on each Post to TikTok; its
  time is TikTok's own answer). Raising the preflight cache (an infra change with no real gain).
* Tests: `api/tests/test_fast_api_reads.py` (slices equal one read; whole and small reads answer the same; reads
  overlap; gzip; the start work), `test_cr_routes.py` (many campaigns), `test_speed.py` (the Review list's reads).
