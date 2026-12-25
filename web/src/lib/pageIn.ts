// The page change (CONTRACTS §115, the owner's recording, 18 Dec 2026): the new page is in place in the very frame it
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
const entrances = new WeakMap<HTMLElement, Animation>();
const promoted = new WeakSet<HTMLElement>();

const FROM: Keyframe = { opacity: 0.45, filter: "blur(8px)", transform: "translateY(6px)" };
const TO: Keyframe = { opacity: 1, filter: "blur(0px)", transform: "translateY(0)" };

/** Plays the page-in on visible children of the page root. Returns how many parts it animated. */
export function playPageIn(main: HTMLElement | null): number {
  if (!main || typeof main.animate !== "function") return 0;
  // (the page's root: the last element of <main>; the Mac app's "send this now" banner, when it shows, comes before it)
  const root = main.lastElementChild as HTMLElement | null;
  const parts = root ? Array.from(root.children) : [];
  const targets = (parts.length ? parts : root ? [root] : []) as HTMLElement[];
  const calm = calmNow();
  // Measure before starting any animation. Interleaving geometry reads with animate forces the browser
  // to resolve styles again for every card while the navigation pill is travelling. Leave a margin for
  // the entrance offset, blur and card shadows, and avoid allocating blur layers for rows far below it.
  const height = main.ownerDocument?.defaultView?.innerHeight;
  const entering = targets.filter((el) => {
    if (height && el.getBoundingClientRect) {
      const rect = el.getBoundingClientRect();
      if (rect.top > height + 64 || rect.bottom < -64) return false;
    }
    // When data replaces a skeleton during the entrance, surviving elements are already sharpening.
    // Restarting those at 8px blur produces a flash and an unnecessary second layer rebuild.
    return entrances.get(el)?.playState !== "running";
  });
  entering.forEach((el) => {
    const title = el === targets[0];
    // Hint only for the lifetime of the blur. Otherwise a long list can stay
    // backed by a page-sized texture after the transition has finished.
    if (!calm && el.style && !el.style.willChange) {
      promoted.add(el);
      el.style.willChange = "transform, opacity, filter";
    }
    const animation = el.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [FROM, TO], {
      id: PAGE_IN_ID,
      duration: calm ? CALM_MS : title ? PAGE_IN_TITLE_MS : PAGE_IN_MS,
      delay: calm || title ? 0 : PAGE_IN_BODY_DELAY_MS,
      easing: PAGE_IN_EASE,
      fill: "backwards",
    });
    // Track just our own entrance. Asking WebKit for all animations on every
    // subtree during a route change forces repeated style updates.
    entrances.set(el, animation);
    if (promoted.has(el)) {
      // Defer layer teardown until the menu has also landed. Rerasterizing a long
      // list when the title finishes competes with the last frames of the pill.
      const release = () => {
        setTimeout(() => {
          if (entrances.get(el) !== animation) return;
          promoted.delete(el);
          if (el.style.willChange === "transform, opacity, filter") el.style.removeProperty("will-change");
        }, 350);
      };
      void animation.finished.then(release, release);
    }
  });
  return entering.length;
}
