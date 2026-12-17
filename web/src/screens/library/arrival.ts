// Cards lifting into place once, as a list first arrives (MOTION-SPEC "Card lists"): in reading order, 50 ms apart,
// capped at 400 ms, and only the cards on screen at that moment (the rest are simply there). Never again on a
// re-render, a filter or sort change, or a scroll. Calm motion (the OS or the app's own switch): nothing moves.
//
// No React state: the class and the order go straight on the list's DOM, so the list renders once, not twice before
// the first paint and once more when the class comes off (a long task on every Library open). React leaves the class
// alone because the className it renders never changes.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { calmNow, DRAW_TOKENS } from "../../lib/drawIn.tsx";
import { pageReturning } from "../../lib/pageSeen.ts";

/** How long the arrival lasts at most: the capped wait plus one lift, the page's quicker pace (§107), then the class
 * goes and nothing is held. */
export const ARRIVAL_MS = DRAW_TOKENS["--page-stagger-max"] + DRAW_TOKENS["--page-lift"] + 60;

/** The class the arrival puts on the list (performance.css). */
export const ARRIVING = "is-arriving";

/**
 * Plays the arrival on the list at `ref` once. Pass `ready` once its data is in (the list is then rendered, or empty).
 * Before the first paint it gives each card on screen its order (--i), marks the ones below the fold `data-rest` (so
 * they never wait) and adds `is-arriving`; all of it comes off again after ARRIVAL_MS.
 */
export function useArrival(ref: RefObject<HTMLElement | null>, ready: boolean): void {
  // (back on a page this visit has shown, or its list there on the first render: the cards are simply there, §107)
  const done = useRef(ready || pageReturning());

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

/** The enterers' stagger after a filter or sort change (§78 L3): 30 ms apart, capped at --stagger-max (200). */
export const ENTER_STAGGER_MS = 30;
export const ENTER_STAGGER_MAX_MS = DRAW_TOKENS["--stagger-max"];

/**
 * A filter or sort changed (`key`): the cards that were not on the list before lift in (draw.css .lift-in), 30 ms
 * apart and capped at 200 ms; the ones that stay slide by useListRise. Never on the first showing (useArrival plays
 * that). Like useArrival, the class and the wait go straight on the DOM and come off when the lift is over.
 * Calm motion: nothing.
 */
export function useEnterers(ref: RefObject<HTMLElement | null>, key: unknown): void {
  const before = useRef<Set<string> | null>(null);
  const lastKey = useRef<unknown>(key);
  useLayoutEffect(() => {
    const list = ref.current;
    const kids = list ? (Array.from(list.children) as HTMLElement[]) : [];
    const now = new Set(kids.map((el) => el.dataset.rise ?? "").filter(Boolean));
    const prev = before.current;
    const changed = !Object.is(lastKey.current, key);
    lastKey.current = key;
    if (list) before.current = now;
    if (!list || !prev || !changed || calmNow()) return;
    const bottom = window.innerHeight;
    let i = 0;
    for (const el of kids) {
      const id = el.dataset.rise;
      if (!id || prev.has(id) || el.getBoundingClientRect().top > bottom) continue;
      el.style.setProperty("--lift-delay", `${Math.min(i++ * ENTER_STAGGER_MS, ENTER_STAGGER_MAX_MS)}ms`);
      el.classList.add("lift-in");
      window.setTimeout(() => {
        el.classList.remove("lift-in");
        el.style.removeProperty("--lift-delay");
      }, ENTER_STAGGER_MAX_MS + DRAW_TOKENS["--dur-lift"] + 100);
    }
  });
}

/** How long a post that just turned Uploaded keeps its drawn tick and the leaf light fading in (--t-celebrate). */
export const JUST_POSTED_MS = 1400;

/**
 * The posts that turned Uploaded while the card was on screen (§78 L4), each for JUST_POSTED_MS: their mark gets the
 * drawn tick and its leaf light fades in. Posts that were Uploaded when the card first showed never count.
 */
export function useJustPosted(posts: readonly { postId: string; status: string }[]): ReadonlySet<string> {
  const seen = useRef<Map<string, string> | null>(null);
  const [just, setJust] = useState<ReadonlySet<string>>(() => new Set());
  const sig = posts.map((p) => `${p.postId}:${p.status}`).join(" ");
  useEffect(() => {
    const prev = seen.current;
    seen.current = new Map(posts.map((p) => [p.postId, p.status]));
    if (!prev) return;
    const fresh = posts.filter((p) => p.status === "posted" && prev.has(p.postId) && prev.get(p.postId) !== "posted").map((p) => p.postId);
    if (!fresh.length) return;
    setJust((s) => new Set([...s, ...fresh]));
    // Not cleared when the posts change again: each batch always ends (a late set after unmount does nothing).
    window.setTimeout(() => setJust((s) => new Set([...s].filter((id) => !fresh.includes(id)))), JUST_POSTED_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return just;
}
