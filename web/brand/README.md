# The logo: the cut frame

One 9:16 crop frame in one stroke, cut open on the right, its top-right corner lifted out as the record light, so the
frame reads as a C (docs/CONTRACTS.md §102, ADR-170). `construction.png` is the drawing: a 1024 canvas, grid unit 12,
stroke 96, the frame 324 x 576, the light 96 x 96 set 36 clear of the top arm, the mark 36 right of centre.

- `clip-factory/`: the masters. `mark.svg` (dark grounds), `mark-on-light.svg`, `mark-mono-dark.svg`,
  `mark-mono-light.svg`, `tile.svg` (small tiles), `icon-app.svg` (rounded app icon), `icon-touch.svg` (full bleed,
  iPhone and the platforms' 1024 icon), `icon-maskable.svg` (Android safe zone), `icon-macos.svg` (Apple's icon grid,
  the desktop app), `favicon-16.svg` and `favicon-32.svg` (drawn on whole pixels). `icon-macos-1024.png` is rendered.
- `clips-funded/`: the same set in Clips Funded's colours with an "F" (its second bar in the middle). Not used: Clips
  Funded shows Clip Factory's mark in its own colours (the owner, 22 Nov), until the owner chooses otherwise.

After changing a master: `npm run icons` in `web/` (writes `public/icons/*`, `public/favicon.*`,
`public/brand/clip-factory-1024.png` and `icon-macos-1024.png`). The desktop icons in `desktop/src-tauri/icons` are
committed; `desktop/scripts/make-icons.sh` remakes them from `icon-macos-1024.png`, without the hinted 16 and 32 px.
In the app the mark is `web/src/components/ClipMark.tsx` (the same two paths), coloured by its tile.
