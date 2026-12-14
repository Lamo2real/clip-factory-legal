// A number that counts to its new value (§79) for what Roll cannot split into digits: money with cents, a
// percentage. A rAF tween on --ease-move over --t-long (600 ms); the first value is just shown unless `from` is given.
// Calm motion: the new value at once. Format it at the call site, with tabular-nums so the width holds still.
import { useEffect, useRef, useState } from "react";
import { easeMove } from "./drawIn.tsx";
import { pixelCalm } from "./pixel.ts";

/** --t-long. */
export const COUNT_UP_MS = 600;

export function useCountUp(value: number, opts: { ms?: number; from?: number } = {}): number {
  const { ms = COUNT_UP_MS, from } = opts;
  const [shown, setShown] = useState(() => (from !== undefined && !pixelCalm() ? from : value));
  const at = useRef(shown);

  useEffect(() => {
    const start = at.current;
    if (start === value || !Number.isFinite(value) || !Number.isFinite(start) || pixelCalm() || !(ms > 0)) {
      at.current = value;
      setShown(value);
      return;
    }
    const began = performance.now();
    let raf = requestAnimationFrame(function step(now: number) {
      const p = Math.min(1, (now - began) / ms);
      const v = p >= 1 ? value : start + (value - start) * easeMove(p);
      at.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);

  return shown;
}
