// A round progress ring (leaf green on a faint bone track) with words in the middle: the posting setup's "2 of 5 ready" and
// each platform's progress (docs/CONTRACTS.md §17.1). Its arc draws itself in when the ring appears (from empty to the
// value, slow in and slow out: the line draw-in recipe, pathLength 1) and eases to each new value after that; under
// calm motion it shows the value at once (CSS cuts the transition, and the first frame already holds the value).
import { useEffect, useState, type ReactNode } from "react";
import { calmNow } from "../lib/drawIn.tsx";

/** The pop when the ring fills while it is on screen (`pop`): 1 to 1.04 and back on --ease-pop (styles/pixel.css). */
export const RING_POP_MS = 240;

export function ProgressRing({
  value,
  size = 64,
  stroke = 7,
  label,
  children,
  className = "",
  pop = false,
}: {
  /** 0..1 */
  value: number;
  size?: number;
  stroke?: number;
  /** What the ring means, read out by screen readers ("YouTube: 7 of 12 steps done"). */
  label: string;
  children?: ReactNode;
  className?: string;
  /** Pops once when it fills up while on screen (never on first render, never under calm motion). */
  pop?: boolean;
}) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  // What the arc shows: empty on the first frame, then the value one frame later, so the CSS transition draws it in.
  const [shown, setShown] = useState(() => (calmNow() ? v : 0));
  useEffect(() => {
    if (calmNow()) {
      setShown(v);
      return;
    }
    const frame = requestAnimationFrame(() => setShown(v));
    return () => cancelAnimationFrame(frame);
  }, [v]);
  const full = v >= 1;
  // Filling up while on screen: one pop (a full ring on first render just shows).
  const [wasFull, setWasFull] = useState(full);
  const [popping, setPopping] = useState(false);
  if (wasFull !== full) {
    setWasFull(full);
    if (full && pop && !calmNow()) setPopping(true);
  }
  useEffect(() => {
    if (!popping) return;
    const t = setTimeout(() => setPopping(false), RING_POP_MS);
    return () => clearTimeout(t);
  }, [popping]);
  const r = (size - stroke) / 2;
  // pathLength 1: a dash of 1 is the whole circle and the gap of 2 always hides the rest, so the offset is 1 - value.
  const arc = { pathLength: 1, strokeDasharray: "1 2", strokeDashoffset: 1 - shown };
  return (
    <span
      className={`ring${full ? " is-full" : ""}${popping ? " is-popping" : ""} ${className}`}
      style={{ inlineSize: size, blockSize: size }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      data-full={full || undefined}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        <circle className="ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        {v > 0 ? (
          <circle
            className="ring__case"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke + 3}
            fill="none"
            strokeLinecap="round"
            {...arc}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
        <circle
          className="ring__fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          {...arc}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {children ? <span className="ring__text">{children}</span> : null}
    </span>
  );
}
