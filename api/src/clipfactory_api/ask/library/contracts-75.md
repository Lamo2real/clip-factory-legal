## 75. Split screen: the clip on top, the owner's game video below (owner request, 2026-12-13)

The owner's request: a clickable option, off unless ticked, for the viral format where a stream or podcast clip plays
on one half and someone plays Subway Surfers (or Minecraft parkour, or another game) on the other. Once ticked, the
owner must say what kind of game video it is and attach the video themselves. "Understand the video first, the
format of the video. That's exactly what I would want."

**The example's format** (the owner's example video, read locally with ffprobe and ffmpeg only, never uploaded or
committed): 720 × 1280, 29.97 fps, 13.1 s, AV1 with Opus stereo sound.
- **Layout.** The real clip (two men talking at a podcast desk) fills the top half, the game (Subway Surfers, a
  phone recording) the bottom half. The seam is at y = 668…669 of 1280: 52% clip, 48% game. A hard edge: no gap, no
  border, no blurred fill. The clip half has no band above it.
- **Cropping.** Both halves are scaled to fill their own box and cut to the middle: the 16:9 podcast frame loses its
  sides, the game is zoomed in a little and centred. The clip switches between the two speakers' cameras; the game
  plays on, uncut.
- **Captions.** One to three words at a time, centred, white, a heavy condensed italic face with a black outline and
  no box. They stand right on the seam: the bottom of the words touches the game's top edge. None in the game half,
  no hook text.
- **Sound.** Only the clip's speech. Between words the level falls under -38 dB, so the game is silent.
- **The game's timing.** It runs through the whole clip without a cut or a restart: one stretch taken from a longer
  recording.

**What Clip Factory does** (the owner's own caption style stays; only the place of each part follows the example):
- **S1. The option.** Home's new job card has a **Split screen** switch, off by default, on the normal way only. It
  is one wide pill (its words and its switch) standing on the "How many clips" line, so the card is no taller while it
  is off: the card's light (ADR-87) and the Ask launcher's dodge are measured on that height, and a small switch near
  the launcher would make it step aside on a phone.
  It is hidden on the Content Rewards way: a campaign clip keeps its own layout and mark row (§38.13). Ticked, it asks
  **Which game?** (a sliding pick-one: Subway Surfers, Minecraft (the parkour videos), Other; nothing picked at first; Other asks
  for the game's name, at most 40 characters) and **Add your game video** (drop or tap; video files only). The video
  goes up at once, like the job's own video (`POST /v1/uploads`, under `uploads/{userId}/`, the 14-day lifecycle,
  up to 5 GB). Make clips waits until both are done and says what is missing in one line. Unticked, the card and the
  job are exactly what they were.
- **S2. The API.** `POST /v1/jobs` takes `splitScreen: {game, gameName?, key, filename}`. `game` is `subway_surfers`,
  `minecraft_parkour` or `other`. `gameName` is needed with `other` only (spaces squeezed, 1 to 40 characters) and
  dropped otherwise. `key` must be the caller's own upload and be there. The job keeps the map as given (a new public
  field; `null` or absent is not ticked). The refusals are 400s, word for word in the mock API too:
  - "Pick which game it is."
  - "Type the game's name."
  - "Add your game video."
  - "That video does not belong to you."
  - "We could not find your game video. Add it again."
  - "Split screen is not for campaign clips."
- **S3. The render** (`render.split_parts`, 1080 × 1920):
  - The clip fills y = 0…1000 (`SPLIT_TOP`), cut to the middle. When the frame has a facecam the top shows the
    facecam, so the talking face is what fills it, as in the example. The punch-in on the face still plays.
  - The game fills y = 1000…1920, cut to the middle, at 30 fps, with a hard edge.
  - The game's sound is never used. Each clip's game starts at a fixed-random point (from the job id and the clip's
    number, so a re-cut shows the same stretch) that leaves the whole clip after it. A game shorter than the clip
    loops from its start.
  - The captions stand on the seam (`CAP_SPLIT` = 988), in the owner's caption style (§57 when a reference video
    sets one).
  - The hook stays where it always is, at the top of the safe area.
  - "Your take" (§53) moves to the game half, standing on y = 1380, so it never covers the face.
  - Pauses, the tease, loudness, the cover and the checklist are as before.
- **S4. The agent.** The first clip cut downloads and reads the game video once per run. Clips cut side by side wait
  for that one download. A video that is gone (its 14 days ran out before a Try again) fails the job with "Your game
  video is gone. Start new clips and add it again.". One ffmpeg can't play fails it with "Clip Factory couldn't play
  your game video. Start new clips with another video.". Clips are never quietly made without the split the owner
  asked for. A campaign job or campaign copy ignores the field.
- **S5. The clip.** A clip cut this way carries `splitScreen: true` (a new public field). `layout` keeps its meaning
  (what the clip's own half shows: `facecam_top` or `blur_fill`), so nothing that reads it changes.
- **S6. Stored shapes** only gain fields: `job.splitScreen`, `clip.splitScreen`, and `split` in `render/NN/done.json`.
  No table, index, bucket or infrastructure change.
- **Not in this section** (later, if the owner asks): choosing split screen again on a clip already in Review, a
  saved game video kept for every job, and campaign clips in split screen.
- Tests: `api/tests/test_split_screen.py` (the field and every refusal); `agent/tests/test_split_screen.py` (the
  measured split, the filter graph, the captions on the seam, the start point, and a real ffmpeg render whose top is
  the clip and whose bottom is a looped game). The web has `web/test/splitScreen.test.ts` and one e2e spec for tick,
  pick and attach. See [ADR-140](DECISIONS.md#adr-140-split-screen-stacks-the-clip-over-the-owners-own-game-video).
