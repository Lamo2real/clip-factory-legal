# Safe layout (CONTRACTS §112, ADR-179)

Hard-coded for every clip and every model call. Numbers are fractions of the frame height.

* **Eyes** on a line a third down (`eyesLine` 0.34, tolerance 0.03), the head never inside the top 10% (`headroomMin`).
* **No words, logos or stickers** in the top 10%, bottom 25 to 30% or right 15%. One clip goes to every platform, so the
  strictest platform wins each side: SAFE = (60, 192, 918, 1344).
* **Captions** just under the chin, above the chest, centred: a one-line caption is centred on 55% (`captionCenter`),
  last line on y = 1106, a second line grows up. A low face pushes them down (chin + `captionGap`), never past the safe box.

**One source.** `config/platforms.json` `safeZones` (the numbers above, `maxZoom` 1.35, each platform's unsafe `top`,
`bottom`, `right`, `left`), read by `safezone.py`, `render.py`, `overlay.py` and the web's `overlayAreas.ts`.

**Framing.** `detect_layout` also returns `eyes_y` and `head_y` (`FrameLayout.eyes`, `.head`; 0 = no face). With a face the
renderer slides the cover crop (facecam, split) or slides and zooms up to `maxZoom` (whole picture) so the eyes land on
y = 653; the punch-in zooms toward the eyes' row. Eyes already higher stay put. No face: the middle crop, as before.

**Placement.** The hook still hangs from y = 212. CAP_BOTTOM is 1106 (was 1380); the take stands under the captions (bottom
1268). Split screen keeps its seam. Review overlays are pulled inside the safe box.

**The check.** Before encoding, `audit_layout` checks the planned caption box (inside the safe box, else pulled in; clear
of the chin), the eye row and the headroom, saves `extra.safeZone` and logs `render.layout_off` for what it cannot nudge.

**The AI is told, always.** `safezone.rule_text()` goes after the owner's skills in every model call, and the built-in skill's
section 7 says the same. Clips Funded is untouched.
