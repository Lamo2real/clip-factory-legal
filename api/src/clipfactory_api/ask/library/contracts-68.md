## 68. A vehicle's picture is its own photo (owner decision, 2026-12-05)

ADR-128. The owner picked the **free photo version** of §67's open "realistic look" item: the owner's own photo,
neatly cropped to the vehicle, becomes the vehicle's picture, and the cartoon rig keeps moving in videos. There is no
paid picture model and nothing new is switched on. The photos go nowhere new: they already go to the design model.

**Wins over:**

- **§67's open item** ("Open, not built: a realistic look"): closed on 2026-12-05. The owner chose a free version of
  (c): the rig in videos, the photo as the card picture. Paid polish can be added later: about $0.14 per car, $0.21
  with the plate and badges erased (Stability image services; not built).
- **§67 V11 and V13** for what sits at the top: the finished job page and the vehicle page now lead with the photo.
  The moving drawing stays on both.

**Notes for older sections:**

- **§45.47:** the vehicle page now leads with the photo (P10). Everything else there stands.
- **§45.42.6:** the design call also returns a box per outside photo (P1, P9). No badge or number plate is ever DRAWN.
  The photo is shown only inside the app, never in videos, posts or covers (P12), so the no-badge and no-plate rules
  for published media stand.

People (kind `person`) do not change at all. Every rule below checks kind `car`. All additive: stored shapes only gain
fields, original photos are never renamed, overwritten or deleted, no internal rename (ADR-85), no new AWS resource
and no Terraform change. Nothing is drawn or stored as a new file: the crop is data on the photo.

- **P1. The design answer (agent).** `car_design` adds a top-level result key next to `character` and `characters`:
  `picture = {best: assetId|null, boxes: {[assetId]: {x, y, w, h, aspect}}}`. `x, y, w, h` are 0 to 1 of the image
  the model saw (origin top left), already padded and clamped. `aspect` is that image's width over height as sent
  (null when it cannot be read: the web then shows the whole photo). With no usable box and no `best`, `picture` is
  left out, so a later Make more can still fill it.
- **P2. The draft.** The draft stores `picture` (the same shape), set in `settle_sets` from the result's `picture`
  only when the draft has none yet. Make more never replaces it.
- **P3. The vehicle (`CHAR#`).** Top level, optional: `photoPick` (the outside photo used as the picture). On each
  reference, optional: `box: {x, y, w, h}` and `aspect`. Never inside `car`, and never in `CHARACTER_FIELDS` or
  `CHARACTER_KEYS`: PUT and POST bodies stay strict, so these fields survive a PUT (Use this on a redesign keeps
  them).
- **P4. Saving by itself (§67 V3).** `_copy_photos` returns a map from each draft photo's `assetId` to its new one.
  Each copied outside photo that has a box in the draft's `picture` gets `box` and `aspect` on its new reference.
  `photoPick` is the mapped `best` if that photo was copied, else the first copied outside photo with a box, else
  none. All in the same one transaction. A vehicle kept by hand (Keep it) gets no boxes; P5 still gives it a picture.
- **P5. `character.photoPicture` (on read, never stored).** `{assetId, url, box: {x, y, w, h}|null, aspect|null,
  picked: boolean} | null`. Null for people and for a vehicle with no outside photo. It uses, in order: `photoPick`
  if it is still an outside reference (`picked: true`); else the first outside reference with a box; else the first
  outside reference (`box: null`). So vehicles saved before this get a picture with no write and no redesign. `url`
  is that reference's presigned url.
- **P6. `draft.photoPicture`.** The same shape, built from the draft's `picture` and photos. Only for kind `car` and
  only when the draft has a `picture` (older drafts: null). `best`, else the first outside photo with a box, else
  null. `picked` is false.
- **P7. Change picture (route).** `PUT …/characters/{characterId}/picture` `{assetId}`, the same prefix and sign-in
  as the other character routes. Fenced on `refsVersion` like the reference routes; it does not bump `version`, so an
  open editor stays valid. Not a vehicle: 400 "Only vehicles have a photo picture." An unknown or inside photo: 400
  "Pick an outside photo." Answers `{character}`. Web: `setVehiclePicture(ws, characterId, assetId)`.
