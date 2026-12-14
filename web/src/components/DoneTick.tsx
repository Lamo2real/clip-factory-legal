// The one "done" glyph (§79): the checkCircle draws its own line (--t-long, --ease-move), then pops once to 1.04 and
// back on --ease-pop. A child learns it once: this tick means "done". Calm motion: shown whole at once, no pop.
// Never in a list on every render: only where a thing the owner did (or watched) has just finished.
import type { CSSProperties } from "react";
import { DrawIcon } from "./Icon.tsx";
import { pixelCalm } from "../lib/pixel.ts";

/** --t-long: the draw. */
export const DONE_TICK_DRAW_MS = 600;

export function DoneTick({ size = 22, play = true, delay = 0, className }: { size?: number; play?: boolean; delay?: number; className?: string }) {
  const moving = play && !pixelCalm();
  const style = { "--tick-delay": `${delay + DONE_TICK_DRAW_MS}ms` } as CSSProperties;
  return (
    <span className={`done-tick${moving ? " is-playing" : ""}${className ? ` ${className}` : ""}`} style={style} aria-hidden="true">
      <DrawIcon name="checkCircle" size={size} delay={delay} duration={DONE_TICK_DRAW_MS} play={play} />
    </span>
  );
}
