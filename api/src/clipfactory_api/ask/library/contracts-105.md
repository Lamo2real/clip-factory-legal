## 105. Clips Funded's cleaner phone look: icon-only bottom bar, a small More menu, tidy text (owner request, 2026-12-16)

The same owner request as §103, now for Clips Funded's own phone pages (`web/src/stories/`), so both apps match: "the
text is just everywhere, and there's no structure to it ... the jobs settings, they're just too large of a pop-up ...
the navigation bar is just corrupt as well ... it hovers over part of the text but not all of it. I want you to remove
the text on the navigation bar completely." It wins over §101 S13's words under the tabs and its More sheet (ADR-173).
Only Clips Funded's look changes; its pages, its accounts and its data are as they were.

* **F1. No band across the top.** Checked, nothing to change: with Clips Funded on screen the page's ground on a touch
  device is its stage colour (`#1c130e`, §103 P1), `theme-color` follows it while it is shown (`THEME_COLOUR`), and in
  the installed app the stage itself runs under the clock (`.st-cover`, §11.1).
* **F2. Tab bar, icons only.** The bar is 56 tall (`--st-nav-bar-h`), five tabs (Home, Ideas, Make, Review, More),
  each a 24 px icon centred in a round 48 × 48 hit area, no visible word. Each keeps its name as its `aria-label`
  ("Home, Dashboard", "Ideas", "Make, Production", "Review", "More pages"); Chat's circle beside it is 56 and named
  "Chat". The chosen tab's Glide lens is that same 48 px circle, 4 px inside the bar all round, with the 4 px accent
  dot inside it under the icon. Review's count is a small badge (18 tall) on the icon's top right corner, inside the
  tab's circle. Under the bar's and Chat's glass lies an even grey (0.65 of the veil), as Clip Factory's (§103.0), so
  words scrolling under them never read through. At 320 px the bar's sides are 4 px so every tab stays 48 wide; on a
  phone on its side the bar and its tabs keep their size.
* **F3. More.** A small glass menu 8 px above the tab bar's row, its edges on the row's (the bar and Chat), sized to
  its seven pages in two rows of four: never a half-screen sheet. Each tile is the same: a 40 px icon tile and its word
  under it on one line, in Fraunces (no mono); "Social accounts" shows the rail's short word "Social" and keeps its
  whole name as the tile's `aria-label`. Chosen over a popover the width of the More tab (Clip Factory's, §103 P7):
  seven pages do not fit there, and a menu on the row's own edges lines up with the bar under it. Nearly solid (0.8
  grey under its glass), over a light shade that takes the closing tap; still a real dialog (focus in, Tab stays,
  Escape gives focus back to More).
* **F4. Page room.** The page's bottom room is the bar, its float and 32 px (`--st-bar-room`), so the last item of
  every page scrolls clear of the bar, the same 32 px as Clip Factory's (§103 P4).
* **F5. Tidy text.** A meta line of parts joined by " · " (the Needs you bar's and rows' account and count, Library's
  "Pip, Dash · 30 s · Script 1 · 11 Dec", a Social row's "Clips Funded · @funded.clips") wraps only between its parts
  (`MetaParts`), never leaving a dot or half a date on a line of its own. The Dashboard's Needs you rows keep the first
  sentence (what is wrong, which account) on the row and put the rest of it (the how) in one How fold beside the fix
  button, as the shell's Needs you bar does (§79 C7); their icon tile sits on the title's line, and the How fold starts
  on the words' own left edge on every row.
* **F6. Smooth, flicker-free page changes (as §103.1 P9, P10).** A tap on the rail or the tab bar lights its page at
  once; the new page is drawn two frames later (150 ms at most), the old page staying whole until then and taking no
  taps; the jump to the top comes with the new page (`holdPageTop`). The rail's and the tab bar's highlights slide on
  `--ease-in-out` for 300 ms (`ST_NAV_GLIDE_MS`).
* **F7. Counts read as one number (as §103.1 P11).** Review's count in the rail and on the tab is set in the shell's
  sans face (`--font-shell`), tabular, no tracking: "32", never "3 2".
