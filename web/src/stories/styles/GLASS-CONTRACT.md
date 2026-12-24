# Clips Funded · the look contract

Clips Funded is **light**, the same look as Clip Factory (docs/CONTRACTS.md §115, `web/src/styles/light.css`): a still
pastel page, white cards, near-black words, one blue accent, a black main button, Inter. The logo, the "Clips Funded"
wordmark's faces and the mark's colours stay. Players and the generated art stay dark.

## How the light look is written

Every sheet of Stories' own ends with one block that starts at the marker `/*@light-look*/`. It gives the same `--st-*`
names and classes their light values, so screens need no edits. What lies above the marker is the dark "Ember Glass"
it replaced: it still supplies layout and the figures' shapes, and its maths (`look.ts` veils) is still held by the
older tests, which read the sheets without the marked block (`web/test/lightSplit.ts`). The light block is held by
`web/test/storiesLightLook.test.ts`. New light rules go after the marker; never rename a token or a class.

| what | token | value |
|---|---|---|
| page | `--st-base`, `--st-stage-c1` | #eaecf0, with peach left, periwinkle right, mint low left, lilac bottom |
| ink | `--st-text`, `--st-text-strong` | #15161b |
| second lines | `--st-text-soft` | #4b4d58 |
| helper grey (the faintest words allowed) | `--st-text-muted` | #5d5f6b |
| accent: shapes, chosen icons, meters, toggles | `--st-accent` | #2b55d6 |
| main button (white words) | `--st-action` | #15161b |
| chosen row or pill | `--st-cream-hover`, `--st-selected` | pale blue for rows and tabs, white for a sliding highlight |
| meters and dividers | `--st-track` | #dbe0ea, 6 px |
| status words, with an icon or dot | `--st-coral-ink`, `--st-mint-ink`, `--st-sky-ink` | dark red, green, teal |
| radius | `--st-r-surface` / `control` / `inner` / `tiny` / `round` | 24 / 18 / 14 / 10 / 999 |
| type | `--st-font`, `--st-font-display` | Inter; titles weight 450, `-0.02em` |
| focus | `--st-focus-ring` | 2 px white, then 2 px blue |

## The rules for every builder

1. **Only `glass-tokens.css` defines `--st-*` design tokens.** Screens use them and never set them. A one-off value
   stays in its own file with its own prefix.
2. **Nobody renames or removes a contract name** (tokens, classes, components, props, data attributes). Add only.
3. **One level of boxes.** A card on the page; inside it space and thin lines, never a grey box in a white card.
4. **Radius:** `--st-r-*` or the dimension codes, concentric (child = parent's radius minus the gap).
5. **Words:** every word at 4.5:1 on the page and on a card. `--st-accent` is for shapes and chosen icons; white words
   sit on `--st-action`, `--st-accent` or a dark status fill.
6. **The owner's standing rules:** no `cursor` anywhere; hover on every control; no visible borders (a white hairline
   and a soft shadow only); nothing overflows from 320 px; targets 44 px, 48 on phones; no text under 13 px; calm
   motion honoured; never animate `filter`, `backdrop-filter`, size or shadow. Kid-proof: `aria-disabled`, never
   `disabled`.
7. **Motion:** pressable things carry `data-press` (`strong` on a main button); `lib/press.ts` does the rest. The page
   change is `lib/pageIn.ts`, as Clip Factory's; cards do not rise in one by one on a page change.
