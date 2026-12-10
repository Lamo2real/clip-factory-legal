## 71. Covers: blurred while loading, never a "?" (owner request, 2026-12-10)

The owner, with a screenshot of the Mac app's Home: "fix the images loading screen to 3 blurry images instead of the
question mark". The three fanned covers showed WebKit's broken-image "?". The cause: cover links are presigned for an
hour (§5), and Home kept clips and their links in memory (the remembered screen, and live updates that keep the old
links), so a Mac app left open showed dead links. Review already asked for fresh links on a failed load;
Home and the other cover thumbnails did not.

- **One cover piece** (`web/src/components/Cover.tsx`), used by Home's fanned covers and Ready for review row,
  Library's cards, This week, a job's clips, Money's clip list and Similar clips:
  - Under the picture there is always a soft blurred stand-in (warm and cool light on the dark ground, a little
    different per clip), drawn with feathered gradients only: no `filter` (the glass rule: zero blur, nothing
    animates a filter) and nothing past the cover's box. While loading it breathes gently; reduced motion keeps it
    still.
  - The picture is hidden until it has loaded (so the browser's broken-image icon is never seen), then fades in over
    the stand-in, slow in, slow out (`--dur-3`, `--ease-in-out`; opacity only).
  - A picture that fails asks for the clip once (`GET /v1/clips/{clipId}`) and uses its fresh cover link; if that
    fails too, the blurred stand-in stays.
  - A new link from a reload keeps a picture already shown on screen (no fade out and back in); a new link that arrives
    while a fresh one is being asked for wins.
- **Home while it loads** deals three blurred cards in the fan; the real covers fade in over them in place (the cards
  are not dealt again). Once Home knows there are no covers, or it could not load, the fan goes, as before.
- **Coming back after a long while**: Home loads again when it is shown and its links are older than 50 minutes
  (`MEDIA_FRESH_MS`, now in `web/src/lib/media.ts`, shared with Review).
- Unchanged: Review's player keeps its own link renewal; the clip page's big picture is not a thumbnail.
- Tests: `web/test/cover.test.tsx`; `web/e2e/home-fan.spec.ts` still deals three covers.
