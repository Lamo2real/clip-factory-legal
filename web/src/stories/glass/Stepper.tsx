// White rounded-square − and + around a value. Never disabled (a tap at the end says no with the deny sound,
// through onLimit, and the value wiggles once: the friendly no); the value is read out when it changes. The signs are drawn (round, chunky strokes), so they are
// the same size and weight in every font.
import { stWiggle } from "../motion.ts";
import { cx } from "./cx.ts";

function Sign({ plus }: { plus: boolean }) {
  return (
    <svg className="st-stepper__sign" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path d={plus ? "M5 12h14M12 5v14" : "M5 12h14"} />
    </svg>
  );
}

export interface StepperProps {
  value: number;
  onChange: (next: number) => void;
  /** what it sets ("Scenes at a time") */
  label: string;
  min?: number;
  max?: number;
  step?: number;
  /** how the value is shown ("3 scenes") */
  format?: (n: number) => string;
  /** a tap past min or max (play the deny sound here) */
  onLimit?: () => void;
  decreaseLabel?: string;
  increaseLabel?: string;
  className?: string;
}

export function Stepper({ value, onChange, label, min = -Infinity, max = Infinity, step = 1, format = String, onLimit, decreaseLabel = "Less", increaseLabel = "More", className }: StepperProps) {
  const go = (dir: -1 | 1, btn: HTMLButtonElement) => {
    const next = value + dir * step;
    if (next < min || next > max) {
      // The friendly no: the value wiggles once (the deny sound is onLimit's).
      stWiggle(btn.parentElement?.querySelector(".st-stepper__value"));
      onLimit?.();
      return;
    }
    onChange(next);
  };
  return (
    <div className={cx("st-stepper", className)} role="group" aria-label={label}>
      <button type="button" className="st-stepper__btn" aria-label={`${decreaseLabel}: ${label}`} aria-disabled={value - step < min ? true : undefined} onClick={(e) => go(-1, e.currentTarget)}>
        <Sign plus={false} />
      </button>
      <output className="st-stepper__value" aria-live="polite">
        {format(value)}
      </output>
      <button type="button" className="st-stepper__btn" aria-label={`${increaseLabel}: ${label}`} aria-disabled={value + step > max ? true : undefined} onClick={(e) => go(1, e.currentTarget)}>
        <Sign plus />
      </button>
    </div>
  );
}
