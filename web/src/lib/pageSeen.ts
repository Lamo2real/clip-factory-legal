// Which pages this visit has already shown (owner, 2026-12-17: "When switching between tabs, it's too slow ... I need
// to make it at least 4 to 5 times faster"; CONTRACTS §107, ADR-174). A page's cards lift into place the first time it
// shows its content in a visit (MOTION-SPEC "Card lists"); back on a page it has shown, they are simply there, at once,
// so a tab change is still as soon as it is drawn. Each app's shell says which page it draws (`notePage`, with its
// own prefix: neither app reads the other's pages), and the entrance hooks ask `pageReturning` when they mount.
// Module state only: a reload starts a new visit.

const seen = new Set<string>();
let current = "";
let returning = false;

/** The shell draws page `key` now (the same key again is the same visit of it: nothing changes). */
export function notePage(key: string): void {
  if (key === current) return;
  current = key;
  returning = seen.has(key);
  seen.add(key);
}

/** Marks <html data-page-again> while the page on screen is one shown before (draw.css stops its entrances). Each
 * shell calls it before the page's first paint (a layout effect on the page change). */
export function markPageAgain(): void {
  if (typeof document === "undefined") return;
  document.documentElement.toggleAttribute("data-page-again", returning);
}

/** The page being drawn was already shown in this visit: its cards are there at once, without a lift. */
export function pageReturning(): boolean {
  return returning;
}

/** For tests: forget every page shown. */
export function forgetPages(): void {
  seen.clear();
  current = "";
  returning = false;
}
