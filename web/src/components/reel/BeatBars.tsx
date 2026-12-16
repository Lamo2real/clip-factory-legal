// Beat bars (CONTRACTS §100.2): one real series along a video or a month: the moment scores (Jobs, Review) or the
// money per day (Money). Neutral bars, the beats (the cut moments, or today) vermilion. A baseline, at most 3 mono
// ticks, no gridlines. Then the caption ("• 6 moments found") and the timeline with a ring under each cut; a ring is
// a moment marker drawn as an SVG stroke on the line (the edge scan reads nothing inside an svg). Hover or tap
// a bar for its tip; tap a ring to open that clip. role="img" with a summary, and a hidden table of the beats.
// The first time it is seen this session: the wave (30 ms apart), the caption 140 ms after, then the line draws in
// 600 ms. Calm motion: all of it at once.
import { useState, type CSSProperties, type PointerEvent } from "react";
import { useFirstSight } from "../../lib/seenStat.ts";

export interface Beat {
  /** The bar's height, 0 or more (the series' own unit). */
  value: number;
  /** A beat: a cut moment, or today. */
  beat?: boolean;
  /** The tip ("0:41:05 · score 9"). */
  tip: string;
}

export interface BeatBarsProps {
  bars: readonly Beat[];
  /** What the chart shows, for its label ("Moments along the video, 6 cut"). */
  summary: string;
  /** At most 3 ticks under the baseline ("0:00", "1:06:30", "2:13:05"). */
  ticks?: readonly string[];
  caption?: string;
  /** The hidden table's two column names ("Time", "Score"), and each beat's row. */
  table: { head: readonly [string, string]; rows: readonly (readonly [string, string])[] };
  /** Draw the timeline with a ring under each beat; tapping a ring opens it. */
  onOpen?: (index: number) => void;
  /** Each ring's name for a screen reader ("Open the clip at 0:41:05"). */
  ringLabel?: (index: number) => string;
  seenKey?: string;
  className?: string;
}

export const MAX_TICKS = 3;

export function BeatBars({ bars, summary, ticks = [], caption, table, onOpen, ringLabel, seenKey, className }: BeatBarsProps) {
  const { ref, sight } = useFirstSight<HTMLDivElement>(seenKey);
  const [tip, setTip] = useState<number | null>(null);
  const top = Math.max(1, ...bars.map((b) => b.value));
  const n = bars.length;
  const beats = bars.map((b, i) => (b.beat ? i : -1)).filter((i) => i >= 0);
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setTip(n ? Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - box.left) / box.width) * n))) : null);
  };
  const x = (i: number) => `${((i + 0.5) / Math.max(1, n)) * 100}%`;
  return (
    <figure ref={ref} className={`beat-bars${className ? ` ${className}` : ""}`} data-sight={sight} data-edge-ok="chart" style={{ "--n": n } as CSSProperties}>
      <div className="beat-bars__plot" role="img" aria-label={summary} onPointerMove={at} onPointerDown={at} onPointerLeave={() => setTip(null)}>
        {bars.map((b, i) => (
          <i key={i} className={`beat-bars__bar${b.beat ? " is-beat" : ""}${tip === i ? " is-tip" : ""}`} style={{ "--h": b.value / top, "--i": i } as CSSProperties} />
        ))}
        {tip !== null && bars[tip] ? (
          <span className="beat-bars__tip" style={{ left: x(tip) }} aria-hidden="true">
            {bars[tip]!.tip}
          </span>
        ) : null}
      </div>
      {ticks.length ? (
        <div className="beat-bars__ticks" aria-hidden="true">
          {ticks.slice(0, MAX_TICKS).map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      ) : null}
      {caption ? (
        <figcaption className="beat-bars__caption">
          <span aria-hidden="true">• </span>
          {caption}
        </figcaption>
      ) : null}
      {onOpen ? (
        <div className="beat-bars__line">
          <i className="beat-bars__rule" aria-hidden="true" />
          {beats.map((i) => (
            <button key={i} type="button" className="beat-bars__ring" style={{ left: x(i) }} aria-label={ringLabel ? ringLabel(i) : bars[i]!.tip} onClick={() => onOpen(i)}>
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <circle cx="6" cy="6" r="5" />
              </svg>
            </button>
          ))}
        </div>
      ) : null}
      <table className="sr-only">
        <thead>
          <tr>
            <th scope="col">{table.head[0]}</th>
            <th scope="col">{table.head[1]}</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map(([a, b], i) => (
            <tr key={i}>
              <td>{a}</td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
