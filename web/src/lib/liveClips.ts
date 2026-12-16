// The two live-list chores every clip screen shares (Home, Review, a job, Library): fold a live clip event into the
// list once, fetching media links for clips that arrived without them, and load again once the presigned links of a
// long-open screen have expired. The folding itself is liveCache.ts's pure applyClipEvent.
import { useCallback, useEffect, useRef } from "react";
import { api } from "../api/index.ts";
import type { Clip, LiveEvent } from "../api/types.ts";
import { applyClipEvent, byNewest, withMedia } from "./liveCache.ts";
import { MEDIA_FRESH_MS } from "./media.ts";

type SetData<T> = (fn: (prev: T | null) => T | null) => void;

/**
 * Returns `onClip(event, keep, order?)`, which applies a live clip event to the clips `get` reads from the screen's
 * data (and `put` writes back). The event is applied once, inside the setter, against the newest list; the clips it
 * left without links are fetched after the render commits. A failed fetch leaves the card's own no-video state.
 */
export function useClipEvents<T>(
  setData: SetData<T>,
  get: (d: T) => Clip[],
  put: (d: T, clips: Clip[]) => T,
): (ev: LiveEvent, keep: (c: Clip) => boolean, order?: (a: Clip, b: Clip) => number) => void {
  const lens = useRef({ setData, get, put });
  lens.current = { setData, get, put };
  const needMedia = useRef(new Set<string>());

  useEffect(() => {
    if (!needMedia.current.size) return;
    const ids = [...needMedia.current];
    needMedia.current.clear();
    for (const clipId of ids)
      void api()
        .getClip(clipId)
        .then((fresh) => {
          const { setData: set, get: read, put: write } = lens.current;
          set((d) => (d ? write(d, withMedia(read(d), fresh)) : d));
        })
        .catch(() => undefined);
  });

  return useCallback((ev, keep, order = byNewest) => {
    lens.current.setData((d) => {
      if (!d) return d;
      const { get: read, put: write } = lens.current;
      const applied = applyClipEvent(read(d), ev, keep, order);
      for (const clipId of applied.needMedia) needMedia.current.add(clipId);
      return write(d, applied.clips);
    });
  }, []);
}

/** Back on the tab after MEDIA_FRESH_MS since `loadedAt` (ms, 0 = not loaded yet): the links have expired, so reload. */
export function useReloadWhenStale(loadedAt: { readonly current: number }, reload: () => Promise<void>): void {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && loadedAt.current && Date.now() - loadedAt.current > MEDIA_FRESH_MS) void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [loadedAt, reload]);
}
