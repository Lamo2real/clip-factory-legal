## 73. The first open of each screen is fast too (owner request, 2026-12-11)

After §72 a screen already seen opened with its data at once, but the first open of a screen was about as slow as
before. The owner said "Yes, do it" to making that first open faster too. This section adds to §72; nothing of §72
changes.

- **Each screen's code comes on its own** (`web/src/app/screens.tsx`). The app's first download carries Home, the
  shell, Ask's launcher and what they need, in one chunk (`vite.config.ts`, `startupChunk`; left alone the bundler
  split it into about 20 small chunks, each one more request). Jobs, a job's page, Review, Library, a clip's page,
  Money, Settings (with Get paid and the skills) and the campaign pages each come in their own chunk, and so does Ask's
  panel (its launcher stays).
  - The screen of the address the app opens at downloads with the app, not after it: `index.html` names a tiny script
    (`assets/open.<sha>.js`, built by `screenOpen` in `vite.config.ts`; the site allows no inline script) that adds a
    `modulepreload` for that screen's chunk, and on every address for the sign-in library. The app waits for that
    screen's code before its first frame, so the first frame is the screen itself, as before.
  - The main tabs' code comes once the first screen has settled (the page has loaded, about a second more, then the
    browser's next idle moment: `lib/firstScreen.ts`; earlier, it would slow the first screen on a slow link), Ask's
    panel too, and any page's code as soon as the pointer or the keyboard comes to its link (`lib/linkIntent.ts`,
    every in-app `A`).
  - A page change to a screen whose code is not here yet keeps the page on screen until it is, then the new page draws
    whole: a page change never passes through a skeleton (§20.16). Meanwhile the tapped tab is lit at once and the old
    page takes no taps. If the code cannot load, the page shows its error card with Try again, which asks for the code
    again.
  - If Ask's panel code cannot come (offline), the tap closes the panel again and the next tap asks for it again; the
    rest of the app is untouched.
  - The service worker still precaches every chunk (a device that has opened the app reads them from itself).
- **Each screen's first calls start early** (`web/src/app/warm.ts`, `web/src/screens/loaders.ts`).
  - While the app starts, the calls of the screen it opens at go out together with that screen's code, not after the
    code has arrived and drawn.
  - Once the first screen has settled, the first calls of Home, Review, Jobs, Library and Money go out together, into
    the very slots those screens read (§72), so the first tap on one of them shows its
    data at once; the screen loads again when it opens, as every screen does. Money's summary for the saved filter,
    All your money and the clip list are loaded ahead the same way. This is a few more API calls per app open (each a
    few milliseconds of Lambda).
  - A screen that opens while the same call is still on its way gets that call's answer instead of asking again
    (`shared` in `lib/hooks.ts`). Home and Review share the review-clips call. A screen's later loads (a live event,
    Try again, a poll) always ask anew: a call already on its way may have been read before the change they load for.
  - Opening the app at Money makes the page's own calls as it draws; its page-only numbers are loaded ahead only for
    a Money not yet open. Something loaded ahead never replaces what the page itself loaded (a longer list after
    Show more).
  - Sign-out forgets everything loaded ahead, and an answer that lands after it is not kept.
