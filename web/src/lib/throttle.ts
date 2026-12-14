import { useEffect, useMemo, useRef } from "react";

/**
 * At most one call per `ms`: the first runs at once, and calls inside the wait become one trailing call when it ends,
 * so the last change is never lost (CONTRACTS §78).
 */
export function throttle(fn: () => void, ms: number): { call: () => void; cancel: () => void } {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    timer = undefined;
    last = Date.now();
    fn();
  };
  return {
    call() {
      if (timer !== undefined) return; // a trailing call is already waiting
      const wait = last + ms - Date.now();
      if (wait <= 0) run();
      else timer = setTimeout(run, wait);
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}

/** `throttle` for a component: always calls the newest `fn`, and drops a waiting call on unmount. */
export function useThrottled(fn: () => void, ms: number): () => void {
  const ref = useRef(fn);
  ref.current = fn;
  const t = useMemo(() => throttle(() => ref.current(), ms), [ms]);
  useEffect(() => () => t.cancel(), [t]);
  return t.call;
}
