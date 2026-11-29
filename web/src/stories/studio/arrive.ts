// The make screens' entry motion (Ideas, Characters, Vehicles; docs/design MOTION-SPEC §7): when a screen first
// shows its cards, they lift into place in reading order, 50 ms apart and capped at 400 ms (styles/draw.css
// .lift-in, --stagger, --stagger-max). Only on the screen's arrival: a card added later, a filter change or a
// re-render shows at rest. The lift goes on the glass card itself, never on a wrapper: a fading wrapper would cut
// the card's see-through glass (an ancestor with opacity below 1 hides what is behind it from backdrop-filter).
// Calm motion (the OS or Clips Funded's own Motion switch, html.reduce-motion) shows every card at rest at once:
// draw.css's end state, and the draw-ins below do nothing.
import { useEffect, useState, type CSSProperties } from "react";
import { calmNow, DRAW_TOKENS } from "../../lib/drawIn.tsx";
import { storiesReduceMotion } from "../prefs.ts";

/** How long the arrival lasts: the longest wait (--stagger-max) plus one lift (--dur-lift), and a frame to spare. */
export const ARRIVE_MS = DRAW_TOKENS["--stagger-max"] + DRAW_TOKENS["--dur-lift"] + 100;

/** Clips Funded's calm check for draw-ins: the page's calm class, the OS, or its own Motion switch. */
export const makeCalm = (): boolean => calmNow() || storiesReduceMotion();

/**
 * True while the screen's cards are arriving: from the first render until ARRIVE_MS after `ready` (the list has
 * loaded). The cards' class must be there on their very first render, so this starts true and only ever turns false.
 */
export function useArrival(ready: boolean): boolean {
  const [done, setDone] = useState(false);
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