8. **Hands off** the workspace switch with the Live chip and the logo (the shell's).

## Ownership map

- foundation: web/src/stories/styles/glass-tokens.css (the ONLY place --st-* design tokens are defined),
  web/src/stories/styles/glass.css, web/src/stories/styles/glass-figures.css,
  web/src/stories/styles/fonts.css, the index files web/src/stories/styles/stories.css and
  web/src/stories/styles/studio.css (import order only), web/src/stories/glass/** (new: the shared figure
  components), web/src/stories/look.ts, web/src/stories/settings/LookSection.tsx, the Look parts of
  web/src/stories/prefs.ts, web/public/fonts/stories/**, web/test/storiesStyles.test.ts,
  web/test/storiesGlass.test.tsx, web/src/stories/styles/GLASS-CONTRACT.md
- shell: web/src/stories/styles/st-frame.css, web/src/stories/styles/st-parts.css,
  web/src/stories/styles/st-controls.css, web/src/stories/styles/st-end.css, web/src/stories/StoriesApp.tsx
  (classes and wrappers only: never the switch, the logo, or the background hook the contract put there),
  web/src/stories/ui.tsx
- dashboard: web/src/stories/styles/st-dashboard.css, web/src/stories/screens/Dashboard.tsx
- library: web/src/stories/styles/st-library.css, web/src/stories/screens/Library.tsx
- make: web/src/stories/styles/sd-ideas.css, web/src/stories/styles/sd-characters.css,
  web/src/stories/screens/Ideas.tsx, web/src/stories/screens/Characters.tsx, and inside
  web/src/stories/styles/sd-end.css only the rules whose selectors are Ideas' or Characters' own classes
- produce: web/src/stories/styles/sd-kit.css, web/src/stories/styles/sd-production.css,
  web/src/stories/styles/sd-review.css, web/src/stories/styles/sd-sheet.css, web/src/stories/styles/sd-end.css
  (except the Ideas and Characters rules there), web/src/stories/screens/Production.tsx,
  web/src/stories/screens/Review.tsx, web/src/stories/studio/**
- settings: web/src/stories/styles/settings.css, web/src/stories/styles/st-settings.css,
  web/src/stories/styles/st-settings-video.css, web/src/stories/screens/Settings.tsx (not the Look wiring the
  contract added), web/src/stories/settings/** except LookSection.tsx
- social: web/src/stories/styles/social.css, web/src/stories/styles/st-connections.css,
  web/src/stories/styles/st-social-auth.css, web/src/stories/styles/st-setup.css,
  web/src/stories/screens/Connections.tsx, web/src/stories/screens/Setup.tsx
- chat: web/src/stories/styles/chat.css, web/src/stories/screens/Chat.tsx, web/src/stories/screens/References.tsx,
  web/src/stories/chat/**

Load order (stories.css): glass-tokens.css, glass.css, glass-figures.css, then the screens' files. No font face is in
the index or anywhere in Stories' files: since 29 Nov both apps use the same pair, so the faces are the main
stylesheet's (web/src/styles/fonts.css, imported by main.tsx; docs/CONTRACTS.md §59) and are on the page from the
first paint. A font face that arrived with the chunk the shell prefetches while Clip Factory is on screen would
repaint Clip Factory's words a pixel off (web/scripts/clips-unchanged.sh with Stories on), so none ever does.
Later files win at equal specificity, so a screen can place and size a figure, but must not set a token.

## The data attributes on `.stories-app` (set by `useStoriesBackground`, never by a screen)

| attribute | values | meaning |
|---|---|---|
| `data-look` | `window` · `picture` · `colours` | what is drawn behind the glass: the desktop through the window (See-through in the Mac or Windows app), the owner's picture, or the colours (also See-through in a browser or on a phone, and Picture with no picture yet) |
| `data-strength` | `clear` · `frosted` | See-through's Glass strength (Frosted: a 0.30 frost, then the panels in the light's order, 0.90 / 0.82 / 0.76 / 0.72) |
| `data-glass` | `liquid` · `simple` · `solid` | how glass is drawn on this device: real liquid glass (Chromium on a capable device), CSS glass, a light frost and the lit bevel (WebKit, low power), or solid (reduced transparency) |

Inline custom properties it sets: `--st-veil-page`, `--st-stage-c1`, `--st-stage-c2-rgb` to `-c5-rgb`,
`--st-stage-a2`, `--st-stage-a3`, `--st-picture`, `--st-status-shade` (solid tier also the veils). In `window` it states
Stories' wish for a transparent page to the shell (`setPageGlass("stories", …)`); only the shell writes
`html.see-through`. See-through is Stories' own setting, never Clip Factory's.

## Classes

glass.css:
- `.st-glass`: a card: white at 78 %, a 1 px white hairline (`::after`), a soft shadow, radius surface, ink words. Give it `position` other than static only if you must: it is
  `relative` already.
- `.st-glass--hero` (`.st-lens` marks one), `.st-glass--control` (a control or inactive pill), `.st-glass--tinted` (a
  card that asks for the owner: set `--st-tone-rgb`, it gets a whisper of that colour over the white).
- `.st-glass--bar` (top bar, phone bar) and `.st-glass--float` (sheets, menus, toasts): white, the only surfaces that
  blur what scrolls under them.
- `.st-glass .st-glass`: a card inside a card has no box of its own (one level only; use space and `--st-track` lines).
- `.st-cream`: the pale surface (the chosen or highlighted one), ink words.
- `.st-plate`: the backing plate for loose words (rule 6).
- `.st-edge`: the thin light edge alone, for a surface with its own fill.
- `.st-lens`, `.is-liquid`: the dark system's lens marks; the lens is off in the light look (`look.ts` `LENS_ON`).
- `.st-lens--tinted` (set `--st-tone-rgb` on it): a mark on a hero that says something (the cards that need the owner);
  it keeps its own coloured tint, liquid or not.
- `.st-display` (a title: `--st-font-display`, weight 450), `.st-caps` (a small sentence-case caption),
  `.st-num` (asks for lining tabular figures, which only a fallback face has: a number that ticks gets its own box,
  §10 "Numbers that tick").
- `.st-look`, `.st-look__picture`, `.st-look__art` (`--window`, `--picture`, `--colours`), `.st-look__pane`,
  `.st-look__swatches`, `.st-look__swatch`, `.st-look__thumb`, `.st-look__actions`, `.st-look__modes`: Settings › Look
  (foundation only).
- The stage is `.stories-app::before` (foundation only; nobody else draws `::before` on `.stories-app`). Its cover
  under a phone's status bar is `.st-cover` with its `.st-cover__stage` (foundation only, drawn by StoriesApp: the same
  stage, by the stage's very rule, over the page in the status bar alone, in a box only that tall, so what scrolls up
  fades into it at next to no cost a frame; docs/CONTRACTS.md §11.1).

glass-figures.css (the figures' own classes; screens place and size them, never restyle their inside):
`.st-pill` `.st-pill--small` `.st-pill.is-on` `.st-pill__icon` · `.st-round-btn` `.st-round-btn--lg`
`.st-round-btn--cream` `.st-round-btn--accent` `.st-round-btn.is-on` `.st-round-btn__dot` · `.st-stat`
`.st-stat__value` `.st-stat__num` `.st-stat__unit` `.st-stat__label` `.st-stat__hint` · `.st-dial` `.st-dial__svg`
`.st-dial__groove` `.st-dial__arc` `.st-dial__stop-a` `.st-dial__stop-b` `.st-dial__knob` `.st-dial__knob-shade`
`.st-dial__centre` `.st-dial__value` (size: `--st-dial-size`) · `.st-stepper` `.st-stepper__btn` `.st-stepper__sign`
`.st-stepper__value` · `.st-toggle` `.st-toggle__track` `.st-toggle__knob` ·
`.st-cream-card` `.st-cream-card__head` `.st-cream-card__eyebrow` `.st-cream-card__title` `.st-cream-card__body`
`.st-cream-card__toggle` `.st-cream-card__foot` · `.st-media` `.st-media__thumb` `.st-media__text`
`.st-media__title` `.st-media__meta` `.st-media__bar` `.st-media__track` `.st-media__fill` `.st-media__time`
`.st-media__controls` · `.st-tab-orb`.

## Components (`import { … } from "../glass/index.ts"`)

- `Glass({ variant?: "card" | "hero" | "bar" | "float" | "tinted"; tone?: string /* "255 154 69" */; lens?: boolean; as?: "div" | "section" | "article" | "aside" | "header" | "nav" | "li"; …HTMLAttributes })`
- `GlassPill({ active?: boolean; size?: "md" | "sm"; icon?: ReactNode; as?: "button" | "span"; children; …ButtonHTMLAttributes })`: active = pale blue, ink words; others white. In a pick-one bar give each `role="radio"` and `aria-checked`, and keep the bar on `<Glide>`.
- `RoundGlassButton({ label: string; children /* the icon */; tone?: "glass" | "cream" | "accent"; size?: "md" | "lg"; active?: boolean; dot?: boolean; …ButtonHTMLAttributes })`
- `StatNumeral({ value: number | string; unit?: string; label: ReactNode; hint?: ReactNode; className? })`, plus `formatStat(value)`.
- `ArcDial({ value: number; max?: number /* 1 */; label: string; valueText?: string; size?: number; sweep?: number /* 240 */; children?: ReactNode /* the centre */; className? })`: `role="progressbar"` with min, max, now and words; plus `dialFraction(value, max)`, `knobAt(fraction, sweep)`.
- `Stepper({ value: number; onChange(next: number); label: string; min?; max?; step?; format?(n): string; onLimit?(); decreaseLabel?; increaseLabel?; className? })`: never disabled; at an end `aria-disabled` and `onLimit` (play the deny sound).
- `GlassToggle({ checked: boolean; onChange(next: boolean); label: string; id?; className? })`: `role="switch"`, blue when on.
- `CreamCard({ title: ReactNode; eyebrow?: ReactNode; children?; toggle?: ReactNode /* a GlassToggle */; footer?: ReactNode; as?: "section" | "article" | "div"; headingLevel?: 2 | 3 | 4; className? })`
- `MediaRow({ thumb?: string | ReactNode; thumbAlt?: string; title: ReactNode; meta?: ReactNode; progress?: number | null /* 0..1 */; progressLabel?: string; progressText?: ReactNode; controls?: ReactNode; as?: "div" | "li" | "article"; className? })`
- `PhoneTabHighlight({ className? })` and `TAB_ORB` ("st-tab-orb"): the active highlight, concentric with the bar (R2 14, its orb 11); put it in the active tab, or give the bar's `<Glide>` the class so it slides. The bar itself is `.st-glass.st-glass--bar`.
- `cx(...names)`: Stories' own class joiner.
- `glass/lens.ts` (the foundation's; a screen only adds `.st-lens` to a hero, or a new glass class to
  `LENS_WHERE_BLUR`): `watchLenses(root, opts?)` → stop, `lensSkip`, `LENS_SURFACES`, `LENS_ALWAYS`,
  `LENS_WHERE_BLUR`, `LENS_FIRST`, `LENS_BUDGET` (24), `LENS_MAX_AREA` (12), and from the shared lens
  (`lib/liquidGlass.ts`) `lensPixel`, `lensPixels`, `lensMapUrl`, `lensScale`, `lensFilterMarkup`, `pickLiquid`,
  `tokenShape`, `LENS_FOLD`.

## The reel parts (`import { … } from "../glass/reel/index.ts"`, CONTRACTS §101, ADR-168)

Clips Funded's twins of Clip Factory's reel parts, on the tokens of section 14 of `glass-tokens.css` and the accent.
Their CSS is `st-reel.css` (every class `st-reel-*`, every keyframes `st-reel-*`). They import nothing of Clip
Factory's. No edge at rest, no blur, the plain arrow; only transform, opacity, colour and stroke-dashoffset move; both
calm switches give the end state at once. Figures are `--st-font-num` with `--st-num-figures`; titles and body text
never are.

- `StepDots({ steps; at /* from 1; past the last = all done */; label /* the step's name */; of?; failed?; small?; className? })`,
  plus `stepDotsLabel(...)`. `role="img"`, "Setup, step 3 of 11: Connect Instagram".
- `SlateHeader({ steps; at; title; stepName?; of?; caption?; icon?; failed?; level?: 2 | 3; row?; status?; centre?; build?; className? })`,
  plus `two(n)` ("03"). The number is `aria-hidden` (the dots read it); the light ink in a picture or the window.
- `CountStat({ label; value; format?(n); spoken?; change?: { text; dir?: "up" | "down" }; id?; className? })`. Counts
  once a session per stat (`useReelCount`, `seenStat`, `markStatSeen`, `easeCount`, `REEL_COUNT_MS` 750). Reuse
  `glass/Count.tsx` for figures that keep the old 600 ms count.
- `IconTile({ children /* an svg */; size?: 28 | 40 | 44 | 56 | 96; pop?; label?; className? })`: hidden unless named.
- `Tag({ children; accent?; pop?; className? })`: a span, never a button.
- `Stamp({ word: "POSTED" | "MADE"; onDone?(); className? })`: `aria-hidden`, gone after `STAMP_MS` (1400).
- `BuildIn({ children /* keyed */; play?: boolean; pace?: "list" | "hero" | "recap"; as?: "div" | "ul" | "ol"; className? })`,
  `BUILD_CAP` 8.
- `PickOne({ options: { value; label; children; disabled? }[]; label; value; onChange; mode?: "one" | "any"; className? })`:
  mark each card's picture `.st-reel-pick__cover` so only that dims.
- `IsoSlab({ state?: "empty" | "loading" | "done"; label?; className? })`.

Extend notes (design:design-system):

| Part | Problem it solves | Existing part | Why that is not enough |
|---|---|---|---|
| StepDots, SlateHeader | Steps shown as a gauge with a knob ("2 of 11") or not at all | `ArcDial` | A dial reads as a setting, not a sequence; it has no per-step state |
| CountStat | Stats that jump in and use two faces with no tabular figures | `StatNumeral`, `Count` | No mono figure, no once-a-session count, no change line |
| IconTile | Round discs of different sizes and fills | `RoundGlassButton` | A button, not a still mark; round only |
| Tag | Words in ad-hoc chips | `st-chip--*` | Tinted per status; the reel has one neutral and one accent |
| Stamp | A win with only a toast | the celebration | Adds the one-word mark beside it, no edge |
| BuildIn | Lists that pop in at once, or replay on every page | `FlipList` | FLIP closes gaps; it does not stage an arrival |
| PickOne | Card picks that only change a ring or a fill | `GlassPill` in a radiogroup | Pills, not cards; no dimming of the others, no flash |
| IsoSlab | Empty and starting productions with no picture | the empty states | No loading state that is live only while it loads |

## The navigation (CONTRACTS §101 S13, ADR-169; §115)

`StoriesApp.tsx` draws one nav, the shell's choice (`stories/nav.ts`), and marks the root `data-st-nav="tabbar | rail |
sidebar"` and `data-st-fold`. Computer and tablet: `.st-rail`, a floating white column 12 px from the window's edges
with 28 px corners; `.st-rail__item` is a full pill (an outline icon and its word), the chosen one white and raised
(`.glide--st-rail`) with a blue icon; folded, the word stands under the icon. Phone: `.st-tabbar`, a floating white
pill 64 px tall, 20 px from the sides, six cells (Home, Ideas, Make, Review, More, and Chat's `.st-circle` as the
sixth), each an icon over `.st-tabbar__word`; the chosen one a raised white pill that slides, its icon blue. `.st-more`
is a white menu over the bar.

