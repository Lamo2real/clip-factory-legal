## Components

Every shared part and its look.

| Component | Notes |
|---|---|
| Button (primary) | Vermilion glass pill, icon + white text, 48 px tall minimum. One per screen. (The update bar's Reload is the app's own primary choice and is colourless: a liquid-glass lens, below.) |
| Button (secondary) | Glass pill with a bone outline and bone text (the reference's outlined circle-arrow). |
| Button (quiet) | Text only with an underline on hover. |
| Card | Glass, `--r3`, padding 16–24 px, `min-width: 0` so children can shrink. |
| Hero card | green glass, display headline with swash, primary CTA. |
| Stat block | Three numbers with labels, tabular figures. |
| Link input | Large pill input, shows the detected platform icon (YouTube, Twitch, Kick) as you type. |
| Upload drop zone | Dashed glass area, drag and drop on desktop, tap to pick on phones, progress bar while uploading. |
| Job progress | The ten steps as a vertical list with status icons; the running step pulses; the overall progress bar on top. |
| Clip card | 9:16 cover with play, hook, moment-type chip, score, duration, checklist summary. In Library it shows total views when measured and its whole top (cover and hook, never just the one-line hook) opens the clip's [performance page](#clip-performance-page); its post rows list the platforms in the one app-wide order and use the clip page's status words ("Posting", "Waiting for connection"); in Review a kept clip shows "See how it does". |
| Clip review | Vertical player, checklist, **Upload to** chips (only places that are set up; any number on; §33), **Use my settings** (one big soft-fill button; done: bone with a check, "Your settings are on"), one collapsed row per chosen place with its words and options (§36; no caption tab bar, no second place picker), Upload (primary, "Upload to 4") and Throw away (ghost). A row whose caption is too long says so in vermilion ink. Two columns from 560 px (tablet) and 820 px (computer) of card width, with the video held in the middle of the screen while its card is on screen, then leaving with its card (CONTRACTS §104); once Throw away and Keep wrap, each fills the row. Overlays opened from a card (Post to TikTok, the small confirm sheet) are drawn on `document.body`, trap Tab and give the focus back on close (CONTRACTS §12.4, §17.8). |
| Skill row | Glass row that opens the skill's page: icon, title, description (two lines), **Always used** badge (green, on every row) and **Built in** badge, then where it came from in words (never ".md" or a size): "Written by you · Changed 16 Nov", "From a file · Changed 16 Nov", "From a file with extra files · Changed 16 Nov" (a `.zip`; its page says "From a file with {n} extra files") or "Comes with Clip Factory". No switch, no delete on the row. See [Skill pages](#skill-pages). |
| Toggle, select, inputs | 16 px text, glass background, vermilion focus ring `outline: 2px solid var(--vermilion); outline-offset: 2px`. |
| Toast | Glass, top on desktop, above the tab bar on phones, auto-hides after 4 s, `role="status"`. The Undo toast stays 8 s and shows a shrinking ring around its Undo button. |
| Empty state | One line of serif italic, one plain sentence that names the button to tap, one action. |
| Job status pill | Waiting (neutral), Working (green), Ready (ink), **Didn't work** (vermilion, never "Failed"), Canceled (neutral). The job's own error sentence says how to fix it and is shown in full, in the Jobs list too. |
| Error | Plain sentence, what to do next, and a Retry when possible. A screen that crashes while drawing shows "Something went wrong on this page" with **Try again** and **Go home** (the app around it stays); never a blank page. |
| Get the app card | See [Get the app card](#get-the-app-card). |
| Update bar | See [Update bar](#update-bar). |
| Platform stack | Glass card per platform on the clip page: mark, status chip, big number, only that platform's metric rows, sparkline, "Open on …". See [A platform stack](#a-platform-stack). |
| Performance lines | Decorative SVG Béziers from the preview to each stack, drawn in once. See [The lines](#the-lines). |
| Star toggle | "Best this week": green glass toggle, star icon + words, ≥ 48 px, `aria-pressed`. Never vermilion. |
| Setup to-do list | Glass column at the top right from 1440 px, a 48 px glass pill "Set up posting 2/5" on a glass bar below that; a row per platform with **Set up** and **Skip**; gone with "All set!" when each one is ready or skipped. See [Set up posting](#set-up-posting). |
| Ask launcher | green glass pill "Ask" with a sparkle (desktop) or a 56 px icon-only circle (phones). Never vermilion. See [Ask Clip Factory](#ask-clip-factory). |
| Ask panel | Glass, non-modal dialog; answers with numbered steps and up to two buttons. See [Ask Clip Factory](#ask-clip-factory). |
| Spotlight ring | bone ring with a soft vermilion glow around the control a help button points at; fades over 2.4 s; a still ring with reduced motion. |

### Clips Funded's reel parts (CONTRACTS §101, ADR-168)

The twins of Clip Factory's reel parts, in `web/src/stories/glass/reel/` on Clips Funded's own tokens
(`stories/styles/glass-tokens.css` section 14) and its own accent `--st-accent` `#FF8A3D`.

| Token | Value | Use |
|---|---|---|
| `--st-font-num` | "JetBrains Mono Variable", "JetBrains Mono", then the Fraunces stack | figures, step numbers, counts, timecodes, scores, tags, tab labels, tiny captions; never titles or body |
| `--st-num-figures` | `tabular-nums lining-nums` | on every mono use |
| `--st-num-track` | `-0.02em` | on every mono use without a tracking of its own (§105) |
| `--st-fs-tab`, `--st-fs-cap` | `--st-fs-min` (13 px) | tab labels; captions, tags, counts |
| `--st-fs-meta` | 14 px | figures in rows, `03/05` in rows |
| `--st-fs-title` | 22 / 24 px | card and sheet titles (Fraunces 600) |
| `--st-fs-stat` | 48 / 56 px | a CountStat figure (mono 600) |
| `--st-fs-slate` | 40 / 56 px | the slate's step number (mono 800, the accent) |
| `--st-fs-stamp` | 22 / 28 px | the stamp's word (mono 800) |
| `--st-dot-off` / `-done` / `-now` / `-fail` | cream 0.4 / the light ink / the accent / coral | step dots (a fill, never a ring) |
| `--st-accent-plate` | `rgb(46 22 6 / 0.92)` | under the accent tag and the stamp |
| `--st-accent-light` | `#FFB27A` | the accent's small words |
| `--st-glow-pick` | `0 0 18px rgb(var(--st-accent-rgb) / 0.45)` | the pick's one flash (opacity only) |
| `--st-slab-top` / `-side` / `-front` / `-lit` / `-sweep` | cream 0.10 / 0.05 / 0.03, accent 0.9, white 0.22 | the IsoSlab's faces and its light |
| `--st-g1` … `--st-g16` | 4 … 64 px | the 4 px grid for new parts |
| `--st-dur-pop` / `-arrive` / `-count` / `-flash-hold` / `-fade` / `-sweep` | 140 / 200 / 750 / 400 / 360 / 1200 ms | the reel's moves (0 in calm motion) |
| `--st-stagger-list` / `-hero` | 60 / 120 ms | build-in waves (0 in calm motion) |
| `--st-ease-count` | `cubic-bezier(0.25, 1, 0.5, 1)` | the count-up |
| `--st-nav-bar-h` | `56px` | the phone tab bar of icons only, and Chat's round button beside it (CONTRACTS §105) |
| `--st-nav-bar-bottom` | `max(8px, calc(env(safe-area-inset-bottom) - 10px))` | the bar's lift: 24 px on an iPhone 17 |
| `--st-nav-bar-gap` | `8px` | between the bar and the round button |
| `--st-nav-lens-w` / `-h` | 48 / 48 px | a tab's round hit area and its sliding lens |
| `--st-nav-dot` | `4px` | the accent dot under the chosen tab's icon |
| `--st-rail-dot` | `6px` | the accent dot left of the chosen page in the rail and the sidebar |
| `--st-nav-row` | `44px` | a sidebar row (40 in a short window) |
| `--st-nav-rail-row` | `64px` | a rail row: its tile, then its word (54, then 48, in a short window) |
| `--st-bar-room` | `calc(var(--st-nav-bar-h) + var(--st-nav-bar-bottom) + 32px)` | the page's room under its end on a phone: 32 px of air over the bar |

| Part | Notes |
|---|---|
| StepDots | One dot a step, `role="img"` with "Step 3 of 11: …"; the figure or the step's name always beside it. |
| SlateHeader | Dots, the accent step number (hidden from readers), the icon tile, the title, one caption; a row form. |
| CountStat | Counts up once a session per stat (750 ms), the moving figure hidden, one line with the final value. |
| IconTile | 28 / 40 / 44 / 56 / 96, the glass row step, no edge. |
| Tag | Mono, never a button; one accent tag a view. |
| Stamp | `POSTED` or `MADE`, a plate and its word, no border, hidden from readers, gone after 1.4 s. |
| BuildIn | Arrives only with data, capped at 8, never on a page change; same items, nothing moves. |
| PickOne | Pick one (radiogroup) or pick any (checkboxes); the chosen lifts with an accent dot and one flash; only the others' covers dim. |
| IsoSlab | Empty, loading (the only loop, while loading) and done (a tick). |

Clips Funded's navigation per device (CONTRACTS §101 S13, ADR-169) is the same anatomy as Clip Factory's (§98) in its
own accent, chosen by the shell's one `<html data-nav>`: on a phone the 62 px floating bar (Home, Ideas, Make, Review,
More, each with its mono word) and Chat in the round button beside it, More a grid of 44 icon tiles; on a tablet the
80 px rail (a 28 tile with its word under it, the fold opening the whole sidebar as a sheet); on a computer the 252 px
sidebar in sections (Make, Check, Talk), folding with Clip Factory's own fold. The chosen page has the lens and a 6 px
accent dot.
