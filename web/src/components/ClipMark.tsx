// Clip Factory's mark, "the cut frame" (CONTRACTS §102, ADR-170; the owner, 16 Dec 2026: "also redsign the logo like a
// apple designed or nike designer, like a senior, with simplicity in mind, that means the desktop app as well"): one 9:16
// crop frame drawn in one stroke and cut open on the right, its top-right corner lifted out as the record light, so the
// frame reads as a C. Built on a 12-unit grid of a 1024 tile: stroke 96, the frame 324 x 576, shifted 36 right of centre
// so it looks centred. The tile (.brand__mark, styles/layout.css) colours it: `color` paints the frame, --mark-light the
// light. One markup for both apps: Clips Funded draws the very same mark in its own colours (WorkspaceMark.tsx adds the
// ws-mark class, whose tokens recolour it; the owner, 22 Nov: "the same logo as clip factory but with the colors in clip
// factory stories"). The master files, every app icon and the desktop icons come from web/brand/ (its README).
import type { CSSProperties } from "react";

/** The frame: a C of three bars on the grid (stem 386-482, top arm to 578, bottom arm to 710). */
export const MARK_FRAME = "M386 224H578V320H482V704H710V800H386Z";
/** The record light: the frame's own top-right corner, lifted out one stroke from the top arm. */
export const MARK_LIGHT = "M614 224H710V320H614Z";

/** The cut frame on a 1024 tile, filling its box: the frame in currentColor, the light in --mark-light. */
export function MarkGlyph() {
  return (
    <svg className="mark-glyph" viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <g transform="translate(512 512) scale(1.32) translate(-512 -512)">
        <path className="mark-glyph__frame" d={MARK_FRAME} />
        <path className="mark-glyph__light" d={MARK_LIGHT} />
      </g>
    </svg>
  );
}

/** The mark on its tile. `className` adds to brand__mark (brand__mark--boot for the start-up card, ws-mark for Clips Funded). */
export function ClipMark({ className, style }: { className?: string; style?: CSSProperties | undefined }) {
  return (
    <span className={className ? `brand__mark ${className}` : "brand__mark"} style={style} aria-hidden="true">
      <MarkGlyph />
    </span>
  );
}
