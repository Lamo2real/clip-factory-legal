// Social accounts and the setup: a glyph that draws itself in at a meaningful moment (MOTION-SPEC §2, §7): a ready
// row's tick, "Connected as …", a key check that passed, the TikTok Mac card's status, a setup step's puck and a step
// done while the page is open. The line draws (pathLength 1, --dur-draw, the in-and-out curve) through
// lib/drawIn.tsx, so a stop or a replay goes on from where the line is. The glyph is the very same StIcon (same
// stroke, same size): only a `display: contents` span is put around it, so no layout or style rule that reads the
// icon's place changes. `draw` false shows it already drawn (a step done before the page opened is not news). Calm
// motion (the OS, the page's calm class or Clips Funded's own Motion switch) shows it drawn at once.
import "../styles/social.css";
import { useRef } from "react";
import { calmNow, DRAW_TOKENS, useDrawIn } from "../../lib/drawIn.tsx";
import { storiesReduceMotion } from "../prefs.ts";
import { StIcon, type StIconName } from "../ui.tsx";

/** Clips Funded's calm check for a draw-in: the page's calm class, the OS, or its own Motion switch. */
const calm = (): boolean => calmNow() || storiesReduceMotion();
/** Never draws: the glyph shows as written. */
const still = (): boolean => true;

/** When a surface lifting in has half landed (its glyph draws then): `delay` ms after it starts, plus half a lift. */
export const halfLanded = (delay: number): number => delay + DRAW_TOKENS["--dur-lift"] / 2;

/** Where card `i` of a .lift-stagger list starts (draw.css: the list's own wait, then 50 ms a card, the whole wait capped at --stagger-max). */
export const staggerAt = (listDelay: number, i: number): number => Math.min(listDelay + i * DRAW_TOKENS["--stagger"], DRAW_TOKENS["--stagger-max"]);

export function DrawGlyph({ name, size, delay, draw = true }: { name: StIconName; size?: number; delay?: number; draw?: boolean }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useDrawIn(ref, { delay, calm: draw ? calm : still });
  return (
    <span ref={ref} className="st-drawglyph">
      <StIcon name={name} size={size} />
    </span>
  );
}
