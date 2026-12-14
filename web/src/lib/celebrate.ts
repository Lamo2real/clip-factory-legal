// A win, the one way (§79): pixel crop marks close in on what was tapped, a pixel burst goes off from it, and the
// success sound plays when the owner's own tap caused it. The drawn tick that says "done" is React's job
// (components/DoneTick.tsx). Calm motion: no marks, no burst; the sound still plays for a tap. Never over Clips
// Funded, which has its own celebrate() (stories/ui.tsx).
import { clipsHidden } from "../app/shell.ts";
import { burst, centerOf } from "./confetti.ts";
import { cropMarks, pixelCalm } from "./pixel.ts";
import { seenOnce } from "./seenOnce.ts";
import { sounds } from "./sounds.ts";

export type CelebrateSize = "small" | "medium" | "big";

/** How many pixel squares each size throws. */
export const CELEBRATE_AMOUNT: Record<CelebrateSize, number> = { small: 40, medium: 70, big: 120 };

export interface CelebrateOptions {
  /** small (a setting saved), medium (a real step done), big (a goal reached). Default medium. */
  size?: CelebrateSize;
  /** The owner's own tap caused it: play the success sound. Never for a poll or a live event. */
  tap?: boolean;
  /** The crop marks close in first (default true). */
  marks?: boolean;
  /** Plays only the first time ever for this key (lib/seenOnce.ts). */
  once?: string;
}

/**
 * Celebrates at `el` (a button, a card, the end of a bar). Returns true when it played, false when it was skipped
 * (Clips Funded on screen, or `once` already seen). Nothing waits for it.
 */
export function celebrate(el: Element | null, opts: CelebrateOptions = {}): boolean {
  if (clipsHidden()) return false;
  const { size = "medium", tap = false, marks = true, once } = opts;
  if (once !== undefined && !seenOnce(once)) return false;
  if (pixelCalm()) {
    if (tap) sounds.play("success", el);
    return true;
  }
  // Where it goes off, measured now: the element may be gone by the time the marks have closed.
  const from = centerOf(el);
  const go = () => {
    if (clipsHidden()) return;
    burst((el?.isConnected ? centerOf(el) : null) ?? from, CELEBRATE_AMOUNT[size], { look: "pixel" });
    if (tap) sounds.play("success", el);
  };
  if (marks && el) void cropMarks(el, "fire").then(go);
  else go();
  return true;
}
