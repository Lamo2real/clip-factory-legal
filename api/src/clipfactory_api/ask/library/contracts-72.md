## 72. Opening the app shows data at once (owner request, 2026-12-11)

The owner: "when i go into the app its loading time is too long when its fetching data, shorten the fetching data
time segnificantly". Measured before the change (production, 24 hours): the app waited, one after another, for
`/config.json`, the sign-in library and a Cognito token refresh before any screen drew, then for every call of the
screen, and Home waited for its slowest call (the 48-hour views, one query per post). cf-prod-api answered in 60 ms
at the median but 617 ms on average, 871 ms at p90 and up to 10.7 s; cold starts were only 6% of runs (about 216 ms
each), so the slow tail is the routes' own work, not the Lambda starting.

- **Each screen's last data is kept on the device** (`web/src/lib/keep.ts`), in this browser's or app's own storage:
  every `useLoad` with a cache name, `/me` (the badge, the counts and the settings), Clips Funded's workspace list and
  its dashboard. Opening the app draws the last data at once; the screen loads again behind and the fresh answer
  replaces it (stale-while-revalidate), as page changes already did within one visit (§20.16).
  - Kept under the app's build version: a new build starts from the server once, so an older shape never reaches a
    newer screen. Earlier builds' copies are dropped at start.
  - Presigned media links that have run out are left out as they are read: a cover shows its blurred stand-in (§71)
    until the fresh list brings a new link, instead of asking for each clip. A cover link still alive is used.
  - An answer over 600,000 characters is not kept; a full storage clears only what this app kept.
  - Written a moment after a change, and at once when the app is hidden or closed.
  - Clips Funded draws its screens once its client is loaded (a small import), even when the kept list already
    names the workspace, so a screen's first call never fails for that.
  - Sign-out, and a sign-in that has ended, forget all of it (on the device and in memory), and nothing is kept
    again until the next sign-in, so an answer still on its way cannot bring it back.
  - A settings change built from the settings on screen (a skip list) waits for the server's first answer, never
    the copy from the last launch.
- **No waits before the first screen.** `/config.json` is kept on the device: the app starts from the copy and reads
  the file behind (if the servers in it changed, the app starts again on the new ones). A sign-in stored on the device
  (Cognito's refresh token) opens the app at once; the token is fetched or refreshed while the first screen draws, and
  a sign-in that has ended shows Sign in again on the first call, as before (§3). The app opens its connections to the
  API and the sign-in service as it starts (`preconnect`). With no copy (the very first open on a device) the app
  waits for `/config.json` as before; with no stored sign-in it shows Sign in, as before.
- **Home's lists do not wait for the views card.** Home loads its jobs and clips in one call pair and the 48-hour
  views (§70) on their own; the card shows a soft line while its number loads, then rolls to it. A failed numbers call
  still blanks only the card.
- **The API does less per call** (cf-prod-api):
  - A clip's video and cover links in a list are reused for 5 minutes per container and signed for 65 minutes, so
    every link handed out still has at least an hour left (§5); signing hundreds of links per Library load was the
    biggest cost. `GET /v1/clips/{clipId}` (what a failed cover asks, §71) always signs new links.
  - `GET /v1/me` reads only the `status` of each job and clip for its counts, and runs its reads side by side.
  - `GET /v1/clips` reads the clips and their posts side by side.
  - The function has 1024 MB (was 512): Lambda's CPU grows with memory, and the slow runs are CPU. Cost stays about
    the same, at most about $1.60 a month more.
  - Response shapes and stored data are unchanged.
- **Speed is measured.** The API's `http` log line carries `ms` (the route's own time), and the read-only
  `read-logs` workflow prints the time per route (gateway and Lambda), each API Lambda's run times and cold starts.
- Kept: the skeletons when there is nothing to show yet, the error states (Home's followers tile still hides when its
  load fails, kept numbers or not, §43), the 48-hour number (§70), the cover
  stand-ins and link renewal (§71), live updates, and the two workspaces apart (separate API Lambdas and accounts;
  Clips Funded's kept data is keyed by its workspace).
- Tests: `web/test/keep.test.tsx`, `api/tests/test_speed.py`; `scripts/test-read-logs.sh` (the speed queries).
