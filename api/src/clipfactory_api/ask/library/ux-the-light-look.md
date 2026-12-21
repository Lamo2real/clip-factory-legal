## The light look

Clip Factory's look; it wins over older sections.

See CONTRACTS §115 and ADR-181. Where it and an older section disagree (the colour tokens, the liquid glass recipe, the logic of
light, typography, navigation), this one wins. Clips Funded keeps the older sections.

- Page: a static pastel gradient over `#eaecf0` (peach left, periwinkle right, mint and lilac low). No drift, no grain.
- Words: ink `#15161b`, helper grey `#5d5f6b`, accent `#2b55d6`; Inter everywhere; title 28 px (phone) and 36 px
  (computer), section heading 22 px, body 16 px, tab label 12 px.
- Card: white 78 %, 24 px corner, 1 px white hairline, soft blue-grey shadow, no blur. A row inside a card is told apart
  by a 1 px divider.
- Buttons: black pill 50 px (one per card), flat grey pill when off, white outline pill secondary, vermilion only for
  delete and stop. Fields 46 px, fully rounded.
- Parts: `components/kit.tsx` (Card, SectionHeader, ListRow, RowList, RadioList, Chip, TextField, RoundButton,
  SkeletonCards) with the existing Button and PageHeader.
- Phone bar: floating white pill, 64 px, five labelled cells, the chosen one a sliding white pill; Ask is a round button
  in the brand row. Computers: the same pill in the sidebar.
- Motion: highlight under 16 ms; the page change is a blur-to-sharp of 220 ms (`lib/pageIn.ts`); nothing waits.
