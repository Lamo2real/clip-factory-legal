// Tap-to-page timing on the real app (CONTRACTS §110.4): from the press on a sidebar or bottom-bar tab to the new page
// being in place. Kept as numbers only (no addresses, no names) in `window.__cfTabTimes` (the last 50, in ms) and
// `performance` marks, so a real run on the live app or the desktop window can be read with one line in the console:
//   __cfTabTimes.map((t) => t.page)
let pressedAt: number | null = null;
let lit = 0;
const times: { lit: number; page: number }[] = [];

/** Listens once for a press on a main tab (capture phase, so nothing in the app can delay the stamp). */
export function watchTabPresses(): void {
  if (typeof document === "undefined" || (window as unknown as { __cfTabTimes?: unknown }).__cfTabTimes) return;
  (window as unknown as { __cfTabTimes: typeof times }).__cfTabTimes = times;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.target instanceof Element ? e.target.closest(".sidebar a[href], .tabbar a[href]") : null;
      if (!el) return;
      pressedAt = performance.now();
      lit = 0;
      requestAnimationFrame(() => {
        if (pressedAt !== null && !lit) lit = performance.now() - pressedAt;
      });
    },
    { capture: true, passive: true },
  );
}

/** The page of the last press is in place now (called from the shell's layout effect when a page was drawn). */
export function pageShown(): void {
  if (pressedAt === null) return;
  const page = Math.round(performance.now() - pressedAt);
  pressedAt = null;
  times.push({ lit: Math.round(lit), page });
  if (times.length > 50) times.shift();
  performance.mark(`cf-tab-page-${page}ms`);
}
