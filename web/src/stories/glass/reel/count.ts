// The reel's count (CONTRACTS §101 S4): a figure counts up from 0 the first time it scrolls into view, once a session
// for each stat, in 750 ms on the reel's ease-out quart (--st-ease-count); after that a new value counts from the old
// one the same way. Clips Funded's own (stories/motion.ts's calm check); glass/Count.tsx keeps its 600 ms ease for the
// figures that already use it. Calm motion, a page without IntersectionObserver or animation frames (an old browser,
// a test) or a figure already seen this session: the value at once.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { stCalm } from "../../motion.ts";

/** How long the count takes (--st-dur-count). */
export const REEL_COUNT_MS = 750;
const KEY = "cf.st.reelSeen";

/** The reel's counter curve, cubic-bezier(0.25, 1, 0.5, 1): an ease-out quart. */
export const easeCount = (p: number): number => 1 - (1 - Math.min(1, Math.max(0, p))) ** 4;

function seenSet(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
/** Has the stat with this id counted up already this session? */
export function seenStat(id: string): boolean {
  return seenSet().has(id);
}
/** Marks the stat as counted this session. */
export function markStatSeen(id: string): void {
  try {
    const s = seenSet();
    s.add(id);
    sessionStorage.setItem(KEY, JSON.stringify([...s]));
  } catch {
    // No storage (a private window): it may count once more next time.
  }
}

/** [the value to show, whether it is still on its way (the figure's dim start), the ref for the figure]. */
export function useReelCount<T extends HTMLElement>(value: number, id: string): [number, boolean, RefObject<T | null>] {
  const ref = useRef<T | null>(null);
  const cannot = () => stCalm() || typeof requestAnimationFrame !== "function" || typeof IntersectionObserver !== "function";
  const first = !seenStat(id) && Number.isFinite(value) && value !== 0 && !cannot();
  const [shown, setShown] = useState(first ? 0 : value);
  const [going, setGoing] = useState(first);
  const at = useRef(first ? 0 : value);
  const raf = useRef(0);
  // The newest value, and whether the first sight is still to come: a value that arrives before the figure is seen
  // waits for it, and the first sight counts to the newest one (never back to the first render's).
  const latest = useRef(value);
  latest.current = value;
  const unseen = useRef(first);

  const run = (from: number, to: number) => {
    cancelAnimationFrame(raf.current);
    if (from === to || cannot()) {
      at.current = to;
      setShown(to);
      setGoing(false);
      return;
    }
    const began = performance.now();
    setGoing(false);
    raf.current = requestAnimationFrame(function step(now: number) {
      const p = Math.min(1, (now - began) / REEL_COUNT_MS);
      const v = p >= 1 ? to : from + (to - from) * easeCount(p);
      at.current = v;
      setShown(v);
      if (p < 1) raf.current = requestAnimationFrame(step);
    });
  };

  // The first sight: counts once it is on screen, then never again this session.
  useLayoutEffect(() => {
    if (!first) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      markStatSeen(id);
      unseen.current = false;
      run(0, latest.current);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf.current);
    };
    // Only on the first mount: later values go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A later value counts from where it is.
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (unseen.current) return;
    run(at.current, value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return [shown, going, ref];
}
