## 107. Tab changes 4 to 5 times faster (owner request, 2026-12-17)

The owner: "make the app way faster. When switching between tabs, it's too slow, it's loading too slow. I need to make
it at least 4 to 5 times faster." Measured with `web/scripts/measure-tabs.mjs` (Clip Factory) and
`web/scripts/measure-tabs-stories.mjs` (Clips Funded) on the mock build, a computer and a phone at 4 times slower CPU,
from the tap: *content* is the new page's own words on screen, *settled* is the page still (no animation, no glass
work, no new parts). Nothing the owner asked for went: the see-through glass, the sliding highlights, the
celebrations, the click sounds, the sticky Review video, the slide between the two apps and the shell's two-frame wait
before a page is drawn (§103.1 P9, ADR-172) all stay.

* **S1. The glass watchers stop waking each other.** Clip Factory's mirror (a GPU copy behind the panes) and its
  liquid lens shared one class (`lg-on`; Clips Funded's `is-liquid`): the mirror took the class off the panes over its
  budget, the lens put it back, every frame, so a page was never still (settled 12 s, the measure's cap, on Review,
  Library, Money and Home on a phone). Now the mirror takes off only a class it put on itself, each watcher ignores the
  other's class (`quiet`) and its own lens parts, Clip Factory's watchers ignore changes inside Clips Funded's page
  (`othersPage`), and both read every box first and write after (one layout per pass). The mirror redraws once an
  entrance has ended instead of following it frame by frame. `lg-on` keeps its meaning, so the glass looks the same.
* **S2. Entrances once per visit.** A page's cards lift in on its first visit this session, faster (180 ms each,
  30 ms apart, the last starting by 80 ms: `--page-lift`, `--page-stagger`, `--page-stagger-max`); back on a page
  already seen this visit, its cards, charts, bars, covers and drawings are at rest from the first frame
  (`lib/pageSeen.ts`, the page's `<main data-page-again>`). A cover picture seen once shows at once after. Return
  visits get no fade instead: §20.16 keeps a page and its glass at full strength from its first frame, and a fade on
  a wrapper would stop the glass (§61 M9). **Conflict, kept and reported:** §61 M10 says lists lift "on first arrival
  only"; this reads a page's first arrival as its first arrival in this visit (session), not on each tab change.
* **S3. Data from a moment ago is not asked for again.** `useLoad` takes an answer under 30 s old as it is (no reload
  on the way back), an equal answer (the signed links' signatures aside) changes nothing on screen, and a screen
  redraws for `loading` only if it shows it. Any write (an API call that is not a read), a live signal and sign-out
  forget the freshness at once, so a change the owner makes is never hidden. Under browser automation (the e2e tests)
  the window is off unless the page sets `window.__cfFresh` (the measuring scripts do), so specs that change the fake
  API behind the app's back keep working. The saved-answer flush (`keep.ts`) waits for an idle moment. A card's own small reads (the
  alike clips row, Library's Content Rewards posts, one read per campaign) keep the same window (`peekLoaded`).
* **S4. Data on the way.** A hover, focus or press on a tab link starts that tab's reads (`warmIntent`, once per tab
  per 15 s); Home's warm list includes the viral row.
* **S5. Frames kept free.** The help button's dodge looks once a change has been quiet for 120 ms, not on every frame
  of it; the setup pill writes its width only when it changes; the shell scrolls to the top only when it is not there
  and moves focus to the page after its first paint; the nav class is read on resize, not on each render; the
  sidebar, tab bar, Ask and setup list skip the tap's renders (`memo`).
* **S6. What it gave.** Medians in ms from the tap (before → after):

  | Clip Factory, phone (4x slower CPU), 60 ms API | first visit: content / settled | back on it: content / settled |
  |---|---|---|
  | Jobs | 403 → 207 / 983 → 644 | 280 → 162 / 871 → 612 |
  | Review | 269 → 154 / 12026 → 1362 | 212 → 127 / 12006 → 830 |
  | Library | 591 → 144 / 12030 → 1411 | 438 → 124 / 12027 → 895 |
  | Money | 672 → 141 / 12021 → 1133 | 823 → 128 / 12043 → 744 |
  | Settings | 436 → 131 / 919 → 615 | 537 → 128 / 1034 → 614 |
  | Home | 308 → 166 / 12030 → 462 | 374 → 161 / 12018 → 480 |

  On a computer content was 50 to 77 and is 50 to 56; settled fell most on Home (909 → 282) and Jobs (708 → 283). In
  WebKit on a phone content fell 1.5 to 3.6 times (Money 348 → 101, Library 176 → 65). Clips Funded on a phone: ready
  134 → 97 (first) and 131 → 94 (back); settled on a page seen before 860 → 361, Home 717 → 261; on a computer and in
  WebKit its pages were ready in 46 to 48 ms before and after, and settled back on a page 664 → 349 and 781 → 414.

* **S7. What it does not reach, and why.** On a computer a tab's content already showed in about 50 to 80 ms (the
  two-frame wait plus one frame): a 4 times cut would need it under the wait itself, which stays. Clips Funded's tabs
  showed in about 110 to 170 ms on a phone, of which the tap, the two-frame wait and the page's own first draw are
  most. What is left after *content* is the owner's own motion (the highlight's slide, the lifts, the draw-ins), which
  stays. Costs that would help the real cloud round trip and are not switched on (the owner's money, §107 only
  reports them): provisioned concurrency for the two API Lambdas, about $20 to $25 a month.

### 107.x Review follow-ups (2026-12-17)

- A read that started before a change (`staleAll`) and lands after it is shown but never marked fresh (a write counter
  noted when the call starts: `loadMark`). The same for a card's own small reads, which also drop an answer landing
  after sign-out.
- "Back on a page" (`pageReturning`, `<main data-page-again>`) holds only for the page's first 400 ms, so a
  celebration's tick, a lift on a live arrival or a new step dot moves as ever later on the same page.
- Clips Funded's slots (`st-*`) have a 5 s window, not 30 s: it has no live news.
- A pointer passing over a tab link loads its code only; its first calls start on a press, a touch or the keyboard.
- Known and kept: when a page's data is already there on its first render (kept on the device, or loaded ahead), its
  cards do not lift. That is the cost of a tab change showing at once; the lift still plays when data arrives late.