- **P8. Deletes.** Deleting a reference removes its box with it, and clears `photoPick` when it matches, in the same
  fenced write. Deleting the vehicle removes the whole item.
- **P9. The boxes (agent).** Whenever there is at least one outside photo, the schema offers a top-level
  `picture: {best: integer|null, boxes: [{n, x, y, w, h}]}` and the brief asks for it. It is not required and its
  schema is loose (nothing required inside, wide types), because the model client checks every answer against the
  schema and asks again when it does not fit; the code checks every value instead. It is read outside the `study` branch (study is not always
  asked for). One short brief after the photos asks for a loose box around the WHOLE vehicle on each outside photo,
  never cutting it off, and for `best`: the outside photo that shows the whole vehicle best, side or three-quarter
  first. The code clamps to 0 to 1, drops a box for an unknown or inside photo or smaller than 0.12 of the width or
  height, pads 7 % of the box on each side and clamps again. A bad `best` falls back to the first photo whose study
  shows side, front three-quarter or rear three-quarter, then to the first outside photo with a box. `aspect` is the
  shape of the image that was sent; what is sent to the model does not change. A photo whose original carries an
  EXIF orientation other than 1 gets no box (the model saw its pixels unturned, and a half turn or a mirror keeps
  the shape, so P11's check cannot catch it); it shows whole. A bad, missing or malformed picture
  never adds a problem and never causes a repair round: the picture is an optional extra. Cost: about 150 more output
  tokens on the existing call, roughly $0.003 per design.
- **P10. Where the photo shows.** Only here:
  - the Characters card and the Vehicles card: a vehicle with a `photoPicture` shows the photo, else the drawing as
    before;
  - the top of the vehicle page, in a glass card between the header and the editor. Under it, one quiet **Change
    picture**, only with 2 or more outside photos. It unfolds a row of the outside photos (the one in use has a
    shadow ring, never a border; 48 px touch on phones). A tap saves it (P7), with a click sound on the tap and no
    celebration, then folds back; an error shows its message and keeps the row open. The moving drawing stays below;
  - the finished job page (§67 V11): the photo above the moving drawing in the same card, with exactly one drawing.
- **P11. The crop on screen.** A plain image, never a canvas, named "{name}, photo": cropped, an SVG whose `viewBox`
  is the box (it cuts natively, so nothing overflows its frame); whole, an `<img>`. It crops only when the box and
  `aspect` are both there and `aspect` is within 4 % of the photo's real shape (measured when it loads). Otherwise the
  whole photo shows, fitted inside, never cut. This also guards against a sideways phone photo whose stored shape
  disagrees. The shape is measured per photo (its asset id), not per signed url. While a photo waits for its Undo
  on the vehicle page, the picture card leaves it out at once (the next outside photo, whole). On the finished job
  page, once the saved vehicle is read its picture wins, even when it has none. No `object-view-box` (WebKit). On cards the cropped frame is centred in the square.
- **P12. Never anywhere else.** Not in videos (scripts and the engine read only `car` and the cast fields, so the
  photo never reaches them), posts, episode covers, series covers (the cover's fallback never uses `photoPick` or
  `photoPicture`), the series cast, the video cast picker, the chat's cards, the design options or the design job
  card. The shared drawing previews do not change. The paid AI picture (Portrait) and the Picture maker setting stay
  exactly as they are.
- **Tests.** Agent: boxes padded, clamped and mapped to asset ids; an inside-photo box dropped; `best` falls back; a
  malformed picture never repairs; the cast for scripts never carries `photoPick`, `photoPicture` or boxes. API:
  the save maps ids and sets `photoPick` and boxes; an old vehicle's default; the pick route (ok, inside, person,
  unknown, the `refsVersion` fence); a reference delete clears the pick; Make more keeps the draft's picture; a
  vehicle with a photo picture and no portrait gives no series cover from it; portrait and Picture maker untouched.
  Web: the card shows the photo for a vehicle with a picture and the drawing without; people unchanged; the vehicle
  page has the photo and the drawing; Change picture saves and marks the pick; a shape mismatch shows the whole photo;
  the job page keeps one drawing plus the photo; a guard that `photoPicture` is read only in the allowed files;
  `web/test/storiesHttp*.test.ts`, `e2e/stories-characters-sounds-cars.spec.ts`.
