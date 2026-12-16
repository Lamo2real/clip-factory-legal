## 102. The clip video follows you down its card (owner request, 2026-12-16)

The owner (16 Dec), on the computer's Review page: "I actually want it to be in the middle of the page every time ...
it should follow me in the middle of the page ... until the end of the text or the box where it's placed. And then
the next ... box is gonna do the same". This replaces the 2026-11-20 rule that the video is never sticky (§12.4, §99's
kept list item 13).

* **V1. Where.** Both two-column card layouts (the card at least 560 px wide: tablets and computers). Phones and any
  single-column card keep the video at the top of the card, under its title, not sticky.
* **V2. What it does.** The clip's column runs the card's whole height. While the card is on screen the clip is held
  on the screen's vertical centre line (`position: sticky`, `top: max(--top-line, 50svh - half the clip's height)`),
  never above the top line. When the card's end reaches the clip it leaves with its card, resting on the card's end,
  never over the next card; the next card's clip then does the same. A card shorter than its clip has no room, so the
  clip sits as it always did.
* **V3. How.** CSS only, no scroll script, so no jank and no layout shift. The document is what scrolls and nothing
  between the card and it clips (no `overflow` other than visible). The clip's column is a size container, so its
  height is known in CSS (its width is the column's, at most the player's max width, times 16/9). `svh` for the
  screen's half, so a sliding toolbar never makes it jump. The clip and its Try again line ride together
  (`.review-card__stick`). Playing, pausing and the captions are untouched (the same `<video>` element).
* **Tests.** `web/e2e/review-audit.spec.ts` at 1000x650, 1440x900 and 1700x1000: at the card's top, middle and near its
  end the clip's centre is within 2 px of the screen's and inside its card; at the handover it rests on the card's end,
  above the centre and above the next card; then the next card's clip is on the centre line. At 390x844 it is not
  sticky.
