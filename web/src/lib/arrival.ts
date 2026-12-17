// First arrival of a screen's cards (MOTION-SPEC "Card lists"): the cards lift into place in reading order once, when
// their content first shows in a visit, and never again on a re-render, a live update, a reorder or a filter change.
// The lift itself is draw.css's `.lift-in` (move eases in and out, fade eases out, no overshoot) at the page's quicker
// pace (.page-lift, CONTRACTS §107); this file only says when.
//
// Back on a page this visit has shown (lib/pageSeen.ts), or when its content is there on its very first render (kept
// or fetched ahead), the cards are simply there: a tab change is still as soon as it is drawn (owner, 2026-12-17:
// "When switching between tabs, it's too slow"; §107, ADR-174).
//
// The class goes on the glass card itself, never on a wrapper round it: a wrapper fading from 0 would make the card's
// see-through blur read only the wrapper's empty inside until the fade ends (a backdrop root), and the glass would
// snap at the end. Once the last card has landed the class is taken off, so a finished animation never keeps hold
// of a card's transform (its hover lift) and a card that moves later (a live reorder) does not lift in again.
import { useEffect, useState, type CSSProperties } from "react";
import { calmNow, DRAW_TOKENS } from "./drawIn.tsx";
import { pageReturning } from "./pageSeen.ts";

/**
 * Only the first cards lift (about what a screen shows at once); the ones after them are simply there at rest, so a
 * long list never keeps the eye waiting and nothing below the fold moves where nobody sees it.
 */
export const LIFT_ITEMS = 6;

/** Long enough for the last lifting card: its capped wait plus one lift (80 + 180 ms), with a frame to spare. */
export const ARRIVAL_MS = Math.min((LIFT_ITEMS - 1) * DRAW_TOKENS["--page-stagger"], DRAW_TOKENS["--page-stagger-max"]) + DRAW_TOKENS["--page-lift"] + 40;

/**
 * True from the render in which `ready` first turns true until the cards have landed. Always false under calm
 * motion, back on a page this visit has shown, and when `ready` is true on the first render (the content was there
 * already): the cards simply show (§107).
 */
export function useArrival(ready: boolean): boolean {
  const [still] = useState(() => ready || pageReturning());
  const [done, setDone] = useState(false);
  const on = ready && !still && !done;
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setDone(true), ARRIVAL_MS);
    return () => clearTimeout(t);
  }, [on]);
  return on && !calmNow();
}

/** " lift-in page-lift" while arriving (for the first LIFT_ITEMS places), else "": add it to the card's own className. */
export const lift = (on: boolean, i = 0): string => (on && i < LIFT_ITEMS ? " lift-in page-lift" : "");

/** The card's place in the order (0 leads): its wait is `i` × --page-stagger, never more than --page-stagger-max. */
export const liftAt = (i: number, style?: CSSProperties): CSSProperties => ({
  ...style,
  ["--lift-delay" as string]: `min(${i} * var(--page-stagger), var(--page-stagger-max))`,
});
