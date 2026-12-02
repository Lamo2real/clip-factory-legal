## 64. Library: Most recent first, and the upload date's age colour (owner request, 2026-12-02)

ADR-125. The owner, pointing at the Library's Sort by menu: add **Most recent** (newest upload first) and make it the
default; on each card, the upload date turns orange, brightest on the newest upload, fading step by step to off-white
on older ones. Wins over §50 S1's default. Keeps every §50 choice, its motion and its look.

- **R1. Most recent.** A fifth choice, first in the list: **Most recent**, newest upload first (`decidedAt`, the date
  the card shows; a clip without one counts from `createdAt`); ties keep the list's order. It is the default: the plain
  address `/library` (and `?sort=` with an unknown word) is Most recent. The others keep theirs (`popular`, `most`,
  `least`). The sort lives in the address, not on the device, so a first visit always lands on Most recent.
- **R2. The date's colour.** On a Library card, the date part of "Moment · uploaded …" (the words after "uploaded")
  is coloured by the upload's age, not its place in the list, so it is right whatever sort or filter is picked: orange
  `rgb(255 192 96)` on the day of upload, one step lighter for each whole day, off-white `rgb(242 238 232)` at 21 days
  and after. An unreadable date is off-white; a future one counts as today. `lib/uploadAge.ts`.
- **R3. Text only, readable.** It is a text colour only, never a fill or a box: the glass stays the one grey smoke
  (§63 G14, ADR-124) and the rest of the card's words stay the light ink. The orange is the most saturated one that
  keeps 4.5:1 on that smoke even over a pure white backdrop (grey 86); every step of the ramp is checked.
- **R4. Most relevant removed (owner, the same day: "in fact, remove most relevant").** The menu is Most recent,
  Most popular, Views: high to low, Views: low to high. An old link or bookmark with `?sort=relevant` opens Most
  recent, with no error. Only the sort choice is gone: no stored data or API field changes.
- Tests: `web/test/librarySort.test.tsx` (the default, the order, the menu's four choices), `web/test/uploadAge.test.ts`
  (the ramp, its clamp and its contrast).
