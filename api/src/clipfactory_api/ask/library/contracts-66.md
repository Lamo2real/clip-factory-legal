## 66. Design jobs on Characters (owner request, 2026-12-02)

ADR-126. The owner: "Make sure that after I click design it I don't have to be in that page that should create a job
in the characters tab and I should be able to see the progress until it's finished". Wins over §45.51 for which
designs are drafts, where they are shown, the rule texts and what Delete does to a running task. Keeps §45.53 (a new
vehicle is named before Design it, red "Give it a name first."; the Reload animation while it starts; the 35 s start
limit; the words kept with the draft) and §45.51's Vehicles list. Additive: no new AWS resource, no Terraform change
(the new route goes through the workspace API's `{proxy+}` route), no internal rename (ADR-85).

- **J1. Every Design with AI is a job.** A new person, a new vehicle, and the redesign of a saved person or vehicle
  each make a design job: a `VDESIGN#` vehicle draft (§45.51; the internal names `ws_vehicle_draft`,
  `/vehicle-drafts`, `VehicleDraft` and `useVehicleDrafts` stay). Leaving the page, reloading or closing the app never
  loses it. Nothing is saved as a character by itself: the owner still picks and saves.
- **J2. Stored fields, added only.** `kind` `person` or `car` (an older draft has none: a car) and `characterId`
  (only for a redesign of a saved character). The stored `design` also keeps `kind` and `characterId`, so Try again
  and Make more design the same kind for the same character. A person draft stores no `vehicle`. `stage` is never
  stored.
- **J3. Create.** `POST /vehicle-drafts` `{design, name?}`: `design` is checked by the same `design.parse` as
  `POST /characters/design`, so the rules match the on-page design. `design.kind` is `person`, `car` or missing (a
  car). `design.characterId` must be a character of this workspace (else `404` "We could not find that
  character.") of the same kind (else `400` "Keep the same kind: this character is a person." or "... a car."). A
  person needs a photo or words, and has no vehicle or photo sides. A new person or vehicle with a name typed before
  Design it is `named` (every option takes that name, as §45.53); a redesign takes the saved character's name, is
  never `named`, and never takes option 1's name. A vehicle redesign keeps the saved vehicle's family.
- **J4. Settle.** `options_of(result, kind)`: a car job keeps only kind `car` options, a person job only the others.
  Nothing usable fails the job: "The helper made no vehicle. Tap Try again." (car) or "The helper made no character.
  Tap Try again." (person).
- **J5. Stage.** The agent writes the task's `stage` while it works (best effort through the task's fence; a failed
  write never fails the task, a refused one means the task was cancelled or taken over): `looking` before reading the
  photos (only when there are photos), `drawing` right before asking the model, `checking` when its answer goes back
  for a repair round (a first answer that is not JSON at all is repaired without this mark, so it stays `drawing`).
  §67 V7 adds: `checking` is also written with the answer itself (85), so a first answer that passes says
  `checking` too, never `drawing` after the drawing is done.
  Every read of a designing draft works out its `stage` from the task: `waiting` while the task is queued or not
  there yet, else the task's stage, else `drawing`.
- **J6. Shapes.** The public VehicleDraft adds `kind` (`person`/`car`), `characterId` (string or null) and `stage`
  (`waiting`/`looking`/`drawing`/`checking` while designing, else null). `public_task` adds `stage` (string or null).
- **J7. Cancel and Delete.** New `POST /vehicle-drafts/{draftId}/cancel`: a designing draft becomes `failed` with
  "Stopped. Tap Try again." (a conditional write: still designing, same `taskId`, same user), then its task is ended
  (`give_up_task`). A draft that is not designing comes back unchanged (`200`); a gone one is `404`.
  `DELETE /vehicle-drafts/{draftId}` on a designing draft first ends its task ("Deleted."), then deletes; still `204`
  always. Neither costs anything more once the task has ended. Ending a task is fenced on the heartbeat just read, so
  a stop refused by a heartbeat landing in between is read and tried again (up to 3 times). Deleting a saved
  character (`DELETE …/characters/{characterId}`) deletes its redesign jobs too, ending a running one's task first.
  On screen, a stopped job stays Stopped even if a read that began before the Cancel still says designing; Close on
  Design with AI calls off a Design it that waits for photos; and Design it again over a ready proposal deletes the
  older job.
- **J8. Limits.** Still at most 3 designing and 20 drafts, counted across every kind. Rule texts (API, web and mock):
  "3 designs are running. Wait for one to finish." · "You have 20 designs. Delete one first." (they replace §45.51's
  vehicle words).
- **J9. Starting.** Design it on a new person or a new vehicle starts the job with §45.53's start (one job for a
  double tap, the Reload animation, the 35 s limit with a retry), then opens the **Characters** tab, where the job's
  card is. A new vehicle still needs its name first; a person does not (the helper names it). Photos still sending
  when Design it is tapped: the button shows the Reload animation with "Sending photos" and one line, "Keep this open
  while photos send."; when they have all sent, the job starts by itself. If one does not send: "A photo didn't
  send. Remove it or try again." Once the job exists, leaving is safe.
