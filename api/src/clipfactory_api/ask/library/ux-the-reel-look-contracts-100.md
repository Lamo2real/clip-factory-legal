## The reel look (CONTRACTS §100)

The owner's redesign (16 Dec 2026): the reel's UI, UX and motion, made the app's own. The edit bay at night: build
from dark, one accent thing at a time, numbers count up, then hold still. The signature is the slate (step dots over
a big mono step number), wherever there are real steps. Tokens are in `web/src/styles/tokens.css` next to the §79
family; the parts in `web/src/components/reel/` and `web/src/styles/reel.css`; spec sheets in
[docs/design/reel](design/reel/README.md). ADR-165 to ADR-167.

### Reel tokens

Values on `:root` (phones); the type sizes grow from 1024 px (see [Typography](#typography)).

| Token | Value | Role |
|---|---|---|
| `--font-num` | `"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, "Fraunces", monospace` | The one mono face: figures, step numbers, counts, timecodes, scores, tags, tab labels and tiny captions only |
| `--num-figures` | `tabular-nums lining-nums` | Every mono use, so a number never changes width |
| `--num-track` | `-0.02em` | Every mono use without a tracking of its own: a figure, tag or caption reads as one word (§105) |
| `--cta-flat` | `var(--vermilion-deep)` | The one main button's flat fill once a screen moves (white on it 5.68:1); `--cta` keeps its gradient until then |
| `--cta-flat-hover` | `#d2301f` | Its hover; pressed stays `--cta-pressed` |
| `--stage` | `#070a09` | The near-black desk under the glass |
| `--stage-floor` | `radial-gradient(120% 60% at 50% 110%, rgb(15 55 43 / 0.85), transparent 70%)` | The still green floor light, for the lens to bend |
| `--stage-lamp` | `radial-gradient(38% 28% at 0% 0%, rgb(232 57 43 / 0.1), transparent 100%)` | The one still record light, top left |
| `--dot-off` | `rgb(var(--bone-rgb) / 0.55)` | A step not reached: a fill, never a ring (3:1 over white, measured) |
| `--dot-done` | `var(--bone)` | A step done |
| `--dot-now` | `var(--vermilion)` | The current step |
| `--cell-off` | `rgb(var(--bone-rgb) / 0.08)` | An empty grid cell (a fill, not an outline) |
| `--cell-on` | `rgb(var(--bone-rgb) / 0.62)` | A filled cell |
| `--bar-off` | `rgb(var(--bone-rgb) / 0.55)` | A neutral beat bar (3:1 over white, measured) |
| `--accent-plate` | `rgb(42 14 8 / 0.92)` | Under the accent tag and the stamp (`--vermilion-light` on it 6.32:1 over white) |
| `--accent-glow` | `0 0 18px rgb(var(--vermilion-rgb) / 0.35)` | The only glow: fixed size, on a pseudo-element, only its opacity moves |
| `--g1` | `4px` | The 4 px grid for everything new (`--g2` 8 … `--g16` 64) |
| `--g2` | `8px` | A caption under its title |
| `--g3` | `12px` | |
| `--g4` | `16px` | A title under its icon tile (phone) |
| `--g5` | `20px` | A tile under the slate number (phone) |
| `--g6` | `24px` | |
| `--g8` | `32px` | |
| `--g10` | `40px` | The dots to the slate number (computer) |
| `--g12` | `48px` | |
| `--g16` | `64px` | |
| `--stagger-list` | `60ms` | Build-in lists |
| `--stagger-hero` | `120ms` | Up to 4 hero items |
| `--stagger-bar` | `30ms` | Beat bars |
| `--cell-step` | `10ms` | Fill grid, per cell |
| `--ease-count` | `cubic-bezier(0.25, 1, 0.5, 1)` | The counter's curve (ease-out quart) |
| `--t-count` | `750ms` | A first count-up (and `Roll`'s 750) |

Radii: no new token (the radius test allows only the R codes). The 28 tile's 8 is `calc(var(--r8) - var(--s7))`,
the 96 tile's 20 `calc(var(--r5) - var(--s6))`, a cell and a bar top 2 px.

### The reel parts

Each part in the "extend" form: the problem, its anatomy and sizes, its states, its motion, its accessibility and
where it goes. Calm motion (both switches) shows every part's end state at once.

**StepDots** (`StepDots.tsx`). *Problem:* steps were a gauge, a "0/5" pill or nothing. *Anatomy:* 3 to 11 dots in
one row, 8 px (10 on computers, 6 in a chip), 6 px apart (8 on computers, 4 in a chip). *States:* done `--dot-done`,
now `--dot-now`, not reached `--dot-off`, failed `--vermilion-deep` with a notch (always with the error line and its
fix). *Motion:* only the dot that becomes current, 140 ms. *Accessibility:* `role="img"`, "Step 3 of 5: Cut"; the mono
`03/05` or the step name is always beside it. *Used on:* the slate, the setup chip, job rows.

**SlateHeader** (`SlateHeader.tsx`), the signature. *Anatomy:* dots, 36 / 40, the number `03` in `--fs-slate` with a
small `/05`, 20 / 24, the icon tile 44 / 56, 16 / 20, the title in `--fs-title`, 8, a mono caption of at most six
words. The compact row: dots and `03/05` (`--fs-meta`) on one line, then the title and one word. Left-aligned;
centred only in a hero or an empty state. *States:* the number is bone; with `accent` (the slate is the screen's one accent
thing, no main button showing) it is vermilion over the stage, still bone over a picture, a window or the user's colours. *Motion:* dots and number at 0, tile +120, title +200, caption +260 ms. *Used on:*
Home's setup card and Working now, Jobs, Clips Funded's Production and Setup.

**CountStat** (`CountStat.tsx`). *Anatomy:* a mono label, 8, the figure (`--fs-figure`, bone, tabular), 8, the change
in words with ▲ (leaf) or ▼ (vermilion-light). No sparkline, icon or bars inside. *Motion:* counts up from 0 the
first time it is seen in a session (750 ms on `--ease-count`, bone 0.45 to 1), then rolls. *Accessibility:* the
figure is `aria-hidden`; a hidden line says "This month: 48 dollars 20". *Used on:* Home, Money, Library, Clips
Funded's Dashboard.

**IconTile** (`IconTile.tsx`). *Anatomy:* 28 (sidebar, radius 8, icon 16), 40 (rows, 12, 20), 44 (phone slate and More
sheet, 12, 22), 56 (computer slate, 12, 26), 96 (Get the app and Review's recap, 20, 40). The row glass, no border, no
shadow; a platform's mark keeps its own colours. *States:* pressed 0.97. *Used on:* platform rows, setup steps, the
nav, the More sheet, Get the app.

**Tag and Caption** (`Tag.tsx`). *Anatomy:* 28 tall, padding 0 10, the pill, mono `--fs-cap`. Neutral: the row glass.
Accent (one per view at most): `--vermilion-light` on `--accent-plate`. Never tappable (a filter is a Glide track).
The caption is mono `--fs-cap`, one line, at most six words.

**Stamp** (`Stamp.tsx`). *Anatomy:* a mono 700 uppercase word (UPLOADED, POSTED, ALL SET, SAVED, COPIED), +0.12em,
`--vermilion-light` on `--accent-plate`, radius 6, turned −8°, no border. *Motion:* from celebrate +200 ms, gone at the
end of `--t-celebrate`. *Rules:* one per view, never over the button that caused it, `aria-hidden`, never a "!".

**BuildIn** (`BuildIn.tsx`). Items rise 12 px and fade in, 200 ms, 60 ms apart, the 9th and later with the 8th. Only
when data arrives after the list is on screen (or a mount marked as the first load); never on a page change, a
re-render with the same keys, a filter or a sort. A recap row arrives all at once.

**FillGrid** (`FillGrid.tsx`). A real count only. One cell per unit up to 120, else 1/120 each; 10 px cells (12 from
768), 4 apart, 6 a row on a phone and 12 from 768; faint fills, the newest cell vermilion. Fills 10 ms a cell, at most
600 ms, 200 ms after its counter. `aria-hidden`: the stat carries the number.

**PickOne** (`PickOne.tsx`). Pick-one (`radiogroup`) or pick-any (`group` of checkboxes). Arrow keys move, Space or
Enter picks. A pick lifts the card to `--selected` and its glow flashes once (140 in, 400 held, 360 out); at rest a
vermilion dot at its top right. Pick-one dims the other covers to 0.6, never their words (bone 0.6 is under AA over
white); pick-any dims nothing.

**BeatBars** (`BeatBars.tsx`). One real series, one accent (dataviz: no legend for one series, a baseline, at most 3
ticks, no gridlines, a hidden table). Bars 6 wide with a 4 gap and 96 tall on phones, 10, 6 and 160 on computers,
top radius 2, `--bar-off`; the beats vermilion. Then the caption ("• 6 moments found") and the timeline with a ring
per cut (a 44 px tap target opening that clip). A tip on hover or tap. *Motion:* the wave 30 ms apart, the caption
140 ms after, the line draws in 600 ms, the first time it is seen in a session.

**IsoSlab** (`IsoSlab.tsx`). Three isometric layers (96 × 56, 10 thick, 30°), 120 wide on phones and 160 on computers,
faces bone 0.10, 0.05, 0.03. Empty: still. Loading: the layers fade in 120 ms apart, the top one turns vermilion and
its light sweeps while loading (a live loop). Done: the done tick draws. `role="img"` with its state in words.

**Navigation class** (`lib/navClass.ts`). `useNavClass()` gives `tabbar`, `rail` or `sidebar` from the size and the
pointer (ADR-167) and re-runs on resize and rotation. The shell writes it to `<html data-nav>` (§100.3).
