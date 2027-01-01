import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { useSay } from "../../lib/helperComputer.ts";
import { pageReturning } from "../../lib/pageSeen.ts";
import { api } from "../../api/index.ts";
import { ApiError, friendlyMessage } from "../../api/errors.ts";
import type { Campaign, Captions, Clip, Platform, Post, TikTokCreator, TikTokPostOptions, YoutubePrivacy } from "../../api/types.ts";
import { useSession } from "../../app/session.tsx";
import { DrawIcon, Icon } from "../../components/Icon.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { A, Button, Empty, ErrorPanel, LinkButton, PageHeader, Skeleton } from "../../components/ui.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { BuildIn, Caption, Tag } from "../../components/reel/index.ts";
import { recapLine, recapPlaces, stampSpot, STAMP_HOLD_MS, UploadStamp, type StampSpot } from "./reviewReel.tsx";
import { burst, centerOf } from "../../lib/confetti.ts";
import { MOMENT_LABEL, PLATFORM_LABEL, PLATFORM_ORDER, plural, timecode } from "../../lib/format.ts";
import { withoutSkipped } from "../../lib/setupTodo.ts";
import { ACT_FAIL_MS, ACT_REWIND_MS, useAction } from "../../lib/motion.ts";
import { patchLoaded, takeEarly, useLoad } from "../../lib/hooks.ts";
import { useLiveEvents } from "../../lib/live.ts";
import { applyPostEvent } from "../../lib/liveCache.ts";
import { useClipEvents, useReloadWhenStale } from "../../lib/liveClips.ts";
import { campaignEarly, reviewClips } from "../loaders.ts";
import { SimilarClips } from "../../components/SimilarClips.tsx";
import { defaultUploadTo, STILL_WORKING, uploadClip, uploadedMessage, uploadLabel } from "../../lib/upload.ts";
import { useSetup } from "../settings/setup/useSetup.ts";
import { goingToLine, UploadToChips } from "./UploadTo.tsx";
import { onClipBack, throwAwayWithUndo, useThrownAway, useThrownPending } from "../../lib/throwAways.ts";
import { letGo, onUploadBack, uploadBack, uploadUndoMs, useUploadsWaiting, waitToUpload } from "../../lib/uploadUndo.ts";
import { cropMarks, EASE_SETTLE, pixelCalm, pixelDissolve, pixelReturn, PX_SWEEP_MS } from "../../lib/pixel.ts";
import { DoneTick } from "../../components/DoneTick.tsx";
import { Roll } from "../../components/Roll.tsx";
import { useDeletedJobs } from "../../lib/jobDeletes.ts";
import { captionsTooLong, missingRequired, PlaceRows, type PlaceRowsHandle } from "./PlaceRows.tsx";
import { prefersReducedMotion } from "../../lib/prefs.ts";
import {
  choicesReady,
  macCreator,
  macTikTokChoices,
  myTikTokChoices,
  NO_TIKTOK_CHOICES,
  PICK_WHOSE,
  tiktokLabel,
  tiktokOptions,
  tooLongForTikTok,
  tiktokBlockReason,
  USE_MINE_FIRST,
  type TikTokChoices,
} from "../../lib/tiktokChoices.ts";
import { campaignCardOptions, cardOptionsFrom, optionsFor, presetOf, type CardOptions } from "../../lib/preset.ts";
import { afterUploadLine, campaignPlaces, crAvailability, patchCr, placesLines, reloadCr, remakeClip, suggestedFit, unlinkedPlaces, useCr } from "../../lib/contentRewards.ts";
import { campaignTikTokChoices, campaignTikTokProblem } from "../../lib/tiktokChoices.ts";
import { CampaignStrip } from "./CampaignStrip.tsx";
import { CampaignFit, copyLine } from "./CampaignFit.tsx";
import { FitSuggestion } from "./FitSuggestion.tsx";
import { CrSwitch } from "./CrSwitch.tsx";
import { TakeEdit } from "./TakeEdit.tsx";
import { isWorking, WORKING_LINE, withOverlay } from "../../lib/crOverlay.ts";
import { fitMain, fixedWords, liveFit, reloadFit, uploadOffWords, useClipFit, useCopy } from "../../lib/crFit.ts";
import { TikTokLegal } from "./TikTokCommercial.tsx";
import { TikTokSheet } from "./TikTokSheet.tsx";
import { ClipFilm } from "./ClipFilm.tsx";
import { calmNow, DRAW_TOKENS, EASE_MOVE } from "../../lib/drawIn.tsx";
import { PRESS_ERROR_MS, PressLabel } from "../../lib/press.tsx";
import "../../styles/review.css";
import { useUnsaved } from "../../features/help/unsaved.ts";
import { TIKTOK_PUBLIC_HINT, tiktokAudited } from "../../lib/tiktokYourself.ts";
import { useAutoPost } from "../settings/AutoPostBranch.tsx";
import { TikTokRowAction, TurnOnMac, useTikTokRowContext } from "../library/MacButtons.tsx";
import { settingsPath } from "../../lib/settingsTree.ts";
import { MAC_LABEL_PAID, macOn, macUploadLine, rowNeedsMac, savedForSetup, tiktokFacts, tiktokRow, type TikTokRowContext } from "../../lib/tiktokMac.ts";
import { autoPostOf, reviewLede, reviewLine, sentFirstLine } from "../../lib/autopost.ts";

/**
 * A thrown-away card's own choices (where it goes, each place's options, TikTok's, the captions and edits not saved
 * yet), kept until its decline goes: the card leaves the page while its Undo counts down, so Undo (or a decline that
 * failed) brings it back exactly as it was, even on a Review opened again meanwhile. Keyed by clip id.
 */
interface CardStash {
  captions: Captions;
  dirty: Partial<Captions>;
  picked: Platform[] | null;
  own: CardOptions | null;
  changed: boolean;
  choices: TikTokChoices;
  applied: boolean;
  ttWanted: boolean;
  /** Mac mode: TikTok's row holds the owner's own choices for this clip (not My settings). */
  macOwn: boolean;
  /** Upload did not go through after its Undo wait (§94): the card comes back with Try again, as it would have. */
  failed?: { sent: boolean; note: string; tiktok: TikTokPostOptions | undefined };
}
const stashed = new Map<string, CardStash>();
/**
 * Whether Your Mac posts TikTok was on when each campaign clip's fit was last read: TikTok is one of a campaign clip's
 * places only while it is (§47.2 item 6), so a card that sees it changed (here, in Settings, or on another device)
 * reads its fit and campaign again. Kept across visits, as the fits are.
 */
const fitMac = new Map<string, boolean>();

/** A caption saved on a Review card: every remembered Review list holds it now (also after Review was left). */
function savedCaptions(clips: Clip[], clipId: string, patch: Partial<Captions>): Clip[] {
  return clips.map((c) => (c.clipId === clipId ? { ...c, captions: { ...c.captions, ...patch } } : c));
}

/** Under Use my settings until he taps it: said once, there (the line above Upload keeps it for screen readers). */
export const MINE_NOTE = "Tap this first. TikTok needs your tap.";

// While the Mac posts TikTok (§47), every card asks TikTok's creator info in the background, for the account's name
// and the longest clip it takes only: one ask serves every card for a minute (a failed one is asked again). Only then:
// on TikTok's API path every ask is the card's own, fresh (TikTok's rule: this creator's current options, every time).
const MAC_ASK_MS = 60_000;
let macAsk: { from: unknown; at: number; answer: Promise<TikTokCreator> } | null = null;
function macCreatorInfo(): Promise<TikTokCreator> {
  const from = api();
  if (!macAsk || macAsk.from !== from || Date.now() - macAsk.at > MAC_ASK_MS) {
    const answer = from.tiktokCreatorInfo();
    const ask = { from, at: Date.now(), answer };
    macAsk = ask;
    answer.catch(() => {
      if (macAsk === ask) macAsk = null;
    });
  }
  return macAsk.answer;
}


/** The clip a campaign copy (§39.3) or a follow-up of a hit (§77) was made from. */
const madeFrom = (c: Clip): { clipId: string; jobId: string } | undefined => c.remakeOf ?? c.followUpOf;

/** Each campaign copy, and each follow-up of a hit, right after the clip it was made from (the rest keep their order). */
export function copiesAfterOriginals(list: Clip[]): Clip[] {
  const ids = new Set(list.map((c) => c.clipId));
  const copies = list.filter((c) => {
    const from = madeFrom(c);
    return !!from && ids.has(from.clipId);
  });
  const out = list.filter((c) => !copies.includes(c));
  for (const copy of copies) {
    const of = madeFrom(copy)!.clipId;
    const at = out.findIndex((c) => c.clipId === of);
    let end = at + 1;
    while (end < out.length && madeFrom(out[end]!)?.clipId === of) end++;
    out.splice(end, 0, copy);
  }
  return out;
}

/** The Review mark of a follow-up of a hit (§77). */
export function hitMark(clip: Pick<Clip, "followUpOf">): string | null {
  if (!clip.followUpOf) return null;
  return clip.followUpOf.mode === "same_moment" ? "New edit of your hit" : "Like your hit";
}

