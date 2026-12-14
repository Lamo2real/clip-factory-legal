// Neighbours close the gap (§79): when a list changes (an item left, a filter or a sort), the items that stay slide
// from where they were to where they are now, by transform alone (FLIP). Height never animates, so nothing reflows
// per frame and the glass over the list keeps its full strength. Off under calm motion.
//
// Mark each direct child of the list with data-rise="<stable id>". `key` is what changes the list (the ids, the
// filter and sort): the positions are read in a layout effect after each commit, and a move plays only when `key`
// changed since the last one. A move over 160 px snaps (a long slide reads as noise), and nothing is kept after it.
import { useLayoutEffect, useRef, type RefObject } from "react";
import { EASE_MOVE } from "./drawIn.tsx";
import { pixelCalm } from "./pixel.ts";

/** --t-move. */
export const LIST_RISE_MS = 360;
/** The longest slide; a larger move just snaps. */
export const LIST_RISE_MAX_PX = 160;
/** The WAAPI id of every slide. */
export const LIST_RISE_ID = "list-rise";

type Spot = { x: number; y: number };

/** Each marked child's place in the layout (offsets ignore transforms, so a slide in flight does not count). */
function spots(list: HTMLElement): Map<string, Spot> {
  const out = new Map<string, Spot>();
  for (const child of Array.from(list.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const id = child.dataset.rise;
    if (id) out.set(id, { x: child.offsetLeft, y: child.offsetTop });
  }
  return out;
}

export function useListRise(listRef: RefObject<HTMLElement | null>, key: unknown): void {
  const before = useRef<Map<string, Spot> | null>(null);
  const lastKey = useRef<unknown>(key);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const now = spots(list);
    const prev = before.current;
    const changed = !Object.is(lastKey.current, key);
    lastKey.current = key;
    before.current = now;
    if (!prev || !changed || pixelCalm()) return;
    for (const child of Array.from(list.children)) {
      if (!(child instanceof HTMLElement) || typeof child.animate !== "function") continue;
      const id = child.dataset.rise;
      const was = id ? prev.get(id) : undefined;
      const is = id ? now.get(id) : undefined;
      if (!was || !is) continue;
      const dx = was.x - is.x;
      const dy = was.y - is.y;
      if (!dx && !dy) continue;
      for (const a of child.getAnimations?.() ?? []) if (a.id === LIST_RISE_ID) a.cancel();
      if (Math.abs(dx) > LIST_RISE_MAX_PX || Math.abs(dy) > LIST_RISE_MAX_PX) continue;
      child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: LIST_RISE_MS,
        easing: `cubic-bezier(${EASE_MOVE.join(", ")})`,
        id: LIST_RISE_ID,
      });
    }
  });
}
