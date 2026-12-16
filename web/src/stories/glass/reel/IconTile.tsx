// The icon tile (CONTRACTS §101 S5): a rounded square of the glass row step with a light icon in it, in place of the
// old discs. No edge, no shadow. Platform marks keep their own colours inside it. 28 (the rail), 40 (rows), 44 (the
// phone's slate and the More sheet; 56 in a computer's slate), 56, 96 (Get the app, a recap).
import type { ReactNode } from "react";
import { cx } from "../cx.ts";

export type IconTileSize = 28 | 40 | 44 | 56 | 96;

export interface IconTileProps {
  children: ReactNode;
  size?: IconTileSize;
  /** pops in once when it first arrives in a build-in */
  pop?: boolean;
  /** read out when the icon carries meaning of its own; leave it out when the words beside it say it */
  label?: string;
  className?: string;
}

export function IconTile({ children, size = 40, pop, label, className }: IconTileProps) {
  return (
    <span className={cx("st-reel-tile", size !== 40 && `st-reel-tile--${size}`, pop && "st-reel-pop", className)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
    </span>
  );
}
