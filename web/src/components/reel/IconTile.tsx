// The icon tile (CONTRACTS §100.2): a square of the lighter grey glass (the row step) that holds one icon or a
// platform's own mark, replacing the round grey discs. No border, no shadow. 28 (sidebar), 40 (rows), 44 (phone slate,
// More sheet), 56 (computer slate), 96 (Get the app, Review's recap).
import type { ReactNode } from "react";

export type TileSize = 28 | 40 | 44 | 56 | 96;

export function IconTile({ size = 40, children, label, className }: { size?: TileSize; children: ReactNode; label?: string; className?: string }) {
  return (
    <span className={`icon-tile icon-tile--${size}${className ? ` ${className}` : ""}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
    </span>
  );
}