## The background (look.ts)

`useStoriesBackground(root, active)` is StoriesApp's one call. Stories' own setting in `cf.stories.prefs` (`more`):
`look.mode` (`see-through` | `picture` | `colours`, default `colours`), `look.strength`, `look.colours` (presets Light,
Ember, Rose, Lagoon; default Light), `look.picked` (set once colours are chosen), `look.glass` (checks); the picture in
`cf.stories.picture`. A stored Ember without `look.picked` was the old default, so it draws Light.

Colours are tints of the light page: `lightStage(colours)` turns them into pastels that keep helper grey at AA
(`pastel`), and `lightPageVeil` adds a white veil only if two ever need it. A picture or the desktop sits behind white
cards (`--st-veil-one` 0.94, a plate 0.92 behind loose words). No shade lies under the phone's clock over the colours;
over a picture, only what the white clock needs. `THEME_COLOUR` is #eaecf0.


## Dimension tokens on `.stories-app` (2026-11, dimensional pass)

Lengths only: colours, glass recipes and fonts stay as above. The token file is `web/src/styles/dimensions.css`;
Clip Factory's values are on `:root`, Clips Funded's overrides sit on `.stories-app` beside the `--st-*` tokens.

* **Radii:** `--r1` 24 (sheet, lead panel), `--r3` 18 (control), `--r5` 24 (card, panel), `--r8` 14 (small tile),
  `--r9` 10 (tiny); the pill (`--r4`) is shared. Clip Factory's rounder 34 / 18 / 26 / 12 never leak in.
* **Derived radii re-resolve here:** `--r2` and `--r6` = 24 - 0 - 6 = 18, `--r7` = 18 - 4 = 14, `--r10` = 12,
  `--r11` = 20. They match `--st-r-control` and `--st-r-inner`.
* **Border:** `--b` is 0 here (the 1.5 px edge is painted inside the box); `--bw` stays 1 px so shared Clip Factory
  parts (Toasts, Sheet, Dropdown) never lose their line.
* **Concentric rule:** inner radius = outer radius - inset (border plus padding). Fix a nested corner only when the
  child truly hugs the corner (its edge is within 2x the inset of the parent's corner). A free-standing button
  (14 in a 20 card with 12 to 16 padding) keeps its radius.
* **The workspace switch and Live chip use shared tokens** (`--r-ws` 18, `--r-ws-in` 14, never overridden), so they
  stay pixel-identical in both apps (CONTRACTS section 45.38).
* Snap only values the spec lists (2 px or less of visual change); never shrink a touch target (44 minimum, 48 on
  phones where the spec says).
