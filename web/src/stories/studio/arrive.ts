// The make screens' entry motion (Ideas, Characters, Vehicles; docs/design MOTION-SPEC §7): when a screen first
// shows its cards, they lift into place in reading order, 50 ms apart and capped at 200 ms (styles/draw.css
// .lift-in, --stagger, --stagger-max). Only on the screen's arrival: a card added later, a filter change or a
// re-render shows at rest. The lift goes on the glass card itself, never on a wrapper: a fading wrapper would cut
// the card's see-through glass (an ancestor with opacity below 1 hides what is behind it from backdrop-filter).
// Calm motion (the OS or Clips Funded's own Motion switch, html.reduce-motion) shows every card at rest at once:
// draw.css's end state, and the draw-ins below do nothing.
// Back on a screen this visit has shown (lib/pageSeen.ts), or with its cards there on the first render, nothing lifts:
// a tab change is still as soon as it is drawn (owner, 2026-12-17; CONTRACTS §107). The lift runs at the page's quicker
// pace (sd-ideas.css .st-s-arrive).
import { useEffect, useState, type CSSProperties } from "react";
import { calmNow, DRAW_TOKENS } from "../../lib/drawIn.tsx";
import { pageReturning } from "../../lib/pageSeen.ts";
import { storiesReduceMotion } from "../prefs.ts";

/** How long the arrival lasts: the longest wait plus one lift (the page's pace, §107), and a frame to spare. */
export const ARRIVE_MS = DRAW_TOKENS["--page-stagger-max"] + DRAW_TOKENS["--page-lift"] + 60;

/** Clips Funded's calm check for draw-ins: the page's calm class, the OS, or its own Motion switch. */
export const makeCalm = (): boolean => calmNow() || storiesReduceMotion();

/**
 * True while the screen's cards are arriving: from the first render until ARRIVE_MS after `ready` (the list has
 * loaded). The cards' class must be there on their very first render, so this starts true and only ever turns false.
 */
export function useArrival(ready: boolean, { withData = false }: { withData?: boolean } = {}): boolean {
  // (`withData`: a part that only ever mounts with its content, the film strip, lifts on its page's first showing)
  const [still] = useState(() => (ready && !withData) || pageReturning());
  const [done, setDone] = useState(still);
  useEffect(() => {
    if (!ready || done) return;
    const t = setTimeout(() => setDone(true), ARRIVE_MS);
    return () => clearTimeout(t);
  }, [ready, done]);
  return !done;
}

/** The class and the order (--i) for card `i` while `on`: `.lift-in.st-s-arrive` (sd-ideas.css turns --i into its wait). */
export function arrive(i: number, on: boolean): { className?: string; style?: CSSProperties } {
  return on ? { className: "lift-in st-s-arrive", style: { ["--i" as string]: i } } : {};
}
