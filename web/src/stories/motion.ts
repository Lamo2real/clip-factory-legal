// Clips Funded's small motion helpers (CONTRACTS §79, its own part): numbers that count up, the friendly no (a
// wiggle), one leave for an item that goes away, and the neighbours closing the gap by transform (FLIP). They are
// Clips Funded's own: its calm check (its own Motion switch, the device, the page's html.reduce-motion) and its own
// tokens (--st-dur-*, --st-ease-* in glass-tokens.css), never Clip Factory's pixel layer or celebrate().
// Only transform and opacity move; height never animates, so nothing reflows per frame and the glass keeps its strength.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { calmNow, EASE_MOVE, easeMove } from "../lib/drawIn.tsx";
import { storiesReduceMotion } from "./prefs.ts";

/** Clips Funded's calm check: its own Motion switch, the device, or the page's calm class. */
export const stCalm = (): boolean => storiesReduceMotion() || calmNow();

/** How long a number counts (--st-dur-look's neighbour, 600 ms, on --st-ease-progress). */
export const ST_COUNT_MS = 600;
/** How long an item takes to leave (--st-dur-enter). */
export const ST_LEAVE_MS = 420;
/** How long a neighbour slides into the gap (--st-dur-glide's step up: the same 420 as the leave). */
export const ST_FLIP_MS = 420;
/** A slide longer than this just snaps (a long slide reads as noise). */
export const ST_FLIP_MAX_PX = 160;
/** The friendly no (--st-dur-wiggle). */
export const ST_WIGGLE_MS = 240;

/**
 * A number that counts to its value: from 0 the first time it comes into view on screen, then from the old value to
 * each new one (600 ms, slow in and slow out). Its box keeps the width of the value it is heading for while it counts
 * (neither face has tabular figures), so nothing beside it moves. Calm motion, a page without IntersectionObserver
 * or Web Animations (an old browser, a test) or a value that is not a finite number: the value at once.
 */
export function useStCount<T extends HTMLElement>(value: number, ms = ST_COUNT_MS): [number, RefObject<T | null>] {
  const ref = useRef<T | null>(null);
  const [shown, setShown] = useState(value);
  const at = useRef(value);
  const goal = useRef(value);
  const seen = useRef(false);

  const run = useCallback(
    (from: number, to: number) => {
      goal.current = to;
      const el = ref.current;
      // At once: calm motion, or a page that cannot animate at all (no Web Animations: an old browser, a test).
      if (!el || from === to || stCalm() || !(ms > 0) || typeof requestAnimationFrame !== "function" || typeof el.animate !== "function") {
        at.current = to;
        setShown(to);
        return () => undefined;
      }
      // Hold the box at the width of where it is heading (measured with the value itself showing, before the paint).
      const width = el.getBoundingClientRect().width;
      if (width > 0) el.style.minWidth = `${Math.ceil(width)}px`;
      at.current = from;
      setShown(from);
      const began = performance.now();
      let raf = requestAnimationFrame(function step(now: number) {
        const p = Math.min(1, (now - began) / ms);
        const v = p >= 1 ? to : from + (to - from) * easeMove(p);
        at.current = v;
        setShown(v);
        if (p < 1) raf = requestAnimationFrame(step);
        else el.style.minWidth = "";
      });
      return () => {
        cancelAnimationFrame(raf);
        el.style.minWidth = "";
      };
    },
    [ms],
  );

  // The first sight: counts up from 0 once the number is on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (seen.current || !el || !Number.isFinite(value) || value === 0 || stCalm() || typeof IntersectionObserver !== "function") {
      seen.current = true;
      return;
    }
    let stop: () => void = () => undefined;
    // Already on screen: it starts before the first paint (no flash of the value first).
    // Stopped before it ends (React's second mount in development, or the number leaves): it counts again on the next
    // mount, and shows its value meanwhile.
    const reset = () => {
      stop();
      seen.current = false;
      at.current = goal.current;
      setShown(goal.current);
    };
    const r = el.getBoundingClientRect();
    if (r.bottom > 0 && r.top < (window.innerHeight || 0) && r.width > 0) {
      seen.current = true;
      stop = run(0, value);
      return reset;
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      seen.current = true;
      stop = run(0, goal.current);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      reset();
    };
    // Only the first value; later values go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new value: from where it is to where it goes.
  useLayoutEffect(() => {
    if (!seen.current || !Number.isFinite(value) || !Number.isFinite(at.current)) {
      at.current = value;
      goal.current = value;
      setShown(value);
      return;
    }
    if (goal.current === value) return;
    return run(at.current, value);
  }, [value, run]);

  return [Number.isFinite(value) ? shown : value, ref];
}

