// The card for a chart's picked day, one look for the Statistics and Money charts: the date on top, the day's number,
// one row per platform (its mark, name and number) and a last line of the chart's own. It sits beside the picked bar,
// or above the chart where there is no room (tipPlace). It only draws what it is handed: the chart's live line says the
// same in words, so the card is hidden from screen readers.
import type { ReactNode } from "react";
import type { Platform } from "../api/types.ts";
import { PLATFORM_LABEL } from "../lib/format.ts";
import { tipPlace } from "../lib/statsView.ts";
import "../styles/day-card.css";
import { PlatformMark } from "./PlatformMark.tsx";

export interface DayCardRow {
  platform: Platform;
  value: ReactNode;
  /** The mark's colour: the platform's colour in that chart. */
  color?: string;
  /** Nothing that day: the row stays, quieter. */
  quiet?: boolean;
}

interface Props {
  day: string;
  sum: ReactNode;
  rows: readonly DayCardRow[];
  foot?: ReactNode;
  /** Above the chart, show the marks without names, three to a row (for many platforms). */
  compact?: boolean;
  /** The picked bar's middle and width, and the plot's width. */
  x: number;
  barW: number;
  width: number;
}

export function DayCard({ day, sum, rows, foot, compact = false, x, barW, width }: Props) {
  const { side, left } = tipPlace(x, barW, width);
  return (
    <div className="sx-tip" data-side={side} style={{ ["--tip-x" as string]: `${left}px` }} aria-hidden="true">
      <div className="sx-tip__card">
        <span className="sx-tip__day">{day}</span>
        <span className="sx-tip__sum">{sum}</span>
        <span className={`sx-tip__rows${compact ? " is-compact" : ""}`}>
          {rows.map((r) => (
            <span key={r.platform} className={`sx-tip__row${r.quiet ? " is-zero" : ""}`} data-platform={r.platform}>
              <span className="sx-tip__mark" style={{ color: r.color }}>
                <PlatformMark platform={r.platform} size={18} />
              </span>
              <span className="sx-tip__name">{PLATFORM_LABEL[r.platform]}</span>
              <span className="sx-tip__val">{r.value}</span>
            </span>
          ))}
        </span>
        {foot}
      </div>
    </div>
  );
}
