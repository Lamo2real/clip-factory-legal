// The stamp (CONTRACTS §100.2): the one word of a celebration (UPLOADED, POSTED, ALL SET, SAVED, COPIED) set beside it
// while it plays, then gone. Mono, uppercase, vermilion-light on the accent plate, turned -8°, no border (the
// no-edges rule reads the CSS, so the plate alone carries it). At most one per view, never tappable, aria-hidden
// (the toast or live region already says it), never over the button that caused it. Calm motion: no stamp at all.
import { useEffect, useState } from "react";
import { pixelCalm } from "../../lib/pixel.ts";

export const STAMP_WORDS = ["UPLOADED", "POSTED", "ALL SET", "SAVED", "COPIED"] as const;
export type StampWord = (typeof STAMP_WORDS)[number];

/** Celebrate +200 ms it appears; it leaves at the end of --t-celebrate (1400 ms). */
export const STAMP_IN_MS = 200;
export const STAMP_OUT_MS = 1400;

/** Shows `word` once each time `play` changes to a new number (a celebration's id); null or 0 shows nothing. */
export function Stamp({ word, play, className }: { word: StampWord; play: number | null; className?: string }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!play || pixelCalm()) return;
    const on = setTimeout(() => setShown(play), STAMP_IN_MS);
    const off = setTimeout(() => setShown(null), STAMP_OUT_MS);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [play]);
  if (!shown || shown !== play) return null;
  return (
    <span className={`stamp-word${className ? ` ${className}` : ""}`} aria-hidden="true">
      {word}
    </span>
  );
}
