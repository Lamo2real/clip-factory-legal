// First arrival of a screen's cards (MOTION-SPEC "Card lists"): the cards lift into place in reading order once, when
// their content first shows, and never again on a re-render, a live update, a reorder or a filter change. The lift
// itself is draw.css's `.lift-in` (move eases in and out, fade eases out, no overshoot); this file only says when.
//
// The class goes on the glass card itself, never on a wrapper round it: a wrapper fading from 0 would make the card's
// see-through blur read only the wrapper's empty inside until the fade ends (a backdrop root), and the glass would
// snap at the end. Once the last card has landed the class is taken off, so a finished animation never keeps hold
// of a card's transform (its hover lift) and a card that moves later (a live reorder) does not lift in again.
import { useEffect, useState, type CSSProperties } from "react";
import { calmNow, DRAW_TOKENS } from "./drawIn.tsx";

/**
 * Only the first cards lift (about what a screen shows at once); the ones after them are simply there at rest, so a
 * long list never keeps the eye waiting and nothing below the fold moves where nobody sees it.
 */
export const LIFT_ITEMS = 6;

/** Long enough for the last lifting card: its wait plus one lift (5 × 50 + 360 ms), with a frame to spare. */
export const ARRIVAL_MS = (LIFT_ITEMS - 1) * DRAW_TOKENS["--stagger"] + DRAW_TOKENS["--dur-lift"] + 40;

/**
 * True from the render in which `ready` first turns true until the cards have landed. Always false under calm
 * motion (the cards simply show).
 */
export function useArrival(ready: boolean): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!ready || done) return;
    const t = setTimeout(() => setDone(true), ARRIVAL_MS);
    return () => clearTimeout(t);
  }, [ready, done]);
  return ready && !done && !calmNow();
}

/** " lift-in" while arriving (for the first LIFT_ITEMS places), else "": add it to the card's own className. */
export const lift = (on: boolean, i = 0): string => (on && i < LIFT_ITEMS ? " lift-in" : "");

/** The card's place in the order (0 leads): its wait is `i` × --stagger, never more than --stagger-max. */
export const liftAt = (i: number, style?: CSSProperties): CSSProperties => ({
  ...style,
  ["--lift-delay" as string]: `min(${i} * var(--stagger), var(--stagger-max))`,
});
