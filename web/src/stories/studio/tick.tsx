// A tick that draws itself in (MOTION-SPEC §2, §7: a step done, a video posted). The line draws (pathLength 1,
// --dur-draw, --ease-move) through lib/drawIn.tsx, so a stop or a replay goes on from where the line is. `draw` false
// shows it already drawn (a step that was done before the page opened is not news). Calm motion (the OS, the page's
// calm class or Clips Funded's own Motion switch) shows it drawn at once.
import { useRef } from "react";
import { calmNow, useDrawIn } from "../../lib/drawIn.tsx";
import { storiesReduceMotion } from "../prefs.ts";

const calm = (): boolean => calmNow() || storiesReduceMotion();
const still = (): boolean => true;

/** The tick's path: the same as StIcon's `check`. */
export const TICK_PATH = "M5 12.5 9.5 17 19 7.5";

export function DrawTick({ size = 16, draw = true, ring = false, delay, className }: { size?: number; draw?: boolean; ring?: boolean; delay?: number; className?: string }) {
  const ref = useRef<SVGSVGElement | null>(null);
  useDrawIn(ref, { delay, calm: draw ? calm : still });
  return (
    <svg
      ref={ref}
      className={`st-tick${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ring ? <circle cx="12" cy="12" r="10" /> : null}
      <path d={TICK_PATH} />
    </svg>
  );
}
