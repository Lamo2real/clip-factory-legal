// The step dots (CONTRACTS §100.2): a row of 3 to 11 dots, one per step. Done steps are bone, the current one
// vermilion, the rest a faint fill (never a ring). A failed step is vermilion-deep with a notch. The dots never carry
// the state alone: the label (role="img") says it, and the mono 03/05 or the step's name always sits beside them.
import type { CSSProperties } from "react";

export type DotState = "done" | "now" | "off" | "fail";

export interface StepDotsProps {
  /** How many steps, 3 to 11. */
  total: number;
  /** The current step, 1-based. Above `total` means every step is done. */
  step: number;
  /** The current step's name, for the label ("Step 3 of 5: Cut"). */
  name?: string;
  /** The current step failed. */
  failed?: boolean;
  /** "sm" is the 6 px chip size (the top bar's setup chip); the default is 8 px on phones and 10 on computers. */
  size?: "sm" | "md";
  className?: string;
  style?: CSSProperties;
}

export function dotStates(total: number, step: number, failed = false): DotState[] {
  return Array.from({ length: total }, (_, i) => (i < step - 1 ? "done" : i === step - 1 ? (failed ? "fail" : "now") : "off"));
}

export function stepLabel(total: number, step: number, name?: string, failed = false): string {
  if (step > total) return `All ${total} steps done`;
  const at = `Step ${Math.max(1, step)} of ${total}`;
  return `${at}${name ? `: ${name}` : ""}${failed ? ", failed" : ""}`;
}

export function StepDots({ total, step, name, failed = false, size = "md", className, style }: StepDotsProps) {
  const n = Math.min(11, Math.max(1, Math.round(total)));
  return (
    <span role="img" aria-label={stepLabel(n, step, name, failed)} className={`step-dots step-dots--${size}${className ? ` ${className}` : ""}`} style={style}>
      {dotStates(n, step, failed).map((s, i) => (
        <i key={i} className={`step-dots__dot is-${s}`} />
      ))}
    </span>
  );
}

/** "03/05": the slate's step pair, two digits each. */
export const stepPair = (step: number, total: number): string => `${String(Math.min(step, total)).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
