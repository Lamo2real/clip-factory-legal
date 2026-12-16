// A tiny views-over-time line for one platform stack (docs/CONTRACTS.md §16.8). Hidden with fewer than two points.
import { useRef } from "react";
import type { SeriesPoint } from "../api/types.ts";
import { DRAW_TOKENS, useDrawIn } from "../lib/drawIn.tsx";
import { compact } from "../lib/metrics.ts";

export const SPARK_W = 120;
export const SPARK_H = 32;

/** Polyline points for the series, scaled by time (x) and views from 0 (y) into a w × h box with 2 px padding. */
export function sparkPoints(series: SeriesPoint[], w = SPARK_W, h = SPARK_H): string {
  if (series.length < 2) return "";
  const t = series.map((p) => Date.parse(p.at));
  const t0 = Math.min(...t);
  const t1 = Math.max(...t);
  // The views axis starts at 0 (a line from 900 to 1,000 views is not a climb from nothing): only the top scales.
  const v = series.map((p) => p.views);
  const v0 = 0;
  const v1 = Math.max(0, ...v);
  const pad = 2;
  const x = (ms: number, i: number) => (t1 > t0 ? (ms - t0) / (t1 - t0) : i / (series.length - 1)) * (w - pad * 2) + pad;
  const y = (n: number) => (v1 > v0 ? h - pad - ((Math.max(0, n) - v0) / (v1 - v0)) * (h - pad * 2) : h - pad);
  return series.map((p, i) => `${Math.round(x(t[i]!, i) * 10) / 10},${Math.round(y(p.views) * 10) / 10}`).join(" ");
}

export function Sparkline({ series, best = false }: { series: SeriesPoint[] | undefined; best?: boolean }) {
  // The line draws itself in once, after its card has lifted (the clip page sets --draw-delay); calm motion: just there.
  const ref = useRef<SVGSVGElement>(null);
  useDrawIn(ref, { duration: DRAW_TOKENS["--dur-draw-long"] });
  if (!series || series.length < 2) return null;
  const first = series[0]!.views;
  const last = series.at(-1)!.views;
  const pts = sparkPoints(series);
  return (
    <svg
      ref={ref}
      className={`spark${best ? " is-best" : ""}`}
      width={SPARK_W}
      height={SPARK_H}
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Views went from ${compact(first)} to ${compact(last)}`}
    >
      {/* No non-scaling-stroke: it would break the draw-in's pathLength dash. The box is 120 x 32 at scale 1 (narrower
          only in a very tight stack, where the stroke thins a hair). */}
      <polyline className="spark__line" points={pts} fill="none" />
    </svg>
  );
}
