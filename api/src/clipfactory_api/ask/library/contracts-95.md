## 95. Clips Funded: keyboard use and controls (2026-12-14)

Under the owner's request to "fulfill the business requirements ... and then finish the project" (work package 16,
Clips Funded files only). The look, the mascot, the Glide highlight and the celebrations stay as they are.

- **K1. One Tab stop per pick-one group.** `StPick` (`web/src/stories/ui.tsx`), the chat's `Pick`
  (`stories/chat/kit.tsx`) and the Library's kinds (`stories/screens/Library.tsx`) use `useRoving`
  (`stories/roving.ts`), the same pattern as Settings' `SetPick`: the chosen option (or the first, when nothing is
  chosen) is the only Tab stop; Left/Up and Right/Down move to the next option and choose it, round the ends; Home and
  End go to the first and last. A `StPick` that is switched off moves the focus but never changes.
- **K2. The Library's kinds are real tabs.** Each tab has an id and `aria-controls` the one panel; the panel is
  `aria-labelledby` the open tab.
- **K3. The ring shows on the chosen option.** `.has-glide > .st-tabs__tab.is-on` took the chosen tab's shadow away
  (the glide is its cream), and with it the keyboard ring. The focus rule now names the chosen option too
  (`st-controls.css`), and the chat's Pick the same (`chat.css`). The Library already did (`st-library.css`). A Library
  kind opened by the arrow keys gives the focus back to its tab one frame after the page change hands it to the page.
- **K4. High-contrast mode.** Every Clips Funded `:focus-visible` rule draws `outline: 2px solid transparent` in place
  of `outline: none`. It paints nothing (the ring stays the cream and orange shadow); Windows' high-contrast mode,
  which drops shadows, colours it. Containers that take the focus only by script and draw no ring on purpose (the
  page's `main`, the chat sheet, the character editor's parts) keep `outline: none`. The style rule tests allow this
  one value, on `:focus-visible` rules only.
- **K5. Small pills are 44 px to a tap.** `.st-pill--small` still looks 36 px tall; an invisible `::after` 4 px above
  and below makes the target 44 px.
- **K6. Words.** The reference player's video is named by its title only (no "Play" in front; the Play button is its
  own control). A video that fails twice says "It still would not play. Wait a minute, then tap Try again." with Try
  again, and Settings › Agents with no agents has a Try again button: no screen says "Reload the page". Usage and cost
  shows words (about 3 words for every 4 tokens, in the same short form), and the exact token counts per model are
  under Technical details; an own model's longest answer is "Longest answer it may write" (its hint says the maker
  gives it in tokens). The price fields keep "per million tokens", because that is how every maker's price list is
  written and the owner copies it from there (money, so the exact word stays). The note after a Disconnect with the
  shared app reads "Disconnected. The account may still list Clip Factory's app, which Clips Funded borrows. Only
  remove that app in the account's own settings if Clip Factory does not use this account." (it keeps §45.13.6's
  warning; the line with the workspace's own app is unchanged). A Clips Funded page that crashes says "This page
  broke", with Try again and Go to the dashboard.
- Tests: `web/test/storiesKeyboard.test.tsx` (one Tab stop, arrows, Home and End, a switched-off bar, the video's
  name); `storiesSettings.test.tsx` (words on screen, exact tokens folded); `storiesConnections.test.tsx` and the
  `stories-shell` and `stories-connections` specs (the new Disconnect line). See
  [ADR-160](DECISIONS.md#adr-160-clips-funded-focus-rules-keep-a-transparent-outline).