export function Review({ jobId }: { jobId: string | null }) {
  const say = useSay();
  const loadedAt = useRef(0);
  const { data, error, reload, setData } = useLoad(
    () =>
      reviewClips(jobId).then((clips) => {
        loadedAt.current = Date.now();
        return clips;
      }),
    jobId ?? "",
    "review",
  );

  // Coming back to the app after a long while: the video links have expired, so fetch the list again.
  useReloadWhenStale(loadedAt, reload);
  const onClipEvent = useClipEvents(
    setData,
    (d) => d,
    (_d, clips) => clips,
  );

  // Arriving from a clip link (/review#clip-…) scrolls to that clip once the list is on screen: once per arrival,
  // so later list changes (Upload, Throw away, Undo, live news) never pull the page back to it.
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!data || !location.hash || scrolledTo.current === location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    scrolledTo.current = location.hash;
  }, [data]);

  // Thrown away (Undo still counting down, or already declined): left out of the list, even after leaving Review and
  // coming back while the server still lists the clip as waiting (the store outlives this screen).
  const thrown = useThrownAway();
  // Those the server's count still holds (Undo on screen): taken off the "(N in all)", as the nav badge does.
  const thrownPending = useThrownPending();
  // Clips of a job deleted with its Review clips leave the same way (§34.5).
  const goneJobs = useDeletedJobs().reviewJobs;
  // Uploaded, Undo still counting down (or sent): left out too, and back on Undo (§94).
  const uploadsWaiting = useUploadsWaiting();
  const visible = data
    ? copiesAfterOriginals(data.filter((c) => !thrown.has(c.clipId) && !uploadsWaiting.has(c.clipId) && !goneJobs.has(c.jobId)))
    : null;

  // Clips being uploaded right here: their cards leave on their own, and live news about them waits.
  const settling = useRef(new Set<string>());
  const settle = (clipId: string, on: boolean) => (on ? settling.current.add(clipId) : settling.current.delete(clipId));

  // Live: new clips appear as the agent finishes them; clips decided elsewhere leave; caption edits show up.
  // A campaign copy of one of this job's clips stays here too, right after its original (§39.3).
  const waiting = (c: Clip) =>
    c.status === "review" && (!jobId || c.jobId === jobId || c.remakeOf?.jobId === jobId || c.followUpOf?.jobId === jobId);
  useLiveEvents(
    (e) => {
      if (e.type !== "clip" || settling.current.has(e.id)) return;
      onClipEvent(e, waiting);
    },
    () =>
      void reviewClips(jobId)
        .then((fresh) => {
          loadedAt.current = Date.now();
          setData(() => fresh.filter((c) => !settling.current.has(c.clipId)));
        })
        .catch(() => undefined),
  );

  const toast = useToast();
  const { me, refresh } = useSession();
  // The places that are set up (GET /v1/setup, kept fresh by live setup news): only they get an Upload to chip.
  const setup = useSetup();
  // Not known yet (loading), or the check failed: then `ready` stays null and Upload waits, so a failed check can never
  // send a clip to places nobody picked.
  const ready: Platform[] | null = setup.data ? setup.data.platforms.filter((p) => p.ready).map((p) => p.platform) : null;
  const setupFailed = !setup.data && !!setup.error;
  // Which account each set-up place posts to ("@lamo.clips"): the mono caption under the Upload to chips (§100.6).
  const accounts: Partial<Record<Platform, string>> = {};
  for (const p of setup.data?.platforms ?? []) if (p.ready && p.account.handle) accounts[p.platform] = p.account.handle;
  // Upload's stamp (§100.6): UPLOADED beside the button that was tapped, after its crop marks and confetti, then gone.
  const [stamp, setStamp] = useState<(StampSpot & { id: number }) | null>(null);
  const stampIds = useRef(0);
  const won = (button: DOMRect | null) => {
    // Not on screen any more (the page moved while the card left): no stamp far from where the win played.
    if (!button || pixelCalm() || button.bottom < 0 || button.top > window.innerHeight) return;
    const spot = stampSpot(button, window.innerHeight);
    stampIds.current += 1;
    setStamp({ ...spot, id: stampIds.current });
  };
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(null), STAMP_HOLD_MS);
    return () => clearTimeout(t);
  }, [stamp]);
  // Auto-posting (§46.2): while it is on, each card says when it goes up by itself, or why it waits.
  const auto = autoPostOf(me?.settings.autoPost);
  const autopost = useAutoPost(auto.on);
  const autoLine = (clipId: string) =>
    autopost.status
      ? reviewLine(
          auto,
          autopost.status.nextUp.find((x) => x.clipId === clipId),
          autopost.status.waiting.find((x) => x.clipId === clipId),
          autopost.status.places,
        )
      : null;
  // Clips uploaded on this visit: each gets a "See how it does" link once its card has left the list.
  const [justKept, setJustKept] = useState<Clip[]>([]);
  // Their posts: each one's TikTok line says what the owner's Mac is doing (§47.4), live, with its one button.
  const [keptPosts, setKeptPosts] = useState<Readonly<Record<string, Post[]>>>({});
  useLiveEvents(
    (e) => {
      if (e.type !== "post") return;
      setKeptPosts((all) => {
        const clipId = e.item?.clipId ?? Object.keys(all).find((id) => all[id]!.some((p) => p.postId === e.id));
        return clipId && all[clipId] ? { ...all, [clipId]: applyPostEvent(all[clipId], e) } : all;
      });
    },
    () => undefined,
  );
  // Saved only (every place waits for set up, §33.1): nothing is uploading, so it says saved, with Set up posting. Its
  // TikTok row only while Your Mac posts TikTok is on (the Mac can post it before anything is set up); never a Turn
  // on beside a clip that is only saved.
  const savedOnly = justKept.map((c) => savedForSetup(keptPosts[c.clipId] ?? []));
  // The places this visit's uploads went to (the empty list's recap, §100.6).
  const recap = recapPlaces(Object.values(keptPosts));
  const allSaved = savedOnly.length > 0 && savedOnly.every(Boolean);
  const keptFacts = justKept.map((c, i) => (savedOnly[i] && !macOn(me?.settings) ? null : tiktokFacts(c, keptPosts[c.clipId] ?? [])));
  // While the Mac posts TikTok, each card's line above Upload says what the Mac is doing now (§47.4), so its check-in is
  // read for the cards too.
  const macCards = macOn(me?.settings) && !tiktokAudited(setup.data?.platforms);
  const macCtx = useTikTokRowContext({
    audited: tiktokAudited(setup.data?.platforms),
    needsMac: macCards || keptFacts.some((f) => !!f && rowNeedsMac(f)),
  });
  // Upload (§79 R1): the card's title flies into its new Uploaded just now row (FLIP, transform only) while the card
  // drops away; the row then gets one light sweep. Where the title was is read at the tap's success, before the panel
  // grows above the list.
  const flyFrom = useRef<{ clipId: string; rect: DOMRect; size: number } | null>(null);
  const [sweeping, setSweeping] = useState<string | null>(null);
  const kept = (clip: Clip, posts: Post[] = []) => {
    const hook = document.getElementById(`hook-${clip.clipId}`);
    flyFrom.current =
      hook && !pixelCalm() ? { clipId: clip.clipId, rect: hook.getBoundingClientRect(), size: parseFloat(getComputedStyle(hook).fontSize) || 0 } : null;
    setJustKept((k) => [clip, ...k.filter((c) => c.clipId !== clip.clipId)].slice(0, 5));
    setKeptPosts((all) => ({ ...all, [clip.clipId]: posts }));
  };
  useLayoutEffect(() => {
    const from = flyFrom.current;
    flyFrom.current = null;
    if (!from) return;
    const to = document.querySelector<HTMLElement>(`.kept-now__item[data-kept-id="${CSS.escape(from.clipId)}"] .kept-now__hook`);
    if (!to || typeof to.animate !== "function") return;
    const r = to.getBoundingClientRect();
    const dx = from.rect.left - r.left;
    const dy = from.rect.top - r.top;
    const size = parseFloat(getComputedStyle(to).fontSize) || 0;
    // Never wider than the window at its start: a wider title would widen a phone's whole page for the flight.
    const room = r.width > 0 ? (document.documentElement.clientWidth - from.rect.left) / r.width : 2;
    const scale = from.size > 0 && size > 0 ? Math.min(2, Math.max(0.5, Math.min(from.size / size, Math.max(1, room)))) : 1;
    // Off screen or across the whole page: no flight, the row just arrives with its panel.
    if (Math.abs(dy) > window.innerHeight || Math.abs(dx) > window.innerWidth) return;
    const fly = to.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" },
      ],
      { duration: DRAW_TOKENS["--dur-lift"], easing: `cubic-bezier(${EASE_MOVE.join(", ")})` },
    );
    // The sweep crosses once the title has landed (it clips the row while it plays, so never during the flight).
    const id = from.clipId;
    fly.finished.then(
      () => setSweeping(id),
      () => undefined,
    );
  }, [justKept]);
  useEffect(() => {
    if (!sweeping) return;
    const t = setTimeout(() => setSweeping(null), DRAW_TOKENS["--dur-draw-long"] + 60);
    return () => clearTimeout(t);
  }, [sweeping]);
  // Try again or Post with my Mac went through: the clip's posts as they are now (its card already left the list).
  const keptAgain = (clip: Clip, posts: Post[]) => setKeptPosts((all) => (all[clip.clipId] ? { ...all, [clip.clipId]: posts } : all));
  // Where focus goes when a card leaves while it holds focus: the next card's title (or the one before, or the empty
  // state's Make clips), so keyboard and screen reader users keep their place (§12.4).
  const focusNext = useRef<string | null>(null);
  const leaving = (clipId: string) => {
    const card = document.getElementById(`clip-${clipId}`);
    const at = document.activeElement;
    if (card && at && at !== document.body && !card.contains(at)) return;
    // Read from the page, not from a list kept by this render: the card's leave runs a moment after the tap, and the
    // list may have changed since (another card uploaded, live news).
    const after = (card?.nextElementSibling ?? card?.previousElementSibling) as HTMLElement | null | undefined;
    focusNext.current = after?.id.startsWith("clip-") ? `hook-${after.id.slice("clip-".length)}` : "review-empty";
  };
  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    // The empty state's own button (Make clips, or Show every job): its title is not focusable.
    const el = target === "review-empty" ? document.querySelector<HTMLElement>(".review-empty a, .review-empty button") : document.getElementById(target);
    // A job's empty state first checks what else waits: its button comes a moment later, so try again on the next
    // render, unless the focus went somewhere meanwhile.
    if (!el && target === "review-empty" && (!document.activeElement || document.activeElement === document.body)) return;
    focusNext.current = null;
    el?.focus();
  });
  // The cards below a card that left rise one step into its place (MOTION-SPEC, Review stack): where each one was is
  // read just before the card goes, and each one that moved up eases from there (transform only, on the list item, never
  // on the glass card itself).
  const list = useRef<HTMLOListElement>(null);
  const rise = useRef<Map<string, number> | null>(null);
  const shownIds = visible?.map((c) => c.clipId).join(" ") ?? "";
  useLayoutEffect(() => {
    const from = rise.current;
    rise.current = null;
    if (from) riseIntoPlace(list.current, from);
  }, [shownIds]);
  // Observe the full column, not the player moving inside it. Give the compositor
  // a generous lead in either direction without reading layout on scroll.
  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === "undefined") return;
    const columns = list.current.querySelectorAll(".review-card__media");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) entry.target.toggleAttribute("data-far", !entry.isIntersecting);
      },
      { rootMargin: "100% 0px" },
    );
    columns.forEach((column) => observer.observe(column));
    return () => {
      observer.disconnect();
      columns.forEach((column) => column.removeAttribute("data-far"));
    };
  }, [shownIds]);
  // The first cards lift in when Review first shows them (only then: not on live news, Undo or a filter change).
  // (back on Review in this visit, or its cards there on the first render: they are simply there, §107)
  const [entering, setEntering] = useState(() => !pageReturning() && !visible?.length);
  const hasCards = !!visible?.length;
  useEffect(() => {
    if (!hasCards || !entering) return;
    const t = setTimeout(() => setEntering(false), ENTRY_MS);
    return () => clearTimeout(t);
  }, [hasCards, entering]);
  const remove = (clipId: string) => {
    rise.current = listTops(list.current);
    leaving(clipId);
    setData((d) => (d ? d.filter((c) => c.clipId !== clipId) : d));
  };
  // Cards coming back after Undo (or a failed throw away) play the mirror of their leaving motion (§20.7).
  const [returning, setReturning] = useState<ReadonlySet<string>>(() => new Set());
  const returnTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = returnTimers.current;
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);
  // The cells it crumbled into step back in over a card that came back (pixelReturn), once it is on the page again.
  const crumbledBack = useRef(new Set<string>());
  useLayoutEffect(() => {
    for (const id of returning) {
      if (crumbledBack.current.has(id)) continue;
      crumbledBack.current.add(id);
      const card = document.getElementById(`clip-${id}`)?.querySelector<HTMLElement>(".review-card");
      if (card && typeof card.animate === "function") pixelReturn(card);
    }
    for (const id of crumbledBack.current) if (!returning.has(id)) crumbledBack.current.delete(id);
  }, [returning]);
  // A thrown-away clip comes back (Undo, or the decline failed): it is still in the list, so it shows again in its
  // place, plays the mirror of its leaving motion and takes the focus.
  useEffect(() => {
    const cameBack = (clipId: string) => {
        // Undo (tapped in its toast, or focus already lost) takes the focus to the card that came back; a decline
        // that fails later never pulls the focus away from what the owner is doing now.
        const at = document.activeElement;
        if (!at || at === document.body || at.closest(".toasts")) focusNext.current = `hook-${clipId}`;
        setReturning((r) => new Set(r).add(clipId));
        clearTimeout(returnTimers.current.get(clipId));
        returnTimers.current.set(
          clipId,
          setTimeout(() => {
            returnTimers.current.delete(clipId);
            setReturning((r) => {
              const next = new Set(r);
              next.delete(clipId);
              return next;
            });
          }, ACT_REWIND_MS),
        );
    };
    const offThrown = onClipBack(cameBack);
    const offUpload = onUploadBack(cameBack);
    return () => {
      offThrown();
      offUpload();
    };
  }, []);

  /** "Throw away" happens for real only after 8 seconds, so a slip of the finger can be undone. */
  function throwAway(clip: Clip) {
    rise.current = listTops(list.current);
    leaving(clip.clipId);
    throwAwayWithUndo(clip, toast, () => {
      stashed.delete(clip.clipId);
      // The nav badge keeps the clip off its count until the counts are read again.
      return refresh().catch(() => undefined);
    });
  }

  // A card's caption save landed: the list holds the saved words, also the remembered one shown when Review opens
  // again (the card reads its words from it), so coming back never shows the text from before.
  const captionsSaved = (clipId: string, patch: Partial<Captions>) => {
    setData((d) => (d ? savedCaptions(d, clipId, patch) : d));
    patchLoaded<Clip[]>("review", (list) => savedCaptions(list, clipId, patch));
  };

  // The CR switch or the logo and text edit changed (§53): the list and the remembered lists hold the new clip.
  const crChanged = (fresh: Clip) => {
    setData((d) => (d ? withOverlay(d, fresh) : d));
    patchLoaded<Clip[]>("review", (list) => withOverlay(list, fresh));
  };

  // A job's Review with nothing left (§34): what else waits, from every job's list, and whether the job is there at all,
  // so it never says "All done!" while other clips wait, nor about a job that does not exist.
  const empty = !!visible && visible.length === 0;
  const [jobLeft, setJobLeft] = useState<{ jobId: string; others: Clip[]; missing: boolean } | null>(null);
  useEffect(() => {
    if (!jobId || !empty) return;
    let alive = true;
    void Promise.all([
      api()
        .listClips({ status: "review" })
        .catch(() => [] as Clip[]),
      api()
        .getJob(jobId)
        .then(
          () => false,
          (e: unknown) => e instanceof ApiError && (e.status === 404 || e.code === "not_found"),
        ),
    ]).then(([others, missing]) => {
      if (alive) setJobLeft({ jobId, others, missing });
    });
    return () => {
      alive = false;
    };
  }, [jobId, empty]);
  const jobInfo = jobId && jobLeft?.jobId === jobId ? jobLeft : null;
  const othersWaiting = jobInfo
    ? jobInfo.others.filter((c) => c.jobId !== jobId && c.remakeOf?.jobId !== jobId && c.followUpOf?.jobId !== jobId && !thrown.has(c.clipId) && !goneJobs.has(c.jobId)).length
    : 0;

  return (
    <div className="page review">
      <PageHeader
        title={
          <>
            Yes or <em>no</em>, clip by clip
          </>
        }
        lede={
          jobId
            ? "These clips all come from one job. Upload or throw away each one."
            : reviewLede(auto)
        }
        actions={
          jobId ? (
            <LinkButton href="/review" size="sm" icon="x" act="clear">
              Show every job
            </LinkButton>
          ) : undefined
        }
      />
      {justKept.length ? (
        <section className="kept-now glass lift-in" aria-labelledby="kept-now-title">
          <h2 className="kept-now__title" id="kept-now-title">
            {/* The one "done" tick draws itself once the panel has lifted into place, again for each new upload. */}
            <DoneTick key={justKept[0]!.clipId} size={20} delay={KEPT_TICK_DELAY} />
            {allSaved ? SAVED_FOR_SETUP : "Uploaded just now"}
          </h2>
          <ul className="kept-now__list">
            {justKept.map((c, i) => {
              const facts = keptFacts[i];
              const tiktok = facts ? tiktokRow(facts, macCtx) : null;
              const saved = savedOnly[i];
              return (
                <li
                  key={c.clipId}
                  className={`kept-now__item${sweeping === c.clipId ? " done-sweep" : ""}`}
                  data-kept={saved ? "saved" : undefined}
                  data-kept-id={c.clipId}
                >
                  {/* The words first (the hook, then what the Mac does with TikTok), the buttons after them: the same
                      order for reading and on screen. */}
                  <span className="kept-now__text">
                    <span className="kept-now__hook clamp-2 user-text">{c.hook}</span>
                    <KeptMarks posts={keptPosts[c.clipId] ?? []} />
                    {tiktok ? (
                      <span className="kept-now__tiktok">
                        <span className="kept-now__mac small" data-mac="kept">
                          {`TikTok: ${say(tiktok.words)}`}
                        </span>
                        {tiktok.url ? (
                          <a className="icon-btn kept-now__open" href={tiktok.url} target="_blank" rel="noreferrer noopener" aria-label="Open the TikTok post">
                            <Icon name="external" size={16} />
                          </a>
                        ) : null}
                      </span>
                    ) : saved && !allSaved ? (
                      // Beside clips that did upload, it says this one was only saved.
                      <span className="kept-now__mac small">{SAVED_FOR_SETUP}</span>
                    ) : null}
                  </span>
                  <LinkButton href={`/clips/${c.clipId}`} size="sm" icon="chart" iconAfter="chevronRight">
                    See how it does
                  </LinkButton>
                  {/* The row's own button, as on Library: Try again, Post with my Mac, Turn on, Add link or It's on TikTok. */}
                  <TikTokRowAction clip={c} row={tiktok} mac={facts?.post?.mac} onKept={keptAgain} />
                </li>
              );
            })}
          </ul>
          {/* A clip only saved goes up once a place is set up: the one way there. */}
          {savedOnly.some(Boolean) ? (
            <div className="kept-now__setup" data-kept="setup">
              <LinkButton href={settingsPath("posting", "setup")} size="sm" icon="sliders" iconAfter="chevronRight">
                Set up posting
              </LinkButton>
            </div>
          ) : null}
        </section>
      ) : null}
      {error && !data ? <ErrorPanel message={error} onRetry={reload} /> : null}
      {!data && !error ? <Skeleton className="review-skel" /> : null}
      {empty && jobId && !jobInfo ? <Skeleton className="review-skel" /> : null}
      {empty && jobInfo && (jobInfo.missing || othersWaiting > 0) ? (
        <div className="review-empty" data-review-empty="job">
          <Empty
            icon={jobInfo.missing ? "alert" : "checkCircle"}
            title={jobInfo.missing ? "This job isn't here" : "This job is done!"}
            action={
              <LinkButton href="/review" variant="primary" iconAfter="chevronRight">
                Show every job
              </LinkButton>
            }
          >
            {jobInfo.missing
              ? "It may have been deleted. Tap Show every job to see your clips."
              : `${plural(othersWaiting, "more clip")} ${othersWaiting === 1 ? "is" : "are"} waiting.`}
          </Empty>
        </div>
      ) : null}
      {empty && (!jobId || (jobInfo && !jobInfo.missing && othersWaiting === 0)) ? (
        <div className="review-empty">
          {/* The reel's recap (§100.6): the places this visit's clips went to, all at once (0 ms stagger), and one
              mono line, over every clip uploaded on this visit. Only clips that really went up count (one only saved
              for setup is not "posted"). */}
          {recap.length ? (
            <section className="review-recap glass" aria-label="Posted this time">
              <BuildIn as="ul" stagger="none" initial className="review-recap__tiles">
                {recap.map((p) => (
                  <PlatformMark key={p} platform={p} tile={96} title={PLATFORM_LABEL[p]} />
                ))}
              </BuildIn>
              <Caption className="review-recap__line">{recapLine(Object.values(keptPosts))}</Caption>
            </section>
          ) : null}
          <Empty
            icon="checkCircle"
            title="All done!"
            action={
              <LinkButton href="/" variant="primary" icon="scissors">
                Make clips
              </LinkButton>
            }
          >
            Nothing to check. Tap Make clips for new ones.
          </Empty>
        </div>
      ) : null}
      {visible && visible.length > 0 ? (
        <>
          <p className="review-count" aria-live="polite">
            {jobId ? (
              reviewCountForJob(visible.length, me ? Math.max(0, me.counts.review - thrownPending) : undefined)
            ) : (
              <>
                <Roll n={visible.length} text={String(visible.length)} /> {visible.length === 1 ? "clip" : "clips"} waiting
              </>
            )}
          </p>
          <ol className="review-list" ref={list}>
            {visible.map((c, i) => (
              <li key={c.clipId} id={`clip-${c.clipId}`} className="review-list__item">
                <ReviewCard
                  clip={c}
                  place={{ n: i + 1, of: visible.length }}
                  accounts={accounts}
                  onWin={won}
                  ready={ready}
                  setupFailed={setupFailed}
                  onCheckAgain={() => void setup.reload()}
                  next={i === 0}
                  entry={entering && i < ENTRY_CARDS && !returning.has(c.clipId) ? i : undefined}
                  returning={returning.has(c.clipId)}
                  onDone={remove}
                  onKept={kept}
                  onThrowAway={throwAway}
                  onSettling={settle}
                  copyHere={visible.some((x) => x.remakeOf?.clipId === c.clipId)}
                  tiktokApproved={tiktokAudited(setup.data?.platforms)}
                  autoLine={autoLine(c.clipId)}
                  macCtx={macCtx}
                  onSaved={captionsSaved}
                  onCr={crChanged}
                />
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <UploadStamp spot={stamp} />
    </div>
  );
}

/** Checks before posting: its inside settles on the unfold (--dur-unfold-in), then each tick draws 40 ms after the last. */
const CHECKS_SETTLE_MS = 420;
const CHECKS_STAGGER_MS = 40;
/** Use my settings: the place rows' new words lead (four of them, 40 ms apart), then Upload lifts into reach. */
const SWAP_LEAD_MS = 120;

/** How long Use my settings' row ticks stay on the card (review.css row-tick, plus the last row's turn). */
const ROW_TICKS_MS = 1800;
/** Upload's chosen marks, one after another. */
const CHIP_LIGHT_MS = 360;
const CHIP_LIGHT_STEP_MS = 70;
/** After the server says yes, the card stays this long so the button's tick is seen. */
const WENT_HOLD_MS = 400;
/** Throw away: how long the leaving card's fade and the next card's rise share. */
const GO_OVERLAP_MS = 150;

/** A card that leaves (Upload, Throw away in calm motion) unmounts once its fade is over (`.review-card.is-leaving`
 *  transitions over --dur-lift). */
const LEAVE_MS = DRAW_TOKENS["--dur-lift"];
/** Caption edits save themselves this long after typing stops. */
const CAPTION_SAVE_MS = 900;
/** A video or cover that failed to load asks for fresh links at most this often. */
const MEDIA_RENEW_MS = 30_000;
/** The toast after the owner's tap turns TikTok's Branded content on (§17.8). */
export const BRANDED_ON = "Branded content is on for TikTok.";

/** How many of the first cards lift in on arrival (the rest are below the fold and appear at rest). */
const ENTRY_CARDS = 3;
/** The first cards' arrival is over by then (its last part, the third card, is in place at about 460 ms). */
const ENTRY_MS = 700;
/** Uploaded just now's tick starts once its panel is mostly in place (75 % of --dur-lift). */
const KEPT_TICK_DELAY = DRAW_TOKENS["--dur-lift"] * 0.75;
/** The arrival of the top card, one thing at a time (MOTION-SPEC, Review stack): the card (its media frame) lifts, the
 *  picture fades in, then the name, then the buttons. The cards below lift 50 ms apart. In ms. */
export const CARD_ENTRY = { picture: 100, name: 150, actions: 240 } as const;

/** Where each card of the list is, from the list's top (scrolling does not change it). */
function listTops(list: HTMLElement | null): Map<string, number> | null {
  if (!list || calmNow()) return null;
  const top = list.getBoundingClientRect().top;
  return new Map(Array.from(list.children, (li) => [li.id, li.getBoundingClientRect().top - top]));
}

/** How far below its new place a card that moved up starts rising: one step (two lift heights), never the whole height
 *  of the card that left (a tall card would make the next one fly up the screen). In px. */
const RISE_PX = 24;
const NEXT_FORWARD = " scale(0.98)";

/** Each card that moved up since `from` rises one step into its new place (transform only, interruptible). */
function riseIntoPlace(list: HTMLElement | null, from: Map<string, number>) {
  if (!list || calmNow()) return;
  const top = list.getBoundingClientRect().top;
  // The first card to move up comes forward a touch as it does.
  let forward = NEXT_FORWARD;
  for (const li of Array.from(list.children) as HTMLElement[]) {
    const was = from.get(li.id);
    if (was == null || typeof li.animate !== "function") continue;
    const dy = was - (li.getBoundingClientRect().top - top);
    if (dy < 1) continue;
    li.animate([{ transform: `translateY(${Math.min(dy, RISE_PX)}px)${forward}` }, { transform: "none" }], {
      duration: DRAW_TOKENS["--dur-lift"],
      easing: `cubic-bezier(${EASE_MOVE.join(", ")})`,
    });
    forward = "";
  }
}

/** A part of the top card arriving at `at` ms, quickly (--dur-fade), so the whole arrival is over in under 0.5 s. */
const partStyle = (at: number): CSSProperties => ({ ["--lift-delay" as string]: `${at}ms`, ["--lift-dur" as string]: "var(--dur-fade)" });

/** Review's Uploaded just now, a clip Upload only saved: every place waits for set up (§33.1, §94 C3). */
export const SAVED_FOR_SETUP = "Saved · Needs setup";

/** A clip's video that could not load, even with fresh links (§94 C1): the toast, then the line by its Try again. */
export const VIDEO_FAILED = "This clip's video could not load. Tap Try again.";
const VIDEO_FAILED_LINE = "The video could not load.";
/** After an Upload to TikTok (§94 C2). */
export const TIKTOK_PROCESSING = "TikTok can take a few minutes to show your clip.";

/** The places an uploaded clip went to, their marks arriving in order (decoration: the toast already named them). */
function KeptMarks({ posts }: { posts: readonly Post[] }) {
  const places = recapPlaces([posts]);
  if (!places.length) return null;
  return (
    <span className="kept-now__marks" aria-hidden="true">
      {places.map((p, i) => (
        <span key={p} style={{ "--mark-at": `${240 + i * 80}ms` } as CSSProperties}>
          <PlatformMark platform={p} size={16} />
        </span>
      ))}
    </span>
  );
}

/** Why Clip Factory picked this moment, in a few plain words; nothing at all when nothing stood out (§5 pickedFor). */
export function WhyPicked({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <p className="review-card__why">
      <span className="review-card__why-label">Why:</span> <span className="user-text">{text}</span>
    </p>
  );
}

/**
 * Your take (owner request, 2026-11-27): the clip's one short comment that is the channel's own, as it is drawn on the
 * clip. This line is read-only; TakeEdit adds Edit when the owner can put their own words in its place (§94). A clip
 * without one (an old clip, a campaign clip, Your take off) shows nothing.
 */
export function YourTake({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <p className="review-card__take" data-help="your-take-line">
      <span className="review-card__take-label">Your take</span> <span className="user-text">{text}</span>
    </p>
  );
}

/** The count line on a Review filtered to one job: says it is one job, and how many wait in all when that is more. */
export function reviewCountForJob(here: number, all: number | undefined): string {
  const line = `${plural(here, "clip")} from this job waiting`;
  return all !== undefined && all > here ? `${line} (${all} in all)` : line;
}

type SaveState = "idle" | "saving" | "saved" | "failed";

function ReviewCard({
  clip,
  place,
  accounts,
  onWin,
  ready,
  setupFailed,
  onCheckAgain,
  next,
  entry,
  returning,
  onDone,
  onKept,
  onThrowAway,
  onSettling,
  copyHere = false,
  tiktokApproved = true,
  autoLine = null,
  macCtx,
  onSaved,
  onCr,
}: {
  clip: Clip;
  /** Its place in the list ("Clip 1 of 7", the mono caption over its name, §100.6). */
  place: { n: number; of: number };
  /** Each set-up place's account, for the caption under Upload to. */
  accounts: Partial<Record<Platform, string>>;
  /** Upload's win landed on this button's box (its crop marks closed in): the page sets the stamp beside it. */
  onWin: (button: DOMRect | null) => void;
  /** The CR switch or the edit changed (§53): the fresh clip. */
  onCr: (clip: Clip) => void;
  /** What the TikTok rows read about the owner's Mac (§47.4): the card's line above Upload says what it is doing. */
  macCtx: TikTokRowContext;
  /** A caption edit was saved on the server (the list and the remembered list hold it from now on). */
  onSaved: (clipId: string, patch: Partial<Captions>) => void;
  /** Auto-posting's one quiet line (§46.2), only while it is on. */
  autoLine?: string | null;
  /** TikTok approved Clip Factory's own public uploads (§42); until then a ticked TikTok goes to the Mac (§47). */
  tiktokApproved?: boolean;
  /** A campaign copy of this clip waits right below it (§39.3). */
  copyHere?: boolean;
  /** The places that are set up (null while loading). */
  ready: Platform[] | null;
  /** The check of what is set up did not work: the card says so and offers to check again. */
  setupFailed: boolean;
  onCheckAgain: () => void;
  /** The top card: its Upload is the screen's one main (vermilion) button; the cards below get a quiet Upload. */
  next: boolean;
  /** Its place in the list while Review first shows its cards: it lifts in (the top one part by part). */
  entry?: number;
  /** Just put back by Undo: the card plays its return (§20.7). */
  returning: boolean;
  onDone: (clipId: string) => void;
  /** Uploaded: the list offers a link to the clip's numbers. */
  onKept: (clip: Clip, posts?: Post[]) => void;
  onThrowAway: (clip: Clip) => void;
  /** Tells the list this card is leaving (or, after a failed Upload, staying after all). */
  onSettling: (clipId: string, on: boolean) => void;
}) {
  const say = useSay();
  const toast = useToast();
  const { me, refresh } = useSession();
  // Back after Undo (or a decline that failed): exactly as it was when Throw away was tapped (CardStash).
  const [back] = useState(() => stashed.get(clip.clipId) ?? null);
  useEffect(() => {
    stashed.delete(clip.clipId);
  }, [clip.clipId]);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  // Use my settings was tapped: the next time the settings turn on, the words cross-fade and Upload lifts into reach.
  const mineTapped = useRef(false);
  const [captions, setCaptions] = useState<Captions>(back?.captions ?? clip.captions);
  // The Post to TikTok sheet (§17.8) is open: only when nothing is set up yet but TikTok is connected (§36.4).
  const [sheet, setSheet] = useState(false);
  // A campaign clip (§38.5): its campaign's card. Until it is read, Upload waits (it must never go to a place the
  // campaign does not pay for). An API without Content Rewards: the clip is a normal clip.
  const cr = useCr();
  // §39.3: the fit of this clip (a campaign clip against its campaign; a normal clip against the ones he is in).
  // An API from before §39 (404) or Content Rewards switched off (503): nothing shows, the card is as before.
  const fitLoad = useClipFit(clip.clipId, cr.state !== "missing" && cr.state !== "soon");
  const clipFit = fitLoad.data;
  // A campaign clip's places hold TikTok only while it can go there: TikTok approved the app, or the owner's Mac posts
  // TikTok (with TikTok's Paid partnership label, §47). The fit's, the card's and the live fit's all read them from
  // here (campaignPlaces).
  const tiktokGoes = tiktokApproved || macOn(me?.settings);
  const servedFit = clipFit?.mode === "campaign" ? (clipFit.fits[0] ?? null) : null;
  const ownFit = servedFit ? { ...servedFit, uploadPlaces: campaignPlaces(servedFit.uploadPlaces, tiktokGoes) } : null;
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [campaignOff, setCampaignOff] = useState(false);
  // The campaign could not be read (a network error or a 5xx): say so, with Check again, never a skeleton for good.
  const [campaignFailed, setCampaignFailed] = useState(false);
  const [campaignTry, setCampaignTry] = useState(0);
  const campaignId = clip.campaignId ?? null;
  // Read again only when something that changes the card changed (the places CR refused, this campaign's own
  // summary), never on every new overview object: each live event reloads the overview (§38.10).
  const linkedKey = JSON.stringify(cr.data?.connection.crLinked ?? {});
  const summary = campaignId ? cr.data?.campaigns.find((c) => c.campaignId === campaignId) : undefined;
  const summaryKey = summary ? `${summary.checkedAt}|${summary.uploadPlaces.join(",")}|${summary.membership}|${summary.state}` : "";
  // The card's very first read takes the one started with the clip list (§73); every later one asks anew.
  const firstCampaignRead = useRef(true);
  useEffect(() => {
    if (!campaignId) return;
    let alive = true;
    const took = firstCampaignRead.current ? takeEarly<Campaign>(campaignEarly(campaignId), { shared: true }) : undefined;
    firstCampaignRead.current = false;
    (took ?? api().crCampaign(campaignId))
      .then((c) => {
        if (!alive) return;
        setCampaign(c);
        setCampaignOff(false);
        setCampaignFailed(false);
      })
      .catch((e) => {
        if (!alive) return;
        const off = crAvailability(e) !== "error";
        setCampaignOff(off);
        setCampaignFailed(!off);
      });
    return () => {
      alive = false;
    };
  }, [campaignId, linkedKey, summaryKey, campaignTry]);
  const isCampaign = !!campaign;
  const campaignWait = !!campaignId && !campaign && !campaignOff;
  const macNow = macOn(me?.settings);
  useEffect(() => {
    if (!campaignId || !me || fitMac.get(clip.clipId) === macNow) return;
    const seen = fitMac.has(clip.clipId);
    fitMac.set(clip.clipId, macNow);
    // The first read of this clip's fit already has it; a change since is read again.
    if (!seen) return;
    reloadFit(clip.clipId);
    setCampaignTry((n) => n + 1);
  }, [campaignId, clip.clipId, macNow, me]);
  // Your Mac posts TikTok (§47): while it is on and TikTok has not approved the app, Upload hands the clip's TikTok to
  // the owner's Mac, which posts it in TikTok Studio exactly as the card's TikTok row says, TikTok's label included.
  // TikTok's tap rule is for apps that post through its API, not for the Mac: then TikTok starts on My settings like
  // every other place (a campaign clip on Everyone with Branded content), and Upload never waits for TikTok's answer.
  const macTikTok = macOn(me?.settings) && !tiktokApproved && !campaignWait;
  const macRef = useRef(macTikTok);
  macRef.current = macTikTok;
  // A campaign clip offers only the places its campaign pays for: the fit's (read again on setup news), else the card's.
  const paidPlaces = ownFit?.uploadPlaces ?? (campaign ? campaignPlaces(campaign.uploadPlaces, tiktokGoes) : null);
  const placesReady: Platform[] | null = campaignWait ? null : ready && paidPlaces && (campaign || ownFit) ? ready.filter((p) => paidPlaces.includes(p)) : ready;
  // Where it goes (§33): the owner's taps on this card, else every place that is set up (a campaign clip: every
  // place its campaign pays for). Nothing is remembered between clips.
  const [picked, setPicked] = useState<Platform[] | null>(back?.picked ?? null);
  const chosen: Platform[] = placesReady
    ? picked
      ? picked.filter((p) => placesReady.includes(p))
      : isCampaign
        ? placesReady
        : defaultUploadTo(placesReady)
    : [];
  function toggle(p: Platform) {
    setPicked(chosen.includes(p) ? chosen.filter((x) => x !== p) : [...chosen, p]);
  }
  const [dirty, setDirty] = useState<Partial<Captions>>(back?.dirty ?? {});
  const [copyBusy, setCopyBusy] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [busy, setBusy] = useState<"confirm" | null>(null);
  const [wentUp, setWentUp] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The last Upload did not finish: the button becomes "Try again", which asks the server to finish it.
  const [keepFailed, setKeepFailed] = useState(!!back?.failed);
  // Upload's own button: a ring while the server is asked, one short nudge when it did not go through.
  const [posting, setPosting] = useState(false);
  const [errored, setErrored] = useState(!!back?.failed);
  useEffect(() => {
    if (!errored) return;
    const t = setTimeout(() => setErrored(false), PRESS_ERROR_MS);
    return () => clearTimeout(t);
  }, [errored]);
  // Try again's note comes in above the button: the page moves with it, so the button stays under the finger.
  const heldAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const was = heldAt.current;
    heldAt.current = null;
    const now = confirmRef.current?.querySelector<HTMLElement>('[data-help~="upload"]')?.getBoundingClientRect().top;
    if (was !== null && now !== undefined && Math.abs(now - was) > 1) window.scrollBy({ top: now - was, behavior: "instant" });
  }, [keepFailed]);
  // That Upload may have reached the server (it holds the clip as uploaded, or the connection dropped): Try again is
  // the one way on. Throw away goes, and the places and words lock (the server keeps what Upload sent).
  const [sent, setSent] = useState(!!back?.failed?.sent);
  const [keepNote, setKeepNote] = useState(back?.failed?.note ?? "");
  // Upload's plane flies when an upload really starts (Try again's arrow turns once it failed); an Upload that is
  // refused or does not finish shakes it.
  // The TikTok sheet's Upload flies its own plane and shakes on its own button when posting fails (§20.11 (a)).
  const keepAct = useAction(keepFailed ? "retry" : "send");
  const sheetAct = useAction("send");
  // The TikTok sheet's choices from the Upload that did not finish: Try again sends them again.
  const lastTikTok = useRef<TikTokPostOptions | undefined>(back?.failed?.tiktok);
  const confirmRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const rows = useRef<PlaceRowsHandle>(null);
  // An Upload that did not finish: the button itself gives the friendly no (one short shake, §79), with the deny sound.
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (!refused) return;
    const t = setTimeout(() => setRefused(0), ACT_FAIL_MS + 40);
    return () => clearTimeout(t);
  }, [refused]);
  const uploadButton = () => confirmRef.current?.querySelector<HTMLElement>('[data-help~="upload"]') ?? null;

  // TikTok's options live in its row on the card (§36): asked for when the owner taps Use my settings or opens the
  // TikTok row (TikTok's rules: this creator's current options, every time), never before. While the Mac posts TikTok
  // they are asked at once, in the background, for the account's name and the longest clip it takes only.
  const tiktokOn = chosen.includes("tiktok");
  const [ttWanted, setTtWanted] = useState(back?.ttWanted ?? false);
  const [ttAsk, setTtAsk] = useState(0);
  const [creator, setCreator] = useState<TikTokCreator | null>(null);
  const [ttError, setTtError] = useState<string | null>(null);
  const [choices, setChoices] = useState<TikTokChoices>(back?.choices ?? NO_TIKTOK_CHOICES);
  // Use my settings was tapped on this card (TikTok's choices are the owner's own tap, never a default). Not needed
  // while the Mac posts TikTok.
  const [applied, setApplied] = useState(back?.applied ?? false);
  // The Mac posts TikTok: the owner changed TikTok's row on this card, so it holds his own choices (`choices`), not My
  // settings. Use my settings puts My settings back.
  const [macOwn, setMacOwn] = useState(back?.macOwn ?? false);
  // The last ask (and so `creator`, or `ttError`) was the Mac mode's shared one (macCreatorInfo), not a fresh one.
  const macAsked = useRef(false);
  // My settings (§36), from the server. YouTube, Instagram and X use them from the start (no TikTok-style rule there);
  // `own` holds this card's changes to them, null until the owner changes one in a row.
  const youtubePrivacy: YoutubePrivacy = me?.settings.youtubePrivacy ?? "public";
  const preset = presetOf(me?.settings.postPreset);
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const [own, setOwn] = useState<CardOptions | null>(back?.own ?? null);
  const opts: CardOptions = own ?? (isCampaign ? campaignCardOptions(preset) : cardOptionsFrom(preset, youtubePrivacy));
  // What TikTok's row holds now. The Mac posts TikTok: TikTok Studio's choices whatever TikTok's API answered, or if it
  // did not; the row starts on My settings (Commercial content as ticked on this clip), a campaign clip on Everyone with
  // Branded content, until the owner changes the row (macOwn).
  const ttCreator: TikTokCreator | null = macTikTok ? macCreator(creator) : creator;
  const ttChoices: TikTokChoices = !macTikTok
    ? choices
    : macOwn
      ? choices
      : isCampaign
        ? campaignTikTokChoices(preset.tiktok, ttCreator!)
        : macTikTokChoices(preset.tiktok, choices);
  // The owner changed something in a row after My settings went on: the button offers to put his settings back.
  const [changed, setChanged] = useState(back?.changed ?? false);
  function setOpt<K extends keyof CardOptions>(platform: K, patch: Partial<CardOptions[K]>) {
    setOwn({ ...opts, [platform]: { ...opts[platform], ...patch } });
    setChanged(true);
  }
  // Use my settings was tapped before TikTok answered: its choices go on as soon as the answer comes.
  const applyWhenAsked = useRef(false);
  // TikTok did not answer after Use my settings: Ask TikTok again then puts his settings on, so the retry is one tap.
  const retryApplies = useRef(false);
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  const mySettingsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ttWanted) return;
    let alive = true;
    setTtError(null);
    // TikTok's rule on its API path: this creator's current options, every time. Only the Mac's ask is shared.
    macAsked.current = macRef.current && !applyWhenAsked.current;
    (macAsked.current ? macCreatorInfo() : api().tiktokCreatorInfo())
      .then((c) => {
        if (!alive) return;
        setCreator(c);
        if (applyWhenAsked.current) {
          applyWhenAsked.current = false;
          applyTikTok(c);
        }
      })
      .catch((e) => {
        if (!alive) return;
        retryApplies.current = retryApplies.current || applyWhenAsked.current;
        applyWhenAsked.current = false;
        setTtError(friendlyMessage(e));
        // The retry button lives in the TikTok row: open it so it is in sight. Not while the Mac posts TikTok: Upload
        // does not need TikTok's answer then.
        if (!macRef.current) rows.current?.open("tiktok");
      });
    return () => {
      alive = false;
    };
    // applyTikTok only reads state setters and the clip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttWanted, ttAsk]);
  const askTikTok = () => (ttWanted ? setTtAsk((n) => n + 1) : setTtWanted(true));
  // The Mac posts TikTok: asked in the background as soon as TikTok is ticked, never waited for.
  useEffect(() => {
    if (macTikTok && tiktokOn) setTtWanted(true);
  }, [macTikTok, tiktokOn]);
  // The card moved to TikTok's API path while open (the Mac turned off, or TikTok approved the app): the Mac's shared
  // answer is dropped and the card is back where TikTok's path starts. Use my settings asks TikTok again, fresh; an
  // open TikTok row asks at once, as opening it does.
  useEffect(() => {
    if (macTikTok) return;
    // His own choices in Mac mode were TikTok Studio's: TikTok's API path starts unpicked again (Commercial content stays).
    if (macOwn) {
      setMacOwn(false);
      setChoices((c) => ({ ...NO_TIKTOK_CHOICES, commercial: c.commercial, yourBrand: c.yourBrand, branded: c.branded }));
    }
    if (!macAsked.current) return;
    macAsked.current = false;
    setCreator(null);
    setTtError(null);
    if (rows.current?.isOpen("tiktok")) setTtAsk((n) => n + 1);
    else setTtWanted(false);
    // Only the move between the two paths counts here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [macTikTok]);
  const askAgain = () => {
    if (retryApplies.current) applyWhenAsked.current = true;
    retryApplies.current = false;
    askTikTok();
  };
  const campaignRef = useRef(isCampaign);
  campaignRef.current = isCampaign;
  function applyTikTok(c: TikTokCreator) {
    // A campaign clip: Everyone, with Branded content ticked (this tap is the owner's own action, §17.8).
    const mine = campaignRef.current ? campaignTikTokChoices(presetRef.current.tiktok, c) : myTikTokChoices(presetRef.current.tiktok, c, choicesRef.current);
    setChoices(mine);
    setApplied(true);
    // Nothing TikTok offers fits (or the clip is too long for TikTok): the row opens to say why.
    if (!choicesReady(mine) || tooLongForTikTok(clip.durationSec, c.maxDurationSec)) rows.current?.open("tiktok");
  }
  // Use my settings' answer on the rows: each draws one tick, one after another, then they are gone.
  const [rowTicks, setRowTicks] = useState(0);
  useEffect(() => {
    if (!rowTicks) return;
    const t = setTimeout(() => setRowTicks(0), ROW_TICKS_MS);
    return () => clearTimeout(t);
  }, [rowTicks]);
  /** "Use my settings": every ticked place gets the owner's saved settings; TikTok's go on with this one tap. */
  function useMySettings() {
    // Already on (no TikTok to wait for): the rows answer the tap at once.
    if (!changed && (!tiktokOn || applied || macTikTok)) setRowTicks((n) => n + 1);
    mineTapped.current = true;
    setOwn(null);
    setChanged(false);
    // The Mac posts TikTok: its row goes back to My settings (Commercial content as ticked), nothing to ask TikTok.
    if (macTikTok) {
      setMacOwn(false);
      return;
    }
    if (!tiktokOn) return;
    if (creator && !macAsked.current) return applyTikTok(creator);
    retryApplies.current = false;
    applyWhenAsked.current = true;
    askTikTok();
  }
  const ttTooLong = !!creator && tooLongForTikTok(clip.durationSec, creator.maxDurationSec);
  const ttCampaignProblem = isCampaign ? campaignTikTokProblem(ttChoices) : null;
  const ttReady = !!ttCreator && choicesReady(ttChoices) && !ttTooLong && !ttCampaignProblem;
  // The settings are on: places other than TikTok use them from the start; TikTok needs the owner's tap, unless the
  // Mac posts it (then TikTok uses them from the start too).
  const settingsOn = !changed && (!tiktokOn || applied || macTikTok);
  // His tap turned them on (now, or once TikTok answered): the words cross-fade, then Upload lifts once into reach.
  const [mineSwap, setMineSwap] = useState(0);
  useEffect(() => {
    if (!settingsOn || !mineTapped.current) return;
    mineTapped.current = false;
    setMineSwap((n) => n + 1);
    setRowTicks((n) => n + 1);
    const up = confirmRef.current?.querySelector<HTMLElement>('[data-help~="upload"]');
    if (!up || pixelCalm() || typeof up.animate !== "function") return;
    up.animate(
      [
        { transform: "translateY(4px)", opacity: 0.6 },
        { transform: "none", opacity: 1 },
      ],
      { duration: DRAW_TOKENS["--dur-lift"], easing: EASE_SETTLE, delay: SWAP_LEAD_MS },
    );
  }, [settingsOn]);
  const ttAsking = ttWanted && !creator && !ttError;
  // TikTok's answer only holds Upload back on its API path; the Mac never waits for it.
  const ttErrorNow = macTikTok ? null : ttError;
  const ttAskingNow = !macTikTok && ttAsking;
  // Use my settings is the one thing to tap first (TikTok's API needs his own tap, §17.8): it is the card's main button
  // until then, and Upload steps back to glass.
  const mineFirst = tiktokOn && !macTikTok && !applied && !ttReady && !ttErrorNow && !ttAskingNow && !ttTooLong;
  // Stable, so the open sheet is not re-set-up on every typed letter (§17.8).
  const closeSheet = useCallback(() => setSheet(false), []);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The latest unsaved edits, and whether the clip was already uploaded or thrown away (then nothing more is saved).
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const settled = useRef(false);
  // The caption patch on its way to the server right now (the timed save's or flush's), so it is never sent twice.
  const sending = useRef<Partial<Captions> | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  // Ask Clip Factory asks before taking the owner away from a caption edit that is not saved yet (§19.8).
  useUnsaved(() => !settled.current && Object.keys(dirtyRef.current).length > 0);

  // Fresh presigned links after the old ones expired (keyed by the link they replace, so a list reload wins).
  const [media, setMedia] = useState<{ was: string | undefined; videoUrl?: string; coverUrl?: string } | null>(null);
  const renewing = useRef(0);
  const videoUrl = media && media.was === clip.videoUrl ? media.videoUrl : clip.videoUrl;
  const coverUrl = media && media.was === clip.videoUrl ? media.coverUrl : clip.coverUrl;

  // The fresh links could not be read either: the player says so, with a real Try again (§94 C1).
  const [mediaFailed, setMediaFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  /** A video or cover failed to load (most often an expired link): ask for the clip again and swap in new links. */
  async function renewMedia(e: SyntheticEvent<HTMLVideoElement | HTMLImageElement>) {
    const el = e.currentTarget;
    if (Date.now() - renewing.current < MEDIA_RENEW_MS) return;
    renewing.current = Date.now();
    await fetchMedia(el instanceof HTMLVideoElement ? el : null);
  }

  async function fetchMedia(el: HTMLVideoElement | null) {
    try {
      const fresh = await api().getClip(clip.clipId);
      setMediaFailed(false);
      if (fresh.videoUrl === videoUrl && fresh.coverUrl === coverUrl) return true;
      setMedia({ was: clip.videoUrl, videoUrl: fresh.videoUrl, coverUrl: fresh.coverUrl });
      if (el) requestAnimationFrame(() => el.load());
      return true;
    } catch {
      setMediaFailed(true);
      toast.error(VIDEO_FAILED);
      return false;
    }
  }

  // Leaving Review (or closing the app, or Throw away) within the save delay still saves what was typed. The patch the
  // timed save is sending right now is not sent twice. A failed save says so on the app's toasts, which outlive the card.
  const flush = useCallback(() => {
    const patch = dirtyRef.current;
    if (settled.current || !Object.keys(patch).length || sending.current === patch) return;
    clearTimeout(timer.current);
    sending.current = patch;
    void api()
      .updateClip(clip.clipId, patch)
      .then(
        () => {
          onSavedRef.current(clip.clipId, patch);
          // Thrown away meanwhile: Undo brings the card back with nothing left to save.
          const kept = stashed.get(clip.clipId);
          if (kept?.dirty === patch) stashed.set(clip.clipId, { ...kept, dirty: {} });
        },
        (e: unknown) => toastRef.current.error(friendlyMessage(e)),
      )
      .finally(() => {
        if (sending.current === patch) sending.current = null;
      });
  }, [clip.clipId]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  // Edits save themselves shortly after typing stops, so nothing is lost if the owner walks away.
  useEffect(() => {
    if (!Object.keys(dirty).length) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const patch = dirty;
      setSave("saving");
      sending.current = patch;
      try {
        await api().updateClip(clip.clipId, patch);
        onSavedRef.current(clip.clipId, patch);
        setDirty((d) => {
          const rest = { ...d };
          for (const k of Object.keys(patch) as (keyof Captions)[]) if (rest[k] === patch[k]) delete rest[k];
          return rest;
        });
        setSave("saved");
      } catch {
        setSave("failed");
      } finally {
        if (sending.current === patch) sending.current = null;
      }
    }, CAPTION_SAVE_MS);
    return () => clearTimeout(timer.current);
  }, [dirty, clip.clipId]);

  function edit(patch: Partial<Captions>) {
    setCaptions((c) => ({ ...c, ...patch }));
    setDirty((d) => ({ ...d, ...patch }));
  }

  function leave() {
    setLeaving(true);
    setTimeout(() => onDone(clip.clipId), LEAVE_MS);
    void refresh().catch(() => undefined);
  }

  // Nothing is set up yet: Upload saves the clip the old way, and it goes up once a place is set up (§33.1). Never for
  // a campaign clip: it needs its places (§38.14).
  const noneReady = !isCampaign && !!placesReady && placesReady.length === 0;
  // Nothing set up (or not known yet): a caption row for every place he did not skip (rule S, §48.3). With none ready
  // every skip counts; with all five skipped, all five rows stay, so the clip still has its captions.
  const unskipped = withoutSkipped(PLATFORM_ORDER, me?.settings.setupSkipped);
  const everyPlace = unskipped.length ? unskipped : PLATFORM_ORDER;

  async function confirm() {
    // The logo and text are still being drawn (§53 C5): the file is not final yet.
    if (isWorking(clip)) {
      keepAct.fail({ sound: false });
      toast.error(WORKING_LINE);
      return;
    }
    // A campaign clip goes up the campaign way only when it can earn (the API refuses it too, §39.3).
    if (fitWhy && !keepFailed) {
      keepAct.fail({ sound: false });
      toast.error(fitWhy);
      return;
    }
    // Also on Try again: a place picked, or none turned off, is checked every time.
    if (!noneReady && !chosen.length) {
      keepAct.fail({ sound: false });
      toast.error(isCampaign ? "Pick where it goes, then tap Upload." : "Pick at least one place to upload to.");
      return;
    }
    if (captionsTooLong(captions, noneReady ? everyPlace : chosen)) {
      keepAct.fail({ sound: false });
      // Opens the too-long row (it may be scrolled out of sight) and names the platform.
      const name = rows.current?.showTooLong();
      toast.error(
        name
          ? `Your ${name} caption is too long. Make it shorter, then tap Upload.`
          : "One caption is too long. Make it shorter, then tap Upload.",
      );
      return;
    }
    // TikTok is one of the places: its choices are on the card (Use my settings, or the TikTok row), §36.
    if (tiktokOn) {
      if (!ttReady) {
        keepAct.fail({ sound: false });
        if (!ttCreator && !ttError) {
          // The fix is Use my settings, far above on a phone: take him there.
          mySettingsRef.current?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
          mySettingsRef.current?.querySelector("button")?.focus({ preventScroll: true });
        } else rows.current?.open("tiktok");
        toast.error(uploadWhy ?? "Tap Use my settings first.");
        return;
      }
      keepAct.play();
      // The Mac posts TikTok: `tiktokMac` says these are the card's own choices, which the Mac posts as they are.
      await upload(tiktokOptions(ttChoices, ttCreator!), macTikTok);
      return;
    }
    // TikTok unticked in Mac mode with Your brand or Branded content still ticked on its row: the clip keeps that label,
    // so a later Post with my Mac or Send these to my Mac posts it with it (`tiktokMac`, Clip.tiktokLabel).
    if (macTikTok && !isCampaign && !noneReady && tiktokLabel(ttChoices) && choicesReady(ttChoices)) {
      keepAct.play();
      await upload(tiktokOptions(ttChoices, ttCreator!), true);
      return;
    }
    // Nothing set up but TikTok connected (a step still waits): TikTok's own sheet asks first, as before §33.
    // Try again keeps the choices already made there.
    const haveTikTok = keepFailed && !!lastTikTok.current;
    let tiktokGoing = false;
    if (noneReady && !haveTikTok && me?.settings.platforms.includes("tiktok")) {
      setBusy("confirm");
      tiktokGoing = await api()
        .listAccounts()
        .then((all) => all.find((a) => a.platform === "tiktok")?.status === "connected")
        .catch(() => false);
      setBusy(null);
    }
    if (tiktokGoing) {
      setSheet(true);
      return;
    }
    // The plane (or Try again's arrow) plays only now that an upload really starts: not on the tap that opens the
    // TikTok sheet, and never on a refused Upload (§20.5, §20.8).
    keepAct.play();
    await upload(haveTikTok ? lastTikTok.current : undefined);
  }

  /** Upload's win (§79 R1): pixel crop marks close in on Upload (following it as the page moves), then its confetti. */
  function celebrate() {
    requestAnimationFrame(() => {
      let from = centerOf(confirmRef.current);
      const button = uploadButton();
      // Where Upload was at the tap: the card may have left by the time the crop marks close (no Undo wait).
      const at = button?.getBoundingClientRect() ?? null;
      void cropMarks(button, "fire").then(() => {
        if (confirmRef.current?.isConnected) from = centerOf(confirmRef.current);
        burst(from, 120);
        // Then the stamp (§100.6), beside the button, never over it.
        onWin(button?.isConnected ? button.getBoundingClientRect() : at);
      });
    });
  }

  /** The chosen places' marks light up in order, at the Upload that starts (decoration: nothing waits for it). */
  function lightChips() {
    if (pixelCalm()) return;
    cardRef.current?.querySelectorAll<HTMLElement>(".upload-chip.is-on, .upload-going .mark").forEach((chip, i) => {
      if (typeof chip.animate !== "function") return;
      chip.animate([{ scale: "1" }, { scale: "1.07", offset: 0.4 }, { scale: "1" }], { duration: CHIP_LIGHT_MS, delay: i * CHIP_LIGHT_STEP_MS, easing: EASE_SETTLE });
    });
  }

  async function upload(tiktok?: TikTokPostOptions, mac = false) {
    lastTikTok.current = tiktok;
    lightChips();
    setBusy("confirm");
    setKeepNote("");
    clearTimeout(timer.current);
    settled.current = true;
    onSettling(clip.clipId, true);
    // §94: a first Upload waits 8 s behind Undo (never Try again: that Upload may already be on the server). The win
    // plays at the tap, the card leaves, and Undo brings it back exactly as it was. Leaving Review meanwhile still
    // uploads it when the time is up.
    const waited = !keepFailed;
    // The mock API sends at once (no wait): then nothing leaves early and the card works as before.
    const realWait = waited && uploadUndoMs() > 0;
    const stash: CardStash = { captions, dirty, picked, own, changed, choices, applied, ttWanted, macOwn };
    if (realWait) {
      stashed.set(clip.clipId, stash);
      const wait = waitToUpload(clip, toast, LEAVE_MS);
      setSheet(false);
      celebrate();
      setLeaving(true);
      if (!(await wait)) {
        // Undo: nothing was sent. A card still on the page (Undo inside its leaving motion) is as it was; one that had
        // left comes back as a new card that reads the stash itself.
        if (cardRef.current) stashed.delete(clip.clipId);
        settled.current = false;
        onSettling(clip.clipId, false);
        setLeaving(false);
        setBusy(null);
        return;
      }
    }
    /** The Upload did not go through after its wait: the card comes back with Try again (and its words and places). */
    const comeBack = (sentAlready: boolean, note: string) => {
      if (!realWait) return false;
      stashed.set(clip.clipId, { ...stash, failed: { sent: sentAlready, note, tiktok } });
      onSettling(clip.clipId, false);
      if (!sentAlready) letGo(clip.clipId);
      uploadBack(clip.clipId);
      return true;
    };
    /** The button holds its place for what comes next, then nudges once. */
    const didNotGo = () => {
      setPosting(false);
      heldAt.current = uploadButton()?.getBoundingClientRect().top ?? null;
      if (!sheet) setErrored(true);
    };
    setErrored(false);
    setPosting(true);
    try {
      // Only the words changed on this card (never the whole set, which may be older than what the server holds).
      const out = await uploadClip(
        api(),
        clip.clipId,
        Object.keys(dirty).length ? dirty : undefined,
        tiktok,
        chosen.length ? chosen : undefined,
        chosen.length ? optionsFor(chosen, opts) : undefined,
        mac,
      );
      // A Review card's own Upload never marks its clip `auto`: auto-posting sent it first (§46.13). It leaves Review
      // with a calm note; no burst, no "Uploading to…", and these places are not remembered as his pick.
      const sentFirst = out.kind === "uploading" ? sentFirstLine(out.clip) : null;
      if (out.kind === "uploading" && sentFirst) {
        setSheet(false);
        toast.info(sentFirst);
        onKept(out.clip, out.posts);
        leave();
        return;
      }
      if (out.kind === "uploading") {
        setSheet(false);
        // The server said yes: the button draws its tick and the chosen marks light once more.
        setWentUp(true);
        // The win (§79 R1): played at the tap after a real wait; right now otherwise (Try again, or no wait at all).
        if (!realWait) {
          celebrate();
          lightChips();
        }
        toast.success(uploadedMessage(out.posts));
        if (tiktok && chosen.includes("tiktok")) toast.info(TIKTOK_PROCESSING);
        onKept(out.clip, out.posts);
        // The card stays long enough for the tick to be seen (a card that left at the tap is gone already).
        if (realWait) leave();
        else setTimeout(leave, WENT_HOLD_MS);
        return;
      }
      if (out.kind === "gone") {
        toast.error(out.message);
        leave();
        return;
      }
      if (comeBack(true, STILL_WORKING)) {
        toast.error(STILL_WORKING);
        return;
      }
      didNotGo();
      setKeepFailed(true);
      setSent(true);
      setKeepNote(STILL_WORKING);
      setBusy(null);
      (sheet ? sheetAct : keepAct).fail();
      if (!sheet && !pixelCalm()) setRefused((n) => n + 1);
    } catch (e) {
      onSettling(clip.clipId, false);
      didNotGo();
      setKeepFailed(true);
      // Refused (4xx): the server did not take it, so it can still be changed or thrown away, even after an earlier
      // try that lost its connection (a 409 never lands here: uploadClip handles it). Anything else (no connection,
      // a server error) may have reached it: from now on Try again is the way on.
      const refused = e instanceof ApiError && e.status >= 400 && e.status < 500;
      if (comeBack(!refused, "")) {
        toast.error(friendlyMessage(e));
        return;
      }
      if (refused) {
        settled.current = false;
        setSent(false);
      } else setSent(true);
      // The error toast plays the deny sound.
      (sheet ? sheetAct : keepAct).fail({ sound: false });
      if (!sheet && !pixelCalm()) setRefused((n) => n + 1);
      toast.error(friendlyMessage(e));
      setBusy(null);
    }
  }

  /** "Make a FaZe Clips copy" (§39.3): a new campaign clip of the same moment; it arrives right below this one. */
  async function makeCopy(campaignId: string, campaignAnyway: string[]) {
    setCopyBusy(true);
    try {
      copy.started(await remakeClip(clip, campaignId, campaignAnyway));
      reloadFit(clip.clipId);
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setCopyBusy(false);
    }
  }

  /** "Fix it for me": #Ad first and every required tag back in the card's captions, with an 8 s Undo. */
  async function fixCaptions() {
    if (!live) return false;
    setFixing(true);
    const before = captions;
    try {
      const out = await api().crFitCaptions({ clipId: clip.clipId, campaignId: live.campaignId, captions: { ...captions } });
      const places = campaignPlaces(live.uploadPlaces, tiktokGoes);
      const going = places.filter((p) => chosen.includes(p));
      const words = fixedWords(live, going.length ? going : places, captions);
      edit(out);
      toast.undo(words, { onUndo: () => edit(before), onCommit: () => undefined });
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setFixing(false);
    }
  }

  // A campaign clip's captions get the campaign's tags in as soon as the campaign is read (once per clip and campaign), so
  // they are in the boxes before Upload, not only added by the publisher. What the owner typed stays (tags are only added).
  const tagsPut = useRef(new Set<string>());
  const campaignRequired = campaign
    ? [campaign.rules?.disclosure.caption ?? "#Ad", ...(campaign.rules?.requiredHashtags ?? []), ...(campaign.rules?.requiredTags ?? [])]
    : null;
  useEffect(() => {
    if (!campaign || !campaignId || !campaignRequired || clip.status !== "review") return;
    const key = `${clip.clipId}|${campaignId}|${campaignRequired.join(",")}`;
    if (tagsPut.current.has(key)) return;
    const lacking = [captions.youtubeDescription, captions.tiktok, captions.instagram, captions.facebook, captions.x].some((t) => t && missingRequired(t, campaignRequired));
    if (!lacking) return;
    tagsPut.current.add(key);
    api()
      .crFitCaptions({ clipId: clip.clipId, campaignId, captions: { ...captions } })
      .then((out) => edit(out))
      .catch(() => tagsPut.current.delete(key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign, campaignId, clip.clipId, clip.status]);

  /** "I added it": Content Rewards knows that account now (the place row's and the fit block's, the same PATCH). */
  async function relink(p: Platform) {
    try {
      const connection = await api().crPatchConnection({ relinked: p });
      patchCr((d) => ({ ...d, connection }));
      void reloadCr();
      if (campaignId) setCampaign(await api().crCampaign(campaignId));
      reloadFit(clip.clipId);
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    }
  }

  /** "Turn on Branded content" (TikTok's own words): his own tap puts the campaign's TikTok choices on (§17.8). */
  function turnOnBranded() {
    // The Mac posts TikTok: a campaign clip's row starts on Everyone with Branded content, so that start goes back on.
    if (macTikTok) {
      setMacOwn(false);
      toast.success(BRANDED_ON);
      return;
    }
    if (creator) {
      setChoices(campaignTikTokChoices(presetRef.current.tiktok, creator));
      setApplied(true);
      toast.success(BRANDED_ON);
      return;
    }
    applyWhenAsked.current = true;
    askTikTok();
  }

  function throwAway() {
    // What was typed within the save delay is saved, and the card is kept as it is now, for Undo.
    flush();
    stashed.set(clip.clipId, { captions, dirty: dirtyRef.current, picked, own, changed, choices, applied, ttWanted, macOwn });
    clearTimeout(timer.current);
    settled.current = true;
    setLeaving(true);
    // A no is swept off to the left while it crumbles into pixel blocks (§79 R3); its neighbours then rise into the gap.
    // Calm motion (or no Web Animations): the old quiet fade, then it goes.
    const card = cardRef.current;
    if (!card || pixelCalm() || typeof card.animate !== "function") {
      setTimeout(() => onThrowAway(clip), LEAVE_MS);
      return;
    }
    // It tips a little as it goes (rotate alone, beside the dissolve's own transform).
    card.animate([{ rotate: "0deg" }, { rotate: "-3deg" }], { duration: LEAVE_MS, easing: EASE_SETTLE });
    // The next card starts up while the last blocks still fade, so there is never an empty beat between the two.
    const faded = new Promise<void>((done) => setTimeout(done, PX_SWEEP_MS - GO_OVERLAP_MS));
    void Promise.race([pixelDissolve(card, { dir: "left" }), faded]).then(() => onThrowAway(clip));
  }

  const passed = clip.checklist.items.filter((i) => i.pass).length;
  const [checksSeen, setChecksSeen] = useState(false);
  // Commercial content is on but says nothing about whose: TikTok's own words go on Upload's hover text and the line.
  const ttNoWhose = tiktokOn && !!ttCreator && ttChoices.commercial && !ttChoices.yourBrand && !ttChoices.branded;
  // §39.3: the fit again for what this card holds now (captions, places, TikTok's Branded content).
  const live = ownFit
    ? liveFit(ownFit, {
        captions,
        chosen: placesReady ? chosen : null,
        tiktok: tiktokOn && ttChoices.privacy ? { brandContent: ttChoices.commercial && ttChoices.branded } : null,
      })
    : null;
  const copyCampaign = live ? live.campaignId : (clipFit?.suggestion?.campaignId ?? null);
  // Where its campaign copy stands, from the copy's own job (a failed or thrown-away copy can be made again).
  const copy = useCopy(clip.clipId, copyCampaign ? clipFit?.remakes[copyCampaign] : undefined, copyHere);
  const copyState = copy.state;
  // The block's own main button (a copy, new clips, the one thing first): then Upload steps back to glass.
  const blockMain = live && copyState === "none" ? fitMain(live) : null;
  // While the copy it needs is being made (or is here), Upload's words say that, not "Tap Make a … copy first."
  const copySays = live && !live.canUpload && fitMain(live)?.fix?.kind === "remake" ? copyLine(copyState, live.campaignName) : null;
  const fitSays = live ? (copySays ?? uploadOffWords(live)) : null;
  const fitWhy = fitSays === null ? null : say(fitSays);
  const suggested = suggestedFit(clipFit);
  // Why Upload is off because of TikTok, in plain words (null when TikTok is ready or not ticked).
  const ttWhy = tiktokBlockReason({
    on: tiktokOn,
    ready: ttReady,
    error: !!ttErrorNow,
    asking: ttAskingNow,
    answered: !!ttCreator,
    tooLong: ttTooLong,
    privacy: ttChoices.privacy,
    campaignProblem: ttCampaignProblem,
    noWhose: ttNoWhose,
  });
  // §53 C5: Upload waits while the logo and text are being drawn.
  const uploadWhy: string | null = fitWhy ?? ttWhy ?? (isWorking(clip) ? WORKING_LINE : null);
  const placesShown = placesReady && !noneReady ? chosen : everyPlace;
  // The line above Upload follows the card's own TikTok row: who sees it, and the label the Mac adds (every campaign clip
  // is a paid partnership).
  const macLine = macUploadLine(macCtx, ttChoices.privacy === "PUBLIC_TO_EVERYONE", tiktokLabel(ttChoices) ?? (isCampaign ? MAC_LABEL_PAID : null));

  // Arriving (Review's first cards): the card lifts; on the top card its parts follow one at a time.
  const arriving = entry !== undefined;
  const lead = entry === 0;
  return (
    <article
      ref={cardRef}
      className={`review-card glass${live || campaign ? " review-card--campaign" : ""}${leaving ? " is-leaving" : returning ? " is-returning" : arriving ? " lift-in" : ""}`}
      style={arriving ? { ["--lift-delay" as string]: `${Math.min(entry * DRAW_TOKENS["--stagger"], DRAW_TOKENS["--stagger-max"])}ms` } : undefined}
      aria-labelledby={`hook-${clip.clipId}`}
    >
      {live ? (
        <CampaignFit
          clipId={clip.clipId}
          fit={live}
          primary={next}
          copy={copyState}
          onRemake={() => makeCopy(live.campaignId, live.softCodes)}
          remaking={copyBusy}
          onFixCaptions={fixCaptions}
          fixing={fixing}
          onBranded={turnOnBranded}
          onAdded={relink}
          skipped={me?.settings.setupSkipped}
        />
      ) : campaign ? (
        <CampaignStrip campaign={campaign} />
      ) : null}
      <div className="review-card__head">
        {/* The reel's card (§100.6): a mono "Clip 1 of 7", the name, then one tag row: its length, its moment, its
            layout, and the score as the card's one accent tag. */}
        <Caption className="review-card__place">
          Clip {place.n} of {place.of}
        </Caption>
        <h2 className={`review-card__hook user-text${lead ? " lift-in" : ""}`} style={lead ? partStyle(CARD_ENTRY.name) : undefined} id={`hook-${clip.clipId}`} tabIndex={-1}>
          {clip.hook}
        </h2>
        <div className="review-card__tags">
          <Tag accent={next}>
            <span className="sr-only">Score </span>
            {clip.score}/10
          </Tag>
          <Tag>
            <span className="sr-only">Length </span>
            {timecode(clip.durationSec)}
          </Tag>
          <Tag>{MOMENT_LABEL[clip.momentType]}</Tag>
          <Tag>{clip.layout === "facecam_top" ? "Facecam on top" : "Blurred fill"}</Tag>
          {hitMark(clip) ? (
            <Tag>
              <Icon name="chart" size={14} />
              {hitMark(clip)}
            </Tag>
          ) : null}
        </div>
        <TakeEdit clip={clip} onClip={onCr} locked={busy !== null || leaving || sent} />
        <p className="review-card__summary user-text">{clip.summary}</p>
        <WhyPicked text={clip.pickedFor} />
        <p className="review-card__source">
          {/* The icon sits inside the link (or the plain line), so it never wraps onto a line of its own. */}
          {clip.sourceUrlAt ? (
            <a href={clip.sourceUrlAt} target="_blank" rel="noreferrer noopener" className="text-link">
              <Icon name="link" size={16} />
              From {timecode(clip.sourceStart)} to {timecode(clip.sourceEnd)} in the source
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="review-card__source-text">
              <Icon name="link" size={16} />
              From {timecode(clip.sourceStart)} to {timecode(clip.sourceEnd)} in the source
            </span>
          )}
        </p>
      </div>

      <div className="review-card__media">
        {/* The clip and its Try again ride together: beside the words this is sticky, held in the middle of the
            screen while its card is on screen (§104). */}
        <div className="review-card__stick">
          <div className="player">
            {videoUrl ? (
              <video
                className={`player__video${lead ? " fade-in" : ""}`}
                style={lead ? { ["--fade-delay" as string]: `${CARD_ENTRY.picture}ms` } : undefined}
                src={videoUrl}
                poster={coverUrl}
                ref={videoRef}
                onError={renewMedia}
                controls
                playsInline
                preload="none"
                aria-label={`Clip: ${clip.hook}`}
              />
            ) : (
              <>
                {coverUrl ? (
                  <img
                    className={`player__video${lead ? " fade-in" : ""}`}
                    style={lead ? { ["--fade-delay" as string]: `${CARD_ENTRY.picture}ms` } : undefined}
                    src={coverUrl}
                    alt={`Cover for: ${clip.hook}`}
                    onError={renewMedia}
                  />
                ) : null}
                <span className="player__note">
                  <Icon name="play" size={16} />
                  No preview
                </span>
              </>
            )}
          </div>
          {mediaFailed ? (
            <div className="review-card__media-bad" role="alert">
              <p className="small">{VIDEO_FAILED_LINE}</p>
              <Button variant="glass" size="sm" icon="retry" act="retry" onClick={() => fetchMedia(videoRef.current)}>
                Try again
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="review-card__body">
        <details className="checklist" onToggle={(e) => e.currentTarget.open && setChecksSeen(true)}>
          <summary className="checklist__summary">
            <span>Checks before posting</span>
            <span className={`checklist__score${passed === clip.checklist.items.length ? " is-ok" : ""}`}>
              <Roll n={passed} text={String(passed)} /> of {clip.checklist.items.length} passed
            </span>
            <Icon name="chevronRight" size={18} className="icon checklist__chev act-turn" />
          </summary>
          <ClipFilm />
          <ul className="checklist__items">
            {clip.checklist.items.map((i, n) => (
              <li key={i.key} className={i.pass ? "is-pass" : "is-fail"}>
                {/* The ticks draw one after another once the fold has settled, the first time it opens. */}
                {i.pass ? (
                  <DrawIcon name="checkCircle" size={18} play={checksSeen} delay={CHECKS_SETTLE_MS + n * CHECKS_STAGGER_MS} />
                ) : (
                  <Icon name="xCircle" size={18} />
                )}
                <span>
                  {i.label}
                  <span className="sr-only">{i.pass ? ", passed" : ", needs attention"}</span>
                  {i.note ? <span className="checklist__note user-text">{i.note}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          {clip.checklist.fixes.length ? (
            <div className="checklist__fixes">
              <span className="field__label">Ideas to make it better</span>
              <ul>
                {clip.checklist.fixes.map((f) => (
                  <li key={f} className="user-text">
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </details>

        <CrSwitch clip={clip} onClip={onCr} />

        {suggested ? (
          <FitSuggestion clipId={clip.clipId} fit={suggested} copy={copyState} onCopy={(anyway) => makeCopy(suggested.campaignId, anyway)} busy={copyBusy} />
        ) : null}

        {/* Once the server may hold the clip as uploaded (`sent`), where it goes and its words lock: Try again finishes
            what Upload sent, so a change here would be lost (a disabled fieldset turns off every control in it). */}
        <fieldset className="review-card__edit" disabled={sent} style={{ display: "contents" }}>
        {placesReady ? (
          <UploadToChips
            ready={placesReady}
            chosen={chosen}
            onToggle={toggle}
            accounts={accounts}
            campaign={
              campaign
                ? {
                    lines: placesLines(campaign, tiktokGoes).map(say),
                    unlinked: unlinkedPlaces(campaign, cr.data?.connection),
                    onRelinked: relink,
                  }
                : undefined
            }
          />
        ) : setupFailed ? (
          <div className="upload-to upload-to--none">
            <p className="callout callout--bad" role="alert">
              <Icon name="alert" size={18} />
              <span>Couldn&apos;t check your places. Tap Check again.</span>
            </p>
            <Button variant="glass" icon="retry" act="retry" onClick={onCheckAgain}>
              Check again
            </Button>
          </div>
        ) : campaignWait && campaignFailed ? (
          <div className="upload-to upload-to--none" data-cr="campaign-failed">
            <p className="callout callout--bad" role="alert">
              <Icon name="alert" size={18} />
              <span>Couldn&apos;t check the campaign. Tap Check again.</span>
            </p>
            <Button variant="glass" icon="retry" act="retry" onClick={() => (setCampaignFailed(false), setCampaignTry((n) => n + 1))}>
              Check again
            </Button>
          </div>
        ) : (
          <Skeleton className="line-skel" />
        )}

        {placesReady && !noneReady && chosen.length ? (
          <div className="my-settings" data-help="use-my-settings" ref={mySettingsRef}>
            <Button
              variant={mineFirst && next && !blockMain ? "primary" : "glass"}
              size="lg"
              block
              icon={settingsOn ? "checkCircle" : "sliders"}
              act="tick"
              className={settingsOn ? "btn--bone my-settings__btn is-on" : "my-settings__btn"}
              loading={ttAsking && applyWhenAsked.current}
              aria-describedby={`mine-${clip.clipId}`}
              data-help-clear=""
              onClick={useMySettings}
            >
              {mineSwap ? (
                <span key={`${settingsOn}-${mineSwap}`} className="swap-text my-settings__words">
                  {settingsOn ? "Your settings are on" : "Use my settings"}
                </span>
              ) : settingsOn ? (
                "Your settings are on"
              ) : (
                "Use my settings"
              )}
            </Button>
            <p className="my-settings__note" id={`mine-${clip.clipId}`}>
              {/* The button already says "Your settings are on". Before his tap, the line says why to tap it, once: the
                  line above Upload keeps it for screen readers only. */}
              {changed ? "You changed some. Tap to put yours back." : mineFirst ? MINE_NOTE : "Tap a place below to change it for this clip."}
            </p>
          </div>
        ) : null}

        <PlaceRows
          places={placesShown}
          ticked={rowTicks}
          captions={captions}
          onChange={edit}
          handle={rows}
          settings={!!placesReady && !noneReady}
          options={opts}
          onOptions={setOpt}
          campaign={campaign ? { required: [campaign.rules?.disclosure.caption ?? "#Ad", ...(campaign.rules?.requiredHashtags ?? []), ...(campaign.rules?.requiredTags ?? [])] } : undefined}
          tiktok={{
            creator: ttCreator,
            error: ttErrorNow,
            asking: ttAsking,
            onAskAgain: askAgain,
            choices: ttChoices,
            onChoices: (patch) => {
              const settingsChanged = "privacy" in patch || "comments" in patch || "duet" in patch || "stitch" in patch;
              // The Mac posts TikTok: the row starts on My settings; a change makes it this clip's own (Commercial content
              // alone keeps a normal clip on My settings: it is about this clip only, never in My settings).
              if (macTikTok) {
                setChoices({ ...ttChoices, ...patch });
                if (settingsChanged || isCampaign) setMacOwn(true);
                if (settingsChanged) setChanged(true);
                return;
              }
              setChoices((c) => ({ ...c, ...patch }));
              // Commercial content is about this clip only (never in My settings), so ticking it keeps "Your settings are on".
              if (applied && settingsChanged) setChanged(true);
            },
            durationSec: clip.durationSec,
            // The Mac posts TikTok: TikTok was asked already; opening the row asks again only after it did not answer.
            onOpen: () => (macTikTok && ttError ? askTikTok() : setTtWanted(true)),
            mac: macTikTok,
          }}
        />
        </fieldset>
        <p className={`save-state is-${save}`} aria-live="polite">
          {save === "saving"
            ? "Saving…"
            : save === "saved"
              ? "Captions saved"
              : save === "failed" && !sent
                ? `Not saved yet. ${keepFailed ? "Try again" : "Upload"} saves your changes.`
                : ""}
        </p>

        {keepFailed ? (
          <div className="keep-again keep-again--review">
            <p className="keep-again__text">
              <Icon name="alert" size={18} />
              <span>Uploading this clip did not finish. Tap Try again.</span>
            </p>
            {sent ? <p className="keep-again__note small">It&apos;s already sent, so you can&apos;t change it now.</p> : null}
            <p className="keep-again__note" role="status">
              {keepNote}
            </p>
          </div>
        ) : null}
        {campaign && !live && !keepFailed ? (
          <p className="cr-after small" data-help="cr-send-now">
            {afterUploadLine(cr.data?.connection, campaign.membership)}
          </p>
        ) : null}
        {placesReady && !keepFailed && !noneReady ? (
          <p className={`upload-going${chosen.length && !uploadWhy ? "" : " is-none"}${busy === "confirm" || wentUp ? " is-lit" : ""}`} id={`going-${clip.clipId}`} aria-live="polite">
            {/* The chosen places' marks, right above Upload: they light up as it goes (pictures only, the words say it). */}
            {chosen.length && !uploadWhy ? (
              <span className="upload-going__marks" aria-hidden="true">
                {chosen.map((p, i) => (
                  <span key={p} style={{ ["--i" as string]: i }}>
                    <PlatformMark platform={p} size={16} />
                  </span>
                ))}
              </span>
            ) : null}
            {mineFirst && uploadWhy === USE_MINE_FIRST ? <span className="sr-only">{uploadWhy}</span> : (uploadWhy ?? goingToLine(chosen))}
          </p>
        ) : null}
        {/* Auto-posting's quiet line (§46.2), above the actions; TikTok's lines stay right above Upload (§17.8). */}
        {autoLine && !keepFailed ? (
          <p className="autopost-line" data-help="auto-post-line">
            {autoLine}
          </p>
        ) : null}
        {/* Above TikTok's Music Usage line, which stays right above Upload (§17.8). */}
        {/* While his Mac posts this clip's TikTok (§47.4) the line says so: "for everyone" only when the card's own Who
            can see it is Everyone, and the label the Mac adds (§47.9). Off, the line says to turn it on (ADR-86). */}
        {placesReady && !noneReady && tiktokOn && !tiktokApproved && !keepFailed ? (
          macTikTok ? (
            // What the Mac is doing now (never set up, needs him, paused, not seen lately), with its one fix (§47.4).
            macLine.row ? (
              <div className="tt-yourself-hint-row" data-mac="card">
                <p className="tt-yourself-hint">{say(macLine.words)}</p>
                <TikTokRowAction clip={clip} row={macLine.row} onKept={() => undefined} />
              </div>
            ) : (
              <p className="tt-yourself-hint" data-mac="card">
                {say(macLine.words)}
              </p>
            )
          ) : macOn(me?.settings) ? null : (
            // Off: Turn on, right beside it, goes to the switch (Settings › Posting › Your Mac posts TikTok).
            <div className="tt-yourself-hint-row">
              <p className="tt-yourself-hint">{say(TIKTOK_PUBLIC_HINT)}</p>
              <TurnOnMac href={settingsPath("posting", "tiktok-mac")} />
            </div>
          )
        ) : null}
        {placesReady && !noneReady && tiktokOn ? (
          <TikTokLegal className="tt-legal" branded={ttChoices.commercial && ttChoices.branded} />
        ) : null}
        <div className={`review-card__actions${lead ? " lift-stagger" : ""}`} style={lead ? partStyle(CARD_ENTRY.actions) : undefined} ref={confirmRef} data-help-dodge="">
          {/* Upload may have reached the server: it can't be thrown away now, Try again is the one way on. */}
          {sent ? null : (
            <Button variant="glass" icon="trash" act="throw" data-help="throw-away" disabled={busy !== null || leaving} onClick={throwAway}>
              Throw away
            </Button>
          )}
          <Button
            variant={next && !blockMain && !mineFirst ? "primary" : "glass"}
            size="lg"
            icon={keepFailed ? "retry" : "upload"}
            act={keepAct}
            playOnClick={false}
            data-help={keepFailed ? "try-again upload" : "upload"}
            className={refused ? "upload-btn is-refused" : "upload-btn"}
            data-help-clear=""
            loading={busy === "confirm"}
            disabled={leaving || !placesReady || (!noneReady && !chosen.length)}
            // Held, not dead: a tap takes him to the fix (Use my settings) instead of doing nothing.
            aria-disabled={leaving || !placesReady || (!noneReady && !chosen.length) || !!uploadWhy ? true : undefined}
            aria-describedby={placesReady && !keepFailed && !noneReady ? `going-${clip.clipId}` : undefined}
            title={ttNoWhose && !ttTooLong ? PICK_WHOSE : undefined}
            onClick={confirm}
          >
            <PressLabel state={wentUp ? "done" : posting ? "busy" : errored ? "error" : "idle"} busy="Sending…" done="On its way">
              {keepFailed ? "Try again" : uploadLabel(chosen)}
            </PressLabel>
          </Button>
        </div>
        {sheet ? (
          <TikTokSheet
            clip={{ ...clip, videoUrl, coverUrl }}
            caption={captions.tiktok}
            onCaption={(text) => edit({ tiktok: text })}
            onUpload={(tiktok) => void upload(tiktok)}
            onClose={closeSheet}
            busy={busy === "confirm"}
            act={sheetAct}
          />
        ) : null}
        <A href={`/jobs/${clip.jobId}`} className="text-link small review-card__job">
          See the job this clip came from
        </A>
        <SimilarClips clipId={clip.clipId} />
      </div>
    </article>
  );
}