- **What each screen waits for last starts with the app too** (measured on the first open of each screen):
  - Review's cards wait for the places that are set up (`GET /v1/setup`) for their Upload to row; that call now
    starts with Review's clips (and with Library's), not once the page has drawn.
  - Your campaigns starts the Content Rewards overview (the store every Content Rewards screen shares) and setup as
    the app starts at its address; the Find page starts setup.
  - Opening the app at Money starts the page's own first calls (its summary for the filter it opens with, All your
    money, the clip list) as the app starts; the page's first load takes each of them instead of asking again
    (`startEarly`/`takeEarly` in `lib/hooks.ts`). Only its very first load does, and only a call started in the last
    15 seconds: a Try again, a filter change or live news always asks anew.
  - Review's campaign clips: each card's campaign read starts as soon as the clip list is here (opening at Review),
    once per campaign, and the cards take it.
  - A first answer is never thrown away: when the live connection opens it asks every screen to load again (resync,
    for what changed before it was open). A screen still waiting for its first answer now shows that answer at once,
    and the newer one replaces it when it lands (it used to drop the first and wait for the second). An earlier
    answer never replaces anything already shown (a newer answer, or the owner's own edit).
  - A campaign read started with Review's clip list is gone once it has landed: a card that appears later reads its
    campaign anew.
  - Sign-out drops every call started early. The Content Rewards store also drops an overview that lands after a
    sign-out (it used to be able to bring the last session's campaigns back).
- **The money view is kept too** (cache name `money`): Home's money tile and the Money page open with the last
  numbers. A celebration (§25.7) plays only from the server's own answer, never from a kept copy (not while loading,
  not when the load failed), so one already played on another device never plays again.
- **The API does less on the first calls** (cf-prod-api); every answer is unchanged:
  - `GET /v1/money`, `/money/summary`, `/money/everywhere`, `/money/clips`, `/followers`, `/contentrewards`,
    `/contentrewards/campaigns` and `/contentrewards/money` make their independent reads side by side (they were one
    after another: about 10 to 17 reads in a row), and read the connected accounts once instead of once per platform.
    Followers reads the five platforms side by side; within one platform its reads stay in order.
  - `GET /v1/clips?status=review` asks DynamoDB for the review statuses only (a filter in the query), instead of
    reading every clip and dropping the rest.
  - `GET /v1/insights/recent` (§70): each post item now also keeps its recent view readings, so the card needs one
    read (the posts) instead of one per post.
    - `viewsSeen`, a list of `[at, views, n]`: `at` is the snapshot's time (exactly its `STAT#` key's), `views` its
      views, `n` counts the readings that carried views. Written in the post's update right after each `STAT#`
      snapshot that carries views is stored (so the list never names a snapshot that is not there); kept: the readings of the last 48 hours plus always the newest older one, at most 200.
    - `viewsSeenCount`: the count `n` follows, raised atomically in that update.
    - The card's sum uses the list only when its `n`s run without a gap up to `viewsSeenCount` (two refreshes at once
      can drop an entry) and it holds a reading at or before the window's start, at most 48 hours before it; the start
      is then the newest such reading, exactly §70's rule. Otherwise that post is read from its snapshots as before
      (posts written before this change, a gap, a list that starts inside the window).
    - New fields on the post item only; they are never in a post's API shape. "It's on TikTok" and forgetting a
      platform remove them with the other learned numbers.
- Kept: everything of §72, the skeletons when there is nothing to show yet, the error states, the 48-hour number
  (§70), the cover stand-ins and link renewal (§71), live updates, and the two workspaces apart (Clips Funded's chunk,
  API and calls are untouched; nothing of it is loaded ahead).
- No new AWS resource and no infrastructure change. [ADR-134](DECISIONS.md#adr-134-each-screens-code-comes-in-its-own-chunk-and-the-first-screens-with-the-app),
  [ADR-135](DECISIONS.md#adr-135-the-main-tabs-first-calls-are-made-ahead-while-the-browser-is-idle),
  [ADR-136](DECISIONS.md#adr-136-money-followers-and-content-rewards-read-side-by-side-the-review-list-filters-in-the-query),
  [ADR-137](DECISIONS.md#adr-137-each-post-keeps-its-recent-view-readings-for-the-48-hour-card),
  [ADR-138](DECISIONS.md#adr-138-each-screens-slowest-first-call-starts-with-the-app-per-screen-css-and-a-status-index-are-left-out).
- Tests: `web/test/warm.test.tsx`, `web/test/crReset.test.ts`, `web/test/keep.test.tsx`, `api/tests/test_speed.py`,
  `api/tests/test_recent_views.py`, `web/e2e/page-still.spec.ts` (a page change never passes through a skeleton).
