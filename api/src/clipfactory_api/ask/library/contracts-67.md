## 67. Vehicles from photos only (owner request, 2026-12-04)

> **§68 (2026-12-05)** closes the open "realistic look" item below: the vehicle's own photo, cropped, is its
> picture ([§68](#68-a-vehicles-picture-is-its-own-photo-owner-decision-2026-12-05)).

ADR-127. The owner: "remove the entire thing for writing my own or creating my own car. Instead, I only want to keep
the process of pasting or attaching images, and then whatever model I choose will design it ... as soon as I hit
design it, then I should be able to go out to other tabs while it's being developed ... there should be a page where I
could go back and see what the process looks like, and how many percents that it's developed so far ... remove all the
coloring and all the other stuff ... Essentially, what I want to do is just paste or attach images, and that's it. And
then AI will design the car in a realistic manner for me."

**Wins over:**

- **§45.47** for vehicles: New vehicle no longer asks "What is it?" (the helper reads the kind from the photos and
  picks the family itself when no `vehicle` is sent), and a vehicle is never made by hand. New character is for people
  only: its "What are you making?" person and vehicle tiles are gone; **Make a vehicle** stays the one way to make one.
  The words box ("What is it like?") is gone from every vehicle design, new and redesign.
- **§45.48** for the editor: the vehicle editor's Looks (Drawing Simple | Realistic, Shape, Roof, paint, colours,
  pattern, windows, wheels, lights, On top, outline, More details), Face and Moves are gone. The stored look
  (`car.detail` and every classic field), the drawing code and its rules are unchanged; a saved vehicle draws exactly
  as before.
- **§45.53** for vehicles: no name first. Design it never asks for a name ("Give it a name first." is gone for
  vehicles); the helper names the vehicle, and the owner can rename it later.
- **§66** (J9, J10, J12) for a new vehicle: Design it opens the job's own page, not Characters; the job page shows a
  real percent; the server saves the vehicle by itself.

People (kind `person`) do not change at all. Every cut above checks kind `car`. All additive: stored shapes only gain
fields, no internal rename (ADR-85), no new AWS resource and no Terraform change (the photo copy uses the workspace
API role's existing read and write on `ws/*`).

- **V1. New vehicle.** `/stories/vehicles/new` (`car_new`) and `/stories/characters/new?kind=car` open the same small
  page (`screens/NewVehicle.tsx`): "New vehicle", one line "Add photos. Tap Design it.", the Outside and Inside photo
  strips (drop, paste, Add photos; 6 + 4, 8 in all, as §45.47 and §45.53), the model chip and one main button,
  **Design it**. Nothing else: no kind, no words, no name, no look controls. Phone: nothing behind the bottom bar.
- **V2. Design it.** Needs at least one photo, else red "Add a photo of your vehicle." (it goes once a photo is in).
  Photos still sending are waited for and a photo that did not send says so, as §66 J9. It sends
  `POST /vehicle-drafts` `{design: {kind: "car", referenceAssetIds, referenceSides?, count: 1, override?}}`: no
  `vehicle`, no `description`, no `name`. Once the job exists the page moves to the job's own page
  (`/stories/vehicles/draft/{id}`, replacing New vehicle in history, past the leave guard). The job is also on
  Characters › Designs and on Vehicles; both now show the same design job card (§66 J10), and Vehicles still shows
  only vehicle jobs.
- **V3. Saving by itself (server).** A draft is made with `autoSave: true` (a new stored field) only when it is kind
  `car`, has no `characterId`, `count` is 1 and it has no description. Older drafts lack it and are never saved by
  the server. The first read that finds such a draft `ready` (no `savedCharacterId`, no `saveProblem`, at least one
  option) saves **option 1** as a vehicle, with the same checks as `POST /characters` (`character_input`; it must be
  kind `car`). Its name is the option's name (else the draft's, else "Vehicle") made unique against the workspace's
  names, case and spaces ignored: "Bolt", then "Bolt 2", "Bolt 3", always within 30 letters. Its references are the
  draft's photos, each **copied inside the bucket** (`Media.copy`, never through the web) to the vehicle's own
  `…/characters/{id}/refs/{assetId}.{ext}`, keeping its side, with a `character_ref` asset each, as
  `reference_complete` stores them (a photo whose file is gone, too large or past the side limits is left out). The
  vehicle, its reference assets and the draft's `savedCharacterId` are **one transaction**, conditional on the draft
  being `ready` with no `savedCharacterId`, so it is saved once however many readers race; a reader that loses deletes
  its own copies and reads the winner. A failed copy keeps nothing and the next read tries again. An option that cannot
  be saved (the character cap, a bad name, not a vehicle) leaves the draft `ready` with `saveProblem` (the refusal's
  one sentence). Try again and Design it again clear `saveProblem` (the save is tried again); Make more keeps it. A
  job that saved itself only makes more: a redesign without `more` is `409` "It is saved already. Tap Make more for
  others." (its new design would never be saved, a job saves once, nor shown). A job that saved itself, is `ready`
  and has one option does not count toward the 20 designs (its vehicle is in the cast).
- **V4. When the save happens.** On any read of the draft (the jobs list, the job page) and before the character list
  is answered (`GET …/characters` first settles every self-saving draft not yet saved), so the new vehicle is in the
  cast as soon as it is ready. There is no hook when a task finishes, so with the app closed the save happens on the
  next read. The mock does the same on a draft read only.
- **V5. Delete.** Deleting the job never deletes the saved vehicle or its photos (they are the vehicle's own copies).
  Deleting the saved vehicle also deletes the job that saved it (`end_for_character` matches `savedCharacterId` too),
  so no card opens a page that is gone.
- **V6. Shapes, added only.** The public VehicleDraft adds `progress` (whole 0 to 100 or null), `stageAt` (ISO time or
  null), `autoSave` (bool), `savedCharacterId` (string or null) and `saveProblem` (string or null). `public_task` adds
  `progress` and `stageAt`. `progress` and `stageAt` are read from the task on every read, like `stage` (§66 J5), and
  never stored on the draft.
- **V7. The real percent (agent).** `character_design` and `car_design` write `progress` with the stage, best effort
  through the task's fence (a failed write never fails the task), and never a lower number than the last one written:
  start 2; looking 5, then `5 + 20*i/n` after each of n photos; drawing 30, written before the model call; the answer
  85, written with the stage `checking` (the drawing is done); a repair round 88 and its answer 92; the options
  checked up to 97 (below 88 on a first answer, which may still go back), and 97 once the answer is taken. 100 is
  never written: a done task means 100. When the stage changes the agent also writes `stageAt`. The mock plays the
  same steps for a first answer that passes (85, the options, 97; never 88).
- **V8. The real percent (API).** While designing, `progress` is the task's value capped at 99 (null when the agent
  wrote none); 100 when ready; null when stopped. `stageAt` is the task's `stageAt`, else its `updatedAt` once it wrote
  a stage, else null; null while queued.
- **V9. The percent on screen.** `jobPercent(draft, now)` starts from the server's `progress` and eases only within the
  current band, slow in and slow out, timed from when that milestone was first seen on the screen (the agent writes
  no new stage within looking or checking): waiting stays at 2 or less; looking eases between photo steps (the photo
  count worked forward from the agent's own `5 + 20*i//n`, so any number of photos is exact); drawing eases from 30
  toward 80 over the expected time and never reaches 85 without the answer; a repair round eases from 88 toward 91;
  the other checking steps hold their real number (the next may be one step up); 100 only when ready. An older API with
  no `progress` falls back to §66 J11's bands, also below 85 while drawing. It never goes back within a run: the most
  shown is kept per draft and task (`draftId:taskId`) in memory and in local storage (`cf.stories.jobPercent`), so a
  reload keeps it; a new task (Try again) starts over. Nothing can sit at 99 %: without a real answer the most is 80.
  The design job card shows the same number next to its stage word.
- **V10. The job page while designing.** A big "NN%" (tabular numbers, a fixed width so it never jumps), the eased
  bar, one plain line for the step ("Waiting for the helper", "Looking at your photos (2 of 4)", "Drawing your car",
  "Checking the details"), the owner's photos (the one being looked at lit only while the stage really is `looking`),
  the seconds, **Cancel**, and "You can leave. It keeps going." No made-up preview of the car: there is no real
  drawing until it is done. The card's kind tag is the design's own family once there is one ("Motorbike"), and
  "Vehicle" before (a photos-only job sends no kind, so the stored `vehicle` is only a default).
- **V11. The job page when done.** Saved: the vehicle's big moving drawing, its name, a celebration once (seen-ready is
  kept per draft in local storage, `cf.stories.seenReady`, so coming back later also celebrates once), one main button
  **Open {name}** (its vehicle page), and folded under **More**: the model chip, Make more and **Delete job** (the
  vehicle stays; no Design it again on a saved job, see V3). The saved vehicle is read once; only a `404` means it is
  gone, any other failure keeps showing it (from option 1, with Open) and reads it again. A card for a saved job says
  Ready and opens the vehicle's page once it is ready with one option; while Make more runs, or with others to pick
  from, the card opens the job's own page. Characters and Vehicles read the cast again when a job newly saved a
  vehicle, so its card shows at once. Ready but not saved yet (a photo copy failed, or a lost race: the next read
  saves it): a disabled **Saving…** while the page keeps reading, never Keep it (that would make a second one). With
  `saveProblem`, or for a job made before this rule (several options, any name or kind): the options with "Pick one"
  (CarOptions), the problem in one red line, and **Keep it** saves the picked one as before (`POST /characters`, its
  photos kept with it), its name first made unique against the cast as V3 (there is no Name field here). After Make
  more on a saved job, picking another option also uses Keep it.
- **V12. Stopped.** The message in one red line, **Try again** (main) and **Delete**, with no "Are you sure?" for a
  stopped job.
- **V13. A saved vehicle's page.** Its big moving drawing; its editor has only **Sounds** (the engine sound and car
  sound chips, §45.54) and **Name** (Name and personality cut to Name), so the leave guard, Save changes and the 409
  Reload still work; its photos (References) and its AI picture (Portrait) sit on the page, out of the editor. Design
  with AI again redesigns from its photos (photos, the model chip, Design it; no words) and still makes 3 to pick
  from; the job card, CarOptions and RedesignCompare stay. **Use this** now saves at once (`PUT` the character with the
  merged redesign and the version read; a 409 shows Reload), since there is no look editor to put it in.
