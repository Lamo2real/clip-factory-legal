## 101. Clips Funded: the reel look's tokens and parts (owner request 2026-12-16)

The owner, 2026-12-16: "make sure to use the same UI and UX and animations as the video but make sure its tailored
towards my app and add a navbar if its for iphone 17 and other monitors should use side bar or top bar make sure its
using the skills we have installed this week and all other skills as well. And the UI and the UX should follow and use
the skills that I have in order to make it as good as possible and un-AI sloppy as possible. It should be really
professional, like a meta developer has developed it."

Clips Funded's half of the reel look's foundation: its tokens and its own parts, the twins of Clip Factory's (§98),
on its own accent `--st-accent` `#FF8A3D` (kept, ADR-76). Nothing changes on screen yet: no screen uses the parts
until the Clips Funded shell and page packages. Additive only: no route, stored shape or AWS resource changes, and
every internal `stories` name stays (ADR-85). Wins over nothing older; §79's motion family and §63 G14's one grey
glass hold.

- **S1. Tokens** (`stories/styles/glass-tokens.css`, section 14, on `.stories-app`):
  - Figures: `--st-font-num` "JetBrains Mono Variable", then "JetBrains Mono", then Clips Funded's own Fraunces
    stack; `--st-num-figures` `tabular-nums lining-nums` on every use. Only for figures, step numbers, counts,
    timecodes, scores, tags, tab labels and tiny captions; never for titles or body text. The font itself is the
    shell's (loaded once by the app entry, §98), so nothing new loads on the first slide in (§45.38 S3).
  - Sizes: `--st-fs-tab` and `--st-fs-cap` are `--st-fs-min` (13 px, Clips Funded's own floor, never lower);
    `--st-fs-meta` 14; `--st-fs-title` 22 / 24; `--st-fs-stat` 48 / 56; `--st-fs-slate` 40 / 56; `--st-fs-stamp`
    22 / 28 (phone / 1024 px and wider).
  - Colours: `--st-dot-off` cream at 0.4 (3:1 as a mark on the glass over the stage, measured), `--st-dot-done` the
    light ink, `--st-dot-now` the accent, `--st-dot-fail` coral; `--st-accent-plate` `rgb(46 22 6 / 0.92)` with
    `--st-accent-light` `#FFB27A` as the accent's small words (4.5:1 and more over the stage and over a white
    picture); `--st-glow-pick` `0 0 18px` accent at 0.45, the only reel glow, a fixed size whose opacity flashes once.
    The slab's faces and light are tokens too (`--st-slab-*`).
  - The 4 px grid `--st-g1` to `--st-g16`, and motion: `--st-dur-pop` 140, `--st-dur-arrive` 200, `--st-dur-count`
    750, `--st-dur-flash-hold` 400, `--st-dur-fade` 360, `--st-dur-sweep` 1200, `--st-stagger-list` 60,
    `--st-stagger-hero` 120 ms, `--st-ease-count` `cubic-bezier(0.25, 1, 0.5, 1)`. Both calm switches (the device and
    Clips Funded's own Motion switch, `html.reduce-motion`) set every one of them to 0.
  - Radii come from Clips Funded's own scale only (its style test): tiles 28 `--st-r-tiny`, 40 and 44
    `--st-r-inner`, 56 `--st-r-control`, 96 `--st-r-surface`; the tag `--st-r-round`; the stamp `--st-r-tiny`.
- **S2. StepDots.** One dot a step (8 px, 10 from 1024 px; 6 in the row form), done, now, off or failed. `role="img"`
  with "Setup, step 3 of 11: Connect Instagram"; never the only carrier (03/11 or the step's name is beside them).
  Only the dot that becomes current moves.
- **S3. SlateHeader.** Dots, 36 / 40 px, the step number `03/11` in the accent (the light ink in a picture or the
  see-through window), the 44 / 56 icon tile, the title (Fraunces 600) and one mono caption of at most 6 words. The
  number is hidden from readers (the dots read the step). Left aligned; centred only in a hero or an empty state. The
  row form: the small dots and `04/06` on one line, then the title and one status word. It builds (tile +120, title
  +200, caption +260 ms) only when asked.
- **S4. CountStat.** A mono label, the figure (mono 600) and one change line with its arrow and its words. No
  sparkline, icon or mini bars. It counts up from 0 the first time it is seen, once a session per stat (session
  storage `cf.st.reelSeen`), in 750 ms on the ease-out quart, dim (0.45) at its start; later values count from the
  old one. The moving figure is hidden from readers; one hidden line says the final value ("Views: 18,600").
- **S5. IconTile.** 28, 40, 44, 56 or 96, the glass row step (`--st-fill-control`), no edge, no shadow; hidden from
  readers unless it is given a name. Pressed with its button: 0.97.
- **S6. Tag.** 28 tall, mono, the glass row step; the one accent tag of a view is the plate and the accent's light
  words. Never a button.
- **S7. Stamp.** `POSTED` or `MADE`, never an exclamation mark. A plate and its word only, with no border in any state
  (the no-edges tests read the CSS without running it); rotated −8°, in 200 ms after the cheer, out as the
  celebration ends (1.4 s), then `onDone`. Hidden from readers (the toast says it). At most one a view, beside the
  celebration, never over the button that caused it.
- **S8. BuildIn.** Cards arrive (opacity and a 12 px rise, 200 ms) 60 ms apart (hero 120, recap all at once), the 8th
  and every later one together. Only when data arrives: the first load when its owner passes `play`, then a new item
  alone. Never on a page change, a tab switch, a filter or a sort; a render with the same items does nothing and an
  arrived item keeps its place (never replayed or cut).
- **S9. PickOne.** Card sets (ideas, characters, vehicles, a Review's platforms). Pick one is a `radiogroup` of
  `radio`s, one Tab stop, the arrow keys move and choose (`roving.ts`); pick any (`mode="any"`, Upload to stays pick
  any) is a `group` of `checkbox`es whose arrows only move. Space and Enter pick as every button does. The chosen
  card lifts to the lighter grey glass (`--st-selected`) with a small accent dot at its top right, and its glow
  flashes once (140 in, 400 hold, 360 out; none in calm motion). In pick one the others' covers
  (`.st-reel-pick__cover`) dim to 0.6; their words never dim, because a whole card at 0.6 over a white picture would
  drop its words under AA (measured). Small pick-one bars keep Glide.
- **S10. IsoSlab.** Three isometric layers (the script, the scenes, the video), `role="img"` with its words. Empty: still,
  in the glass's own greys. Loading: `aria-busy`, the layers arrive 120 ms apart, the top one fills with the accent
  and a light sweeps across it, the only loop, and only while loading (a still lit layer in calm motion). Done: the
  sweep stops and a tick draws.
- **S11. Apart.** The parts live in `web/src/stories/glass/reel/`, their CSS in `stories/styles/st-reel.css`
  (loaded by `stories.css`), and import nothing of Clip Factory's reel parts (`web/src/components/reel/`).
- **S12. Not twinned here:** FillGrid and BeatBars (Clip Factory's figures for its moments and money) and the hero
  figure size. A Clips Funded screen that needs one adds its twin with the screen.
- **Checks:** `web/test/storiesReelParts.test.tsx` (roles, labels, calm motion, the count's 750 ms ease and its once
  a session, the build-in's cap and stillness, the pick's keys, the measured contrast); `storiesStyles.test.ts`,
  `storiesGlass.test.tsx`, `storiesLens.test.ts`, `storiesMotion.test.tsx` and `shellApart.test.tsx` unchanged.
  Spec sheet: `docs/design/reel/clips-funded-parts.html`.
- **S13. The navigation per device** (`StoriesApp.tsx`, `stories/nav.ts`, `st-frame.css`; ADR-169). The same three
  navs as Clip Factory's (§98), by the shell's one choice on `<html data-nav>` (`tabbar`, `rail`, `sidebar`; with
  none, the shell's own rule from `lib/navClass.ts`: size and pointer, so a phone on its side keeps the phone's bars). Clips Funded never measures the window itself, so the two
  apps draw the same nav and the workspace switch stays where §45.38 S1 to S5 put it.
  - **Phone (`tabbar`).** A floating glass bar 62 tall (`--st-r-round`, no blur, no tint),
    `bottom: max(8px, safe-area-bottom − 10px)` (its top at 788 on an iPhone 17), sides 16 or the safe area, ending
    8 px before a 62 px round glass button. Five tabs, each icon with its mono word (13 px, Clips Funded's floor):
    **Home** (the Dashboard), **Ideas**, **Make** (Production; the page keeps its name), **Review** (its waiting count
    kept) and **More**. The round button is **Chat**, Clips Funded's own helper, where Clip Factory has Ask (Clip
    Factory's Ask is never shown here, §45.16.2). More is a modal sheet (focus inside, Escape and the shade close it,
    focus back to More): a grid of three, a 44 icon tile with its word, Characters, Vehicles, Series, Library,
    References, Social accounts and Settings. The chosen tab has the sliding lens (52 × 54) and a 6 px accent dot 4 px
    over its icon. Under 360 px the button is 56 and the words a touch tighter; they never go. On its side (a phone 500
    px tall or less) the bar is 48 tall with the icon left of its word. The page keeps `--st-bar-room` under its end,
    and every control in it that much scroll margin. The phone top bar is unchanged: the brand, the switch, no band;
    its plate shows only over a picture or the desktop, where its words need one. On its side (an iPhone 17 at 874 ×
    402, `tabbar` though 768 or wider) the switch stays in that top bar and the shell's dock gives way
    (`WorkspaceDock.tsx`), so the switch is always on screen.
  - **Tablet (`rail`).** The 80 px rail: a 28 icon tile with its word under it (rows 64, then 54 and 48 in shorter
    windows, where the list scrolls with its fade), short words where the name has no room (Home, Cast, Make, Refs,
    Social; read as "Home, Dashboard" and so on, and the full name in the tip). It starts folded, by the one remembered
    fold both apps read (`prefs.sidebarCollapsed`, as Clip Factory's §98.3 N4), so the shell's switch over it is the
    folded one and fits inside the rail (§45.38 S1, S2). Folded, the fold button opens the whole sidebar over the page
    as a modal sheet with a shade; once the owner opens or folds the column himself, his choice holds.
  - **Computer (`sidebar`).** The 252 px sidebar: the fold button where Clip Factory's is, the brand, then the pages
    in sections: Dashboard, **Make** (Ideas, Characters, Vehicles, Production, Series), **Check** (Review, Library),
    **Talk** (Chat, References), then Social accounts and Settings. Rows 44 (a 28 tile, the word in Fraunces). Where the
    sections' names no longer fit (under 670 px of the list's room) the sections keep only their air, so the rows stay
    44 px targets down to 566 px of room (all twelve at 1440 × 900); only below that are they 40. It folds to the 80 px rail with Clip Factory's own remembered
    fold, because the shell's switch over both columns follows that one choice. The chosen page: the lens and the 6 px
    accent dot left of its tile (it replaces the dot at the row's right).
  - Every one of the twelve pages stays one or two taps away in every nav. Page changes stay still; the lens is the
    only thing that moves (Glide, calm in calm motion).
  - **Checks:** `web/test/storiesReelNav.test.ts`; `storiesLight.test.ts`, `storiesShellRound5.test.tsx`,
    `storiesLooseWords.test.ts`, `e2e/stories-shell.spec.ts` and `e2e/stories-rail-room.spec.ts` changed on purpose
    to the new rules (same checks, the new rows, sections and tabs).
- **S14. Dashboard, Setup and Production** (`screens/Dashboard.tsx`, `Setup.tsx`, `Production.tsx`,
  `studio/StepTrack.tsx`; `st-dashboard.css`, `st-setup.css`, `sd-production.css`). The reel parts (S2 to S6) on the
  three pages where Clips Funded has steps. Every tile, row, fold and button these pages had stays (§45.16.3,
  §45.16.5, §45.29, §45.34, §96); only how they look changes.
  - **Dashboard.** The four counts are count stats of unequal widths: **Views** wide (it leads the row: half of it
    from 640 px, the whole row on a phone), then **Made**, **To review** and **Posted** compact, each with one caption
    ("videos", "from 3 posts" or "No numbers yet"); the figures count up the first time they are seen (calm: at once)
    and stay on one line in their tile at any length. Made, To review and Posted open their pages as before. How the
    videos do shows likes, comments and shares in one row, its note kept (the views are the wide count, so no number
    shows twice). Each **Needs you** row is short: a 40 icon tile (the platform's mark), a short title ("Reconnect
    TikTok", "Change the X account" on an account's row and on a video's post that an account stops, Clip Factory's
    own or one to connect again; else the video's title), the account it is about in a mono caption wherever posting
    or reconnecting is offered ("Clips Funded · 1 post waits", "YouTube · Clips Funded"; "no account yet" only when
    there is no such account), and its way on. The server's sentence (what stopped and how to fix it) is **always on
    the row** of a post or an account, never folded (CLAUDE.md: never drop which account, an error or its fix; hard
    rule 1); only a check's or a design job's words wait in the row's **More** fold. The §96 order stays (Open, Try
    again, Fix it on the right); the row's main way is a glass button and the others are quiet. The shell's Needs you
    bar on every other page has the same anatomy: the icon tile, the title and caption, what is wrong on its own line
    and the how in its How fold (on a phone the how waits on the page Fix it opens). Needs you's count is a
    neutral chip (no orange, no glow). The setup card is the **slate**: one dot a step counted (each its own state, done in the
    light ink, the next step lit; a progress bar read "2 of 11 done"), the next step's own number (`03/11`, as the
    setup's "Step 3 of 11") in Clips Funded's accent (the light ink over a picture or the desktop), the next
    step's 44 tile (a platform step shows its mark), its name as the title, one mono caption ("Clips Funded's own
    account" on a platform step, else "Set up Clips Funded"), and **Carry on** (Start the setup, Finish) as a solid
    fill in the light ink with espresso words and no glow. A step done while it is on screen still bursts from the
    dots (§79 C10). **Being made now**: a slate row per video (Pip at work, the title, the eight step dots read "its
    title, step 4 of 8: Animate", `04/08 · Animate`, the eased progress bar with its percent as before, one word
    "Working"). Connected accounts, How the videos do and Next video use the same mono figures as the counts (one
    number face a page). Tile titles have no icons. The page head has
    no lede.
  - **Setup.** The head's ArcDial becomes the step dots (one a step, each its own state, the open step lit; it keeps
    `.st-ring` and its words "2 of 11 done") over the open step's number (`03/11`, the same as "Step 3 of 11") in the mono figures and the light ink (the step's own main button is the one orange thing),
    then **Set up Clips Funded** on its own line, its line and Do this later. The step's icon is a 44 icon tile;
    "Step 3 of 11" is a mono caption in sentence case; the step list's numbers are mono, and the open step's mark is
    the light ink with no glow.
  - **Production.** A video's page opens on the slate instead of the ArcDial: the eight step dots (the working one
    in the accent, a stopped one coral), `04/08` (the step it is on; in the accent only while no orange main button
    shows beside it) and the step's name; the media row keeps its bar and percent and every action. Each video in the
    list shows the slate's row form: the eight dots and `04/08` (StepTrack `slate`), the eased bar and the now line
    only while it is being made or stopped. Every step's name and state stays for readers. Pip at work stays.
  - Conflict kept, not changed: the contract's eight production steps stay (the direction drew six); the setup's
    eleven steps stay. ArcDial stays in `glass/` for Chat and Social accounts.
  - **Checks:** `storiesDashboardGlass.test.tsx`, `storiesDashboardNeeds.test.ts`, `e2e/stories-shell.spec.ts`,
    `e2e/stories-social-glass.spec.ts` (the setup head) and `e2e/stat-one-line.spec.ts` (the counts) changed on
    purpose to the new parts (same checks); `storiesSetup*`, `storiesStudioScreens`, `storiesJobPercent`,
    `storiesKidProofG5`/`G6`, `storiesSeparateAccounts` and `storiesTikTokMac` unchanged.
- **S15. Picks and Review** (`screens/Ideas.tsx`, `Characters.tsx`, `Cars.tsx`, `Review.tsx`, `studio/CastPicker.tsx`,
  `studio/PublishSheet.tsx`; `sd-ideas.css`, `sd-cast.css`, `sd-review.css`). The reel parts on Clips Funded's pick
  and review pages. Nothing about which account posts where changes, every flow stays (Vehicles, every car flow, the
  series, Edit, Delete with Undo, the folds), and no stored shape or route changes.
  - **Ideas.** The board is a BuildIn list (S8): the first load in order, then a new idea alone, never on a filter.
    Each card opens on its title, with Edit, Delete and Move as small 44 icon tiles at its right (their names for
    readers and in tips), then its kind and its state as mono tags (S6; "Saved" left out while the Saved filter says
    it), and only "Needs checked advice" keeps its warning colour. **Make the video** stays each card's one main
    button by its place and weight, in the plain glass: New idea is the page's one orange thing (ADR-166). Everything
    else waits in its More fold. The page head has no lede (nor have Review, Production and Characters). "What kind of video?" (New
    idea, Edit) and "What kind?" (Ask for ideas) are pick-one cards (S9): a radiogroup of radio buttons, each an icon
    tile (the cover that dims to 0.6 while another is chosen), the kind's name and its one line. One Tab stop, the
    arrows move and choose. Small bars (Show, How it feels) keep Glide.
  - **Who is in it** (the cast picker on Production and Series). Pick any: each tile is a checkbox (`aria-checked`),
    each row (People, Vehicles) one Tab stop with the arrow keys, Home and End. A picked tile lifts to the lighter
    grey glass with the accent dot where the old tick was, and its glow flashes once; nothing dims. A tile with no
    room is held (`aria-disabled`, skipped by the arrows) and its reason shows in words under the row, not only in a
    tip. A tile is read by its name (and a vehicle's kind: "Rosso, Car"). The row names (People, Vehicles) are tiny mono
    captions in sentence case. Main character and Villain stay pick-one bars.
  - **Characters and Vehicles.** The galleries' tags (the kind, "In 3 videos") are mono tags. The cards keep their
    own lift (`studio/arrive.ts`), which goes on the glass card itself: a build-in wrapper would cut its see-through
    glass.
  - **Status tags.** A story's status (Review, Production) is the reel's neutral mono tag; only Needs a check and
    Stopped keep coral (one accent tag a view, its meaning in its words).
  - **Review.** The queue card shows the 9:16 cover (a plain glass step while there is none), its status, its title
    and one mono tag row: the kind and the length as a timecode (`0:45`, read as "45 seconds"). The Post it panel
    names the account it posts from in a mono caption, the connected handles once each (`@clips.funded`). When every
    place in the sent sheet is up, or a post goes up while the page is open, Clips Funded's own `celebrate()` (or star
    burst) plays, then the `POSTED` stamp (S7): beside the tick in the sheet, at the Post it panel's top corner on the
    page, never over the button that caused it, at most one a view, gone with the celebration. The toasts keep their
    words ("Posted to TikTok!").
  - **Checks:** new `web/test/storiesReelPicks.test.ts` (the timecode, the handles) and a new `storiesCasting` case
    (one Tab stop a row, the arrows skip a held tile, the reason in words, the dot); `storiesCasting`, `storiesSeries`, `storiesStudioScreens`, `storiesKidProofG6`, `storiesCars`,
    `storiesStudioRound3`, `storiesStudioRound4`, `storiesVideoDrafts`, `storiesOwnScript` and the e2e specs
    `stories-characters-sounds-cars`, `stories-drafts-vehicles`, `stories-reuse`, `stories-own-script` and
    `stories-studio` changed on purpose: the same checks, on `aria-checked`, the kind cards' radios and the mono tags.
    `storiesSeparateAccounts`, `storiesTikTokMac` and `e2e/stories-tiktok-mac.spec.ts` unchanged.
- **S16. Clips Funded's other pages** (plan §R.12: Series, Library, References, Chat, Social accounts, Settings;
  `SocialRows.tsx`, `Connections.tsx`, `settings/bits.tsx` and their CSS). The reel look on the pages the earlier
  packages did not take, as a polish pass: icon tiles in place of discs, mono counts, the light ink where the orange
  was spent on decoration, and the folds kept. Nothing about which account posts where changes (Hard rule 1).
  - **Icon tiles, never discs.** A settings card's mark, the platform's logo on its card, the Library's "How it was
    made" clock, References' drop icon and a shot's number sit on a rounded square of the glass row step (`--r8`,
    10 px; no edge, no shadow). A settings card's icon is the light ink (its kind's tone on the icon alone). An empty
    Series shows its folder on the 96 tile, its outline still drawing in once.
  - **Social accounts.** The header's plug is a 56 tile. The progress card's ring is the reel's step dots under its title
    and line; the title says "1 of 5 ready", so the dots are hidden from readers and no figure repeats it. The page
    has no main button, so the next dot is its one accent thing. A ready row's done mark is the mint check on a small
    tile (no orange fill, no glow); a row still to do has the empty tile. **Every row names its account**: a ready row
    in its line, the others in a mono caption (the account's name and handle, or "No account yet"), said once.
  - **The way back to the setup** (Social accounts and each platform's page) is the setup's row slate: `02/11` in mono
    over 11 small dots, read as "Setup, step 3 of 11: …". Its current dot is the done ink: the page's own button (or the
    progress card's dot) keeps the accent.
  - **Counts in mono.** Settings' "3 steps left", a skill's number, a Series folder's "3 videos" and a Library file's
    version, size and date use `--st-font-num` with tabular figures, at Clips Funded's floor. Titles and body text keep
    Fugaz One and Fraunces.
  - **Kept.** Every status word (Ready, Needs you, In progress, Not started, Skipped) stays as Clip Factory's Set up
    posting says it, because Social accounts is laid out like it at the owner's request (§45.16.7). Skip and Un-skip,
    the Skip question, every fold, Disconnect's question and the developer-app choice are unchanged.
  - **Checks:** `storiesSocialRows.test.tsx` (the account on every row, the dots), `storiesSocialGlass.test.ts` (the
    done tile) and `e2e/stories-social-glass.spec.ts` (the dots, the tiles, the way back's slate) changed on purpose,
    the same checks on the new look; `storiesSeparateAccounts.test.tsx`, `storiesStyles.test.ts` and
    `styleFloors.test.ts` unchanged.
