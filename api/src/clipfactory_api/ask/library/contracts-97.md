## 97. The requirements say what was built, the diagram shows both apps, old setup steps warn (owner request, 2026-12-14)

Docs match what was built.

The owner (14 Dec): "use all other skills ... fulfill the business requirements ... and then finish the project".
Where a requirement and a later contract disagreed, the contract won and the requirement now says what was built.
Docs and one check only: no screen, font, setting or stored shape changes. ADR-162.

* **R1. Requirements reworded** (`docs/BUSINESS_REQUIREMENTS.md`):
  BR-03 AC2 (the YouTube exception of §35: the job may wait for the owner's Mac or PC);
  NFR-02 AC1 (five EventBridge rules, Secrets Manager, ECR, Polly, one AgentCore runtime per app);
  NFR-03 AC1 (Fable 5.1 is the default clip model, others by the owner's choice; Ask, help and the watcher have their
  own); NFR-05 AC1 (`ci.yml` checks what changed, the full run is nightly); NFR-09 AC2 (the diagram, R2);
  NFR-11 AC3 (`desktop.yml`, after each good deploy, with the Linux AppImage of §87); NFR-17 AC2 (9,500 of YouTube's 10,000 units for numbers, as
  `config/platforms.json` says since §17.7) and AC6 (Facebook batches of 10); NFR-18 AC5 (Ask's own `cf-prod-ask`,
  §28); UX-03 and UX-04 (Fugaz One and Fraunces, §59); UX-16 AC2 (bone lines, the best one vermilion); UX-17 AC2
  and AC3 (which button is vermilion, the bone "Copied!"); UX-18 AC1 (the Ask mark, §20.15, and the fade-in-place
  dodge, §19.8); BR-23 AC2 (the guides' real dates) and the new AC8 (R3).
* **R2. The diagram** (`docs/architecture/aws-architecture.drawio` and its PNG, native AWS icons): Clips Funded's
  band (`cf-prod-stories-api`, the runtime `cf_prod_story_agent`, its ECR image, `cf-prod-story-flow` and its roles,
  posting only to its own accounts); the follow, learning and money rules with their Lambdas; the agent's heartbeat
  every 2 minutes against the job flow's 6-minute heartbeat timeout; 17 Lambdas (3 durable), 2 runtimes.
* **R3. Old setup steps warn.** `web/test/setup-docs.test.ts` reads every guide's `checkedOn` (the five setup
  platforms, Content Rewards, the five Get paid places, Content Rewards' Get paid page and Your bank). One more than
  90 days old prints a GitHub `::warning::` annotation in CI (a console warning locally) naming the guide, its date
  and its age. It never fails a run. A test holds 90 days as fresh and 91 as old, and every date as a real
  `YYYY-MM-DD` not in the future. With today's dates (19 to 22 Nov 2026) the first warning comes on 18 Feb 2027.
* **R4. §16.4 corrected:** YouTube's `reserveUnits` is 500 there too (it changed in §17.7; the 3,000 was stale).
* **Owner only, not built:** the monthly AWS budget amount (money); walking each platform's site again when R3 warns;
  a YouTube path without his computer (a paid proxy).
