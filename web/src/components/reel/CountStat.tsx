// A count stat (CONTRACTS §100.2): a mono label, the figure (--fs-figure, bone, tabular) and the change in words with
// ▲ or ▼. No sparkline, no icon and no mini bars inside it. The first time it comes into view this session it counts
// up from 0 (750 ms on --ease-count, from bone 0.45 to 1); after that a change rolls (Roll, 750 ms). The moving figure
// is aria-hidden; a hidden line holds the label and the final value, so nothing is announced while it counts. Calm
// motion: the final value at once.
import { useState, type ReactNode } from "react";
import { useCountUp } from "../../lib/countUp.ts";
import { useFirstSight } from "../../lib/seenStat.ts";
import { boxDigits, Roll } from "../Roll.tsx";

export interface CountStatProps {
  label: ReactNode;
  /** The label in plain words for the hidden line ("This month"). */
  spoken: string;
  value: number;
  /** How the figure is written ("$48.20", "1.2K"). One format per screen. */
  format: (n: number) => string;
  /** How a screen reader hears the value ("48 dollars 20"); `format` by default. */
  say?: (n: number) => string;
  /** The change: words, and whether it is good (leaf ▲) or bad (vermilion-light ▼). */
  change?: { text: string; good: boolean };
  /** Counted up once per session per key. Without a key it never counts up. */
  seenKey?: string;
  /** The one hero figure per app (--fs-hero-figure). */
  hero?: boolean;
  className?: string;
}

export function CountStat({ label, spoken, value, format, say, change, seenKey, hero = false, className }: CountStatProps) {
  const { ref, sight } = useFirstSight<HTMLDivElement>(seenKey);
  const target = sight === "waiting" ? 0 : value;
  const shown = useCountUp(target, { ease: "count", from: sight === "rest" ? undefined : 0 });
  const [counted, setCounted] = useState(false);
  // Once the count-up lands, later changes roll (derived from this render, React's own pattern).
  if (!counted && sight === "play" && shown === value) setCounted(true);
  const settled = sight === "rest" || counted;
  return (
    <div ref={ref} className={`count-stat${hero ? " count-stat--hero" : ""}${className ? ` ${className}` : ""}`} data-sight={settled ? "rest" : sight}>
      <span className="count-stat__label" aria-hidden="true">
        {label}
      </span>
      <span className="count-stat__fig" aria-hidden="true">
        {settled ? <Roll n={value} text={format(value)} /> : <span className="roll">{boxDigits(format(shown))}</span>}
      </span>
      <span className="sr-only">{`${spoken}: ${(say ?? format)(value)}`}</span>
      {change ? (
        <span className={`count-stat__change ${change.good ? "is-good" : "is-bad"}`}>
          <span aria-hidden="true">{change.good ? "▲" : "▼"}</span> {change.text}
        </span>
      ) : null}
    </div>
  );
}
