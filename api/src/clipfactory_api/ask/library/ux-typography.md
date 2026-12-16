## Typography

Sizes are the tokens in `web/src/styles/tokens.css`; refer to them by name, never by a copied number.

Clip Factory uses Clips Funded's pair, role for role (the owner, 29 Nov 2026: "the exact same font on the exact same
places"; [CONTRACTS §59](CONTRACTS.md#59-one-type-pair-clip-factory-uses-clips-fundeds-fonts-owner-request-2026-11-29),
ADR-116): **Fugaz One** for large text, **Fraunces** for the smaller text. Both are roman only (no italic): an
emphasised word in a heading (`<em>`) is set upright. The logo keeps Times.

| Role | Font | Size token | Weight / style |
|---|---|---|---|
| Display (Home hero) | `--font-display`: Fugaz One (Arial Black where it is missing) | `--fs-hero` = `clamp(2.125rem, 1.4rem + 2.6vw, 4.5rem)` (Clips Funded's hero size) | 400 (its one weight), upright, tight leading 0.98 |
| Display (big totals) | `--font-display` | `--fs-display` = `clamp(2.35rem, 1.55rem + 3.6vw, 4.5rem)` | 400, upright |
| H1 (page titles, `.display-2`) | `--font-display` | `--fs-h1` = `clamp(1.95rem, 1.45rem + 2.1vw, 3.1rem)` | 400, upright |
| H2 (section titles, `.display-3`), big numbers, card titles and hooks | `--font-display` | `--fs-h2` = `clamp(1.45rem, 1.2rem + 1vw, 2.05rem)` | 400, upright |
| H3 (subheads, e.g. skill text) | `--font-ui`: Fraunces (Iowan Old Style, Georgia) | `--fs-h3` = `clamp(1.05rem, 1rem + 0.25vw, 1.2rem)` | 700 |
| Body | `--font-ui` | `--fs-body` = 1rem (16 px, never smaller on phones, so iOS does not zoom inputs) | 400, leading 1.5 |
| Small / meta | `--font-ui` | `--fs-small` = 0.875rem | 500–600 |
| Tiny labels (chips, star word) | `--font-ui` | `--fs-xs` = 0.78rem | 600–700 |
| Review hook | `--font-display` | `--fs-hook` = `clamp(1.7rem, 1.35rem + 1.5vw, 2.5rem)` | 400, upright |
| Big numbers (stats, AI cost, a panel's %) | `--font-display` | `--fs-stat` = `clamp(2.4rem, 30cqi, 4.6rem)`, `--fs-stat-wide` = `clamp(2.4rem, 16cqi, 5rem)`, `--fs-number` = `clamp(2rem, 8vw, 2.75rem)` | 400, upright |
| Numbers (stats) | `--font-ui`, `font-variant-numeric: tabular-nums` (Fraunces has no tabular figures, so digits keep their own widths) | per component | 600–750 |
| Rolling numbers (`<Roll>`, `styles/roll.css`, §105; Library `.post__metrics` and Home's goal line included) | always the mono face (Inter in chips): each digit in a box exactly `1ch` wide (the face's "0": every digit in JetBrains Mono and Inter, the widest digit in Fugaz One and Fraunces), never a fixed em width; `.` `,` `:` (`.ds`) and letters (`K`, `M`, `$`) keep their own width, and in the mono face the separators give back 0.17 em a side | as the number | as the number; tracking natural or `--num-track`, never above 0 |
| Logo wordmarks ("Clip *Factory*", "Clips *Funded*"; the mark itself is the drawn cut frame, CONTRACTS §102, no type) | `--font-mark`: Times New Roman, Tinos | per component | 400, italic second word |
| The workspace switch and its Live chip | `--font-shell`: Inter Variable | per component | as §45.38: the same in both apps |
| Mono figures, steps, tags, tab labels, tiny captions (§100.1) | `--font-num`: JetBrains Mono (`@fontsource-variable/jetbrains-mono`), then the system monospaces, with `--num-figures` | per component | 500 labels, 600 figures, 700 the slate number and stamp |
| Tab and rail labels (mono) | `--font-num` | `--fs-tab` = `var(--fs-xs)` (the floor) | 500 |
| Captions, tags, counts, timecodes (mono) | `--font-num` | `--fs-cap` = `var(--fs-xs)` (the floor) | 500 |
| Figures inside rows, `03/05` in rows (mono) | `--font-num` | `--fs-meta` = `var(--fs-small)` (14 px) | 500 |
| Card and sheet titles (the reel scale) | `--font-ui` | `--fs-title` = `1.375rem` (22 px phones, 24 from 1024) | 600 |
| Page titles (the reel scale) | `--font-display` | `--fs-page` = `2rem` (32 px phones, 40 from 1024) | 400 |
| A count stat's figure (mono) | `--font-num` | `--fs-figure` = `3rem` (48 px phones, 56 from 1024) | 600, tracking −0.02em |
| The slate number (mono) | `--font-num` | `--fs-slate` = `2.5rem` (40 px phones, 56 from 1024) | 700, tracking −0.02em |
| One hero figure per app (mono) | `--font-num` | `--fs-hero-figure` = `4.5rem` (72 px phones, 96 from 1024) | 700 |

No stylesheet writes a literal font size: every size is one of the tokens above, a size in `em` relative to its
parent, or `1rem` on an input (so iOS never zooms it). `web/test/typeTokens.test.ts` checks it in `screens.css`,
`settings.css`, `setup.css`, `help.css`, `ask.css` and `bank.css`, and keeps weights on the scale (no 800, no 550).
Nothing is set smaller than `--fs-xs`, badges and stickers included (the tab bar and sidebar counts, the sound
**Pick** sticker, the "Like clips that did well" meta line). `web/test/styleFloors.test.ts` fails on any smaller
`font-size`.

The vermilion **swash**: a hand-drawn SVG underline under one or two words of a display headline ("Make it
*viral*"), upright like the rest of the heading. Used once per screen at most.

Every font is bundled with the app, never loaded from Google Fonts. Fugaz One and Fraunces are self-hosted from
`web/public/fonts/stories/` (OFL, their licences beside them), declared once in `web/src/styles/fonts.css`, which
`web/src/main.tsx` imports into the main stylesheet for both apps; `index.html` preloads the Latin Fraunces and Fugaz
One files and the service worker precaches them. `web/src/main.tsx` also imports Inter Variable
(`@fontsource-variable/inter`, the workspace switch only) and Tinos 400 and 400 italic (`@fontsource/tinos`, the
logo). Tinos is the metric-compatible twin of Times New Roman, used where Times New Roman is missing (Android, Linux).
The public pages (`about.html`, `legal/*.html`) use the same stacks and the same font files from `/fonts/stories/`, so
the offline cache holds one copy (see [CONTRACTS.md §17.3](CONTRACTS.md)).

Relative times use one style everywhere (`relative()` in `web/src/lib/format.ts`; the clip page's `ago()` uses it):
"just now", "3 min ago", "2 h ago", "yesterday", "4 days ago", and ahead "in 5 min", "tomorrow", "in 2 days". Durations
read "6 h 10 min". Neither ever says "60 min" or "24 h".
