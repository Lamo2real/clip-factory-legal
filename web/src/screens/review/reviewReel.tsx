// Review's reel moments (CONTRACTS §100.6), kept pure so they are tested without a page: where Upload's stamp sits, and
// what the recap at the end of Review shows.
import { createPortal } from "react-dom";
import type { Platform, Post } from "../../api/types.ts";
import { PLATFORM_ORDER, plural } from "../../lib/format.ts";
import { Stamp, STAMP_IN_MS, STAMP_OUT_MS } from "../../components/reel/Stamp.tsx";

/** The stamp's wrapper stays a moment past the stamp's own end, then leaves the page. */
export const STAMP_HOLD_MS = STAMP_IN_MS + STAMP_OUT_MS;

/**
 * How far the stamp stays off the button's edge. The stamp is turned -8°, so its corners reach about 11 px past its
 * box on a 160 px word (sin 8° × 80); 16 px keeps it off the button at every size (§100.2: never over the button).
 */
export const STAMP_GAP = 16;
/** The room the stamp needs above the button (its height, 22 to 28 px words plus their plate, and the gap). */
export const STAMP_ROOM = 64 + STAMP_GAP;

export interface StampSpot {
  /** The stamp's centre, across. */
  x: number;
  /** Above: the stamp's bottom edge; below: its top edge (the page's fixed frame). */
  y: number;
  above: boolean;
}

/** Beside the button that was tapped: over it when there is room under the top of the screen, else under it. */
export function stampSpot(button: Pick<DOMRect, "left" | "right" | "top" | "bottom">, viewportHeight: number): StampSpot {
  const x = (button.left + button.right) / 2;
  // A button scrolled off the bottom (the page moved while the card left): the stamp stays on screen, at its foot.
  if (button.top >= STAMP_ROOM) return { x, y: Math.min(button.top, viewportHeight) - STAMP_GAP, above: true };
  return { x, y: Math.min(button.bottom + STAMP_GAP, Math.max(0, viewportHeight - STAMP_ROOM)), above: false };
}

/** A post that really goes up (or is on its way): not one only saved for setup, nor a failed one. */
const goesUp = (p: Post) => p.status !== "pending_integration" && p.status !== "failed";

/** The places this visit's uploads went to, in the places' order: the recap row's tiles. */
export function recapPlaces(postsPerClip: readonly (readonly Post[])[]): Platform[] {
  const went = new Set(postsPerClip.flatMap((posts) => posts.filter(goesUp).map((p) => p.platform)));
  return PLATFORM_ORDER.filter((p) => went.has(p));
}

/** "4 places · 7 clips": how many places, and how many clips went up to at least one of them. */
export function recapLine(postsPerClip: readonly (readonly Post[])[]): string {
  const places = recapPlaces(postsPerClip).length;
  const clips = postsPerClip.filter((posts) => posts.some(goesUp)).length;
  return `${plural(places, "place")} · ${plural(clips, "clip")}`;
}

/**
 * Upload's one stamp on the page: UPLOADED, fixed beside the button at `spot` (over the page, in its own layer, so it
 * stays put while the card leaves). A new celebration replaces the last one, so there is never more than one. It is
 * aria-hidden (the toast says it), takes no taps, and is not there at all under calm motion (Stamp).
 */
export function UploadStamp({ spot }: { spot: (StampSpot & { id: number }) | null }) {
  if (!spot) return null;
  return createPortal(
    <div className={`review-stamp${spot.above ? " is-above" : " is-below"}`} style={{ left: spot.x, top: spot.y }} aria-hidden="true">
      <Stamp word="UPLOADED" play={spot.id} />
    </div>,
    document.body,
  );
}
