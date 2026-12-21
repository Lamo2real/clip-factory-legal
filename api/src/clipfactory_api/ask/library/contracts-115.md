## 115. Light look (owner request, 2026-12-18)

One light look for all of Clip Factory.

The owner sent a 7-second recording of another app and said: "I want the app to behave exactly like this. The speed, the
UI should be exactly like this, and or at least similar to it. It should be really pleasant to use ... I want that to be
implemented for Clip Factory, the entire app. If you need to rewrite everything, that's fine by me. I want this to be
fast." Clip Factory only: Clips Funded is not changed. His newest words win over older looks, so this replaces
Graphite (§111) and the icons-only phone bar (§103). Every page, button and flow stays: only the look, the layout polish
and the speed change.

**115.1 The page.** Light. A static pastel gradient, never drifting: a peach glow at the left edge (12 to 35 % of the
height), a periwinkle glow at the right (12 to 30 %), faint mint at the lower left and lilac along the bottom, over
`#eaecf0`. The phone's status strip, `theme-color`, the manifest and the body behind the page are that one colour, so no
band lies across the top (this keeps the existing rule; the recording's slightly lighter strip behind the brand row is
not drawn). Source: `web/src/styles/light.css`.

**115.2 Words.** Ink `#15161b`; helper grey `#5d5f6b` (6:1 on every card and on the page); accent blue `#2b55d6`.
Inter in both type roles (page title 28 px on a phone and 36 px on a computer, weight 450, section heading 22 px,
weight 500, body and helper 16 px at a 1.47 line height, tab label 12 px). Numbers use tabular figures. Fugaz One and
Fraunces stay for Clips Funded (this ends §59's "same fonts in both apps" for Clip Factory).

**115.3 Cards.** White at 78 %, 24 px corner, a 1 px white hairline and a very soft shadow
(`0 8px 28px rgb(40 50 90 / .08)`). No lens, no rims, no blur: only the bars the page scrolls under (tab bar, sidebar,
sheets, toasts) keep one `backdrop-filter`. This ends "glass is a magnifier" and the one dark smoke (§63 G14, §60) for
Clip Factory. The lens watchers (`useLiquidGlass`) are off (`LENS_ON`).

**115.4 Controls.** One black pill primary button (50 px, white label, soft black shadow; one per card). Off is a flat
grey pill (`#8b8e92`) with a white label, never a faded black. Secondary is a white outline pill. Vermilion stays for
delete and stop only. Fields are 46 px (48 px for setup keys), fully rounded, white-ish with a 1 px line and a soft blue focus ring. A pick-one
list is one white card with dividers, the chosen row tinted pale blue, a blue ring with a white dot and a small blue
"Default" chip (`RadioList`). The sliding highlight (`<Glide>`) is a white raised pill. Navigation takes 140 ms with no overshoot.
Job progress shows a numbered segment per saved step with a white pill on the running step above the detailed timeline.

**115.5 The brand row and the title row.** A transparent 49 px row: the logo mark (kept, on a near-black tile) and
"Clip Factory", Ask's round button and the workspace switch at the right end (phones). Under it the page title at the
left and the page's one primary button at the right, on one line.

**115.6 Phone tab bar.** A floating white glass pill, 64 px tall, 20 px in from each side, its bottom edge 9 px above the
home indicator's room. Five cells: Home, Review, Library, Money and More (Jobs, Settings, Get the app), each a 18 px
outline icon over a 12 px label. The chosen tab is a white raised pill (51 px tall) that slides, its icon turning blue.
Review keeps its count. Ask moves out of the bar to a round glass button in the brand row, left of the workspace switch
(it scrolls away with the page). Computers: the same white pill highlight in the sidebar.

**115.7 The page change.** The pill starts moving at the tap (under 16 ms). The new page appears in the same frame,
blurred 8 px, at 0.45 opacity and 6 px low, and is sharp about 220 ms later (`cubic-bezier(.2,.7,.2,1)`); the title
sharpens first (180 ms), the body 20 ms behind it. Nothing waits: no spinner, no hold on the old page. Pages whose data
is not there yet show their own cards empty (white, soft, no bars, no shimmer). The per-card lift entrances do not
replay on a page change; celebrations, sheets and toasts keep theirs. Calm motion: an 80 ms fade only.
`web/src/lib/pageIn.ts`.

**115.8 Speed targets.** Tap to highlight under 16 ms; tap to the new page visible under 100 ms on a computer and 200 ms
on a phone at 4x slow-down (`web/scripts/measure-tabs.mjs --cpu 4`). Numbers are in HANDOFF.

**115.9 Kept as they are (conflicts reported to the owner).** Review's video stage stays dark (a player is always dark).
The owner's own picture, colours and window looks still work (dark ink on white cards over them). Clips Funded keeps its
dark glass inside its own pane; the shell's workspace switch and Live chip are now white see-through glass in Clip
Factory's top bar and in the dock (still white or black at an alpha, §45.38).
