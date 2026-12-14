// Live arrivals (§79): a clip, job or card that turns up while the owner watches lifts in once (draw.css .lift-in)
// and gets one bone hairline (.is-new, styles/pixel.css). What was there when the list first showed never lifts,
// and there is no stagger: a live arrival is one thing. Off under calm motion. A caller may also frame the newest
// one with cropMarks(el, "arrive").
import { useEffect, useState } from "react";
import { DRAW_TOKENS } from "./drawIn.tsx";
import { pixelCalm } from "./pixel.ts";

/** How long an arrival keeps its classes: one lift (--t-move) and a frame to spare. */
export const LIVE_ARRIVAL_MS = DRAW_TOKENS["--dur-lift"] + 40;

interface Seen {
  known: ReadonlySet<string> | null;
  fresh: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Returns a className function: " lift-in is-new" for an id that appeared after `ready` turned true, for
 * LIVE_ARRIVAL_MS, else "". The ids present when `ready` first turns true are the baseline.
 */
export function useLiveArrival(ids: readonly string[], ready: boolean): (id: string) => string {
  const [seen, setSeen] = useState<Seen>({ known: null, fresh: NONE });

  if (ready) {
    if (seen.known === null) setSeen({ known: new Set(ids), fresh: NONE });
    else {
      const added = ids.filter((id) => !seen.known!.has(id));
      if (added.length) {
        const calm = pixelCalm();
        setSeen({ known: new Set([...seen.known, ...added]), fresh: calm ? seen.fresh : new Set([...seen.fresh, ...added]) });
      }
    }
  }

  useEffect(() => {
    if (!seen.fresh.size) return;
    const batch = seen.fresh;
    const t = setTimeout(() => setSeen((s) => ({ known: s.known, fresh: new Set([...s.fresh].filter((id) => !batch.has(id))) })), LIVE_ARRIVAL_MS);
    return () => clearTimeout(t);
  }, [seen.fresh]);

  const fresh = seen.fresh;
  return (id: string) => (fresh.has(id) ? " lift-in is-new" : "");
}
