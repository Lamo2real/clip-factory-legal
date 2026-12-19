// The page change (CONTRACTS §114, the owner's recording, 18 Dec 2026): the new page is in place in the very frame it
// is drawn, blurred, a little low and faint, and sharpens over ~220 ms. The title leads, the body follows a beat later.
// Only compositor-friendly properties move (opacity, filter, transform) and the layout never changes, so nothing waits
// and nothing jumps. Each child of the page's root is animated on its own (never the root: a filter or transform on an
// ancestor would make a fixed dock inside the page, Money's, a child of it for the length of the animation).
// Calm motion (the setting or the system's): a short fade, no blur and no movement.

import { calmNow } from "./drawIn.tsx";

/** The animation's id, so tests and the timing check can find it. */
export const PAGE_IN_ID = "page-in";
export const PAGE_IN_MS = 220;
/** The title's own length and the body's, and how long after the title the body starts. */
export const PAGE_IN_TITLE_MS = 180;
export const PAGE_IN_BODY_DELAY_MS = 20;
export const PAGE_IN_EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";
const CALM_MS = 80;

const FROM: Keyframe = { opacity: 0.45, filter: "blur(8px)", transform: "translateY(6px)" };
const TO: Keyframe = { opacity: 1, filter: "blur(0px)", transform: "translateY(0)" };

/** Plays the page-in on every child of the page's root inside `main`. Returns how many parts it animated. */
export function playPageIn(main: HTMLElement | null): number {
  if (!main || typeof main.animate !== "function") return 0;
  // (the page's root: the last element of <main>; the Mac app's "send this now" banner, when it shows, comes before it)
  const root = main.lastElementChild as HTMLElement | null;
  const parts = root ? Array.from(root.children) : [];
  const targets = (parts.length ? parts : root ? [root] : []) as HTMLElement[];
  const calm = calmNow();
  targets.forEach((el, i) => {
    for (const a of el.getAnimations?.() ?? []) if (a.id === PAGE_IN_ID) a.cancel();
    el.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [FROM, TO], {
      id: PAGE_IN_ID,
      duration: calm ? CALM_MS : i === 0 ? PAGE_IN_TITLE_MS : PAGE_IN_MS,
      delay: calm || i === 0 ? 0 : PAGE_IN_BODY_DELAY_MS,
      easing: PAGE_IN_EASE,
      fill: "backwards",
    });
  });
  return targets.length;
}
