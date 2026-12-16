// A tag (CONTRACTS §100.2): a 28 tall mono pill, never tappable. Neutral tags are the row glass with bone words; at
// most one accent tag per view, vermilion-light words on the accent plate, its meaning always in its words ("9/10").
import type { ReactNode } from "react";

export function Tag({ children, accent = false, className }: { children: ReactNode; accent?: boolean; className?: string }) {
  return <span className={`tag-num${accent ? " tag-num--accent" : ""}${className ? ` ${className}` : ""}`}>{children}</span>;
}

/** A tiny mono caption under a title or a figure: one line, at most six words. A block span, so it may sit inside a
 *  button (a PickOne card) where a paragraph may not. */
export function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={`cap-num${className ? ` ${className}` : ""}`}>{children}</span>;
}
