// A clip's cover picture that never shows the browser's broken-image "?" (the owner, 2026-12-10: "fix the images
// loading screen to 3 blurry images instead of the question mark"; docs/CONTRACTS.md §71). Under the picture there is
// always a soft blurred stand-in; the picture stays hidden until it has loaded, then fades in sharp (slow in, slow
// out). Cover links are presigned for an hour: when one fails (most often an expired link kept from an earlier load)
// the clip is asked for once more and the fresh link is used; if that fails too, the blurred stand-in stays.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { api } from "../api/index.ts";

type State = "loading" | "ready" | "failed";

/** A small number from the clip id, so each stand-in's soft light sits a little differently. */
function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h % 360);
}

/** The pictures this visit has shown (their path, without the link's signature): one seen before shows at once, with
 * no fade and no second render (back on a page, §107). */
const shownPictures = new Set<string>();
const pictureOf = (url: string) => url.split("?")[0] ?? url;

export function Cover({ clipId, src, lazy = true, seed }: { clipId?: string; src?: string | null; lazy?: boolean; seed?: number }) {
  const given = src ?? undefined;
  const [seen, setSeen] = useState(given);
  const [url, setUrl] = useState(given);
  // No link yet (Home still loading): the stand-in breathes as if loading. A picture shown before: at once.
  const [state, setState] = useState<State>(() => (given && shownPictures.has(pictureOf(given)) ? "ready" : "loading"));
  const asked = useRef(false);
  const current = useRef(given);
  current.current = given;
  const img = useRef<HTMLImageElement>(null);

  // A new link from the screen (a list reload) wins and may be renewed again. Set during render, so nothing set by an
  // early load is overwritten afterwards. A picture already showing stays shown while the new link loads (the browser
  // keeps the old picture until the new one is in), so a reload never fades the covers out and back in.
  if (given !== seen) {
    setSeen(given);
    setUrl(given);
    asked.current = false;
    if (state !== "ready") setState("loading");
  }

  // A picture already in the browser's cache can finish before React listens for its load.
  useLayoutEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth > 0) {
      if (url) shownPictures.add(pictureOf(url));
      if (state !== "ready") setState("ready");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  async function failed() {
    setState("loading"); // hidden at once: never the broken-image icon
    const asOf = current.current;
    if (asked.current || !clipId) return setState("failed");
    asked.current = true;
    let fresh: string | undefined;
    try {
      fresh = (await api().getClip(clipId)).coverUrl;
    } catch {
      fresh = undefined;
    }
    if (current.current !== asOf) return; // the screen brought a new link meanwhile: that one wins
    if (fresh && fresh !== url) setUrl(fresh);
    else setState("failed");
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
          onLoad={() => {
            if (url) shownPictures.add(pictureOf(url));
            setState("ready");
          }}
          onError={() => void failed()}
        />
      ) : null}
    </span>
  );
}