- **J10. Characters: Designs.** Above the cast, a **Designs** heading and every job (people, vehicles, redesigns) as
  a design job card, shown only when there is at least one job, the same on a phone and a computer. The card shows up
  to 3 photos (else a person or vehicle mark), the name (else "New character" or "New vehicle"), one kind tag
  ("Person" or the vehicle's kind) and one status word. Designing: the stage word (Waiting, Looking, Drawing,
  Checking), an eased bar, the seconds since it started and **Cancel**. Ready: "Ready", a small celebration once if
  it turned ready while watched, **Open** (the main button; the whole card opens it too) and Delete. Stopped:
  "Stopped", the message in one red line, **Try again** (main) and Delete. A ready job with options asks before
  Delete. The **Vehicles** list keeps showing its new-vehicle jobs (§45.51); people and redesigns are only under
  Characters.
- **J11. The bar.** Each stage owns a band (waiting 0 to 0.08, looking 0.1 to 0.29, drawing 0.3 to 0.84, checking
  0.85 to 0.95); within it the bar eases on with the time taken (the larger of the time's own ease and the ease within
  the band). It never reaches the end before Ready and never goes back within a run (the card keeps the most it has
  shown per draft and run). The model and effort are only in the bar's screen-reader label.
- **J12. Where a card goes.** A new design opens its own draft page (`/stories/vehicles/draft/{id}`, for people too:
  the person preview, "Pick one", then the person editor filled in; Back goes to Characters; "You can leave. It keeps
  going in Characters."). A redesign opens its character's own page (a vehicle's page for a vehicle) with
  `?draft={draftId}`; a redesign draft opened on the draft page is sent there.
- **J13. Redesign on a character's page.** Design it makes a job with `characterId` instead of the old on-page task.
  The page shows the job's card while it runs (the owner may leave; it is under Characters too). When it is ready, on
  this page or later through `?draft=`, the new version shows in the existing side-by-side compare: **Use this** puts
  it in the editor (as before) and deletes the job; **Keep {name} as now** deletes the job.
- **J14. Phone.** Nothing sits behind the bottom tab bar: the page's bottom padding already clears it, and the design
  panel, the job card and the compare stop above the tab bar and the home line when scrolled into view.
- **J15. Polling.** As §45.51: every 2 s while any job designs, else every 20 s, and when the tab is seen again.
  Cancel shows Stopped at once; if the call fails, a toast ("That design could not be stopped. Try again.") and a
  reload.
- **J16. Mock.** `dev:mock` runs every kind: a new person gives 2 to 3 people, a redesign 1 option with its
  character's name (`404` "That character is gone." when missing, `400` on another kind); stages go waiting, looking
  (only with photos), drawing, checking, then ready in 8 to 12 s (`vehicleSeconds` and `taskSeconds` still win);
  Cancel and Delete while designing work; words with "fail please" stop the run with "The helper stopped. Tap Try
  again."
- **Tests.** `api/tests/test_ws_vehicle_drafts.py`, `ws_routes_core.py` `EXPECTED`, `test_ws_ideas.py` (the task's
  keys), `stories/agent/tests/test_tasks_design_stage.py`, `web/test/storiesVehicleDrafts.test.tsx`,
  `storiesDesignJobs.test.tsx`, `storiesCars.test.tsx`, `storiesStudioScreens.test.tsx`,
  `storiesVehicleDesignStart.test.tsx`, `e2e/stories-studio.spec.ts`, `e2e/stories-characters-sounds-cars.spec.ts`.