- **V14. Likeness, honestly.** With photos, the car brief adds one likeness paragraph: match THIS vehicle as closely as
  the animator's parts allow (body proportions, wheel positions and overhangs, roof line and glass, paint sampled from
  flat lit panels, wheel style, spoke count and size, lamp shapes), and it is still a drawing: never called realistic,
  photographic or lifelike. With photos, no words and no redesign, one more line asks the helper to name it (never a
  make or a model). No make, badge or logo, ever (§45.42.6). Option 1 stays `toon` 30 (§45.48).
- **A realistic look: closed on 2026-12-05 by [§68](#68-a-vehicles-picture-is-its-own-photo-owner-decision-2026-12-05).**
  The owner chose the free photo version: the owner's own photo, cropped to the vehicle, is its picture, and the rig
  moves in videos. No paid picture model. What follows is kept as the record of the choice. The vehicle is a vector
  cartoon drawn by code (the rig); nothing in the repo sends the owner's photos to a picture model (portraits are
  text-to-image with no references, and their negative prompt says "photo, realistic"). A truly realistic look needs
  image-to-image on a paid picture model (Stability AI on Bedrock, us-west-2, the owner's Picture maker setting, off
  by default, price not confirmed). The owner's options:
  (a) **rig only**: keep the likeness brief above, maybe with option 1 at `toon` 0 (the most real proportions) for a
  single design; (b) **a realistic picture**: image-to-image from the photos on the paid Picture maker, as a still
  picture of the vehicle (it does not move in videos); (c) **both**: the rig moves in videos, and the realistic
  picture is its portrait and card. The owner picked a free version of (c) (§68).
- **Tests.** `api/tests/test_ws_vehicle_drafts_save.py` (new), `test_ws_vehicle_drafts.py`, `test_ws_ideas.py`,
  `stories/agent/tests/test_tasks_design_stage.py`, `web/test/storiesJobPercent.test.ts` (new),
  `storiesVehicleDrafts.test.tsx`, `storiesVehicleDesignStart.test.tsx`, `storiesCars.test.tsx`,
  `storiesDesignJobs.test.tsx`, `storiesStyles.test.ts`, `e2e/stories-characters-sounds-cars.spec.ts`.
