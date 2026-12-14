// One Tab stop for a pick-one group (a radiogroup or a tab row), and the arrow keys inside it (docs/CONTRACTS.md §83).
// The chosen option (or the first usable one when nothing is chosen) is the group's only Tab stop; Left/Up and
// Right/Down move to the next usable option and choose it, round the ends; Home and End go to the ends. The same
// pattern as Settings' own SetPick (settings/bits.tsx).
import { useRef, type KeyboardEvent } from "react";

export function useRoving<T>(values: readonly T[], value: T | null, onChange: (v: T) => void, isOff: (i: number) => boolean = () => false) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  const usable = values.map((_, i) => i).filter((i) => !isOff(i));
  const current = value === null ? -1 : values.indexOf(value);
  const stop = current >= 0 ? current : (usable[0] ?? 0);
  const onKey = (e: KeyboardEvent<HTMLElement>, from: number) => {
    const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
    const fwd = e.key === "ArrowRight" || e.key === "ArrowDown";
    const home = e.key === "Home";
    const end = e.key === "End";
    if (!back && !fwd && !home && !end) return;
    e.preventDefault();
    if (!usable.length) return;
    const at = Math.max(0, usable.indexOf(from));
    const next = home ? usable[0]! : end ? usable[usable.length - 1]! : usable[(at + (fwd ? 1 : -1) + usable.length) % usable.length]!;
    refs.current[next]?.focus();
    if (next !== current) onChange(values[next]!);
  };
  /** The props for option `i`: its ref, its Tab stop and its keys. */
  const item = (i: number) => ({
    ref: (el: HTMLElement | null) => {
      refs.current[i] = el;
    },
    tabIndex: i === stop ? 0 : -1,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => onKey(e, i),
  });
  return item;
}