/** A counting number shown as the value would be: as many decimals as the value has (whole numbers stay whole). */
export function roundLike(shown: number, value: number): number {
  if (shown === value || !Number.isFinite(shown)) return value;
  const places = Math.min(4, (String(value).split(".")[1] ?? "").length);
  return Number(shown.toFixed(places));
}

/**
 * The friendly no (a tap at a Stepper's end, a main button that is not ready yet, a field that is not right yet): a
 * small side-to-side wiggle once, with the deny sound the click already plays. Nothing under calm motion.
 */
export function stWiggle(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement) || stCalm()) return;
  el.classList.remove("st-wiggle");
  // A reflow restarts the keyframes when it is tapped again mid-wiggle.
  void el.offsetWidth;
  el.classList.add("st-wiggle");
  const off = () => el.classList.remove("st-wiggle");
  el.addEventListener("animationend", off, { once: true });
  setTimeout(off, ST_WIGGLE_MS + 100);
}

/**
 * One leave for an item that goes away (an idea, a chat, a library item, a production row, a reference): it fades,
 * rises 4 px and shrinks a touch (.st-leave), then `done` takes it away. Calm motion (or a page without Web
 * Animations): `done` at once. If the list is
 * gone before the leave ends, `done` still runs, so the action is never lost.
 */
export function useStLeave<K extends string | number>(): { leaving: (k: K) => boolean; leaveClass: (k: K) => string; leave: (k: K, done: () => void) => void } {
  const [out, setOut] = useState<ReadonlySet<K>>(() => new Set());
  const timers = useRef(new Map<K, { t: ReturnType<typeof setTimeout>; done: () => void }>());
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const { t, done } of all.values()) {
        clearTimeout(t);
        done();
      }
      all.clear();
    };
  }, []);
  const leave = useCallback((k: K, done: () => void) => {
    // Calm motion, or a page that cannot animate at all (no Web Animations: an old browser, a test): at once.
    if (!canLeave()) {
      done();
      return;
    }
    if (timers.current.has(k)) return;
    setOut((s) => new Set(s).add(k));
    const t = setTimeout(() => {
      timers.current.delete(k);
      setOut((s) => {
        const n = new Set(s);
        n.delete(k);
        return n;
      });
      done();
    }, ST_LEAVE_MS);
    timers.current.set(k, { t, done });
  }, []);
  const leaving = useCallback((k: K) => out.has(k), [out]);
  const leaveClass = useCallback((k: K) => (out.has(k) ? " st-leave" : ""), [out]);
  return { leaving, leaveClass, leave };
}

/** A page that can play the leave: not calm, and Web Animations there (not an old browser or a test). */
const canLeave = (): boolean => !stCalm() && typeof document !== "undefined" && typeof document.documentElement.animate === "function";

/**
 * The same leave on one element outside a list (Review's decision panel after Approve): it fades and rises a touch,
 * and the promise resolves when it is done (at once under calm motion).
 */
export function stLeaveEl(el: Element | null | undefined): Promise<void> {
  if (!(el instanceof HTMLElement) || !canLeave()) return Promise.resolve();
  el.classList.add("st-leave");
  return new Promise((done) => setTimeout(done, ST_LEAVE_MS));
}

type Spot = { x: number; y: number };

function spots(list: HTMLElement): Map<string, Spot> {
  const out = new Map<string, Spot>();
  for (const child of Array.from(list.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const id = child.dataset.stFlip;
    if (id) out.set(id, { x: child.offsetLeft, y: child.offsetTop });
  }
  return out;
}

/**
 * The neighbours close the gap: when `key` changes (an item left, one came), each direct child of the list marked
 * data-st-flip="<stable id>" slides from where it was to where it is now, by transform alone (WAAPI, slow in and slow
 * out). A move over 160 px snaps. Calm motion: no slide.
 */
export function useStFlip(listRef: RefObject<HTMLElement | null>, key: unknown): void {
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
    if (!prev || !changed || stCalm()) return;
    for (const child of Array.from(list.children)) {
      if (!(child instanceof HTMLElement) || typeof child.animate !== "function") continue;
      const id = child.dataset.stFlip;
      const was = id ? prev.get(id) : undefined;
      const is = id ? now.get(id) : undefined;
      if (!was || !is) continue;
      const dx = was.x - is.x;
      const dy = was.y - is.y;
      if ((!dx && !dy) || Math.abs(dx) > ST_FLIP_MAX_PX || Math.abs(dy) > ST_FLIP_MAX_PX) continue;
      for (const a of child.getAnimations?.() ?? []) if (a.id === "st-flip") a.cancel();
      child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: ST_FLIP_MS,
        easing: `cubic-bezier(${EASE_MOVE.join(", ")})`,
        id: "st-flip",
      });
    }
  });
}
