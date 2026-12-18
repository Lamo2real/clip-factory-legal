## 112. Safe layout: eyes on the line, words under the face (owner request, 2026-12-18)

The owner sent a short video of a creator explaining how to lay out a 9:16 clip, and asked that the app always do it.
Hard-coded: every clip, every platform, every model call.

**The rule (measured from the video, as fractions of the frame height).**
* **Eyes** on a line about a third down: `eyesLine` 0.34, tolerance 0.03. Clear headroom above the head (`headroomMin`
  0.10: the head never starts inside the top 10%).
* **No words, logos or stickers** in the parts the apps cover: top 10%, bottom 25 to 30%, right 15%. One clip goes to every
  platform, so on each side the strictest platform wins: SAFE = (60, 192, 918, 1344) at 1080 x 1920.
* **Captions in the middle**, just under the chin, above the chest, centred: a one-line caption is centred on 55%
  (`captionCenter`), so the last line ends on y = 1106 and a second line grows up. A low face pushes them down as far as
  the safe box allows (chin + `captionGap` 0.02 of the height).

**One source of numbers.** `config/platforms.json` `safeZones`: `eyesLine`, `eyesTolerance`, `headroomMin`, `maxZoom`
(1.35), `captionCenter`, `captionGap`, and per platform (`tiktok`, `youtube`, `instagram`, `facebook`, `x`) the unsafe
`top`, `bottom`, `right`, `left` fractions. `agent/.../safezone.py` reads it (`CF_CONFIG_DIR`, else the repo's
`config/`, else the same numbers built in; a test keeps the two equal) and does the arithmetic. `render.py` (SAFE,
CAP_BOTTOM, TAKE_BOTTOM), `overlay.py` and the web's `overlayAreas.ts` use it; a web test reads the config.

**Face-aware framing.** `detect_layout` also returns `eyes_y` and `head_y` (rows of the main speaker's eyes and the
top of the head; 0 when there is no face), kept as `FrameLayout.eyes` and `.head` (fractions; `done.json`
`frameLayout.eyes`/`head` only when seen). With a face the renderer slides the cover crop (facecam, split screen) or
slides and zooms up to `maxZoom` (the whole-picture layout) so the eyes land on `EYES_Y` = 653; the punch-in zooms toward
the eyes' own row so they stay there. Eyes already higher than the line stay put (moving them down needs an empty
edge). With no face the crop is the middle, exactly as before.

**Placement.** The hook still hangs from y = 212 (inside the safe box). Captions: CAP_BOTTOM 1106 (was 1380); a
reference video's "middle" is now the same place. The take stands under the captions (bottom edge CAP_BOTTOM + 12 + 150
= 1268; it used to stand above them, where the face is now). Split screen keeps its captions on the seam. Review overlays
(logos, text) are pulled inside the safe box wherever the owner puts them (`overlay.py`).

**The check.** Before it encodes, `render_clip` runs `audit_layout` on the numbers it is about to use: caption box
inside the safe box (else pulled back in), caption clear of the chin, eyes within tolerance of the line, headroom kept. The
result is saved in the clip's `extra.safeZone` (`ok`, `eyesY`, `chinY`, `captionBottom`, `zoom`, `problems`) and a failure
that cannot be nudged is logged as `render.layout_off`. It checks the planned geometry, not pixels; the test suite
measures real renders (eye row, caption rows) instead.

**The AI is told, always.** `safezone.rule_text()` (built from the same numbers) is added after the owner's skills to
every model call (`with_section`, name `safe_layout`), whatever the owner's own skills say; the built-in skill's section 7
and checklist say the same.

**Not touched.** Clips Funded (`stories/`) has no caption renderer shared with this one. The hook text keeps its place at
the top of the 400 px band (it stays in the headroom band, off the face); a campaign clip's mark row and hook keep theirs.
