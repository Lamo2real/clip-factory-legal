## 96. Clips Funded: the Dashboard's Needs you, its setup card, the rail and the More sheet (2026-12-14)

Under the owner's request to finish the project and fulfil the business requirements (the finish plan's package 17).
Wins over §45.51 "Not done" (design jobs are in Needs you now) and over §45.16.3/§45.29 for the setup card's words.
Additive: no new route, item or AWS resource; the dashboard answer only gains fields. Internal `stories` names stay.

- **N1. One row per fix.** Needs you rows that share one fix, the same platform's page on Social accounts (an account
  that needs connecting again and the posts it stopped), are one row in the first one's place: the account's own row
  when there is one, else the newest post's (then titled by the platform). Its sentence ends "1 post waits for it." or
  "N posts wait for it." and it carries `waiting` (new field). With one post it keeps that post's Try again
  (`publishingJobId`); with more, none (the account is fixed first, then each post shows on its own with Try again).
  A row alone is unchanged. `counts.needsYou` counts rows (`dashboard.group_fixes`, the mock's `groupFixes`).
- **N2. Design jobs in Needs you.** A design job (`VDESIGN#`, §45.51/§66) that waits on the owner is a row after the
  rest, newest first, with `draftId` and `draftKind` (`person`/`car`) (new fields), no platform: ready and not saved
  ("Ready. Open it and pick one." with 2+ options, "Ready. Open it and save it." with one), ready with a `saveProblem`
  (that sentence), or stopped by itself (its message, else "The helper stopped. Tap Try again."). A designing job, a
  saved one (`savedCharacterId`) and one the owner cancelled or deleted are not rows. Title: its name, else "New
  vehicle" or "New character". Open goes to its page (§66 J12: a redesign to its character's page with `?draft=`).
  The dashboard settles each job as `GET /vehicle-drafts` does; if that fails it uses the jobs as stored and still
  answers. The row's mark is a vehicle or a face.
- **N3. One button order per row:** Open, then Try again, then Fix it (the main fix) on the right. A row whose fix is
  on Social accounts has no Open.
- **N4. The bar.** The shell's Needs you bar is not on the Dashboard (Needs you is its first tile there). On a phone
  the bar is one row: what is wrong and Fix it beside it, its close button; the mark, the How fold and "And N more"
  are left to the page Fix it opens and the Dashboard's tile.
- **N5. Setup card.** Title "Set up Clips Funded" and one line "Next: {the first step left}" (or "All set. Tap
  Finish."); the dial keeps "N of M done" (its words for screen readers). On a phone the dial sits small beside the
  words and Carry on is full width under them, on screen without scrolling at 375 × 812.
- **N6. Accounts tile:** a connected account's chip says "Ready".
- **N7. The rail:** while pages wait below the view in a short window, the list's foot fades (a mask; no blur, tint or
  edge); the fade goes once the last page is in view. Rows keep §45.42.10's floor of 40 px (see N10).
- **N8. More (phones):** a modal dialog (`aria-modal`): focus moves to its first page, Tab stays inside (`trapTab`),
  Escape closes it and gives focus back to the More button.
- **N9.** The phone brand takes Clip Factory's brand box (`--tc` high, the mark's own shadow, no extra glow). "We could
  not find that workspace. Tap Try again." replaces "Reload the page to try again." (the error card's Try again).
- **N10. Not done, and why.** "All rail rows fit at 700 px high": 12 pages in the room a 700 px window leaves (about
  378 px) need rows under 28 px. §45.42.10 keeps rows at 40 px or more, and the owner asked for Vehicles again when
  32 px rows were tried, so the floor stays and the list scrolls with the fade. Lowering it is the owner's call.
- Tests: `api/tests/test_ws_dashboard.py` (one row per fix, posts alone, design jobs, another owner's jobs),
  `api/tests/test_ws_skips.py`; `web/test/storiesDashboardNeeds.test.ts`, `web/test/storiesApp.test.tsx` (the bar
  off the Dashboard, the More sheet's keys), `storiesDashboardGlass`, `storiesShellMock`, `storiesStudioRound5`; e2e
  `stories-shell-glass` (the bar measured on Ideas), `stories-shell`, `stories-connections`, `skipped-platform`,
  `stories-studio`. See [ADR-161](DECISIONS.md#adr-161-needs-you-groups-rows-by-their-fix-in-the-api).
