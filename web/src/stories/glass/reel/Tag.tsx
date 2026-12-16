// The tag (CONTRACTS §101 S6): a short mono label on the glass row step, never a button (a filter you tap is a Glide
// track). At most one accent tag a view, its meaning in its words ("9/10"), never in its colour alone.
import type { ReactNode } from "react";
import { cx } from "../cx.ts";

export interface TagProps {
  children: ReactNode;
  /** the one accent tag of the view: the accent's light words on its dark plate */
  accent?: boolean;
  /** pops in once when it first appears */
  pop?: boolean;
  className?: string;
}

export function Tag({ children, accent, pop, className }: TagProps) {
  return <span className={cx("st-reel-tag", accent && "st-reel-tag--accent", pop && "st-reel-pop", className)}>{children}</span>;
}
