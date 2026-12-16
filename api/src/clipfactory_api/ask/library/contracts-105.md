## 105. Numbers read tight, no gaps between digits (owner request, 2026-12-16)

The owner (16 Dec), on the computer's Library page: "There's too much space in between every single number ... It's
too much space in between every single character. Even the likes at the top, you can see 2.8K likes, and it's too
much space. You need to make it better and it's more compact."

The cause: every digit of a rolling number (`<Roll>`, `web/src/styles/roll.css`) sat in a box of a fixed width in em,
0.74 em (Fraunces's widest digit at weight 900) or 0.67 em (Fugaz One's), wider than the digits of the face in use:
JetBrains Mono's are 0.6 em, so a mono count or score got a gap after every digit. And the Library's per-app rows
(`.post__metrics span`) gave every span inside a number a flex gap too, so "1.3K" read "1 . 3 K" and "78" read "7 8".

* **N1. One box, the face's own digit.** Each digit's box is exactly `1ch`: the face's "0" at the weight in use. In a
  face with tabular figures (JetBrains Mono, Inter) that is every digit's own width, so the box adds no room. In
  Fugaz One and Fraunces (no tabular figures) "0" is the widest digit at every weight (measured 300 to 900), so it is
  the tightest box that still holds any digit. No fixed em digit width anywhere (`--digit-w` is gone).
* **N2. Never box what is not a digit.** "." "," ":" (`.ds`) and letters ("K", "M", "$", "+") keep their own width.
  In the mono face, where they fill a whole digit's cell, the separators give back 0.17 em each side, so "1.3K" reads
  as one word. In every other face they are untouched.
* **N3. Tracking.** Figures are set natural or a hair tight: `--num-track` and `--st-num-track` are `-0.02em` on every
  mono use that has no tracking of its own (tags "0:24", "Posted", counts "30", captions, the slate). Never above 0 on
  a figure. The stamp's uppercase word keeps its own wide tracking (a celebration, not a figure).
* **N4. Still never jumps.** The boxes are the same width at rest and while rolling, and a number keeps its width when
  a digit changes; the roll, its pop and the count-up's ghosts are unchanged. Both apps (Clips Funded's mono figures
  take `--st-num-track`; it has no rolling numbers).
* **N5. Every `<Roll>` is mono.** `.roll` sets `--font-num` itself (Library rows `.post__metrics`, Home's goal line
  "812 / 1,000 subscribers", every other number), so no number can sit in Fraunces or Fugaz One, whose "0" box is
  wider than their other digits. Only the Inter chips (`.badge`, `.sidebar__count`, `.apple__count`,
  `.help-panel__count`) keep their own face.
* **Tests.** `web/test/roll.test.tsx`: separators and letters are never boxed, the box is `1ch`, `.roll` is mono, no `--digit-w` and
  no descendant span rule inside `.post__metrics`. Before and after pictures (Chromium and WebKit, 1440x900 and
  402x874) of Library, Home, Review, Money and the Clips Funded dashboard.
