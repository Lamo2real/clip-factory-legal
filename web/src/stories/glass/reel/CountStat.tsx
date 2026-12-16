// The count stat (CONTRACTS §101 S4): a mono label, a big figure that counts up the first time it is seen, and one
// change line ("+2.1K vs last week") with its arrow and its words. No sparkline, no icon, no mini bars. Tabular
// figures, so nothing beside it moves while it counts. Readers hear the final value once ("Views: 18,600"); the
// counting figure is hidden from them.
import type { ReactNode } from "react";
import { cx } from "../cx.ts";
import { useReelCount } from "./count.ts";

export interface CountStatProps {
  /** what it counts, 1 to 3 words ("Views") */
  label: string;
  value: number;
  /** how the figure is written (18600 → "18.6K"); the readers' line uses `spoken` */
  format?: (n: number) => string;
  /** the final value as words for readers (defaults to the value with its thousands) */
  spoken?: string;
  /** one change line; `dir` puts its arrow (good up, bad down), always with the words */
  change?: { text: ReactNode; dir?: "up" | "down" };
  /** the stat's own name for "counted once this session" (defaults to the label) */
  id?: string;
  className?: string;
}

const plain = (n: number) => Math.round(n).toLocaleString("en-GB");

export function CountStat({ label, value, format = plain, spoken, change, id, className }: CountStatProps) {
  const [shown, going, ref] = useReelCount<HTMLSpanElement>(value, `stat:${id ?? label}`);
  return (
    <div className={cx("st-reel-stat", className)}>
      <span className="st-reel-stat__label" aria-hidden="true">
        {label}
      </span>
      <span ref={ref} className={cx("st-reel-stat__fig", going && "st-reel-stat__fig--from")} aria-hidden="true">
        {format(shown === value ? value : shown)}
      </span>
      <span className="sr-only">
        {label}: {spoken ?? value.toLocaleString("en-GB")}
      </span>
      {change ? (
        <span className="st-reel-stat__chg">
          {change.dir ? (
            <span className={`st-reel-stat__mark--${change.dir}`} aria-hidden="true">
              {change.dir === "up" ? "▲" : "▼"}
            </span>
          ) : null}
          {change.text}
        </span>
      ) : null}
    </div>
  );
}
