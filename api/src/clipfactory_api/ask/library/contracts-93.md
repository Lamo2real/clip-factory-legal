## 93. Kid-proof words and marks across Clip Factory's screens (2026-12-14)

Under the owner's request to finish the project and meet the business requirements (the kid-proof rule in CLAUDE.md:
less text, one voice, nothing that prevents a mistake dropped). Clip Factory's screens only; Clips Funded is
untouched. Where this § and an older line disagree, this § wins.

- **K1. Error sentences (`web/src/api/errors.ts`).** A `403` (or the code `forbidden`, §5) is its own error now, never
  "Your sign-in has ended": "This account can't do that. Sign in with the right account." Only a `401` signs out.
  `bad_request`: "Clip Factory couldn't use that. Check what you typed and try again." `not_found`: "That isn't here
  anymore. Go back and pick it again." `too_large`: "That file is too big. Pick a smaller one." `internal` (also the
  API's own 500, `http.py`): "Something went wrong in Clip Factory. Try again in a moment." The
  server's own sentence still wins over these. These sentences name Clip Factory, so Clips Funded keeps its own name:
  its screens' fallbacks (`web/src/stories/api/errors.ts`: `internal`, `bad_request`, `network`) and its own Lambda's
  500 (`dispatch(..., internal_message=...)`) say "Clips Funded" instead, never the other app's name (§45).
- **K2. Sign-in.** A password that must be reset: "Your password has to be reset. Use the new invitation in your
  email." (no "administrator": there is one owner).
- **K3. Jobs.** Select's button is **Pick all that didn't work (N)** (it picks the same failed jobs on screen).
- **K4. Campaign steps.** The button's whole name is bold in its step: "Tap **I'm in. Read these rules**." and "Tap
  **Read these rules**." (the button reads "I'm in. Read these rules", one button, not two steps).
- **K5. Ask.** Every notice says "Tap Try again", never "Press". When the short help fails as well, the notice
  "Ask Clip Factory can't answer right now. Your question is still here. Tap Try again." has a **Try again** button,
  and the question goes back in the box. Ask keeps speaking as "I".
- **K6. TikTok on the Mac (§47.4).** The never-checked-in steps start with `cd ~/projects/clip-factory/mac/tiktok-helper`
  (anywhere else: type `cd ` and drag the folder in), and each of the four lines has its own Copy button (ghost
  CopyChip, "Step 1" to "Step 4"). `mac/tiktok-helper/README.md` shows the same four lines.
- **K7. Auto-posting's Private test run (§46.8).** Its one line: "Posts the next clip so only you see it. It leaves
  Review." Under it a quiet fold, "Where does it go?": "YouTube: Only me. Facebook: a draft. Instagram: not
  published." Text only: the setting, the schedule and what a run does are unchanged.
- **K8. One voice.** Screen text speaks as the app or as Clip Factory, never "we" or "our" ("We could not find that
  skill" is now "That skill isn't here"). The Content Rewards lines keep their "I" (they are Clip Factory speaking,
  on the web and from the API alike), and Ask keeps its "I".
- **K9. Home's notes box.** "Notes for Clip Factory · optional" (the dot is hidden from screen readers). No resize
  grip. A phone (up to 767 px wide) shows the short hint "Tags, names, moments to skip".
- **K10. Exclamation marks.** Retry and detection lines lose theirs: "Trying Facebook again.", "Trying again.
  Uploading now.", "That's a Content Rewards campaign." Celebrations keep theirs ("You're in!", "Everything is
  posted!").
- **K11. Headings.** Your campaigns and Find campaigns use the one page heading style of Home, Jobs, Review and
  Library: "Your *campaigns*." and "Find *campaigns*." (one word in the display face, a full stop).
- **K12. ✓ and ✗ are icons.** A status line's ✓ and ✗ are drawn with the app's own check and cross icons
  (`components/Marked.tsx`): Auto-posting's Recent, Content Rewards' post lines, Get paid's pills and the bank's done
  fold (those two already show a status icon, so the glyph is only hidden). The words and the glyph stay in the text
  for screen readers and copying; no stored or sent text changes. "Logo added" shows only its tick icon.
- **K13. Icon sizes.** 15 px icons are 16 and 26 px icons are 28 on Clip Factory's screens (buttons, Library's
  numbers, the earn card's tick, the platform stack, Settings, Get paid and the logo box).
- Tests: `web/test/copyKidproof.test.tsx`; the e2e lines that quote these words follow them. See
  [ADR-158](DECISIONS.md#adr-158-status-marks-are-icons-the-words-stay-the-same).
