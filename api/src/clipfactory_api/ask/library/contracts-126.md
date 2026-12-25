## 126. Your users (owner request, 2026-12-25)

The owner's numbers about members (BR-117, ADR-190).

The owner: "a separate sub page for statistics where I can see how many users I have, how it's performing, how many I'm getting every month".

- Web: `/stats/people`, titled "Your users", opened from "Your users" in the Statistics header (also with no posts), with a way back. Owner only.
- API: `GET /v1/stats/people` (`owner=True`; members 403 `owner_only`). Aggregates only: no name, email or id.
- Counted: every person with a PROFILE who is not being deleted. The owner is never counted.
- Active on a day: started a video (a follow-up only when they pressed "Make one" themselves, `followUp.byHand`), approved a clip or posted by hand. Automatic posts do not count. Opening the app is only "opened".
- Answer: `{generatedAt, trackedSince, accounts, active {now, before|null}, opened, newThisMonth, newLastMonth, activated {done, of}, aiCost {dollars, perActive|null}, months[12] {month, count}, path[4] {key: signedUp|connected|made|posted, count}, cohorts[<=6] {month, size, cells[]}, results {videos, clips, posts, views, failed}, changes {stopped|null, cameBack|null, leftList, deleted}, unread}`.
- Windows: the last 28 days including today, and the 28 before. With nobody joined before the current window, `before`, `stopped` and `cameBack` are null ("No earlier data yet").
- `activated`: of people who joined 7 to 90 days ago, those with a clip posted in their first 7 days.
- `cameBack` ("Started again" on the page): active now, not in the 28 days before, but used it before that. `stopped`: active then, not now.
- Path steps are counted each on its own; a posted clip also counts as connected.
- Cohorts: by join month; `cells[i]` is who made something in month +i. Future months are blank; the current one says "so far". A month also counts when USAGE counted a video.
- AI cost: an estimate for members' videos in the window; monthly totals of deleted videos and people are spread over the month's days.
- Counts first; a percent only for groups of 20 or more. Empty: "No users yet" with a button to Settings > People.
- New data, additive: `PROFILE.activity {"yyyy-mm": day bitmask}` (months older than 24 are dropped when the person next opens the app), written with `lastSeenAt` and when the date changes. Deleting a member's video adds its dollars to `USAGE#{month}.deletedAiUsd` in one transaction. Deleting a person writes `TENANT/METRICS#{yyyy-mm} {deleted, joinedDeleted, aiUsd}` with the profile delete.
- Cache: `TENANT/METRICS#LATEST`, 15 minutes; a partial answer (`unread > 0`) is not kept. At most 8 people read at once, 20 s budget. No new grant or index. No pages, IPs or devices stored.
