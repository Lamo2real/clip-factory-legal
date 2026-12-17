// Which pages this visit has already shown (owner, 2026-12-17: "When switching between tabs, it's too slow ... I need
// to make it at least 4 to 5 times faster"; CONTRACTS §107, ADR-174). A page's cards lift into place the first time it
// shows its content in a visit (MOTION-SPEC "Card lists"); back on a page it has shown, they are simply there, at once,
// so a tab change is still as soon as it is drawn. Each app's shell says which page it draws (`notePage`, with its
// own prefix: neither app reads the other's pages), and the entrance hooks ask `pageReturning` when they mount.
// Module state only: a reload starts a new visit.

import { useEffect, useReducer } from "react";

const seen = new Set<string>();
let current = "";
let returning = false;
let changedAt = 0;
/** A page seen before counts as "back on it" only for this long after it is drawn: its first frames, not whatever the owner does later. */
export const AGAIN_MS = 400;

/** The shell draws page `key` now (the same key again is the same visit of it: nothing changes). */
export function notePage(key: string): void {
  if (key === current) return;
  current = key;
  returning = seen.has(key);
  changedAt = Date.now();
  seen.add(key);
}

/** The page being drawn was already shown in this visit: its cards are there at once, without a lift. */
export function pageReturning(): boolean {
  return returning && Date.now() - changedAt < AGAIN_MS;
}

/**
 * `pageReturning()` for the shell's <main data-page-again>: true for the page's first frames only, then drawn again
 * without it, so live news and the owner's own actions (a celebration's tick, a lift on a new arrival) move as ever.
 */
export function usePageAgain(active: boolean, pageKey: string): boolean {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const again = active && pageReturning();
  useEffect(() => {
    if (!again) return;
    const t = setTimeout(draw, Math.max(0, AGAIN_MS - (Date.now() - changedAt)) + 20);
    return () => clearTimeout(t);
  }, [again, pageKey]);
  return again;
}

/** For tests: forget every page shown. */
export function forgetPages(): void {
  seen.clear();
  current = "";
  returning = false;
  changedAt = 0;
}
