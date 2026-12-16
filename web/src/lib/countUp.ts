// A number that counts to its new value (§79) for what Roll cannot split into digits: money with cents, a
// percentage. A rAF tween on --ease-move over --t-long (600 ms); the first value is just shown unless `from` is given.
// `ease: "count"` is the reel's counter (§100.1): --ease-count (ease-out quart) over --t-count (750 ms), the first
// count-up of a <CountStat>. The default stays --ease-move / 600 ms.
// Calm motion: the new value at once. Format it at the call site, with tabular-nums so the width holds still.
import { useEffect, useRef, useState } from "react";
import { bezier, clamp01, easeMove } from "./drawIn.tsx";
import { pixelCalm } from "./pixel.ts";

/** --t-long. */
export const COUNT_UP_MS = 600;
/** --t-count: the reel counter's duration (and Roll's, ROLL_MS). */
export const COUNT_MS = 750;
/** --ease-count: cubic-bezier(0.25, 1, 0.5, 1), ease-out quart. */
export const EASE_COUNT = [0.25, 1, 0.5, 1] as const;
export const easeCount = (p: number): number => bezier(EASE_COUNT, clamp01(p));

export type CountEase = "move" | "count";

export function useCountUp(value: number, opts: { ms?: number; from?: number; ease?: CountEase } = {}): number {
  const { ease = "move", from } = opts;
  const ms = opts.ms ?? (ease === "count" ? COUNT_MS : COUNT_UP_MS);
  const [shown, setShown] = useState(() => (from !== undefined && !pixelCalm() ? from : value));
  const at = useRef(shown);

  useEffect(() => {
    const start = at.current;
    if (start === value || !Number.isFinite(value) || !Number.isFinite(start) || pixelCalm() || !(ms > 0)) {
      at.current = value;
      setShown(value);
      return;
    }
    const curve = ease === "count" ? easeCount : easeMove;
    const began = performance.now();
    let raf = requestAnimationFrame(function step(now: number) {
      const p = Math.min(1, (now - began) / ms);
      const v = p >= 1 ? value : start + (value - start) * curve(p);
      at.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, ms, ease]);

  return shown;
}
