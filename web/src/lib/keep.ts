// What each screen showed last, kept on this device between launches (docs/CONTRACTS.md §72). Opening the app shows
// the last data at once, with no wait, and the screen refreshes it from the server behind (stale-while-revalidate).
// Only what the owner's own screens already showed is kept, in this browser's storage, under this build's version:
// a new build starts from the server once, so an older shape can never reach a newer screen. Sign-out empties it.
// Presigned media links (an hour) that have run out are dropped as they are read, so a cover shows its blurred
// stand-in (§71) until the fresh list brings a new link, instead of asking the server for each one.

const VERSION = (import.meta.env as ImportMetaEnv | undefined)?.VITE_APP_VERSION ?? "dev";
const PREFIX = "cf.keep:";
const KEY = (slot: string) => `${PREFIX}${VERSION}:${slot}`;
/** A single answer bigger than this (characters) is not kept: storage is small, and parsing it must stay quick. */
export const MAX_KEPT = 600_000;
/** Writes wait this long, so a burst of live updates is one write. */
const WRITE_AFTER_MS = 400;

function store(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // private mode, or storage switched off
  }
}

/** S3 (X-Amz-Date + X-Amz-Expires) and CloudFront (Expires=) links that have run out, or will within a minute. */
export function linkExpired(value: string, now = Date.now()): boolean {
  if (!value.startsWith("http")) return false;
  const amz = /[?&]X-Amz-Date=(\d{8}T\d{6}Z)/.exec(value);
  const ttl = /[?&]X-Amz-Expires=(\d+)/.exec(value);
  if (amz && ttl) {
    const d = amz[1]!;
    const at = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(9, 11), +d.slice(11, 13), +d.slice(13, 15));
    return at + Number(ttl[1]) * 1000 - 60_000 <= now;
  }
  const cf = /[?&]Expires=(\d{9,})/.exec(value);
  if (cf) return Number(cf[1]) * 1000 - 60_000 <= now;
  return false;
}

/** Parses a kept answer, leaving out links that have run out (a list keeps its place with null). */
export function parseKept<T>(text: string, now = Date.now()): T {
  return JSON.parse(text, function (this: unknown, _k, v: unknown) {
    if (typeof v === "string" && linkExpired(v, now)) return Array.isArray(this) ? null : undefined;
    return v;
  }) as T;
}

/** The answer kept for `slot`, or undefined. */
export function keepRead<T>(slot: string): T | undefined {
  const s = store();
  if (!s) return undefined;
  try {
    const text = s.getItem(KEY(slot));
    return text === null ? undefined : parseKept<T>(text);
  } catch {
    return undefined;
  }
}

const pending = new Map<string, unknown>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Signed out: nothing is written until the next sign-in, so an answer still on its way cannot bring data back. */
let stopped = false;
/** Parts of the app that keep their own copy in memory and forget it with the device's (sign-out). */
const forgetters = new Set<() => void>();

function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  const s = store();
  if (!s) return pending.clear();
  for (const [slot, value] of pending) {
    try {
      if (value === undefined) {
        s.removeItem(KEY(slot));
        continue;
      }
      const text = JSON.stringify(value);
      if (text.length > MAX_KEPT) s.removeItem(KEY(slot));
      else s.setItem(KEY(slot), text);
    } catch {
      // Full: clear what this app kept (never other settings) and carry on without this one.
      keepClear();
    }
  }
  pending.clear();
}

/** Keeps `value` for `slot` (undefined forgets it). Written a moment later, and at once when the app goes away. */
export function keepWrite(slot: string, value: unknown): void {
  if (stopped) return;
  pending.set(slot, value);
  // (then in the page's idle time: writing a big list is a long task that must never fall on a tap's frames, §107)
  if (timer === undefined) timer = setTimeout(() => (typeof requestIdleCallback === "function" ? requestIdleCallback(flush, { timeout: 2000 }) : flush()), WRITE_AFTER_MS);
}

/** Forgets everything kept (sign-out), and what earlier builds kept. */
export function keepClear(): void {
  pending.clear();
  clearTimeout(timer);
  timer = undefined;
  const s = store();
  if (!s) return;
  try {
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) s.removeItem(k);
    }
  } catch {
    /* storage switched off */
  }
}

/**
 * Sign-out: forgets everything kept, on the device and in the parts that registered with `onForget`, and keeps
 * nothing more until `keepStart` (the next sign-in).
 */
export function keepStop(): void {
  keepClear();
  stopped = true;
  for (const fn of forgetters) fn();
}

/** Signed in again: keeping starts again. */
export function keepStart(): void {
  stopped = false;
}

/** Calls `fn` on sign-out, so a copy kept in memory goes with the device's. */
export function onForget(fn: () => void): () => void {
  forgetters.add(fn);
  return () => forgetters.delete(fn);
}

/** Drops what earlier builds kept (their shapes may differ), once per launch. */
function dropOldBuilds(): void {
  const s = store();
  if (!s) return;
  try {
    const mine = `${PREFIX}${VERSION}:`;
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX) && !k.startsWith(mine)) s.removeItem(k);
    }
  } catch {
    /* storage switched off */
  }
}

if (typeof window !== "undefined") {
  dropOldBuilds();
  // Closing or hiding the app writes at once, so what was just on screen is there next time.
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}
