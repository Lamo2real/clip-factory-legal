// Cards lifting into place once, as a list first arrives (MOTION-SPEC "Card lists"): in reading order, 50 ms apart,
// capped at 400 ms, and only the cards on screen at that moment (the rest are simply there). Never again on a
// re-render, a filter or sort change, or a scroll. Calm motion (the OS or the app's own switch): nothing moves.
//
// No React state: the class and the order go straight on the list's DOM, so the list renders once, not twice before
// the first paint and once more when the class comes off (a long task on every Library open). React leaves the class
// alone because the className it renders never changes.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { calmNow, DRAW_TOKENS } from "../../lib/drawIn.tsx";

/** How long the arrival lasts at most: the capped wait plus one lift (then the class goes and nothing is held). */
export const ARRIVAL_MS = DRAW_TOKENS["--stagger-max"] + DRAW_TOKENS["--dur-lift"] + 100;

/** The class the arrival puts on the list (performance.css). */
export const ARRIVING = "is-arriving";

/**
 * Plays the arrival on the list at `ref` once. Pass `ready` once its data is in (the list is then rendered, or empty).
 * Before the first paint it gives each card on screen its order (--i), marks the ones below the fold `data-rest` (so
 * they never wait) and adds `is-arriving`; all of it comes off again after ARRIVAL_MS.
 */
export function useArrival(ref: RefObject<HTMLElement | null>, ready: boolean): void {
  const done = useRef(false);

  useLayoutEffect(() => {
    if (done.current || !ready) return;
    // Only the first arrival: a list that is not on screen then (an empty filter) later appears at rest.
    done.current = true;
    const list = ref.current;
    if (!list || calmNow()) return;
    const bottom = window.innerHeight;
    const cards = Array.from(list.children) as HTMLElement[];
    // Every read first, then every write: one layout, not one per card.
    const tops = cards.map((el) => el.getBoundingClientRect().top);
    let i = 0;
    cards.forEach((el, k) => {
      if ((tops[k] ?? 0) < bottom) el.style.setProperty("--i", String(i++));
      else el.setAttribute("data-rest", "");
    });
    list.classList.add(ARRIVING);
    // Not cleared on cleanup: it only tidies this list (harmless once it has left the page), and a cleanup that took
    // the class off would cancel the arrival under StrictMode's effect re-run (done is already set by then).
    window.setTimeout(() => {
      list.classList.remove(ARRIVING);
      for (const el of Array.from(list.children) as HTMLElement[]) {
        el.style.removeProperty("--i");
        el.removeAttribute("data-rest");
      }
    }, ARRIVAL_MS);
  }, [ref, ready]);
}
