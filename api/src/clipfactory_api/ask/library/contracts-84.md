## 84. Clips Funded vehicles: a single design at its most real, saved the moment it ends (2026-12-15)

ROADMAP Later, "Vehicles from photos only, the rest" and "Realistic vehicles, the rest". ADR-149. Kind `car` only;
people do not change. All additive: no stored shape changes, no internal rename (ADR-85), nothing replaced or
destroyed. One IAM statement and one runtime setting are added to the story agent.

**Wins over:**

- **§67 V4** ("There is no hook when a task finishes, so with the app closed the save happens on the next read"):
  a design task that ends tells the API at once (S1 to S3). Every read still settles and saves as before, so nothing
  depends on the new call.
- **§67 V14** ("Option 1 stays `toon` 30") for a single new design (T1).
- **§45.15** ("no Lambda callbacks") for exactly one call: the story agent may invoke Clips Funded's own API Lambda
  (S3). Clip Factory's Lambdas, roles and agent are not touched.

- **T1. A single design at `toon` 0.** A new vehicle designed with one option (`count` 1, no `avoid`, no
  `characterId`: the photos-only design that saves itself, §67 V2) gets `car.detail.toon` 0, the most real
  proportions, on a car, pickup, van or bus (a motorbike, plane or boat has no `toon`, §45.48). Code sets it on the
  checked option before the engine's own check; the brief still says 30, 60, 0 word for word. Several options, Make
  more (`avoid`) and a redesign keep option 1 at 30, then 60, then 0. A saved look is never redrawn.
- **S1. The agent tells the API.** When a `character_design` task ends `done` (after the fenced write), the agent
  invokes `CF_STORIES_API_FUNCTION` asynchronously (`InvocationType: Event`) with
  `{"settleDesign": {userId, workspaceId, taskId}}`. Best effort: a failed or missing call is logged at info
  (`stories.tell_api_failed`) and never changes the task. A failed task, or any other kind, sends nothing.
- **S2. The API settles that job.** `cf-prod-stories-api` takes an event with `settleDesign` and no `requestContext`
  (API Gateway's events always carry one, so no web request can pose as it). It checks the ids (a user id of
  letters, digits and dashes, a Clips Funded workspace of that user, a ULID task that is a done `character_design` of
  that workspace), then settles every owned draft on that task with the same `settle` a read uses. So a vehicle from
  photos only is saved the moment its design ends, once, with §67 V3's transaction and §68 P4's picture. Anything
  wrong is refused quietly (`stories.settle_for_task_refused`) and the next read saves it as before. It never raises
  and answers `{"settled": n}`.
- **S3. Terraform.** `module.stories_agent` adds one policy statement, `SettleDesigns`: `lambda:InvokeFunction` on
  `arn:aws:lambda:{region}:{account}:function:{name}-stories-api` only, and one runtime environment variable,
  `CF_STORIES_API_FUNCTION = "{name}-stories-api"` (built from the name, so the module reads nothing from
  `module.stories_api`). Both are in-place updates of the role policy and the runtime. The module test pins the one
  Lambda statement to that ARN.
- **Not in this §.** A measured outline for the motorbike, plane and boat, riders seen head on, and a second look
  (§45.48 Later) change how vehicles are drawn or add a paid model call per design; they stay in ROADMAP Later.
- **Tests.** `stories/agent/tests/test_tasks_design_single.py` (toon 0 for one option only, the engine checks the
  drawn look, Make more and a redesign keep 30, a boat or a plain look get none; the API told once after done, never
  after a failure or for another kind, a failing call never changes the task, the asynchronous invoke),
  `test_tasks_design_cars.py` (a single design's detail at toon 0), `api/tests/test_ws_vehicle_drafts_settle_now.py`
  (saved with no read and once only, a running task or wrong ids settle nothing, an API Gateway event is never taken
  for it), `infra/modules/stories_agent/tests/stories_agent.tftest.hcl` (the one Lambda statement and the setting).
