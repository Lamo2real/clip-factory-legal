import { prefersReducedMotion } from "./prefs.ts";

/** How far (px) the spot it aims at may drift before it is brought back. */
const DRIFT = 24;
/** How long the page is watched: what fills in above the target later than this is no longer followed. */
const WATCH_MS = 10_000;

/** The one watch running: a new tap (or another target) replaces it. */
let current: (() => void) | null = null;

/** Where on the page (document px) `block` puts the window's top for `el`. */
function aim(el: HTMLElement, block: "start" | "center"): number {
  const r = el.getBoundingClientRect();
  return r.top + window.scrollY + (block === "center" ? r.height / 2 - window.innerHeight / 2 : 0);
}

/**
 * Brings `el` into view (smooth, unless the owner asked for less motion) and keeps it there while the page around it
 * is still filling in: whenever the page's size changes and the spot it aims at has moved, it scrolls there again. A
 * slow phone (cards above still loading, a step opening) would otherwise leave it off screen. It stops the moment the
 * owner scrolls, taps or types, after WATCH_MS, or when another call starts. Returns the way to stop it.
 */
export function scrollIntoViewSettled(el: HTMLElement, { block = "start" }: { block?: "start" | "center" } = {}): () => void {
  current?.();
  const go = () => el.scrollIntoView?.({ block, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  go();
  if (typeof ResizeObserver === "undefined") return () => undefined;
  let at = aim(el, block);
  let frame = 0;
  const check = () => {
    frame = 0;
    if (!el.isConnected) return stop();
    const now = aim(el, block);
    if (Math.abs(now - at) <= DRIFT) return;
    at = now;
    go();
  };
  const sizes = new ResizeObserver(() => {
    if (!frame) frame = requestAnimationFrame(check);
  });
  sizes.observe(document.body);
  sizes.observe(el);
  const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const timer = setTimeout(() => stop(), WATCH_MS);
  function stop() {
    sizes.disconnect();
    if (frame) cancelAnimationFrame(frame);
    clearTimeout(timer);
    for (const e of events) window.removeEventListener(e, stop, true);
    if (current === stop) current = null;
  }
  // (on the next turn: the tap that started this is still being handled)
  setTimeout(() => {
    if (current === stop) for (const e of events) window.addEventListener(e, stop, { capture: true, passive: true });
  }, 0);
  current = stop;
  return stop;
}
