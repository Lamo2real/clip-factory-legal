# Clips Funded · the liquid-glass contract

The owner's warm reference of 22 Nov (a dark espresso room, amber and copper light out of focus behind smoky glass,
cream solids, an orange accent) on direction B's technical base (one radius scale, real liquid glass, the three
backgrounds). Colours, feel and kinds of shapes only: every screen stays Stories' own.

Eight screen builders start on these names now while the foundation keeps refining the visuals **behind** them.

## The rules for every builder

1. **Only `glass-tokens.css` defines `--st-*` design tokens.** Screens use them and never set them. A builder that
   needs a one-off value keeps it local to its own file with its own prefix (for example `--st-dash-gap`, set on
   its own screen class, never on `.stories-app`) and lists it in its result.
2. **Nobody renames or removes a contract name** (tokens, classes, components, props, data attributes). Add only.
   Need another look of a figure? Ask for a modifier in the foundation's files; do not restyle a figure's inside.
3. **Old names keep working** (`--st-ink`, `--st-sun`, `--st-panel`, `--st-stage`, `--st-s-fill`, …: listed below
   as "old"). Move your screen to the new names; add no new use of an old name.
4. **Radius: one scale, by kind, concentric.** Use `--st-r-*` only (test/storiesStyles.test.ts accepts nothing
   else). Never Clip Factory's `--r-*`: the shell's switch in Stories' top bar uses `--r-md`, and it must look the
   same in both workspaces.
   - surface 20: every glass surface (cards, hero, cream card, rail, top bar, tab bar, toasts, sheets, plates,
     preview bezel)
   - control 14: buttons (the main action too), fields, rows, tiles, option cards, pick-one tracks, steppers, a
     media row's thumbnail
   - inner 10: inside a control (segment options and their highlight, thumbs in a tile, icon pucks)
   - tiny 6: inside an inner (a caption box on a player, a hairline bar's ends)
   - round: only where round is the shape: pills and chips, counts, knobs and toggles, round icon buttons, avatars,
     dots, the dial
   - the phone tab bar's tabs and their sliding highlight follow the bar's corner (concentric, R2 14 inside the bar's
     R1 20 at its 6 px pad); the 48 px orb inside a tab is R2 less its own inset, 11 (dimensions.css codes)
   - **Concentric rule:** a child that hugs its parent's corner gets the parent's radius minus the gap between them.
     The gaps are picked so the scale lines up: surface 20 − `--st-gap-surface` 6 = control 14; control 14 −
     `--st-gap-control` 4 = inner 10; inner 10 − 4 = tiny 6; a surface around a player with `--st-bezel-pad` 10 =
     inner 10. Any other gap: `calc(var(--st-r-…) - gap)`, never a new number.
5. **Which words on which surface.**
   - On glass (any `.st-glass*`, the stage): `--st-text-strong`, `--st-text`, `--st-text-soft`, `--st-text-amber`,
     and the tone inks (`--st-coral-ink`, `--st-mint-ink`, `--st-sky-ink`).
   - `--st-text-muted` only on a card veil or deeper (wells, fields), never loose on the page.
   - On cream (`.st-cream`, the active pill, steppers) and on the action and status fills: `--st-on-cream`,
     `--st-on-cream-soft`; orange words on cream: `--st-on-cream-orange` (6.3:1).
   - **The bright orange `--st-accent` is for shapes only** (toggles, knobs' rings, the active dot, progress fills,
     the dial's arc). It is never a text colour. Glyphs on it: `--st-on-accent`.
   - The status fills `--st-coral`, `--st-mint`, `--st-sky` are fills and marks, never words.
6. **Backing plates.** Words loose on the page (a page head, the studio title, the studio's tab bar, the phone top
   bar) sit in `.st-plate`: invisible over Ember, a glass plate in Picture and See-through, where anything (a white
   desktop, a busy photo) can be behind them.
7. **Readability over all three backgrounds.** Every word at least 4.5:1, including a worst-case white or busy
   desktop or photo. Never set a veil yourself: the glass classes use the veils `look.ts` puts on `.stories-app`. A
   surface that lays a glass tint loose on the page (`--st-tint-*`, a written-out `--st-veil-*`) also lays its filter
   (`var(--st-filter-glass)`, or the bar's or the float's), unless it is a `.st-glass` or sits inside one: over the
   colours that filter is none, over a picture or the desktop a light frost (and where the browser can, real liquid
   glass instead: section 6; add its class to `LENS_WHERE_BLUR` in glass/lens.ts).
8. **The owner's standing rules.** The mouse cursor never changes (no `cursor` anywhere); hover on every control;
   no visible borders (light only: the thin glass edge); nothing overflows from 320 px; targets 44 px, 48 px on
   phones; no text under the floor (`--st-fs-min`, 13 px); reduced motion and reduced transparency honoured; never
   animate `filter` or `backdrop-filter`, and never change either on hover; a glass surface never moves on hover
   (controls may). Kid-proof: never `disabled` (use `aria-disabled` and the deny sound).
9. **Hands off.** The workspace switch with the Live chip (the shell's `web/src/app/WorkspaceDock.tsx`, drawn
   outside `.stories-app`): leave its box free through `--ws-dock-room`, exactly as today. Nothing in
   `web/src/app/**`, `web/src/components/Nav.tsx` or `web/src/styles/glide.css` is restyled. The logo is a shell
   element now (the rename branch: `components/WorkspaceMark.tsx`, `styles/ws-mark.css`, in Clip Factory's main
   bundle, where no `--st-` name may appear); this contract only sets its four shell tokens (`--ws-mark-*`,
   `--ws-wordmark`) on `.stories-app`. No new
   import from `web/src/lib`, `web/src/screens` or `web/src/components` into `web/src/stories` (copy a small
   helper into Stories instead; `web/src/app/shell.ts` is fine). Do not change user-visible words.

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

Inline custom properties it sets: `--st-veil-page`, `--st-veil-card`, `--st-veil-tinted`, `--st-veil-hero`,
`--st-veil-rail`, `--st-veil-bar`, `--st-veil-float`, `--st-veil-plate`, `--st-stage-c1`, `--st-stage-c2-rgb`,
`--st-stage-c3-rgb`, `--st-picture`. In `window` it states Stories' wish for a transparent page to the shell
(`setPageGlass("stories", …)`, app/shell.ts); only the shell writes `html.see-through`, from the wish of the app on
screen (Clip Factory's own applyLook states Clip Factory's), so neither app reads, keeps or takes away the other's.
See-through and its Glass strength are Stories' own, never Clip Factory's Look or Glass strength: the shell draws Clip
Factory's own backdrop (its colours, picture or Frosted frost) only while Clip Factory is on screen
(app/ClipsBackdrop.tsx), so nothing of Clip Factory's lies under Stories, and Stories never touches Clip Factory's DOM;
Clip Factory on screen is exactly as its own settings say (test/storiesSeeThroughOwn.test.tsx,
e2e/stories-see-through-own.spec.ts). Screens style by these attributes only through the
glass classes; if a screen needs a look-specific rule, select `.stories-app[data-look="picture"] .your-class`.

## Tokens (glass-tokens.css)

### 1. Base and stage
| token | first value | meaning |
|---|---|---|
| `--st-base` | #1c130e | espresso: the page and the glass tint |
| `--st-base-2` | #2a1c14 | smoky brown: the lightest base stop |
| `--st-base-3` | #0f0a07 | roast: the far corner |
| `--st-glow-copper` | #e2621f | the copper light behind the glass (Ember's 2nd colour: low left, and the warm haze) |
| `--st-glow-amber` | #ff9a45 | the amber light behind the glass (Ember's 3rd colour: high right, and the light strip) |
| `--st-stage-c1`, `--st-stage-c2-rgb`, `--st-stage-c3-rgb` | Ember | what the stage draws (look.ts sets them) |
| `--st-stage-a2`, `--st-stage-a3` | 0.46, 0.3 | how strong the copper and the amber light are |
| `--st-picture` | none | Picture: the owner's picture (look.ts) |
| old: `--st-stage`, `--st-stage-2`, `--st-stage-3`, `--st-stage-copper`, `--st-stage-amber` | | |

### 2. Words
| token | value | where |
|---|---|---|
| `--st-text-strong` | #fffaf2 | headings, big numerals |
| `--st-text` | #fff6ea | body text on glass |
| `--st-text-soft` | #f2e5d4 | second lines |
| `--st-text-muted` | #dccab4 | hints, only on a card veil or deeper |
| `--st-text-amber` | #ffd9a8 | warm words on glass: chips, notes, "new" |
| `--st-on-cream` | #2a160b | words on cream, on the action and on status fills |
| `--st-on-cream-soft` | #5b3a24 | second lines on cream |
| `--st-on-cream-orange` | #9a3e0e | ORANGE WORDS on cream (6.3:1) |
| `--st-on-accent` | #2a160b | glyphs on the orange accent |
| `--st-coral-ink`, `--st-mint-ink`, `--st-sky-ink` | #ffd6cc, #c9f2dc, #d3ecf5 | needs-you, done, tip words (with an icon) |
| old: `--st-ink`, `--st-ink-soft`, `--st-ink-hint`, `--st-sun-ink`, `--st-on-sun`, `--st-on-cream-ember`, `--st-s-ink-2` | | |

### 3. Accent, action, cream
| token | value | meaning |
|---|---|---|
| `--st-accent` | #ff8a3d | orange SHAPES only: toggles, knobs' rings, active dot, progress, the dial's arc |
| `--st-accent-hover`, `--st-accent-pressed` | #ffa25c, #ef7a2c | |
| `--st-action` | #ff9a45 | the one main action of a screen (espresso words) |
| `--st-action-top`, `--st-action-bottom`, `--st-action-hover`, `--st-action-pressed` | #ffb766, #ff8a3d, #ffc27a, #ef7a2c | |
| `--st-cream` | #fff3e4 | solid cream: active pill, the one highlighted card, steppers |
| `--st-cream-2`, `--st-cream-hover` | #f6e6d2, #fffaf3 | |
| `--st-knob` | #fffaf3 | the white knob (dial, toggle) |
| `--st-selected` | cream 0.96 | the sliding highlight (espresso words) |
| `--st-coral`, `--st-mint`, `--st-sky` | #ff7f6a, #6fd9a4, #7cc6e6 | status fills and marks, never words |
| channels | `--st-veil-rgb` `--st-well-rgb` `--st-ink-rgb` `--st-cream-rgb` `--st-shadow-rgb` `--st-accent-rgb` `--st-action-rgb` `--st-amber-rgb` `--st-copper-rgb` `--st-coral-rgb` `--st-mint-rgb` `--st-sky-rgb` | for `rgb(var(--x-rgb) / a)` |
| old: `--st-sun`, `--st-sun-top`, `--st-sun-bottom`, `--st-sun-hover`, `--st-sun-deep`, `--st-ember`, `--st-sun-rgb`, `--st-ember-rgb` | | |

### 4. Veils (numbers 0..1 of the smoky tint; look.ts sets each look's)
No glass dims what it sees (look.ts `DIM`, 1 in every look; the filters carry `brightness(var(--st-dim))` at 1): a dim
takes away as much of the backdrop as the thinner veil gives back, because the espresso veil is nearly black (23 Nov,
worked out with every test of the light: dimmed, the colours showed no more, and a picture less). Over the colours the
veils are as thin as the words allow and the cards, heroes, tinted tiles and the rail draw no filter (the WebView2
budget, as on main); a picture and the desktop keep main's veils.

| token | Ember | a picture: drawn | the desktop: the measured floor (worst contrast) · drawn Clear · drawn Frosted |
|---|---|---|---|
| `--st-veil-page` | 0 (the owner's own colours: what keeps loose words, and loose controls at 4.6:1, readable) | 0 | 0 · 0 · 0.30 frost |
| `--st-veil-card` | 0.46 | 0.84 | 0.74 (5.34:1) · 0.84 · 0.82 |
| `--st-veil-tinted` | 0.63 | 0.80 | 0.80 with the colour cut to `--st-tint-cut` 0.12 (5.12:1) · 0.80 · 0.77 |
| `--st-veil-hero` | 0.53 (a card inside a card: `--st-raised-cover` 0.6 more of what it lets through) | 0.79 | 0.76 (5.14:1), glare only in a top band with no words · 0.79 · 0.76 |
| `--st-veil-rail` | 0.41 | 0.90 | 0.78 (6.47:1) · 0.90 · 0.90 |
| `--st-veil-bar` | 0.66 | 0.79 | 0.78 · 0.79 · 0.76 |
| `--st-veil-float` | 0.70 (a cream card or the action under it, and its controls' second lines under the sheet's brighter top) | 0.74 | 0.74 · 0.74 · 0.72 |
| `--st-veil-plate` | 0 | 0.90 | 0.78 · 0.90 · 0.90 |
| `--st-veil-solid` | 0.96 (reduced transparency: look.ts puts it inline on every glass, no filter) | 0.96, page 0.9 | 0.96, page 0.9 |

Over the desktop the drawn veils (look.ts `WINDOW_CLEAR`, `WINDOW_FROSTED`) are never thinner than the measured floors
(`MEASURED`; Frosted's frost and glass together), and keep the light's order over white (5a). Worked out again on 23 Nov
with the light in: the AA floor itself over a white desktop (4.5:1 at a surface's top with a hovered control on it) is
0.73 for a sheet and 0.74 for the rest (a card's words alone 0.72), under Frosted's 0.30 frost 0.65 to 0.72 (a sheet);
drawn, the worst word over a white desktop is 6.2:1 in Clear and 5.8:1 in Frosted, a control's 5.1:1 and 4.9:1 (on a
sheet). Above a sheet's floor it is the light's order (+0.015 a step over white), not AA, that keeps the lower levels
thicker there. A picture (look.ts `PICTURE`) keeps those same veils (main's): over a white photo the sheet is at its
floor and the light's order holds every level under it, as over a white desktop. Dimmed to half (the first pass of
this work) they showed 4 to 13 % of the photo, main's show 6 to 14 %; every thinner set tried at a dim of 0.5 to 1
broke AA on a sheet's control or the light's order over white (test/storiesLight.test.ts).

### 5. The glass recipe
| token | meaning |
|---|---|
| `--st-tint-card`, `--st-tint-hero`, `--st-tint-rail`, `--st-tint-bar`, `--st-tint-float`, `--st-tint-plate`, `--st-tint-tinted`, `--st-tint-raised`, `--st-tint-cream` | the fills of each kind of surface: the one grey smoke laid flat under the thin top light (`--st-sheen-top`), the same at every level (§63 G14; floats and bars at `--glass-smoke-over`); a card inside a card is the lighter grey of a row |
| `--st-shade-card`, `-tinted`, `-hero`, `-raised`, `-rail`, `-plate`, `-bar`, `-float` | each surface's veil, giving its level's light the share it takes: `v / (1 - light)`, top and bottom |
| `--st-fill-control`, `--st-fill-control-hover` | a glass control or inactive pill (loose over the desktop a card's veil, loose over a picture the measured card floor 0.74, as it has no filter of its own; on the colours the hover deepens loose on the page and is the cream lift `--st-fill-control-lift` 0.16 inside a `.st-glass`, look.ts `CONTROL_LIFT`: its words keep 4.5:1 on the thin glass there) |
| `--st-fill-figure`, `--st-fill-figure-hover` | set only inside a `.st-glass` or `.st-plate` over a picture or the desktop: a GlassPill or RoundGlassButton there is the light cream glass (0.08, hover 0.12), never a second veil; unset on the cream card |
| `--st-fill-well`, `--st-fill-well-hover` | fields, tracks, the toggle's off track |
| `--st-track` | a progress bar's empty part |
| `--st-saturate` 1.5 (no `--st-blur` any more: CONTRACTS §63, no blur anywhere) | liquid colour |
| `--st-dim`, `--st-dim-over` (1 in every look) | how far a glass's filter dims what it sees (`brightness()`; look.ts `DIM`, `filtered`): `--st-dim` cards, heroes, tinted tiles, the rail, a screen's glass notes (real liquid glass too, after its lens); `--st-dim-over` bars, plates, sheets. A dim showed less of the backdrop, not more (4), so none dims |
| `--st-filter-glass` (none over the colours: nothing to blur, and WebView2 pays per filter; a picture and the desktop turn it on), `--st-filter-bar`, `--st-filter-float` | the backdrop filters: `brightness() saturate()` (no blur, CONTRACTS §63), dimmed before saturated so no channel clips first. Only the top level of glass: glass inside glass (a `.st-glass` in a `.st-glass`, or in a plate where a plate has a filter of its own, a picture or the desktop; but a bar or a sheet) has none (glass.css), so what is drawn is what look.ts works out, and WebView2 pays for one filter, not two. Never animated, never changed on hover |
| `--st-raised-cover` 0.6 | over the colours a card inside a card covers this much more of what the hero's veil lets through (`--st-shade-raised`, look.ts `RAISED_COVER`), so the card's light under it never stacks past a sheet's |
| `--st-edge-width` 1.5px, `--st-edge`, `--st-edge-hero`, `--st-edge-cream` | the thin light edge (a masked gradient ring, never a border) |
| `--st-bevel-card`, `--st-bevel-hero`, `--st-bevel-control` | the curved, thick lit edge of real glass (§45.50): offset inner glows, bright top left and warm, faint bottom right, a soft inner refraction edge (`--st-refract-edge`: a 3 px soft glow hugging the rim and a faint shade inside it, never a drawn line), laid into each level's `--st-sheen*`; box-shadows only, nothing animated, never changed on hover. In WebKit this is the lens look |
| `--st-silk` | soft dark folds over the colours stage's own lights (§45.50): shade only, never a new colour or a lighter spot; the default look only (picture and window draw their own backdrop) |
| `--st-sheen-soft` | the soft inner top highlight alone |
| `--st-sheen-panel` (1), `--st-sheen` (2), `--st-sheen-hero`, `--st-sheen-raised` (3), `--st-sheen-control` (4), `--st-sheen-float` (5), `--st-sheen-cream` | each level's bright top rim (`--st-rim-N`) in front of the soft inner top highlight |
| `--st-rim-light` | a hero's thick edge catching light, painted (in WebKit with the bevel; under real liquid glass it softens the lens's rim) |
| `--st-glow-1` … `--st-glow-5`, `--st-glow-behind` (= a card's, `--st-glow-2`), `--st-glow-action`, `--st-glow-action-hover`, `--st-glow-accent` | the gentle warm outer glow, by level |
| `--st-depth-1`, `--st-depth-2`, `--st-depth-3` | soft dark depth |
| `--st-focus-ring` | the focus ring (a box-shadow: cream then orange; on the cream card `--st-on-cream-orange` then orange) |
| old: `--st-panel`, `--st-panel-strong`, `--st-panel-hover`, `--st-s-fill`, `--st-s-fill-2`, `--st-s-fill-3`, `--st-shadow`, `--st-shadow-soft`, `--st-s-soft`, `--st-s-lift`, `--st-glow-sun`, `--st-glow-sun-hover` | |

### 5a. Elevation: the logic of light
The owner, 22 Nov: "the top layer is always brighter than the bottom, growing gradually in between", and more liquid
glass. One scale, defined once in glass-tokens.css (5a) and held to look.ts (`ELEVATION`, `ELEVATION_TOP`,
`KIND_LEVEL`) by test/storiesLight.test.ts.

| level | what sits there | fill (light / top extra) | rim | glow | classes and tokens |
|---|---|---|---|---|---|
| 0 | the backdrop: the stage, the page veil; a plate over the colours (it is the page) | 0 | — | — | `.stories-app::before` |
| 1 | page panels: the rail; a plate over a picture or the desktop (the page heads, the phone top bar, the studio's title and tab bar) | 0.025 / +0.03 | 0.14 | 0.26 | `--st-tint-rail`, `--st-tint-plate`, `--st-sheen-panel`, `--st-glow-1` |
| 2 | cards: `.st-glass`, an empty state | 0.045 / +0.04 | 0.20 | 0.42 | `--st-tint-card`, `--st-sheen`, `--st-glow-2` |
| 3 | raised: the hero, a tinted tile (needs you, done, a note: its colour asks for the owner), a card inside a card, the bars (`.st-glass--bar`: the phone tab bar, the composer) | 0.07 / +0.05 | 0.28 | 0.50 | `--st-tint-hero`, `--st-tint-tinted`, `--st-tint-raised`, `--st-tint-bar`, `--st-sheen-hero`, `--st-sheen-raised`, `--st-glow-3` |
| 4 | controls: `.st-btn`, `.st-pill`, `.st-round-btn`, `.st-glass--control`, rows and tiles | its fill is its light, over the surface it sits on (`--st-fill-control`, the cream lift inside glass); top extra +0.015 (`--st-light-4`) | 0.32 | 0.52 | `--st-light-4`, `--st-sheen-control`, `--st-glow-4` |
| 5 | menus, popovers, sheets, toasts: `.st-glass--float` (the More sheet, the studio's and the chat's sheets, Undo) | 0.20 / +0.06 (its top brighter than any control under it, on a hero too) | 0.40 | 0.58 | `--st-tint-float`, `--st-sheen-float`, `--st-glow-5` |

- Solids (the cream card, the active pill, the steppers, the action, the status fills) are light itself, outside the
  scale. Wells (fields, tracks, the toggle's off track) are carved in: a step down from the surface they are in.
- Numbers: `--st-elev-0` … `--st-elev-5` (the light), `--st-elev-grad-0` … `-5` (the extra at the top, settled into
  the fill by `--st-elev-settle` 58%), `--st-elev-rim-0` … `-5`, `--st-elev-glow-0` … `-5`; built into `--st-light-N`
  (a background layer), `--st-shade-*` (each veil), `--st-rim-N` (`inset 0 2px 0 0`, a thin inner line just inside
  the light edge) and `--st-glow-N`. Over a picture or the desktop a control loose on the page carries a card's veil
  with `--st-elev-4-loose` (0.05) of light; inside glass it is the cream lift.
- **The filter would dim first.** Each surface's own backdrop-filter dims the backdrop before its veil and light (5);
  the maths below is over that backdrop as its filter shows it (look.ts `filtered`), with the dim at 1 in every look.
- **The light takes its share from the backdrop, never from the veil.** A surface of veil v and light e lays v of the
  smoky tint, e of cream, and lets 1 − v − e of what is behind through (its veil layer is v / (1 − e) under the light;
  clamped at 1, so solid glass still steps up). Over a white desktop or photo (where cream and white are alike) every
  surface keeps exactly its measured veil's contrast; over anything darker the light shows. Over the colours look.ts
  works the veils out with the light in (`lit`, `minVeilLit`). Real liquid glass keeps the surface's own tint, so it
  keeps exactly its share too.
- **Where it holds.** Over the espresso (the stage's own colour and the glass tint) and over black, each level is
  brighter than the one under it, at its top and at its bottom, in every look: the colours (Ember, Rose, Lagoon, the
  owner's own), a picture, See-through Clear and Frosted, and solid glass. A control is brighter than the surface it
  sits on; a control on a card is brighter than every raised surface but a tinted tile (whose tone is colour too), and
  a sheet brighter than it. Over a bright glow, a white or a busy picture or desktop, smoky glass is darker than what is
  behind it (that is what keeps its words readable): there each surface stays at or above its measured veil, and every
  word keeps 4.5:1 at its brightest part (its top), checked over every look's lightest pixels and, for bars and sheets,
  over a cream card or the action under them.
- **Over a light backdrop** (the owner's rule, Clip Factory's own, 23 Nov): the page-to-panel step may go darker where
  AA needs the veil, but from the panel upward every level is at least `LIGHT_STEP` (+0.015 relative luminance)
  brighter than the one under it over a white picture or desktop, and brighter over mid grey: panels 0.90, cards 0.84,
  raised surfaces 0.79, sheets 0.74 in Clear (about +0.017 a step), and a control a step up from the surface it sits
  on. Over white the light takes its share from what is behind, so there the order is the veils' alone: each level's
  veil is thinner than the one under it (test/storiesLight.test.ts and e2e/stories-light.spec.ts hold it). 23 Nov:
  Clear and a picture stay there (0.89 / 0.83 / 0.78 left a sheet 0.0150 above a raised surface as the page draws it,
  a hair under the step; both tests lay each surface over its own filter's `brightness()`, 1).
- **For builders.** A new surface uses its level's tint (`background: var(--st-tint-card)` …) and sheen; a surface
  that writes its fill out lays `var(--st-light-N)` in front and divides its veil by `(1 - var(--st-elev-N))` (the
  test reads every screen file for it). Gradients and inset shadows only, never another blur layer (the WebView2
  budget); nothing animates `filter` or `backdrop-filter`.
- Known exceptions, kept on purpose: over a picture or the desktop, Settings' rows inside a card
  (`.st-stg-active`, `.st-stg-assign__row`, …) keep a card's veil, a step deeper (pinned by
  test/storiesSettingsStyles.test.tsx and test/storiesSocialGlass.test.ts for their words over a white desktop); a
  tinted tile is brighter than a plain card by its colour as well as its light.
- Proofs: test/storiesLight.test.ts (from the style sheets alone, no browser), e2e/stories-light.spec.ts (the pages:
  one surface per level as the browser computed it, in every look).

### 6. Real liquid glass (owner, 2026-11-29: "exchange every single spot where we use css blur to real glass"; CONTRACTS §60)
Every Clips Funded glass surface (it once drew a blur; none does now, §63) bends what is behind it like a lens: the very lens Clip Factory's
glass uses (`lib/liquidGlass.ts`), so both apps are one glass. glass/lens.ts (`watchLenses`, started by
`useStoriesBackground` only for `data-glass="liquid"` while Stories is on screen, never in `data-look="window"`, where
the desktop is not part of the page; it restarts when the look changes) gives each chosen surface `.is-liquid` and
`--st-lens-url`, a filter in the shared `svg.lg-defs` on `body`; the surface's backdrop-filter becomes
`url(#…) brightness(var(--st-dim)) saturate(var(--st-saturate-lens))` (`--st-dim-over` for bars, plates and sheets).

- **The lens.** A still displacement map drawn on a canvas at the surface's own size and corner radius (at half
  resolution; a ResizeObserver rebuilds it only when that size changes; surfaces of one size share one filter). It
  bends the backdrop inwards in a band at the rim, strongest at the very edge (t²; never over 0.48 of the band, so the
  picture never folds), magnifies the middle a little, and lays a specular light along the rim (bright where it faces
  the top left key light, faint bottom right). The middle stays sharp: no frost (§63). Three displacement passes (the
  prism fringe), no turbulence, no `<animate>`, never a filter transition, never changed on hover.
- **The tint stays.** The filter only bends and lights. Each surface keeps its own background (its measured veil and
  light, a hero's or a needs-you card's colour too): no rule changes a background under `.is-liquid`. Its output is
  never lighter than white, so dimmed and veiled every surface keeps the contrast `look.ts` works out over white
  (test/storiesLight.test.ts). The old rim's thinner tint and the veil it laid inside the filter (`--st-tint-lens`,
  `--st-shade-lens`, `--st-veil-lens-rim`, `middleVeil`) are gone.
- **What bends.** `LENS_SURFACES`: every `.st-glass` but a control, and every `.st-lens` (a screen's mark), in every
  look (as their rim always did); and `LENS_WHERE_BLUR` (a control, a plate, the drop layer, the studio's sheets,
  panels, notes and empty states, the Social notes, Settings' empty and loading cards, the reference's More buttons)
  only where it draws a backdrop-filter of its own, so a surface that draws none over the colours stays without one. Glass
  inside glass never (its parent's lens has bent what is behind both), but a bar or a sheet keeps its own. The shell's
  workspace switch is Clip Factory's watcher's, and Clips Funded's toasts are drawn by the shell (Clip Factory's glass).
- **The budget.** `LENS_BUDGET` 24 surfaces and `LENS_MAX_AREA` 12 window areas per screen (Clip Factory's), none
  over 1.4 MP: the rail, the bars, the phone's top bar and the sheets first (`LENS_FIRST`, always on screen), then the
  rest in document order, never by scroll. The rest keep CSS glass.
- **By layer** (the `--lg-*` tokens, the same numbers as Clip Factory's; the top layer brightest; CONTRACTS §63):

Chromium's lens over the page (a surface keeps its whole tint) reads `--lg-band`, `--lg-depth`, `--lg-mag`; clear
glass (a copy of the stage, its tint only under its words, CONTRACTS §63) reads `--lg-band-clear` 160px,
`--lg-depth-clear` 64px (at most 0.12 of the short side and 0.2 of the band, `RIM_SLOPE`), and the magnifier
`--lg-zoom-clear` 1.5 with `--lg-barrel-clear` 0.3 (a detective's glass, CONTRACTS §63 G10; Chromium's own lens `--lg-zoom` 1.18, `--lg-barrel`
0.3; bars, sheets, lists, the drop layer and controls zoom nothing), the rest the same. One even neutral smoke across
the pane (G11 below), no scrim. The `--lg-fringe` column is now a share of 10 px at the rim (`--lg-fringe-px`).

| Layer | `--lg-band` | `--lg-depth` | `--lg-mag` | `--lg-fringe` | `--lg-spec` |
|---|---|---|---|---|---|
| a card, a note, a panel (`.stories-app`) | 34px | 16px | 12px | 0.16 | 0.42 |
| a hero (`.st-glass--hero`, `.st-lens`) | 34px | 16px | 12px | 0.16 | 0.48 |
| the rail, a bar, a plate, the studio's pinned action bar | 34px | 16px | 12px | 0.16 | 0.5 |
| a sheet, a menu, the drop layer | 36px | 17px | 12px | 0.16 | 0.6 |
| a control (`.st-glass--control`, the reference's More buttons) | 14px | 6.5px | 3px | 0.1 | 0.55 |

- **No blur, ever (owner, 2026-11-29, again with three pictures: "you will not miss a single spot"; CONTRACTS §63).**
  The middle is sharp: no frost in the lens, no `--st-blur`, no `blur()` in any filter. The rim splits the colours a
  little at the very rim (`--lg-fringe-px`, 1 to 2 px in the outer 10 px only, CONTRACTS §63 G11), as thick glass does.
- **Every surface on the stage bends a copy of it** (wherever WebGL runs: the Mac app, Safari, the iPhone and Chromium;
  `data-glass="liquid"`): it holds a canvas with the stage in it (`.stories-app::before`, read as computed), bent on
  the GPU by the same lens (lib/mirrorGlass.ts, lib/lensGL.ts). It is smoked clear glass (CONTRACTS §63 G11): one
  even neutral smoke across the whole card (`--st-veil-rgb`), its strength worked out from the stage under it
  (lib/glassSmoke.ts), never a plate, mask or box round its words; the words carry a dark halo (`--st-words-halo`).
  A plain row inside it (Needs you, being made, the numbers) has no fill of its own there, only its sheen. Its dim and
  saturation are the same (`--lg-mirror-tail`, glass.css). Controls, bars, sheets and lists over the page keep their
  glass without a canvas (in Chromium the backdrop-filter lens). Budget 24 surfaces (16 on a phone).
- **No green, no shapes (owner, 2026-11-30, CONTRACTS §63 G11).** Glass and its tinted tiles are neutral (the settings
  card's icon tile too; the mint stays on the icon and on state chips: badges). Hover on glass is light only (a cream
  text glow on `.st-brand` and `.st-btn--quiet`), never a fill and never a move. `.st-plate` is unchanged (open
  question for the coordinator).
- **Where it does not run** (Glass "simple"; a surface over the budget; in WebKit the bars, sheets, menus and floating
  layers that lie over the page): the tint and the lit bevel (5), no blur. A low-power device bends the first 12. Reduced transparency, more contrast or Glass "solid": no lens and no backdrop filter, solid
  veils. The window look: nothing can bend the desktop, so no web filter at all; the bevel carries a faint prism
  fringe (`--st-refract-edge` there). The window look's rail draws no backdrop-filter at all (WKWebView blinked on
  scroll, test/sidebarScrollStill.test.ts).

`--st-lens-band` 26px stays: it is a hero's padding (the strongest bend lies clear of its words).

### 7. Radius
`--st-r-surface` 20px, `--st-r-control` 14px, `--st-r-inner` 10px, `--st-r-tiny` 6px, `--st-r-round` 999px;
gaps `--st-gap-surface` 6px, `--st-gap-control` 4px, `--st-bezel-pad` 10px (rule 4 above).

### 8. Space
`--st-space-1` 4 · `-2` 8 · `-3` 12 · `-4` 16 · `-5` 20 · `-6` 24 · `-7` 32 · `-8` 48 (px); `--st-gap` between
surfaces (12 → 28 px), `--st-inset` inside a surface (16 → 28 px).

### 9. Sizes
`--st-tap` 44px, `--st-tap-phone` 48px, the main button H6 `--h6` 54px (was `--st-tap-main` 52, now the shared code), `--st-rail-w` (the shell's sidebar width),
`--st-tab-h` 66px, `--st-knob-size` 22px, `--st-toggle-w` 48px, `--st-toggle-h` 28px, `--st-thumb` 64px,
`--st-dial` 168px, `--st-dial-track` 10px.

### 10. Type
Fugaz One for the large text, Fraunces for the smaller text: the owner, 23 Nov, "i want to you to use Fugaz One font
style in combination with Fraunces on the smaller text", and asked which app, "Clips Funded only". Clips Funded
first; since 29 Nov Clip Factory uses the very same pair in the same roles (the owner: "the exact same font on the
exact same places", docs/CONTRACTS.md §59): its `--font-display` is this `--st-font-display`, its `--font-ui` this
`--st-font`, its `--font-mark` this `--st-font-mark`.

- `--st-font-display`: "Fugaz One", "Arial Black", "Helvetica Neue", system-ui, sans-serif. The **large** text:
  headings and titles (h1-h3, `.st-display` and the other display classes), the hero, the big stat numerals, section
  names, and anything about 20 px or larger. Fugaz One is one upright weight (400) with no variable axes. Its file
  maps å ä ö Å Ä Ö and – ’ … · ›, but not the minus sign − (U+2212) and only nine Latin Extended-A letters
  (Ł ł Œ œ Š š Ÿ Ž ž); its `unicode-range` is exactly the 226 code points it maps, and the next font in the stack
  draws every other character. A unit beside a big numeral ("videos", "seconds", 0.42em of it) is the smaller text
  of the pair, so Fraunces at every size, and so is an h3 at 15 px that only labels the list under it (Social
  accounts' "What TikTok allows for a second account").
- `--st-font`: "Fraunces", "Iowan Old Style", Georgia, serif. The **smaller** text: body, labels, buttons, chips,
  pills, captions, inputs, hints and toasts. Fraunces is variable: opsz 9-144, wght 100-900, SOFT 0-100, WONK 0-1,
  and it maps å ä ö Å Ä Ö and − – ’ … · ›. Here it runs with `font-optical-sizing: auto` (sturdy shapes at reading
  sizes), a weight of at least 400 (450 at 13 px and under), and `"SOFT" 0, "WONK" 0` wherever
  `font-variation-settings` is set (plain upright letters, no leaning "wonky" ones, for 6-8-year-old readers).
- `--st-font-caps`: the same family as `--st-font` (Fraunces). The short caps captions keep their `text-transform`
  and their `--st-track-caps` tracking.
- **Never changed:** `--st-font-mark` (the wordmarks stay Clip Factory's Times; the mark itself is drawn, §102), the "Clips Funded" wordmark (as it
  is today), the shell's workspace switch, and Clip Factory's toasts and the shell's own (the shell's `--font-ui`).
- **Toasts:** the shell draws every toast in its one `.toasts` box, outside `.stories-app`. The toasts Clips Funded'
  screens raise (its `ToastScope` in `App.tsx`, undo toasts too) carry the class `st-toast`, and only those are
  Fraunces: `glass-tokens.css` gives `.toasts .st-toast` the same `--st-font` stack as `.stories-app`
  (test/storiesStyles.test.ts keeps the two the same) and `st-end.css` sets them in it, at the shell's sizes and
  weights. A toast drawn inside `.stories-app` (Chat's "Deleted. Undo") is Fraunces like the rest of its text.
- **Numbers that tick:** neither face has tabular figures (no `tnum` or `lnum`), so `font-variant-numeric:
  tabular-nums` reaches only a fallback face. A number that changes while it is on screen gets a box as wide as its
  widest value, end-aligned, with a min-width in `ch` (0 is the widest digit in both faces): the progress percent
  (`.st-media__time`, 4ch), the reference player's time (`.st-ref-controls__now`, the length's clock), the AI's
  seconds (`.st-s-ai-secs`, one ch a digit and the " s") and Settings › Video's length (`.st-stg-length__value
  strong`, 2ch). What sits beside them never moves as they tick.
- **Loading:** both families are self-hosted from `web/public/fonts/stories/` on the app's own origin (no font CDN; the
  Mac and Windows app loads the deployed web app, so it gets them from there too) and precached by the service
  worker, each with its OFL licence text beside its files. The faces are declared once, in the main stylesheet
  (`web/src/styles/fonts.css`, both apps', §59; `index.html` preloads the Latin Fraunces and Fugaz One files), never
  in the chunk Clip Factory prefetches, so no face arrives while Clip Factory is on screen. No `--st-` name or `st-`
  class goes into the main stylesheet, so ci.yml's "Clips Funded is not in the main bundle" check still holds.
- **Sources and licences:**

  | family | for | designer | source | licence |
  |---|---|---|---|---|
  | Fugaz One | large text | LatinoType (2011) | google/fonts `ofl/fugazone`, from github.com/googlefonts/fugazone | SIL Open Font License 1.1, Reserved Font Name "Fugaz One" |
  | Fraunces | smaller text, caps captions | Undercase Type: Phaedra Charles and Flavia Zimbardi (2018-2020) | google/fonts `ofl/fraunces`, from github.com/undercasetype/Fraunces | SIL Open Font License 1.1 |

  Before 23 Nov, Clips Funded used Playfair (OFL) for all text and Jost (OFL) for the caps captions. Neither is
  used in Clips Funded' type any more, and their files are gone from `web/public/fonts/stories/`.

Sizes (unchanged; nothing goes under today's floors, the users are 6-8 years old): `--st-fs-hero` 34 → 72 px,
`--st-fs-h1` 32 → 56, `--st-fs-h2` 24 → 36, `--st-fs-h3` 20 → 26, `--st-fs-body` 17, `--st-fs-small` 15,
`--st-fs-chip` 14, `--st-fs-caps` 13, **`--st-fs-min` 13 px: the floor**, `--st-fs-num` 40 → 68 (big numerals),
`--st-fs-unit` 0.42em (the unit beside a numeral). Axes and weights (the names stay, rule 2; the values are in
glass-tokens.css §10): `--st-opsz-display` and `--st-opsz-num` 144 (Fraunces' largest optical size; Fugaz One has no
axes), `--st-wdth-display` 100% (neither face has a width axis), `--st-weight-display` and `--st-weight-num` 400
(Fugaz One's one weight), `--st-weight-body` and
`--st-weight-ui` (Fraunces: 400 or more, 450 or more at 13 px and under), `--st-lh-head`, `--st-lh-body`,
`--st-track-caps`.

### 11. Motion
`--st-dur-tap` 110ms, `--st-dur-hover` 160ms, `--st-dur-glide` 340ms, `--st-dur-enter` 420ms, `--st-dur-progress`
900ms, `--st-dur-look` 480ms, `--st-dur-celebrate` 1400ms, `--st-dur-wiggle` 240ms (all travel ones 0 under reduced
motion); `--st-ease-out`, `--st-ease-glide`, `--st-ease-progress` (slow start, fast middle, slow end),
`--st-ease-spring` (a press release and the done tick only).

### 12. Layers
`--st-z-stage` -1, `--st-z-nav` 40 (the shell's dock is 41), `--st-z-float` 60, `--st-z-burst` 70.

### 13. The logo (the shell draws it; Stories only sets its colours here, on `.stories-app`)
The mark is a shell element (the rename branch: `web/src/components/WorkspaceMark.tsx` and `web/src/styles/ws-mark.css`,
in Clip Factory's main bundle, where ci.yml forbids any `--st-` or `.st-`), coloured by the shell's four names:
`--ws-mark-tile` (flat cream tile #fff3e4), `--ws-mark-letter` (the espresso frame of the cut frame mark, CONTRACTS
§102, 14.6:1), `--ws-mark-dot` (the record light, #ff8a3d),
`--ws-wordmark` (#fff6ea; the rail's and the phone top bar's `.st-brand` words use it too). Their fallbacks in
ws-mark.css are these very colours written out (test/workspaceMark.test.tsx keeps the two the same), so the mark is
warm wherever it stands for Stories, also outside `.stories-app`: Clip Factory's round toggle that goes to Stories and
the start-up card. The toggle back to Clip Factory shows Clip Factory's real mark (WorkspaceMark `workspace="clips"`,
Clip Factory's own colours). The old `--st-mark-tile`, `--st-mark-letter`, `--st-mark-dot`, `--st-wordmark` are gone.
Also the shell's `--focus` and `--mark-cut` in Stories' colours.

## Classes

glass.css:
- `.st-glass`: a smoky warm translucent panel (card veil, inner top highlight, outer glow, thin light edge via
  `::after`, radius surface, `--st-text` words). Give it `position` other than static only if you must: it is
  `relative` already.
- `.st-glass--hero`: brighter edge and sheen, its own veil (`.st-lens` marks a hero for real liquid glass).
- `.st-glass--bar`: a bar something scrolls under (top bar, phone tab bar): its frost in every look.
- `.st-glass--float`: sheets, menus, toasts: the float veil, the most frost and the brightest rim.
- `.st-glass--tinted`: a colour-tinted tile (level 3: its colour asks for the owner); set `--st-tone-rgb` (for
  example `var(--st-mint-rgb)`).
- `.st-glass .st-glass` (a plain card inside a card): one level up (`--st-tint-raised`, `--st-sheen-raised`), painted
  over its card with no filter of its own: over the colours the hero's veil and `--st-raised-cover` more, and level 3's
  light; over a picture or the desktop only a lift of light
  (`--st-elev-raised-lift`, 0.06) and no veil of its own, so over white it is a step up from its card (0.041 to 0.059).
  Inside the hero the same. Anywhere inside a sheet, a bar, a tinted tile or a control it stays a plain card (its own
  measured veil over that parent), so its words, the muted ones too, keep 4.5:1 there (a lift alone over a sheet over a
  white picture left `--st-text-muted` at 4.19:1).
- `.st-glass--control`: a glass control or inactive pill (radius control, control fill, hover deepens).
- `.st-cream`: the solid cream surface with espresso words (the one highlighted card).
- `.st-plate`: the backing plate for loose words (rule 6).
- `.st-edge`: the thin light edge alone, for a surface with its own fill.
- `.st-lens` (a hero's mark), `.is-liquid` (+ `--st-lens-url`, from the lens code): real liquid glass (section 6).
- `.st-lens--tinted` (set `--st-tone-rgb` on it): a mark on a hero that says something (the cards that need the owner);
  it keeps its own coloured tint, liquid or not.
- `.st-display` (Fugaz One display, `--st-font-display`), `.st-caps` (Fraunces caps caption, `--st-font-caps`),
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
- `GlassPill({ active?: boolean; size?: "md" | "sm"; icon?: ReactNode; as?: "button" | "span"; children; …ButtonHTMLAttributes })`: active = solid cream, dark words; others glass. In a pick-one bar give each `role="radio"` and `aria-checked`, and keep the bar on `<Glide>`.
- `RoundGlassButton({ label: string; children /* the icon */; tone?: "glass" | "cream" | "accent"; size?: "md" | "lg"; active?: boolean; dot?: boolean; …ButtonHTMLAttributes })`
- `StatNumeral({ value: number | string; unit?: string; label: ReactNode; hint?: ReactNode; className? })`, plus `formatStat(value)`.
- `ArcDial({ value: number; max?: number /* 1 */; label: string; valueText?: string; size?: number; sweep?: number /* 240 */; children?: ReactNode /* the centre */; className? })`: `role="progressbar"` with min, max, now and words; plus `dialFraction(value, max)`, `knobAt(fraction, sweep)`.
- `Stepper({ value: number; onChange(next: number); label: string; min?; max?; step?; format?(n): string; onLimit?(); decreaseLabel?; increaseLabel?; className? })`: never disabled; at an end `aria-disabled` and `onLimit` (play the deny sound).
- `GlassToggle({ checked: boolean; onChange(next: boolean); label: string; id?; className? })`: `role="switch"`, orange when on.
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

## The navigation (CONTRACTS §101 S13, ADR-169; the phone's since §105, ADR-173)

`StoriesApp.tsx` draws one nav, the shell's choice (`stories/nav.ts`, from `<html data-nav>`), and marks the root
`data-st-nav="tabbar | rail | sidebar"` and `data-st-fold` (the 80 px rail). `st-frame.css` keys every nav rule on
those, never on a width of its own. Phone: `.st-tabbar` (56 tall, icons only: each `.st-tabbar__item` a 48 px circle
named by its `aria-label`, `.st-tabbar__lens` is what the Glide slides to, `.st-tabbar__dot`), with an even 0.65 grey
under its glass, and `.st-circle` (Chat); `.st-more` a small menu over the bar's row, four `IconTile` 40 tiles a row. Tablet and
computer: `.st-rail` with `.st-rail__top` (`.st-rail__fold`, the brand), `.st-rail__group` (a section's name),
`.st-rail__item` (`.st-rail__dot`, an `IconTile` 28, `.st-rail__label`); `.st-rail.is-folded` is the rail;
`.st-railsheet` the tablet's sheet. Sizes are the `--st-nav-*` tokens of section 14.

## The background (look.ts, foundation)

`useStoriesBackground(root, active)` is StoriesApp's one call. Stories' own setting in `cf.stories.prefs` (`more`):
`look.mode` (`see-through` | `picture` | `colours`, default `colours`), `look.strength` (`clear` | `frosted`),
`look.colours` (1-3 hex, default Ember `#1c130e #e2621f #ff9a45`; presets Ember, Rose, Lagoon), `look.glass` (a device
override for checks); the picture in its own `cf.stories.picture` (shrunk to at most 1920 px, JPEG). Never Clip
Factory's `cf.prefs` or `cf.background`. Readers and writers: `useStoriesLook()`, `storiesLook()`,
`setStoriesLook(patch)`, `setStoriesPicture(url | null)`, `veilsFor(look, glass?, tier?)`, `lookKind(look)`,
`glassTier(env)`, `useReducedTransparency()`, `LENS_BUDGET`, `THEME_COLOUR` (#1C130E, for the shell to adopt with its
theme-colour tests). Settings › Look is `settings/LookSection.tsx`, its own page `/stories/settings/look` (the
last section pill since 23 Nov 2026; this device's own choices, like Sounds and motion on Storage).

**The stage is worked out exactly.** `STAGE_LIGHTS` is what glass.css draws (a light strip at the right edge, amber
high right, copper low left, a darker corner behind the page heads, a warm haze; test/storiesLens.test.ts holds the
CSS and the list together, e2e/stories-glass.spec.ts the drawn pixels and the model). `stageAt` is CSS's gradient
maths; `stageSpots(colours)` the lightest pixel over `STAGE_WINDOWS` (320 × 568 to 3440 × 900). Ember's lightest is
0.118 luminance, so loose words need no page veil (every ink at 4.5:1 or more). Colours too bright to read on get a
page veil instead, worked out the same way. Change a light: change both, and the test tells you if a word drops.

**The dim is worked out the same way.** `DIM` is what each glass's `brightness()` makes of the backdrop (`KIND_DIM`:
cards, heroes, tinted tiles and the rail `glass`; bars, plates and sheets `over`; 1 in every look),
`filtered(under, dim, saturate)` what the filter shows. Over the colours `veilsFor` lays every glass over every
lightest spot as its filter shows it, at its top: its words, a control's words on it (hovered, the cream lift
`CONTROL_LIFT`; at rest on a sheet and a tinted tile, whose light or tone and the lift are brighter than a thin veil
carries), a card's hints, a card inside it, and a cream card or the action under a bar or a sheet. Over a picture the
drawn veils are `PICTURE`, main's.

**Solid glass comes from here.** The veils are inline on `.stories-app`, so they beat every stylesheet rule; for
reduced transparency (and `look.glass` solid) `veilsFor` itself returns `--st-veil-solid` for every glass (page 0.9
over a desktop or a picture). glass-tokens.css's `@media` only covers the first paint. The hook follows the device's
setting live.

## See-through (23 Nov, the owner: "make sure everything is more see through in a liquid glassy style")

How much of what is behind shows through each glass (look.ts `showThrough`): (1 − page veil)(1 − veil − its light) ×
its dim. The light (cream, 2.5 % on the rail to 20 % on a sheet, `ELEVATION`) takes its share from what is behind
(`lit`), so it counts; a black and white edge behind a glass reads exactly this much through it (main, over a white
desktop: the rail 0.075, a card 0.118, a hero 0.14). The first pass of this work (ccc3cb1c) counted only 1 − veil and
dimmed every glass: over Ember that showed about as much as a thinner veil alone (the rail 0.57 either way) but put a
32 px filter on every card, and over a picture and on the sheets it showed less than main. Main (6e737671) → now:

| look | rail | card | hero | tinted | bar | sheet | filter on the cards, heroes, tiles and rail |
|---|---|---|---|---|---|---|---|
| Colours › Ember | 36 → 57 % | 38 → 50 % | 33 → 40 % | 27 → 30 % | 21 → 27 % | 8 → 10 % | none (as main) |
| Colours › Rose, Lagoon | 36 → 58 % | 38 → 50 % | 33 → 40 % | 27 → 30 % | 21 → 27 % | 8 → 10 % | none |
| Colours › the owner's own (white: a 0.70 page veil) | 11 → 19 % | 11 → 16 % | 10 → 13 % | 8 → 10 % | 6 → 8 % | 2 → 3 % | none |
| Frosted in a browser or on a phone (Ember under the 0.30 frost) | 25 → 56 % | 26 → 48 % | 23 → 39 % | 19 → 28 % | 15 → 19 % | 6 → 8 % | none |
| a picture | 7.5 % | 11.5 % | 14 % | 13 % | 14 % | 6 % (unchanged) | the lens, no blur (CONTRACTS §63) |
| See-through Clear (the desktop) | 7.5 % | 11.5 % | 14 % | 13 % | 14 % | 6 % (unchanged) | none (nothing can bend the desktop, §60 L10) |
| See-through Frosted (under the 0.30 frost) | 1 → 5 % | 8 → 9.5 % | 11 → 12 % | 8 → 11 % | 11 → 12 % | 6 % | none (§60 L10) |

Over a white desktop or photo the top layer (a sheet) is at its AA floor and every level under it is the light's order
(+0.015 a step) thicker, so See-through Clear and a picture keep main's veils (one step thinner left a sheet a hair
under the step above a raised surface as the page draws it). Clip Factory's window Clear keeps main's 0.73 + 0.05 for
the same reason, so both apps take the same trade-off. Solid glass (reduced transparency) is unchanged: 0.96, no
filter.

## Measured (22 Nov, the foundation's figures and glass classes in the mock app, e2e/stories-glass.spec.ts)

23 Nov, with the logic of light (5a): the same spec still finds every word at 4.5:1 or more over all seven
backgrounds at 375 and 1440 px (the light takes its share from the backdrop, so over white nothing gets lighter);
test/storiesLight.test.ts works every surface out at its top and bottom over every look's lightest pixels.

23 Nov, the thinner tint (See-through above): the table below is still 22 Nov's; test/storiesLight.test.ts holds every
word on glass at 4.5:1 or more at the top and bottom of every surface over Ember's lightest spot, a white desktop and
a white picture, a hovered control too (over a white desktop 6.2:1 in Clear and 5.8:1 in Frosted, a control's 5.1:1
and 4.9:1, as before). e2e/stories-glass.spec.ts measures the pages again.

Every word against the lightest and the darkest pixel behind its own glyphs, at 375 and 1440 px, Chromium (liquid):

| background | worst word |
|---|---|
| Colours › Ember | 6.0:1 (orange caps on cream; every word on glass 6.9:1 or more) |
| a white picture | 5.3:1 (`--st-text-muted` on a card) |
| a busy picture | 5.4:1 |
| See-through, Clear, over a white desktop | 6.0:1 |
| See-through, Clear, over a busy desktop | 5.5:1 |
| See-through, Frosted, over white or busy | 6.0:1 |
| reduced transparency over a busy picture | 6.0:1 (solid glass, no backdrop filter) |

Not the foundation's, for the shell: the brand wordmark in the phone top bar measured 1.1:1 over a busy picture or a
busy desktop and 3.8:1 in the rail over a white picture with today's (old) rail. The phone top bar needs its
`.st-plate` (or `.st-glass--bar`) and the rail `--st-tint-rail`. Nothing blurs behind glass any more (CONTRACTS §63);
the veils are planned for a white pixel behind, so words hold over the sharp, bent backdrop too.

## Dimension tokens on `.stories-app` (2026-11, dimensional pass)

Lengths only: colours, glass recipes and fonts stay as above. The token file is `web/src/styles/dimensions.css`;
Clip Factory's values are on `:root`, Clips Funded's overrides sit on `.stories-app` beside the `--st-*` tokens.

* **Radii:** `--r1` 20 (sheet, lead panel), `--r3` 14 (control), `--r5` 20 (card, panel), `--r8` 10 (small tile). The
  pill (`--r4`) and the tiny 6 (`--r9`) are shared. Clip Factory's rounder 34 / 18 / 26 / 12 never leak in.
* **Derived radii re-resolve here:** `--r2` and `--r6` = 20 - 0 - 6 = 14, `--r7` = 14 - 4 = 10, `--r10` = 8,
  `--r11` = 16. They match `--st-r-control` and `--st-r-inner`.
* **Border:** `--b` is 0 here (the 1.5 px edge is painted inside the box); `--bw` stays 1 px so shared Clip Factory
  parts (Toasts, Sheet, Dropdown) never lose their line.
* **Concentric rule:** inner radius = outer radius - inset (border plus padding). Fix a nested corner only when the
  child truly hugs the corner (its edge is within 2x the inset of the parent's corner). A free-standing button
  (14 in a 20 card with 12 to 16 padding) keeps its radius.
* **The workspace switch and Live chip use shared tokens** (`--r-ws` 18, `--r-ws-in` 14, never overridden), so they
  stay pixel-identical in both apps (CONTRACTS section 45.38).
* Snap only values the spec lists (2 px or less of visual change); never shrink a touch target (44 minimum, 48 on
  phones where the spec says).

## One grey glass (CONTRACTS §63 G14)

* Every surface is Clip Factory's Money pane: `--st-veil-one` is `--glass-smoke` (0.80 of grey 44), laid flat under
  the same thin top light (`--st-sheen-top`, 14 px; plates `--st-sheen-plate`, 8 px). No elevation ramp under the
  words, no per-level veil, no `brightness()`, no `saturate()` (`--st-dim` 1, `--st-saturate` 1).
* Sheets, menus, pickers and toasts (`--st-tint-float`) and the bars' shade are one denser fixed level,
  `--glass-smoke-over` 0.88.
* Rows and nested groups are `--st-tint-row` (the lighter grey), never a dark well; wells only for text fields and
  tracks. The chosen pick-one pill and the current series choice add bone 0.08 over the row, so they are clearly
  lighter. Loose on a picture, `--st-cream` is the smoke with bone 0.10 (`--st-selected` 0.16).
* Words are always the light ink: `--st-text-amber`, `--st-coral-ink`, `--st-mint-ink`, `--st-sky-ink` and
  `--st-sun-ink` are `#fffaf2`. Chips with a tinted fill keep a hue through `--st-chip-amber`, `-coral`, `-mint` and
  `-sky`. Coloured status tags (`.st-s-tag--sun|coral|mint|sky`) carry dark words (`--st-on-accent`).
* Rows and text links take only a faint neutral light on hover, `--st-hover-light` (white 0.07), eased.

