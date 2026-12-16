// The stamp (CONTRACTS §101 S7): one mono word on the accent's dark plate, tilted, beside Clips Funded's celebration
// (never over the button that caused it). It pops in 200 ms after the cheer, holds and fades as the celebration
// ends, then tells its owner it is done. No edge (the plate and its word only), never tappable, hidden from readers:
// the toast already says it. At most one a view. Calm motion: it stands still for the same time, then goes.
import { useEffect } from "react";
import { cx } from "../cx.ts";

/** Clips Funded's stamp words. Never an exclamation mark. */
export type StampWord = "POSTED" | "MADE";

/** How long a stamp stays (--st-dur-celebrate). */
export const STAMP_MS = 1400;

export interface StampProps {
  word: StampWord;
  /** called once it has gone, so its owner can take it away */
  onDone?: () => void;
  className?: string;
}

export function Stamp({ word, onDone, className }: StampProps) {
  useEffect(() => {
    if (!onDone) return;
    const t = setTimeout(onDone, STAMP_MS);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <span className={cx("st-reel-stamp", className)} aria-hidden="true">
      {word}
    </span>
  );
}
