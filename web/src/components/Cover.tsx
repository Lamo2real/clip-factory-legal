// A clip's cover picture that never shows the browser's broken-image "?" (the owner, 2026-12-10: "fix the images
// loading screen to 3 blurry images instead of the question mark"; docs/CONTRACTS.md §71). Under the picture there is
// always a soft blurred stand-in; the picture stays hidden until it has loaded, then fades in sharp (slow in, slow
// out). Cover links are presigned for an hour: when one fails (most often an expired link kept from an earlier load)
// the clip is asked for once more and the fresh link is used; if that fails too, the blurred stand-in stays.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { api } from "../api/index.ts";

type State = "loading" | "ready" | "failed";

/** A small number from the clip id, so each stand-in's soft light sits a little differently. */
function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h % 360);
}

export function Cover({ clipId, src, lazy = true, seed }: { clipId?: string; src?: string | null; lazy?: boolean; seed?: number }) {
  const [url, setUrl] = useState(src ?? undefined);
  const [state, setState] = useState<State>(src ? "loading" : "failed");
  const asked = useRef(false);
  const img = useRef<HTMLImageElement>(null);

  // A new link from the screen (a list reload) wins and may be tried again.
  useEffect(() => {
    setUrl(src ?? undefined);
    setState(src ? "loading" : "failed");
    asked.current = false;
  }, [src]);

  // A picture already in the browser's cache can finish before React listens for its load.
  useLayoutEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) setState("ready");
  }, [url]);

  async function failed() {
    if (asked.current || !clipId) return setState("failed");
    asked.current = true;
    try {
      const fresh = (await api().getClip(clipId)).coverUrl;
      if (fresh && fresh !== url) {
        setUrl(fresh);
        setState("loading");
        return;
      }
    } catch {
      // The blurred stand-in stays.
    }
    setState("failed");
  }

  const hue = seed ?? (clipId ? seedOf(clipId) : 0);
  return (
    <span className="cover" data-state={state} style={{ ["--cover-seed" as string]: `${hue}deg` } as CSSProperties}>
      <span className="cover__blur" aria-hidden="true" />
      {url && state !== "failed" ? (
        <img
          ref={img}
          className="cover__img"
          src={url}
          alt=""
          loading={lazy ? "lazy" : undefined}
          decoding="async"
          onLoad={() => setState("ready")}
          onError={() => void failed()}
        />
      ) : null}
    </span>
  );
}
