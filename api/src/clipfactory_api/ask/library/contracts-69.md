## 69. The setup time goes once it is Ready (owner request, 2026-12-06)

The owner saw "About 20 minutes · Free" under accounts that already said "Ready", asked what it meant, and answered
"Yes, hide it" to "Shall I hide that line once an account is Ready?". The line ("About N minutes … · cost") says what
setting up will take, so it shows only while there is something to set up. This wins over §17.1, §38.3, §40.1 and
§45.16.7 where they list the line.

| Where | The line is gone when | It stays |
|---|---|---|
| Set up posting: a platform's card and its page header | its state line is plain "Ready" (`fullyReady`) | not read yet on the page, not started, part way, needs the owner, connect again, "Works now, posts stay private" (waiting for the platform's review), skipped before it was ready |
| Content Rewards: the setup card and its page header | all 3 steps are done and no answer from Content Rewards is waited for (`crSetupDone`) | anything else, "sign in again" and "Waiting for Content Rewards to say yes" too |
| Get paid: a place's card and its page header | the status is `can_get_paid` or `you_said_done` (`getPaidDone`) | every other status, "on hold" and "Checking…" too |
| Your bank's page header | all seven numbered steps are done (§40.5.2, unchanged) | before that |
| Clips Funded › Social accounts | a Ready row never had it (§48: only "Not started" shows `SETUP_TIME`) | unchanged |

Nothing takes its place: the rest of the card or header closes up. Tests: `web/test/setupTimeLine.test.tsx`,
`setupProgress.test.ts`.
