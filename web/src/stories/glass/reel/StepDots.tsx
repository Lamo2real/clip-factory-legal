// The step dots (CONTRACTS §101 S2): one dot a step, done in the light ink, the current one in Clips Funded's accent,
// the rest a faint fill (never a ring). Never the only carrier: the figure (03/05) or the step's name is beside them,
// and the row reads as one picture with its words. Only the dot that becomes current moves (140 ms).
import { cx } from "../cx.ts";

export interface StepDotsProps {
  /** how many steps (3 to 11) */
  steps: number;
  /** the current step, from 1; past the last means every step is done */
  at: number;
  /** the current step's name, read with the dots ("Connect Instagram") */
  label: string;
  /** what the steps are of ("Setup"), read first */
  of?: string;
  /** the current step failed (its error line and fix sit beside it) */
  failed?: boolean;
  /** the small row form (rows and cards) */
  small?: boolean;
  /** each step's own state, when the done steps are not simply the first ones (a setup done out of order) */
  done?: readonly boolean[];
  className?: string;
}

/** "Setup, step 3 of 11: Connect Instagram"; past the last step, "Setup: every step done". */
export function stepDotsLabel(steps: number, at: number, label: string, of?: string, failed?: boolean): string {
  const lead = of ? `${of}, step` : "Step";
  if (at > steps) return of ? `${of}: every step done` : "Every step done";
  return `${lead} ${at} of ${steps}: ${label}${failed ? " (it stopped)" : ""}`;
}

export function StepDots({ steps, at, label, of, failed, small, done, className }: StepDotsProps) {
  const n = Math.max(1, Math.round(steps));
  return (
    <span className={cx("st-reel-dots", small && "st-reel-dots--sm", className)} role="img" aria-label={stepDotsLabel(n, at, label, of, failed)}>
      {Array.from({ length: n }, (_, i) => {
        const step = i + 1;
        const past = done ? !!done[i] : step < at;
        const state = step === at ? (failed ? "fail" : "now") : past ? "done" : "off";
        return <i key={i} className={cx("st-reel-dot", state !== "off" && `st-reel-dot--${state}`)} data-state={state} />;
      })}
    </span>
  );
}
