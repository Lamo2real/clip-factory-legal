// Accent selection (CONTRACTS §100.2) for card sets: pick-one (role="radiogroup", Review's platform pick, Clips
// Funded's ideas, characters and vehicles) and pick-any (role="group" of checkboxes, Review's Upload to, which stays
// pick-any). On a pick the chosen card lifts a glass step and its fixed 18 px glow flashes once on a pseudo-element
// (140 ms in, 400 held, 360 out), then it rests with a vermilion dot at its top right and no glow. In pick-one the
// others dim their cover to 0.6, never their words (bone at 0.6 measured 3.09:1 over a white picture, under AA). In
// pick-any nothing dims. Arrow keys move, Space (or Enter) picks. Calm motion: no flash. Small pick-one bars keep Glide.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { pixelCalm } from "../../lib/pixel.ts";

export interface PickOption {
  value: string;
  /** The words (title, a line); never dimmed. */
  body: ReactNode;
  /** A cover or portrait; dimmed to 0.6 when another card is picked (pick-one only). */
  cover?: ReactNode;
  /** The accessible name when the body is not plain text. */
  label?: string;
  disabled?: boolean;
}

/** --t-tap in, a 400 ms hold, --t-move out. */
export const FLASH_MS = 140 + 400;

type Props =
  | { mode: "one"; value: string | null; onChange: (v: string) => void }
  | { mode: "any"; value: readonly string[]; onChange: (v: string[]) => void };

export function PickOne(props: Props & { label: string; options: readonly PickOption[]; className?: string }) {
  const { label, options, className, mode } = props;
  const chosen = (v: string) => (props.mode === "one" ? props.value === v : props.value.includes(v));
  const firstOn = options.findIndex((o) => chosen(o.value));
  const [focus, setFocus] = useState(firstOn >= 0 ? firstOn : 0);
  const [flash, setFlash] = useState<string | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(t);
  }, [flash]);

  const pick = (o: PickOption) => {
    if (o.disabled) return;
    if (props.mode === "one") {
      if (props.value === o.value) return;
      props.onChange(o.value);
    } else {
      const on = props.value.includes(o.value);
      props.onChange(on ? props.value.filter((v) => v !== o.value) : [...props.value, o.value]);
      if (on) return;
    }
    if (!pixelCalm()) setFlash(o.value);
  };

  const move = (to: number) => {
    const n = options.length;
    const i = ((to % n) + n) % n;
    setFocus(i);
    refs.current[i]?.focus();
  };

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") move(i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(i - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(options.length - 1);
    else if (e.key === " " || e.key === "Enter") pick(options[i]!);
    else return;
    e.preventDefault();
  };

  const anyOn = options.some((o) => chosen(o.value));
  return (
    <div role={mode === "one" ? "radiogroup" : "group"} aria-label={label} className={`pick-one pick-one--${mode}${className ? ` ${className}` : ""}`}>
      {options.map((o, i) => {
        const on = chosen(o.value);
        const dim = mode === "one" && anyOn && !on;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role={mode === "one" ? "radio" : "checkbox"}
            aria-checked={on}
            aria-label={o.label}
            aria-disabled={o.disabled || undefined}
            tabIndex={i === focus ? 0 : -1}
            className={`pick-one__card${on ? " is-on" : ""}${dim ? " is-dim" : ""}${flash === o.value ? " is-flash" : ""}`}
            onClick={() => {
              setFocus(i);
              pick(o);
            }}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.cover ? <span className="pick-one__cover">{o.cover}</span> : null}
            <span className="pick-one__body">{o.body}</span>
            <i className="pick-one__dot" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
