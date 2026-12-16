// Try again for a clip whose posting never started or failed (Library, the clip page, Settings › Auto-posting): shared
// by those screens, so it lives here rather than inside one of them.
import { useState } from "react";
import { api } from "../../api/index.ts";
import { friendlyMessage } from "../../api/errors.ts";
import type { Clip, Platform, Post, TikTokPostOptions } from "../../api/types.ts";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { useAction } from "../../lib/motion.ts";
import { needsTikTokChoices, STILL_WORKING, uploadClip, uploadedMessage } from "../../lib/upload.ts";
import { TikTokSheet } from "../../screens/review/TikTokSheet.tsx";
import { Icon } from "../Icon.tsx";
import { useToast } from "../Toasts.tsx";
import { Button } from "../ui.tsx";

/** The big Try again's line: posting never started (the clip was uploaded, nothing went out yet). */
export const POSTING_NOT_STARTED = "Posting hasn't started yet. Tap Try again.";
/** The big Try again's line: every post failed. */
export const POSTING_FAILED = "Posting didn't work. Tap Try again.";

/**
 * An uploaded clip whose posting never started (the Upload stopped half way, or a start that did not go through:
 * `startPending`), or whose posts all failed: one big button tries again. With `platform`, a small Try again for that one place on a clip that went up elsewhere (§33).
 * When TikTok wants its privacy picked again, the Post to TikTok sheet opens first and its choices go with the Try
 * again (§14.5, §17.8). With `now`, Post now sends a post that waited for `platform` to be set up (§33.6); TikTok's
 * sheet always opens first there, since the owner picks who can see it before anything goes to TikTok.
 */
export function UploadAgain({
  clip,
  posts,
  platform,
  now = false,
  onKept,
}: {
  clip: Clip;
  posts: Post[];
  platform?: Platform;
  now?: boolean;
  onKept: (clip: Clip, posts: Post[]) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState(false);
  const failed = clip.status === "failed" || !!platform;
  // §20: the retry turn plays at the tap; an error (already said by the toast) shakes it, without a second deny.
  const act = useAction(now ? "send" : "retry");
  const mine = platform ? posts.filter((p) => p.platform === platform) : posts;

  function press() {
    if (now ? platform === "tiktok" : failed && needsTikTokChoices(mine)) setSheet(true);
    else void tryAgain();
  }

  async function tryAgain(tiktok?: TikTokPostOptions) {
    setBusy(true);
    setNote("");
    try {
      const out = await uploadClip(api(), clip.clipId, undefined, tiktok, platform ? [platform] : undefined);
      if (out.kind === "uploading") {
        setSheet(false);
        onKept(out.clip, out.posts);
        // Only say it is posting when it is: the start may not have gone through, or (a card that was not up to date)
        // the clip was still uploading, so the waiting place was not sent.
        const still = now && out.posts.find((p) => p.platform === platform)?.status === "pending_integration";
        if (out.clip.startPending) toast.info(STILL_WORKING);
        else if (still) toast.info(`This clip is still uploading. Post it to ${PLATFORM_LABEL[platform!]} when that is done.`);
        else {
          const going = out.posts.filter((p) => p.status === "queued" || p.status === "pending_integration");
          toast.success(
            platform
              ? now
                ? `Posting to ${PLATFORM_LABEL[platform]}!`
                : `Trying ${PLATFORM_LABEL[platform]} again.`
              : failed || !going.length
                ? "Trying again. Uploading now."
                : uploadedMessage(going),
          );
        }
        return;
      }
      if (out.kind === "busy") setNote(STILL_WORKING);
      else {
        act.fail({ sound: false });
        toast.error(out.message);
      }
    } catch (e) {
      act.fail({ sound: false });
      toast.error(friendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const sheetEl = sheet ? (
    <TikTokSheet
      clip={clip}
      caption={clip.captions.tiktok}
      action={now ? "Post now" : "Try again"}
      onUpload={(options) => void tryAgain(options)}
      onClose={() => setSheet(false)}
      busy={busy}
    />
  ) : null;
  if (platform)
    return (
      <span className="post__retry">
        <Button
          size="sm"
          variant="glass"
          icon={now ? "upload" : "retry"}
          act={act}
          loading={busy && !sheet}
          onClick={press}
          aria-label={`${now ? "Post now" : "Try again"}, ${PLATFORM_LABEL[platform]}`}
        >
          {now ? "Post now" : "Try again"}
        </Button>
        {note ? (
          <span className="sr-only" role="status">
            {note}
          </span>
        ) : null}
        {sheetEl}
      </span>
    );
  return (
    <div className="keep-again">
      <p className="keep-again__text">
        <Icon name="alert" size={18} />
        <span>{clip.status === "failed" ? POSTING_FAILED : POSTING_NOT_STARTED}</span>
      </p>
      <Button variant="primary" icon="retry" act={act} loading={busy && !sheet} onClick={press} aria-describedby={`keep-note-${clip.clipId}`}>
        Try again
      </Button>
      <p className="keep-again__note" id={`keep-note-${clip.clipId}`} role="status">
        {note}
      </p>
      {sheetEl}
    </div>
  );
}
