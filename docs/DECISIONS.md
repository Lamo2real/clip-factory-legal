# Decisions

A short log of every significant decision, in Architecture Decision Record style: the context, what we chose, the
options we did not choose, and what follows from it. A decision changes only through a new entry that replaces the
old one (mark the old one "Replaced by ADR-xx").

All entries: status **Accepted**, November 2026, decided by the build under the owner's "you have full control" brief,
unless marked **Replaced**. ADR-22 to ADR-26 come from the serverless expansion
([CONTRACTS.md §14](CONTRACTS.md#14-serverless-expansion-websocket-api-rest-api-durable-functions-s3-vectors)).
ADR-27 and ADR-28 come from the owner's Settings tree and sound picker request
([CONTRACTS.md §15](CONTRACTS.md#15-settings-as-a-tree-and-choosing-your-click-sounds-owner-request-2026-11-16)); the
sound choices in ADR-28 were made by the owner. ADR-29 to ADR-31 come from the owner's clip performance request
([CONTRACTS.md §16](CONTRACTS.md#16-clip-performance-stats-refresh-and-weekly-best-owner-request-2026-11-16)): the
owner asked for "every 15 minutes or 30 minutes, or whatever the lowest limit is", for a refresh button, and to pick
the best clips each week; the exact intervals and mechanisms were decided by the build from the platforms' published
limits. ADR-32 comes from the owner's skills request
([CONTRACTS.md §18](CONTRACTS.md#18-skills-full-create-read-update-delete-every-ai-call-uses-every-skill-owner-request-2026-11-16)),
where the owner asked for skills to be created, read, changed and deleted in Settings and for "the whole AI system" to
use all of them "no matter what", and ADR-33 to ADR-37 come from the owner's posting setup request
([CONTRACTS.md §17](CONTRACTS.md#17-posting-setup-a-setup-list-per-platform-real-connect-real-posting-owner-request-2026-11-16)),
where the owner asked for one setup per platform that "an 8-year-old should be able to do", with no code, up to date
with what each platform requires today; how the skills rule is enforced and the posting mechanisms were decided by the
build, the latter from the platforms' docs as of 2026-11-16. ADR-38 and ADR-39 come from the owner's request for an in-app help assistant
([CONTRACTS.md §19](CONTRACTS.md#19-ask-clip-factory-grounded-in-app-help-assistant-owner-request-2026-11-16)), built on
the in-app assistant pattern the owner supplied; the owner asked that every AI call use the skills. ADR-41 comes
from the owner's "learn from its own results" request
([CONTRACTS.md §16.12](CONTRACTS.md#1612-learn-from-results-creator-lessons-from-day-7-numbers-owner-request-2026-11-18)),
whose plan the owner approved on 2026-11-18; the statistics and the lesson life were decided by the build. ADR-42
comes from the owner's request to pick the AI model for clip jobs in Settings
([CONTRACTS.md §23](CONTRACTS.md#23-ai-model-choice-for-clip-jobs-owner-request-2026-11-18)); the list of five was the
owner's, the fallback and the IAM shape were decided by the build. ADR-70 to ADR-80 come from the owner's Clips Funded requests
([CONTRACTS.md §45](CONTRACTS.md#45-clips-funded-a-second-separate-workspace-owner-request-2026-11-21)), whose spec the
owner wrote; the mechanisms were decided by the build. ADR-82 comes from the owner's choice of option A for "Reached
your bank" on 2026-11-22 ([CONTRACTS.md §40.5](CONTRACTS.md#405-your-bank-what-really-reached-it-read-through-enable-banking-owners-choice-a-2026-11-22));
the choice of bank source was the owner's, the mechanisms were decided by the build. ADR-85 records the owner's
choice of the name Clips Funded on 2026-11-23. ADR-86 comes from the owner's
request to remove the "Post it yourself" pop-up because his Mac's automation covers it
([CONTRACTS.md §42.1](CONTRACTS.md#421-what-the-owner-sees), [§47.4](CONTRACTS.md#474-what-the-owner-sees-web)); the
removal was his, the row states and the `now` key were decided by the build. ADR-87 comes from the owner's logic of
light request on 2026-11-23 ([CONTRACTS.md §22.7](CONTRACTS.md#227-the-logic-of-light-owner-request-2026-11-23-adr-87));
the rule (the top layer brighter, a colourless glass Reload) was his, the steps and the green that pays for them were
decided by the build.

---

## ADR-01 Region: eu-north-1 (Stockholm)

- **Context.** The owner is in Europe and already runs production work in `eu-north-1`. Bedrock, AgentCore Runtime,
  Transcribe, Cognito, Lambda (arm64), DynamoDB, SQS and EventBridge Scheduler are all available there.
- **Decision.** Every regional resource lives in `eu-north-1` (Terraform variable `region`, GitHub variable `CF_REGION`).
  CloudFront is global.
- **Alternatives.** `us-east-1` (most features first, but further from the owner and from the existing state bucket);
  `eu-central-1` (fine, but no reason to split from the owner's other work).
- **Consequences.** Model calls may be served from another region through the global profile (ADR-02). Data at rest stays in Stockholm.
- **Re-checked for the serverless expansion (unchanged).** Everything the expansion adds is available in
  `eu-north-1`: Lambda durable functions (since 18 December 2025, `python3.13`), S3 Vectors, Titan Text Embeddings V2
  (in-Region), API Gateway WebSocket and REST APIs, AgentCore Runtime and batch Transcribe. SQS and EventBridge
  Scheduler are no longer used (ADR-22). Claude Fable 5.1 is reachable from here only through the global profile, which
  also needs the account's `aws_review` data-retention opt-in ([DEPLOYMENT.md](DEPLOYMENT.md#4-bedrock-model-access-and-data-retention)).

## ADR-02 Claude Fable 5.1 through the global cross-region inference profile

- **Context.** The owner asked for Claude Fable 5.1. In-region capacity for a new model can be limited.
- **Decision.** Call `global.anthropic.claude-fable-5-1` (model `anthropic.claude-fable-5-1`) for the agent, vision,
  structured outputs and learnings. The id lives only in `config/models.json`; Terraform and the agent image read it from there.
- **Alternatives.** The in-region model id (lower throughput, more throttling); an EU geographic profile (fewer
  routing options, no benefit for this data, which is the owner's own public video).
- **Consequences.** Requests can be processed in any commercial region. IAM grants the profile and the underlying
  model in every region it may route to. Changing model is a one-line change in `config/models.json`.

## ADR-03 Amazon Bedrock AgentCore Runtime + Claude Agent SDK for the agent

- **Context.** A job runs 20–60 minutes, uses ffmpeg and yt-dlp, needs a writable disk and loads skills. Lambda stops
  at 15 minutes.
- **Decision.** One AgentCore Runtime (`cf_prod_clip_agent`), an ARM64 container that answers `/ping` and
  `/invocations`. Each job gets its own session (`cfjob-<jobId>-<random>`). Inside it the Claude Agent SDK runs with
  `CLAUDE_CODE_USE_BEDROCK=1`, so skills in `.claude/skills/` load natively. The container reports `HealthyBusy` while
  a job runs so AgentCore keeps the session alive.
- **Alternatives.** Step Functions + Lambda (15-minute limit per step and no shared disk for ffmpeg); ECS Fargate
  (works, but means managing tasks, networking and scaling ourselves); AWS Batch (same).
- **Consequences.** Serverless and pay-per-use. A session ends after its idle or maximum lifetime; very long sources
  are capped by `maxSourceHours`. The API only starts and cancels; the agent owns the job's progress.

## ADR-04 Amazon Transcribe instead of local Whisper

- **Context.** The local app used Whisper on the Mac. In the cloud, Whisper would need a large CPU container or a GPU.
- **Decision.** Amazon Transcribe batch jobs with word timestamps and automatic language detection, reading
  `audio.m4a` from the media bucket and writing `transcript.json` back.
- **Alternatives.** Whisper in the agent container (slow on CPU, a heavy image); a SageMaker endpoint (always-on cost).
- **Consequences.** About $0.006 per minute of audio ($0.0001 per second in the AWS price list for eu-north-1, checked
  2026-11-17; the $0.024 this record carried before was a stale figure). No model to maintain. Transcription runs while the agent waits,
  so long streams finish faster than on a laptop.

## ADR-05 One DynamoDB table (single-table design)

- **Context.** One owner, a handful of entity types (settings, jobs, clips, skills, posts, learnings), simple access paths.
- **Decision.** Table `cf-prod-data` with `pk = USER#<sub>`, typed sort keys, one GSI (`gsi1`) for clips by job and
  posts by clip, a TTL attribute, on-demand capacity and point-in-time recovery.
- **Alternatives.** One table per entity (more IAM, more Terraform, no benefit); Aurora Serverless (minimum cost, a
  VPC, migrations).
- **Consequences.** Every query is a key lookup or a range on one partition. Adding a second user later needs no change.
- **Extended by the serverless expansion.** WebSocket connections (`CONN#`) and webhook events (`HOOK#`) live in the
  same table with a TTL, and the table's stream (`NEW_AND_OLD_IMAGES`) feeds the live updates (ADR-23). A stream filter
  on the sort-key prefix keeps connection, hook, settings and skill changes away from the broadcaster.

## ADR-06 Polling instead of WebSockets

**Replaced by [ADR-23](#adr-23-live-updates-over-a-websocket-api-polling-only-as-the-fallback).** Polling remains only as the fallback.

- **Context.** The app shows job progress and new clips. Updates happen every few seconds at most.
- **Decision.** The web app polls `GET /v1/jobs/{jobId}` every few seconds while a job is open and running, and the
  list screens refresh on focus. Polling stops when the tab is hidden.
- **Alternatives.** API Gateway WebSocket API + a broadcaster Lambda + a connections table; AppSync subscriptions.
- **Consequences.** Fewer moving parts and nothing to keep connected on a phone. Progress can lag a few seconds,
  which is fine for jobs that take many minutes.

## ADR-07 The app's own sign-in screen with Amplify (SRP), no hosted UI

- **Context.** The owner wants a cohesive, glassy experience everywhere, including sign-in.
- **Decision.** A Cognito user pool with a public app client that allows only `ALLOW_USER_SRP_AUTH`. The web app uses
  AWS Amplify v6 (`signIn`, `confirmSignIn` for the first new password, `fetchAuthSession`, `signOut`) on its own screen.
  Sign-up is off; Terraform creates the one owner.
- **Alternatives.** Cognito hosted UI / managed login (a redirect to a page we cannot fully style); a custom auth Lambda.
- **Consequences.** The password never leaves the browser in clear text (SRP). No redirect URLs to manage.

## ADR-08 Token lifetimes: 15 minutes, 30 days, rotating refresh tokens

- **Context.** "The access token is refreshed every 15 minutes, but the refresh token should be refreshed every month
  ... I should be able to do it just once a month, unless I use the application actively."
- **Decision.** Access and ID tokens 15 minutes, refresh token 30 days, refresh-token rotation on (every refresh
  returns a new 30-day refresh token), 10-second grace period, revocation on.
- **Consequences.** An active owner never signs in again; after a month away, one sign-in. Details in [SECURITY.md](SECURITY.md).

## ADR-09 Repository layout keeps the GitHub Pages legal site at the root

- **Context.** `Lamo2real/clip-factory-legal` already serves `index.html`, `privacy.html` and `terms.html` from its root
  through GitHub Pages, and platform developer apps link to those URLs.
- **Decision.** The legal files stay at the root, untouched. The app lives in `web/`, `api/`, `agent/`, `infra/`,
  with `README.md` at the root.
- **Alternatives.** A new repository (the owner asked to use this one); moving Pages to `docs/` (would break the
  published URLs and collide with our documentation folder).
- **Consequences.** Pages keeps working. Changes to the legal pages or documentation do not need an AWS deploy.

## ADR-10 Feature branches, automatic merge after green CI, branches deleted

- **Context.** "Create them in separate feature branches, but when you merge them, which you're going to do
  automatically without my approval ... delete the feature branches afterwards."
- **Decision.** Every change goes through a `feat/`, `fix/`, `docs/` or `chore/` branch and a pull request, which merges
  (squash) automatically when CI is green. The branch is deleted after the merge. `main` deploys. See [GIT_WORKFLOW.md](GIT_WORKFLOW.md).
- **Consequences.** No human gate before production; CI is the gate, so it must stay strict.

## ADR-11 Installable PWA for phone and desktop

- **Context.** "Mobile supported ... browser supported, and also I should be able to download it to my desktop."
- **Decision.** One React app that is also a Progressive Web App (manifest, service worker, icons). It installs on
  iPhone and Android home screens and from Chrome, Edge and Safari on desktop.
- **Alternatives.** Electron or Tauri desktop app plus native phone apps (three builds, signing, stores).
- **Consequences.** One codebase, instant updates on every deploy. The service worker never caches API responses or `config.json`.
- **Amended by [ADR-18](#adr-18-a-thin-tauri-desktop-wrapper-not-electron).** The PWA stays the app everywhere; Mac
  and Windows now also get a downloadable desktop window around it.

## ADR-12 Publishing through SQS, the 48-hour check through EventBridge Scheduler

**Replaced by [ADR-22](#adr-22-lambda-durable-functions-for-the-job-and-clip-workflows).** The queue, dead-letter queue,
publisher, scheduler and perf-check are removed.

- **Context.** Confirm should return at once; uploads to platforms are slow and fail sometimes; each post needs a check
  exactly 48 hours after it goes live.
- **Decision.** Confirm writes the posts and sends one message to SQS `cf-prod-publish`; the publisher Lambda (batch 1)
  posts and then creates a one-time EventBridge Scheduler schedule `perf-<postId>` at posted time + 48 h, which invokes
  the perf-check Lambda. Failed messages land in a dead-letter queue.
- **Alternatives.** A cron that scans for due posts (scans, and up to one interval late); Step Functions with a wait
  state (pays for nothing useful here).
- **Consequences.** Exact timing, retries for free, and nothing runs when nothing is due.

## ADR-13 Download audio first, then only the clip sections

- **Context.** Streams can be 10 hours long; downloading full video in the cloud is slow and costly.
- **Decision.** For links, the agent downloads audio only, finds the moments, then downloads just the few seconds of
  video per clip (yt-dlp section download). Uploaded files are already in S3 and are read directly.
- **Consequences.** Jobs are faster and cheaper. The source is capped at `maxSourceHours` (default 6).
- **Amended by [ADR-40](#adr-40-watch-the-whole-video-before-picking) (2026-11-17).** The audio-only half no longer
  holds: after the audio, the agent also downloads a small copy of the whole picture (up to 480p, no sound) so the
  moments can be picked with the picture. The clip sections are still downloaded on their own, at full quality.
- **Amended by [ADR-52](#adr-52-youtube-from-the-cloud-po-tokens-one-extraction-per-cut-a-full-download-only-as-fallback-a-file-upload-always-one-tap-away)
  (2026-11-19).** For YouTube the sections share one saved extraction, and when they keep failing the whole video is
  downloaded once (up to 1080p, within the disk budget) and cut locally.

## ADR-14 Sounds with the Web Audio API, on `click` only

- **Context.** Two sounds (tap and deny) and none when scrolling on a phone.
- **Decision.** Sounds are synthesised with Web Audio (no audio files) and triggered only from `click` events,
  which browsers never fire for scrolls or swipes. Disabled controls are wrapped so their click plays "deny".
- **Consequences.** No sound on scroll by construction; no extra downloads; one switch in Settings turns them off.
- **Amended by [ADR-28](#adr-28-owner-chosen-default-sounds-from-a-3030-catalog-kept-as-data).** The rules above
  stand; which two sounds play is now the owner's choice from a catalog.

## ADR-15 Uploads go straight to S3 with presigned URLs

- **Context.** Source videos can be gigabytes; API Gateway payloads are limited to 10 MB.
- **Decision.** The API returns a presigned PUT (1 hour) and the browser uploads directly to the media bucket. The
  same pattern serves skills and `cookies.txt`. Clips play from presigned GET URLs.
- **Consequences.** No large payload passes through Lambda. The media bucket stays private.

## ADR-16 CloudFront default domain for now

- **Context.** No domain was mentioned.
- **Decision.** The app is served at the distribution's `*.cloudfront.net` address (output `app_url`).
- **Consequences.** HTTPS for free; a custom domain is a roadmap item.

## ADR-17 A watchdog Lambda instead of an orchestrator

**Replaced by [ADR-22](#adr-22-lambda-durable-functions-for-the-job-and-clip-workflows).** The watchdog and its
10-minute rule are removed; the job flow's callback heartbeat timeout does the job.

- **Context.** If the agent container dies, nothing else would mark the job as failed.
- **Decision.** The agent writes `heartbeatAt` at least every 60 seconds. An EventBridge rule runs `cf-prod-watchdog`
  every 10 minutes; any running job with a heartbeat older than 15 minutes is marked failed with a Retry hint.
- **Alternatives.** Step Functions around the agent (adds a second state machine for one long step).
- **Consequences.** A stuck job is visible within about 25 minutes and the owner can retry it with one tap.

## ADR-18 A thin Tauri desktop wrapper, not Electron

- **Context.** After the first build the owner asked for a real download: "if it's a Mac, then it should be a DMG
  file ... if it's on Windows operating system, then it should be an exe file". A PWA installs from the browser but
  produces no file to download. The web app must stay the single source of the screens and update the moment it deploys.
- **Decision.** A Tauri v2 app in `desktop/` that opens `app_url` in the operating system's own web view (WebKit on
  macOS, WebView2 on Windows). It bundles no screens; it adds the window title, icon, minimum size, remembered
  position, outside links in the normal browser, and the markers (`ClipFactoryDesktop` in the user agent,
  `window.__CF_DESKTOP__`) that hide Get the app inside it. GitHub's macOS and Windows runners build a universal `.dmg`
  and an NSIS `.exe` in `deploy.yml`.
- **Alternatives.** Electron (ships a whole Chromium: about 100 MB per download against about 10 MB, more memory, and
  a Chromium to keep patched; nothing in this app needs Node in the desktop); a native Swift/WinUI app (two codebases);
  only the PWA (no `.dmg`/`.exe`, which the owner explicitly asked for).
- **Consequences.** Small downloads, nothing extra to keep in step with the web app. The web view differs per system
  (Safari's engine on Mac, Edge's on Windows), so the web app must keep working in both, which it already must for
  browsers. Rust and the Tauri CLI are needed only on the CI runners.

## ADR-19 Unsigned desktop builds for now

- **Context.** Signing needs an Apple Developer Program membership (yearly fee, plus notarization) and a Windows
  code-signing certificate or Azure Trusted Signing account. The owner has neither yet, and the app has one user.
- **Decision.** Ship the `.dmg` and `.exe` unsigned. The Get the app card shows a one-line first-open hint (Mac:
  right-click → Open, or Open Anyway in Privacy & Security on macOS 15 and later; Windows: More info → Run anyway).
- **Alternatives.** Sign now (cost and setup before anyone needs it); offer only the PWA on desktop (the owner asked for
  files).
- **Consequences.** One extra click the first time on each computer. Some company-managed computers block unsigned apps
  outright; the browser install remains on the same card. Signing and notarization are a [roadmap](ROADMAP.md#later)
  item and need only secrets in GitHub and a few lines in the `desktop` job.

## ADR-20 Update labels from "Area:" commit lines, then a folder map

- **Context.** The update bar should name what changed in a word or three: "'settings profile picture' or just
  'profile picture'. That's it." Labels must cost nothing to write and never be a sentence.
- **Decision.** `scripts/release-areas.sh` reads `Area: <label>` lines in the commits since the deployed version. If
  there are none, it maps the changed files through `web/areas.json` (longest prefix wins). If that finds nothing, the
  label is "Improvements"; the first deploy says "First release". At most three labels, 1–3 words each.
- **Alternatives.** Hand-written release notes (forgotten, too long); asking Claude to summarise the diff at deploy
  time (needs a model call in CI, can be wordy or wrong, and costs on every deploy); conventional-commit scopes
  (`feat(settings):` are developer words, not what the owner sees on screen).
- **Consequences.** Whoever commits (a person or an agent) decides the words; the folder map keeps labels sensible when
  they forget. Because pull requests are squash-merged, the `Area:` lines must reach the squashed commit
  ([GIT_WORKFLOW.md](GIT_WORKFLOW.md#area-lines-what-the-update-bar-says)).

## ADR-21 iPhone and iPad get Add to Home Screen steps, not a download

- **Context.** "If it's on the iPhone, I'm not sure." iOS installs apps only from the App Store, from TestFlight, or,
  in the EU, from approved alternative marketplaces and Web Distribution, all of which need an Apple Developer
  Program membership, Apple's review or notarization, and a native app.
- **Decision.** On iPhone and iPad, Get the app shows three picture steps to add the PWA to the Home Screen (Share →
  Add to Home Screen → Add), with the real Share icon drawn inline. In other iOS browsers it first says "Open this
  page in Safari first".
- **Alternatives.** An App Store app wrapping the site (Apple rejects thin web wrappers, and it needs the membership and
  review); TestFlight (builds expire after 90 days).
- **Consequences.** No file and no store; the installed PWA runs full-screen and gets the same update bar. Push
  notifications for the PWA remain possible later (iOS 16.4+ supports Web Push for Home Screen apps).

## ADR-22 Lambda durable functions for the job and clip workflows

- **Context.** Two long-running workflows had grown out of loose parts. A job needed a watchdog Lambda on a 10-minute
  rule to notice a dead agent. A kept clip went through an SQS queue and dead-letter queue, a publisher Lambda, a
  one-time EventBridge Scheduler schedule per post and a perf-check Lambda 48 hours later. Each hand-off was another
  resource, role and failure mode. The owner asked for "Lambda, and durable functions in Lambda". Lambda durable
  functions became generally available on 2 December 2025 and reached `eu-north-1` on 18 December 2025 (`python3.13`).
- **Decision.** Two durable functions written in Python with `aws-durable-execution-sdk-python`, both invoked
  asynchronously on their `live` alias with a deterministic `DurableExecutionName`:
  - `cf-prod-job-flow` (`job-{jobId}-{run}`): creates a callback, starts the agent (step `start-agent`), waits for the
    agent's success or failure with an 8-hour timeout and a 15-minute heartbeat timeout, then `finish` or `fail` +
    `stop-session`. A missed heartbeat replaces the watchdog.
  - `cf-prod-clip-flow` (`clip-{clipId}-{run}`): `ensure-posts`, `publish-{platform}` (3 attempts with backoff),
    `settle-clip`, `wait-48h`, `metrics`, `distil`, `upsert-vector`.
  Execution timeouts 30 600 s and 259 200 s, retention 14 days, `publish = true`, alias `live`, alarms on
  `DurableExecutionFailed` and `DurableExecutionTimedOut`.
- **Alternatives.**
  - *Keep SQS + Scheduler + watchdog* (ADR-12, ADR-17): works, but six resources and three roles for two workflows,
    and stuck jobs were found by scanning, up to 25 minutes late.
  - *AWS Step Functions*: a mature fit with task tokens and wait states, but the workflow would live in Amazon States
    Language rather than Python next to the code it calls, every state transition is billed, and tests need a second
    toolchain. The owner asked for Python and for durable functions.
  - *A long Lambda polling the agent*: 15-minute limit, pays for waiting.
- **Consequences.** The workflow reads top to bottom as Python and is unit-tested with a fake durable context. Waiting
  (for the agent, for 48 hours) costs nothing. Retries and checkpoints come from the SDK, so steps must be idempotent
  (they are at-least-once): post creation is guarded by `postsCreated`, post updates by `status = queued`, and
  publishing uses `postId` as the idempotency key. Duplicate starts are harmless because the execution name and
  payload are deterministic. Durable functions support no Lambda destinations, and durable settings can only be set
  when a function is created. Running executions stay pinned to the version they started on, so deploys never change
  a flow in flight; old versions are kept. The agent role needs the three `lambda:SendDurableExecutionCallback*`
  permissions on `function:cf-prod-job-flow:*`.

## ADR-23 Live updates over a WebSocket API, polling only as the fallback

- **Context.** With polling (ADR-06) progress lagged by several seconds, and every open screen polled even when nothing
  changed. The owner asked for "API gateway, WebSockets". Everything the app shows (jobs, clips, posts, learnings)
  is written to one DynamoDB table.
- **Decision.** An API Gateway WebSocket API `cf-prod-ws` (stage `live`). The Cognito access token goes in the
  `$connect` query string (browsers cannot set headers on a WebSocket) and is checked by a Lambda REQUEST authorizer
  using only the Python standard library (RS256 against the pool's JWKS, issuer, `token_use`, `client_id`, expiry).
  Connections are items in the main table with a 2-hour TTL. The table's stream, filtered to `JOB#`, `CLIP#`, `POST#`
  and `LEARNING#` sort keys, triggers `cf-prod-broadcast`, which sends each change, in the same public shape as the HTTP
  API, to the owner's connections. The web app keeps one shared connection, reconnects with backoff, pings every 5
  minutes and reconnects before the 2-hour cap. Polling runs only while disconnected (and every 30 s while live).
- **Alternatives.** *Keep polling* (simplest, but laggy and chatty). *AWS AppSync Events* (managed pub/sub, but a
  second API style and auth setup for one feature). *AWS IoT Core MQTT over WebSockets* (powerful, but Cognito identity
  pools and IoT policies for one owner). *Server-sent events* (need a long-lived HTTP response, which API Gateway and
  Lambda do not hold open).
- **Consequences.** Changes appear within about a second. Writers (agent, API, flows) need no change: anything they
  write is broadcast. The token is in a URL, so access logs use a fixed field list without the query, data tracing is
  off and no Lambda logs it. API Gateway does not cache WebSocket authorizer results, so the authorizer caches the JWKS
  and valid tokens per container. A dropped socket is never an error for the owner: the app falls back to polling.

## ADR-24 A separate REST API for public platform webhooks

- **Context.** Phase 2 needs public endpoints that YouTube, Meta, TikTok and X can call: webhook verification, webhook
  events and OAuth callbacks. They cannot carry the owner's Cognito token. The owner asked for "HTTP, REST API on those
  API gateways".
- **Decision.** A Regional API Gateway REST API `cf-prod-hooks` (stage `v1`) with `/hooks/{platform}` (GET, POST) and
  `/oauth/{platform}/callback` (GET), no authorization, a required `platform` path parameter, per-method throttling
  (10 requests a second, burst 20), a usage plan as a ceiling, X-Ray, and access logs without the query string. One
  Lambda, `cf-prod-hooks`, answers challenges (the Meta verify token is an SSM SecureString generated as a write-only
  value), stores events as `HOOK#` items with a 14-day TTL, and redirects OAuth callbacks to Settings until phase 2.
- **Alternatives.** *More routes on the HTTP API* (cheaper per request, but it would mix unauthenticated public routes
  into the JWT-protected app API, and HTTP APIs have no usage plans, request validators or per-method throttling).
  *Lambda function URLs* (no throttling or validation in front of the code).
- **Consequences.** The app API stays JWT-only; the public surface is small, throttled and separately logged and
  alarmed (`cf-prod-hooks-5xx`). REST API logging needs the account-level API Gateway CloudWatch role, which Terraform
  manages behind `manage_api_gateway_account` ([DEPLOYMENT.md](DEPLOYMENT.md#5-api-gateway-logging-role-one-per-account-and-region)).
  CreateDeployment is limited to one call every 5 seconds per account, so the WebSocket module deploys after the REST
  module. Signature checks are a stub (`unverified`) until the platforms' app secrets exist in phase 2.

## ADR-25 S3 Vectors for the learning memory, OpenSearch not deployed

- **Context.** Learnings (one sentence each) say what works in general. The agent and the owner also benefit from
  seeing specific past clips that resemble the current one, with their real numbers. That needs vector search over a
  few hundred to a few thousand clips for one owner, with filters by owner and status. The owner listed "OpenSearch if
  we're using that, S3 vectors".
- **Decision.** One S3 Vectors bucket `cf-prod-vectors-<accountId>` and index `clips` (float32, 1024 dimensions,
  cosine; `hook`, `title`, `summary`, `performance` non-filterable). Embeddings from Amazon Titan Text Embeddings V2,
  which runs in `eu-north-1` itself. The agent writes vectors at finalize and reads the top 8 `performed` clips before
  moment selection ("What worked before"); the clip flow marks a vector `performed` with its numbers after the 48-hour
  check; the API serves "Like clips that did well" and deletes a vector on Throw away. OpenSearch Serverless is **not
  deployed**; the diagram shows it dashed as an option.
- **Alternatives.** *Amazon OpenSearch Serverless*: full keyword, hybrid and vector search, but a collection bills a
  standing minimum of OCUs (with or without redundancy) even when idle, far more than this app's whole bill. Exporting
  S3 Vectors into OpenSearch Serverless through OpenSearch Ingestion is still a preview feature. *Bedrock Knowledge
  Bases* (built for documents and chunking, not for one record per clip with custom metadata). *Vectors in DynamoDB
  with brute-force search in Lambda* (fine at this size, but code to maintain and slower as clips grow). *Nova
  Multimodal Embeddings* (not offered in `eu-north-1`).
- **Consequences.** Pay per request and per stored vector, nothing standing. Every index argument forces replacement,
  so the dimension, metric and non-filterable keys are frozen; a change means a new index and a backfill. Queries with a
  filter or metadata also need `s3vectors:GetVectors`. Vector errors never break a job or a route; the feature simply
  hides. If keyword or hybrid search is ever needed, OpenSearch Serverless can be added next to it.

## ADR-26 Python for every backend, Terraform for every resource, serverless only

- **Context.** The owner: "I guess you are using Python for backend, and you are using Terraform for the infrastructure
  as code language ... the entire infrastructure should be serverless."
- **Decision.** All backend code is Python 3.13: the Lambdas in `api/` (standard library plus vendored `boto3` and
  `aws-durable-execution-sdk-python`, one zip) and the agent in `agent/`. Every AWS resource is Terraform in `infra/`
  (AWS provider `>= 6.68, < 7`), including the optional bootstrap of the deploy role. Only managed, pay-per-use
  services: CloudFront, S3, S3 Vectors, DynamoDB, API Gateway (HTTP, WebSocket, REST), Lambda (plain and durable),
  AgentCore Runtime, Bedrock, Transcribe, Cognito, SSM, CloudWatch, SNS, ECR. No EC2, no ECS, no VPC. The web app and
  the desktop wrapper are front-end code (TypeScript, Rust), not backend.
- **Alternatives.** CloudFormation, CDK or SAM (the owner chose Terraform); TypeScript Lambdas (the owner chose Python).
- **Consequences.** One language for the backend and its tests (pytest, ruff, mypy), one tool for infrastructure and
  its tests (`terraform test` with mock providers). Durable functions run on `python3.13`, which the Lambda runtime
  supports.

## ADR-27 Settings as a navigable tree with real routes

- **Context.** Settings grew one flat page at a time: clip range, skills, cookies, accounts, platforms, sound, motion,
  background, Get the app, updates, sign out, and now 60 sounds. The owner asked for it to be organised "like a
  folder structure": a field (all of Settings), trees, branches, apples (the settings) and leaves (their help), "so
  that it is all organized". It must stay kid-proof (UX-13).
- **Decision.** Settings is a fixed tree of four trees and eleven branches
  ([CONTRACTS.md §15.1](CONTRACTS.md#15-settings-as-a-tree-and-choosing-your-click-sounds-owner-request-2026-11-16)),
  described once as data in the web app (each node: id, name, icon, one line, its apples and leaves, extra search
  words) and drawn from that data by the field page, the tree and branch pages, the breadcrumb, the folder panel and
  search. Every tree and branch is a **real route** (`/settings/{tree}/{branch}`), not a tab, an accordion or a hash.
  Below 1024 px you drill down one level at a time with a breadcrumb and a Back button; from 1024 px a folder panel
  shows the whole tree beside the content. Old addresses redirect.
- **Alternatives.** *One long page with headings and anchors* (the old way: hard to scan, search scrolls a long page,
  and a 60-card picker would bury everything below it). *Tabs* (four tabs fit, but branches inside tabs need a second
  tab row; no deep links without extra work). *Accordions on one page* (state lives in the page, not the address;
  Back does not close them; deep levels are fiddly on a phone). *A modal or a sheet* (no address, nothing to bookmark).
- **Consequences.** Links, reloads, bookmarks, browser Back and the OAuth return (`/settings?account=…`) all land on
  the right place, and Playwright can open any branch directly. Adding a setting means adding an apple to the data
  under the right branch; the rule "never loose on the field or a tree page" keeps the tree tidy. Search, the panel
  and the breadcrumb cannot drift apart because they read the same data. The cost is a few more routes and a redirect
  table for the old anchors, which must stay.

## ADR-28 Owner-chosen default sounds from a 30+30 catalog kept as data

- **Context.** The first build had two fixed synthesised sounds (tap and deny, ADR-14). The owner tried a picker page
  with 30 click sounds and 30 error sounds, liked its look and feel, asked for it inside Settings so anyone using the
  app can pick, and chose "Tap sound: 6 Water drop. Error sound: 5 Nope nope nope."
- **Decision.** The 60 sounds live as data in `web/src/lib/soundCatalog.ts` (`{ id, name, feel, voices }`; tone voices
  `[wave, startHz, endHz, at, length, peak, lowpassHz]`, noise voices `["noise", filterType, filterHz, at, length,
  peak]`), played by one Web Audio player. The picks are two account settings, `clickSound` and `errorSound` (whole
  numbers 1–30), validated by `PUT /v1/settings`, defaulting to the owner's choices **6 "Water drop"** and **5 "Nope
  nope nope"** for everyone, including settings stored before the fields existed. Ids are frozen: a sound can be
  retuned but never renumbered or removed. The Sounds branch is the owner's picker page, restyled in the app's glass.
  With Sounds off, previews stay silent.
- **Alternatives.** *Audio files* (60 downloads to cache, a heavier app, and nothing to retune without new files).
  *Sounds as code, one function each* (60 functions that are hard to review and easy to break; data is a table anyone
  can read and test). *Keep the picks on the device* (the owner wants Settings to follow them across devices, like the
  Sound switch). *Store the sound's name instead of its number* (names may be reworded; numbers are what the owner
  sees and said). *Let previews play even with Sounds off* (a surprise noise breaks the "no surprise" kid-proof rule).
- **Consequences.** No new downloads; the catalog can be unit-tested (60 entries, ids 1–30 per group, every voice
  well formed, peaks at most 0.5, every sound under half a second). The first build's sounds stay as click 1 "Glass
  tick" and error 1 "Double thud", so nothing is lost. Removing a sound later would need a mapping for saved picks,
  which the frozen-ids rule avoids.

## ADR-29 Stats refresh intervals per platform

- **Context.** The owner wants each clip's numbers per platform, refreshed "every 15 minutes or 30 minutes. Or
  whatever the lowest limit is for each API", plus a Refresh button. The five APIs limit and bill very differently,
  and their numbers settle at different speeds (checked against each platform's documentation, November 2026):

  | Platform | Read used | Limit or cost | How fresh the numbers are |
  |---|---|---|---|
  | YouTube | `videos.list?part=statistics` (up to 50 ids, **1 quota unit a call**); YouTube Analytics `reports` for watch time, engaged views, shares | 10,000 units a day per project, reset at midnight Pacific; uploads need units too | `viewCount` is near real time but cached (minutes behind Studio); Shorts count every play and replay since 31 March 2025; Analytics lags **48–72 hours** |
  | TikTok | `POST /v2/video/query/` (up to 20 ids) | **600 requests a minute** per endpoint, sliding window; `429 rate_limit_exceeded` | Live counts; only views, likes, comments, shares. Unaudited apps post privately and get **no** numbers |
  | Instagram | media insights via field expansion on `/{ig-user-id}/media` (50 reels a request) | Business Use Case: **4,800 × the account's impressions** per 24 h; error `80002`; retries extend the block | Meta: data "can be delayed up to 48 hours"; `views`, `reach` and skip rate are estimates or "in development" |
  | Facebook | `video_insights` (lifetime only), one Reel a request (Graph v26.0 removed the `?ids=` batch read; each id counted against the budget anyway) | Pages BUC: **4,800 × engaged users** per 24 h; error `80001` | Up to 48 hours to settle; impressions and unique-views metrics retire with v26.0 |
  | X | `GET /2/tweets?ids=` (up to 100) with public, non-public and media metrics | 3,500 requests / 15 min per app; **pay per use**, about $0.005 per post read, the same post again on the same UTC day free | Live; non-public metrics only for posts under 30 days old |

- **Decision.** A **safe floor per platform**, not the hard limit, kept in one file, `config/platforms.json`, which
  Terraform and the code both read:
  - **15 minutes** for YouTube, TikTok and X, **30 minutes** for Instagram and Facebook, for the first 48 hours; then
    30 / 60 minutes up to 7 days and 2 h / 6 h up to 30 days; then one final reading and the post leaves the queue.
  - YouTube Analytics at most every **6 hours**: it only moves once a day.
  - **Budgets below the limits**: YouTube stops at 7,000 units a day (3,000 kept for uploads); TikTok uses at most 300
    of 600 requests a minute; Meta stops at 75 % of any `X-Business-Use-Case-Usage` counter and never retries a
    throttle; X uses at most 1,000 of 3,500 requests per 15 minutes and stops at an estimated **$10 a month**.
  - **Refresh numbers** goes through the same budgets with a per-post cooldown: 5 minutes for YouTube, TikTok and X,
    30 minutes for Instagram and Facebook. It never bypasses a limit; when it must wait, it says until when.
  - Largest batch per request everywhere (50, 20, 50, 50, 100 ids), so cost grows with the number of batches, not posts.
- **Why these numbers.** At 15 minutes, 50 YouTube posts cost 96 units a day: under 1 % of the quota, so the floor is set
  by how often the number really changes, not by the quota. TikTok's 600 a minute is never close. Instagram and
  Facebook budgets scale with the account's own reach, so a new account has a small one, and their numbers settle over
  two days; reading every 15 minutes would spend budget on numbers that have not moved yet. X is the only one that
  costs money, and its 24-hour de-duplication means 15 minutes costs the same as once a day (about $0.15 per post over
  30 days), so freshness is free there until the monthly cap. Slowing down with age matches how clips behave: most
  views come in the first two days.
- **Alternatives.** *The hard limits* (YouTube could poll every few seconds by quota alone; Meta's limit depends on
  reach and can shrink overnight; going up to the edge leaves nothing for uploads and the button). *One interval for
  all* (30 minutes everywhere wastes YouTube's and TikTok's freshness; 15 everywhere spends Meta budget on unsettled
  numbers). *Webhooks instead of polling* (none of the five platforms pushes view counts to a webhook). *Polling forever* (X's private numbers end at 30 days, and old clips barely move; the final
  snapshot keeps the totals).
- **Consequences.** Numbers on the page are at most 15–30 minutes old in the first two days and say how old they are.
  Changing an interval, a batch size, a budget or the Graph API version is a one-line change in `config/platforms.json`
  and a push. The X cap needs the owner's credits (DEPLOYMENT.md, "X API credits for clip numbers"). TikTok numbers
  wait for TikTok's app audit.

## ADR-30 One EventBridge rule and a due-queue for stats polling

- **Context.** Every posted post must be read on its own schedule (ADR-29) for 30 days, while the Refresh button can
  read any of them at once. §14 removed the watchdog's EventBridge rule and the per-post EventBridge Scheduler
  schedules in favour of durable waits (ADR-22). The clip flow's durable execution lasts at most 3 days.
- **Decision.** One EventBridge rule, `cf-prod-stats`, `rate(15 minutes)` (the smallest `minIntervalMinutes`, read from
  `config/platforms.json` by Terraform), targets a plain Lambda `cf-prod-stats`. The **due-queue** is a sparse DynamoDB
  index: a post carries `gsi2pk = "STATS"`, `gsi2sk = "{statsDueAt}#{postId}"` only while it is inside its 30-day
  window, so each tick is one Query for `gsi2sk <= now`. Each platform's limits are one `RATE#{platform}` item reserved
  with a conditional write before every request. The tick stops starting requests after 240 s; the rest stay due. The
  Refresh button claims the posts with a conditional write and invokes the same Lambda asynchronously (`InvocationType
  Event`, no retries). The clip flow's 48-hour `metrics` step calls the same `refresh_posts`.
- **Alternatives.** *A durable function per post with `wait` between reads* (about 700 waits per post over 30 days,
  longer than the 3-day clip flow; a manual refresh would need to wake a sleeping execution; many executions to
  watch). *EventBridge Scheduler, one schedule per post* (the pattern §14 removed: schedules to create, move and clean
  up for every post and every interval change). *A Step Functions loop* (a state machine per post or a long-running
  one; more moving parts and cost for the same thing). *Polling from the browser* (works only while the page is open
  and would put platform tokens near the browser). *A tick every minute* (four times the invocations for nothing: no
  platform interval is shorter than 15 minutes).
- **Consequences.** About 2,900 invocations a month, near zero cost, and nothing per post to create or clean up: a
  post joins the queue by getting `statsDueAt` and leaves it by losing `gsi2`. All callers share the budgets, so a tick
  and a button press together can never overspend. The rule is the system's only schedule (no EventBridge Scheduler, no
  other rule). If the intervals in `config/platforms.json` all become 30 minutes, the rule
  becomes `rate(30 minutes)` by itself. The stats Lambda has no async retries (the next tick is the retry) and never
  raises on expected errors; a bug raises and alarms.

## ADR-31 The weekly best is an explicit owner signal

- **Context.** The owner: "Each week, I will select the ones that perform best during that week, so that it knows how
  to edit better in the future." The app already learns automatically from numbers (the clip flow's `distil`, the
  `performed` vectors), but numbers across platforms are not comparable: YouTube Shorts count replays, Meta's views are
  estimates that settle over two days, X's video views differ from impressions, TikTok shows none while unaudited.
- **Decision.** The owner **stars** up to 10 clips a week in Library › This week (sorted by views to help) or on a
  clip's page. A week is an ISO week in the owner's own time zone; a clip belongs to the week of its first post (else
  the day it was kept). Saving (`PUT /v1/weeks/{week}/best`) writes the picks in one transaction with a `revision` and
  starts `cf-prod-learn`, which marks the vectors `best = true / false` and asks Claude Fable 5.1 for **one** "Best of
  week" learning comparing the picks with the rest of the week. The agent reads the latest 4 week learnings before the
  other 10 learnings, and `best` clips come first in "What worked before".
- **Alternatives.** *Pick the top clips by views automatically* (the owner asked to choose; views are not comparable
  across apps and miss what the owner likes; automatic learning from numbers already exists). *A thumbs up / down on
  every clip* (more taps, weaker signal than "the best of this week"). *Rank all clips of the week* (heavier for a
  child to use; a star is one tap). *A learning per picked clip* (many near-duplicate sentences crowding the prompt;
  one per week compares picks with non-picks). *Learning on a weekly schedule* (the owner may pick late or change
  picks; learning on save is simpler and immediate).
- **Consequences.** The owner's taste outranks raw numbers in what the agent sees. Re-saving replaces the week's
  learning (same `learningId`), unstarring everything removes it, and the `revision` check means a slow older run
  never overwrites a newer save. The picks shape which moments are chosen and how they are hooked and captioned; they
  do not change the editing rules in the skills. The week's boundaries come from the browser, so a week always matches
  the owner's calendar, including the weeks the clocks change (167 or 169 hours).

## ADR-32 Every AI call gets every skill through one shared skills block

- **Context.** The owner: *"The whole AI system should use all of these skills by default, no matter what, as long as
  I add them: whatever AI service we use (Bedrock, AgentCore, whatever), when it is generating stuff or reading
  stuff."* Before this, only the agent's moment picking read the skills; the facecam check, the checklist, the
  captions and the API's two learnings (the 48-hour `distil` and the weekly best) did not, and each skill had an on/off
  switch. The owner also wants to write, read, change and delete skills in Settings, following the trees, branches,
  apples and leaves.
- **Decision.**
  1. **No switch.** Every built-in skill and every skill the owner adds is always used. `enabled` is gone from the
     API, the agent and the app; old values are ignored and cleaned up.
  2. **One skills block, first in every system prompt.** Both Python packages have the same builder
     (`skills_block`), checked byte for byte against one shared reference file. It holds every skill's `SKILL.md`
     text, built-ins first, then the owner's by name, at most 40,000 characters per skill and 120,000 in total;
     a skill that does not fit is shortened or left out and named, and built-ins are never the ones left out.
     `compose_system` puts it before the task's own prompt, with a Bedrock prompt-cache point once it reaches 8,000
     characters. It covers every Claude call: the Agent SDK on AgentCore and every Bedrock Converse call, in the agent
     (moment picking and its fallback, facecam, checklist with the hook rewrite, captions) and in the Lambdas
     (`distil` and the weekly best). Titan embeddings are not text generation and get none.
  3. **Enforced by the type checker and by tests.** `skills` is a required argument (no default) of the helpers that
     call the model, and a test in each package reads its own source and fails if any model call goes around them.
  4. **Full CRUD in Settings.** Writing a skill is three plain questions (the API builds a valid `SKILL.md`); uploads
     work as before; each skill has its own page and edit page under the Skills branch; saves check a `version`, and
     every save is a new S3 object, so a running job never sees a half-written skill and files can be cached by key.
     Deleting asks once in a small glass sheet and then shows the usual 8-second Undo.
- **Alternatives.** *Keep the per-skill switch* (the owner said "no matter what": a skill that is quietly off is what
  the owner asked not to happen). *Skills only for moment picking* (the old behaviour; hooks, captions, facecam and
  learnings would ignore the owner's rules). *Ask the model to fetch skills with a tool when it wants* (the model could
  decide not to; Converse calls with forced tool choice cannot also call a skills tool; more round trips). *Pick the
  relevant skills per call by their description, or by embedding search* (cheaper prompts, but "all of them, no matter
  what" would become "the ones a classifier picked"; can be revisited if the skills grow very large). *A Bedrock
  AgentCore or Bedrock Agents feature for instructions* (Converse calls and the Lambdas would not get it; ties the rule
  to one service when the owner said "whatever AI service we use"). *Put the block last in the prompt* (the task's own
  rules and answer format would be the stable prefix instead, and the block could not be cached across calls with
  different tasks). *Delete with the Undo toast only, no sheet* (what §12.4 prefers, but a skill can hold a lot of
  typing, so a small sheet plus Undo is the one deliberate exception in Settings).
- **Consequences.** Every call costs more input tokens (up to about 120,000 characters of skills); the cache point
  makes the repeats within a job much cheaper, and the size caps keep any call within the model's limits. The owner's
  skills apply to things they may not have been written for (for example the facecam check); the block tells the model
  to follow them only as far as the task's own rules and answer format allow. A new model call anywhere in the code has
  to pass the block, or the build fails. The Lambdas `cf-prod-clip-flow` and `cf-prod-learn` gain read access to
  `skills/*` (no list), and `cf-prod-learn` gains `MEDIA_BUCKET`. A change to a skill counts from the next call that
  loads skills (for a clip job, the next job).

## ADR-33 Posting setup: bring your own keys, with a guided list per platform

- **Context.** The owner: "Facebook, Instagram, YouTube, TikTok and X should each be a step to connect to … the user
  should not have to write code … an 8-year-old should be able to do it." Every platform requires a registered
  developer app (OAuth client) before anyone can post through its API. A single shared Clip Factory app would need
  Google verification and a security assessment for `youtube.upload`, TikTok's audit, Meta's App Review and Business
  Verification, and a paid X plan, all in the name of one legal entity, before the first post.
- **Decision.** **Bring your own keys.** The owner creates one developer app per platform by following a step list in
  **Settings › Posting › Set up posting** (four parts: Get ready, Make your key, Connect, Go public). Every step is
  data (`web/src/setup/{platform}.ts`) with Open buttons to the exact page, Copy buttons for every value, paste boxes
  that check the key format, "If you see…" hints for anything uncertain, and the date the steps were checked
  (2026-11-16). The same list is [docs/SETUP_POSTING.md](SETUP_POSTING.md), and a web test keeps the two in step.
  Clip Factory keeps the owner's app in a state that needs no platform review where the platform allows it
  (Google: published but unverified, which only shows a warning to its own user; Instagram: Development mode with the
  owner's own accounts).
- **Alternatives.** *One shared Clip Factory app per platform* (months of reviews and audits, a company behind it, and
  a single point of failure; not possible for one private owner on TikTok and X today). *A third-party posting
  service* (another account, monthly fee, and the owner's tokens held by someone else). *Browser automation of the
  platforms' upload pages* (against every platform's terms, breaks often, needs the owner's passwords). *Written
  instructions only* (no Copy buttons, no format checks, no progress: not kid-proof).
- **Consequences.** About 2 hours of one-time clicking across five sites, guided. Some limits stay with the owner's
  app: TikTok posts stay "Only me" until TikTok approves the app and its audit, which it may refuse for a tool one
  person uses; Facebook Reels may stay visible only to the owner if Meta wants App Review before Live; X costs about
  $0.015 per post. The setup says each of these plainly. When a platform renames a button, only the data file and
  [SETUP_POSTING.md](SETUP_POSTING.md) change.

## ADR-34 OAuth with a signed single-use state, tokens only in Secrets Manager

- **Context.** Connect sends the owner to the platform and back to the public REST API (`GET
  /oauth/{platform}/callback`). That endpoint cannot see the owner's Cognito token, must not be usable as an open
  redirect, and must not let a replayed or forged callback attach someone else's account. The owner's app keys and the
  account tokens are the most sensitive data the system has.
- **Decision.** `POST /v1/accounts/{platform}/connect` (JWT) builds the authorize URL with `state = v1.{nonce}.{exp}.{HMAC}`
  (HMAC-SHA256 with the key in `cf-prod/oauth/state-key`, 10 minutes, bound to the platform) and stores
  `OAUTH#{nonce}`; the callback checks the signature in constant time and consumes the item with a conditional delete,
  so a state works once. PKCE (S256) is added where the platform supports it for web clients (YouTube, X); its
  verifier is derived from the nonce with the same key, so it is never stored. The callback exchanges the code server
  side with the exact stored redirect URI and always answers `302` to one fixed app path with a code from a fixed list.
  App keys and tokens live **only** in AWS Secrets Manager (`cf-prod/platforms/{platform}/{app,token,pending}`),
  created at runtime by the API and the hooks Lambda; DynamoDB keeps masked hints, the public client id and the
  account's name and picture. TikTok and X refresh tokens rotate, so refreshes take a short DynamoDB lease and write
  the new secret before the access token is used.
- **Alternatives.** *Keys and tokens in DynamoDB with KMS* (encrypted, but one table read away from every Lambda that
  reads posts; harder to audit). *SSM Parameter Store SecureStrings* (cheaper, but no `CreateSecret`-style lifecycle,
  lower throughput limits, and 4 KB values). *State in a cookie* (the callback is on another domain than the app).
  *An unsigned random state only in DynamoDB* (works, but a signature lets the callback reject junk without a read).
- **Consequences.** At most about 22 secrets in all at $0.40 a month each, about $9 (about 16 when this was decided):
  two made by Terraform (the state key and the push key `cf-prod/notify/vapid`); 19 made at runtime by the app (an
  app and a token secret for each of the five platforms, the short-lived pending choice of Instagram and Facebook,
  Content Rewards' app and token, the four badge keys `cf-prod/platforms/{twitch/app, kick/app, youtube/readkey,
  twitch/eventsub}` and Ask's search key); and the optional YouTube proxy the owner may add by hand. Only
  `cf-prod-api`, `cf-prod-hooks`,
  `cf-prod-clip-flow` and `cf-prod-stats` may touch the `cf-prod/platforms/*` prefix, and the last two may write only
  the token secrets (`cf-prod/platforms/*/token-*`) ([SECURITY.md](SECURITY.md#platform-keys-and-tokens)). A lost race on a rotating refresh token cannot strand the
  account. Rotating the state key ends Connects that are in flight, nothing else.

## ADR-35 Every upload is sent as a file, and posting waits inside the clip flow

- **Context.** Platforms take a video either as a file sent by the app or as a URL they fetch. TikTok's URL pull needs
  a verified media domain, Instagram and Facebook fetch URLs from Meta's servers, and every platform processes the
  video for seconds to minutes before it is live. The clip flow is a durable function (ADR-22).
- **Decision.** Clip Factory always **sends the file** (YouTube resumable upload, TikTok `FILE_UPLOAD` in chunks,
  Instagram and Facebook `rupload.facebook.com`, X chunked media upload), read from S3 in 8 MB ranges. A presigned S3
  URL is only a configured fallback for Instagram and Facebook (`publish.source` in `config/platforms.json`). Each
  platform is a `start → check → finish` publisher; the clip flow runs `publish-{platform}`, then durable
  `wait-{platform}-{n}` and `check-{platform}-{n}` steps, then `finish-{platform}`. Every platform call that creates
  something writes a `publishHandle` first, so a replayed step resumes instead of posting twice.
- **Alternatives.** *URL pull everywhere* (TikTok media-domain verification and another public bucket path; Meta
  fetches from outside AWS). *Polling inside one long step* (Lambda time spent waiting, and a retry repeats the
  upload). *A separate publish queue and worker* (the pattern §14 removed).
- **Consequences.** No media host to verify and no public media. Waiting costs nothing. The clip flow needs 1024 MB
  memory for the chunked reads. Steps that cannot be made idempotent on the platform side (TikTok init, Instagram
  publish, X post) are marked at-most-once and, if interrupted, ask the owner to look on the platform before **Try
  again**.

## ADR-36 Instagram and Facebook get two separate Meta apps

- **Context.** Meta's new app dashboard groups permissions into **use cases**, and some use cases cannot be combined
  or removed once added. Instagram publishing uses "Manage messaging & content on Instagram" (Instagram API with
  Facebook Login, a Facebook Login for Business configuration with a user access token and the Page linked to the
  Instagram account; system-user tokens are for Tech Providers only); Facebook Page Reels use "Manage everything on
  your Page" (Facebook Login for Business, Page tokens).
- **Decision.** Two Meta apps: "Clip Factory" for Instagram and "Clip Factory Pages" for Facebook, each with one use
  case and its own keys and login configuration.
- **Alternatives.** *One app with both use cases* (some combinations are refused or need App Review; a wrong tick
  cannot be undone, which is not kid-proof).
- **Consequences.** A few repeated steps (developer account, Basic settings) and two key sets. Each platform can be
  disconnected or re-keyed alone.

## ADR-37 About, Privacy and Terms on the app's own domain

- **Context.** TikTok verifies the website by a file at a URL prefix, and Google lists every domain an OAuth app
  uses; both expect the privacy and terms pages on that domain. The GitHub Pages legal site (ADR-09) is on another
  domain and must not change.
- **Decision.** The web app serves static `about.html`, `legal/privacy.html` (with a `#delete` section) and
  `legal/terms.html` from CloudFront, with the YouTube API Services wording. TikTok's verification file is uploaded in
  the setup and written to the web bucket root; `upload-web.sh` never deletes `tiktok*.txt`.
- **Alternatives.** *Point the platforms at GitHub Pages* (a second domain to verify, and TikTok's file cannot be
  placed there from the app). *A custom domain* (on the roadmap; needs DNS and a certificate).
- **Consequences.** Every value the platforms ask for comes from `GET /v1/setup` and is one Copy button. If the app
  moves to a custom domain, every platform's redirect URI and website must be updated (the setup's **Check it** finds
  a mismatch).

## ADR-38 BM25 over vectors for help, and the model is optional

- **Context.** The owner wants a helper that answers "how do I…" and "where is…" in steps a child can follow and then
  shows the button. The knowledge is small (a few hundred short docs generated from the app's own code plus about 40
  guides), English only, full of exact UI words (**Upload**, **Throw away**, **Click sound**), and it changes with every
  UI change. A wrong answer ("press Publish", a page that does not exist) is worse than "I don't know".
- **Decision.** Retrieval is an in-memory **BM25** ranker (k1 1.2, b 0.75; title and keywords weighted highest; shared
  synonyms, a light stemmer and one-edit typo matching), implemented twice with the same rules (Python in the API,
  TypeScript in the browser) and checked against one shared eval file of at least 44 Clip Factory questions. A match
  must pass a minimum score, cover half the content words and hit a title or keyword, else the answer is a fixed "I
  don't know that one yet.". A composer turns the best match into the full answer. **The model is optional**: Claude
  Haiku only rewrites that answer, and any model output that names a button, path or number not found in the matches
  is replaced by the composed answer.
- **Alternatives.** *Embeddings in S3 Vectors* (already deployed for the learning memory, ADR-25) or *a Bedrock
  Knowledge Base*: an embedding call per question and per corpus change, a vector index to keep in sync with every
  deploy, fuzzy similarity that blurs exact button names ("Keep" vs "Keep going"), harder to test offline and to
  explain when it is wrong; a Knowledge Base also bills a standing vector store. *Let the model answer from the whole
  corpus* (bigger prompts, invented steps, nothing to fall back on when it fails). *A static FAQ page* (no navigation,
  no spotlight, goes stale). *Model required* (every Bedrock hiccup, Marketplace subscription gap or cap would break
  help).
- **Consequences.** Help works with the model off, capped, slow or broken, and in the browser when the API is down. It
  costs nothing per question without the model, is deterministic and testable offline, and an unknown or refused
  question never costs a model call. Synonyms and keywords have to be curated for wording BM25 cannot bridge ("make it
  calmer" → Reduce motion); the eval file is the guard. The two retrievers must stay identical, which the shared eval
  file checks in both CI jobs.

## ADR-39 Help runs in cf-prod-api with Claude Haiku 5.5 through the EU profile

- **Context.** The pattern puts help in its own Lambda. Clip Factory has one owner, one HTTP API with a single
  `ANY /v1/{proxy+}` route and the Cognito JWT authorizer, and a few questions a day. The agent uses Claude Fable 5.1
  through the global profile (ADR-02). The help prompt holds the owner's question and the owner's skills.
- **Decision.** Two routes, `GET /v1/help` and `POST /v1/help/answers`, in the existing `cf-prod-api`; the help package
  is imported only on those routes, so other routes pay no cold-start cost. The model is **Claude Haiku 5.5** (the
  newest Haiku on Bedrock, checked 2026-11-16) through the **EU** inference profile `eu.anthropic.claude-haiku-5-5`, set
  as `helpModel` in `config/models.json` with a per-model `profilePrefix: "eu"` (Fable keeps the top-level `global`).
  Cost is capped in code: 6 questions a minute, 60 an hour and 2,000 model answers per 30 days, all as conditional
  DynamoDB writes on the existing table. A deploy flag (`HELP_ENABLED`) and a kill-switch item switch it off without a
  deploy.
- **Alternatives.** *A separate `cf-prod-help` Lambda* (a second deploy unit, role and log group for a few requests a
  day, with no isolation benefit for one owner). *The global profile* (questions and skills could be processed outside
  the EU for no gain at this volume). *Fable 5.1* (slower and dearer than needed to reword a few sentences, and
  `aws_review` retention). *A separate request-guard table* (one more table; the single-table design, ADR-05, covers it).
- **Consequences.** IAM grows by one statement: `bedrock:InvokeModel` on the EU profile and its six destination
  foundation models only. A new structured-output schema can take Bedrock up to about 90 s to compile once; that first
  call times out and falls back to the plain answer. Haiku 5.5 is billed through AWS Marketplace, so on an account that
  has never used it the first call may fail until the model has been opened once; help stays on plain answers until
  then. Like every model call (ADR-32), the help call goes through the shared `learn.converse_text`, so the owner's
  skills block comes first and the help rules after it; when the skills cannot be read, help answers without the model.

## ADR-40 Watch the whole video before picking

- **Context.** The owner asked (2026-11-17): "transcribe the videos in the links I paste and the MP4s I upload, put it
  into text so it can find the most viral parts with text AND with the videos … processing them with Transcribe and
  many other AWS services before we actually create the 5 to 10 videos". Until now the moments were picked from the
  words and the loudness alone; the picture was only looked at after a moment was picked (one frame, to find the
  facecam). A crash, a stunt, a glitch or a chase with nobody talking could not be found. The owner also said: "I don't
  want a cost ceiling for a job. It should be unlimited. Cost is not a problem right now."
- **Decision.** A tenth pipeline step, **Watch the video** (`watch`, after `analyze`), and three smaller additions:
  1. **The picture is prepared in the background** while the words are written down. For links the agent downloads the
     whole picture in a small rendition (the tallest H.264 up to 480p and 30 fps that leaves 3 GB of disk free,
     video-only before one with sound at the same height; Twitch and Kick only have renditions with sound, so they get
     their 480p one); uploads are read in place. One ffmpeg pass cuts it into 2 fps parts of 300 seconds (768×432) and
     scores how much the picture changes every second. A tall (over 720p), long (over 45 minutes) upload is decoded
     at every frame when a 60-second timed probe shows two CPUs can do it in time, else at its keyframes only
     (`meta.deep.decode` says which).
  2. **Two models watch all of it.** Claude Fable 5.1 (the existing global profile) gets every 150 seconds as frames,
     one per 2 seconds plus every frame around the loudest and fastest seconds, with that chunk's words. Amazon Nova 2
     Lite (EU profile `eu.amazon.nova-2-lite-v1:0`) gets each 300-second part as real video: a second, independent
     opinion that fills the gaps where Fable refuses or is throttled. Both answer with the same strict schema of
     events (kind, what, strength 1–10, nobody talking, face, text on screen), with the owner's skills block first
     (ADR-32).
  3. **Everything is merged** (`signals.py`): the two watchers' events, the picture-change score, the loudness, the
     most-replayed peaks and Transcribe's speaker labels become hot spots. The finder reads the picture notes between
     the transcript lines and may pick a moment with no talking.
  4. **A second look.** Each picked moment and spare is shown to Claude frame by frame (two per second) before
     anything is cut. It may move the timing by at most 5 seconds, fix a hook that does not match what is seen, or
     say the moment does not hold up, in which case a spare that does takes its place.
  5. **The owner sees it.** The job shows ten steps in kid-proof words ("Watch the video"), and each clip can say
     why it was picked in a few plain words built by code, not by a model ("Loud laugh + Fast action").
- **No cost ceiling.** Nothing caps spending and nothing is sampled away to save money: the whole source is watched,
  and a longer source gets more chunks and more time. The limits are technical only: the container's disk (measured
  before the download), its 2 vCPU and 8 GB, request sizes, time (deadlines that grow with the source) and a
  **runaway guard**: the number of chunks, parts and moments is fixed before the first call, each track may make
  about three times that many calls (a call the service throttled is not counted), and passing the bound stops that
  track with what it has (`deep.guard_tripped`). That guard is a safety bound against a bug, not a budget.
- **Request sizes are learned, not assumed.** AWS's documents disagree on how many images one request may carry: the
  Converse API reference says "up to 20 images" per message, while the Bedrock user guide's API restrictions page says
  Bedrock sets no image count of its own and the model's limits apply (Anthropic's vision page: up to 600 images, a
  32 MB request). So a chunk (75–108 frames) is sent whole first; if Bedrock refuses it for its images or size, it is
  split into smaller requests, again and again if needed (each covering its own stretch of time with its own words),
  and the number that was accepted (`Bedrock.image_limit`, read from the error when it names one) is kept for every
  later chunk and for the second look, whose frames are thinned evenly to it. Nothing is dropped: at 20 images a
  chunk is four to six requests. The call bound grows with the number of requests a chunk needs.
- **A busy service is waited out, not given up on.** A chunk or part the service turned away after `retry.py`'s own
  tries is tried again after a growing pause (5, 10, 20, 40, 60 seconds, six tries in all) while the deadline allows,
  and each track's calls in flight are halved on a throttle (never below one) and grow back one at a time as calls
  succeed, so an account with a small quota is met with fewer calls at once instead of lost chunks. A Try again
  watches once more when Fable lost chunks to a busy service or the deadline (even if Nova covered them); saved
  chunks and parts are reused, so only the missing ones are sent.
- **Never worse than before.** Every new signal is optional at run time. If the picture cannot be fetched, ffmpeg
  fails, or a model is throttled, refuses, is not allowed or times out, it is logged, nothing is marked failed, and
  the job picks from the signals it has. With no picture data the finder's prompts are byte for byte what they were
  (tested). `CF_DEEP=off` switches the whole thing off without a code change.

### Services considered (availability checked against AWS documentation on 2026-11-17)

| Service | Verdict | Why |
|---|---|---|
| Bedrock, Claude Fable 5.1 on frames | **Used** | Already callable (global profile), no new IAM. Reads a facecam face, a death screen and on-screen text in context, with the owner's skills. The main watcher, and the second look. |
| Bedrock, Amazon Nova 2 Lite on video | **Used** | Callable from eu-north-1 through the EU profile (not In-Region), Converse and tool calling supported. Takes real video (1 frame a second, 25 MB inline). Cheap, independent of Fable's quotas and refusals. New IAM statement `InvokeWatchModel`. |
| ffmpeg motion and scene scores | **Used** | Local and free, from the same decode that cuts the parts. The picture signal that survives when Bedrock is down. |
| Amazon Transcribe speaker labels | **Used** | Same three actions, no extra charge, works with automatic language. Shows who is talking and a back-and-forth. |
| Amazon Rekognition (video segments and labels, faces and emotions, text; image APIs on frames) | Rejected for now | **No endpoint in eu-north-1** (the EU ones are Frankfurt, Ireland, London and Spain). It would need a second bucket and a copy of the video in another Region. Its labels are trained on real-world footage, not games, and a small facecam in a 480p copy is near its face-size floor. Fable and Nova already read faces in context. The first thing to add if real jobs miss face reactions (phase 2). |
| Amazon Comprehend (sentiment, key phrases) | Rejected | **No endpoint in eu-north-1**, and sentence sentiment adds nothing over Claude reading the same lines with the skills. |
| Transcribe toxicity detection | Rejected | US English only and batch only: it would break automatic language. Swearing is not what makes a clip. |
| Transcribe language identification | Already used | Since ADR-04. |
| Cohere Embed v4 with a visual S3 Vectors index ("frames like past winners") | Rejected for now | Callable through the EU profile, but AWS Marketplace access needs a manual account step, the index starts empty (dark for weeks), and its "unusual frame" half duplicates the ffmpeg score. Phase 2. |
| Titan Multimodal Embeddings, Nova Multimodal Embeddings, TwelveLabs Marengo | Rejected | Not callable from eu-north-1; frames would go to the US or Ireland. |
| TwelveLabs Pegasus 1.2 / 1.5 | Rejected | InvokeModel only with no system field, so it cannot carry the skills block (ADR-32, `test_skills_everywhere`); global or US profile only. |
| AWS Elemental MediaConvert (frame capture, proxies) | Rejected | It cannot read YouTube, Twitch or Kick, and one ffmpeg decode already makes the parts and the scores. |
| Step Functions, AWS Batch, Lambda fan-out | Rejected | The fan-out is model calls, which asyncio handles inside the one container. A second orchestrator would split cancel, the session fence and the heartbeats (ADR-03, ADR-22). |

### What a job is expected to cost and how long it takes

For the owner's information only; nothing enforces these numbers. Prices from the AWS price list (the
`pricing.us-east-1.amazonaws.com` offer files for AmazonBedrock, transcribe and AmazonBedrockAgentCore in eu-north-1)
on 2026-11-17: Nova 2 Lite $0.000363 per 1,000 input tokens and $0.002992 per 1,000 output tokens; Transcribe
$0.0001 per second; AgentCore $0.1276 per vCPU-hour and $0.0169 per GB-hour. Claude Fable 5.1 is not in the AWS
price list file, so Anthropic's list price is assumed for Bedrock: $10 per million input tokens, $50 per million
output tokens, $0.25 per million cached input tokens.

Assumptions, recomputed from the code: a Fable chunk sends 75–108 frames of 768×432 (448 tokens each) plus about
2,500 tokens of words and tool, so 36,000–51,000 input tokens ($0.36–0.51), and answers with 1,500 to at most 8,000
output tokens (Fable always thinks, and thinking is billed as output: $0.08–0.40), so $0.44–0.91 a chunk, about
$0.65 in the middle. A second look shows 52–102 frames for the default 20–45 second clips ($0.27–0.67; a 180-second
clip allowed by the owner's notes is about 372 frames, $1.70 or more). A Nova part is 300 frames of 288 tokens plus
the uncached skills block, about $0.04.

| Added per job (mid estimate, then the range) | 30 minutes | 2 hours | 4 hours |
|---|---|---|---|
| Fable watching (12 / 48 / 96 chunks) | about $8 ($5–11) | about $31 ($21–44) | about $62 ($42–87) |
| The second look (about 8 / 13 / 13 moments) | about $4.5 ($2–5.5) | about $7 ($3.5–9) | about $7 ($3.5–9) |
| Nova 2 Lite (6 / 24 / 48 parts) | $0.25 | $1 | $2 |
| Longer prompts when picking | about $0.5 | about $2 | about $4 |
| Extra container time (about $0.31 per hour) | under $0.05 | under $0.10 | under $0.20 |
| Speaker labels | $0 | $0 | $0 |
| **Total added** | **about $14 ($8–17)** | **about $41 ($28–56)** | **about $75 ($52–102)** |
| If Bedrock holds Fable to 20 images a request (see above) | about $12–20 | about $45–72 | about $90–142 |
| Transcribe, already there, for comparison | $0.18 | $0.72 | $1.44 |
| **Minutes added** | **about 5 to 6** | **about 11 to 14** | **about 20 to 25** |

With 20 images a request a chunk is four to six requests: the image tokens are the same, but each request repeats
the words and the tool and gets its own answer, so the output roughly triples (the second look gets cheaper: its
frames are thinned to 20). Not in the table, and possible on any job: an answer that does not fit the schema is asked
again up to twice with every image resent (up to three times a request's cost); a request lost to a time-out is paid
again when it is retried; a Try again pays for every second look again (they are not saved). The Fable price is
Anthropic's list price and is **not confirmed for Bedrock** (Fable is not in the AWS price list file).

The minutes assume the account's Fable and Nova quotas let eight and four calls run at once. With a smaller quota the
watchers slow down rather than skip, up to the watch deadline (25 minutes, or a fifth of the source's length when
that is longer: 25 / 25 / 48 minutes) plus the wait for the picture (a third of the source's length, at least 20
minutes). Preparing the picture overlaps the transcription. If the source site is slow, or for a long 1080p upload on
two CPUs, add up to 5, 10 or 15 minutes. All of these are estimates until the first real jobs: every model answer
logs its token counts (`bedrock.usage`), and this table is to be corrected from those logs.

- **Data residency.** Frames of the whole source now go through the global Fable profile (any commercial Region),
  under the same `aws_review` retention as before. This is the same class of data as today's transcript and facecam
  frame, but far more of it. Nova's video parts stay in the EU (the profile routes only to eu-central-1, eu-north-1,
  eu-south-1, eu-south-2, eu-west-1 and eu-west-3, and IAM names exactly those). No new bucket and no new Region for
  data at rest ([SECURITY.md](SECURITY.md#what-is-protected-and-how)).
- **Alternatives.** *Watch only the candidate windows* (cheaper, but a silent moment outside the candidates stays
  invisible, which is the very thing to fix, and the owner set no cost ceiling). *Sparse frames from section
  downloads* (hundreds of small yt-dlp calls, each a chance of the bot check). *The full video at source quality* (a
  4-hour 1080p60 stream is tens of GB: it does not fit the container's disk). *One watcher only* (Fable's refusals
  are a normal response path and its quotas are shared with picking; a second model on another quota keeps coverage).
  *A larger container* (`resourceConfigurations` is not exposed by the Terraform resource in the locked provider, so
  the design fits 2 vCPU and 8 GB).
- **Consequences.** A job costs roughly ten to forty times more than before and takes some minutes longer; both
  scale with the source's length. IAM grows by one statement (`bedrock:InvokeModel` on the Nova profile and its six EU
  foundation models). The agent role still has no Rekognition, Comprehend, MediaConvert, Step Functions or Batch
  action (tested). Speaker labels are per Transcribe job, so on a source split in parts `S1` in one part is not `S1`
  in the next; they are only used as line prefixes, and every prompt that shows them says so. `CF_DEEP=off` also
  stops asking for speaker labels, so the finder's prompts are then exactly the ones before this decision. A clip
  with no word inside it is not pause-trimmed when cut (its quiet stretches are the moment). Amends the audio-only half of
  [ADR-13](#adr-13-download-audio-first-then-only-the-clip-sections).
- **Phase 2 (not built).** Rekognition face detection on sampled frames in eu-west-1 if real jobs miss face reactions
  (needs a cross-Region copy and its own residency note). Cohere Embed v4 with a visual index, once enough kept clips
  exist to compare against.
- **To confirm on the first deployed jobs** (none of this can be tested without AWS): how many images Bedrock lets one
  Fable request carry (the log line `bedrock.image_limit` appears when it refuses a chunk; the table's 20-image row
  applies then); Fable's tokens-per-minute and requests-per-minute quotas for this account (`deep.slow_down` and
  `fable.try_again` lines show when they bite); Nova's limit of 25 MB counting the raw or the base64-encoded video
  (parts are kept to 18 MB, which fits either way); Nova 2 Lite accepting a forced tool choice together with a video block (a refusal falls back to
  `auto`, as for Fable) and its quotas; ffmpeg's speed on the 2 vCPU ARM container and the container's real disk
  size; the Fable price on Bedrock; how often YouTube's bot check stops the second, larger download.

## ADR-41 Learn from day-7 numbers, per creator and per platform

- **Context.** The owner wants Clip Factory to learn from its own results: about 7 days after posting some clips do
  far better than normal, and new clips should lean toward what those clips share. It must learn per creator (the
  streamer whose stream is clipped), never over-learn from a handful of clips or from luck, never make up numbers, run
  on its own and cheaply, and the owner must be able to read and undo every lesson. The one-sentence 48-hour learning
  (clip flow `distil`) did the opposite: one model sentence after each clip, from whatever few posts were measured,
  fed straight to the picker.
- **Decision.**
  - *One number per post, frozen at day 7.* The reading closest to 7 days after posting, read between 6.5 and 8.5
    days, chosen by when the views were really read (`viewsReadAt`), never interpolated. Missing stays missing.
  - *Per platform.* Each app counts views its own way (Shorts count replays, Meta settles over two days, X counts
    plays of the video), so a post is only ever compared with posts on its own platform, and platforms are never added.
  - *Median and MAD on log(1 + views).* View counts are heavy-tailed: one viral clip moves a mean and a standard
    deviation so much that nothing else stands out. The median and the median absolute deviation ignore a few
    outliers, and the log scale makes "twice as many" the same step for small and big creators. A winner needs both
    2 × the median and a robust z ≥ 2.5; the MAD is floored at 0.2 so a very even baseline does not turn a small bump
    into a winner, and tiny numbers never count (at least 100 views against a median of at least 10). At least 20
    baseline posts, else the owner-wide baseline, else no winners. In the owner-wide baseline every post is first
    divided by its own creator's median, so a bigger channel's normal clips are never winners just for being bigger.
    Each post is judged once, when its day-7 number freezes, and the verdict is stored: a later shift of the 90-day
    baseline never turns an old post into new evidence.
  - *Code finds the pattern, the model only words it.* A trait must be shared by ≥ 3 winners from ≥ 2 source videos (two
    jobs of one stream are one video), be compared with ≥ 10 other clips that have the same kind of fact, and be ≥ 1.5 ×
    as common among winners; an "all creators" trait needs winners from ≥ 2 creators. One Claude call per creator with new winners writes the lesson; every number in
    it must be one from the evidence and every cited clip a real winner, else one retry, then it is dropped.
  - *Trial, then active.* A new lesson is only tried (not given to the picker) until a run at least 7 days later
    finds a new winner with the same trait, so one lucky week cannot steer the picker. Active lessons expire 90 days
    after their last confirmation, at most 5 per creator.
  - *Where lessons go.* Active lessons for the job's creator, then active "all creators" ones, go under the exact
    heading "Prior learnings" right after the skills block into every call that picks moments or writes hooks: the
    finder (Agent SDK and fallback), the second look against the picture
    ([ADR-40](#adr-40-watch-the-whole-video-before-picking): it keeps, swaps or drops moments and can write a new
    hook), the checklist review and the captions. The watchers that only report what is seen get none. No active
    lesson, no section.
  - *The 48-hour learning left the picker.* It is no longer written or sent (the clip flow keeps its step name for
    replays, its metrics and its vector marking); older ones stay readable on Insights as "Older note". The owner's
    best-of-week learnings stay: they are an explicit owner signal (ADR-31).
  - *A deleted lesson stays deleted.* The design allowed "unless the owner turns learning back on for it", but there
    is no such control: a delete is final for that creator, platform and trait, and the delete question says so
    ("Clip Factory will stop using it and will not learn it again"). The owner can ask for an "unblock" later; until
    then this is the rule.
  - *Cheap.* One daily EventBridge rule on the existing `cf-prod-learn` (no new function, no new table, no Scan); no
    new winners means no model call.
- **Alternatives.** *Comparing against all platforms together or summing views* (mixes incomparable counts). *Mean and
  standard deviation* (one viral clip hides every other winner). *A fixed views threshold* (wrong for every creator
  but one). *Letting the model read all clips and say what works* (it finds patterns in noise and invents numbers).
  *Keeping the 48-hour learning next to the lessons* (two voices, one of them over-learning). *A new Lambda or a Step
  Functions workflow* (more to deploy for a few seconds of work a day).
- **Consequences.** A creator needs about 21 measured posts on a platform before its own baseline is used, and a
  lesson needs at least two daily runs a week apart before it reaches the picker, so learning is slow on purpose.
  "Creator" is defined in one place (`creators.py`); uploads are learned only owner-wide. Disconnecting YouTube deletes
  its day-7 numbers and the lessons built on them. The `cf-prod-learn` timeout rose from 300 to 900 seconds (changed
  in place).

## ADR-42 The owner picks the AI model for clip jobs

- **Context.** The owner asked (2026-11-18) to "make the clips … with the AI agent core in Bedrock allow me to select
  whatever model I want. If I want Opus 5.5 … Fable 5.1 … Fable 5.2 … just by selecting them in the settings". One
  model, Claude Fable 5.1, was fixed in `config/models.json` (`agentModel`) and in the agent's environment.
- **Decision.**
  - *A short list in config, a pick in Settings.* `config/models.json` gains `clipModels` (Fable 5.2, Fable 5.1, Opus
    5.5, Sonnet 5.5, Haiku 5.5, in that order) with a label and one plain line each; the owner's pick is the new
    setting `clipModel` (Settings › Clip making › Clips › AI model). `agentModel` (Fable 5.1) stays the default, so
    nothing changes until the owner picks. The setting is additive; an unknown stored key reads as the default.
  - *Per job, not per deploy.* The pick travels with the owner's settings, which the agent already reads at the start
    of each job; no environment variable changes and no redeploy is needed to switch. Every Claude step of the job uses
    the picked model (finder, Claude watcher, second look, layout, review, captions); one Bedrock client per model id
    is cached in the container.
  - *Fall back rather than fail.* Whether a model is enabled on the account cannot be checked offline, and Fable 5.2,
    Opus 5.5 and Sonnet 5.5 may not be. A picked model's first call is small; if Bedrock refuses it as unavailable,
    the default makes the job, `model.fallback` is logged and the job records `model` and `modelWanted`, so the page
    can say so. Busy or failing calls do not count: those keep the pick.
  - *IAM for the list, in place.* The agent role's existing `InvokeFable` and `ReadProfile` statements gain every
    clip model's profile and foundation model ARNs (global profiles: any region; Haiku's EU profile: its six EU
    regions). Same Sids, so the policy changes in place.
  - *Requests every model takes.* No thinking budget, no `thinking: disabled`, no sampling settings; forced tool choice
    and cache points keep their switch-off-on-refusal fallbacks.
- **Alternatives.** *Any Bedrock model id typed by the owner* (not kid-proof, cannot be granted in IAM ahead of time,
  and a model that does not support tools or the skills block would fail jobs). *A deploy-time variable* (a redeploy
  per change; not "just by selecting"). *Letting the API check availability* (the API has no Bedrock access for these
  models and the answer can change; the agent finds out on the first call anyway).
- **Consequences.** Haiku keeps prompts in the EU; the global profiles may process them outside the EU, as Fable 5.1
  already did. A picked model costs what it costs: Bedrock bills each model at its own rate. A model's first call per
  container adds one small request. The API's list is a mirror of `clipModels` kept equal by a test, because the API
  Lambdas do not ship `config/models.json`.

## ADR-43 Bottle-green glass, bone words, vermilion actions

- **Context.** The owner asked (2026-11-18) to "refactor the entire application ... every single UI thing we have is
  going to be tailored towards these colors. It's still going to be liquid glassy ... the CTA should be still orange,
  and all CTAs should be orange. The font style could be the same, but the colors should change." The new colours are
  Bottle Green `#0F372B`, Bone `#EFE7DA` and Vermilion `#E8392B`, used like a dance-theatre reference page: a deep
  green field, bone serif headings and small bone navigation, bone hairlines, a bone outlined circle-arrow button, and
  vermilion as the one loud colour. They replace Sage `#9CAF88`, Off-white `#F7F5EF`, Tomato `#E8412C` and ink
  `#1E2A1B` (the design summary in CONTRACTS.md §11). The full design record is
  [theme-bottle-green.md](theme-bottle-green.md).
- **Decision.**
  - *Green is the surface, bone is the words and the lines, vermilion is the action.* Every glass tint, veil and scrim
    is bottle green; every text colour is light (`--ink` is bone); hairlines and rings are bone. The glass recipe
    (blur, saturation, lit rim, refraction), `<Glide>`, motion, celebrations, sounds and fonts are unchanged.
  - *Every action is the vermilion CTA.* `.btn--primary` (the screen's one main action) and the new `.btn--action`
    (every other action: the setup step's "I did this", Copy, Paste, "Use the example", the Ask panel's actions and
    Send) wear the same fill. The fill is vermilion a shade deeper (`rgb(206 48 36)` → `rgb(184 38 28)` at 0.97) so
    the white label reaches 4.96–6.03:1; white, bone and green on raw `#E8392B` are 4.16, 3.39 and 3.15:1. The "one
    main action per screen" rule stays for `.btn--primary`. Secondary buttons are bone-outlined glass; the selected
    item of every pick-one bar is a bone pill with green words.
  - *The contrast maths changes direction.* With light words the hardest backdrop is the lightest, so
    `lib/background.ts` plans for white behind every native glass (`glassCeiling`) and keeps the floor as a second
    check. Window look panels: Clear 0.73, Frosted 0.88 over a 0.30 frost. Picture: a 0.35 green veil and 0.65 panels.
    Colours: the lightest colour decides (the default needs 0.74). The Clip Factory colours become a dark green mesh,
    so panels there stay at 0.45. Fills under words are never lighter than their panel; every vermilion dot on glass
    has a bone ring.
  - *The desktop tint follows, the theme does not.* `GLASS_TINT` becomes `Color(15, 55, 43, 140)`. Readability does
    not depend on it (a tint can only darken a white ceiling), so no new measurement is needed; `Theme::Light` stays
    because the light material is the one that was measured.
  - *Owner data: read-time only.* The default background colours become `["#0f372b", "#efe7da", "#e8392b"]`. A stored
    value that is exactly the old default trio, in order, reads as the new default (the web's cached `cf.prefs` copy
    too); there is no migration job, the mapped value is written only when the owner next saves settings, as every
    default is, and every other choice (a reordering or subset too) is kept. The swatches add Bottle green, Bone and Vermilion and
    keep Sage and Cream, so an old pick keeps its name. Nothing in `infra/` changes.
  - *Icons follow.* The app icon becomes a bone italic "C" with the vermilion dot on bottle-green glass; the PWA
    theme colour and background are `#0F372B` and the page asks for `color-scheme: dark`.
- **Alternatives.** *Bone glass with green words* (the reference inverted): the window panels could stay thinner, but
  the app would read cream, not green, against the owner's "tailored towards these colors". *A green halo around the
  words* instead of a heavier panel: neither axe nor the rendered-contrast scan credits a text shadow, so it could not
  be held to the AA bar. *Only `.btn--primary` vermilion*: the owner asked for every CTA.
- **Consequences.** In the window look Clear panels carry 0.73 green (27% of the desktop shows through panels; the
  gaps still show all of it), heavier than the 0.44 of the light look, because a white desktop is now the hard case.
  Every colour test was rewritten for the new direction. The owner may want to re-upload the new 1024 px icon as the
  TikTok and Facebook developer-app icon; that is optional.

## ADR-44 Follow creators: webhooks for speed, a 5-minute tick as the source of truth, YouTube feed first

- **Context.** The owner asked (2026-11-18) to follow YouTubers, Twitch and Kick streamers, see their names and who is
  live, and later have a finished long stream go through the same process as a pasted link. A review of the first plan
  found holes in webhook handling, dedupe, cost and YouTube's rules. Other people's videos are involved, so permission
  matters.
- **Decision.**
  - *Two parts.* Part 1 (CONTRACTS §24) follows, shows names and live badges and notices finished streams and new
    uploads as `WATCH` items with `autoMaking: false`. It starts no job and has no permission to. Part 2 makes clips
    by itself only after real downloads from AWS work per platform.
  - *Webhooks for speed, the tick for truth.* Twitch EventSub and Kick webhooks change badges at once; a 5-minute
    tick confirms everything with batched calls. A webhook stored as seen whose processing then failed is fine: the
    tick sees the same change. Every Twitch and Kick delivery must be signed (HMAC, RSA) and fresh, or it is a 401.
  - *Once per creator.* Subscriptions belong to the creator item, never to a follower, so two owners following the
    same streamer never fight over Twitch's duplicate rule. The tick unsubscribes a creator nobody follows.
  - *Follow before keys.* Twitch logins and Kick slugs are the item keys, so a child can follow before a grown-up
    pastes the keys (which need 2FA and a developer console). A rename is caught by the tick through the numeric id
    for badges; webhooks for a renamed login fall back to the tick.
  - *YouTube feed first, never the upload project.* The public feed needs no quota or key. Live status uses an
    optional read key from a separate Google Cloud project, at most 1,000 units a day; the upload OAuth app is never
    used, so a policy audit of following can never touch posting.
  - *Permission and never auto-posting.* Following needs "Yes, they said I can". Part 2's clips wait in Review with a
    credit line.
  - *No GSI, no Terraform secrets.* Reverse lookups use the `FOLLOWED` and `CREATOR` partitions (one Query each). Keys
    are runtime secrets under `cf-prod/platforms/`; removing them overwrites the value, never deletes the secret.
  - *No reserved concurrency.* The account cannot reserve any; a conditional DynamoDB lease and an EventBridge target
    with no retries keep runs from overlapping.
  - *No cost ceiling by default* (the owner's choice): "Limit how many a day" is off (stored 0). Part 2 keeps a queue
    of 2 running automatic jobs and 2 per creator a day as throughput and dedupe safety, not cost caps.
- **Consequences.** Badges for Twitch and Kick need the owner's app keys; until then rows say "Needs a grown-up". Kick's
  recording lookup (part 2) uses an unofficial endpoint and may be blocked from AWS; YouTube downloads may need cookies
  and are against YouTube's terms without permission. The tick adds about 8,640 small runs a month.

## ADR-45 See-through glass over an app-owned backdrop

*Amended by
[ADR-87](#adr-87-the-logic-of-light-the-top-layer-is-brighter-every-lift-is-paid-for-reload-is-a-colourless-lens):
"no bone sheen" became "bone lifts paid for with green", and nested glass carries the relative raise. The no-edges rule
stands.*

- **Context.** The owner (2026-11-18): the app read as flat green, with no liquid, see-through glass: "make the
  entire application liquid glassy see-through, as I wanted before. You still should use these colors with the CTA and
  the green and the bone whites", and "for any edge in the application, wherever there might be, even the edge around
  a box ... make that transparent. No matter where it is, how many they are." The root cause was ADR-43's white
  ceiling: every panel was tinted for the worst backdrop anywhere (a white desktop), and the page added a 0.15 green
  veil and a frost on top, so on the web and on phones only 47 % of a near-flat green mesh showed through a panel, and
  the Colours look drew a 0.74 green veil over the whole screen.
- **Decision.**
  - *Veils are worked out against the backdrop the page really has.* Where the page draws its own backdrop (web,
    PWA, phones; see-through without native glass, and Picture before a picture), it is a known living mesh (deep teal,
    two vermilion glows, leaf, a breath of bone, two soft lenses, a darker field), and the panel tint is the least that
    keeps AA over its lightest corner: every blob subset × both field ends × every `saturate()` in the CSS. That is
    0.30, the new `PANEL_VEIL_FLOOR` (a pane reads as glass by its blur and shadow, not its tint). No page veil, no
    Clear frost. Colours split their need between the panels (up to 0.60) and the page. Picture: no page veil, 0.73
    panels.
  - *What content scrolls under still plans for white*: floating layers 0.73, the tab bar 0.59 (icons, 3:1), the
    question sheet 0.86. The window look (real desktop glass) keeps 0.73 until measured (Phase 2).
  - *One text set*, bone and lighter, in every look. Nested glass carries no tint. A green halo is comfort only.
  - *No edges anywhere.* Every border, outline, rim, inset line, hairline and ring is gone; controls read by their
    fill and chosen things by a soft glow. Allowed: the focus ring while `:focus-visible`, the found highlight and
    Ask's spotlight, progress bars and rings, the switch track, spinners, action blinks and text underlines. A unit
    test and an e2e scan of every screen enforce it.
- **Alternatives.** *A glyph rim (`-webkit-text-stroke`) as the AA mechanism*: WCAG does not treat a stroke as the
  text's background, it changes every word and breaks on emoji. *A stronger native tint*: squeezes the wallpaper's
  range. *A bone sheen in panels*: 4.48:1 over the worst panel, under AA. *Bounding the mesh by all blobs stacked*:
  wrong, because `saturate()` lifts a green-only subset more than a stack with vermilion, and sRGB mixing means the
  lightest corner is not always the one that needs the most green; the maths takes the largest veil over every corner.
  *Keeping 3:1 field boundaries for inputs by a lighter fill*: impossible with bone words at AA on a dark panel, so
  fields are told by a deeper well, their label and placeholder, and the focus ring.
- **Review follow-up (same release).** The grain over the living backdrop (bone noise in overlay, 0.1 × 0.55 at its
  peak) is in the maths now, so the panel tint there is 0.33, not 0.30. Tracks and the control fill carry panel + 0.15
  (was + 0.10): held over every spot, not only the lightest, a brown corner of the mesh and some owner colours needed
  more. Controls that sit straight on the page (the Library tabs) wear the control fill; the Ask launcher wears the
  floating layers' tint (it can rest on a white thumbnail); the Ask suggestions have a resting fill; refracting glass
  blurs before it bends (Chromium left the backdrop sharp the other way round); a text field tapped or clicked into
  shows a deeper well and a soft glow, the ring only after Tab; reduced transparency also raises the tab bar and the
  floating layers to 0.92; dark green words on bone never carry the halo.
- **Consequences.** About 67 % of the backdrop shows through every panel on the web and phones (47 % before), 100 %
  between panels (85 %); the default Colours look goes from a 0.74 page veil to 0 / 0.30. Supersedes the 0.45 floor
  of ADR-43. The Mac needs a measurement of the real bottle-green Liquid Glass before the window look's veils can
  change (CONTRACTS §22.2, Phase 2); nothing is stored differently, everything is worked out at read time.


## ADR-46 The desktop app updates itself (signed bundles from our own CloudFront)

- **Context.** The owner (2026-11-18) saw "This computer can't show see-through" on macOS 27 with Liquid Glass. The
  installed Mac app was a copy from 2026-11-16 00:03, from before the see-through window. The pages update by
  themselves (the update banner, §12.2), the native window did not: nothing told the owner a new app existed, and
  "Get the app" is hidden inside the app. The owner wants it never to happen again, with no questions a 6-8 year old
  could not answer.
- **Decision.**
  - *The app updates itself* with Tauri's updater plugin (Rust side only; the page still gets no IPC). It reads
    `downloads/latest.json` on our own CloudFront 5 s after start and every 6 hours, downloads a newer version in the
    background, and asks once: "Clip Factory updated", "Restart to use the newest version.", Restart now / Later.
    Later applies at the next start. Failures are silent (stderr). Only https on our host; never a downgrade.
  - *Signed with our own minisign key*, `requireSignedVersion` on, so a bundle is bound to the version it was signed
    for. The private key lives only in two GitHub Actions secrets, read only by the build step of the job that has no
    OIDC token; a backup stays off the repository with the owner.
  - *Every desktop build is `1.<deploy run number>.0`*, all targets rebuilt together, so `latest.json` has one version
    for every platform. Bundles go under `downloads/updates/<version>/` (immutable), a pointer per target follows,
    and `latest.json` is written from the pointers after every upload.
  - *Copies that cannot update themselves name no version* (`__CF_DESKTOP_VERSION__`), see-through or not; the
    Background page and the update bar offer them the new app with one big button. The oldest also never set
    `__CF_GLASS__`, which tells them apart from computers that cannot show glass. The link uses the
    same host with a trailing dot, which the old app treats as another site and hands to the system browser (the old
    window cannot save a download; plain http is upgraded back to https by the CSP and HSTS).
- **Alternatives.** *GitHub Releases as the update source*: a second place to publish, and the repository is public
  while the app address is not advertised; our CloudFront already serves the installers. *A web-only "new app"
  banner keyed on the app version*: still a manual download and install every time, not kid-proof. *Updating in the
  page through IPC*: would give the remote page native commands, which the empty capability exists to prevent.
  *Silent restart without asking*: could close the app mid-review. *Date-based versions*: NSIS refuses version parts
  above 65535. *`tauri-plugin-process` for the restart*: `AppHandle::restart` in Tauri itself does the same from
  Rust, so the plugin would add a dependency and nothing else.
- **Consequences.** Copies installed from this release on keep themselves current; copies from before it need one
  manual install (the page now says so). If the signing key is lost, installed apps can no longer be updated
  automatically: a build with a new public key must be installed by hand once (desktop/README.md). If deploy.yml is
  renamed or recreated its run number restarts and versions would go down, which the updater refuses: the version
  rule must be moved past the last release then. The installers stay unsigned by Apple and Microsoft (§12.3); the
  updater replaces the app in place, so the first-open warning shows only for a manual install.

## ADR-47 Only platform-reported money; the estimates are removed

- **One exception.** The Statistics card "If you were monetized" ([ADR-187](#adr-187-a-labelled-what-if-on-statistics)).
- **Context.** The owner asked (2026-11-18) for earnings that are "completely for real, real data, nothing that I should
  add in myself": when each platform starts paying, and then what it pays. §21 guessed money from views times a
  per-1,000-view rate the owner could type in, which is the opposite. Research showed only YouTube (Analytics
  `estimatedRevenue`, scope `yt-analytics-monetary.readonly`) and possibly Facebook (`content_monetization_earnings`)
  report money to an app at all; Instagram, TikTok and X report neither money nor programme status. An adversarial
  review then found that a re-consent through the normal callback would replace the Account item, that a second
  refresher could break rotating tokens, and that "every 403 means not monetized" would show false answers.
- **Decision.**
  - *Only reported money.* A figure appears only when a platform's API reported it about the owner's account, tagged
    as that platform's estimate (every API figure is one). No calculation, conversion or typed-in money anywhere, and
    no "paid" or "actual" wording: payouts are only on the platform's payout page, which we link.
  - *Real progress where money is not shared.* Goals come from `config/monetization.json`, each with an official
    source (CI refuses others), by date (YouTube's 2027-02-01 rules), by programme state and by the owner's country.
    "Goal reached" always adds that the platform checks things we can't see.
  - *States never go down by themselves.* `in_program` (YouTube 200) and `earning` (money above 0) are permanent; only
    `forbidden` with a working non-money report counts as "Not yet"; other errors say how to fix them.
  - *One button, merged consent.* "Allow money reading" asks for the Connect scopes plus the money scopes and goes
    through `save_money_grant()`: token secret, then an UpdateItem on the Account. Normal Connect scopes do not change
    for any platform, Meta OAuth is untouched, and a failed or different-account grant writes nothing.
  - *A separate collector, the shared token manager.* `cf-prod-money` runs once a day (and on an hourly-limited Check
    now) and gets every token through `SecretsTokenProvider`, whose lease keeps X and TikTok rotations single. Its role
    copies `cf-prod-stats`' secret access and has no DeleteItem.
  - *Additive storage.* New sort keys under the owner's partition, a `MONEYOWNERS` registry partition, a new module and
    new routes. No table, index, user pool, secret or bucket changes. `earningsRates`/`earningsPaid` stay stored and
    unread.
  - *Facebook money waits for one live check* (`moneyVerified`), because its unit comes only from a third-party
    document and the metrics may have been removed in June 2026.
- **Consequences.** YouTube is the only platform with money on day one, 2–3 days behind and revised at month end.
  Facebook shows "coming soon" until a grown-up compares one live call with Meta Business Suite. TikTok follower
  counts need a TikTok review of `user.info.stats`; 30-day views need 30 days of snapshots. Google shows an
  "unverified app" screen for the monetary scope. The YouTube API policy's storage limits are not yet confirmed, so
  nothing is deleted automatically except on an explicit YouTube Disconnect (§25.6, §25.8).
- **Amended by [ADR-64](#adr-64-get-paid-payout-records-count-as-sent-to-your-bank-statuses-say-how-they-are-known-the-bank-waits-for-the-owner)
  (2026-11-21).** Two APIs do report money sent toward the bank: AdSense `payments` (YouTube) and Whop `payouts`
  (Content Rewards' money after Whop). They show as "Sent to your bank by Google/Whop", never "received" or "in your
  bank"; the other places still link to their payout pages, and typed-in money stays forbidden.

## ADR-48 Ask pictures go inline, are read once into words, and are never stored

- **Context.** The owner (2026-11-19) wants to show Ask a picture of the screen instead of explaining in words where
  they are. Ask's model only rewords a help answer that search found (§19.5), and search runs on words, so a picture
  helps only if it changes what search finds. A 6 to 8 year old must manage it.
- **Decision.**
  - *Inline*: up to 4 pictures go as base64 JPEG inside `POST /v1/help/answers`, each at most 600 KB after the
    browser re-encodes it to at most 1568 px (about 3.2 MB at most, under the Lambda's 6 MB and the HTTP API's 10 MB).
  - *Read once into words*: one "look" Converse call with image blocks returns `{page, words, seen}`; search runs on
    the question plus `words` and the page; the existing text-only rewrite follows with `picture` as data. Grounding is
    unchanged: a picture can change which help doc is found, never add a page, button, link or number.
  - *Never stored or logged*: the server forgets the pictures after the request; later turns carry only `seen` (one
    sentence), so follow-ups cost nothing more and send nothing again.
  - *Metadata stripped twice*: the browser re-encodes through a canvas and drops APPn segments; the API drops
    APP1..APP15 and COM before Bedrock, for direct API calls.
  - *No "show Ask this screen" button.*
- **Alternatives.** *Presigned S3 upload*: two more round trips, a new prefix with a lifecycle rule, `s3:GetObject`
  for the API role, and pictures stored somewhere, while chats live only in memory so "delete with the chat" is
  impossible; it pays off only above about 5 MB, which this design never reaches. *Re-sending the pictures every
  turn*: up to 8 000 more input tokens and seconds of upload per follow-up. *Capturing the page in the browser*
  (html2canvas or html-to-image, 40 to 200 KB): renders `backdrop-filter`, the SVG glass and `blob:` video wrong,
  cross-origin thumbnails taint the canvas, and `foreignObject` is unreliable in WebKit. *`getDisplayMedia`*: missing
  in the Mac app (WKWebView) and on iOS, and in Chromium it opens a screen picker a child cannot manage.
- **Consequences.** A follow-up about a detail that is not in `seen` needs the picture again (the owner re-attaches
  it). A picture question uses two units of the 30-day model cap and takes about 2 to 4 s longer. A daily picture
  limit (40) and a `pictures` kill-switch attribute bound the cost. Whether Claude Haiku 5.5 on the EU profile takes
  images with JSON-schema output must be confirmed after deploy; until it works every look is `error` and Ask answers
  in words with "I couldn't look at your picture this time." (`HELP_LOOK_MODEL_ID` is the additive way out). The Mac
  app's native drop handler is off, so the page decides what a drop does: only Ask takes one.

## ADR-49 Still page changes, a compositor-only glide, and one top line under an overlay title bar

- **Context.** The owner (2026-11-19, the Mac app, macOS 27.2, see-through Liquid Glass): the menu highlight was smooth
  for two thirds of its slide and laggy for the last third; every page change made the whole window blink white and
  twitch; and the top was ragged: a white native title bar strip, then the menu, the setup card, the settings folders
  and the title plate starting 14, 18, 28 and 34 px down. The Mac app draws with WebKit (WKWebView); the earlier
  smoothness tests ran in Chromium only. Measured in headless WebKit and Chromium with the wrapper simulated: the page
  cross-fade (View Transitions) thinned every glass panel to 32 to 53 % for 100 ms and ended with a 35 to 118 ms stall
  at about 400 ms; the `page-in` fade left the new page transparent for 300 ms; the 460 ms spring reached the item at
  170 ms, overshot to 110 % and crept back; the glide also animated width and height and a separate `scale`.
- **Decision.**
  - *A page change is an instant swap* (CONTRACTS §20.16): no View Transition, no `page-in`, no panel fading in.
  - *The glide is FLIP on the compositor* (§20.13): new place and size at once, one Web Animation on `transform` from the
    old box, a 360 ms non-overshooting ease-out `cubic-bezier(0.22, 1, 0.36, 1)` with the stretch folded in.
  - *One top line* (§11.1): `--titlebar-h`, `--top-safe` and `--top-line` in tokens.css, read by every column. The
    folded setup list's pill shares the line from 940 px: the page starts on it and its first row leaves the pill room
    (`--todo-room`), the settings folders stick on it over the strip's bar.
  - *No see-through loading state* (§20.16): `useLoad` remembers each page's last result for the session, and first-visit
    skeletons carry the panel tint (in the cloud app a page's data takes a full round trip, which showed as a white
    sheet under the title on every page change).
  - *An overlay title bar on macOS* (§12.3): `TitleBarStyle::Overlay` + `hidden_title(true)`, `__CF_TITLEBAR__ = 28`, a
    transparent `data-tauri-drag-region` strip exactly over the 28 px band, and one runtime capability for the app's own origin:
    `core:window:allow-start-dragging` and `core:window:allow-internal-toggle-maximize`.
  - *WebKit* for the three specs that hold this (`nav-smooth`, `page-still`, `top-line`): the `webkit` Playwright
    project; CI runs it in the five `web-e2e (WebKit N/5)` shards, split by each test's saved time, on every pull
    request that touches the web and every night (docs/TESTING.md, "Which browser tests run when"; the B3 trim leaves
    out only the screenshots and part of the contrast matrix, never these). `nav-smooth`'s WebKit run is macOS only: on
    the Linux runners WebKit (GTK/WPE, not the Mac's engine) never started the glide's animation at all.
- **Alternatives.** *Keep the cross-fade but shorter*: still blends two pictures of the whole window and still ends with
  WebKit rebuilding the glass. *A transform-only page entrance*: the owner asked for the window to stay still. *Defer the
  slide until the new page has painted*: measured, it moved the late frames rather than removing them, and added a
  delay to every tap. *`traffic_light_position`*: depends on tao's inset maths; the system place is fine with a 28 px band.
  *The page one pill strip below the menu in pill mode*: the first build did this, and at the app's default window
  (1200 x 820, pill mode) the page sat 72 px below the menu, which is what the owner asked to fix. *A drag strip as
  tall as the top line (42 px)*: invisible, so a control that scrolled up into its lower 14 px moved the window
  instead. *Animating width for every glide*: needs the main thread; kept for the in-page bars with uneven options
  only, where a scaled pill squashed its round ends.
- **Consequences.** Page changes cost no animation at all. In headless WebKit the slide's last third has no frame over
  34 ms (was 35 to 118 ms); a new page's own layout can still give the main thread an odd 25 to 80 ms frame in the
  slide's first half, which a compositor animation does not show. The title bar change reaches the owner only with a
  new desktop build; until then the web part already lines every column up (the band is 0 without the new wrapper).
  Not measured on the real Mac window: the title bar height on macOS 27, and the slide's smoothness in WKWebView.


## ADR-50 MRR for a per-view creator: reported days ending on the newest reported day; pace is labelled; per-clip money only from same-report numbers

- **Context.** The owner (2026-11-19)
  asked for daily, weekly, monthly and yearly MRR filtered by app, Monthly first,
  and for how much each video earns. Only YouTube (and Facebook once its live check passes) reports money; days arrive
  2–3 days late and change at month end. TikTok, Instagram and X have no money API. ADR-47 forbids any guessed money.
  (ADR-49 is taken by an open change, so this is ADR-50.)
- **Decision.**
  - Periods are sums of stored `REVENUE#` days ending on the earliest newest-reported day across the counted apps,
    so every app covers the same days and nothing looks short because of the lag.
  - Daily MRR is the 30-day average over the days stored history covers (`coveredDays`, at most 30). Yearly MRR is
    Monthly × 12 (× 360 ÷ `coveredDays` while fewer than 30 days are covered), always called "at this pace", worked
    out only on the server, and never added to anything; "Last 365 days" is shown only once stored history covers it.
  - An app more than 6 days behind while another is current is left out and named (`behind`) rather than pulling
    every app's days back; the banner names only the apps whose check failed or that are behind.
  - Apps without a money API are left out with a visible note, never estimated. Currencies are never added together.
  - Per-clip period money comes from new YouTube `dimensions=video` reports over the same days, stored additively in
    `revenueWindows` with `SET` on the Post; only a window over the list's own days counts, and none while YouTube
    lacks the money permission. Per 1,000 views shows only when the money and the views come from one
    YouTube report and the views are at least 1,000.
  - The server works out every number; the web only formats them. The mock carries one copy of the rules, held to
    the server's by shared golden cases, and the CI guard blocks money arithmetic anywhere else in `web/src`.
  - Apps, period and sort are saved per device (`localStorage`, the address wins).
  - On phones and touch tablets the controls sit in a bottom-right dock above the tab bar, and Ask's home spot moves
    above the dock while that page is open. Wide screens get a sticky full-width glass band under the title with the
    controls at its right end (the page scrolls under the whole band, so it never covers content beside it).
- **Alternatives.** *The web fetching each app's days and adding them up*: five calls, money arithmetic in the
  browser and no single source of truth. *Ending periods on today*: every period would look 2–3 days short.
  *Estimating TikTok/Instagram/X money from views*: forbidden by ADR-47. *A chart library*: not needed for bars, and
  every one draws axes and gridlines by default.
- **Consequences.** YouTube is the only app counted on day one. History starts about 2–3 months before the first
  money run and grows from there, so comparisons and "Last 365 days" appear only once enough days are covered. The
  daily money run makes 3 more Analytics report sets. No infra changes; the Terraform plan is code updates only.

## ADR-51 Ask becomes a full assistant on Bedrock Mantle

- **Context.** The owner (2026-11-19) wants Ask to answer any question, on any topic, while always knowing his app and
  his own setup, to check today's platform steps on the web, and to take files (drop, paste, attach) and pictures he
  can mark in red. §19's "only reword a help answer" cannot do that, and the 29 s API limit cannot hold a model that
  searches and reads.
- **Decision.**
  - *Model*: Claude Opus 5.5 on Claude in Amazon Bedrock (the `bedrock-mantle` Messages API) **in-Region in
    eu-north-1**, through the official Anthropic SDK (`AnthropicBedrockMantle`), adaptive thinking at effort medium,
    streamed. Refusals retry on Opus 4.8 through the SDK middleware (Bedrock has no server-side fallbacks).
  - *Knowledge*: a generated, committed, secrets-filtered pack (the help corpus as an app map, the owner manual and a
    library index) behind the skills block, cached for an hour; the owner's live state after his question as a
    mid-conversation system message; read-only tools for library sections, his own data and app buttons.
  - *Web*: Bedrock has no server web search or fetch, so both are client tools in the worker: Brave Search API (key
    in Secrets Manager, saved by the owner in Settings) and a fetch that only opens URLs from this answer's results or
    his own words, behind an SSRF guard.
  - *Transport*: `POST /v1/help/asks` returns 202 and starts `cf-prod-ask` asynchronously; the answer streams back as
    `ask.*` events over the existing WebSocket (its id learned with `whoami`). The §19 path stays as the fallback.
  - *Files*: uploaded with presigned PUTs to `ask/{sub}/`, read once by the worker and deleted as soon as they are in
    memory (again in its `finally`); the API and the panel delete them when a question does not start; a 1-day
    lifecycle rule is the safety net.
  - *Review of 2026-11-19*: APP STATE (system weight) holds only enums, numbers, ids and Clip Factory's own words;
    outside words go through a tool as data. The typed-question refusal is narrowed to asking for his own stored
    values, and answers pass a narrow filter (high-confidence key shapes and his stored key) so general and Terraform
    answers stay intact; the wide filter stays on the pack, APP STATE and files. Each fetch has one deadline inside the
    answer's budget, tools run in parallel, a heartbeat keeps the panel's silence timer from firing, and the output
    budget ends with a tool-free last round instead of a cut.
  - *Markup*: a client-only editor that saves one flattened JPEG in place of the picture; the original never leaves
    the device.
- **Alternatives considered.** *Claude Fable 5.2*: not on Mantle, twice the price, long turns. *Converse with native
  docx/xlsx documents*: a second model API off the SDK path. *A Lambda Function URL with response streaming*: Python
  has no native response streaming (a custom runtime) and the CSP would need a new origin. *WebSocket only*: 32 KB
  frames cannot carry a question with history and files. *Inline base64 files*: the 6 MB Lambda payload and the
  WebSocket frame limit. *Claude Platform on AWS with server web search*: not EU in-Region, a new billing account and
  console. *Reserved concurrency 3*: this account cannot reserve any (the deploy would fail); the per-owner rate limit
  bounds concurrency instead.
- **Consequences.** One owner step for web search (a free Brave key) and possibly one for Bedrock model access in
  Stockholm. Cost is bounded per answer (time, rounds, tokens) and watched by a daily token alarm instead of a monthly
  cap. The Lambda zip now carries the Anthropic SDK and two compiled wheels for arm64. Bedrock support for some
  request features (eager tool input, document blocks in tool results, the fallback credit header) is unconfirmed until
  the first deploy; each has a switch or an automatic way out.

## ADR-52 YouTube from the cloud: PO tokens, one extraction per cut, a full download only as fallback, a file upload always one tap away

- **Context.** Two owner screenshots
  of a 1 h 41 min YouTube job: first "YouTube is blocking downloads from the cloud
  and your cookies did not help" at Find the video, then a failure at Cut the clips. YouTube flags datacenter
  addresses ("Sign in to confirm you're not a bot"); yt-dlp 2026.10.26 skips its `web` client without a PO token
  when cookies are given; cookies exported from a normal window are rotated by YouTube; our `--no-warnings` hid the
  warning that says so. Each clip's section ran a full extraction from the flagged address (10 to 30 calls for 10
  clips), and section downloads gave a 403 now and then even from a home connection.
- **Decision.** (CONTRACTS §29)
  - The bgutil PO token server runs in the agent container (loopback, supervised), with the plugin's script mode as
    backup; every YouTube call uses `player_client=default,mweb` and keeps yt-dlp's warnings.
  - Rotated cookies are detected and told plainly; Settings shows a private-window guide and checks the file before
    upload.
  - Cut the clips makes one extraction and reads every section from it; a 403-type failure refreshes it once; then
    one full download per job (1080 → 720 → 480 within the disk budget) and local cuts. Partial success is kept.
  - "Use a video file" on every failed link job opens New job with the file picker (the existing upload flow).
  - An optional proxy secret in Secrets Manager, read if it exists; never required, never created by Terraform.
- **Alternatives.**
  - *The Mac downloads it* (desktop app runs yt-dlp at home and uploads): yt-dlp, ffmpeg and Deno in the signed,
    notarized bundle (about 150 MB), and every YouTube change would need a signed desktop release. The file button
    gives the same home-connection result with no desktop release.
  - *A full download up front*: a multi-hour stream at 1080p is 10 to 25 GB and does not fit; sections are tens of MB.
  - *A required proxy*: the most reliable fix, but a cost and an account for the owner; kept optional.
  - *Script mode only*: a new Deno process per token; the server keeps tokens warm. *mweb only*: 360p.
- **Consequences.** The image grows by about 175 MB and runs a ~200 MB process. A job that falls back takes some
  minutes longer and needs disk for the full file. A token and fresh cookies raise the odds but do not guarantee
  passing the bot check from AWS; the file button and the proxy are the sure ways. Amends ADR-13.

## ADR-53 Ask answers the picture: screenshot rules, the setup guide as a tool, keyless official pages, no canned fallback, a model smoke check on deploy

- **Context.** On 19 Nov 2026 the
  owner sent Ask a phone screenshot of Facebook's **Edit profile › Manage connection**
  sheet and asked "What do I do now?". He got "Jobs working right now: 0 … Open Jobs". The assistant never ran: iOS had
  dropped the WebSocket while he was in Facebook, the panel waited 4 s, fell back to the §19 keyword help *without the
  picture*, and BM25 matched the one content word "now" to "Is anything running right now". Even with the model, the
  prompt had no picture rules, treated a guide checked on 16 Nov as the truth about Meta's screens, and could not read
  official pages without a Brave key. Some guide steps were also out of date (Facebook "full control", "Go live", the
  Instagram business portfolio, no hint for **Manage connection**).
- **Decision.**
  - *No fake answers.* A question with files never goes to the keyword help. Without files, the short help answers
    only a real match; open questions ("What do I do now?", "I'm stuck") are unknown in both retrievers. Otherwise
    the panel says plainly that Ask could not answer, keeps the picture and words, and shows **Try again**.
  - *Reach the model more often.* The panel wakes a dropped socket and waits 10 s more. Model errors before any words
    (access not enabled, throttling, 5xx, timeouts) retry once on Opus 4.8; the owner then reads a plain reason and
    the log says which.
  - *Pictures first.* New rules 12 and 13: name the screen, find the step with the new `read_setup_guide` tool (the
    picture wins over his ticks), say if it looks done, give the next taps and a `setup-step:{platform}:{stepId}`
    button that opens and lights that step. Picture and setup questions run at effort `high`.
  - *The guide can be wrong about other sites.* Rule 2 keeps KNOWLEDGE as the truth for Clip Factory's own pages only;
    for Meta, TikTok, Google and X, his picture and the official page win, and Ask says "Our guide is out of date
    here." with the source.
  - *The web without a key.* Anthropic's server web tools are still not on Bedrock (only the Claude API and Claude
    Platform on AWS, ruled out in ADR-51), so `web_fetch` now opens a fixed list of official documentation pages
    (exact host plus path prefix, never posts, Pages, forums or link shims; query dropped; every redirect hop stays
    official or on the same host; 3 per answer) and every page a setup step opens, with no key and no link in the
    chat, behind the same SSRF guard. The kill switch's `web: false` stops all of it except links he typed. Open search of
    any site still uses the owner's Brave key, mentioned at most once, at the end.
  - *Proof on every deploy.* `cf-prod-ask` takes `{"smoke": "ask"}`: the deployed model must say "red" for a tiny red
    PNG sent as an image block. deploy.yml's smoke job invokes it with the deploy role (which already has `lambda:*`)
    and fails the deploy otherwise. Only the main model counts. Until the owner's one-time Bedrock step, an access
    or model-id-not-found error only warns, so unrelated merges stay green.
  - *Guides re-checked on 19 Nov 2026* for Instagram, Facebook, YouTube and X (docs/SETUP_POSTING.md lists the
    changes and sources).
- **Alternatives considered.** *Moving Ask to Claude Platform on AWS for server web search and fetch*: still not EU
  in-Region and a second billing account (ADR-51). *Scraping a search engine's result pages without a key*: brittle
  and against most terms. *An AgentCore browser tool*: new infrastructure, availability in eu-north-1 unverified; left
  for later. *Adding `ads_management`/`ads_read` to Instagram's scopes*: only needed when the Page sits in a business
  portfolio with a Business Manager role; making the portfolio optional avoids that path without a scope change.
  *Switching Instagram to "Instagram API with Instagram Login"* (no Facebook Page): simpler for the owner, but a new
  OAuth flow and publisher; a later ADR.
- **Consequences.** The deploy warns when Bedrock has not let Clip Factory use Opus 5.5 in eu-north-1 yet (an owner
  step in the Bedrock console: Model catalog, use-case form, one playground message) and fails when the model cannot
  see pictures. Picture and setup answers cost more (effort
  high). Ask can be wrong about a Meta page that only draws with script; it then says it could not read it and
  works from the picture and the guide.

## ADR-54 Resume, don't fail

Checkpointed jobs, an independent heartbeat thread, and deploys that drain the agent.

- **Context.** The owner's upload (26 min, AV1 1080p60) stopped at Cut the clips, 79 %, with "Making the clips
  stopped partway. Tap Try again." That sentence came only from the job flow's missed-heartbeat path: the agent went
  quiet for 15 minutes during Cut. The job started at about 16:08 UTC, right after the PR #48 deploy updated the
  runtime (16:04:59 to 16:08:37). Likely causes, from the code and local measurements: (A) the container ran out of
  memory during Cut (two clips at once, each decoding the full-size source twice, and the render's tease-first
  `concat` holding every body frame: 0.94 to 3.48 GB measured as the tease moves later); (B) the deploy ended or
  orphaned the session; (C) heartbeats lost (the last-beat time was set before the send, so a failed send waited a
  whole 5 minutes). Whatever the cause, nothing resumed the job and nothing it had cut was kept.
- **Cause confirmed (read-logs run of 2026-11-19, window 15:45-16:45 UTC).** The job ran in one session on the new
  version (its session's log starts 16:07:55, after the image build at 16:06:31; no second `runtime.started`), so the
  deploy did not end it (B ruled out). Heartbeats went out on time at 16:07:58, 16:12:59 and 16:17:59 with no failed
  send (C ruled out). The session's log then simply ends at 16:21:47, during Cut, with no error, no traceback, no
  job outcome and no shutdown line: the container died or froze hard, not a graceful stop and not a Python error. The
  flow's heartbeat timeout fired at 16:33:02, 15 minutes after the last beat. That fits cause A, memory, best; no memory
  was logged then, which is why every beat now logs `agent.mem`.
- **Options.** Pin the agent to a runtime endpoint moved only after a smoke test (protects deploys only, not memory or
  a frozen loop); drain deploys (protects deploys only); resume from checkpoints (covers all three causes, and any we
  have not thought of). Bigger containers do not fix a frozen loop or a deploy.
- **Decision.** (CONTRACTS §30) Resume, don't fail: the flow resumes a stopped job on a new session from saved moments
  and clips, as long as each attempt moves it forward (up to 6 resumes; 2 without progress end it); heartbeats come from a thread that beats only while the loop is alive, every 2 minutes,
  with a 6-minute timeout, and log memory; SIGTERM tells the flow at once; the Cut step's memory is bounded; deploys
  wait up to 25 minutes for running jobs when the agent changes. The pinned endpoint stays a later option, only if
  the logs keep showing deploy kills.
- **Consequences.** A stop costs minutes, not the job; the owner sees "stopped" only when the job is stuck, and even then
  Try again picks up. A resumed job may cut again a clip that was half done; a clip that was being cut when two runs
  died is left out so the rest finish. Clip ids are kept across runs, so no clip is posted twice. The flow's first attempt keeps its
  operation names, so executions started before this change replay unchanged.

## ADR-55 The live status line: a small item of its own, from fixed templates

- **Context.** The owner wants the line under a job's progress bar to show, in real time and in one line, what the job
  is running right now, "commands or whatever it might be" (CONTRACTS §31). Until now the line was the job's `note`
  (§30), set only when a job was picked up again, and the step messages changed a few times per step.
- **Options.** (1) Write the line into the job item: every second would rewrite several KB (the `steps` array) and send
  that over every socket, 3 to 5 times the write units. (2) Show the real command lines: they hold paths, signed
  links and cookie files, and mean nothing to the owner. (3) A small `JOBLIVE#` item per job, filled only from fixed
  templates with number slots, throttled to one write a second when the words change.
- **Decision.** Option 3. The agent's `LiveStatus` fills templates from yt-dlp and ffmpeg progress, part counts and
  model calls, scrubs every value once more, and writes at most once a second plus a 30-second refresh, best effort.
  The broadcast carries it as `jobLive` with an allow-list of fields and a hash of the session (`run`) so the web can
  drop a line of an older run. Page loads get it attached to working jobs. The "commands" are a tiny monospace line
  such as `ffmpeg · 1080×1920 · 30 fps` or `Claude Fable 5.1 · thinking`, never a real command.
- **Consequences.** The line moves about once a second while a job runs, for well under a cent per job-hour. Nothing
  new polls. The stream filter gains one prefix in place (no replacement), and the item expires on its own by TTL, so
  no data of the owner's is touched. A screen reader hears only step and clip changes. The same line can later feed
  phone notifications without new agent work.


## ADR-56 Notifications through the Home Screen web app, not an App Store app

Web Push, the app icon badge and one replaceable notification per video instead of a native Lock Screen widget.

- **Context.** The owner wants notifications on his iPhone and to see from the Lock Screen what a video is doing (the
  step and the clip). A Lock Screen widget or Live Activity needs a native app with WidgetKit or ActivityKit, an Apple
  Developer account and TestFlight. The owner said no to an App Store app: he adds Clip Factory to his Home Screen from
  Safari and wants it to stay that simple.
- **Options.** (1) A native SwiftUI shell with a widget extension and APNs: real Live Activities, but a paid developer
  account, signing, TestFlight and a second app to keep up. (2) Web Push to the Home Screen web app (iOS 16.4+), the
  Badging API, and one notification per job replaced by tag. (3) Nothing outside the app.
- **Decision.** (CONTRACTS §32) Option 2. The VAPID key is generated by Terraform as an ephemeral value and written
  write-only to Secrets Manager (never printed, never in state, never destroyed). `cf-prod-notify` reads job changes
  from the stream and sends ready, stopped and picked-up notifications by default; step cards ("Cutting the clips ·
  step 7 of 10 · clip 3 of 10") only when the owner turns on Every step, at most every 2 minutes, all with the job's
  tag so they replace each other. The app icon shows how many videos are working. Settings says plainly that Lock
  Screen widgets only come with App Store apps.
- **Consequences.** Works on iPhone only from the Home Screen app, after a tap on Turn on. Each step card is a real
  notification (iPhone has no silent push); if a real iPhone shows that the same tag does not replace the card, Every
  step stays off by default and the important three still arrive. The Mac app needs a notification plugin in a later
  signed release; Mac Safari and Chrome work now. Push services see only encrypted payloads.

## ADR-57 Upload replaces Keep; the owner picks places per clip; no dropdowns, no extra options

**Corrected by ADR-60.** The "no preset, no options, button bar for TikTok" part below was a misreading: the owner asked
for a one-tap preset of his own settings and options per platform, and TikTok's rules ask for a dropdown. The Upload,
`platforms` and per-place Try again parts stand.

Upload to many places at once, nothing else to pick, inside each platform's rules.

- **Context.** The owner read the caption tab strip as a pick-one platform picker, saw X offered though X was not set
  up, and asked for "Upload" instead of "Keep", for any number of places per clip, and never "made for kids" (he
  swears in some clips). He also said no dropdown, and that goes for YouTube, TikTok, Instagram, Facebook and X. A first
  build added a "Use my settings" button, a "More details" panel with a category dropdown and switches, a "Who can
  reply" dropdown and a My settings page; a review showed that is the opposite of what he asked, and that a stored
  preset made YouTube ignore his saved privacy.
- **Options.** (1) Keep posting to Where clips go and only rename the button; (2) a per-clip destination list sent
  with Upload and nothing else; (3) (2) plus a stored preset and per-clip options.
- **Decision.** (CONTRACTS §33) Option 2: `platforms` on Confirm (additive; older clients work as before), `uploadTo` on
  the clip, Try again per place. No preset, no `options`: every place keeps its saved setup, so YouTube still follows
  `youtubePrivacy`, and YouTube's made-for-kids flag stays false. TikTok's Content Sharing Guidelines (updated 4 Aug
  2026) still require the creator to pick the privacy with no default from `privacy_level_options` (only "Only me"
  until TikTok audits the app), and to see Comments, Duet and Stitch off by default; so the TikTok sheet shows that as
  one bar of buttons (not a dropdown, the owner's word) with nothing picked, and stays visible on every TikTok upload.
- **Consequences.** One tap more for TikTok than the owner wanted, and Everyone cannot be picked at all until TikTok
  approves the app; everything else is one tap. Whether TikTok accepts a button bar in place of its "dropdown" is to be
  confirmed at app review. No table or infrastructure change; existing clips and posts are untouched.
## ADR-59 Mac fetches it: the owner's desktop app downloads what YouTube refuses the cloud

The desktop app gets the YouTube video on the owner's home connection and sends it to the job, up front for jobs
made in the app and as a fallback for every other blocked YouTube job.

- **Context.** YouTube blocks AWS addresses: "Sign in to confirm you're not a bot", cookies that run out, 403s while
  cutting (§29). The PO token and cookies help only sometimes, and the owner wants no technical steps. His Mac is on a
  home connection YouTube does not block, and he usually has the app open when he starts jobs.
- **Options.** (1) A paid residential proxy: monthly cost, still blockable. (2) Ask for a video file every time:
  works, but it is the manual step he wants gone. (3) The desktop app downloads the video and uploads it to the job.
  For (3), the tools could be bundled as sidecars (about 200 MB more per installer, a full signed release and a
  "Restart now" for every yt-dlp bump, and not notarized anyway) or downloaded at first use from our own signed
  manifest.
- **Decision.** (CONTRACTS §35) Option 3, up front and as fallback, sharing one path: the job waits (status running,
  no compute) on a 24 h durable callback; the desktop window's page claims it, the app downloads at the best rung that
  fits the disk and PUTs 64 MB parts straight to signed S3 addresses; the API completes the upload and the callback,
  and the job goes on as an upload. The tools are pinned in `desktop/tools/tools.lock.json`, checked in CI against
  upstream's sums and the lock, published to our CloudFront, and the manifest is signed with a new ed25519 key whose
  private half lives only in the GitHub secret `CF_TOOLS_SIGNING_KEY`; the app checks it with the built-in public key.
  The page gets four commands for its own origin only, never a shell or the file system.
- **Consequences.** No extra running cost and no cookies. A job started on a phone with the Mac closed waits up to 24
  hours (the owner is told after 2 minutes) instead of failing at once; Use a video file stays one tap away when it
  fails. A whole video at up to 1080p goes over the owner's upload link, where the cloud fetched only the clips'
  sections. Tool bumps ship without an app release; the app shell change needs one "Restart now". The job flow's
  execution timeout grows to 41.5 h.


## ADR-58 Deleting a job: a hard delete behind a client-side Undo, posted clips never touched

- **Context.** The owner wants to delete jobs (failed ones, finished ones). A job owns working files (gigabytes of
  audio, picture parts and checkpoints) and clips, some of them posted on five platforms with numbers the learning
  relies on. A running job has an agent container and a durable flow that keep writing to it.
- **Options.** (1) A server-side soft delete (`deletedAt`, hidden from every read, a TTL purge later): Undo works on
  every device, but every read must filter it, list pages come back short, and the purge needs a scheduled job or a
  stream consumer with S3 rights (new infrastructure). (2) A hard delete sent after the 8-second Undo the app already
  uses for Stop job and Throw away (§16.8, §12.3). (3) A hard delete with only a confirm.
- **Decision.** (CONTRACTS §34) Option 2, behind one question that says exactly what happens. The server delete is
  ordered so it is safe to repeat: fence the job with a new `sessionId` (the agent and the flow already condition every
  write on theirs), stop the run outright, delete thrown-away clips and, only when the owner turns it on (off by
  default), the clips still in Review, then the files except the kept clips' folders, then the job. Kept and posted
  clips, their posts and numbers are never deleted: deleting a job is housekeeping, not taking anything down. The
  Review-clips switch is off by default because those clips have not been looked at yet; Undo covers a slip, the
  switch covers intent.
- **Consequences.** No infrastructure change. The Undo lives on the device that deleted (another device sees the job go
  when the delete is sent, 8 seconds later); a tab closed inside the window still sends it (`pagehide`, `keepalive`),
  and if that request is lost the job simply stays, never half-deleted. A clip whose job is gone keeps working and its
  "See the job" link says the job is gone. Select's Pick all failed picks the failed jobs loaded on screen, not older
  pages.


## ADR-60 One simple Review card: Use my settings, one row per place, TikTok's dropdown

Two taps for a standard upload; each platform's options in its own row; TikTok's privacy from a dropdown.

- **Context.** After ADR-57 the owner saw two platform bars on one card (the Upload to chips and the caption tab bar)
  and asked what the difference was. What he wants: tick the places, one button for his settings, a dropdown per
  platform (TikTok paid partnership, for example), one button to upload. ADR-57 had also removed the preset he asked
  for and replaced TikTok's privacy dropdown with a button bar, while TikTok's Content Sharing Guidelines ask for the
  privacy "from a dropdown" with no default.
- **Options.** (1) Keep the tab bar and add a preset button; (2) one collapsed row per ticked place holding its words
  and options, a server-side preset applied by one tap, and TikTok's controls in its row; (3) auto-apply everything,
  TikTok included, with no tap.
- **Decision.** (CONTRACTS §36) Option 2. `settings.postPreset` (additive, per owner, defaults: the most reach, never
  made for kids; the preset can never say made for kids) edited in Settings › Posting › My settings; confirm gains
  optional per-clip `options` for YouTube, Instagram and X, stored as post options and read by the publishers before
  the preset. YouTube, Instagram, Facebook and X use the preset from the start; TikTok's choices go on only with the
  owner's tap on Use my settings (his own action, as TikTok requires), so option 3 is out. TikTok's "Who can see it" is
  the app's own dropdown with no default, Everyone first. The caption tab bar is gone. The Ask launcher fades whenever
  it touches Upload or Use my settings.
- **Consequences.** A standard upload is Use my settings, then Upload to 4. The TikTok sheet stays for Library's Try
  again only. No table or infrastructure change: the preset is one more attribute on the settings item, written only
  when the owner saves; existing settings, clips and posts are untouched, and older clients post exactly as before.

## ADR-61 Chat hype from replay where it is public, from the picture where it is not; never a reason to fail

- **Context.** The owner asked that a streamer's chat scrolling very fast, or flooding with one word, count as a sign
  of a viral moment. Chat is the crowd's loudness spike, but it lags the moment by a few seconds and is noisy (raids,
  giveaways, sub trains, bots, chat-only memes).
- **Options.** (1) Twitch Helix: has no VOD chat. (2) Paid third-party scrapers: cost, and chatter data leaves our
  control. (3) Twitch comments by cursor: needs a `Client-Integrity` token; we will not make or replay one. (4) OCR of
  on-screen chat: too costly for a speed signal. (5) Fold chat into `Signals`: it would bring the picture rules into
  the prompt when only chat exists. (6) Public replays where they exist (YouTube live chat via yt-dlp, Twitch comments
  by time offset, one Kick probe) plus a cheap chat box speed meter on the picture we already decode.
- **Decision.** (CONTRACTS §37) Option 6. Chat is its own optional field (`Brief.chat`, `chat.json`), shifted back by
  a lag learned from the loudness spikes, with code-level flags for raids, giveaways, subs and bots, and a skill block
  for what code cannot see (memes unrelated to the screen). Twitch GraphQL is undocumented and a terms grey zone: read
  only, low rate, offset paging only, stops for good on any integrity check, with a kill switch.
- **Consequences.** Twitch chat goes quiet if Twitch extends integrity checks to offset paging; Kick from AWS is
  nearly always blocked, so Kick and uploads mostly rely on the chat box; Mac-fetched or blocked YouTube jobs get no
  replay. The chat box finder can miss odd overlays (then there is no chat, which is safe). Bedrock cost under $0.05
  a job; the image grows by numpy. No infrastructure or owner data change.

## ADR-62 Content Rewards: the official sign-in through the desktop app's loopback door, sending from the cloud, a reminder when it can't

- **Context.** The owner joins
  paid clipping campaigns on Content Rewards (CR) and wants Clip Factory to follow each
  campaign's rules and send every clip so it can earn, in 3 steps per campaign (5 at most), kid-proof from setup to
  getting paid. A post earns only if it is sent within 30 minutes of going live, from an account linked inside CR,
  and only once, to one campaign. The local app tried this with browser automation in a signed-in Chrome: 9 Shorts
  posted on an $8,500 campaign, 0 of 7 links sent (a declined application it could not read, a pop-up over the page,
  TikTok drafts with no public link). Whop's terms ban scrapers and CR's older clipper terms banned automated
  posting. Since October 2026 CR has an official MCP server with a person's OAuth sign-in (a pilot) whose
  `create_my_submission` sends your own post "the same as the creators app", but its OAuth server only takes
  `http://localhost` / `127.0.0.1` redirects (no https), its refresh token is single use and rotates (a reuse more
  than a few seconds later ends the connection), it lasts 30 days unused and 90 days at most, and any request with an
  `Origin` header gets 403.
- **Options.** (1) Browser automation of contentrewards.com (the local app's way): breaks on the first pop-up, can't
  tell a declined application, against Whop's terms. (2) The undocumented public JSON for everything: read only, no
  way to submit, robots.txt disallows `/api/` for crawlers. (3) CR's REST API: brand and agency keys only, not for a
  clipper. (4) The official MCP sign-in, with the redirect landing on a one-shot `127.0.0.1` listener in the owner's
  desktop app, the code exchanged and every token kept by the cloud, and every MCP call made by Lambda. (5) The same
  sign-in run entirely on the Mac (tokens and calls in the desktop app): phone uploads could not send while the Mac
  sleeps, and the 30-minute window would depend on the Mac being on. (6) No sign-in: after each post, remind the
  owner to paste the link himself.
- **Decision.** (CONTRACTS §38) Option 4 with option 6 as the fallback. Clip Factory registers itself with CR (RFC
  7591, `client_name` "Clip Factory", five fixed loopback redirects `http://127.0.0.1:47811–47815/`, no secret); the
  Mac app's narrow `cr_connect_*` commands (app origin only; macOS only, Windows answers `unsupported`) open the door
  for at most 5 minutes, open CR's sign-in in the system browser, take only `?code&state` (+ `iss`; the state must
  match the URL it opened), show "Done, go back to Clip Factory" and hand the code to its own page, which posts it to
  the API at once (the code lives 60 s). The API exchanges it with PKCE S256 (the verifier derived from the signed
  state, never stored) and keeps the token only in Secrets Manager (`cf-prod/platforms/contentrewards/token`, created
  at runtime under the existing prefix and grants). Exactly one process ever uses a refresh token: the §17.6 lease
  on `CRCONN`, taken only with 20 s of Lambda left, an immediate single retry of the same token when an answer is
  lost, the secret read by the `VersionId` recorded on `CRCONN` (never a stale copy), put-only writes (a refresh can
  never re-create a disconnected secret), and Connect and Disconnect under the same lease. The clip flow sends each
  campaign post right after it is live and public (`idempotency_key` = the post id, frozen with the URL and campaign
  id on the first try), retries every minute until 25 minutes after posting, then stops; these steps never fail the
  clip flow. `cf-prod-stats` follows membership, reviews, views, proof reminders and money on its 15-minute tick
  (money paged to the end with a watermark, so a total is always CR's whole number). When sending is not possible (no
  sign-in, the pilot refused the write scope, an older campaign closed to apps, an error that isn't the owner's, or
  the 25 minutes ran out) the owner gets a notification "Send this to Content Rewards now (N min left)" that opens the
  clip with one "Copy and open" button. No browser automation anywhere; the public campaign JSON is read only when
  the owner acts (add, Check now, opening a stale card, a job's start), never on a schedule, rate-limited and cached.
  Claude turns the brief into rules (the local app's RULES_SCHEMA, ported) in `cf-prod-campaigns`, a Lambda with no
  secret access; code checks every field (verbatim from the brief for anything that reaches a caption, the screen or
  a link; fixed disclosure words; caps on tags; CR's own toggles can only add stops). Pay, budget, status and
  platforms come only from CR's own fields; pure-code gates (the local `ruleCheck.js`) decide the stops. Campaign
  clips go up public, never made for kids, with paid partnership on where the platform's API has it, the disclosure
  ("#Ad") first in the caption, the required tags, "Paid partnership" on screen for 3 seconds and the logo in the
  band above the picture. CR is a separate connection, never a sixth `Platform`, and money from CR is shown only as CR
  reports it (§25 extended; "paid" is allowed only next to CR's paid payouts). The whole feature ships switched off
  (`content_rewards_enabled = false`) and is turned on by one line once every part has merged (done: the switch PR
  #88, 21 Nov 2026, so it is on).
- **Consequences.** The owner signs in on the Mac once and again at least every 90 days (a week's warning); after
  that everything runs in the cloud, so a phone upload is sent too. CR's pilot may refuse the write scope at first:
  then Clip Factory reads campaigns and money and reminds him after each post (and every 3 days to try Connect
  again), and the setup card offers the ready email to CR support; if CR refuses apps entirely he says "It says
  Submit clip" and pastes the rules once per campaign. The alpha API can change: the client tolerates unknown fields
  and values, a daily keep-alive refresh shows breakage early, and unexpected errors go to CR through
  `send_feedback`. Previews of not-yet-joined campaigns can be up to an owner action old (the card says "as of").
  TikTok campaign clips wait for TikTok's audit (private posts can't earn). Instagram and Facebook carry the
  disclosure in the caption and on the video only. The existing platform-secret grants are wider than CR needs
  (`cf-prod-money` and `cf-prod-hooks` can reach the CR token; written down in SECURITY.md). Additive only: new sort
  keys (`CRCONN`, `CRSTATE#`, `CAMPAIGN#`, `CRSUB#`, `CRMONEY`, `CROWNERS`), new attributes, a new media prefix
  `campaigns/`, runtime secrets, one new Lambda `cf-prod-campaigns`, two widened stream filters; nothing that holds
  the owner's data is replaced. One signed desktop release ("Restart now").

## ADR-63 Content Rewards follow-ups: one fit check, a new copy, one 30-day total

- **Context.** After approving §38 the owner asked (2026-11-21) for three things: the Connect steps checked so they are
  very simple and in time order, with a pleasant choice between campaign clips and the normal clips he makes today;
  all his money from every place, Content Rewards included, in one place; and to know before uploading whether a clip
  can earn on a campaign he joined, so he never sends one that can't. Content Rewards (CR) checks a post when it is
  sent: from an account added inside CR, never sent before, live for less than 30 minutes; a post belongs to one
  campaign forever; rejections rest on the written brief; the same final clip in two campaigns is rejected as a
  reused edit; CR's disclosure page wants "#Ad" first and a text on the video at the start. The brief is free text
  that Claude reads into `CampaignRules`, with an `uncertain` list. Of the five platforms only YouTube (and Facebook,
  once checked) report money to apps; TikTok, Instagram and X report none; CR reports its balance and payouts but not
  what left the balance for Whop.
- **Options.** Where the fit runs: (1) in the web (fast, but Confirm could not trust it, and the rules would live in two
  languages); (2) in the agent at render time (it knows the video, but not later changes: membership, budget, places,
  posts); (3) one pure function in the API over stored items, computed on every read, used by the Review card, Confirm,
  Try again and the copy route, with the web re-checking only what changes while he types or taps; (4) results stored
  on the clip (stale the moment a campaign or a connection changes). A normal clip that could earn: (a) turn it into a
  campaign clip in place (posts with #Ad and the paid switch), which misses "Paid partnership" on the video and the
  logo that briefs and CR's disclosure page ask for, so it would be rejected; (b) a new campaign clip of the same moment,
  re-rendered with the campaign's rules, the original left as it is; (c) only "Make new clips for this campaign" (new
  moments). A video from a channel whose name doesn't match the campaign's: (x) block it (the match is by name and can
  be wrong, and §38.13 lets the owner decide); (y) "I couldn't check", with "no" only for exact facts (a link outside
  the campaign's own videos, a ruled-out site). Money: (i) add CR's numbers into the MRR cards (they are platform
  estimates by day; CR's are payouts in rounds); (ii) keep CR only in its own part (§38.7: two places to look); (iii)
  one "All your money" card with one 30-day period: each platform's reported rows in those days and CR's paid payouts
  dated in those days, one total per currency, and plain "Not available from …" rows.
- **Decision.** (CONTRACTS §39) Option 3: `contentrewards/fit.py`, pure, from stored items only (never CR, the public
  JSON or the network), each rule an item with a state (`ok`, `fix`, `remake`, `todo`, `no`, `check`, `note`), a verdict
  (`fits`, `fixable`, `wait`, `doesnt_fit`, `cant_tell`) and `canUpload`/`canRemake`; uncertain rules are "I couldn't
  check", never a pass; a held, paused or re-read campaign is "Wait a little", not "can't earn"; Confirm and Try again
  refuse a campaign clip with a `no`, `remake` or `todo` item, with the item's words, and a campaign post waiting for a
  reconnect is not released by itself (it waits for Post now and the same check). Option (y) for the channel. Option
  (b) with (c) as its fallback: `POST …/campaigns/{id}/remake` reserves the copy on the original clip first (a double
  tap makes one), then makes a one-clip campaign job from the same source and moment (A's campaign checks, rules
  snapshot and logo copy), cut from the original's kept video when it is there; the agent skips finding moments for
  it, and a moment can earn on one campaign only; the copy waits behind `cr_remake_enabled` (default off) until the
  agent's part has merged (done: its switch PR #93 turned it on). Option (iii): `GET /v1/money/everywhere`, pure on the server, CR's paid payouts kept by day
  (`CRMONEY.paidByDay`, filled once for older owners by a day scan that never changes the paid total); the card is the
  first on the Money page with the biggest number, and the MRR cards stay platform-only and say so. The normal way is
  frozen: Home's form at `/` and the Review card of a clip with no campaign keep origin/main's controls and taps (5 to
  upload), enforced by click-count tests; the campaign way always starts from a campaign and is named "Make campaign
  clips". The Connect steps keep their order (account, accounts added inside CR, Connect), each with its answer button
  right under its Open button, a "Yes" shortcut for someone already set up, and a way back to the page he came from.
- **Consequences.** The owner sees on every Review card whether a campaign clip can earn and fixes what Clip Factory can
  fix in one tap (tags and #Ad are put back by the upload anyway); a clip that can't earn can't go up the campaign way.
  A normal clip that could earn gets one quiet offer and a new copy in about 3 minutes, right below it on Review; he is
  told to upload the copy (both on one channel could look like reused content, §39.6). Language and source checks are
  only as good as the stored source fields (`sourceLanguage`, `channelKeys`); unknown or unmatched is "I couldn't
  check", so a clip from a wrong channel can still be sent and turned down. "All your money" adds an estimate
  (YouTube) and paid money (CR) over the same days, tagged as such, never across currencies; what left CR for Whop
  stays "not available". A brief that asks for its own overlay becomes a hard stop (`overlay_needed`). Additive only:
  new attributes on `JOB#`, `CLIP#` and `CRMONEY`, one api env var; no table, index, bucket, secret or Lambda changes.

## ADR-64 Get paid: payout records count as "sent to your bank", statuses say how they are known, the bank waits for the owner

- **Context.** The owner asked (2026-11-21) whether Clip Factory shows exactly what he earns on YouTube, TikTok,
  Instagram, Facebook, X and Content Rewards; for a step-by-step payout setup per place, "the same system" as Set up
  posting; for a status per place that tells him money can reach him, or that it can't although he is allowed to
  earn; and for the exact total that reached his bank accounts, per place. He lives in Sweden. Research (273 claims,
  skeptic-checked) found: YouTube's AdSense Management API (`adsense.readonly`) reports the account state, holds and
  every payment Google sent, but nothing about the bank, tax, ID or PIN; Whop's API, with a user sign-in, reports
  payout methods, the ID check and payouts Whop sent; Meta, TikTok and X report no payout status or payouts at all
  (X pays through Stripe Express, which only X can read); TikTok's Creator Rewards isn't open in Sweden; X's Original
  Content Rewards excludes automated and reuploaded posts; Meta's earnings metrics are undocumented in unit and
  currency. Only a booked bank credit proves arrival, and the only free self-serve bank route for a private person in
  Sweden (Enable Banking, restricted mode) has a grey area in its terms. ADR-47 says "payouts are only on the
  platform's payout page" and forbids "paid" wording and typed-in money.
- **Options.** Payouts: (a) keep ADR-47 as it is, links only; (b) show the payments AdSense and Whop report, worded
  as what they are, "Sent to your bank by Google/Whop"; (c) also work out "sent" as paid minus balance (a
  calculation, refused). The places with no API: (i) let him type his earnings and payouts, labelled "You typed
  this"; (ii) keep "Not available from X" with where to look, and let the bank show what really arrived. Statuses: (x)
  ticks only; (y) signals only (four places would say nothing); (z) signals where they exist, his ticks elsewhere,
  each labelled with who said it, signals beating ticks. Where: inside Set up posting (it would change the five-row
  to-do list and the "n of 5" ring) or its own Get paid area plus a card on Money. Storing ticks: `SETUP#.stepsDone`
  (it would move the to-do rows) or a new `GETPAID` item. The bank: Enable Banking, a monthly bank file, payout emails,
  or nothing new.
- **Decision.** (CONTRACTS §40) (b): AdSense `payments` and Whop `completed` payouts are shown as "Sent to your bank
  by Google" / "by Whop", tagged "YouTube says" / "Whop says", with when they should arrive; "Reached your bank" is
  kept for bank-booked credits only; ADR-47's ban on "paid", "received" and "actual" next to an amount stays. (ii):
  no typed-in money anywhere; Instagram, TikTok, X and Facebook say "Not available" with where to look; Facebook's
  estimate stays "coming soon". (z): one pure status function on the server over stored items, eight statuses
  (on hold, not allowed yet, can get paid ✓, not set up, checking, can get paid (you said it's done), Clip Factory
  can't check, not started), never "Live" without a signal or a tick, a hold first, YouTube's own "not in the Partner
  Program" above his ticks. "Not set up" is red only when a signal says a payout part is missing ("Not set up
  (YouTube says)"); a missing tick gives the calmer "Not set up yet", because a creator who is already paid but hasn't
  ticked must not be told money can't reach him. A payout reading counts only when it is fresh (connected, first read
  done, checked within 48 hours), so a stopped or failing reading never keeps saying "YouTube says". The place page's
  only vermilion is the one next step, and a step that costs money (X Premium) is never it. A Get paid branch in Settings › Posting with one card and one step page per place, in the setup
  cards' look, and a status-only card on Money; Content Rewards reuses §38.7's steps and ticks; Get paid never joins
  the setup ring or the to-do list; ticks live on a new `GETPAID` item. Two new, separate, optional read-only
  connections: "Allow payment reading" for AdSense (its own token, because the AdSense Google account can be another
  one; never merged into the YouTube connection) and "Connect Whop" through the owner's own Whop app (a public PKCE
  client; rotating refresh tokens under a lease as Content Rewards' are; behind `whop_connect_enabled`, default off).
  Both are read by `cf-prod-money`'s daily run and Check now; tokens in Secrets Manager under `cf-prod/platforms/*`,
  made at runtime; no IAM, table or Lambda change. "Stop payment reading" deletes Clip Factory's AdSense token and
  never calls Google's revoke, because Google's revoke ends every scope the user gave the app and would also end the
  YouTube connection when it is the same Google account. The bank part is defined but not built: a source-agnostic deposit
  shape, matching by payout records, learned payer names and his taps (never a typed number), least data, and the
  consent states, waiting for the owner to choose Enable Banking or a bank file (or nothing). Facts fixed in
  `config/monetization.json`: X's programme is Original Content Rewards in Creator Studio, Creator Rewards is not open
  in Sweden, YouTube's 2027 rules cite answer 12843009; and X's `subscription_type` "None" now means "X didn't share
  this", not "no Premium" (X's field doesn't know its newer plans).
- **Consequences.** YouTube can show "Can get paid ✓ (YouTube says)" only after Google's first payment, and a hold the
  day AdSense reports it; before that, and on every other platform, the status rests on his "I did this" and says so.
  "Sent to your bank" can differ from what his bank books (fees, conversion, returns, days in transit), and Whop's
  total covers all his Whop money, not only Content Rewards; the words say both. X's card warns that clips Clip
  Factory posts probably won't earn there. Whop's part depends on Whop letting a personal user make an app and read
  payouts (not live-tested); until the switch is on, Content Rewards' "sent" stays "not available". "Reached your
  bank" stays unknown until the owner picks a bank source. Additive only: new sort keys `GETPAID`, `PAYCONN#`,
  `PAYSTATE#`, `PAYOUT#`, new attributes, two stream filters updated in place, one api env var; nothing that holds his
  connections or saved data changes.
- **Amended by [ADR-82](#adr-82-your-bank-enable-banking-restricted-mode-read-once-a-day-keep-only-matched-app-money)
  (2026-11-22).** The owner chose the bank source: Enable Banking, restricted mode (option A). The bank part is no
  longer "defined but not built"; the placeholder's payer name, account `{bank, last4}` and plain-hash id are replaced
  by keyed hashes and minor units (CONTRACTS §40.5).

## ADR-65 Campaign finder: Content Rewards' public pages read politely, joining stays the owner's own tap

- **Context.** The owner asked (2026-11-21) whether he can find campaigns and join them by requirements he sets, once
  Content Rewards (CR) lets Clip Factory sign in. CR's official MCP server (23 tools, API version `2026-10-01`) lists
  the campaigns he joined, sends his posts and reads his money, but has **no tool to browse Discover and none to join or
  apply**; its REST API is for brands. Joining also accepts that campaign's terms, a choice only he can make. CR's
  robots.txt allows crawlers everywhere except `/api/…` and a few account pages, and names a `sitemap.xml` that lists
  every public campaign page with a `lastmod` (which is only the date the campaign was first listed: it never moves on
  edits or status changes); each campaign page is server-rendered and carries the same campaign object as the
  undocumented `/api/campaign/campaigns/{uuid}` JSON. The full Discover list comes only from
  `/api/campaign/campaigns/discover` in the browser. CR's Terms say nothing on reading public pages; Whop's Terms forbid
  automated access to Whop's own service, creators agree to Whop's terms through CR's (Creator Terms 3.2), and Whop's
  guidelines can hold back the payouts of accounts that use bots, scrapers or crawlers; ADR-62 already rules out browser
  automation and reading `/api/…` on a schedule.
- **Options.** (1) Drive CR's site with a robot to search and join: against Whop's no-bots terms, it breaks on the first
  pop-up, and it would accept a brand's terms for him. (2) Wait for an official search-and-join tool: nothing for him
  today. (3) Read the `/api/…` Discover listing on a schedule: one request gives 50 campaigns, but robots.txt asks
  crawlers not to, and ADR-62 says no. (4) Read only what robots.txt allows (the sitemap, then each campaign page), a
  few times a day, one page at a time, capped, cached and backed off, from a Lambda with no secret; match his
  requirements in pure code; he joins on CR with his own tap; Clip Factory adds the campaign in one tap, or by itself
  once its sign-in sees the join in `list_my_campaigns`. (5) Only a link to CR's filtered Discover page: no match on his
  places, money left or what Clip Factory can make, and nothing to tell him when a new one appears.
- **Decision.** (CONTRACTS §41) Option 4, with option 5 kept as "Look on Content Rewards yourself" and option 2 asked
  for: a signed-in owner can send CR one fixed feature request through MCP `send_feedback` with one tap. The finder
  reads `robots.txt` once a day and honours it on every request, `sitemap.xml` once a look and at most 40 campaign pages
  a look (at least 1 s apart, 100 s at most), every 6 hours plus a rate-limited "Look again now", never more than 6
  reading looks a day (counted when a look starts, so a crash can't cause extra looks), with a 429/503/403 backoff and a
  `blocked` state; it re-reads live campaigns every 2 days and the rest every 14 (the sitemap's `lastmod` can't say what
  changed); it never reads `/api/…`, Discover, group, invite or Whop pages, images or other creators' data. Every read
  is anonymous and can't be linked to his CR or Whop account: only from AWS, never his Mac, the desktop app or his
  browser, a shared cache, `User-Agent: ClipFactory/1`, no cookies, no account id; if CR or Whop asks Clip Factory to
  stop, the switch goes off the same day. It runs as a new action of `cf-prod-campaigns` (no secret, no CR API call),
  started by the existing `cf-prod-stats` tick: no new Lambda, schedule, secret or grant. One pure function decides each
  match from CR's public fields only (pay per 1,000 views with geo rates, places, money left, open or apply, category,
  language) and refuses only what the public page shows (drafts first, its own sound, including a description that says
  a sound must be used, its own overlay, slideshows, almost no money left); a brand that counts only some countries'
  viewers gets a watch-out line; whatever the page can't tell is said as "I can't tell…", never as a pass. Its defaults
  are chosen for him: at least $1.00 per 1,000 views, the places he set up, "Some left" of the money (at least 25% of
  it: a percent, so big campaigns with thousands of dollars left stay in), only campaigns anyone can join. Rates and
  money left are CR's own numbers, tagged so; nothing estimates what a clip would earn. At most one notification a day, and never right after he asked.
  Joining stays his tap on **Join Campaign**, and the page says so plainly ("You join each campaign yourself on Content
  Rewards."); "I joined: add it" uses §38's add with the link it already has, and while Clip Factory can't read an open
  campaign's rules the same step takes his pasted rules; once signed in, a listed campaign he opened from the finder in
  the last 48 hours is added by itself (never one he removed) and its "You're in!" comes as for any campaign. Every
  match keeps its "Open on Content Rewards" button; only the open one is vermilion. It ships behind `cr_finder_enabled`
  (default off) and is turned on by one line once every part has merged (done: its switch PR #136 turned it on on
  22 Nov 2026).
- **Consequences.** From the Find page to making clips: 2 taps of his own once signed in (open it, then "Make clips for
  this campaign" after the rules are read by themselves) plus CR's **Join Campaign**; 4 today, before CR's pilot yes
  (open it, paste the rules he copied on CR, "I joined: add it", "Make clips for this campaign") plus **Join Campaign**
  and the copy on CR; no search and no copied link. Open campaigns still hide their rules until he joins, so a match can
  later meet a §38.4 stop; Clip Factory reads the rules right after the join and the fit check (§39.3) guards every
  upload. The first full look takes 3 to 5 days (all 766 campaign pages at 40 a look, newest listings first); money left
  can be up to 12 hours old ("as of" shown). The finder depends on CR's page format and on CR keeping these pages open
  to crawlers: a format change shows "I can't read Content Rewards' campaign pages right now", a robots.txt change or a
  block stops it by itself, and "Look on Content Rewards yourself" always works. Additive only: the owner item `CRFIND`,
  the shared cache under pk `CRPUBLIC` (with TTL), one env var on three Lambdas and one stream-filter prefix; nothing
  that holds the owner's data is replaced or destroyed.

## ADR-66 TikTok for everyone: the owner posts it in TikTok himself, Clip Factory hands it over and counts it

**Context.** TikTok's API keeps an unaudited app's posts "Only me" on a private account, and its review and Direct Post
rules turn down personal tools ("Apps must not be for private or personal use"; "Not acceptable: A utility tool to help
upload contents to the account(s) you or your team manages"). The owner wants public TikTok posts now. The TikTok API
for Business would need a Business account, which Creator Rewards does not pay.

**Decision.** A manual hand-off (§42): the share menu on a phone, the file and TikTok's own upload page on a computer,
the caption copied on the same tap. The owner posts in TikTok, picking Everyone, then marks the clip posted, with the
post's link when he has it; the link's video id puts the post on the normal stats poller. Review, Use my settings and
TikTok's API row stay as they are, so the API path is ready if TikTok ever approves.

**Consequences.** No TikTok rule is touched: TikTok's posting API is not used for these posts, and the owner posts with
TikTok's own app. Everyone needs a public account, on which Clip Factory's own TikTok upload is refused until the audit,
so that row fails with a sentence that points to Post it yourself (no "make it private", no Try again) and offers the
button there. Numbers come from the post found on the connected account (`video/list`) or a pasted link, then
`video/query` as for any public post.

- **Amended by [ADR-86](#adr-86-no-manual-tiktok-sheet-the-mac-is-the-only-way-to-tiktok-until-tiktok-approves-the-app) (2026-11-22).** The hand-off sheet is gone from the web: his Mac
  posts TikTok (ADR-83). The routes (`…/tiktok/posted`, `…/file`) and every stored field stay; the only owner-facing
  part left is the inline Add link on a post he or his Mac made without its link.

## ADR-67 New built-in skill parts are offered to the owner's copy, never written into it

- **Context.** §37 added a Chat block to the built-in `viral-clip-editing`. An owner who had made his own copy of that
  skill does not get it, and his rule is that his own edited text never changes without his say.
- **Options.** (1) Do nothing: his copy never learns chat. (2) Rewrite his copy on deploy: changes his words. (3) A
  three-way merge of his copy with the new built-in: heavy, and still edits text he did not see. (4) Version each
  later part of a built-in, spot a copy that lacks one, offer it with a preview, add only that part on his tap, with
  an exact Undo, and meanwhile give every model call the built-in's part as a separate note.
- **Decision.** (CONTRACTS §44) Option 4. One pure module, the same file in the API and the agent, finds copies by
  shared lines and places the part before "Skip these"; the item remembers what was added (for Undo) and Not now.
- **Consequences.** Chat hype works before he taps Add. A heavily rewritten copy (under 30% of the built-in's lines)
  is not seen as a copy and gets no offer or note; the built-in itself is always in the block anyway (§18.1). Each
  future built-in part needs a `SECTIONS` entry. Additive item fields only; no infrastructure change.

## ADR-70 Workspaces: Lamo Clips is the built-in workspace, new workspaces live in partitions of their own

- **Context.** The owner asked (2026-11-21) for a second studio, Clips Funded, inside the same app and sign-in, with
  its own screens, content, jobs, settings and social accounts, and made protecting the existing app the highest
  priority: no renamed tables, attributes or resources, no change to how Lamo Clips looks or works. Every Lamo Clips
  item sits under `USER#{userId}`; the live-update and notification streams forward items by sort-key prefix; the
  stats poller follows `gsi2`; `posts.account_items` reads every `ACCOUNT#` under the user.
- **Options.** (1) Add a `workspaceId` attribute to every existing item and back-fill Lamo Clips' data (a migration of
  owner data, and every existing query would need a filter); (2) store Clips Funded items under `USER#{userId}` with new
  sort-key prefixes (no migration, but every existing whole-partition read and the `ACCOUNT#` readers would see them,
  and an unlucky prefix would reach the streams); (3) Lamo Clips is the built-in workspace `clips`, never written, its
  data where it is; each other workspace gets a registry item in `USER#{userId}#WSREG` and its own partition
  `USER#{userId}#WS#{workspaceId}`, with sort-key prefixes no stream forwards; (4) a second table (new infrastructure
  the owner asked not to add without need).
- **Decision.** (CONTRACTS §45.3) Option 3. Ownership is in the key (built from the JWT's `sub`), checked again on
  every item's `userId` and `workspaceId`. The workspace registry holds `workspaceType` (`clips` built in, `stories`),
  so a later brand is a new workspace or one new type. In the web, `/stories/…` is Clips Funded and every other path is
  today's shell; the choice persists on the device and in the URL. A web switch, `STORIES_ON`, kept it hidden until
  all of it had merged and the final check passed; it was turned on on 2026-11-22 (CONTRACTS §45.36).
- **Consequences.** No Lamo Clips item, query, stream, index or screen changes; nothing is migrated. Clips Funded
  screens poll instead of using the WebSocket (no stream filter change). A user's data now spans more than one
  partition, so a future "delete everything" must walk the registry too (none exists today).

## ADR-71 One animation engine in TypeScript, drawn by the browser and by the agent

- **Context.** Clips Funded needs 30–60 s vertical cartoons without voice-over, with recurring characters that must
  look and move the same in every video, previews in the app, and a pipeline that works today. No image or video
  generation model is set up in the account; Amazon Nova Canvas and Nova Reel are not offered in eu-north-1 (Ireland,
  N. Virginia and Tokyo only), Reel writes to a bucket in its own Region, and generated frames or clips do not keep a
  character the same from one shot to the next. ffmpeg, numpy and Deno are already in the agent image; Lambdas have
  no ffmpeg.
- **Options.** (1) AI video for every shot (not in-Region, inconsistent characters, realistic clips need AI labels);
  (2) AI images per scene plus pan and zoom (inconsistent, slideshow-like); (3) a 2D rig engine in Python only, with
  previews rendered by the agent (a cold start for every preview, and the browser could not animate the Characters
  page); (4) the engine in the browser only, exporting the video there (the app would have to stay open, and Safari and
  Chrome encode differently); (5) one dependency-free TypeScript engine that turns a story script into draw lists:
  the browser draws them on a canvas for instant previews, the agent runs the same file with Deno and rasterizes the
  lists with numpy into frames for ffmpeg.
- **Decision.** (CONTRACTS §45.10, §45.11.3) Option 5. Characters are rigs (a few looks choices), copied into each
  story's script, so consistency is by construction; the writer (Claude) only picks from the engine's catalog and names
  characters by cast id; effects, character noises and music are synthesized with numpy, so there are no audio files
  and no licences. AI images (Nova Canvas) can be added later behind the rigs (ADR-75).
- **Consequences.** Previews and videos use the same draw lists (shared code; the rasterizer is tested on fixed draw
  lists). The look is clean flat-shaded 2D, not painted or realistic; new actions, props or sets are code in one
  folder. The engine folder is copied into Clips Funded's own agent image (ADR-76), so that image's tag hash includes
  it, and an engine change rebuilds only that image; Clip Factory's agent image never changes because of Clips
  Funded. Rendering 45 s
  takes a few minutes on the agent.

## ADR-72 Separate social connections: own tokens, one callback, the owner's choice of developer app

- **Context.** The owner wants different accounts for Clips Funded on every platform and no accidental posting to
  Lamo Clips' destinations. He set up one developer app per platform (13 manual steps for YouTube) and asked never to
  have to redo it. Each app has one registered redirect URI, `…/oauth/{platform}/callback`. Lamo Clips' tokens are
  `cf-prod/platforms/{platform}/token`, one per platform, read by the clip flow, stats and money functions.
- **Options.** (1) A second developer app per platform for Clips Funded (hours of manual setup and platform reviews
  again); (2) the same apps and the same callback, with the stored OAuth state telling the callback which workspace it
  serves, tokens under a second Secrets Manager prefix; (3) nest Clips Funded tokens under `cf-prod/platforms/` (no IAM
  change, but every Lamo Clips function could read them).
- **Decision.** (CONTRACTS §45.13) Option 2 for the callback and the tokens; which developer app each platform uses is
  the owner's explicit choice, his own or Clip Factory's (ADR-79). A Clips Funded connect uses its own state format
  (`w1.` with the workspace id inside the signature) and its own state items (`OAUTH#ws.{nonce}`). Clip Factory's
  callback only forwards a `w1.` state to Clips Funded's own callback route on `cf-prod-stories-api` (Clip Factory's
  registered apps are not edited, so their redirect URI stays the hooks one); `v1.` states run today's code
  unchanged. Only Clips Funded's Lambda writes `cf-prod/workspaces/{workspaceId}/{platform}/token` and `SOCIAL#`. One account per platform per
  workspace. YouTube connects the one channel picked in Google's picker (`prompt=select_account consent`): a token
  posts to exactly one channel, so there is no channel list to choose from; Meta lists Pages. An identity equal to
  Lamo Clips' own is held as `same_as_clips` until the owner says "Use it for both". Disconnect never calls a
  platform's revoke endpoint (Google's and TikTok's revoke end the app's whole grant for that account, which can be
  Lamo Clips' too, as §40 found for AdSense).
- **Consequences.** With Clip Factory's app (YouTube, TikTok, X), quotas, credits and the owner's monthly X limit are
  shared (and counted together), and TikTok's Sandbox, private-account and review limits apply to both; a later key
  change asks Clips Funded to connect again. Meta always needs Clips Funded's own app, so Clip Factory's Meta grant is
  never touched.
  A Disconnect leaves the grant at the platform; the page says where to remove it by hand. `hooks.py` gains one
  forward, proven not to change the old path, and no IAM.
- **Amended by ADR-84 (2026-11-22).** "Use it for both" is gone: an account that is Clip Factory's own is never
  posted to, by any stable identity, at connect and before every upload, and the match is remembered (§45.37 G8).

## ADR-73 Publishing isolation: checked before every call, no default account, IAM as the last wall

- **Context.** "A video created in Clips Funded must only be published to Clips Funded-connected accounts", every
  publishing job must reference workspace, content, social account, platform and status, the relationships must be
  validated before every operation, and a missing or ambiguous destination must stop and ask. The platform publishers
  (§17.6) take their credentials and video in a `PublishJob` and touch no store.
- **Options.** (1) Teach the clip flow about workspaces (changes Lamo Clips' most delicate code); (2) a new durable
  function for Clips Funded that reuses the publishers unchanged, with one validation function run by the API at the
  tap and by the flow before each platform call, and its own IAM role.
- **Decision.** (CONTRACTS §45.14, §45.15) Option 2: `cf-prod-story-flow`. A publishing job records the account's
  identity at the tap; the flow re-checks the workspace, the story, the account (same partition, same platform,
  connected, same identity, not Lamo Clips' own unless shared on purpose) and builds the secret name from the checked
  ids only, and checks the identity inside the secret itself. Its role can read `cf-prod/workspaces/*` and the five
  `…/app` secrets and nothing else, and can write DynamoDB only under `USER#*#WS#*` and the shared `RATE#*` budgets;
  the Lamo Clips roles cannot read `cf-prod/workspaces/*`.
- **Consequences.** A code mistake in either flow cannot reach the other workspace's tokens or Lamo Clips' items
  (Terraform tests hold the policies). A reconnect to a different account stops queued jobs instead of sending them
  somewhere new. Clips Funded numbers are read by the flow at 1 h, 24 h, 72 h and 7 days, through the same rate
  budgets as Lamo Clips, not by the 15-minute stats poller; the flow runs up to 9 days.

## ADR-74 Safety videos only from checked guidance

- **Context.** The owner: "Safety-related educational content must be based on verified guidance. Do not generate
  potentially dangerous driving instructions without appropriate validation." Research on 2026-11-21 fetched road
  authorities' pages (UK Highway Code, National Highways, RoSPA, NY, California and Ontario driver handbooks, Transport
  Canada, Transport for NSW, Trafikverket) and found real disagreements (stay in the car or get out after a breakdown,
  neutral in a skid, braking with or without ABS).
- **Options.** (1) Trust the model; (2) a model check only; (3) a checked guidance list bundled with the app, the
  writer allowed only its uncontradicted steps, then a separate checker (the quality agent), and stories with problems
  held for the owner.
- **Decision.** (CONTRACTS §45.11.5) Option 3, and a safety topic with no guidance cannot be produced. (This ADR first
  also kept Clip Factory's skills block on Clips Funded's calls; the owner's second request settled that the other way:
  ADR-78.)
- **Consequences.** Only 12 driving situations can be taught at first; adding one means adding checked sources. Some
  advice differs by country, so contradicted steps are left out and the video points to local rules.

## ADR-75 Providers behind a registry: built-in today, AI images off until a real call works

- **Context.** The owner wants room for more image, video, animation and audio providers "without rebuilding", and no
  integration shown as working when it is not. Only Claude (writing) is set up today; Nova Canvas needs a call to
  eu-west-1; Nova Reel needs a bucket in us-east-1 and AI-realism labels the shared publishers do not set.
- **Options.** (1) Hard-wire the built-in engine; (2) a registry per kind (writer, images, animation, audio) with
  one interface each, the built-in providers on, Nova Canvas built and off, Nova Reel interface only.
- **Decision.** (CONTRACTS §45.11.6) Option 2. A provider is `on` only after a real call answered (its state is
  stored by the agent); the Providers list says in one sentence what each missing one needs. Nova Canvas makes
  character portraits shown in the app only, never part of a posted video, because the shared publishers mark posts
  as not AI-generated.
- **Consequences.** The videos are fully built-in. Switching on Nova Canvas adds AI portraits; AI backgrounds in videos
  and Nova Reel stay out until the posting labels are added (and, for Reel, a US bucket).

## ADR-76 Clips Funded is its own application: its own API Lambda, AgentCore runtime and IAM roles

- **Context.** The owner's second request (2026-11-21): "Lamo Stories must be treated as an independent application
  within the existing Clip Factory application shell … The only shared element should be the application shell",
  with its own AgentCore environment, agents, skills, models, chat, memory, settings, OAuth credentials and data, "two
  separate applications accessible through one desktop application", while shared AWS infrastructure is fine "where
  appropriate" with "strict authorization and data boundaries". The first plan ran Clips Funded's routes in
  `cf-prod-api` and its videos as new actions of Clip Factory's agent runtime.
- **Options.** (1) Keep the first plan (one API Lambda and one agent runtime, separated in code only); (2) separate
  route modules in `cf-prod-api` but Clips Funded's own runtime; (3) Clips Funded's own Lambda (`cf-prod-stories-api`,
  the same zip and HTTP API, its own routes and role) and its own AgentCore runtime (`cf_prod_story_agent`, its own
  image from `stories/agent/`, role and sessions), each role allowed only Clips Funded's keys, prefix and secrets;
  (4) a second AWS account or a second app (duplicated sign-in and infrastructure, which the first request ruled out).
- **Decision.** (CONTRACTS §45.24, §45.15) Option 3. Shared on purpose: the shell and Cognito sign-in, the HTTP API
  (separate routes), the table, bucket and Secrets Manager (separate namespaces, enforced by IAM leading keys and
  prefixes), Clip Factory's OAuth callback only as a forward of `w1.` states (its registered apps are not edited),
  and the platform publisher library code.
- **Consequences.** Clip Factory's API Lambda, its route table, its agent runtime, image and roles do not change at
  all, and a Clips Funded change never redeploys or drains them. Clips Funded has its own image to build and its own
  CI job. Code shared as a library (the publishers, `db`, `http.dispatch`) is used read-only; a change there is a
  Clip Factory change and is reviewed as one.

## ADR-77 Models and reasoning effort are the owner's, per workspace, agent, task and request, never substituted

- **Context.** The owner wants complete control over which model powers Clips Funded (examples "Sable 5.2, Sable 5.1,
  Opus 5.5": the account's Claude Fable 5.2 / 5.1 and Opus 5.5), with a default, per-agent and per-task choices, a
  per-request override from the chat, the active model visible, no silent substitution, and the reasoning effort set
  separately and really sent where the model supports it. Fable 5.x, Opus 5.5, Sonnet 5.5 and Haiku 5.5 take
  `output_config.effort` (low to max) with adaptive thinking; their default efforts differ (Opus 5.5 and Haiku 5.5
  `medium`); they reject a thinking budget.
- **Options.** (1) One model setting; (2) a model per agent only; (3) four levels (request, task, agent, workspace)
  over a model list kept apart from Clip Factory's, each model listing the efforts it accepts, an availability check by
  a real call, and the effective choice recorded on every job and message.
- **Decision.** (CONTRACTS §45.25) Option 3, with `stories/config/models.json` as the list (IAM grants built from it),
  no automatic fallback model (a refused or unavailable model stops the task with its reason and a way to pick
  another), and usage and cost recorded per call, cost only where a price is known or the owner typed one.
- **Consequences.** The owner can mix models per task; jobs are reproducible; a model the account cannot reach is
  visible as such. A refusal is shown rather than retried on another model, so an occasional task needs the owner's
  tap to continue.
- **Later (2026-11-22, CONTRACTS §45.34–§45.35).** The owner asked that new models and providers can be added without
  rebuilding the app. `stories/config/models.json` is now only the bundled starting list: the owner adds Bedrock-hosted
  models (any maker) as `MODELDEF#` items, each saying how it is called (effort field, tools, prompt cache), merged per
  call by the API and the agent. The runtime role's model grant became a wildcard over the account's Bedrock models
  and inference profiles, so an added model works after Check models with no deploy. A maker outside Bedrock still
  needs code (a new client), which the `host` field on every model makes visible.

## ADR-78 Clips Funded's own agents, skills, chat and memory live in its runtime; actions wait for the owner's tap

- **Context.** The second request asks for its own agents and agent configuration, skills (upload, versions,
  enable/disable, assign to agents), a creative chat with history and memory, and reference-video analysis; Clip
  Factory's standing rule that every AI call gets all its skills belongs to Clip Factory.
- **Options.** Memory: AgentCore Memory (a managed service resource) or items in the workspace partition the owner
  can see and edit. Chat: an agent that acts on its own, or one that proposes and the owner taps. Skills: shared with
  Clip Factory, or Clips Funded's own.
- **Decision.** (CONTRACTS §45.26–§45.28) Five built-in agents with editable instructions, models, efforts and
  skills; Clips Funded's own skills only (Clip Factory's are never read); memory as `MEM#` items; the creative
  director's tools read and draft, and anything that costs a render or changes a video is a button the owner taps;
  reference videos are uploaded files analyzed from frames and sound.
- **Consequences.** The owner sees and edits everything the agents remember; nothing is published or rendered
  without his tap; Clip Factory's skills rule is untouched. Reference links to other people's videos are not
  downloaded (upload the file). *Amended by ADR-88 (2026-11-23): a pasted link to one video on seven allowed sites
  is fetched by Clips Funded's own runtime, behind its egress guard, for study only.*

## ADR-79 Developer apps: the owner picks Clips Funded's own or Clip Factory's, per platform, never silently

- **Context.** The second request: Clips Funded's "own OAuth credentials", "Do not reuse Clip Factory OAuth tokens. Do
  not modify existing OAuth authorizations." The tokens are already separate (ADR-72). A separate developer app means
  new setup and, for TikTok and Meta, a new app review that takes days to weeks; Meta's page picker is per login and
  per app, so re-authorizing Clip Factory's Meta app for a second Page can change Clip Factory's grant.
- **Options.** (1) Always Clip Factory's apps; (2) always new apps; (3) the owner's explicit choice per platform,
  shown on the card, with the trade-offs in plain words, and a recommendation of a separate app for Meta.
- **Decision.** (CONTRACTS §45.30) Option 3 for YouTube, TikTok and X; **Facebook and Instagram always use Clips
  Funded's own Meta app** (re-authorizing Clip Factory's Meta app would change its existing grant). No default, no
  fallback; own keys in `cf-prod/workspaces/{ws}/{p}/app`; one helper picks the keys everywhere; quotas, credits and
  limits follow the app chosen.
- **Consequences.** Fully separate apps keep every Clip Factory authorization untouched and cost the owner the
  platforms' setup and reviews once; the quick choice shares quotas and review state and carries the Meta warning.
- **Amended by ADR-84 (2026-11-22).** The shared choice reads "Share Clip Factory's app" and is protected: Clips
  Funded counts in its own counter and uses only what Clip Factory's reserve leaves; a post with no room waits
  (§45.37 G6). It never means sharing an account (G8).

## ADR-80 Video generation is configured apart from the reasoning models; the built-in animator first

- **Context.** The second request separates reasoning models from image, video and audio generation and says an LLM
  cannot make a video by itself. Only Amazon Bedrock is set up; Nova Reel writes to a bucket in us-east-1 and makes
  realistic footage, which the platforms want labelled.
- **Options.** (1) The built-in 2D animator only; (2) add Nova Reel now, its US bucket always on; (3) a provider
  registry per kind, the built-in animator on, Nova Reel built behind a Terraform switch for its US bucket (off until
  the owner allows US storage), AI labels set by Clips Funded's own publisher wrappers, and a generic key store for
  providers added later.
- **Decision.** (CONTRACTS §45.31) Option 3.
- **Consequences.** Videos are made today with the built-in animator; AI footage arrives when the owner allows the US
  bucket and enables the model; no external provider is claimed as working until one is added and checked live.
- **Amended by ADR-84 (2026-11-22).** Amazon ended Nova Reel and Nova Canvas on 2026-09-30: they read ended, and
  Luma AI Ray2 (us-west-2, behind `stories_video_west_bucket`) and Stability AI are the AI makers (§45.37 G7).

## ADR-81 Auto-posting: an hourly EventBridge rule, a due check and Upload's own code

- **Context.** The owner asked for auto-posting (CONTRACTS §46): the oldest clips in Review go to every connected
  platform every X hours (1–24) and Y clips at a time (1–5), on EventBridge and serverless, with even gaps across
  midnight, changes live on save without a redeploy, and never a clip posted twice, even when a run is retried or two
  runs overlap. Until now nothing was published without his Upload (§0).
- **Options.** (1) EventBridge Scheduler with a `rate(X hours)` schedule the app updates on save; (2) an EventBridge rule
  whose `rate()` the app rewrites with `events:PutRule`; (3) one EventBridge rule every hour on the hour, with the
  Lambda running only when X hours have passed since the last run, and the posting itself done by Upload's code.
- **Decision.** Option 3. Option 1 needs `iam:PassRole`, which the cf-prod-* permissions boundary forbids (and the
  durable clip flow already replaced the old Scheduler group and role, §14.5). Neither 1 nor 2 can say when the next
  run is, and both drift against Terraform. With 3, the next run is simple arithmetic (`max(next full hour after onAt, lastRunAt +
  X)`), saves count from the next tick, and the gaps are exactly X hours. A run claims its slot and lists its clips in
  one transaction, so a retry or an overlap resumes the same plan. Each clip goes through the same conditional
  transaction and idempotent flow start as Upload, so it can be confirmed and started only once. TikTok never posts
  by itself (TikTok's rules want the creator's pick for each post). Campaign clips wait while Content Rewards can't
  take them from Clip Factory, and a clip with a failed important check waits. Retries stay Upload's (up to 3 on "did
  not answer", none where a retry could post twice). Run-now test actions run inline in cf-prod-api with Upload's
  existing grants, so cf-prod-api's infrastructure is unchanged.
- **Consequences.** One new Lambda, role, log group, rule and two alarms. 24 short invocations a day, almost all
  "not due". Auto-posting is off for every owner until he turns it on. Practice mode and a private test run let him test
  the whole flow with nothing public. Saving takes effect from the next full hour, not that same minute. Throw away
  holds a clip on the server the moment it is tapped (a 24 h `holdUntil` that runs skip and a run's write refuses;
  Undo lifts it), because the decline itself only goes when Undo's 8 s toast ends and a run could fall in that gap;
  a day, because a phone locked during the toast stops its timer, so that decline can come hours late.
- **Note (2026-11-22, ADR-83).** "TikTok never posts by itself" was the owner's own answer (§46.1 rule 2). On
  2026-11-22 he gave a new, explicit go ("Full auto, 3-post trial", relayed by the coordinator after he saw the risks):
  while Your Mac posts TikTok is on, a live run's normal clip also gets a TikTok post that his own Mac posts (CONTRACTS
  §47). TikTok is still never one of a run's places and never goes through TikTok's API; Practice, Private test runs
  and campaign clips never get one; and auto-posted Mac posts that wait are held while auto-posting is off.

## ADR-82 Your bank: Enable Banking restricted mode, read once a day, keep only matched app money

- **Context.** The owner asked (2026-11-21) for "a total of my exact number that I've gotten into my bank account or
  accounts, but in total for each of those platforms", Content Rewards, YouTube, TikTok, Instagram, Facebook and X
  included. ADR-64 showed what Google and Whop report as sent, but only his bank can say what arrived, and Meta,
  TikTok and X report nothing at all. He was offered four sources: A Enable Banking (restricted mode: free, BankID,
  his own accounts), B uploading his bank's CSV or xlsx file each month, C payout emails, D nothing new. He chose A on
  2026-11-22. He lives in Sweden. Research checked on 2026-11-22 (Enable Banking's docs, API spec, Control Panel text,
  Terms of Service of 2026-01-09 and end-user Privacy Notice of 2025-03-07) found:
  * restricted mode is free for production use on linked accounts "for the personal use of private individuals",
    with BankID and 180-day links at every major Swedish bank and PayPal;
  * the app signs with its own RSA key, and the Control Panel can take a public key made elsewhere, so the private
    key need never touch his browser;
  * the account answer carries his name, IBAN and address;
  * many banks allow 4 reads a day while he isn't there (PSD2 RTS Art. 36(5));
  * the Terms ban "any commercial purpose whatsoever", other people's accounts, business accounts, giving anyone else
    access, and abusive automated access; a breach "shall result in termination", with the user's liability uncapped;
  * no platform's payer name on a Swedish statement is documented, except Google's test deposits, Stripe's default
    "STRIPE" and Whop's "Whop";
  * Tink, Salt Edge, Plaid and Mastercard need a company contract, and GoCardless has closed sign-ups.
- **Options.** The source: A, B, C or D (his choice: A). The key: Enable Banking's default, a key made in his browser
  and saved as a .pem in Downloads, then uploaded; or a key made by Clip Factory's Lambda straight into Secrets
  Manager, with him pasting only the public part. What to keep: the transactions; every credit; or only the credits
  matched to an app. How to recognise a platform: store the payer's name and learn it; or keep only a keyed hash of
  it, plus Clip Factory's own platform word. Matching: let him type or pick amounts; or match by Google's and Whop's
  payment records, by payers he confirmed, and by asking him with one tap. Where reads run: a new Lambda; or
  `cf-prod-money`'s daily run, which already reads Google's and Whop's payouts. The terms risk: wait for Enable
  Banking's written answer before building; or build behind a switch that is off by default, offer him a ready email,
  read as little as possible, and make the switch the way back.
- **Decision.** (CONTRACTS §40.5)
  * **Enable Banking restricted mode, on his own Control Panel account and his own app, linking only his own personal
    accounts.** Every authorisation asks for `psu_type: "personal"`, business (`ORGA`) accounts are dropped before
    they are read, and a `BANKOWNER` claim keeps it to Clip Factory's one owner. The steps tell him never to press
    "Request activation", "Request unrestriction" or "Share".
  * **The key is made by Clip Factory** (RSA-4096 and a 10-year self-signed certificate in `cf-prod-api`), and the
    private key goes straight into `cf-prod/platforms/bank/app`. He copies only the public part into "Generate outside
    the browser and import public certificate". **One exception, kept for his OK:** the task asked for an upload or
    paste box like the TikTok file box, so if he already followed Enable Banking's default, that box takes the .pem
    once, over HTTPS, straight into the same secret. It is the one place the private key passes through his browser
    (and his Downloads folder), against the rule that it never does. So the screen first says "Better: make a new app
    with Generate outside the browser…", the paste box has no autocomplete or spellcheck and is emptied after the
    send, nothing is logged, and a line stays until he taps "I deleted it" to remove the file from Downloads. Removing
    the box is a one-file change in BW if he says no.
  * **Each bank link's session** is its own runtime secret, `cf-prod/platforms/bank/token_{linkId}` (an underscore,
    so the `*/token-*` write grant that money, clip-flow and stats hold for rotated platform tokens never matches it).
    Both names fit today's Allow statements. Two in-place Deny statements keep `cf-prod-clip-flow` and `cf-prod-stats`,
    which can read `cf-prod/platforms/*`, from reading `…/bank/*`. Every bank secret is read with the cache off, so a
    reconnect or a new key is seen at once, and a read acts only on the session whose `connectedAt` matches its link.
  * **Least data.** Only booked credits are looked at, in memory, and only `CRDT` + `BOOK` rows with a platform word
    in the payer's text or a match to a payout record go on. Stored are only matched rows (day, amount in minor units,
    currency, place, how it was matched, a keyed-HMAC id built from the bank's entry reference, day, amount and
    currency, never from the account) and the rows waiting for his answer, which expire 180 days after the later of
    their booking and the read. A "not app money" answer leaves only its id and day, for 400 days. Never stored: a
    name (not even the payer's: a keyed hash of the payer's name and Clip Factory's own word instead), an account
    number or its last 4, an IBAN, a balance, a debit, another transaction, the bank's text, his IP address or user
    agent (passed to Enable Banking for an attended read only). Logs carry counts, and bank errors are typed so no
    answer body reaches a log.
  * **Matching** is one pure function, in this order: the exact amount and currency of a Google or Whop payout within
    10 workdays (a candidate whose platform word fits wins a tie); Whop's trace code (10 or more characters, as whole
    words); Google's tiny test deposit, dropped by per-currency ceilings that are Clip Factory's own numbers, never
    conversions; his "not app money" payers; a payer he confirmed; otherwise a question card. The payout records come
    first, so a "not app money" answer can never hide a real payout. Only a platform word in the bank's payer name is
    ever learned: anyone can write "YOUTUBE" in a transfer's message, so a word found only there is asked about every
    time. PayPal, Stripe and Payoneer carry money from several places, so they are asked about every time, and money
    moved from his own linked PayPal is asked about as a move so it isn't counted twice. Meta pays Instagram and
    Facebook in one payment, so it may be counted as "Instagram and Facebook together". He only ever taps; nothing is
    typed, converted or estimated.
  * **Reading** happens in `cf-prod-money`'s 06:00 UTC run after the payout reads, and on his own bank Check now (an
    async invoke carrying his IP and user agent for that read only, dropped if the event waited more than 120 s);
    Money's own Check now never reads the bank. His first read uses `strategy=longest` within the hour after BankID;
    a first read without him uses 89 days. At most 3 reads in any rolling 24 hours happen without him, a bank's "too
    many" pauses reads for 6 hours, and a lease keeps two reads (or a read and Forget) from meeting.
  * **The way back from BankID** is a public page, `/bank-done`, that needs no sign-in and holds no data, so the Mac
    app's system browser or another browser never lands on a sign-in page; the callback also writes the result on
    `BANKCONN`, so the waiting bank page always learns it.
  * **"Reached your bank"** is shown per place and per currency, plus a total per currency, tagged "Your bank says",
    on the Get paid Your bank card, the bank page, each place page and Money. It is never added to "Sent to your bank"
    or the 30-day total.
  * **The terms risk** is handled by building behind `bank_reading_enabled` (default `false`, switched on by one PR
    after the four builders merge: done, the switch PR #172 turned it on on 22 Nov 2026, on both `cf-prod-api` and
    `cf-prod-money`), an optional first step with a ready email for him to send, and the switch as the way back. B's file upload stays possible later through the deposit's `source`.
- **Consequences.** Setup takes about 64 taps in one sitting of about 25 minutes (18 of them Clip Factory's; 68 and
  20 with the optional email), counting every switch between Clip Factory and Enable Banking, with BankID twice,
  because Enable Banking's Control Panel link doesn't authorise the app; after that, BankID every 90 to 180 days, as
  his bank sets (a notice 7 days before), and one tap per new payer. A payout whose bank text names no platform is never seen, and the place says
  "Nothing … reached your bank yet" rather than a number; the first deposits teach the hint list, and a missing word
  is a one-line PR. Totals start at the oldest day his bank shows (often 90 days, more within the first hour). If
  Enable Banking says creator income isn't personal use, or deactivates the app, setting the switch to `false` takes
  every screen back to "Clip Factory can't see your bank", and his stored records stay until he taps Forget my bank.
  Additive only: new sort keys `BANKCONN`, `BANKLINK#`, `DEPOSIT#`, `BANKPAYERS`, the `BANKOWNER` registry item, two
  runtime secrets, two stream filters, two Deny statements and one api env var changed in place; no new Lambda,
  table, index, role or Allow statement, and nothing that holds his data or connections is replaced.

## ADR-83 Your Mac posts it on TikTok: a post that waits for the owner's Mac, claimed once, finished by I posted it's write

- **Context.** TikTok keeps an unaudited app's posts "Only me" on a private account, his account is public on purpose,
  and approval is unlikely for a one-person tool (ADR-66, CONTRACTS §42), so every TikTok post has been his own Post
  it yourself. On 2026-11-22 he asked for "an automation for my mac" that saves the video, uploads it in TikTok and
  deletes the file, every time Clip Factory uploads to all platforms and on demand from "Upload to 4". Shown the risks
  first (TikTok's Terms and Community Guidelines on automation, reports of 0 views for script-posted web uploads,
  CAPTCHAs and login expiry; plan note `tiktok-mac-automation-plan.md`), he chose "Full auto, 3-post trial", and for
  clips already waiting "Send them too". The auto-posting session's nine constraints had to hold (rule 2 changes only
  on his go; the post is written with the other posts; never `queued`; done through the same conditional write as I
  posted it; never Practice, Private tests or campaign clips; the off switch; `tiktokYourself`; the kept test).
- **Options.** (1) The Mac polls clips and posts and records with I posted it: no claim, so two Macs or a crash could
  post twice, and the app can't show progress. (2) Reuse `queued` and teach the clip flow to skip TikTok: every API
  path (the flow, the release, Try again, Post now) would need a new exception, and one missed would send the post to
  TikTok's API. (3) A new post status `mac`, outside every API path by construction, with a server queue, a conditional
  claim, steps, a stop and a done, as §35's "Mac fetches it" works for sources.
- **Decision.** Option 3. Upload (with TikTok chosen, the switch on and TikTok not approved) and live auto-posting
  runs write the TikTok post as a Mac post in the clip's own Upload transaction (`create_for_clip`'s explicit
  `tiktok_mac` path); Send these to my Mac makes one, or hands a failed, waiting or private Clip Factory post over in
  place (kept in `beforeMac` for Take it back). The helper claims a post with one conditional write; once it says
  "pressing" (`macPressedAt`) the post is never claimed again by itself, and only the owner's "It's not on TikTok, try
  again" clears it. Its done runs `tiktok_self.mark_posted`, so the Mac and I posted it share one write and one post
  per clip (`tiktokByYou`, and the new `tiktokForMac` for sends). Undo never takes back what the Mac posted (it is on
  TikTok), and Take it back is refused once the Mac pressed Post (the restored post could go out through TikTok's API
  as a second copy); it deletes or restores the post and updates the clip in one transaction. Every Mac post asks
  for My settings' choices (Everyone, Comment, Duet and Stitch on), whatever Upload's TikTok sheet said (before the
  audit it offers only Only me), and done writes the privacy that was asked for. The job carries the claim's
  `attempt`, which the helper may send back, so an older attempt of the same Mac is never taken for the new one.
  While the switch is off, waiting and stopped Mac posts are offered again as Post it yourself instead. Campaign clips keep their own path (Branded content, the first 30 minutes). Everything is under `ANY
  /v1/{proxy+}`, additive, and with the switch off nothing changes.
- **Consequences.** No Terraform, table, index, secret or bucket change. The owner sees each step live (post events
  already stream). The risks stay his choice: TikTok may remove posts, cut reach or ban the account; the 3-post trial
  compares 24-hour views with his phone posts before night runs post by themselves for long. The switch stops it at
  once: no claim, and no step before Post, while it is off. The helper (Chrome profile, LaunchAgent, notifications) is
  its own PR.
- **Amended by [ADR-86](#adr-86-no-manual-tiktok-sheet-the-mac-is-the-only-way-to-tiktok-until-tiktok-approves-the-app) (2026-11-22).** Post it yourself instead, I posted it and "It's not
  on TikTok, try again" are gone from the web: a stopped row has only Try again, which sends `now: true` (and
  `notOnTikTok` once Post was pressed, after the row told him to look on his TikTok first). Take it back stays in the
  API, unused by the web.

## ADR-84 Stories makers are lists of checked models; no account is shared

- **Context.** The owner asked to pick picture, video and sound models independently and to add models and providers
  without a rebuild, gave suggested efforts for small text edits (Low) and animation planning (High), kept the shared
  developer app on condition that Clip Factory is protected ("Keep it, protect CF"), and then made a hard rule that
  Clips Funded never posts to Clip Factory's accounts. Research on AWS's own model cards found Nova Canvas and Nova
  Reel ended on 2026-09-30, Stability AI's pictures and Luma AI Ray2 only in us-west-2, and no Bedrock sound or music
  model.
- **Options.** (1) One model per maker in the release file, as before; (2) lists of checked models per maker in
  `stories/config/models.json` plus the owner's own `MAKERDEF#` models, each called on Bedrock or a keyed host with
  the owner's key; (3) the same, plus a generic "any URL, any key" bridge for every kind. For sound: (a) Bedrock (none
  exists), (b) ElevenLabs on the owner's key for effects and instrumental music, with Amazon Polly as an opt-in spoken
  voice, (c) a text-to-speech narrator by default. For the shared app: (i) drop it, (ii) keep it with counters shared
  with Clip Factory, (iii) keep it with Clips Funded's own counters inside what Clip Factory's reserve leaves.
- **Decision.** (CONTRACTS §45.37) Option 2 with (b) and (iii). Ended models read ended with a one-tap replacement and
  are never called; Stability AI and Luma AI Ray2 are makers that are never the default (Luma behind the off-by-default
  `stories_video_west_bucket`); an added model is saved only when the agent can call it, and the access check costs
  nothing. Keys live in the existing provider-keys store; an OpenAI-compatible key is bound to one origin and the agent
  never sends it elsewhere. `text_edit` and `animation_plan` are tasks with Low and High. One shared-app counter for
  all of Clips Funded reserves Clip Factory's schedule plus headroom; a post with no room waits and goes out by itself.
  "Use it for both" is removed: an account that matches Clip Factory's by any stable identity is refused at connect
  and before every upload, and the match is remembered.
- **Consequences.** Every maker starts on the built-ins, with no voice; a real sound maker needs only the owner's
  ElevenLabs key and his pick; Luma AI Ray2 needs the Oregon bucket switched on and model access, then Try it. IAM
  changes are additive and in place (the agent's model checks, Polly, the Oregon bucket's grants; the story flow's
  Denys on provider keys and on Clip Factory's rate counters; one more attribute in each `ACCOUNT#` read). Clip
  Factory's own posting path and items are unchanged. If Clip Factory posts far more on X than its schedule, the
  month can pass the X limit by what Clips Funded spent; the card says so.

## ADR-85 The second app is called Clips Funded on screen; every internal name stays

- **Context.** The second app was built as Lamo Stories and renamed Clip Factory Stories on 2026-11-22. The same day
  the owner chose another name: "actually i like the name clip factory for the streamers clipping, and id actually
  like to use the name clip stories for the other application that we wanted to name clip factory stories". On
  2026-11-23 they chose the final one: "i'd like to change the name of the new app finally to funded clips".
- **Options.** (1) Rename what people see only; (2) also rename the internal names (workspace type, keys, routes,
  resources), which would move or orphan the owner's stored data and replace live AWS resources.
- **Decision.** (CONTRACTS §45) Option 1. Every visible name (screens, page titles, labels, API and agent sentences,
  prompts, skills, config labels, help and docs) reads "Clips Funded"; the streamer-clipping app stays "Clip Factory".
  A workspace stored with an old default name ("Lamo Stories", "Clip Factory Stories", "Clip Stories" or "Funded
  Clips") shows as "Clips Funded" (API `shown_workspace_name`, web `shownWorkspaceName` as a fallback); the stored
  record is never rewritten, and a new workspace gets "Clips Funded". Internal names stay as before: the workspace
  type and id `stories`, the `/stories` and `/v1/workspaces` routes, storage and setting keys (`cf.storiesPreview`,
  `cf.stories.*`), DynamoDB keys, S3 and Secrets Manager paths, CSS classes, test ids, Terraform
  (`module.stories_agent`, `cf-prod-*`) and the package `lamostories_agent`. One code move: the logo is the shell's
  (`web/src/components/WorkspaceMark.tsx`, `web/src/styles/ws-mark.css`, `.ws-mark*`, CONTRACTS §45.38), so it stays
  out of Clips Funded's own code.
- **Consequences.** No data or resource change; the deploy replaces nothing. Terraform changes one text in place: the
  email text (`alarm_description`) of Clips Funded's agent alarm, `cf-prod-stories-agent-errors`. The deploy's Clip
  Factory check counts a commit that names "Clips Funded", "Funded Clips", "Clip Stories", "Clip Factory Stories" or
  "Lamo Stories" (whole words, any case) as Clips Funded work. An agent whose stored text is a former default still
  counts as not edited (`formerInstructions` keeps every earlier default text: Lamo Stories, Clip Factory Stories,
  Clip Stories and Funded Clips). Old code comments may still say Lamo Stories; they are not shown to anyone.
- **Amended (2026-11-23).** The same day the owner renamed it "Clips Funded" to match its YouTube channel: "my youtube
  channel is already called clips funded so i need to rewrite the app name to Clips Funded". Every visible name reads
  "Clips Funded" (the switch "Clip Factory | Clips Funded", the wordmark Clips *Funded*); "Funded Clips" joins the old
  defaults above. Nothing stored and no internal name changes; Terraform changes texts in place only (the agent
  alarm's email text and the agent runtime's description).

## ADR-86 No manual TikTok sheet: the Mac is the only way to TikTok until TikTok approves the app

- **Context.** Since ADR-83 his Mac posts each TikTok clip for everyone, out of sight, at auto-posting runs and on
  Upload taps. The §42 sheet (ADR-66) was still offered everywhere: Post it yourself on Library, the clip page and
  Review, Post it yourself instead and I posted it on Mac posts, Auto-posting's Post these on TikTok yourself, and the
  sheet that opened by itself after Upload. Shown it (Save the video, Open TikTok, Send to my iPhone (AirDrop), the
  caption, the TikTok link, Not now, I posted it), the owner said on 2026-11-22: "i dont think these options are
  necessary becasue they are not gonna be used, the automation will cover it, so might wannna remove this popup".
  A one-tap post from a row also had to go at once: a `send` made `source: "sent"`, which the helper treats as backlog
  (one after each auto-posting run, never while it is off).
- **Options.** (1) Hide the sheet behind a setting: two ways to TikTok, and a button he said he won't use. (2) Remove
  it and every button that opens it, and let each TikTok row say what the Mac is doing with at most one button
  (Try again, Post with my Mac, Turn on, or the inline Add link); new routes for "at once". (3) The same as 2, with
  an optional, additive `now: true` on the two existing routes (`send`, `retry`) that makes the post
  `macSource: "upload"`, the source an Upload tap already gives and the helper already posts first and at once.
- **Decision.** (CONTRACTS §42.1, §46.2 item 7, §47.2 to §47.4) Option 3. The web loses `PostYourself.tsx`, every
  Post it yourself, Post it yourself instead and I posted it, the auto-open after Upload and Auto-posting's TikTok
  list; Where they go says "TikTok: turn on Your Mac posts TikTok to post there." with Turn on while the switch is
  off. `tiktokRow` gives one row per TikTok post: posted by the Mac or by him (with the inline Add link when it has
  no link), Posting…, the Mac can't post (off, never set up, not seen for 30 minutes: Turn on), waiting with its next
  time, Didn't work with Try again, Not on TikTok yet with Post with my Mac, a campaign clip, a Private test. Row taps
  send `now: true`; Settings' bulk Send these to my Mac does not, so it stays the backlog he chose ("Send them too").
  Every API route stays: `POST`/`DELETE …/tiktok/posted`, `GET …/file`, `DELETE …/tiktok/mac` and the
  `tiktokYourself` field of `GET /v1/autopost` are kept, the last three unused by the web. `TIKTOK_PRIVATE_ONLY` and
  the stored pressed reason stay word for word, because stored errors are matched against them; the web shows its own
  words for them. Once TikTok approves the app, a clip without a Mac post keeps the old API rows.
- **Consequences.** No route, table, index, stored field, Terraform or helper change; old apps keep working. A
  campaign clip can't go to the Mac (Branded content, its first 30 minutes): its row says "Campaign clip: post it in
  the TikTok app" with only the inline Add link, so posting it is in TikTok's own app. After the Mac pressed Post and
  could not confirm it, Try again sends `notOnTikTok`: if the clip did go up, that makes a second copy, so the row's
  words tell him to look on his TikTok first. A backlog clip's next time is an estimate (the web can't see when the
  helper last took one). The two server sentences that could reach a row now name what is there: the short-link
  error says "Clear the box and tap Save the link", and the campaign refusal says "Post it in the TikTok app, then
  add the link." The stored pressed reason keeps its old words (posts already hold it), and the web never shows it:
  it picks its own words by `pressedAt`.
- **Amended 2026-11-23.** The owner: "its always the automation that covers it weather its invoked by be clicking
  upload or if its the schedule". He never posts by hand, so a campaign clip goes to the Mac like any other (Upload,
  an auto-posting run, Post with my Mac, Send these to my Mac), on his own TikTok and always for Everyone
  (`tiktok_mac.options_for`, the campaign's rule; Upload's own campaign checks are unchanged). The refusal "Campaign
  clips go on TikTok by hand…" and the row "Campaign clip: post it in the TikTok app" are gone. A post still `working`
  15 minutes after its claim, with a Mac that checks in and is fine, reads "Not sure it posted" like a pressed one;
  the server takes It's on TikTok and Try again on it (`tiktok_self.mac_stuck`, in one write conditional on that same
  claim). It's on TikTok on a stopped (or stuck) Mac post also turns the helper's `needs_you` back to `ok`, as Try
  again does. Paused has no Start again (nothing asks the helper to go on), so the row says what comes next.
- **Amended 2026-11-23 (round 3).** It replaces the amendment above in its campaign and 15-minute parts (D1 to D6, after
  a skeptical review of that amendment; CONTRACTS §42.2, §46, §47.1 to §47.6, §38):
  - **D1, campaign clips skip TikTok for now.** *Replaced by [ADR-96](#adr-96-campaign-and-paid-clips-post-tiktok-through-the-mac-with-tiktoks-label)
    (2026-11-24): the helper sets TikTok's label and the Mac's done reaches Content Rewards, so campaign clips go
    through the Mac.* No path (Upload with TikTok ticked, an auto-posting run, Post with my
    Mac, Send these to my Mac) makes a campaign Mac post again. Reasons: the helper can't set TikTok's Branded content
    disclosure yet (a paid promotion without it breaks TikTok's rules and risks the account), and the Mac's done never
    sends the post to Content Rewards (only the clip flow's publish loop makes a submission), so it could not earn.
    Upload and Try again refuse TikTok on a campaign clip until TikTok approved the app (`app_review` **and**
    `posting_audit` ok), and `send` refuses it with the same one sentence, `tiktok_mac.CAMPAIGN_SKIPS`: "Campaign
    clips skip TikTok for now: your Mac can't mark them as Branded content yet." Review leaves TikTok unticked for a
    campaign clip and its row says those words, with no dead end. Once TikTok approves the app a campaign clip's
    TikTok goes through TikTok's API as before. The stale "TikTok posts are private" campaign words are gone. Every
    other campaign check stays.
  - **D2, never twice.** A job is stuck only when its own beat (`macBeatAt`, which the helper now re-sends every
    minute while it works on the job) is 5 minutes old (`MAC_BEAT_STALE`), or its claim 50 minutes old
    (`MAC_CLAIM_MAX`: 12 minutes of upload wait, the post wait and the 30-minute find window), whichever comes
    first; server and web use the same rule from one constant each, pinned equal by a test. The 15-minute rule
    offered Try again while a healthy Mac was still uploading or looking for the link, and its re-wait could make a
    second copy. After Post was pressed, Try again ("Yes, post it again", with its confirm) is taken only once the
    30-minute find window is over (`MAC_STILL_LOOKING` before), moves the press to `macPressedBefore` and sets
    `macAgainAt`; the claim refuses any post that still has `macPressedAt`, and the helper never posts a job with
    `pressedBefore` unless `againAt` came after that window.
  - **D3, Find it for me never commits.** Nothing found → 409 "Not found yet. Try again in a minute, or paste the
    link." and nothing saved (TikTok not connected → "Clip Factory can't look on your TikTok until TikTok is
    connected. Paste the link instead."). Saving without a link needs the explicit "It's on TikTok, no link" confirm
    (`noLink: true`), which the server refuses while the Mac has not pressed Post and still beats the job: a clip
    marked posted while it was still uploading never reached TikTok and could not be sent again.
  - **D4, honest times.** Rows count the Mac's queue the way its plan picks (one per tick, Upload first, then auto,
    then the backlog: "next", "in line (N before it)"); the first backlog clip's time is the helper's own
    `backlogAt` (its ping), and a backfill says "in line" with no time. The web never guesses from `GET /v1/autopost`.
  - **D5, no dead ends.** Paused gets **Start my Mac again**, a hold gets **Let them go** (`POST /v1/tiktok/mac/request`,
    flags the helper reads on its next tick and acknowledges in its ping), needs you links straight to the stopped
    clip (`needsYouClipId`), and a working post whose Mac stopped checking in offers It's on TikTok and Try again.
  - **D6, the words.** No helper reason, server reason or `tiktok_self.py` sentence says "post it yourself" or "I
    posted it" (buttons he no longer has); the reason codes stay, only the words changed (`PRESSED`, `NOT_UPLOADED`,
    `TIKTOK_PRIVATE_ONLY`). Stored rows keep their old words; the web matches both.

## ADR-87 The logic of light: the top layer is brighter, every lift is paid for, Reload is a colourless lens

Amends ADR-45.

- **Context.** The owner (2026-11-23, with a screenshot of Library): "can you use the logic of light on the ui,
  meaning the top layer is always brighter than the bottom, and it grows gradually in between ... and make it more
  liquid glassy while you are at it"; then: "can you make sure the reload button when a new feature is released is
  without color and only a liquid glassy style". Under ADR-45 every fill under words was deep green, so a row was
  darker than its card and a mark darker than its row (darker the deeper it nested), almost every hover went darker,
  the most important panel (the hero, `.glass--green`) was the dimmest, and the 140° to 160° tints made each pane's
  top-left denser, so darker over a light backdrop. Bone words cap whatever they sit on at luminance 0.140 (4.5:1):
  a bone sheen with no more green under it is 4.48:1 over the worst panel, the reason ADR-45 had none. The update
  bar's Reload was a second vermilion CTA.
- **Decision.** (CONTRACTS §22.7, §20.17, §11, §12.2)
  1. *Two lights.* Every level is brighter than the level under it, nested levels included; inside every pane the
     top is brighter than the bottom, a bone light from above that eases out and is gone by 65 % of the height.
  2. *Every bone lift is paid for* with a step more green under it (`--light-pay`), and the pay leaves room for the
     ladder (below): `lightPay` works out for each look the least green at which it holds over everything the look
     can show, and lib/look.ts sets it on `<html>`: 0.39 over the app's own backdrop (`LIGHT_PAY_OWN`), 0.16 in the
     window's Clear and in Picture (`LIGHT_PAY_WHITE`), 0 in Frosted, 0 to 0.42 in Colours, 0.04 under reduced
     transparency. The see-through veils, `GLASS_TINT` and the measured floors are unchanged.
  3. *A raised thing is one relative step brighter than its parent at any depth*: green 0.22 and bone 0.09 inside a
     lit surface (its fixed point is under the AA ceiling, so AA holds however deep things nest); straight on the
     page the pick-one track's recipe (panel + 0.22, bone 0.08).
  3a. *The ladder, with no tolerance* (review, 2026-11-23). From a pane up, every nested level reads at least +0.015
     OKLab L brighter than its parent (`LADDER_STEP`) in every look: a row on a pane, a mark, chip or button on the
     row, the lead panel over a plain one, an option over its own track; no level above them ever steps back. Page
     to pane is the one exception, said plainly in CONTRACTS §22.7: bone words need the pane darker than a white
     desktop or photo, a bright spot of the mesh or a light colour, so page to pane may go darker there. Ghost
     buttons are at least +0.03 over what they sit on; Reload's face at least +0.03 over Later's.
  4. *Context through inheritance.* `tokens.css` declares the page values of `--light-raise-*` and the fills built
     from them; every lit surface declares them again (a custom property resolves `var()` where it is declared). One
     name, `--fill`, is right on the page and inside a pane; no per-screen recipes.
  5. *The light is soft, never a line.* A blurred top glow (negative spread, top edge only), a static catch light at
     the top centre 8 px deep (inside the smallest top padding above words; 14 px was first drawn, but the line
     plates and compact rows start their words 8 to 12 px down), a soft shade at the foot and a drop that grows with
     the level. No
     `inset 0 1px 0` hairline, no `::before` rim: the no-edges rule stays.
  6. *One key light above*: every tint and light runs at 180° or is flat.
  7. *Liquid refraction on at most three surfaces a screen* (replaced by §60 and ADR-117, a lens per surface within a budget): the existing hero surfaces only (the review took the
     page title plate's bend and its own blur away, and Money's band blurs without bending, so Money stays at
     three; `e2e/refract.spec.ts` counts them at 1440 and 390); nothing new on cards, buttons, toasts, the stat tile
     or the update bar. Nested glass and controls inside a
     blurred surface draw no blur of their own.
  8. *Hover adds light, press takes it away*; no hover is darker than its rest. Only `background-color`,
     `box-shadow`, `transform`, `opacity` or registered numbers transition; never `backdrop-filter`.
  9. *The Reload button is a colourless lens* (`.btn--lens`): clear glass with no tint at all (a near-transparent
     white face, a catch light on its top edge, a clear rim, a soft inner glow, the drop of a raised thing), bone
     words, no vermilion, no shine sweep, no glow and no backdrop-filter of its own (inside the blurred bar a second
     blur laid the bar's tint again and made it darker than Later over a white thumbnail); it reads as the primary
     choice beside Later (a ghost, still a pill with a soft rim of light) by light alone. The desktop
     app's Update stays vermilion: the owner did not ask, and it is a download.
  10. *Tinted chips* lay bottle green 0.35 under their colour (`CHIP_UNDER`, was deep green) and a little bone
      between the two (`CHIP_TINTS`: leaf 0.04, vermilion 0.13, amber 0.02), so a chip is a step of light over its
      row in every look. The danger button lays its vermilion over the raise's own fill for the same reason.
  11. *The lead panel is the brightest pane*, not the dimmest: the panel's green under a 0.075 light, a whole step
      over a plain panel.
- **Alternatives.** *A 1 px white rim* (the refractive-glass recipe's lit edge): a drawn edge, which the owner banned
  in ADR-45. *Raising the base veils to 0.82 or more* so the light needs no pay: the owner said 86 % solid did not
  feel see-through. *Lifts without pay*: under AA. *Displacement on every card*: the Windows WebView2 hover lag of
  PR #159. *A pay of 0.06*: a panel exactly at 4.50, no margin. *A raise of 0.12 / 0.06*: E3 at 4.44 in Colours. *A
  lens of 0.42 / 0.14*: darker than Later over white. *A floating hover with + 0.10 green*: darker over white.
- **Consequences.** The see-through cost of the ladder: about 28 % of the app's own backdrop shows through a panel
  (67 % before ADR-87) and 11 % of a white desktop or photo (27 %); between panels nothing changes. To relax it, change
  one constant (`LADDER_STEP` or `LADDER_DEPTH`) and every look's pay recomputes. Over a white desktop or photo a pane
  sits darker than the page, and every level above it is a visible step brighter. Floating layers
  plan for a white thumbnail under them, so they can read dimmer than a small bright mark right under them; their
  elevation is the largest shadow. `test/background.test.ts` recomputes every contrast and brightness step over every
  look (the margins are 4.51 to 4.65 at the tight spots), `e2e/light.spec.ts` measures the steps in the render. The
  owner judges the real see-through window.

## ADR-88 Reference videos from a link: Clips Funded's own pinned fetcher behind an egress guard, and one drop hook

Amends ADR-78 (its "Reference links to other people's videos are not downloaded").

- **Context.** The owner (2026-11-23, with a screenshot of Clips Funded › References, whose card had only "Upload a
  video" and "Found one online? Save it to your device first, then upload the video file."): "i should be able to
  upload with drag and drop (which there isnt currently so fix that" and "and i also want a feature to just paste a
  link instead of uploading a video directly". Clips Funded's runtime had no downloader on purpose, and its drop was
  one card's handlers: invisible, flickering on every child, refused everywhere else, and missing the window guard
  when the app opened straight into Clips Funded. A fetch from a link the owner pastes is a server-side request to an
  address someone else chose (SSRF): the runtime can reach the instance metadata service (169.254.169.254, the
  container credentials at 169.254.170.2) and AWS's own addresses.
- **Options.** Where to fetch: the API Lambda (29 s, no ffmpeg), Clip Factory's runtime and its job flow (its
  cookies, proxy and PO tokens are already wired in), or Clips Funded's own runtime with its own pinned copy. How to
  hold the fetch to the public internet: trust yt-dlp's own checks, an egress rule in the VPC (the runtime is on
  AgentCore's public network: no security group to tighten without new infra), or a local proxy that every byte goes
  through. Which links: any https link, or an allowlist of sites and URL shapes. Drag and drop: patch each upload
  site, or one shared hook.
- **Decision.** (CONTRACTS §45.40, §45.11.1, §12.5)
  1. *Clips Funded's own fetcher.* The action `fetch_reference` on `cf_prod_story_agent`, a `reference_fetch` job
     with one step ("Get the video"); its own pinned `yt-dlp[default]==2026.12.12` (Clip Factory's pin). Code shapes
     are copied from Clip Factory (`sources.py`, `contentrewards/fetch.py`, `logo.py`), never imported (ADR-76).
     Nothing of Clip Factory's cookies, PO tokens, proxy secret, Mac fetch, TikTok helper or social tokens is used;
     IAM already keeps the stories role out of `private/` and Clip Factory's secrets. No Terraform change. YouTube
     gets Clips Funded's own PO-token sidecar from the start (ADR-52's way: bgutil's server built into this image
     from upstream, pinned by sha256, `player_client=default,mweb`, its calls through the fetch's guard; `pot.py` is a
     copy of Clip Factory's, never an import), because ADR-52 and ADR-59 found YouTube blocks AWS addresses.
  2. *One allowlist, three copies, one fixture.* Seven sites (YouTube, TikTok, Instagram, Facebook, X, Google Drive,
     Dropbox), exact hosts and URL shapes, https or no scheme only, no user info, port 443 or none, ≤ 2048
     characters, only the kept query keys, the same hand parser in the API, the agent and the web, all three tested
     against `stories/agent/tests/fixtures/reference_links.json`. The API refuses anything else with a sentence before
     any job exists; the agent checks the link again before it fetches.
  3. *The egress guard (SSRF rules).* `netguard.Guard`, a CONNECT-only proxy on 127.0.0.1 started for one fetch,
     carries every byte of it (yt-dlp gets `--proxy` and the proxy variables; Drive and Dropbox go through
     `set_tunnel`): only `CONNECT host:443` (anything else, plain http included, is 405); the host must pass
     `safe_host`; every resolved address must be public (no loopback, private, link-local 169.254.0.0/16,
     `fd00:ec2::/32`, multicast, reserved or unspecified), and the tunnel connects to the checked address itself, so
     DNS rebinding cannot reach a private one; every redirect and CDN hop is a new CONNECT, checked again; all
     incoming bytes count against one cap (`min(2 GiB, (free − 512 MiB) / 2)`) and every tunnel closes past it; 60 s
     idle, at most 16 tunnels; logs hold host names and counts only.
  4. *yt-dlp held to the allowlist.* Argument lists only (no shell), `--ignore-config`, `--no-playlist`,
     `--playlist-items 1`, `--no-cache-dir`, `--use-extractors` with exactly the seven platform extractors and never
     `generic`, `--` before the URL, never `--cookies`, `--exec`, `--load-info-json` or a user-supplied `-o`; a test
     checks offline that every platform shape in the fixture has an allowed extractor. A link shape only `generic`
     takes and nothing leads from is out of the table. Facebook's own Share › Copy link (`/share/r/`, `/share/v/`)
     and `fb.watch` are opened first through the guard (at most 3 redirects on Facebook's own hosts, or the page's
     `og:url`), and only the Facebook video link they lead to, checked again with `clean_link`, goes to yt-dlp.
     Live, over 10 minutes and over the cap are refused from `-J` before anything is downloaded; the download is
     capped again (`--max-filesize`, the guard) and the file is probed (a video of ≤ 600.5 s, ≤ 2 GiB) before it is
     stored.
  5. *For study only, kept private.* The file becomes the reference's own `ws/…/references/{refId}/source.mp4`,
     analyzed like an upload; the keep settings apply; nothing is published. The final write is fenced on
     `currentJobId`, and a refused write deletes the uploaded file.
  6. *The plain fallback.* Every failure says why in kid words ("upload it", the same on a phone) and keeps "Upload a
     video" and the page drop; "Try again" asks once more (`POST …/references/{refId}/fetch`) and is the main button
     only when asking again can work. A link added on the list that does not arrive opens its own page, like one that
     arrives; the same link pasted again says where its Try again is.
  7. *One drop hook.* `useFileDrop` (element or page zones, a counted highlight, text into text boxes untouched,
     Ask's own drops never taken), `DropOverlay` (one glass layer and pill in each app's own glass, a shaking coral
     refusal, an sr-only status line) and a window guard installed once in `main.tsx`; Clip Factory's new-job card
     keeps its own drop code.
- **Consequences.** A pasted link works without the owner saving the file first, and every upload site takes drops.
  The runtime image gains yt-dlp (its build check runs it, and the self-check confirms the extractors without
  `generic`). YouTube's, TikTok's, Meta's and X's terms forbid downloading or automated collection: the fetch uses no
  login, is for study only and keeps the files private; the owner decides whether to keep it on. Many platforms block
  downloads from cloud addresses, so some links will still fail and say so (the PO token raises YouTube's odds but
  does not guarantee them; Instagram may want a login, and no cookies are used). The image grows by about 175 MB for
  the PO-token server. Follow-ups: "Get it again" for a link reference whose file a keep setting cleared; Vimeo or
  other sites as rows of the table; one public link per site tried on the live app after the deploy.

## ADR-89 Clips Funded posts TikTok through the same Mac: one helper, two lanes, the right account checked every time

- **Context.** Since ADR-83 and ADR-86 the owner's Mac posts Clip Factory's TikTok clips for everyone, out of sight.
  Clips Funded posts TikTok through Clip Factory's shared TikTok app, still in Sandbox, so its API posts can only be
  Only me. On 2026-11-23, with a screenshot of Clips Funded › Social accounts › TikTok connected as @clips.funded, the
  owner said: "btw i want the same way we upload to tiktok in clip factory for clips funded". Hard rules: never cross
  accounts (Clips Funded never touches Clip Factory's, and the other way round); every Clips Funded post carries
  TikTok's AI label and is never branded; Clip Factory's flow (four auto-posting runs a day) stays exactly as it is;
  an older helper never picks a Clips Funded job; no password in chat, logs, files or the server; no Terraform change.
- **Options.** (1) A second helper install with its own launchd job: two Chromes racing for one Mac, two sign-ins,
  and nothing to keep Clip Factory first. (2) Clips Funded jobs in Clip Factory's `/v1/tiktok/mac` queue: one queue,
  but Clips Funded data in Clip Factory's partition and Clip Factory's Lambda reading Clips Funded's accounts, which
  §45 forbids. (3) One helper with two lanes: Clip Factory's lane unchanged on the wire, and one lane per Clips Funded
  workspace on new routes in Clips Funded's own Lambda and partition, each lane with its own Chrome profile, port,
  ledger, needs-you and login. For the @clips.funded login (it signs in with Google): (a) a TikTok password for
  @clips.funded in the Keychain, which he would have to make and type; (b) an email-code login, which still needs his
  inbox and his turn each time; (c) one visible sign-in in the lane's own Chrome profile with the TikTok app's QR code,
  the helper never attached to that window (Continue with Google there would type his Google password on the Mac, so
  the code is the documented way, and the window's profile is hardened so it can't save a password either).
- **Decision.** (CONTRACTS §47.10, §45.14) Option 3 with login (c). Helper 1.2.0 runs Clip Factory's lane first every
  tick, exactly as 1.1.0, and a Clips Funded lane only when Clip Factory's has nothing to post, resume or find; a ws
  error never reaches Clip Factory's lane. Before Studio › Posts is read, right before Post, before every look for a
  link and on the link itself, the helper reads the signed-in handle (the passport answer, Studio's own post links,
  the page's rehydration data) and refuses unless it is the lane's target: the job's recorded `@handle` for Clips
  Funded, `GET /v1/accounts`' TikTok handle for Clip Factory (else the one account of the helper's own Clip Factory
  posts, so a 1.1.0 Mac goes on as it did). Each lane also refuses every other lane's account by handle and uid, both
  ways. The server's claim re-checks the open_id and the stored handle, and done refuses a link on another account. Clips Funded's Mac posts are always Everyone with Comments, Duet
  and Stitch on, Disclose post content off and TikTok's "AI-generated content" switch on and read back (no switch, no
  post). `MAC_WS_FROM = "1.2.0"` gates the queue and the claim. The switch is `StoriesConfig.tiktokMac`, shown as **My
  Mac posts TikTok** in Clips Funded's TikTok card, which also shows the Mac's state and **Log in on my Mac**. The web
  rows follow Clip Factory's Mac rows in Clips Funded's own words; a post the API made Only me (`onlyMe`) offers **Post
  with my Mac** and is handed over in place, so a story keeps one TikTok row.
- **Alternatives.** *Reuse Clip Factory's routes with a workspace field*: Clip Factory's Lambda would read Clips
  Funded's partition. *Caption matching for Clips Funded's lost posts* (as Clip Factory's `findExisting`): an older
  story's post with a similar caption could be taken as done, so a ws lane relies on the server's never-twice rule and
  the baseline saved at pressing. *A Keychain password for @clips.funded*: a password he never had to make, in one
  more place. *Reading the handle from www.tiktok.com's feed links*: those are other people's videos, so off Studio
  only the account's own data counts.
- **Consequences.** No Clip Factory route, server file, web file or Terraform changes; Clip Factory's ping keeps its
  keys and now says 1.2.0 (and `paused`, with why, when it can't tell which TikTok is Clip Factory's). A Clips Funded
  post can make one Clip Factory job wait one tick at most (about 40 minutes at worst, when it meets a logout). A later
  TikTok logout of @clips.funded is the owner's turn again (no saved login): the row says so with **Set it up** and the
  card has Log in on my Mac, which clears the profile's old cookies first. A paused Mac has **Start my Mac again** in
  Clips Funded too (the same pause as Clip Factory's). If no handle source is readable, nothing posts in either lane
  (`whoami` before 1.2.0 starts is the go-live gate). TikTok may link two
  automated accounts on one Mac and network, so an automation flag could hit both; the owner accepted the automation
  risk for @lamo.clips on 22 Nov. Mac-posted Clips Funded videos get no view numbers yet, and It's on TikTok is
  paste-only (no Find it for me); both are follow-ups.

## ADR-90 The sound samples are rendered ahead of time from the renderer's own synth

- **Context.** The owner (2026-11-23), on a character's Sounds tab: "id like everything here to be in samples so i can
  here what each sounds like". The videos' sounds come from one numpy synth in the stories agent
  (`stories/agent/.../audio.py`, CONTRACTS §45.11.3), with no audio files; the web had nothing to play.
- **Options.** (1) A TypeScript copy of the synth in the browser (Web Audio): two synths to keep equal, and what he
  hears drifts from the videos. (2) An API route that renders on demand: new infra, a wait on every tap, and Lambda
  time. (3) Render every sample ahead of time with the agent's own synth into small files the web serves.
- **Decision.** (CONTRACTS §45.41) Option 3. `python -m lamostories_agent.samples` renders each effect and each noise
  (both voices at all 31 pitch stops) as one event through `audio.mix`, the videos' chain without the final loudnorm,
  then mono, the end silence trimmed, one library gain (2.28, the loudest at -1 dBFS, so the files keep the videos'
  levels against each other) and a 64 kbps MP3: 705 files, 4.07 MB, under `web/public/sounds/stories/<recipe>/`.
  `recipe` hashes the tokens of audio.py and samples.py (comments do not count; `ast.dump` was not used because its
  text changes between Python versions) and the settings, so a changed synth is a new folder name that also gets past
  the 1-hour browser cache. The web plays them with Web Audio, one at a time, from a play button beside each chip;
  tapping a chip still only picks it.
- **Consequences.** No infra and no API. The repo holds 4 MB of MP3s; the service worker never precaches
  `public/sounds/`, so neither app's install grows. `test_sound_samples.py` fails while the files are stale (the
  recipe, the file list, and PCM spot renders against the manifest), and ci.yml runs it when the files or
  `samplesRoot.ts` change: after a change to audio.py, run the generator (it needs ffmpeg) and commit its output. The
  samples are the built-in synth's; when the workspace picks another effects maker the part says "Effects may sound a
  bit different in videos."

## ADR-91 A car of the cast is a car prop with a castId, kept in its own `cars` map

- **Context.** The owner (2026-11-23) wants a character that is a car, made in cartoon style from real photos, picked
  among several generated cars, for a series "where its a guy buying a car and then driving it for the first time",
  with the main character. The built-in animator had people only (`cast`), and cars only as plain props.
- **Options.** (1) Make a car an actor in `cast`: every people part (geometry, motion, faces, bubbles, noises) would
  branch on the kind. (2) Keep `cast` people only and put the cast's cars in a separate `script.cars` map; a car prop
  with `castId` is drawn as that car, with its own `CarLook`. Also: (a) one model call per option, or (b) one call
  that makes 3 options, so the photos are sent once.
- **Decision.** (CONTRACTS §45.42, §45.43) Option 2, with (b). Two kinds: person and car ("an animal" and "a thing"
  need rigs of their own and are follow-ups). A car is drawn by `engine/car.ts` in the side and top views (8 bodies,
  paint patterns, windows with riders behind the glass, wheels, lights, optional eyes on the windscreen or in the
  headlights, off by default) and moves by prop actions (the new speed_up, bounce, honk, blink and stall). Plates are
  plain and badges never drawn: the engine has no text shapes, the prompt forbids makes and models, and the checker
  strips a brand that gets through. A cast is 1 to 3, at most one car and someone to drive it.
- **Consequences.** People code and old scripts are unchanged; the shape goldens keep every prim (only
  `ENGINE_VERSION` goes 5 to 6). The writer and the idea agent get the car as a cast entry with words, never a look.
  `CHAR#` gains `kind` and `car` (a missing kind is a person). A car design costs one call for 3 options, a person
  design what it cost before. Cars have their own place in the rail, Cars, right under Characters (the owner asked
  for it twice), and Characters shows the cars too, each with a Car tag. The rail's 12 pages keep 48, 44 or 40 px rows,
  never lower than 40 (the first build's shared rows went down to 32 px); in a window too short for twelve 40 px rows
  the rail's list scrolls.

## ADR-92 A series' memory is data kept per series, written by a recap task after each approval

- **Context.** The owner (2026-11-23): "Can you create a folder for each series i create so it is organized and if
  you think it good maybe it could save context from previous videos if they are in the same folder".
- **Options.** (1) Keep it in the workspace memory (MEM#): it would mix series, grow without a bound and fill the
  owner's own memory. (2) Rebuild it from every earlier script for each new idea or video: large prompts and cost
  that grows with each episode. (3) A `SERIES#` item per series with a short story so far and one summary per
  episode, written by a task after each approval, and a bounded slice of it sent to the idea agent and the writer.
- **Decision.** (CONTRACTS §45.44) Option 3. A series is a folder (a name, a line, a cast and a cover) and a place in
  the rail, with an "All ▾" switch on Ideas, Production, Review and Library whose choice lives in the address
  (`?series=`), never in a hidden filter. After an approval, a `series_recap` task (the creative director, routed as
  `text_edit`) writes the episode's summary (≤ 400) and the story so far (≤ 1500, in Who, Places, Running jokes and
  Where things stand), under a version condition; the owner can read and edit it. `series_context` sends the story so
  far, the newest 5 summaries, up to 20 earlier titles and the cast, at most 8000 bytes.
- **Consequences.** An approval never fails because of the recap (it is best effort, and the folder offers "Write it
  again"). Episodes and their numbers are worked out on each read. Deleting a series never deletes a video: its
  videos and ideas move to "No series". No infra: the same table partition, and API Gateway already proxies the
  routes. The series memory never goes into MEM#.

## ADR-93 Night drive is a drawing style in the one engine: an `art` field, cuts between shots, surface drawing only

- **Context.** The owner (2026-11-24) sent a reference video of a cartoon drive at night and asked for their videos
  in that style, "a little bit more detailed", keeping every feature: "its just a simple design style change". The
  look needs soft lines, cel shading, a muted night palette with sodium lamps and glow, and film-like shots inside a
  car (the driver's eyes through the windscreen, the face, the mirror, the speed dial, the pedals). Every old story,
  golden and preview had to stay as it was, and the preview and the final video had to stay the same picture.
- **Options.** (1) Replace the drawing outright: every old story and golden would change, and there would be no way
  back to the bright look. (2) An AI video model or an ffmpeg filter for the look: the preview could not match the
  final video, and a filter cannot add shots. (3) A drawing style in the same engine: `StoryScript.art`
  (`"night_drive"` or `"classic"`, a missing field is classic), surface drawing behind `nightDrive()` with the
  geometry unchanged, and `Scene.cuts` for shots inside a scene, all as the prims both drawers already paint.
- **Decision.** (CONTRACTS §45.45) Option 3. New videos are made in Night drive (the workspace's `video.art`
  default, which the owner can set back to Bright in Settings › Video or per video in Production › New); the engine
  itself never reads a missing `art` as Night drive. Own colours (skin, paint, a place's palette) are lit by the
  place's light (`grade`); palette tokens are final. One new place (`highway_night`) and eight shots (`shots.ts`,
  `perspective.ts`, `carView.ts`); cuts are hard, the action and sound go on across them, and the writer cuts every 2
  to 4 seconds. A vignette of prims, no film grain (it would need a new prim kind in both drawers). `ENGINE_VERSION`
  is 7. No preset copies the reference's characters, and the reference is never copied into the repo or a prompt.
- **Consequences.** Bright draws byte for byte as before (the shapes golden changed only its engine field), and a
  night goldens file pins the new look prim by prim; `raster.py` is checked against the same frames. Night frames have
  more shapes, so the writer's estimate reads measured counts per place, prop and shot. Rasterizing a night shot is
  about 1.7 to 2.3 times the Bright highway's time a frame (a faster polygon fill is a follow-up). The look reaches
  final videos only through the PR and the agent image's CI deploy; no infra changes and no data is reset (older
  workspaces get `video.art` filled in on read).

## ADR-94 A skipped platform is hidden everywhere but Settings and Social accounts

Supersedes §17.13's skipped rows on the floating setup list, §45.36 E15 for platform steps and §45.36 E18's card
columns on Clips Funded's Social accounts. The contract is CONTRACTS §48.

- **Context.** The owner (2026-11-24, with a screenshot of Clips Funded's Dashboard showing "Finish setting up: 1 left
  · Connect X · Open setup" and "Connected accounts 4 of 5" after X was skipped): "if i skip on a platform setup then
  i dont want to see it anywhere except in settings or social accounts tab". In the same message, with a screenshot
  of Clip Factory's Set up posting: "can you make the social account page to look organized like this".
- **Decision.**
  1. *One rule in both apps (rule S).* A platform the owner confirmed as skipped, and that is not ready (Clip Factory)
     or not connected (Clips Funded), is left out of every reminder, count, "N left" list, nudge, "connect X" link and
     Ask suggestion. It shows only in Clip Factory › Settings › Posting › Set up posting and Clips Funded › Social
     accounts (and Clips Funded's setup, which its nav counts as Settings), each with Un-skip. Counts are "N of M"
     over the platforms not skipped. Ready or connected wins over a skip, and the skip is then dropped, so a platform
     that later needs the owner comes back.
  2. *Clips Funded keeps its existing store.* Platform skips are the platform keys of `ONBOARD.skipped`, written by
     the existing `PATCH …/onboarding {step, skipped}`. The API marks `SocialAccount.skipped`, gives
     `Onboarding.total` as 11 minus the platform steps skipped, and leaves skipped platforms out of the dashboard's
     accounts and Needs you. A read that finds a skipped platform connected drops the skip with one conditional put.
  3. *Social accounts becomes a list and pages.* The list page has a header card, a progress card ("N of M ready" with
     a ring) and a 2-column grid of rows (icon tile, name, one status word, one line, a check or an empty circle, a
     chevron). Each row has its Skip (asked first) or Un-skip and opens `/stories/connections/<p>`, which holds the
     platform's card as it was. The OAuth return lands on that page.
- **Alternatives.** *A new SKIPS item or route*: a migration and a Terraform change, for what `ONBOARD.skipped`
  already stores (the owner's X skip was in it). *Hiding a skipped platform from Social accounts too*: no way back,
  against "except in settings or social accounts tab". *Keeping skipped rows on the floating list with Un-skip*: the
  list is a reminder, which the owner said he does not want. *Keeping the masonry cards with rows above them*: two
  ways to do one thing on one page.
- **Consequences.** The owner's stored X skip takes effect on deploy, with no data rewritten. A skip never turns a
  posting switch off: in Clip Factory, "Your Mac posts TikTok" keeps posting if TikTok is skipped while it is on, and
  the clip page's stack for a skipped X with no post says only "Not posted here." (no Set up or Where clips go link).
  Whether a TikTok skip should also pause the Mac is left to the owner. Each app's skips stay its own.

## ADR-95 An owner's script is staged, never written: a faithful adapter, a code check and a report-only fact check

- **Context.** The owner (2026-11-24), about Clips Funded: "i also want the option to write my own script ... of
  what happens". Until now the AI wrote every story (an idea, then Write the story). The owner wants a clear option to
  write what happens and to get a video made from their script: their events in their order, their characters and
  cars from the cast, their words on screen as written (the videos have captions and no voices), and the series'
  memory. The AI may only fill what the engine needs. The AI path stays as it is, and stays the default. ADR-74
  (safety videos only from checked guidance) still holds, and an 8 year old must be able to use it.
- **Options.** (1) Send the owner's text to the writer as a brief: the writer would rewrite it, which is exactly what
  the owner does not want, and nothing would prove it kept the script. (2) A new "stage" task kind and model setting:
  new config, API, web and resolve cases for what the existing "Plan the animation" task already is. (3) A structured
  script (2 to 12 scenes of "What happens" and an optional caption, with who and where) staged by a faithful adapter
  on `animation_plan` whose schema has no words on screen; code puts the owner's captions in as `w_sN` cues and a
  code check proves the order, the cast, the place, the words and that every piece of each scene is tied to something
  drawn, with nothing added beyond small fillers; the fact check reports and never rewrites.
- **Decision.** (CONTRACTS §45.46) Option 3. Production › New's idea Pick gets a third choice, **Write it myself**
  ("Use an idea" stays the default): a scene list with counters, ↑ ↓ ✕, Paste a script, who and where read from the
  words, one plain question for an unknown name ("Who is Max?"), and a "Your video" strip. `ownScript` is an optional
  field on POST and PATCH stories and on the `STORY#` item; the API gives the scene ids, refuses a value over its
  limit with a kid sentence and never cuts it. The agent's adapter gets one more try when the check fails; then the
  job stops with an honest sentence naming the scene, and nothing is saved. Check the facts still runs (a topic
  matched from the owner's words for every kind, so a script that teaches safety is always checked): the owner's
  events, captions and beats are only reported ("Your scene 2 …"), only the AI's post captions are fixed, and the
  video cannot be approved until the check passes; Fix the words opens Change my script at that scene. Review's Ask
  for changes becomes Change my script, with no note box. A caption-only change re-runs only the caption steps.
- **Consequences.** With no `ownScript` every path is byte for byte as before. No new route, task kind, table,
  index or Terraform change, so no owner data is touched; old stories have no `ownScript` and read as before. The
  engine now counts a caption's and a title's length in letters (code points, as the API does), so a 60-letter
  caption with emoji is never refused; ASCII text counts the same, so no old script changes. Code cannot prove that a
  beat really "shows" its piece of the text (a report-only final look over the owner's scenes is a follow-up), and
  any change to what happens stages every scene again.
- **Review round (2026-11-24).** Three reviews and 18 attack cases showed the code check trusted the adapter's own
  answer about which beats show which piece. It now also proves: who does each event (a piece's beats are by who it
  names, or their car or its rider); the order of the events inside a scene; that no event action, event sound or
  event prop is drawn unless the words say it (at most one drawn a bit differently per piece, told in the note);
  that a piece shown only by idle beats, the place or the camera says how; that a left-out name never hides the rest
  of a piece; that a scene with no Who has exactly the cast its words name; and that every name nobody gave, and
  anyone the cast lost, stops the video before a model is asked. A name the owner answered (another name for someone
  in Who, or the new "Not a name") is kept as the scene's optional `known` (additive). Remake this scene stages the
  whole script once the script has changed. In the fact check a problem only with the AI's staging sets that scene
  up again once (a staging fix, never a rewrite), the owner's words are data and never instructions, and the
  owner's driving words always guard the check. Captions refuse `{`, `}` and `\` (the burned-in words would change
  them) and the agent image draws emoji (Symbola). The web says "Type an idea" for the AI path, asks nothing about
  everyday words, and says "Your script" once on the video's page. A name at a sentence start is still asked about:
  skipping it would let the AI give Max's part to someone in the cast.
- **Re-review (2026-11-24).** 30 more attacks (24 got through) showed the check still trusted the adapter's pieces
  and only policed added events. Options: (a) ask a model to judge faithfulness (it can be fooled the same way, and
  costs a call); (b) read the owner's own words in code. Chosen: (b), in a new pure module `own_words.py` (§45.46.10):
  the events the words say are owed, by who does them, in their order, as many times as they say; what the words say
  does not happen is never drawn; a face never shows the other feeling; someone the words say is away is not drawn;
  the caption no longer allows an event (the adapter never reads it, so only an unfaithful staging could use it, and a
  caption-only change can then never leave a stale event); the note names every event drawn differently and is never
  cut there; a zero-width space and decomposed letters change nothing. The fact check never sets a scene up again
  for a beat that draws the owner's own event ("very fast"): it is reported. A pronoun two people could be is the one
  case code cannot settle without knowing who is a he or a she: it is settled by a character's description or the
  script's own "his"/"her", else either may be drawn and the note says who. Strict word lists on purpose: an owed
  event the words only seem to say would stop a kid's video, so idioms ("falls asleep") are excluded and a thing's
  event ("the snow falls") is never a cast member's. The web puts the cast's one car in every scene whose words say
  car or drive, carries Who (and Where, for a scene that names nobody) from the scene before, asks fewer silly
  questions, and an owner's script of another kind gets a checked topic only when its words are about driving.
- **Round 1 of the re-review (2026-11-24, PR #201).** 80 more attacks (77 got through) showed the code reader owed
  events the words only mention ("afraid of falling", "If Lamo falls", 'shouts "Jump!"', "Lamo's ice cream falls"),
  so the retry was told to draw them and the faithful staging was lost with no note; that a character's own he or she
  could be unlearnt by the words; and that a hug's feeling went to the one hugged. Options: (a) keep owing every event
  word and let the note explain (the retry still changes the story); (b) owe only what the words say happens, and let
  a mention be drawn or not. Chosen: (b) (§45.46.11): an event after a fear, a wish, an "if", a future, a warning, "to"
  or in quotes may be drawn and is never owed; who does what is the names right before the event (each of "Lamo and
  Rosa"), an owner's thing is not its owner, a car's event is its owner's car; a description's he or she always wins;
  counts are exact and an event said again is owed again; a car's stop, getting in and out of a car and a cast car's
  tricks are events too. The web never puts an answer ("seen", "out") in the cast, makes a friend's character in place
  ("Make Zara", the usual look: the draft is never lost to a page change), lets one who joined by themselves leave
  again, and carries Where with the same people. Still open, on purpose: genders the descriptions do not give leave a
  pronoun open (either may be drawn, the note says who); "alone" with an open pronoun keeps everyone wanted.

## ADR-96 Campaign and paid clips post TikTok through the Mac with TikTok's label

- **Context.** Since ADR-86 round 3 (D1) a campaign clip never got a Mac post and a Review card with Your brand or
  Branded content ticked held Upload for TikTok (CONTRACTS §47.9): the helper could not set TikTok's commercial content
  disclosure, and the Mac's done never reached Content Rewards, so a campaign clip on TikTok could neither earn nor
  keep to TikTok's Branded Content Policy. The owner treats Content Rewards campaigns as paid partnerships and wants
  every clip on TikTok through his Mac ("its always the automation that covers it"), at most reach, never made for
  kids, with nothing on his screen while the helper runs.
- **Options.** (1) Keep skipping TikTok for campaign clips until TikTok approves the app: the campaigns that pay for
  TikTok earn nothing there meanwhile. (2) Post campaign clips through the Mac without the label: breaks TikTok's
  Branded Content Policy and risks the account. (3) Give the helper a disclosure step, read back like privacy, let the
  server hand the card's own TikTok choices (and a campaign's Everyone with Branded content) to the Mac, gate labelled
  posts on a helper that sets the label, and send the Mac's posted link to Content Rewards.
- **Decision.** (CONTRACTS §47.12) Option 3. Helper 1.3.0 opens Show more, sets Disclose post content with Your brand
  and Branded content from the job and reads them back (again right before Post), or stops before Post. The server
  takes the card's own TikTok row for a Mac post (`tiktokMac: true` on Upload), keeps a paid clip's label on the clip
  (`tiktokLabel`) for Post with my Mac and Send these to my Mac, gives every campaign clip Everyone with Branded
  content after all of Upload's campaign checks, stops a closed campaign's Mac post at its claim, never lets a helper
  older than `MAC_BRAND_FROM` claim a labelled post, and sends the Mac's posted campaign link to Content Rewards
  (`contentrewards.submit.send`, its 30-minute window). The Review card's Mac-mode TikTok row is the clip's own again
  (who can see it, the switches, Commercial content), starting on My settings with no tap.
- **Consequences.** Every field and body key is additive and nothing changes for an older web (My settings, as
  before). The helper on the Mac must be reinstalled from main before a labelled post goes; until then such a post
  waits and says so, and nothing is posted without its label. TikTok Studio's controls can change: the step finds
  them by their own words and fails closed. What TikTok shows after Post on a branded post is not verified live (the
  probe never posts); the first one is watched. Amends
  [ADR-86](#adr-86-no-manual-tiktok-sheet-the-mac-is-the-only-way-to-tiktok-until-tiktok-approves-the-app) (D1).

## ADR-97 Video drafts are their own item; vehicles are car bodies shown as Vehicles; roles are additive fields

- **Context.** The owner wants to save Make a new video before making it, a main character and a villain per video,
  and vehicles (plural, "it could even be a plane") made from outside and inside photos, with the Cars tab called
  Vehicles (CONTRACTS §45.47). Hard rules 2 and 4 forbid renaming stored names or replacing live data.
- **Options.** (1) Save a draft as a STORY# with status `draft`: that status already means "Not made yet", Make it
  would start production with nothing stale, and the idea would be marked used too early. (2) A new `VDRAFT#` item.
  For vehicles: (a) a new `kind: "vehicle"` and renamed fields (`script.vehicles`), which breaks every saved car and
  script; (b) keep `kind: "car"` and add bodies grouped into families worked out from `body`.
- **Decision.** Drafts are option 2: `VDRAFT#{draftId}`, `type="ws_video_draft"`, at most 50 of 32 KB, checked
  loosely, kept on the server and deleted in the same transaction that makes the video. Vehicles are option (b):
  bodies `bus`, `motorbike`, `plane`, `boat`, `VEHICLE_OF` for the family, an optional `CarLook.interior` from the
  inside photos, a `side` per reference, and the sets `sky` and `sea`. Only the visible name changes to Vehicles
  (`/stories/vehicles…`; `/stories/cars…` and the route names stay). Roles are a new optional `roles` on StoryInput
  and Story (`mainId` is the first person; `villainId` another person); a story's cast grows to 4 (3 people, 2
  vehicles); series and idea casts stay at 3.
- **Consequences.** Every change is an added field or item, so old cars, stories and scripts read as before and no
  migration is needed. A plane or boat is still a cartoon drawn by the car rig; cockpit, handlebar and helm shots and
  photo-real vehicles are follow-ups. Amends
  [ADR-85](#adr-85-the-second-app-is-called-clips-funded-on-screen-every-internal-name-stays) only by adding another
  visible-only rename (Cars to Vehicles).

## ADR-98 A vehicle's likeness is a measured outline plus named parts in one optional `detail` object

- **Context.** The owner wants the cartoon vehicle to be recognisable as the real model in the photos, "overboard
  with the realistic part", still cartoon and animated (CONTRACTS §45.48). Saved vehicles must not change, and the repo
  forbids any make, badge or logo.
- **Options.** (1) A library of about 45 model-like rows with a morph: strong near a row, 45 rows to hand-tune.
  (2) A free traced outline of about 20 points: closest in a picture, but self-crossing traces, side view only, parts
  float. (3) 35 whole-number landmarks (nose, windscreen, roof, deck, tail, axles, belt) plus named parts.
- **Decision.** Option 3, in one optional `CarLook.detail` object with a master switch: absent draws byte for byte as
  before; present uses a second drawer. One rules table in `carDetail.ts` is the source (the API reads a generated JSON
  copy, the agent reads the engine's catalog), `fitProfile` makes any in-range numbers drawable, presets are frozen
  under `v` 1, the options of a design are the same vehicle at different cartoon levels, and the budget is measured.
  `ENGINE_VERSION` stays 7.
- **Consequences.** About 2,500 new lines beside the classic drawer, which never gains detail. The AI's numbers from a
  photo can be off by a few points, so presets, a `study` step, four example profiles and the clamp carry the risk.
  Motorbike, plane and boat outlines and the second look are follow-ups. Amends
  [ADR-97](#adr-97-video-drafts-are-their-own-item-vehicles-are-car-bodies-shown-as-vehicles-roles-are-additive-fields)
  only for how a vehicle is drawn.

## ADR-99 Night drive's people are chunky

- **Context.** More shape for the owner's character, still cartoon (CONTRACTS §45.49). Poses, the camera and every
  saved character hang on `geometry()` and the stored `CharacterLook`, and a night person is at most 92 prims.
- **Options.** Three looks drawn from the real engine: Soft (same build, shaped parts), Tall (new proportions, a neck)
  and Chunky (bold toy-like shapes, joints unchanged). Reviewers scored appeal, phone readability and animation safety.
- **Decision.** Chunky, picked by the owner. Only night drive's drawing changes; `geometry()`, `motion.ts`, `scene.ts`,
  `shots.ts` and `CharacterLook` stay; joined same-colour shapes pay for the detail inside the same budgets.
- **Consequences.** The owner then asked for the old dot eyes only (version 9). `ENGINE_VERSION` 8 and new goldens; Bright and old scripts without `art` are unchanged; the bust
  body and wheel hands are partly today's drawing (§45.49). Amends
  [ADR-93](#adr-93-night-drive-is-a-drawing-style-in-the-one-engine-an-art-field-cuts-between-shots-surface-drawing-only)
  only for how a person is drawn.

## ADR-100 Real glass is a lit bevel everywhere and a bending rim on the big cards, never a new colour

**Context.** The owner wanted all of Clips Funded to look like real glass, same colours. Only three hero cards bent.

**Decision.** A painted bevel in every sheen token; shade-only silk folds on the stage (so `look.ts`'s lights stay the
worst case); the lens code gives the bending rim to every big card with room for it, `LENS_BUDGET` 6, by document order.

**Why.** The bevel is free everywhere, shade-only silk keeps every contrast measure true, six rims stay within
WebView2's budget. Nothing stored changes.

## ADR-101 Vehicle designs are drafts

- **Context.** §45.51. The design ran as a task, but nothing stored remembered it.
- **Options.** (1) The task id in the browser: lost on another device. (2) A new queue or worker: new AWS resources.
  (3) A stored `VDESIGN#` item that claims the task and mirrors its state.
- **Decision.** Option 3, in the same table. The draft is settled on every read from the existing task (heartbeat,
  15 minute limit, missing task), so a state is right with no screen open. The web polls (2 s while designing, else
  20 s) because Clips Funded has no WebSocket. A finished design is never saved by itself: the owner checks it, then
  Save makes the vehicle and deletes the draft. One design per draft is a conditional write that claims the task id
  first; there are at most 3 designing and 20 drafts.
- **Consequences.** No new AWS resource; the agent and Terraform do not change; old vehicles and the saved-vehicle
  redesign read as before. The 3-at-once check is not atomic, so two creates in one moment could briefly make 4. Counts use a strongly consistent read, and deleting a designing draft still counts against the 3 (its task keeps running): both are known soft limits.
  Amends [ADR-97](#adr-97-video-drafts-are-their-own-item-vehicles-are-car-bodies-shown-as-vehicles-roles-are-additive-fields)
  only for where a vehicle design waits.

## ADR-102 Library's sort is a quiet dropdown on the shared Dropdown, kept in the address

**Decision.** `Dropdown` gets `variant="sort"` (a caption line, not a button, and a list that unfolds and folds on one
`--ease-unfold` curve); the other dropdowns are unchanged. The sort is `?sort=` beside `?show=`. "Most popular" is
likes, comments and shares; views are their own two choices.

**Why.** TikTok's dropdown rules and Clips Funded's uses stay byte for byte; the address keeps Back and reload right.

## ADR-103 A job counts its own AI usage; dollars come from one price list in config/models.json

- **Context.** §51. The owner wants the exact AI cost of every finished job, per model, in tokens and dollars.
- **Options.** (1) Read the AWS bill or Cost Explorer: delayed, per account, not per job. (2) Count in each Lambda and
  the agent from the model's own answer, and store it on the job. (3) The Agent SDK's `total_cost_usd`: its price
  table does not know every Bedrock model.
- **Decision.** Option 2. One meter per job run (a context variable, so the shared model clients need no job id)
  records each answer's reported usage and Transcribe's audio seconds. Dollars are tokens times the price in
  `config/models.json` `pricing`, which holds the source and date of every price; an unconfirmed price is never
  invented and shows as "about". The result is the additive field `Job.aiCost`, written with the job's own writes so a
  failed job keeps what it spent and a retry adds to it.
- **Consequences.** No new AWS resource and no extra model call. The agent image carries the price list already
  (`/app/config`). Prices change only by editing that file from the provider's own page. Work done by the API
  Lambdas outside a job (Ask, weekly learning, lessons, rules, distil) is not in a job's cost.

## ADR-104 Notes attachments go straight to S3 under uploads/, are added as optional fields, and reach the agent as bounded context

- **Context.** §52. The owner wants to attach, paste, drop and delete files and images in the notes box.
- **Options.** (1) Send the files through the API Lambda: size limits and cost. (2) A new bucket or prefix with its own
  lifecycle: new infrastructure. (3) The existing presigned PUT under `uploads/`, marked `purpose: "attachment"`.
- **Decision.** Option 3. The 14-day `uploads/` lifecycle already cleans up, so there is no infra change and no
  deletion code; removing a chip only forgets the upload. Both API changes are additive optional fields (`purpose`,
  `attachments`), so old clients, old jobs and retries behave as before. The server re-checks every key, size and type at
  job create, because the browser's word is not enough. The agent reads attachments inside the prompts that already carry
  the notes: no new model calls, with named character, page and block limits per prompt, and images and PDFs on two calls
  only, so their cost does not grow with the video (the text repeats in each prompt with the notes). A bad file is
  skipped, never fatal. In the app each file is a chip that uploads at once and has an Undo toast instead of a
  "Are you sure?" question, so a slip costs one tap and nothing is lost.
- **Consequences.** Attachments vanish after 14 days with the upload. Word, Excel and similar files are saved but not
  read. Their text, image and PDF tokens appear in the job's AI cost (§51) like any other input.

## ADR-105 Campaign logo and text are drawn after the clip, in Review, by the agent

- **Context.** §53. Campaigns want a logo and words on screen for the whole clip. The owner let us pick: before
  clipping or after.
- **Options.** (1) Before: put the overlay in the clip job's render. It would re-cut every clip of a job, cost a new
  job per change, and a wrong placement needs a whole re-run (the §39 copy already works this way, at that price).
  (2) After, on the finished clip, in Review. (3) After, in the browser, by canvas recording: unreliable, slow on
  phones, no audio guarantee.
- **Decision.** Option 2. The agent runtime already has ffmpeg and bucket access; the API asks it for one small
  `overlay` action and the agent draws on the original file, which is kept (`origVideoKey`) so Reset is instant. The
  result replaces `videoKey`, so every posting path (flows, the Mac helper, download, auto-posting) works unchanged
  and no clipping code changes. The logo library is a new bucket prefix `logos/` (no expiry, unlike `uploads/`) plus
  `LOGO#` items; fields are added only. Auto-posting only skips a clip while its edit is still being made.
- **Consequences.** An edit costs one re-encode (seconds to a minute). The quality is one more generation of the
  video, so the render uses the same encoder settings as clipping. One API role policy grows by a prefix (in place).
  No table, pool, secret or bucket is touched.

## ADR-106 Upload to starts with every set-up place; no pick is remembered between clips

Every set-up place is ticked.

- **Context.** The owner's Review
  card showed only Facebook ticked with four places set up: the device pick saved after an earlier Upload (or Where clips go) beat the most-reach default.
- **Decision.** `defaultUploadTo(ready)` returns every ready place (a campaign clip: the places it pays for). Taps change that one card only. `cf-upload-to` is neither read nor written. Where clips go stays in Settings and for the server, unchanged; auto-posting is untouched (§46).
- **Consequences.** No stored data changes; an old `cf-upload-to` value is simply ignored.

## ADR-107 CR clip pictures: layer list

- **Context.** §54: several pictures
  on a clip; §53 stored one `overlay.logo`.
- **Decision.** Add `logos`, keep `logo` readable (no migration); soft cap 4. §54 L6: the sheet is a bounded box that scrolls inside itself, with a plain-block preview (a sticky one hid fields).

## ADR-108 No schema unions

- **Decision.** No `anyOf`, no `thinking: disabled`.

## ADR-109 Campaign tags fill the caption boxes

- **Decision.** Review runs fit-captions once per clip and campaign.

## ADR-110 Entertainment default

- **Decision.** `"24"`.

## ADR-111 Your take: own commentary on every clip, text plus a Polly voice

Each clip gets your own take.

- **Context.** In 2026 YouTube, Instagram, Facebook and TikTok show plain re-uploaded clips to fewer people; a crop and captions no longer count as original. The owner: "Yes, build it".
- **Decision.** The model writes one short take per moment in the owner's style (§55). It is drawn above the captions and read by an Amazon Polly neural voice, mixed over the ducked clip sound. On by default; campaign clips and copies get none.
- **Consequences.** The agent's first cross-Region call (`eu-west-1`; `eu-north-1` has no neural voice), allowed by one IAM statement. The voice is best effort: English only, and any failure gives a text-only clip. It is an AI voice, not the owner's. Polly's price ($16 per million characters) is in the price list, and the job's cost has a voice row (§51). Editing a take per clip comes later.

## ADR-112 Engagement rate and watch graph

- **Context.** §56.
- **Decision.** (likes + comments + shares + saves)
  ÷ views, unweighted, view-weighted for All: benchmarks (Dash
  Social, Metricool, Statista) publish this plain sum, so a weighted score could not be compared. Curves only from
  YouTube Analytics and Facebook's retention graph; Instagram, TikTok and X give markers, never a made-up curve.
- **Consequences.** One extra YouTube Analytics call per video per insights read, one guarded Graph call per Reel. Each
  app counts views its own way, so per-platform rates differ in meaning.

## ADR-113 Use it again is a draft

- **Decision.** Copy a made video into a video draft in the web, not a new route or a cloned story: the form already
  edits every part, and the story stays untouched.

## ADR-114 Reference videos teach the edit

- **Context.** §57: clips edited like the owner's example videos.
- **Decision.** Each reference is looked at **once**, on upload, by the agent (frames, scene cuts, words, one structured call with the job default `agentModel`; no new model id) and the result is stored as an EditStyle on the item. At job start the stored styles are merged: the most common value wins, a tie goes to the newest video, numbers use the median. One call per video, not per job, so jobs stay as fast and cheap as before, and the same videos always give the same style. The merge becomes a RenderStyle for the renderer and one section placed after every skill in the skills block, so it is combined with the skills and cannot change a task's answer format or limits (the task's own limits win). What the renderer cannot do yet is listed honestly as "Not yet", never faked.
- **Consequences.** One extra agent action, four API routes, one item kind and one media prefix, all add-only; nothing is replaced. A bad or odd video can only move a field when it is the most common value. A few model calls per upload, none per job. Clips Funded is untouched. Later: more of the table in §57.V8 can move from "Not yet" to drawn.

## ADR-115 Ready and Close are money celebrations

- **Decision.** §58: one status per app from the §25 goals; Ready and Close ride the once-only
  `pendingCelebrations`. The notify Lambda pushes new ones from the table's
  stream, as it already does for Get paid. Close is 90% of the slowest requirement; a number we can't read makes it
  "Can't see", never a guess.
- **Consequences.** No new store shape, schedule or Lambda; one more stream prefix. Milestones follow the daily
  06:00 UTC run (or Check now). The owner still applies by hand in each app.

## ADR-116 One type pair for both apps

- **Context.** §59: the owner wants Clip Factory in Clips Funded's fonts, "the exact same font on the exact same
  places".
- **Decision.** Clip Factory's `--font-display` and `--font-ui` take Clips Funded's stacks (Fugaz One, Fraunces); two
  new tokens keep what both apps already share as it was: `--font-mark` (Times, the logo) and `--font-shell` (Inter,
  the workspace switch, so §45.38 holds). The faces move from Clips Funded's lazy `addStoriesFonts` into the main
  stylesheet, declared once, with the two Latin files preloaded. Italic words become upright, as both faces are
  roman only.
- **Consequences.** One copy of each font, on the page from the first paint, in both apps: the old reason for the
  lazy load (a face arriving while Clip Factory is on screen repaints it) is gone, because no face ever arrives
  later. The first download grows by the two preloaded files (about 82 KB, cached after). Clips Funded's look is
  unchanged. Ticking numbers lose tabular figures in Clip Factory (known limit in §59).

## ADR-117 A lens per surface

§60. A lens for each surface.

- **Context.** §60. The owner wants every CSS blur to become real glass: the backdrop bent like a lens at the rim, a clear middle, a bright edge. The old rule bent three surfaces with a turbulence filter and an 18 to 24 px blur, which was costly and looked like wobble, not glass.
- **Decision.** One shared primitive draws a still displacement map per surface, at its own size and corner radius (strongest at the edge, never folding), and one filter per size and shape: light frost, one displacement pass, a specular light. Used in Chromium only, within a budget (24 surfaces, 12 window areas, bars and floating layers first, never by scroll). Each surface keeps its own saturate and brightness tail, so contrast holds. WebKit ignores `url()` in `backdrop-filter`, so it gets CSS glass with far less frost and a soft lit bevel. Clips Funded uses the same primitive.
- **Alternatives.** A bent copy of the backdrop under each surface in WebKit (re-filters every frame, little to show over a smooth backdrop, can't copy the desktop, and fixed filtered layers made the Mac app blink before, PR #238). WebGL over a captured backdrop (same problems plus a canvas per surface). Keeping the blur (not what the owner asked). Keeping three turbulence surfaces (too costly to widen).
- **Consequences.** Every glass surface now bends in Chromium and Windows. It is affordable because a still map and a 1 to 5 px frost replace per-frame turbulence and an 18 to 24 px blur. Safari, iPhone and the Mac app look flatter but lit and clearer than before. Surfaces past the budget keep CSS glass. No stored data changes.

## ADR-118 Dimensional drawing principles in a live colour app

§61. Keep colours and glass; adopt the method.

- **Context.** §61. The owner wants the dimensional-drawing and dimensional-drawing-motion principles (dimensional-drawing
  by Enes Ozturk, MIT) applied to every suitable part of both apps, with no bugs. That method is made for monochrome
  spec sheets and films; the apps are a live colour product with see-through liquid glass (§60) and their own fonts
  (§59). Sizes were hard-coded per file (the same 18 px written a hundred ways), several inner corners were not
  concentric, a few targets were under 44 px, and surfaces sprang in with an overshooting curve, often all at once.
- **Decision.** Keep the colours, the glass and the fonts; take the method's structure, not its look. Sizes become one
  shared set of codes (`dimensions.css`: S, H, Z, I, B, W, R, T, V1, MH, L and the envelopes E1 to E3), with Clips
  Funded's own values on `.stories-app` and the derived ones (R2 = R1 − B − S6 and the rest) worked out per app.
  Motion becomes one kit (`draw.css`, `drawIn.tsx`): one thing leads, ease in and out for movement and strokes, ease
  out for fades, no bounce, strokes before fills, layers lift bottom to top, pure and interruptible, off under
  either calm switch. Only the drawing sheets in `docs/design/drawings/` are monochrome. The glass recipes are not
  touched. Shared components take the host app's tokens, except the workspace switch and Live chip (identical in
  both, §45.38). Where docs and code disagreed (page width, gutters), the tokens follow the code. Values snap only
  where the change is 2 px or less.
- **Kept conflicts.** The owner-requested send flight and action-glyph overshoots (§19, §20) stay, as does the story
  engine's motion inside Clips Funded's videos (content, not UI). The sidebar's width-animated collapse stays for a
  follow-up. The tab bar item stays 52 px, not H10's 54 (with B it would break the nested corner). The clip film sits in
  Review's "Checks before posting" fold, because the card has no fold named "More details". Get the app's panel and
  banner do not lift.
- **Alternatives.** Monochrome app chrome like the sheets (rejected: the owner's colours and glass are owner requests).
  Tokens without motion, or motion without tokens (half the method). A JS animation library (frame loops fight React
  and the glass; CSS and Web Animations are enough).
- **Consequences.** One drawing reads in both apps with two value columns, and a size changes in one place. Entries
  feel calmer and cost only compositor work, so scroll stays at 60 fps. Any entry animation on glass must run on the
  glass itself and fill `backwards` only, or the glass stops blurring (found twice while building). Nothing stored
  changes.

## ADR-119 Engine sounds by firing pattern

§45.54. One table, two synths.

- **Context.** The owner wants every common engine (V8, V6, inline 6, flat 6, V10, V12 and the rest) to pick from per
  vehicle, at its own idle and redline RPM and pitch, with full create, read, update and delete. Clips Funded posts
  publicly and earns money, so every sound must be safe to publish. Its sound is already made with numpy, with no
  files (§45.11.3).
- **Decision.** Synthesise each engine from its physics: the firing pulses per cycle (cylinder count, firing angles,
  even or uneven), exhaust resonances, harmonics, whine and clatter, driven by an rpm curve. Keep the parameters in one
  JSON table read by the web, the engine, the API and the agent. Run the same steps in TypeScript (instant previews at
  any RPM, no files to ship) and in Python (the videos), held equal by a golden fixture. The owner's own recordings
  are kept as files and played faster or slower with the RPM. Built-ins are "deleted" by hiding them.
- **Alternatives.** CC0 recordings (few clean ones per layout, one fixed RPM each, and licence checks per file);
  pre-made MP3 previews like §45.41's samples (cannot follow free RPM and pitch sliders); an AI sound model (costs per
  sound, different every time).
- **Consequences.** Any RPM and pitch can be heard at once. A new engine is a new table row. A synth change touches two
  files and the fixture. Old vehicles and videos sound as before, since the field is new and optional.


## ADR-120 One delete pattern

§62. Ask, Undo, delete.

- **Context.** The owner found made videos in Clips Funded › Production with no way to delete them, and asked for full
  create, read, update and delete on everything in both apps. An audit (one finder per area, then an adversarial
  completeness check) found more things with no delete in the UI, the API or both. The owner is not a developer, so a
  delete must be hard to do by mistake and easy to take back, and it must never take a post down on a platform.
- **Decision.** One pattern (§62 X1 to X6): a Delete with a trash icon and the word on each card, a glass sheet that
  names the thing and says what goes, then the item leaves at once with a 5 s Undo, and the real DELETE runs when the
  Undo is gone. Undo is skipped where waiting costs money (a video being made is stopped and deleted at once) or the
  page is left. Posted things say they stay on the platform, and nothing is unposted. Every DELETE is scoped to the
  owner's own item in its own workspace.
- **Alternatives.** A server-side soft delete with a purge sweep (a new item state every list must filter, and a
  sweeper to run, for a 5 s window the browser can hold); a confirm with no Undo (one slip loses a long render); Undo
  with no confirm (too easy to lose a video on a phone).
- **Consequences.** The Undo lives in the page: closing the tab inside the 5 s runs the delete (the toast's commit on
  page close). New owner-created things must ship with a delete in the same PR.

## ADR-121 RPM from the drive

§45.56. Physics sets the RPM.

- **Context.** The owner wants the RPM to follow how fast the car goes, how hard it accelerates and which gear it is
  in, decided by the AI when it builds a video, so the sound is realistic.
- **Decision.** The AI writes only driving steps per scene (launch, accelerate, cruise, brake, coast, idle, burnout,
  with a target speed), or none, in which case they come from the on-screen motion and the scene's words. The engine
  simulates speed, gear and throttle at 100 Hz with gear ratios, final drive and wheel size, and writes RPM, load,
  gear changes and overrun pops into the engine event. The web preview and the agent's mix use the same numbers.
- **Alternatives.** The AI writing RPM directly (numbers that don't match the motion, and no shift drops); RPM from
  on-screen speed alone (no gears, no launch, no load).
- **Consequences.** The sound is a pure function of time, locked to the frames. Old scripts get derived steps; old
  engine events without load sound as before. The gearbox is editable but has defaults, so the owner never needs it.

## ADR-122 Glass on the GPU

§63. Clear glass, no blur.

- **Context.** The owner asked again, with three more pictures, for real liquid glass everywhere in both apps: a sharp
  middle, a strong bend at the rim and corners, a rainbow fringe, a bright rim. The owner looks at the Mac app and
  the iPhone, both WebKit, where §60 drew only CSS glass with a light blur. WebKit cannot run an SVG filter inside
  `backdrop-filter`; it runs one on an element, but on the CPU: measured about 220 ms a frame for a page of cards, so
  it cannot follow a scroll.
- **Decision.** Both apps own what is behind their glass. So wherever WebGL runs, each pane on the backdrop holds a
  canvas with the page's own backdrop, read from its computed CSS and painted once into a picture, and one WebGL
  program draws the same lens as Chromium's into it per pane (per pixel, so no map picture: the rim bend, the
  magnifier, the red-green-blue fringe, the rim light, the pane's own saturation and dimming). It is drawn again only
  when the pane moves or the backdrop changes. The pane is clear glass: its tint (the measured veil) lies only under
  what is read or tapped, a soft scrim, so the contrast floors hold exactly there and the rest shows the backdrop
  bent and bright. Glass over the page keeps its tint (and in Chromium its backdrop-filter lens, now with the fringe
  and without the frost). No `blur()` remains in either app's UI.
- **Alternatives.** An SVG filter on a copy of the backdrop (§60's rejected copy, measured: about 220 ms a frame in
  WebKit, 40 to 120 ms even for a few cards). One full-window canvas behind the page (a lens a frame late at the edge
  of every card that scrolls, and wrong under glass that lies over the page). A canvas and context per surface
  (WebKit allows only a few contexts). Keeping a light blur in WebKit (what the owner asked to remove).
- **Consequences.** The Mac app and the iPhone now bend like Chromium. In WebKit what bends is the page's own
  backdrop, not the page's words behind a bar (they show sharp and bent through the bar's tint in Chromium, and the
  tint alone in WebKit). The living backdrop's drift is caught up every 6 s. A slow device lowers the lens's
  resolution rather than its frame rate. A pane's tint follows its content (the scrim is drawn again when it changes).
  A pane is also a magnifying glass (§63 G10, the owner's second picture): the zoom and barrel are one smooth term
  added to the same per-pixel displacement, so they cost nothing more. The scrim is tight plates with a 3 px stepped
  edge, at the pane's own resolution (the soft 22 px feather read as frost, owner, 2026-11-30), and the bend no longer
  eases off under it (a bend that changed at a tight edge streaked the backdrop around the words). Nothing stored
  changes.
- **Smoked glass, no boxes (2026-11-30, §63 G11).** The owner rejected the scrim on sight ("so boxy around the
  text. Why is it green behind those texts?"): over a car photo its plates read as dark-green blobs round every line,
  and the fringe smeared rainbows across short wide rows. So the scrim and plates are gone. Each pane takes one even
  neutral smoke, solved per pane from the backdrop under its words so they just reach AA; the words carry a dark
  shadow and glow; the fringe is a fixed 1 to 2 px at the rim; the bend is capped by the pane's short side; no green
  lies on glass. The cost: over a near-white picture a pane is darker (about 0.7 to 0.9) than clear glass would be,
  since one even tint must hold AA for its brightest word.
- **Ink that follows the backdrop (2026-11-30, §63 G13, ADR-123).** Bone over a bright sky still made dark-grey cards,
  so each block of words now picks dark or bone ink from what lies under it, and the smoke is a neutral ramp top to
  foot, only as deep as the bone blocks need. Over a sky the panes stay clear.

## ADR-123 Ink that follows the backdrop

§63 G13. (Superseded by ADR-124 the same day.)

- **Context.** With bone words only (G11), AA over a bright sky cost a smoke of 0.7 to 0.9: the panes read as
  dark-grey cards, the owner's complaint ("I just said glassy ... still make the text visible"). Apple's glass keeps
  its panes clear by changing the words instead.
- **Decision.** Per block of words, not per pane: each heading, line, row, pill label and field takes near-black or
  bone, solved over the backdrop the lens shows under it (AA + 5 % over all but its 2 % extreme 8 px cells, so a
  speck or a hairline the magnifier enlarges never decides). The pane's smoke is a neutral vertical ramp, as light as
  the chosen inks allow, never dipping between deeper stretches. Hysteresis (a 15 % margin and 0.04 of smoke to take
  dark, keep while it holds, a 600 ms wait after a forced flip back) and a 180 ms crossfade keep words still while a
  pane scrolls. Wells go light with their dark words. With no backdrop copy nothing changes: bone on the fixed tint.
- **Alternatives.** One ink per pane (a tall rail spans sky and road: it would be wrong at one end). Per-pane smoke
  only (G11: dark cards). Plates under words (rejected: "boxy"). A ramp of many local shapes (bands round words).
- **Consequences.** Over a bright sky the panes are clear with dark words; over a mid grey both inks need a deep
  smoke, as before. Words straddling a sharp light-dark edge stay bone over a deeper smoke. The inks are re-read only
  when the page changes, never per frame of a scroll; colour transitions no longer wake the mirror. Nothing stored
  changes.
- **Tuned over the owner's car photo (2026-11-30).** A flat light layer is a light no smoke can take back, so it is
  paid only where it lies: a light from above only under the words it reaches, Home's raised New job card's lift
  fades out in 48 px, hidden words set nothing (the hero's road went from 0.71 to 0.13). Cream with a dark rim at a
  0.45 cap was rejected: AA must come from smoke and ink in pixels, and over the sunset sky it gave 1.9 to 2.2:1. The
  rim's slope is capped (0.4) and the magnifier is 1.5 with a gentler barrel (0.3): the stronger barrel and rim drew
  vertical streaks in a small pane's road.

## ADR-124 One grey glass

§63 G14: one grey glass, light words.

- **Context.** The owner, 2026-11-30, after G13's adaptive ink: "I don't like when it changes color". They pointed at
  the Money pane as the look to keep everywhere, both apps: one even grey, white words, rows a little lighter.
- **Decision.** One fixed smoke token for every glass (`--glass-smoke` 0.80 of grey 44), one denser fixed level for
  everything over the page (`--glass-smoke-over` 0.88, as the darker bars), rows and the selected pill one lighter
  step. No backdrop-filter dims or saturates (brightness and saturate 1). Words are always the light ink. Adaptive ink,
  the smoke solver and the ramp are removed.
- **Alternatives.** Keep 0.75 and lower the switch's face and the step dots (rejected: the brief asked for one token).
  Overlays at 0.75 (rejected: the page's words read through sheets, toasts and the Ask panel).
- **Consequences.** Over a dark photo the panes are a little darker than G13 made them; over a bright sky they are the
  same grey with light words. Nothing stored changes.

## ADR-125 Library sorts newest first, and dates fade by age

§64: Most recent is the Library's default, and the upload date's colour says its age.

- **Context.** The owner, 2026-12-02: a Most recent sort as the default, and the upload date orange on the newest
  clip, fading toward off-white on older ones.
- **Decision.** A new sort word `recent` (newest `decidedAt` first) becomes the plain address. `relevant` (Most
  relevant, the list as it came) was first kept at `?sort=relevant`, then removed the same day at the owner's word
  ("in fact, remove most relevant"); an old `?sort=relevant` reads as `recent`. The date's colour is computed from its age in whole days, a straight ramp over 21 days, then
  clamped; a text colour only, on the one grey glass.
- **Alternatives.** Colour by place in the list (rejected: it would change meaning with each sort and filter). The
  first orange, `#FF9F43`, was rejected: 3.6:1 on the smoke over a white backdrop; `rgb(255 192 96)` is the most
  saturated orange at 4.5:1 there. A remembered per-device sort (rejected: the sort already lives in the address,
  so Back and a reload keep it, and a first visit is the default).
- **Consequences.** Old links without `?sort=`, or with `?sort=relevant`, open Most recent. Nothing stored changes.

## ADR-126 A design with AI is a job on the server, shown on Characters

§66: every Design with AI on Characters is a design job, and its progress shows on the Characters tab.

- **Context.** The owner, 2026-12-02: after Design it they must not have to stay on the page; it should be a job on
  the Characters tab whose progress they can watch until it is done. Only a new vehicle was a stored draft (§45.51,
  ADR-101), listed under Vehicles; a new person and every redesign ran as an on-page task and were lost on leaving.
  Tasks said nothing about how far they had got, and deleting a running draft left its task running.
- **Decision.** Reuse the vehicle draft for every kind: add `kind` and `characterId`, settle options by kind, and
  keep all internal names (ADR-85). The agent writes a best-effort `stage` on its task; the API reads it into the
  draft on every read and never stores it on the draft. A Cancel route and Delete both end the running task. The web
  shows every job under a Designs heading on Characters, sends the owner there after Design it, and opens a redesign
  on its character's page (`?draft=`) in the existing compare.
- **Alternatives.** A new item type for person and redesign jobs (rejected: a second copy of the same safe-start,
  settle and limit rules). Storing the stage on the draft (rejected: an extra write per stage, and it could go stale
  against the task). A WebSocket for progress (rejected: Clips Funded has none; the 2 s poll is enough). Moving the
  Vehicles list's drafts to Characters only (rejected: the owner asked for them under Vehicles in §45.51).
- **Consequences.** No new AWS resource or Terraform change. Old drafts read as cars. The rule texts name designs,
  not vehicles. "Checking" is not shown when the model's first answer is not JSON at all. The limits stay soft under
  true concurrency, but a deleted or cancelled job no longer counts once its task has ended. Amends ADR-101 for which
  designs are drafts and what Delete does.


## ADR-127 A vehicle is made from photos only; the server saves it

§67: a new vehicle is made only from the owner's photos, and the API saves it as a vehicle by itself when it is ready.

- **Context.** The owner, 2026-12-04: remove making a vehicle by hand and all the colouring; keep only pasting or
  attaching photos, let the picked model design it, be free to leave right after Design it, and see on a page how
  many percent it has got to. Before this, a new vehicle needed "What is it?", a name first (§45.53) and the owner's
  pick and Keep it, and the editor offered every look control (§45.48). The progress bar (§66) eased on time alone,
  with only the stage word as a real signal.
- **Decision.** New vehicle is photos, the model chip and Design it, nothing else. Its job is one design (`count` 1)
  marked `autoSave`. The first read that finds it ready saves option 1 as the vehicle on the server, its photos copied
  inside the bucket as the vehicle's references, in one conditional transaction with the draft's `savedCharacterId`,
  so it is saved once whatever races. A save that is refused is kept as `saveProblem`, and the old Keep it is the
  fallback. The agent writes a real `progress` (milestones that only go up) and `stageAt` beside its stage; the API
  reads both from the task like `stage`; the web eases only inside the current band and never past the next real
  milestone. A vehicle's editor keeps only Sounds and Name; its looks change only through Design with AI from its
  photos, whose Use this now saves at once. People are untouched.
- **Alternatives.** Saving from the web when the job page sees Ready (rejected: the owner leaves, so it would wait for
  a screen, and two open screens could save twice). A task-finished hook to save at once (rejected for now: the API
  has none; reading before the character list is enough). Keeping the look editor folded away (rejected: the owner
  asked for it gone). Percent from time alone (rejected: it could sit at 99 %; a real milestone from the agent is
  honest). Calling the result realistic (rejected: the rig is a cartoon; a realistic picture needs image-to-image on
  the paid Picture maker, left open in §67 for the owner to choose).
- **Consequences.** No new AWS resource or Terraform change; the copy uses the workspace API role's existing access.
  Stored shapes only gain fields (`autoSave`, `savedCharacterId`, `saveProblem`). Drafts made before this keep the
  old pick and Keep it. With the app closed the save happens on the next read. Deleting the job keeps the vehicle;
  deleting the vehicle deletes the job that saved it. `CarParts.tsx` and the hand-made vehicle UI are gone; the
  stored look, `car.detail` and the drawing code stay. Amends ADR-98 (the editor), ADR-97 ("What is it?") and
  ADR-126 (where a new vehicle's Design it goes).

## ADR-128 A vehicle's picture is a crop stored as data on its own photo

§68: a vehicle's picture is the owner's own outside photo, cropped to the vehicle by a box the design call returns.

- **Context.** §67 left a realistic look open: the vehicle is a vector cartoon, and a realistic picture needed
  image-to-image on the paid Picture maker. On 2026-12-05 the owner chose the free photo version: the own photo,
  neatly cropped, is the picture, and the rig keeps moving in videos. The design call already sees every photo and
  already names its most side-on one, but that answer was thrown away. Photo ids change when the server saves a
  vehicle (§67 V3), and some phone photos carry a rotation tag.
- **Decision.** The existing `car_design` call also returns a box per outside photo and the best photo, as one
  top-level `picture` key; the code clamps, pads and checks it, and a bad answer never causes a repair. The draft
  keeps it; the server's save maps it to the copied photos as `box` and `aspect` on each reference and a top-level
  `photoPick`. The API works out `photoPicture` on every read (the pick, else a boxed photo, else the first outside
  photo), so older vehicles get a picture with no write. A small fenced route changes the pick. The web crops with an
  SVG whose `viewBox` is the box (no oversized image overflowing a clipped frame), and shows the whole photo when the stored shape and the real one disagree. It shows only
  on the Characters and Vehicles cards, the vehicle page and the finished job page.
- **Alternatives.** Image-to-image on the paid Picture maker (rejected by the owner for now: about $0.14 per car,
  $0.21 with the plate and badges erased; it can be added later). A cropped copy of the photo as a new file
  (rejected: more files to keep and delete, and a crop is cheap on screen). A second model call for the boxes
  (rejected: the design call already sees the photos; about 150 more output tokens, roughly $0.003). Reusing the
  `portrait` field or putting the box inside `car` (rejected: series covers read the portrait, and `car` goes into
  scripts, so the photo could leak into covers or videos). A backfill call for old vehicles (rejected: the first
  outside photo, uncropped, is a fair picture with no write).
- **Consequences.** No new AWS resource, Terraform change or setting. Stored shapes only gain fields (`picture` on
  drafts, `photoPick`, and `box` and `aspect` on references); original photos are untouched. People do not change.
  The photo never appears in videos, posts, episode or series covers, the cast pickers or chat cards, so the
  no-badge and no-plate rules for published media stand. A vehicle kept by hand (Keep it) never gets boxes (a
  redesign does not add them); it shows its first outside photo whole. Amends ADR-127 (what a saved vehicle shows first).

## ADR-129 Home's views in the last 48 hours come from the STAT# snapshots, read on request

- **Context.** Home's card said "views after 48 hours" but summed every post's latest views, all time (§70). The
  owner wants the views from the last 48 hours. The stats poller already keeps an hourly `STAT#` snapshot per post
  (90-day TTL), so the views at any moment in the last 90 days are known.
- **Decision.** A new read-only route, `GET /v1/insights/recent`, works the number out on each request: for each
  post read inside the window, one Query for its newest snapshot at or before `now − 48 h` (`sk BETWEEN
  STAT#{postId}# AND STAT#{postId}#{since}`, newest first, Limit 5; when none carries views, the window side, oldest
  first), 8 posts side by side; latest views minus that. The start can be a few hours before the window for an older
  post read every few hours (accepted: older posts gain few views; interpolating would guess). Posts not read inside the window cost nothing and add 0. Home calls this instead of `GET /v1/insights`.
- **Alternatives.** A rolling field written by the poller on each post (rejected: a new stored field per post that
  must be kept right as the window slides; the snapshots already hold it). A query parameter on `GET
  /v1/insights` (rejected: Library reads that route and would pay for queries it does not use). Counting all views of
  a post first read inside the window (rejected: it would count views from before the window).
- **Consequences.** No new AWS resource, setting or stored field. Home's load reads one Query per post read in the
  last 48 hours (at most the posts in the 30-day poll window). Posts past `pollWindowDays` add 0, said plainly in
  §70. Library's all-time total is unchanged.


## ADR-130 Each screen's last data is kept on the device and shown at once (stale-while-revalidate)

- **Context.** The owner says opening the app and its "fetching data" wait take too long (§72). Within one visit a
  screen already showed its last data while loading again (§20.16), but a new launch started empty: every screen
  waited for the network, and the API's slow tail (617 ms average, 871 ms p90) was felt on every open.
- **Decision.** `web/src/lib/keep.ts` keeps each cached `useLoad` answer, `/me`, Clips Funded's workspace list and its
  dashboard in `localStorage`, under the build version, written a moment after each change and at once when the app
  is hidden. The first render reads it synchronously, so the first frame has data; the load runs as before and
  replaces it. Run-out presigned links are dropped as they are read (the cover's stand-in covers the gap, §71).
  Sign-out clears it.
- **Alternatives.** IndexedDB (rejected: asynchronous, so the first frame would still be empty; the answers are small).
  The service worker caching API answers (rejected: it would need the token-bearing requests in a shared cache, and
  the screens would still wait for a fetch). Keeping it only in memory (the state before: nothing for a new launch).
  Versioning by shape instead of by build (rejected: a check per shape is easy to forget; one cold open per build is
  cheap).
- **Consequences.** No AWS change. The owner's own data (clip titles, numbers, settings) is stored in the app's
  storage on the owner's devices, like the sign-in tokens already are; it is cleared on sign-out. A screen can show
  data up to one launch old for the moment its load takes; live updates and polls behave as before.

## ADR-131 The app opens without waiting for config.json or the token

- **Context.** Before any screen drew, `App.start` waited for `/config.json` (no-store), the Amplify chunk and
  `fetchAuthSession`, which refreshes the 15-minute access token over the network on most opens.
- **Decision.** `startConfig` uses a copy of `/config.json` kept on the device and reads the file behind; if the
  servers in it changed, the page reloads on the new ones. `signedInHere()` reads Amplify's stored refresh token
  without the network; when it is there, the app opens at once and fetches the token while the first screen draws. A
  sign-in that has ended is found by the first call (401), which shows Sign in again as before. The app preconnects
  to the API and Cognito.
- **Alternatives.** Longer access tokens (rejected: a security setting, and the refresh would still be on the path).
  Asking Cognito first anyway (the state before).
- **Consequences.** With an ended sign-in the owner sees the last screen for a moment before Sign in again; offline,
  the app opens on the last data instead of "could not start". No AWS change.

## ADR-132 Home loads its views card apart from its lists

- **Context.** Home's single load waited for `GET /v1/insights/recent` (one Query per post read in 48 hours, §70)
  before showing its jobs and covers.
- **Decision.** Home has two loads: the lists (jobs and review clips) and the views card. The card shows a soft line
  until its number lands; a failed numbers call still blanks only the card. `loadHome` still returns both together
  for anything that wants the whole.
- **Consequences.** No API change. One more render when the number lands (it rolls in, as before).

## ADR-133 The API reuses clip links for 5 minutes, reads only what it needs and reads side by side

- **Context.** cf-prod-api, 24 hours: p50 60 ms, average 617 ms, p90 871 ms, max 10.7 s; cold starts 6% (about
  216 ms); peak memory 160 MB of 512. A read of the launch routes found no outside calls on them: the slow runs read
  every clip or job item in full and sign two links per clip (Library: hundreds), one read after another, on the
  0.3 vCPU that 512 MB gives.
- **Decision.** `Media.presign_get_shared` reuses a clip's video or cover link for 5 minutes per container and signs
  it for 65 minutes, so a link always has at least the hour it had before; a single clip (`GET /v1/clips/{id}`, the
  cover's retry, §71) gets newly signed links. `query_all` takes `fields` (a ProjectionExpression); `/me` counts from
  `status` alone. `together()` runs independent reads on a small pool kept for the container; `/me` and
  `GET /v1/clips` use it. The function goes to 1024 MB (its own PR, so the Clip Factory deploy guard does not stop
  the web change).
- **Alternatives.** Provisioned concurrency (rejected: cold starts are 6% and short, and it costs about $10+ a month).
  CloudFront signed cookies for media (rejected: a bigger change to every media path). A FilterExpression for
  `status=review` (left for later: the projection and parallel reads come first, measured per route).
- **Consequences.** No response or stored shape changes. The same link for the same clip lets the browser reuse the
  picture it has. The `http` log line carries `ms`, and read-logs prints the time per route, to measure the next step.

## ADR-134 Each screen's code comes in its own chunk, and the first screen's with the app

- **Context.** After §72 a screen seen before opened at once, but every first open still downloaded and ran the whole
  app (1,459 kB, 443 kB gzipped, plus 66 kB of CSS) before anything, and the sign-in library came only after that.
- **Decision.** Every screen but Home is reached through `import()` (`app/screens.tsx`); everything the entry reaches
  by static imports is one startup chunk (`codeSplitting` group `startupChunk`). A tiny script named in `index.html`
  preloads the chunk of the address the app opens at and the sign-in library, so they download alongside the app. The
  main tabs' chunks come once the first screen has settled (load, about a second, then idle) and on link hover, focus
  or touch; Ask's panel is its own chunk (a failed download only closes the panel again). The shell keeps the page on
  screen, not tappable, with the new tab lit, until the next page's code is here.
- **Alternatives.** Leaving the bundler's default split (rejected: about 20 small startup chunks, each one more
  request on a first open). An inline script (rejected: the site's policy allows none). Showing a skeleton while a
  page's code loads (rejected: §20.16, a page change never passes through a skeleton). Server rendering (rejected: a
  new kind of infrastructure for one owner).
- **Consequences.** The first download is about 322 kB gzipped instead of about 509 kB. A page change that comes
  before its chunk waits for it with the old page on screen (tens of milliseconds; usually it is already here). The
  help corpus generator reads the screen chunks to know each page's files.

## ADR-135 The main tabs' first calls are made ahead while the browser is idle

- **Context.** The first tap on Review, Library, Jobs or Money after opening the app waited for that screen's calls
  (345 to 504 ms with a 250 ms API in the mock).
- **Decision.** `app/warm.ts` makes the first calls of the screen the app opens at as the app starts, and, once the
  first screen has settled (`lib/firstScreen.ts`: an idle callback alone fires while the browser waits for the
  network, and slowed the first screen), the first calls of Home, Review, Jobs, Library and Money together, into the
  slots their `useLoad` reads (`prefetch` in `lib/hooks.ts`). `shared` hands a screen's first load a call already on
  its way; its later loads (live events, Try again) always ask anew, so none takes an answer read before a change. The loaders live in `screens/loaders.ts`, apart from the screens, so they can
  run before a screen's code is here. The money view is kept like the other screens; a celebration plays only from a
  fresh answer.
- **Alternatives.** Fetching ahead only on hover (rejected: phones have no hover, and the gain is small). A single
  "everything" endpoint (rejected: a new API shape for a client-side concern). Prefetching Settings and the campaign
  pages too (left out: rarely the next tap, and their calls are many).
- **Consequences.** A few more API calls per app open (Lambda milliseconds, no measurable cost). Data loaded ahead
  is forgotten on sign-out like the rest.

## ADR-136 Money, followers and Content Rewards read side by side; the Review list filters in the query

- **Context.** `GET /v1/money` made about 10 DynamoDB reads one after another, `/money/everywhere` 17, `/followers` 12
  and `/contentrewards` 10, and money read the connected accounts once per platform. The review list read every clip.
- **Decision.** Independent reads go through `together()` (its shared pool; a nested call runs in turn on its thread,
  so nesting cannot deadlock). The accounts are read once and picked per platform. Followers reads platforms side by
  side and keeps each platform's own reads in order. `query_page`/`query_all` take `where_in`, a filter in the query,
  which the review list uses.
- **Alternatives.** A status index for the review list (left for later: the filter is enough at this size; an index
  is a Terraform change). Caching the money view on the server (rejected: it must reflect each refresh at once).
- **Consequences.** Same answers. With 20 ms per read: `/money` 247 to 28 ms, `/money/everywhere` 433 to 53 ms,
  `/followers` 289 to 54 ms, `/contentrewards` 248 to 27 ms; the review list reads 20 KB instead of 50 KB. A
  disconnected platform's money days and follower counts are read alongside the accounts and dropped if unused.

## ADR-137 Each post keeps its recent view readings for the 48-hour card

- **Context.** `GET /v1/insights/recent` (§70) made one query per post read in the window, because a snapshot's key
  holds its exact time (no batch read can name it) and one query over the owner's snapshots would read 90 days.
- **Decision.** The stats refresh, in the update that writes a post's metrics, right after storing a snapshot that
  carries views, appends `[at, views, n]` to the post's `viewsSeen` (48 hours plus the newest older reading, at most
  200) and raises `viewsSeenCount` atomically. The card uses the list when its `n`s run up to the count without a gap and it reaches
  back to the window's start; otherwise that post is read from its snapshots as before.
- **Alternatives.** A new index of snapshots by owner and time (rejected for now: Terraform and a second write per
  snapshot). Reads side by side only (already the case; still one round trip per post). Storing a single "views 48
  hours ago" number (rejected: it would need rewriting every hour for every post).
- **Consequences.** New fields on post items only (stored shapes grow by adding fields). Each polled post item grows by
  about 2 to 8 KB. Posts written before the change, or after two refreshes raced, take the old path until their list
  covers a window. With 30 posts and 20 ms per read: 21 reads and about 116 ms, down to 1 read and about 25 ms.

## ADR-138 Each screen's slowest first call starts with the app; per-screen CSS and a status index are left out

- **Context.** After ADR-134 and ADR-135 the first open of Review, Money and the campaign pages still waited for a
  call that started only once the page had drawn: Review's cards for `GET /v1/setup`, Money for its own summary,
  All your money and clip list, Your campaigns for the Content Rewards overview, the Find page for setup.
- **Decision.** Those calls start as the app starts at the screen's address (`app/warm.ts`). Money's page keeps its
  own state, so its first load takes the early call (`startEarly`/`takeEarly`, only within 15 seconds and only for
  that first load). The Content Rewards store gets an era, so an answer that lands after a sign-out is dropped.
- **Alternatives.** Per-screen CSS (left out: the startup code itself, Home's new-job form, campaign bits and the
  settings parts, uses classes of nearly every stylesheet, so splitting it means splitting that code first; it would
  save tens of milliseconds on a brand-new device's sign-in page only, since an installed app reads its CSS from the
  device, and it changes the order rules apply in, which the glass and layout checks guard). Preloading Fugaz One
  and Fraunces only in Clips Funded (rejected: they are Clip Factory's own fonts too, §59, ADR-116). A DynamoDB index
  by clip status for the review list or by time for the snapshots (rejected: insights now needs one read, the review
  list is one round trip either way, and an index changes the table that must never be replaced, plus a backfill
  of every clip). Starting calls from `open.js` before the app's code runs (left for later: it needs a sign-in token
  that is still valid, which is not the case on most opens).
- **Found on the way.** The live connection's first resync reloaded every screen right as the first screens drew,
  and `useLoad` dropped any answer but its latest load's, so a screen still waiting for its first answer waited a
  whole call more (Review's Upload to rows: about 250 ms on a first open). `useLoad` now shows an earlier load's
  answer only while the screen has nothing (same key); the latest load's answer still always wins. A version that
  ranked every answer by start time and told other screens of the same slot was tried and dropped in review: it
  could undo the owner's edits and leave a screen on an older answer.
- **Consequences.** No API or infrastructure change.

## ADR-139 The Mac's queue and the auto-posting page read only what they use

- **Context.** Production numbers on 12 Dec (read-logs, 24 hours): the gateway median was 52 ms, so the earlier rise
  (108 → 217 ms) came from which routes were called in that hour, not from a slowdown. The p90 and average were
  driven by two routes that read every post (and every clip) whole on each request:
  - `GET /v1/tiktok/mac`: 1,363 calls in 20 hours, 460 ms median.
  - `GET /v1/autopost`: 147 calls, 730 ms median.

  Both get slower as the owner's history grows.
- **Decision.** The same two tools as ADR-136, on the same table:
  - A filter in the query: the Mac's queue asks only for `macState` `working` or `waiting`, and the page asks for
    Review's clips by status.
  - A field list for every other clip and post the page reads.
  - The page's four reads run side by side (`together`).
- **Alternatives.**
  - An index on `macState` (rejected: it changes the table, which must never be replaced, and needs a backfill).
  - A Mac queue item kept beside the posts (rejected: a second place that must stay in step with every post
    change).
- **Consequences.** No API, stored-shape or infrastructure change. On a test owner (about 430 posts and 300 clips),
  the queue now carries back 40 posts instead of 429 (29 kB instead of 233 kB), and the page carries back 368 kB
  instead of 1,046 kB. DynamoDB still reads the same items: a filter saves what comes over the wire and is turned
  into Python objects, not what DynamoDB reads.

## ADR-140 Split screen stacks the clip over the owner's own game video

- **Context.** The owner wants the viral "clip on top, Subway Surfers below" format as an option, off unless ticked,
  with a game kind and the owner's own video required once ticked. Their example (720 × 1280) has its seam at 52%,
  no border, captions on the seam and a silent game (§75).
- **Decision.**
  - One optional job field, `splitScreen`, set on Home's new job card.
  - The video goes up through the job video's own upload (`uploads/`, 14 days).
  - The agent stacks the clip (1080 × 1000) over the game (1080 × 920) inside the existing render graph: a second
    video input, looped, started at a fixed-random point, sound unused.
  - The captions move to the seam, "Your take" to the game half, and everything else is unchanged.
  - A campaign clip never gets it.
- **Alternatives.**
  - Copy the example's caption font (heavy condensed italic, white, no highlight). Rejected: the owner's caption
    look is already theirs to set (§57 reference videos), and a second caption style per layout would fight it.
  - Keep the game video forever in a per-owner library. Rejected for now: a new stored kind and a delete flow. The
    owner asked to attach it each time; a library can follow.
  - Copy the game into `jobs/{jobId}/source/` so a Try again after 14 days still finds it. Rejected for now: a
    second full copy of a possibly large file on every job. The job fails with a clear sentence instead.
  - Allow it on campaign clips. Rejected: a campaign's mark row and its layout rules (§38.13) would have to be
    redone for a second layout.
  - A new `layout` value (`split_screen`). Rejected: Review, the overlay areas and the learning read `layout` as
    what the clip's own picture shows. A separate `splitScreen: true` flag leaves all of them unchanged.
- **Consequences.** Unticked, nothing changes: no new input, the same graph and the same subtitle file. Each split
  clip decodes up to its own length of game video more, so a cut takes a little longer. A game video's resolution
  does not matter, because it is scaled to 1080 × 920. A Review overlay (§53) re-encodes the finished split clip like
  any other. The Review overlay's warning areas still assume the normal caption band.

## ADR-141 Home's 48-hour views keep their readings as one text value

- **Context.** §73 put each post's readings on the post, so Home's views card needs no Query per post. Production on
  14 Dec: once the readings reached back 48 hours, `/v1/insights/recent` fell from 1,792 ms to 704 ms median. Every
  full read of the posts (`/v1/posts`, `/v1/clips`, `/v1/insights`) had grown about 250 ms slower as the lists grew.
  DynamoDB sends a list of lists as three typed values per reading, up to 200 readings per post, and boto3 unpacks
  each one.
- **Decision.** Keep the same readings as one string, `viewsSeenText` (`at views n;…`). The stats Lambda writes it
  and removes the old list in the same update (§76).
- **Why not a separate item per post.** That keeps the post read small, but the card would need a second Query over
  every post's readings, with the same bytes. **Why not a projection on every full post read.** It touches each
  route's field list and leaves the card's read as heavy. **Why not fewer readings.** The proof (§73) needs every
  reading since the window's start, so dropping any changes the card's number.
- **Consequences.** Half the bytes, and one value per post to unpack. The `views.recent` log line says how many posts
  were proved and how many still took a Query, so the next step is measured rather than guessed.

## ADR-142 A viral clip is judged early and gets one similar clip for Review

- **Context.** The owner: "every time you upload and something goes viral, then that doesn't matter which platform
  it is, as long as it goes viral, then I need you to study that viral video and then try to upload a similar video
  again, or similar edited video again, and just following that structure." Clip Factory already finds day-7
  winners per creator and platform (§16.12), but only 8.5 to 9.5 days after posting, which is late for a trend, and
  nothing acts on a winner except the lessons (§77).
- **Decision.**
  - An early number per post, frozen by the stats refresh at 24 h (YouTube, TikTok, X) or 72 h (Instagram,
    Facebook), judged once by §16.12's judge with stricter values (3x, z 3.0, 1,000 views; 50,000 with no
    baseline). The day-7 winner with 1,000 views or more is the backstop.
  - The stats tick kicks the learn Lambda for the owner at once; the daily run catches what the kick missed.
  - One `VIRAL#` item per hit clip, put once, so a hit on several platforms or a double trigger makes one job.
  - The learn Lambda starts one normal job through the job flow: the same source video, one clip, steered by a
    code-built blueprint and the hit's own style (a §57 reference made from the posted file, pinned for the render).
    No new moment scoring 6 or more: the same moment is cut again as a new edit.
  - The clip lands in Review. Auto-posting, when the owner already has it on, takes new-moment follow-ups first;
    re-edits wait for the owner.
  - On by default (Settings switch), with caps (3 a day, 1 per creator a day, 1 at once, none while 2 jobs are
    busy) and a kill switch env.
- **Alternatives.**
  - Wait for day 7 only. Rejected: a hit is cold by then; the early check sees it in 1 to 4 days.
  - Use the day-7 thresholds early. Rejected: early readings are noisier and a false hit costs a whole job.
  - Add views across platforms. Rejected: each platform counts views differently; the owner said any platform, not
    all of them together.
  - Ask the owner before each follow-up. Rejected: he asked for "every time"; Review and Upload are already his
    say before anything goes public.
  - Post the follow-up by itself. Rejected: nothing posts without Upload or the auto-posting he set (CLAUDE.md).
  - Find a similar video from the creator's newest upload through Follow. Rejected for now: Follow does not start
    jobs yet; the same source video works today.
  - A new Lambda, rule or table for hits. Rejected: the learn and stats Lambdas and the one table already have what
    it needs; the IAM additions are in place.
  - Re-upload the same moment as is. Rejected: platforms punish duplicates; a re-edit is the fallback and waits for
    the owner.
- **Consequences.** Every hit costs at most two agent jobs (one retry). Viral references never take one of the
  owner's 10 and at most 3 are kept. TikTok API-path posts have no numbers until TikTok approves the app, so only
  Mac and "It's on TikTok" posts can be TikTok hits. An upload older than 13 days has no source left, so its hit
  waits with "Add a new video to make more like it." The values are constants in `learning_rules.py`, and the
  auto-posting order change is one line to revert.

## ADR-143 Home's views card is worked out again at most every 30 seconds

- **Context.** Each live `post` event made Home ask for the 48-hour views again. While the stats refresh, the events
  come every few seconds, so Home asked 425 times in 90 minutes (13 Dec), and each answer cost the server up to 1.8 s.
- **Decision.** At most one ask every 30 seconds, with a trailing ask after a burst (§78), decided by the coordinator
  under the overnight full control the owner gave.
- **Why not only when the burst ends (debounce).** A refresh lasting many minutes would hold the card still the whole
  time. **Why not a longer wait.** 30 seconds keeps the card feeling live while it cuts the asks about tenfold.
- **Consequences.** The card can be up to 30 seconds behind the newest reading, and it always catches up.

## ADR-144 Pixel moments and one motion family

- **Context.** The owner: "I want you to use all new skills we have to make the app more special in regards of UX and
  UI, this means more robust animations in pixels and etc as you see fit and many more". An audit with the new
  design skills found light slop: about 30 duration tokens and 6 duplicate curves for the same few jobs, layout
  properties animated in a few places (the sidebar's width, a switch thumb's width, a button shine's background
  position), loops on things that were not live, and wins that ended in different glyphs. The owner's rules
  (kid-proof, celebrations, see-through magnifier glass, the arrow cursor, the AskMark, Glide) win over any skill
  advice (§79).
- **Decision.**
  - One motion family: three easings (`--ease-move`, `--ease-settle`, `--ease-pop`), five durations (`--t-tap` 140,
    `--t-quick` 200, `--t-move` 360, `--t-long` 600, `--t-celebrate` 1400 ms) and a few distances (`--tap-scale` 0.97,
    `--d-nudge` 4, `--d-drop` 8, `--d-sweep` 16 px). Only transform, opacity and colour move.
  - One physical model: a press pushes down and springs back, an arrival lifts toward the lamp, a yes is set down, a
    no is swept off, neighbours close the gap by FLIP.
  - Pixel moments, only at a success, an arrival or a delete, on one shared fixed canvas of 4 px cells
    (`lib/pixel.ts`): a pixel burst, the crop marks (`arrive`, `fire`, `fold`) and the dissolve. `celebrate()` is the
    one way to celebrate in Clip Factory; `<DoneTick>` is the one "done" glyph.
  - Shared hooks so an area never hand-rolls one: `useLeave`, `useListRise`, `useLiveArrival`, `useCountUp`,
    `seenOnce`, `<Roll pop>`, and the classes in `styles/pixel.css`.
- **Alternatives.**
  - Tactile only (presses and fades, no signature). Rejected: it is quieter but does not give the owner the
    "special" and the dopamine he asked for.
  - A calm pen-stroke-only signature (the drawn tick alone). Rejected: on its own it reads as a bank, not as the
    edit bay; the crop marks tie the wins to what the app makes.
  - A pixel look on the chrome (pixel borders, pixel tabs). Rejected: it would fight the magnifier glass and the
    kid-proof calm, and the chrome must stay quiet.
  - Re-aliasing every old token to the new names now. Rejected for this pass: dozens of files and pinned tests would
    churn for no visible change; the old names keep their values and new code uses the new ones.
- **Consequences.** The old tokens stay valid as values, so nothing changes on screen where no area adopted the new
  primitives yet. Every pixel effect costs one canvas only while it plays, and it is skipped under calm motion and
  while Clips Funded is on screen. Clips Funded ports the idea through its own engine in its own PR and never imports
  `lib/pixel.ts` or `lib/celebrate.ts`.

## ADR-145 Home's 48-hour views read the posts in age slices side by side

- **Context.** After §76, Home's 48-hour views needed one lookup in 330 posts. Most of the remaining 381 ms was the
  read of the owner's ~440 posts (364 ms). DynamoDB reads each item whole even when only a few fields come back, so
  one Query walked several pages in turn.
- **Decision.** Cut the `POST#` range by age (1, 3, 7, 14 and 30 days, from the ULID time at the start of each id)
  and read the six slices at once on the shared pool (§80). Together they hold exactly the posts the one Query read.
- **Why not skip old posts.** A post's id records when its row was made, not when it went up, so skipping by id age
  could drop a post that is still read. Reading every slice keeps the answer the same. **Why not a stored total.** The
  window slides every minute, so a stored total would need its own writer and its own proof. That is a bigger change
  for a route Home now asks at most every 30 seconds (§78).
- **Consequences.** Six small Queries instead of one long one, for about the same read capacity. The time is roughly
  the slowest slice's, not the sum of the pages.

## ADR-146 Home's 48-hour views read three values of metrics, not the whole map

- **Context.** Reading the posts in six slices at once (ADR-145) only took the posts read from 364 to 308 ms. The cost
  was parsing what came back: the whole `metrics` map of ~445 posts, watch graph included, on one Lambda's CPU, where
  threads do not run Python side by side.
- **Decision.** Project the three document paths the sum reads (`metrics.views`, `metrics.metricsUpdatedAt`,
  `metrics.checkedAt`) instead of `metrics` (§81). `db.projection` turns a dotted field into a path.
- **Why not move the graph off the post.** That changes a stored shape and every reader of it. A projection changes
  only what this route brings back. **Why keep the slices.** They still cut the wait for the pages, and they cost
  about the same read capacity.
- **Consequences.** DynamoDB still reads each item whole (capacity is unchanged), but only a few small values cross
  the wire and are parsed.

## ADR-147 Meta Disconnect removes the app with a kept user token

- **Context.** Disconnect of Instagram or Facebook deleted only Clip Factory's Page token. The app stayed in the
  owner's Facebook account until the owner removed it in Facebook's settings (P2-4). A Page token cannot remove the
  app; only a user token can (`DELETE /me/permissions`).
- **Decision.** Keep the long-lived user token as a new key in the existing token secret and call
  `DELETE /me/permissions` with `appsecret_proof` on Disconnect, Delete keys and new keys (§82). Skip the call while
  Clip Factory's other Meta platform rides on the same app and user. Clips Funded keeps no user token.
- **Why not a new secret.** A new secret needs IAM and Terraform changes and one more thing to delete; one more key in
  the same JSON is additive and goes away with the token. **Why not remove single permissions.** They still belong to
  the one user and app grant, so the other platform would lose them too.
- **Consequences.** One more long-lived token sits in Secrets Manager (60 days, never refreshed). Connections from
  before this change have no user token: their Disconnect still works and the owner's manual step stays the way to
  remove the app until they connect again.

## ADR-148 Webhooks are checked with the saved app keys and acted on inline

- **Context.** `cf-prod-hooks` stored every platform event as `unverified` and nothing read them (ROADMAP phase 2,
  item 2). A public address that acts on unsigned events would let anyone mark posts removed or accounts signed out.
- **Decision.** Check each platform's own signature with the secret the owner already saved in Setup (§83), and act
  only on a `"valid"` event, inline in the same Lambda, before the event is stored. A missing secret keeps the old
  behaviour (`unverified`, stored, no action) instead of a 401, so real events are never refused while keys are
  missing. The owner is found through the `userId` in the app keys secret; events are matched to the owner's own
  account ids.
- **Why not a separate processor on the stored items.** It would need a stream or a schedule, a new Lambda and new
  IAM, for a handful of events a month. Inline costs one secret read (cached) and a query only on take-downs.
  **Why a new field, not a new status.** `removedAt` adds a field; every reader of `status` stays as it is.
- **Consequences.** X needs its consumer secret saved as `consumerSecret` before its events and CRC work; Setup does
  not ask for it yet. Meta webhooks must be sent by the same Meta app whose keys are saved, or they are refused (401).

## ADR-149 The phone setup pill shares the top bar row

- **Context.** On a phone the "Set up posting" pill had a strip of its own above Clip Factory's page, so Clip
  Factory's top bar (the shell's switch in it) sat 60 px lower than Clips Funded's, against the owner's "in the same
  place no matter what" (§45.38). Once scrolled, the strip became a glass band across the top, against "no band
  across the top of a phone, ever".
- **Decision.** Below 768 px the pill sits in the top bar's own row, between the logo and the switch, with its words
  and count but no ring; the brand gives it its name's room (its logo too under 375 px), and the band is never drawn
  (§84). The switch host is as wide as its parts, so its box matches in both apps.
- **Why not a smaller pill (ring and number only).** A ring and a number alone do not say what it is (§17.13). **Why
  not a second row under the top bar.** The pill would float 60 px down the screen once the top bar scrolls away, and
  the page would still start lower than Clips Funded's.
- **Consequences.** While the setup is unfinished, a phone shows the logo without the words "Clip Factory". The
  owner's setup is finished, so his top bar is unchanged.

## ADR-150 Toasts pause while read, audio waits for the first tap

- **Context.** Toasts left on a timer even while the owner was reading one or reaching for Undo. The sound engine could
  build its AudioContext before any tap (an error toast during load, Home's hit cheer), which the browser refuses and
  warns about. With Sounds off a sound card tap did nothing at all, against UX-15 AC6.
- **Decision.** Each toast runs on a `ToastClock` that pauses while it is hovered (a real mouse move) or focused, Undo's
  commit and countdown bar included (§85 T1). The engine builds no AudioContext until
  `navigator.userActivation.hasBeenActive` (T2), and the hit cheer plays only once the page has been tapped (T3). A card tap with
  Sounds off picks silently (T4). Chips say "Too big to read, saved" above the agent's own image and PDF limits (T5).
  A job with `shortOf` shows one plain note (T6).
- **Why movement, not pointerenter.** Chrome fires pointer events when a toast appears under a pointer that is
  standing still. A toast must not freeze because it landed under the mouse.
- **Why not make sounds before the first tap some other way.** Browsers do not allow it. Sounds only ever answer a tap
  (§15.3), so nothing that should be heard is lost.
- **Consequences.** No new stored shape except the optional `shortOf` the agent adds. No change to auto-posting,
  accounts or infrastructure.

## ADR-151 The 5 dots are the last 5 posts, judged against the 30-day median

- **Context.** The 5 vermilion dots under Home's and Library's views number meant nothing. Asked to make them the last
  5 posts or remove them, the owner chose "Last 5 posts" (2026-12-14, CONTRACTS §86).
- **Decision.** One dot per posted clip (posts grouped by clip, views summed across apps), newest first. Bright when
  the clip's views are at or above the median of the clips posted in the last 30 days, the 5 included; dim below.
  Home gets them as an additive `lastFive` field on `GET /v1/insights/recent`, worked out from the posts that route
  already reads; Library works them out from its own posts with one shared web function.
- **Why the median.** It needs no setting and no other number on screen, a single viral clip does not dim every other
  dot (an average would), and "at or above" means about half the dots are bright on a normal week.
- **Why on the recent route.** Home has no post list, and that route already reads every post with the time it needs.
  Only three small values join its projection (`clipId`, `status`, `postOptions.test`), so its speed work (ADR-145,
  ADR-146) holds.
- **Consequences.** `last_five.py` and `web/src/lib/lastFive.ts` are the same rule in two places; both have tests
  with the same cases.

## ADR-152 The Linux download is an AppImage built on the oldest Ubuntu with WebKitGTK 4.1

- **Context.** Get the app already offered a Linux file when the manifest listed one (§12.1), but desktop.yml built
  only the Mac and Windows apps, so Linux always fell back to the browser install.
- **Decision.** Add a `linux` target to desktop.yml that builds `tauri build --bundles appimage` on `ubuntu-22.04`,
  uploads it to `downloads/Clip-Factory.AppImage`, signs it for the updater and lists it in `downloads/manifest.json`
  and `latest.json` (§87).
- **Why an AppImage.** One file that runs on most distributions with nothing to install and no admin password, and the
  only Linux format Tauri's updater can replace in place. A `.deb` or `.rpm` would need one file per family and a
  package manager. **Why ubuntu-22.04, not ubuntu-latest.** An AppImage needs a glibc at least as new as the build
  machine's; 22.04 is the oldest runner with WebKitGTK 4.1, which Tauri v2 needs.
- **Consequences.** Every desktop release builds three apps, and the first one after this rebuilds Mac and Windows
  once. A failed Linux build never stops the others (`continue-on-error`), and it is marked with the source it tried
  (`downloads/updates/linux.failed`), so the same source is not rebuilt: Mac and Windows are never re-versioned on
  every deploy while the Linux leg fails. Only x86_64 for now; an arm64 AppImage
  would need an arm runner and a second `linux-aarch64` pointer.

## ADR-153 Platform sign-ins are kept alive by the daily run, every 30 days

- **Context.** Google drops a refresh token unused for 6 months and TikTok's lives 365 days. Tokens were refreshed
  only when a post or a number read needed one, so a quiet stretch ended in "Connect again", and setting up a
  platform again is long manual work only the owner can do.
- **Decision.** The daily `cf-prod-learn` run refreshes each connected YouTube, TikTok and X token not refreshed for
  30 days, or whose refresh token ends within 30 days (§88). It uses the existing refresh path and lease, and gets
  `cf-prod-stats`' exact secret grants. A refused refresh only marks the Account; no secret is deleted.
- **Why not the stats tick.** It runs every few minutes and would need its own once-a-day bookkeeping. The daily
  run already exists, retries once and is idempotent. **Why not refresh every day.** Rotating tokens (TikTok, X)
  change on every refresh; a daily refresh adds risk and calls for nothing. 30 days is far inside both limits.
  **Why an owner list.** An idle owner leaves the poll index after 30 days, exactly when keep-alive matters, and a
  Scan is never used.
- **Consequences.** `cf-prod-learn` can now read platform secrets and put token secrets (in-place role change). About
  12 token refreshes a year per platform while idle. Clips Funded's tokens are not covered yet.

## ADR-154 Font sizes are tokens, checked by a unit test

- **Context.** The design audit found about 80 hand-written font sizes, off-scale weights and a hand-written amber in
  six stylesheets, so the type scale drifted one screen at a time.
- **Decision.** Snap them to the `--fs-*` scale, name the few real exceptions as tokens in `tokens.css`, and guard it
  with a vitest test (`web/test/typeTokens.test.ts`) that reads the CSS, like the other style guards (§89).
- **Why not stylelint.** The repo has no stylelint. A new tool, its config and its CI step cost more than one test
  that runs in the existing `web-checks` job, and the other style rules (cursor, radii, floors) are already tests.
- **Consequences.** The guard covers the six files this pass cleaned. Other stylesheets join it as they are cleaned.

## ADR-155 Post the waiting clips reuses the release, newest first, with an account stand-in

- **Context.** Clips kept before a place was connected wait there. The release on connect (§17.6) sends only what
  fits in one answer, so some can be left behind, and the only way to send them was Try again on each clip (ROADMAP
  phase 2 item 1).
- **Decision.** One tap on the platform's When it's done card runs the same release, newest first (§90). The page
  sends back a short hash of the connected account it was shown. The API checks it at the tap and before each clip.
- **Why the release and not a new path.** Try again's steps already handle runs, races and repeats safely. A second
  path could post a clip twice. **Why a hash.** `accountId` is internal (§17.4). A hash proves the page saw the same
  account without showing the id. **Why not send them all by themselves.** The owner's rule is that nothing posts
  without Upload or auto-posting, and auto-posting's schedule is the owner's. The tap is the Upload.
- **Consequences.** No new item, field or infra. When the answer time runs out, the card still shows the rest and
  the owner taps again.

## ADR-156 Best hour and weekly totals are written by the daily learn run, not read from snapshots on request

- **Context.** The owner's numbers needed a best hour to post per app and a history longer than the 90-day STAT#
  snapshots (§91). Hourly snapshots of every post are far too many to read on each page view.
- **Decision.** `cf-prod-learn`'s daily run writes one `BESTTIME` item and one `TOTALWEEK#{week}` item per week (no
  `ttl`), and `GET /v1/numbers` reads only those. The best hour uses the frozen day-7 views, which are already picked
  from the snapshots, so the run reads only the owner's posts. A week stops being rewritten 31 days after it ends.
- **Why not the stats poller.** It runs every few minutes with a tight time budget; a daily total needs one pass a day.
  **Why not a new Lambda or rule.** The daily run already finds the owners and has the table rights; no infra changes.
- **Consequences.** The numbers are up to a day old. A post's day-7 number counts from the day after it freezes. The
  best hour is advice only; auto-posting never reads it.

## ADR-157 Tabular digits by box, because the owner's faces have no tabular figures

- **Context.** Numbers that roll or count up nudged what was beside them. The CSS asked for `tabular-nums`, but
  Fugaz One and Fraunces have no `tnum` feature, so every digit kept its own width ("1" is 0.51 em, "0" 0.66 em).
- **Decision.** Each digit sits in an inline-block box `--digit-w` wide, centred (§92 D2). The width is per face,
  measured from the font files: `--digit-w-display` for Fugaz One, `--digit-w-ui` for Fraunces (the default, the
  wider of the two). The count-up adds empty ghost boxes for the digits it has yet to grow, so its width is final
  from the first frame.
- **Why not another face.** The fonts are the owner's choice. **Why not measure in JavaScript.** A per-face constant
  is exact for every digit, costs nothing and needs no layout read.
- **Consequences.** Numbers in these faces are a touch looser around a "1". The text of every number is unchanged,
  so screen readers, tests and copy read the same.

## ADR-158 Status marks are icons, the words stay the same

- **Context.** Status lines used the font glyphs ✓ and ✗ (Auto-posting's Recent, Content Rewards' post lines, Get
  paid's pills). They change shape from device to device and sit beside the app's own drawn icons. The same words
  come from the API, are quoted in tests and are kept in stored runs.
- **Decision.** Draw the marks at render time (`components/Marked.tsx`, §93 K12): each ✓ or ✗ becomes the app's check
  or cross icon, and the glyph stays in the text as screen-reader-only. Where the line already has its own status
  icon (a pill, the bank's done fold), the glyph is only hidden.
- **Why not change the words.** The API sends the same lines, runs keep them, and many contract lines quote them.
  Changing the text would touch the API, stored data and every quote for no gain to the owner.
- **Consequences.** One small component at each render site. The text content is unchanged, so copying and screen
  readers still get the mark.

## ADR-159 Upload waits 8 s behind Undo, and an edited take is drawn over the old one

- **Context.** The owner asked for a way to take back an Upload, and to change the take on a clip in Review (ROADMAP
  phase 2, items 6 and 8). The take is burned into the clip's picture when it is cut, and there is no copy of the
  clip without it.
- **Decision.** Upload holds its confirm call behind an 8 s Undo toast, in a store that outlives the page, with the
  clip held from auto-posting meanwhile; the toast sends on `pagehide` with `keepalive` (§94 U1 to U5). An edited
  take is stored as `takeEdit`, and the agent covers the old words with the same box and draws the new ones in it,
  through the §53 edit path (§94 T3, T4). The agent now keeps where and when it drew the take (`takeShown`).
- **Why not cut the clip again.** That costs a full render and can change the cut. **Why not a server-side delay.**
  The confirm would need a timer, a cancel route and a second state; the page already has Throw away's pattern.
- **Consequences.** Older clips and spoken takes cannot be edited (the voice would say the old words). The covered
  box is a solid box where the old one was see-through, which is only visible over very bright video.

## ADR-160 Clips Funded focus rules keep a transparent outline

- **Context.** The owner's rule is no borders or outlines: the focus ring is a light shadow. Windows' high-contrast
  mode does not draw shadows, so with `outline: none` a keyboard user there saw no focus at all.
- **Decision.** Clips Funded's `:focus-visible` rules set `outline: 2px solid transparent` (§95 K4). It paints nothing
  in every normal mode, so nothing shows at rest or in focus beyond the existing ring. The style tests accept exactly
  that value on `:focus-visible` rules and nothing else.
- **Why not `forced-colors` media rules.** One value in the existing rules does the same with no second rule set to
  keep in step. **Why not Clip Factory too.** Package 16 is Clips Funded only; Clip Factory's styles are package 10's.
- **Consequences.** Containers focused only by script (the page's `main`, the chat sheet, the editor's parts) keep
  `outline: none`, so high-contrast mode draws no frame round a whole page.

## ADR-161 Needs you groups rows by their fix, in the API

- **Context.** One account that needed connecting again showed as its own row plus one row per post it stopped, each
  with the same fix. Design jobs waiting for a pick were nowhere on the Dashboard (§45.51 "Not done").
- **Decision.** `dashboard.group_fixes` merges rows that send the owner to the same platform's page on Social
  accounts, in the API (§96), so the count, the bar and the tile agree; the mock mirrors it. Design jobs are read and
  settled by the dashboard route, as `GET /vehicle-drafts` does, and become rows.
- **Why not in the web.** The Needs you count and the bar read the same answer; grouping there would make the count
  and the rows disagree. **Why keep Try again for one post.** One post is unambiguous; for several it would need a
  new "try all" route, and the account must be connected first anyway.
- **Consequences.** New fields only (`waiting`, `draftId`, `draftKind`); the dashboard reads up to 20 design jobs
  more per poll. A settle that fails falls back to the stored jobs, so the dashboard always answers.

## ADR-162 Old setup steps warn in CI and never fail

- **Context.** The setup, Get paid and bank guides promise steps "as of" a checked date (BR-23). Platforms change
  their consoles, and nothing told anyone when a date grew old.
- **Decision.** A vitest in `web/test/setup-docs.test.ts` prints a GitHub warning annotation for each guide whose
  `checkedOn` is more than 90 days old (§97 R3). It passes either way.
- **Why not fail.** Walking a site is done by hand and some steps are the owner's. A red check would block every
  pull request on a chore unrelated to it, and the rules forbid skipping or weakening a test to get green.
  **Why 90 days.** About one season: Meta, Google, TikTok and X change these screens a few times a year.
- **Consequences.** Every CI run from 18 Feb 2027 shows the warning on its summary until the guides are walked again
  and their dates moved.

## ADR-163 The shortfall is a job field, voices are picked by language, and new sources are yt-dlp hosts

- **Context.** BR-04 AC2 asks a job that found fewer clips than the minimum to say so plainly. P2-8 asks the take's
  voice to fit the clip's language. ROADMAP's "More sources" asks for X, Instagram and TikTok links (§98).
- **Decision.** (1) The agent writes a public `shortOf` (how many clips short of the minimum, the number §85 T6 reads) on the job at finalize and adds one sentence to
  the select and finalize lines; the web reads the field. (2) `takeVoice.voices` in `config/models.json` maps a
  language code to a Polly voice; the job's language picks it, full code before first part. (3) X, Instagram and
  TikTok are new hosts in the three host lists and new `source.platform` values, downloaded by yt-dlp as any link.
- **Why a field and not only the line.** Step lines are text for people; the web needs a fact it can test and show
  once. The field is only added, so old jobs and readers are unchanged.
- **Why one region.** Every neural voice in the list is offered in `eu-west-1`, so the IAM statement and the price
  stay as they are. A voice id that Polly does not know is caught like any voice failure.
- **Why not podcasts now.** Every clip is a vertical picture. Audio-only sources need a background first; until then
  they would fail at the cut, which is worse than refusing them.
- **Consequences.** New source sites can refuse the cloud (sign-in walls); the job then says so and points at Use a
  video file. No table, index, secret or infrastructure change.

## ADR-164 A finished design tells Clips Funded's own API, which settles it

- **Context.** A vehicle from photos only saves itself on the first read that finds its design ready (§67 V4). With
  the app closed nothing reads, so the vehicle only appeared when the app was next opened. The save (name rule,
  photo copies, picture boxes, one conditional transaction) lives in the API.
- **Decision.** When a `character_design` task is done, the story agent invokes `cf-prod-stories-api` asynchronously
  with `{"settleDesign": {userId, workspaceId, taskId}}`, and the API runs the same `settle` a read runs (§99). One
  new IAM statement allows that one function only.
- **Why not save in the agent.** It would copy the API's character checks, name rule and transaction into a second
  codebase, and the two would drift. **Why not a DynamoDB stream or a schedule.** Both add resources and run for
  every write or every few minutes; the agent already knows the moment the task ends.
- **Consequences.** The story agent can invoke one Lambda (§45.15 said none). The call is best effort and every read
  still saves, so a lost call costs only the old wait. A single new design is drawn at `toon` 0 (the most real), set
  in code so the prompt stays the same.

## ADR-165 One mono face, only for numbers, steps, tags and tiny captions

- **Context.** The reel the owner asked to follow sets every label and figure in a mono face. The app's type pair is
  the owner's own (Fugaz One and Fraunces, §59, ADR-116), and Fraunces has no tabular figures, so a number that ticks
  changes width.
- **Decision.** JetBrains Mono (OFL) as `--font-num`, from the npm package `@fontsource-variable/jetbrains-mono`,
  only for figures, step numbers, counts, timecodes, scores, tags, tab labels and tiny captions, with tabular lining
  figures (§100.1 T1). Titles and body text stay Fugaz One and Fraunces. The owner said yes on 2026-12-16.
- **Why not mono everywhere.** It would replace the owner's chosen pair. **Why not Fraunces numbers.** No tabular
  figures and no "timecode" read. **Why the npm package.** One bundled file per subset with no download step, the
  same way Inter and Tinos come in; its Latin file is precached by the service worker's existing rule.
- **Consequences.** About 40 KB more for the first page that shows a figure (Latin subset). No preload yet: the
  file name is hashed by the build; the swap keeps the system monospace's metrics until it lands.

## ADR-166 One accent thing at rest per screen; glow only as a fixed flash

- **Context.** The reel lights one thing at a time. The app had many vermilion marks and glows used as state.
- **Decision.** At rest each screen has exactly one vermilion thing (the main button, or with no button the slate
  number or the current dot). A chosen thing shows by the glass lift plus a dot. The only glow is `--accent-glow`, a
  fixed 18 px shadow on a pseudo-element whose opacity flashes once (§100.2 P9), never a growing shadow (§79 M3).
- **Why not keep glows as state.** They read as edges at rest (ADR-45) and fight the one accent. **Why a dot.** It
  is the reel's selection mark and needs no ring.
- **Consequences.** Each screen's part removes its old glow states as it moves; the meaningful glows §79 M14.6 kept
  stay.

## ADR-167 The nav is chosen by size and pointer

- **Context.** The owner asked for a bottom navbar on the iPhone 17 and a sidebar or a top bar on other screens.
  Width alone puts a phone on its side (874 wide) on a computer's layout, and a short laptop window gets a sidebar
  whose items do not fit.
- **Decision.** `useNavClass()` (§100.2 P12): the tab bar under 768 wide or on a coarse pointer 500 tall or less; the
  rail from 768 to 1023, or 1024 and up but 560 tall or less; the sidebar from 1024 wide and 561 tall. The shell
  writes it once on `<html data-nav>`. Computers get the sidebar or its rail, not a top bar.
- **Why not a top bar on computers.** The owner's rule puts the workspace switch over the left column on a computer
  (§45.38 S2), in the same place in both apps; a top bar would split the shell in two. **Why the pointer.** A phone on
  its side is still a phone held in two hands.
- **Consequences.** One attribute drives every nav rule in both apps; the switch and the Live chip keep their exact
  boxes in every class.

## ADR-168 Clips Funded's reel parts are its own twins, on its own tokens and accent

- **Context.** The owner asked on 2026-12-16 for the reel's UI, UX and motion across the app (§98, §101). Clips Funded
  is its own application (ADR-76) with its own tokens (`--st-*`), its own accent `#FF8A3D` and its own calm check.
- **Decision.** Clips Funded gets its own copies of the reel parts (StepDots, SlateHeader, CountStat, IconTile, Tag,
  Stamp, BuildIn, PickOne, IsoSlab) in `web/src/stories/glass/reel/`, on `--st-` twins of Clip Factory's reel tokens
  (the same names with `--st-` in front) and on its own accent. They share no file with Clip Factory's parts. The
  shell and nav packages that follow use the same anatomy as Clip Factory's in Clips Funded's accent, with the
  phone tabs Home, Ideas, Make, Review and More (Characters inside More).
- **Why not share one set of parts.** One set would read Clip Factory's tokens inside Clips Funded's screens, and a
  change for one app would move the other. Two small twins keep the apps apart at the cost of some repeated CSS.
- **Consequences.** Radii stay on Clips Funded's own scale (a 12 px tile becomes `--st-r-inner` 10 px); its caption
  floor stays 13 px (`--st-fs-min`); the existing `--st-glow-amber` (a stage light colour) is untouched, and the
  pick's flash is the new `--st-glow-pick`. A change to a reel part is made in both apps' copies.

## ADR-169 Clips Funded's nav follows the shell's one choice, with Chat beside the phone's tabs

- **Context.** The owner asked on 2026-12-16 for a navbar on the iPhone 17 and a sidebar or top bar elsewhere (§101
  S13). Clip Factory's shell picks the nav from size and pointer and writes it on `<html data-nav>` (§98, ADR-165).
  The workspace switch is drawn by the shell over both apps' left columns (§45.38).
- **Decision.** Clips Funded reads that one choice (`stories/nav.ts`) and draws the same anatomy in its own accent.
  Its left column folds with Clip Factory's remembered fold, since the shell's switch follows that choice. On a phone
  the round button beside the tabs is Chat, its own helper, not Clip Factory's Ask. The phone tabs are Home, Ideas,
  Make, Review and More, with Characters inside More.
- **Why not its own media queries or its own fold.** The switch would then sit in a column that is not there (a
  phone on its side, a folded sidebar beside an open one). **Why not Ask.** Clip Factory's Ask is never shown in Clips
  Funded (§45.16.2); the empty circle would break "the same box in both apps".
- **Consequences.** With no `data-nav` (an older shell or a test) the shell's own rule applies (`lib/navClass.ts`,
  size and pointer). The rail short words (Home, Cast, Make, Refs, Social) are read with the full names. The rail is
  folded by that same remembered fold too, never by a rule of its own (a review found the switch spilling over the
  page on a tablet when only Clips Funded folded): until the owner chooses, it follows the window as Clip Factory's
  sidebar does (§98.3 N4). On a phone on its side Clips Funded keeps the phone's bars, so the shell's dock gives way
  there and the switch is the one in its top bar; Clip Factory still draws its sidebar there until §98.3 N8 lands.


## ADR-170 The logo is the cut frame, drawn in SVG on its tile

- **Context.** The owner asked on 2026-12-16 for a simpler logo "like a apple designed or nike designer", for the
  desktop app too (§102). The old mark was an italic Times "C" with a dot, set as type: it depended on a font, the app
  icons carried a gradient, a rim and a glow, and the desktop icons were scaled down from the 512 px web icon at every
  build.
- **Decision.** The mark is a 9:16 crop frame cut open into a C, with its corner lifted out as the record light, on a
  12-unit grid. In the app it is an inline SVG (`MarkGlyph`) that fills the existing tile, coloured by the tile's
  `color` and `--mark-light`, so the tiles, their sizes and both apps' colour tokens stay. The app icons and the
  desktop set are rendered from committed master SVGs (`web/brand/`), and the 16 and 32 px sizes are drawn by hand on
  whole pixels. The desktop icons are committed and no longer regenerated in CI.
- **Why this one.** Of three directions (the cut frame, a splice, a ring) it scored highest with three judges, and it
  is the only one built on the product's own crop frame. **Why SVG, not type.** No font is needed, every size draws
  the same geometry, and the pixel sizes can be hinted. **Why not regenerate the desktop icons in CI.** `tauri icon`
  scales one bitmap: it would drop the hinted 16 and 32 px sizes and Apple's icon padding.
- **Consequences.** Clips Funded keeps the same mark in its own colours (the owner's 22 Nov rule), so on a phone the
  brand and the switch's toggle differ by colour only (bone and green against cream and espresso); a ready "F"
  version sits in `web/brand/clips-funded/` if the owner wants the letters apart. Changing the logo now means editing
  a master SVG and running `npm run icons` (and copying a new desktop set by hand).

## ADR-171 The phone tab bar shows icons only

- **Context.** §100.3 gave every tab its word (the kid-proof rule "every icon has a word"). On the owner's iPhone the
  words and the 52 × 54 lens fought: the lens covered part of a word, and the bar read as clutter. The owner:
  "I want you to remove the text on the navigation bar completely."
- **Decision.** The phone tab bar and Ask's circle beside it show icons alone (§103 P2). Each tab keeps its name as
  its accessible name; the lens is the tab's own 48 px circle.
- **Why not shorter words.** Any word under a 24 px icon in a 60 px cell crowds the lens; the owner asked for none.
  **Why it stays kid-proof.** Five familiar icons, one lit at a time, every tap 48 px; More opens a menu with words.
- **Consequences.** The bar is 56 tall instead of 62; page room, Ask's circle and the specs follow. The sidebar and
  the rail keep their words.

## ADR-172 A page change lights the menu first and draws the page after

- **Context.** A tap on the sidebar re-rendered the whole new page, its glass lens maps and an `inert` on the old page
  in the same task as the menu's highlight, and the highlight's slide only starts two frames after its commit, so it
  began 100 to 300 ms after the tap in WebKit (more on a slow machine). The owner: "it's just too laggy".
- **Decision.** The shell keeps the page it draws apart from the page the address names: the menu and the tab bar
  follow the address at once, and the page follows two frames later in a `startTransition` (§103.1 P9). The jump to the
  top waits for the new page; taps on the old page are held by a click handler instead of `inert`.
- **Why not `useDeferredValue`.** It draws the new page right after the menu's commit, on the very frames the slide
  starts on; waiting two frames lets the slide start on the compositor first.
- **Consequences.** A page change shows its new page about two frames (about 33 ms) later than before, the old page
  staying in place meanwhile; the highlight starts moving at once.

## ADR-173 Clips Funded's phone tab bar shows icons only, and its More is a small menu

- **Context.** §101 S13 gave Clips Funded's tabs a mono word each and More a sheet of seven tiles that filled half the
  screen. The owner asked for both apps: "remove the text on the navigation bar completely", and the More pop-up was
  "too large". Clip Factory changed in §103 (ADR-171, ADR-172).
- **Decision.** Clips Funded's bar takes Clip Factory's boxes (56 tall, 48 px round tabs, the lens that circle, the dot
  inside it), with no words drawn and each tab named by its `aria-label` (§106 F2). More is a small menu over the bar's
  row, two rows of four tiles (§106 F3). A page change draws the tap first and the page two frames later, as
  ADR-172 and §103.1, and the count reads tight (§105).
- **Why not Clip Factory's popover above the More tab.** It holds two or three tiles; Clips Funded's More holds seven,
  which do not fit the width of a tab, so the menu takes the row's width and only the height it needs.
- **Consequences.** The page room under the bar follows (`--st-bar-room`, 32 px of air). The rail and the sidebar keep
  their words. Specs that read a tab's words read its accessible name.

## ADR-174 Tab changes: no glass feedback loop, entrances once a visit, a 30 s freshness window

- **Context.** The owner: "When switching between tabs, it's too slow, it's loading too slow. I need to make it at
  least 4 to 5 times faster." Measured on a phone at 4 times slower CPU, Review, Library, Money and Home never came to
  rest (the two glass watchers took one shared class off and put it back every frame), a page's content took 210 to
  820 ms, and every return visit lifted, drew and reloaded everything again (§107).
- **Decision.** The mirror takes off only a class it put on, and each watcher ignores the other's class, its own lens
  parts and the other app's page, reading every box before writing any (§107 S1). Entrances run once per page per
  visit, shorter; a page seen this visit is at rest at once (S2). `useLoad` keeps answers under 30 s old without asking
  again; any write, live signal or sign-out ends that at once; equal answers change nothing (S3). Tab links start
  their tab's reads on intent (S4), and the shell's frames are kept free of forced style work (S5).
- **Why not a separate class for the mirror (`lg-mirror-on`).** Specs and styles read `lg-on` as "this pane has live
  glass"; owning the class (a WeakSet of panes the mirror put it on) ends the loop without renaming anything.
- **Why not a short fade on return visits.** §20.16 keeps a page and its glass at full strength from its first frame;
  a fade on a wrapper stops the glass (§61 M9). Return visits show at rest instead.
- **Why the freshness window is off under automation.** The e2e suite changes the fake API between steps and expects
  the next visit to show it; the measuring scripts opt in with `window.__cfFresh`. The owner's app always has it.
- **Conflict reported.** §61 M10 ("lists lift on first arrival only") is read as the first arrival in this visit.
- **Consequences.** Settled times on a phone go from the 12 s cap to under about 1.5 s; content times fall most on the
  heavy pages. On a computer content was already at the two-frame wait (kept), so it cannot fall 4 times. Provisioned
  concurrency for the API Lambdas (about $20 to $25 a month) would cut the cloud's cold starts and is only reported.

## ADR-175 Slow lists are read in age slices at once, with only the attributes they show

- **Context.** After the web side of "make the app 4 to 5 times faster" (§107, ADR-174) the logs still showed the lists
  at 450 to 870 ms warm (Review's clips, This week, Insights, Posts, Money per clip, the Content Rewards lines, once per
  campaign). They were Queries already, but each walked the owner's whole range one 1 MB page after another and read
  every attribute (a post carries up to 200 small readings of its own views, only for the stats poller).
- **Decision.** Cut an owner's `CLIP#`, `POST#` and `CRSUB#` ranges by age (a ULID starts with its time) into slices that
  hold exactly the same items, read them at once, and ask DynamoDB for only the attributes the route shows
  (ProjectionExpression, a filter on the status where the list wants one). Read what does not depend on other reads
  at once. One batched call for the campaigns' lines. gzip the long answers in the Lambda. Build the app at container
  start. See §108.
- **Why not a new global secondary index.** Every read is already by key range on the owner's partition; an index
  would copy items and cost writes and storage for a shape the slices already give. Why not provisioned concurrency:
  it costs money, and cold starts are 1.6% of calls at about 240 ms.
- **Consequences.** More, smaller Queries per list (9 instead of 1 to 5 pages), so a bit more request overhead at the
  table (each slice costs at least half a read unit) for much less waiting. A response that starts to show a new post
  field must add it to its field list, which a test checks against a whole read.

## ADR-176 Many users: an owner pointer, tokens per person, Cognito's own email

- **Context.** The data was already per person (every item is `USER#{sub}`). What was single-owner: one secret name
  per platform's token, the developer app keys, shared quota budgets, and "the first user" as the bank's owner. The
  owner wants to add people himself and send a pleasant invite.
- **Decision.** (1) The owner is the item `TENANT` / `OWNER`, seeded by Terraform from the pool's first user, not a
  Cognito group: a group membership resource prints the username (the owner's email) in the plan log of this public
  repo. The item's value is `sensitive()` and ignored after creation. (2) Platform tokens are scoped per person
  (`cf-prod/platforms/users/{sub}/{platform}/token`); the owner's names do not change. The developer app keys stay
  one shared owner secret. (3) Owner-only routes are a listed set; a test fails when a route is in no list. (4) The
  invite goes through Cognito's own email with a CustomMessage Lambda, not SES. (5) A monthly job limit per member.
- **Why not SES.** A real From address and no 50-a-day cap are better, but it needs a verified domain, which is the
  owner's to do. Reported, not built. **Why not a Cognito group.** The plan log above.
- **Consequences.** New people must be added as testers on each platform's developer app while the app is in
  development mode (the owner's manual step, [SETUP_POSTING.md](SETUP_POSTING.md)). No existing item or secret moves.
  The email is HTML only (Cognito has no plain-text part), so every fact is real text.

## ADR-177 Self-serve members: the owner's shared apps, TikTok on their own Mac, reviews as a checklist

- **Context.** After ADR-176 a member still met the owner's developer-key steps, a TikTok that needed the owner's
  sandbox step, and "ask the owner" copy. The owner wants members to connect and post alone.
- **Decision.** (1) Members never see key steps: the shared apps' gates come from the owner's setup item. (2) TikTok for
  a member is the Mac path only: a per-person handle claim replaces the API login, and the same-account rule becomes
  "one TikTok handle, one person". (3) The installer is a zip with a `.command` inside, pulling the helper from the
  public repo, so nothing needs git, Homebrew or Terminal. (4) The three platform reviews are tracked by the owner as one word
  each, with the paste text and screencast scripts in a doc: the app can prepare them but cannot submit them.
- **Why not.** A Windows helper (Chrome automation on Windows is a separate build); a signed Mac installer (needs the
  owner's Apple developer login); per-member X caps (needs a design for sharing credits).
- **Consequences.** Meta members still wait for App Review and Business Verification. The installer needs this change on
  `main`. No stored shape is renamed: `macAccount`, `source: "mac"` and `REVIEWS` are additions.

## ADR-178 Graphite
Backdrop only.

The phone ground too, so every AA proof holds (§111).

## ADR-179 Free in return for the owner's email list

- **Context.** The owner does not want to add people by hand and wants the app free for them, paid for by being on his
  marketing email list: "the payment is that they have to be part of the email."
- **Decision.** (1) Self sign-up with a required, never pre-ticked box and one honest sentence above it: "Clip Factory
  is free. The price: you get my emails." (2) The server enforces it in a PreSignUp Lambda, because Cognito's SignUp is
  a public API. (3) Proof per person: time, the exact words, the version and a hash; no IP address. (4) One-tap
  unsubscribe with RFC 8058 headers, immediate; afterwards the app pauses with a kind screen and "Join the list again";
  nothing is deleted. (5) A GET link never unsubscribes (mail scanners open links): the page shows one button. (6) The
  daily sign-up cap counts attempts, because each costs a Cognito email, and ships closed until the owner switches it
  on. (7) Marketing mail goes through Amazon SES once the owner has a verified domain and production access; until then
  Settings › Emails shows the exact steps.
- **Risk, reported.** Consent that is required for use may not count as freely given under GDPR (Art. 7(4)). The
  coordinator told the owner and recommended a lawyer; the owner decided to go ahead. The words are one constant
  with a version so they can change without losing the old proof.
- **Why not.** Cognito Plus or provisioned concurrency (paid); a CAPTCHA (bot-detection is not ours to add or bypass);
  deleting on unsubscribe (the owner's data rule); a pre-ticked box (never).
- **Known limit.** A bot can use up a day's cap; Cognito's own rate limits and the owner's cap bound it, and the owner
  can raise it. Cognito's own sender allows about 50 emails a day for the whole pool.
- **Consequences.** Additions only: no stored shape is renamed. ADR-176 stays: the owner's Add person is kept.

## ADR-180 Safe layout
In code, checked before every encode.

One config block and one module (§113); the strictest platform wins each side.

## ADR-181 The light look
One light token set, one flat card, one blur.

The owner's recording of a simpler app is the target (§115). Light tokens re-point the old names in one place
(`light.css`, after every other sheet) instead of rewriting about 25 sheets that read the bone colour directly, where
`--bone-rgb` now means "the colour of words and of a lift" (near-black), so a 4 % lift reads as a faint grey step.
Clips Funded keeps the old dark set through a verbatim copy of `tokens.css`'s `:root` block on its pane
(`tokens-stories.css`; `lightLook.test.ts` keeps the copy identical). Cards lose the lens and every backdrop-filter:
the compositor cost of the lens, the SVG filters and the canvas copies was the biggest part of a tab change, and one
blur on the bars is what the video shows. The page change is one Web Animation on the page root's children
(`pageIn.ts`), so it never turns a fixed dock inside a page into a child of the page. The older style tests keep reading
the dark system through `test/lightSplit.ts`; `test/lightLook.test.ts` holds the light look to its own rules.

## ADR-182 Stats are computed on read from stored posts and snapshots; the forecast is a damped linear or exponential fit

- **Context.** Reach proof and a forecast (§117); the data is stored.
- **Decision.** (1) `GET /v1/stats` reads posts, snapshots, follower days, jobs and clips each time; no new table or
  job. (2) Fit linear and exponential, keep the one that predicts the last 7 days best, damp the growth, band from the
  residuals; under 14 days says "not enough". (3) Country numbers are YouTube's only, saved once a day by the money
  run on its `ACCTSTAT` item. (4) Audiences are a label the owner gives each creator.
- **Why not a model service.** One person's few points; a small fit is honest and free.
- **Known limit.** Snapshots last 90 days; TikTok has no watch data; no platform names audiences.

## ADR-183 Offer Opus 5.6 for clips

Use the [global inference profile](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5-6.html)
from Stockholm through the existing clip model list. Keep Ask and Clips Funded independent.

## ADR-185 Offer GPT 6.3 Astra for clips

[AWS's card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-3-astra.html): from
Stockholm only the global profile; no PDF blocks or cache points on Converse; tool use is not promised, so there is a
plain JSON way round. The image has no PDF library, so words and JPEGs are read with the standard library. The agent
gets no `aws-marketplace` permission: subscribing is the owner's step.

## ADR-186 Calm look
For both apps (§121).

The second recording (§121) asks for the same look in both apps and soft effects on the main buttons. Clips Funded keeps
its own `--st-*` names and takes light values, so its screens change without renaming anything. The motion is one file
both apps share (`lib/press.tsx`, `styles/press.css`): a delegated `data-press` listener, a label that goes idle, busy,
done or error, and a send-off drawn on its own layer over the page. It only moves transform and opacity, reads one calm
check (`calmNow`), and never owns the action: the handler runs on the tap and the picture follows. "Done" follows the
server's answer, never a timer. The one hold is Review's card, about 0.4 s after the server said yes, because the card
would otherwise leave with its tick.

## ADR-187 A labelled what-if on Statistics

- **Context.** The owner asked (2026-12-24) what each platform and all together would have paid if he were monetized,
  per 1,000 views ([CONTRACTS §122](CONTRACTS.md#122-if-you-were-monetized-owner-request-2026-12-24)).
  [ADR-47](#adr-47-only-platform-reported-money-the-estimates-are-removed) forbids guessed money.
- **Decision.** Allowed here only, because he asked for a hypothetical by name, not for his earnings. It has its own
  title, is called an estimate, gives a range and sources, and never joins or sits beside reported money. Money, clip
  pages, Library and totals keep ADR-47. Rates are one dated table on the server; the web does no sums, so
  `noGuesses.test.ts` stays unchanged. Where unsure (clip length unknown), views count as not paid.
- **Known limit.** Public rates vary by country, season and niche, and reused clips may earn nothing. The table is
  updated by hand.

## ADR-188 Viewers' countries per platform, and a total weighed by views

- **Context.** The owner wants to see which countries the viewers are from, per platform and in total
  ([CONTRACTS §123](CONTRACTS.md#123-where-the-viewers-are-owner-request-2026-12-25)). Each platform counts something
  else (views, people, followers) and TikTok and X tell an app nothing.
- **Decision.** Show each platform's shares with what was counted. The total weighs shares by each platform's views, is
  called an estimate and says how much of all views it covers. TikTok is not switched to a Business account for this:
  the owner's paid-programme rules advise against one.
- **Known limit.** Facebook refused both Reel numbers (2026-12-25), so follower countries come last, not yet tried live.

## ADR-189 A person may bring their own developer app

- **Context.** Anyone should be able to set up like the owner did
  ([CONTRACTS §124](CONTRACTS.md#124-own-keys-anyone-sets-up-posting-like-the-owner-did-owner-request-2026-12-25)). One
  shared developer app reaches strangers only after Meta's, Google's and TikTok's reviews.
- **Decision.** Per platform a person uses the owner's app with one tap where that works, or their own through the same
  guide. One resolver (`oauth/appkeys.py`) picks keys, and a token stays with the app that issued it, with its own budget.
  This replaces ADR-177's "no developer-key steps" only for own keys or where one tap is not ready.
- **Costs.** Secrets Manager bills about $0.40 a month per secret, so about $4 a month for a person with five own apps.
- **Limits.** Each platform's rules still apply to each app. A person's own app lists our website, Privacy and Terms
  pages, and TikTok's check file for it sits at our web root (its one-line format only). Whether the platforms accept that is not
  tested. Deauthorize calls from a person's own Meta app are not verified. The shared X app still spends the owner's
  X limit.

## ADR-190 User numbers come from stored data

- **Context.** The owner wants to see how many people use the app
  ([CONTRACTS §126](CONTRACTS.md#126-your-users-2026-12-25)).
- **Decision.** Work them out when asked and keep the answer 15 minutes. Add only the days a person opened the app and
  monthly counts with no names when someone is deleted. No analytics service. Counts first, percents only from 20 people,
  because small groups make percents jump.
- **Limits.** Opened days start on 25 Dec 2026. Deleted videos leave the totals. Past a few thousand people this needs a
  scheduled job.

## ADR-184 Mac sign-in

Setup checks the sign-in.

A saved sign-in can expire. Reuse the helper's existing refresh and rotation under the setup lock before opening
Chrome. Ask for a new sign-in on `SignInNeeded` only. This keeps temporary connection failures from triggering
a new login and keeps the background schedule unchanged.

## ADR-191 One press

Post is never pressed twice.

Retry a transient server or network failure inside the same claim. Never repeat the click.
Save a verified Studio link before reporting success so a lost reply needs no new upload.

A helper that may have pressed Post keeps that fact across claims and looks on TikTok before any new post (§128). An
unreadable list is no answer. Asking the owner once more costs a tap; a second copy cannot be taken back.

## ADR-192 Statistics keeps one summary per post

- **Context.** One partition.
  All of an owner's items share one partition (3,000 read units a second). Reading every snapshot on each
  visit went past it ([CONTRACTS §129](CONTRACTS.md#129-statistics-reads-a-little-2026-12-26)).
- **Decision.** One small item per post with each day's last reading, beside the snapshots, under its own prefix so one
  Query reads them all. The snapshots stay the source: whatever a summary lacks is read from them, paced.
- **Not chosen.** Caching the answer (the first read still throttles), one Query per day (more requests), a new table or
  index (infra and a migration).
- **Limits.** The pace holds per Lambda container, not across containers.

## ADR-193 One helper for Mac and PC

Same helper, two computers.

- **Context.** The owner wants TikTok posted from a Windows PC instead of the Mac
  ([CONTRACTS §130](CONTRACTS.md#130-tiktok-from-a-windows-pc-owner-request-2027-01-01)).
- **Decision.** The same Node code with a small platform layer: Task Scheduler for launchd, DPAPI for the Keychain.
  Stored and wire names keep saying "Mac"; the device id's start (`pc-`) tells the computer.
- **Not chosen.** A second Windows codebase (two copies of the never-twice rules), renaming "Mac" in stored data
  (reasons are matched by text, and live items would need a migration), a cloud poster.
- **Limits.** Each computer keeps its own ledger and the server keeps one helper item, so only one computer may run.
