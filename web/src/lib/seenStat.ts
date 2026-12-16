// "Counted up once this session" (CONTRACTS §100.2, <CountStat>, <BeatBars>, <FillGrid>): a figure counts up from 0
// the first time it scrolls into view in this browser tab's session, and shows its value at once after that, on a
// page change too (page changes stay still, §79 M12). Kept as "cf.stat.<key>" in sessionStorage (lib/seenOnce.ts is
// once per device, ever, which is the wrong span here), falling back to this page's memory. Calm motion, a hidden
// tab or no IntersectionObserver: it never plays, and the final value shows at once.
import { useEffect, useRef, useState, type RefObject } from "react";
import { pixelCalm } from "./pixel.ts";

const PREFIX = "cf.stat.";
const memory = new Set<string>();

export function statSeen(key: string): boolean {
  if (memory.has(key)) return true;
  try {
    return sessionStorage.getItem(PREFIX + key) !== null;
  } catch {
    return false;
  }
}

export function markStatSeen(key: string): void {
  memory.add(key);
  try {
    sessionStorage.setItem(PREFIX + key, "1");
  } catch {
    // Storage refused: the memory above keeps it to once per visit.
  }
}

export type FirstSight = "rest" | "waiting" | "play";

/**
 * `waiting` until the element first comes into view (hold the start state), then `play` once; `rest` when it was
 * already seen this session, under calm motion, or with no IntersectionObserver (show the end state).
 */
export function useFirstSight<T extends Element>(key: string | undefined, threshold = 0.4): { ref: RefObject<T | null>; sight: FirstSight } {
  const ref = useRef<T | null>(null);
  const [sight, setSight] = useState<FirstSight>(() =>
    !key || statSeen(key) || pixelCalm() || typeof IntersectionObserver === "undefined" ? "rest" : "waiting",
  );
  useEffect(() => {
    const el = ref.current;
    if (sight !== "waiting" || !key || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || document.hidden) return;
        io.disconnect();
        markStatSeen(key);
        setSight(pixelCalm() ? "rest" : "play");
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [key, sight, threshold]);
  return { ref, sight };
}
