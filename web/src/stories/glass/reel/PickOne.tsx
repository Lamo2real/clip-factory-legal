// The accent pick (CONTRACTS §101 S9) for card sets: ideas, characters, vehicles, a Review's platforms. Pick one
// (a radiogroup) or pick any (a group of checkboxes, for "Upload to"). On a pick the chosen card lifts to the lighter
// grey glass, its glow flashes once (140 ms in, a 400 ms hold, 360 ms out) and a small accent dot stays at its top
// right; in pick one the other cards' covers dim to 0.6 (their words never dim, so they keep AA). One Tab stop; the
// arrow keys move (and in pick one, choose); Space and Enter pick, as every button does. Small pick-one bars keep
// Glide; this is for cards.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../cx.ts";
import { useRoving } from "../../roving.ts";

export interface PickOption<T extends string> {
  value: T;
  /** what it is called, read out ("Ava, the driver") */
  label: string;
  /** the card's inside; mark its picture with className "st-reel-pick__cover" so only that dims */
  children: ReactNode;
  disabled?: boolean;
}

interface Common<T extends string> {
  options: readonly PickOption<T>[];
  /** the group's name, read out ("Pick a character") */
  label: string;
  className?: string;
}
export interface PickOneProps<T extends string> extends Common<T> {
  mode?: "one";
  value: T | null;
  onChange: (value: T) => void;
}
export interface PickAnyProps<T extends string> extends Common<T> {
  mode: "any";
  value: readonly T[];
  onChange: (value: T[]) => void;
}

/** The glow that flashes on a pick: keyed by a count, so every pick plays it once. */
function useFlash() {
  const [flash, setFlash] = useState<{ at: string; n: number } | null>(null);
  return [flash, (at: string) => setFlash((f) => ({ at, n: (f?.n ?? 0) + 1 }))] as const;
}

export function PickOne<T extends string>(props: PickOneProps<T> | PickAnyProps<T>) {
  return props.mode === "any" ? <PickAny {...props} /> : <PickSingle {...props} />;
}

function PickSingle<T extends string>({ options, label, value, onChange, className }: PickOneProps<T>) {
  const [flash, setFlash] = useFlash();
  const choose = (v: T) => {
    if (v === value) return;
    setFlash(v);
    onChange(v);
  };
  const item = useRoving(
    options.map((o) => o.value),
    value,
    choose,
    (i) => !!options[i]?.disabled,
  );
  return (
    <div className={cx("st-reel-pick", value !== null && "st-reel-pick--picked", className)} role="radiogroup" aria-label={label}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            className="st-reel-pick__opt"
            aria-checked={on}
            aria-label={o.label}
            aria-disabled={o.disabled || undefined}
            {...item(i)}
            onClick={() => !o.disabled && choose(o.value)}
          >
            {o.children}
            {on ? <span className="st-reel-pick__dot" aria-hidden="true" /> : null}
            {on && flash?.at === o.value ? <span key={flash.n} className="st-reel-pick__flash" aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}

function PickAny<T extends string>({ options, label, value, onChange, className }: PickAnyProps<T>) {
  const [flash, setFlash] = useFlash();
  const [focus, setFocus] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const usable = options.map((_, i) => i).filter((i) => !options[i]!.disabled);
  const stop = usable.includes(focus) ? focus : (usable[0] ?? 0);
  const toggle = (v: T) => {
    const on = value.includes(v);
    if (!on) setFlash(v);
    onChange(on ? value.filter((x) => x !== v) : [...value, v]);
  };
  const move = (e: KeyboardEvent<HTMLButtonElement>, from: number) => {
    const fwd = e.key === "ArrowRight" || e.key === "ArrowDown";
    const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (!fwd && !back && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (!usable.length) return;
    const at = Math.max(0, usable.indexOf(from));
    const next = e.key === "Home" ? usable[0]! : e.key === "End" ? usable[usable.length - 1]! : usable[(at + (fwd ? 1 : -1) + usable.length) % usable.length]!;
    setFocus(next);
    refs.current[next]?.focus();
  };
  return (
    <div className={cx("st-reel-pick", className)} role="group" aria-label={label}>
      {options.map((o, i) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="checkbox"
            className="st-reel-pick__opt"
            aria-checked={on}
            aria-label={o.label}
            aria-disabled={o.disabled || undefined}
            tabIndex={i === stop ? 0 : -1}
            onFocus={() => setFocus(i)}
            onKeyDown={(e) => move(e, i)}
            onClick={() => !o.disabled && toggle(o.value)}
          >
            {o.children}
            {on ? <span className="st-reel-pick__dot" aria-hidden="true" /> : null}
            {on && flash?.at === o.value ? <span key={flash.n} className="st-reel-pick__flash" aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}
