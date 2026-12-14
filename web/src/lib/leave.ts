// How an item leaves (§79): a yes is set down (8 px drop), a no is swept off (16 px sideways, scale .98), a quiet
// close just fades and shrinks a touch. The class plays the motion (styles/pixel.css); `done` runs when it ends and
// unmounts the item. Calm motion: `done` at once. Undo brings an item back with draw.css's .lift-in. For the pixel
// crumble of a delete, call pixelDissolve(el) instead of the "no".
import { useCallback, useEffect, useRef, useState } from "react";
import { pixelCalm } from "./pixel.ts";

export type LeaveKind = "yes" | "no" | "quiet";

/** How long each leave lasts (--t-move, --t-move, --t-quick). */
export const LEAVE_MS: Record<LeaveKind, number> = { yes: 360, no: 360, quiet: 200 };

export interface LeaveHandle<K> {
  /** " is-leaving is-leaving--<kind>" while `k` leaves, else "": add it to the item's className. */
  leavingClass: (k: K) => string;
  /** Starts `k`'s leave; `done` runs when it ends (at once under calm motion). A second call while it leaves is ignored. */
  leave: (k: K, kind: LeaveKind, done: () => void) => void;
  isLeaving: (k: K) => boolean;
}

export function useLeave<K extends string | number>(): LeaveHandle<K> {
  const [leaving, setLeaving] = useState<ReadonlyMap<K, LeaveKind>>(() => new Map());
  const pending = useRef(new Map<K, { timer: ReturnType<typeof setTimeout>; done: () => void }>());

  // Unmounted mid-leave: the leaves finish at once, so what `done` does (the dismiss, the delete) is never lost.
  useEffect(() => {
    const all = pending.current;
    return () => {
      for (const { timer, done } of all.values()) {
        clearTimeout(timer);
        done();
      }
      all.clear();
    };
  }, []);

  const leave = useCallback((k: K, kind: LeaveKind, done: () => void) => {
    if (pending.current.has(k)) return;
    if (pixelCalm()) {
      done();
      return;
    }
    setLeaving((m) => new Map(m).set(k, kind));
    const timer = setTimeout(() => {
      pending.current.delete(k);
      setLeaving((m) => {
        const next = new Map(m);
        next.delete(k);
        return next;
      });
      done();
    }, LEAVE_MS[kind]);
    pending.current.set(k, { timer, done });
  }, []);

  const leavingClass = useCallback((k: K) => {
    const kind = leaving.get(k);
    return kind ? ` is-leaving is-leaving--${kind}` : "";
  }, [leaving]);

  const isLeaving = useCallback((k: K) => leaving.has(k), [leaving]);

  return { leavingClass, leave, isLeaving };
}
