## 98. Fewer good moments, a voice per language, and X, Instagram and TikTok links (2026-12-14)

Owner request: "use all other skills ... fulfill the business requirements ... and then finish the project". This
section builds BR-04 AC2, the second half of P2-8 (the take's voice) and the first part of ROADMAP's "More sources".
See [ADR-163](DECISIONS.md#adr-163-the-shortfall-is-a-job-field-voices-are-picked-by-language-and-new-sources-are-yt-dlp-hosts).

### 98.1 Fewer good moments (BR-04 AC2)

- When a normal job ends with fewer clips than the owner's minimum (`clipTarget.min`, else `clipMin`, default 5), it
  still finishes with what it found and says so plainly:
  - the select step's line is "This video only had 3 good moments." (or "Used the 3 moments picked last time. This
    video only had 3 good moments." when the picks are reused);
  - the finalize step's line is "3 clips ready for review. This video only had 3 good moments.";
  - the job gets the public field **`shortOf: 2`** (a new field, only added): how many clips short of the minimum, the
    number §85 T6's note reads (it shows `clipCount` in its sentence). A later run of the same job that is no longer
    short removes it.
- A job with at least the minimum has no `shortOf` and its lines are unchanged ("Picked 5 moments.", "5 clips ready
  for review."). A campaign copy (§39.3) and a follow-up (§77) make the one clip they were asked for and are never
  short. A job with no clips fails with its own sentence, as before.
- The web shows one plain note when `shortOf` is set and nothing when it is missing (package "toasts, sounds,
  attachments"). Writing the field never fails a job: a failed write is logged (`finalize.shortfall_failed`).

### 98.2 A voice per language (P2-8, part 2)

- `config/models.json` `takeVoice` keeps every key it had (`service`, `engine`, `voice` "Matthew", `region`
  `eu-west-1`) and adds **`voices`**: lower-case BCP 47 codes to neural Polly voice ids (`en` Matthew, `en-gb`
  Arthur, `sv` Elin, `es` Sergio, `de` Daniel, `fr` Remi, and more).
- The clip's language (the job's `sourceLanguage`, as Transcribe heard it) picks the voice: the full code first
  (`en-GB` gets Arthur), then its first part (`sv-SE` gets Elin), then the main voice when its own `language` matches.
  A language with no voice, or an unknown one, gets the take as text only, exactly as before.
- Every voice is called in the same region (`eu-west-1`), at the same confirmed price (§51), under the same
  `SpokenTake` IAM statement: no infrastructure change. A wrong or retired voice id is an ordinary voice failure
  (§55 T5): logged, and the clip keeps its take as text.

### 98.3 X, Instagram and TikTok links (ROADMAP Later, more sources)

- Accepted hosts (after `www.`), the same in the web (`web/src/lib/links.ts`), the API (`jobs._HOSTS`) and the agent
  (`sources._HOSTS`): `x.com`, `twitter.com` (and `mobile.`) as source platform **`x`**; `instagram.com` as
  **`instagram`**; `tiktok.com`, `m.`, `vm.` and `vt.tiktok.com` as **`tiktok`**. These are new values of
  `source.platform`; the posting platforms and accounts are untouched.
- Home's check accepts one post: `x.com/<name>/status/<id>`, `instagram.com/reel|p|tv/<id>` (also
  `instagram.com/<name>/reel/<id>`), `tiktok.com/@<name>/video/<id>`, `tiktok.com/t/<code>` and the `vm.`/`vt.` short
  links. A profile link gets one plain line naming what to copy instead. Another site gets "Clip Factory works with
  YouTube, Twitch, Kick, TikTok, Instagram and X links." The API's refusal is "Paste a YouTube, Twitch, Kick, TikTok,
  Instagram or X link."
- The agent reads them with yt-dlp's own extractors, like any link: no cookies, no proxy and no owner's Mac (those
  stay YouTube's, §29 and §35). When the site keeps the video behind a sign-in (a login wall, a rate limit, a blocked
  cloud address), the job fails with "Instagram only shows this video to people who are signed in. Save it to your
  device, then tap Use a video file." (the site's own name). An X post without a video says "That X post has no
  video in it. Paste the link of a post with a video."
- Chat replay, the "watch at this moment" link (`sourceUrlAt`) and creator keys (§16.12) stay YouTube, Twitch and
  Kick only: clips from the new sites are learned from owner-wide.
- **Not built yet:** audio-only podcasts. A clip needs a picture, so an Apple Podcasts or Spotify link would first
  need a still or waveform background. Video podcasts on YouTube, X, Instagram or TikTok already work.
- Home's link box keeps its name ("YouTube, Twitch or Kick link") for now: it is the box's accessible name that many
  browser tests use, and renaming it belongs with the copy pass.
