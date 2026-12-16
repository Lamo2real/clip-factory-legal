## 101. The phone shell: no band, an icon-only tab bar, a small More menu, even Money rows (owner request, 2026-12-16)

The owner sent two iPhone 17 screenshots of Money and said: "the text is just everywhere, and there's no structure to
it ... the jobs settings, they're just too large of a pop-up ... the navigation bar is just corrupt as well ... it
hovers over part of the text but not all of it. I want you to remove the text on the navigation bar completely." This
wins over §100.3 N1 to N3 and N7 (ADR-168). Clip Factory's shell only; Clips Funded's own tab bar and More sheet follow
in a later change.

* **P1. No band across the top.** The body's ground is the backdrop's top row as it is drawn (`#154A3D`, its field
  with the teal glow), not the field's darker base (`#0f3d31`): iPhone Safari (iOS 26) tints the strip behind its
  clock from the page's ground, so the darker green read as a solid band. `theme-color` and the manifest's
  `theme_color` and `background_color` are the same colour. With Clips Funded on screen on a touch device the ground
  is its stage colour (`#1c130e`). The installed app stays `black-translucent`, edge to edge (§11.1); a Home Screen
  app added before 24 Nov keeps iOS's old opaque bar until it is removed and added again (the one-time hint stays).
* **P2. Tab bar, icons only.** A glass pill 56 tall, 8 px off the bottom at least (`max(8px, inset − 10px)`), five
  tabs (Home, Review, Library, Money, More), each a 24 px icon centred in a round 48 × 48 hit area, no visible word;
  each keeps its name as its `aria-label` (Review's says how many clips wait). The chosen tab's Glide lens is that
  same 48 px circle, 4 px inside the bar all round, with a 4 px accent dot inside it under the icon. Review's count is
  a small badge (18 tall, Inter, `--fs-xs`) on the icon's top right corner, inside the tab's circle. The bar carries
  one more even grey under its smoke so words scrolling under it never read through. Ask's circle beside it is the
  bar's height (56) and shows the AskMark alone on a phone (its word stays on tablets and computers).
* **P3. Money rows.** Every place in All your money is the same row: the 36 px mark with the name centred on it, the
  status as one short grey line under the name, then one fold (How, Where to look, Where it's from) and at most one
  button, all on the words' left edge; the same card, padding (12) and gaps (4, 12) in every row. The quiet
  borderless variant for places that report nothing is gone. On a phone the rows no longer keep a 64 px column for
  Ask (it sits beside the tab bar now); touch tablets keep theirs.
* **P4. Page room.** On a phone the page's bottom room is the bar, its float and 32 px (`--tab-bar-h` +
  `--tab-bar-bottom` + 32), plus the update bar while it shows; Money's dock keeps its own room. The last item of
  every page scrolls clear of the bar.
* **P5. Money words.** The header line reads "What your clips earned." The list of what the total leaves out sits in
  a fold, "Not counted", under the total; "Nothing to add up yet." is one line at body size.
* **P7. More.** A small glass menu standing 8 px above the tab bar, its right edge on the bar's, sized to its tiles
  (Jobs with "N working", Settings, Get the app while not installed): 88 px tiles in one row, all the same height,
  icons on one line. Chosen over a compact bottom sheet: it is a third of the size, stays next to the thumb that
  opened it and needs no grab handle. Nearly solid (the page never reads through), over a light scrim that takes the
  closing tap. Still a real dialog named More: focus goes in, Tab stays inside, Escape or a choice closes it, focus
  goes back to More.
* **P8. One column edge.** Inside a card every line starts on the card's left edge: Library's learnings lose their
  quote indent, Money's grey lines inside a card lose their own side padding, and on a phone a job's thumb is 64 px so
  its title and line get the card's width (only the tag row keeps room for the bin).
