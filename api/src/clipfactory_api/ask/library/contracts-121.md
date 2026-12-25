## 121. Calm look (2026-12-21)

Both apps turn light.

The owner sent a second recording and said: "i need you to make clip factory's entire UI like this but include cool yet
suttle animations and elegant effects when clicking some of the most process hitting buttons, same goes for clips
funded". His newest words win: this replaces §115's "Clips Funded is not changed", §115.9's "Clips Funded keeps its dark
glass inside its own pane" and the icons-only phone bar of §106 F2. Every page, button, count and flow stays.

**121.1 Both apps are light.** Clips Funded takes §115's page, cards, words, pill buttons, fields and one-level lists
inside its own pane (its own `--st-*` names). Its phone tabs show a word under each icon again. The workspace switch is
in the same place, size and look in both apps. Its colour choices stay: `look.picked` marks a colour the person chose,
and a stored old default without it draws Light.

**121.2 The press.** Every button and menu row with `data-press` dips a little (0.97) and lets a soft light spread from
the tap (`web/src/lib/press.tsx`, `styles/press.css`). A main button that asks the server shows a thin ring, then a tick
only after the server said yes, or one short nudge when it did not. Where the work moved somewhere else, small cards fly
from the button to that place in the menu, after the celebration has had its beat. Rules: subtle, once per tap, never
looping, never delaying the action, never blocking a second tap, only transform and opacity, none of it under calm
motion (the app's switch or the device's). Click sounds stay on taps only.

**121.3 Review's two buttons.** Upload: the chosen places' marks above it light up one after another, it shows a ring,
then a tick, and the card stays about 0.4 s so the tick is seen (a card that left at the tap, with Undo, is as before).
A failed Upload nudges "Try again" and the page holds the button where it was. Throw away: the next card starts up while
the last blocks of this one still fade.

**121.4 Set up posting.** On computers the floating list starts folded to its slim pill (opening it is remembered,
`cf-setup-todo-collapsed`). No band lies across the top of a scrolled page, on a computer or a phone: only the white
pill floats (this replaces the frosted bar of §17.13 and §11.1 on computers). A page that opens on a card starts below
the pill where the two would meet.

**121.5 Computer layout.** Every page's title starts the same way, 28 px inside the top line, on the cards' left edge,
in one heading style. On a narrow computer (about 1024 px) Home stacks in one column, "Next to check" under the form as a wide
card. The accent blue marks the chosen row, counts, "working", "Best this week" and the picked sound; red is left for
failures and delete. Confetti uses the light colours.

**121.6 Kept (conflicts reported to the owner).** On phones and on the campaign finder the screen's main button stays
pinned over the page (§38.1, §41.1). The phone tab labels are 12 px (§115.2), every other word at least 13 px.

**121.7 This week's view pills (owner request, 2026-12-23).** Each app's mark and number sit in the middle of one pill
with at least 8 px free on both sides. On a phone the pills stand two by two at one width; a pair too wide for the row
wraps, so a number never leaves its pill. The starred clip's ring is the star's blue.
