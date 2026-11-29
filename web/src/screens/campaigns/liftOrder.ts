// The order a list's cards lift in on their first arrival (MOTION-SPEC "Card lists": .lift-stagger with --i, 50 ms
// apart). Only the cards of the first batch wait their turn, and only about one screen of them: a card further down,
// or one that comes later (Show more, a new campaign), lifts at once. A card that stays keeps the order it got, so a
// re-render or a filter never moves a card that is already in place.
import { useRef } from "react";

/** About what one screen shows: the cards after these lift with the last of them (never a long wait). */
export const LIFT_VISIBLE = 5;

/** `--i` for each key of a list (0 for anything that was not in the list's first, non-empty batch). */
export function useLiftOrder(keys: readonly string[]): (key: string) => number {
  const first = useRef<ReadonlyMap<string, number> | null>(null);
  // Set once, during the render that first has cards: the same value on a repeated render (Strict Mode).
  if (first.current === null && keys.length) first.current = new Map(keys.map((k, i) => [k, Math.min(i, LIFT_VISIBLE - 1)]));
  const order = first.current;
  return (key) => order?.get(key) ?? 0;
}
