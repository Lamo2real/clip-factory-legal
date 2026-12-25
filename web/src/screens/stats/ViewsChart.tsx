// "Views per day" (Stats page, section 3): hand-drawn SVG. Bars stack each platform's views for the day (its own
// colour, the real mark in the legend); a thin ink line is the running total on its own right axis. At most three
// ticks on each axis and under the chart, no gridlines. A pointer, a tap or Left / Right / Home / End picks a day and
// shows that day's card (date, views, one row per platform with its mark, the total so far) beside the bar, or above the
// chart on a phone; a polite live line says the same in words. A hidden table gives screen readers every day. The bars grow in
// the first time the chart comes into view (none under calm motion).
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Platform, StatsDay } from "../../api/types.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL, PLATFORM_ORDER } from "../../lib/format.ts";
import { useMedia } from "../../lib/hooks.ts";
import { full } from "../../lib/metrics.ts";
import { prefersReducedMotion } from "../../lib/prefs.ts";
import {
  axisTicks,
  cumulativePoints,
  dayTicks,
  fmtCount,
  linePath,
  longDay,
  nearestIndex,
  niceMax,
  platformsWithViews,
  stackedBars,
  stepPick,
  tipPlace,
  topRounded,
} from "../../lib/statsView.ts";
import { SERIES } from "./parts.tsx";

const TOP_PAD = 8;

/** True once the element has been on screen (at once where there is no IntersectionObserver, or under calm motion). */
function useDrawnIn<T extends Element>(): [RefObject<T | null>, boolean, boolean] {
  const ref = useRef<T>(null);
  const calm = prefersReducedMotion();
  const [seen, setSeen] = useState(() => calm || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen, calm];
}

export function dayTip(d: StatsDay, platforms: readonly Platform[]): string {
  const parts = platforms.filter((p) => (d.byPlatform[p] ?? 0) > 0).map((p) => `${PLATFORM_LABEL[p]} ${fmtCount(d.byPlatform[p] ?? 0)}`);
  return `${longDay(d.day)} · ${fmtCount(d.total)} views${parts.length > 1 ? ` (${parts.join(", ")})` : ""} · ${fmtCount(d.cumulative)} in total`;
}

/** The picked day's card. Every platform keeps its row, also at 0, so the card never changes size between days. */
function DayCard({ day, platforms, x, barW, width }: { day: StatsDay; platforms: readonly Platform[]; x: number; barW: number; width: number }) {
  const { side, left } = tipPlace(x, barW, width);
  return (
    <div className="sx-tip" data-side={side} style={{ ["--tip-x" as string]: `${left}px` }} aria-hidden="true">
      <div className="sx-tip__card">
        <span className="sx-tip__day">{longDay(day.day)}</span>
        <span className="sx-tip__sum">
          <span className="sx-tip__num">{fmtCount(day.total)}</span> {day.total === 1 ? "view" : "views"}
        </span>
        <span className="sx-tip__rows">
          {platforms.map((p) => {
            const n = day.byPlatform[p] ?? 0;
            return (
              <span key={p} className={`sx-tip__row${n > 0 ? "" : " is-zero"}`}>
                <span className="sx-tip__mark" style={{ color: SERIES[p] }}>
                  <PlatformMark platform={p} size={18} />
                </span>
                <span className="sx-tip__name">{PLATFORM_LABEL[p]}</span>
                <span className="sx-tip__val">{fmtCount(n)}</span>
              </span>
            );
          })}
        </span>
        <span className="sx-tip__row sx-tip__row--total">
          <span className="sx-tip__mark">
            <span className="sx-legend__line" />
          </span>
          <span className="sx-tip__name">Total so far</span>
          <span className="sx-tip__val">{fmtCount(day.cumulative)}</span>
        </span>
      </div>
    </div>
  );
}

export function ViewsChart({ daily, printing = false }: { daily: readonly StatsDay[]; printing?: boolean }) {
  const mid = useMedia("(min-width: 768px)");
  // Lower on paper, so this card and Cost and value share one landscape page.
  const height = printing ? 160 : mid ? 220 : 160;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [drawRef, drawn, calm] = useDrawnIn<HTMLDivElement>();
  // Every platform that gained views in these days, also one with no new post in them.
  const shown = platformsWithViews(PLATFORM_ORDER, daily);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new window starts with no day picked.
  const first = daily[0]?.day;
  useEffect(() => setAt(null), [first, daily.length]);

  const plotH = height - TOP_PAD;
  const barMax = niceMax(Math.max(0, ...daily.map((d) => d.total)));
  const cumMax = niceMax(Math.max(0, ...daily.map((d) => d.cumulative)));
  const bars = stackedBars(daily, shown, Math.max(0, width), plotH, mid ? 6 : 3, barMax);
  const line = cumulativePoints(daily, bars, plotH, cumMax).map((p) => ({ x: p.x, y: p.y + TOP_PAD }));
  const leftTicks = axisTicks(barMax);
  const rightTicks = axisTicks(cumMax);
  const picked = at !== null ? daily[at] : null;
  const tip = picked ? dayTip(picked, shown) : "";
  const pb = at !== null ? bars[at] : undefined;
  const tipX = pb ? pb.x + pb.w / 2 : 0;
  const total = daily.at(-1)?.cumulative ?? 0;
  const label = `Views per day for the last ${daily.length} days, ${fmtCount(total)} in total. Use the left and right arrow keys to read each day.`;

  function pick(clientX: number) {
    const el = box.current;
    if (!el || !daily.length) return;
    const r = el.getBoundingClientRect();
    setAt(nearestIndex(clientX - r.left, daily.length, r.width));
  }

  return (
    <div ref={drawRef} className={`sx-chart${drawn ? " is-in" : ""}${calm ? " is-calm" : ""}`}>
      {cumMax > 0 ? (
        <div className="sx-chart__caps" aria-hidden="true">
          {/* A phone has no side axes: each caption then says its axis's top value. */}
          <span>
            Per day<span className="sx-chart__max"> {fmtCount(barMax)}</span>
          </span>
          <span>
            Total<span className="sx-chart__max"> {fmtCount(cumMax)}</span>
          </span>
        </div>
      ) : null}
      <div className="sx-chart__frame">
        <span className="sx-chart__axis sx-chart__axis--left" aria-hidden="true" style={{ height }}>
          {leftTicks
            .slice()
            .reverse()
            .map((t) => (
              <span key={t}>{fmtCount(t)}</span>
            ))}
        </span>
        <div
          ref={box}
          className="sx-chart__plot"
          style={{ height }}
          tabIndex={0}
          role="group"
          aria-roledescription="chart"
          aria-label={label}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setAt(null);
          }}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const next = stepPick(e.key, at, daily.length);
            if (next === null) return;
            e.preventDefault();
            setAt(next);
          }}
        >
          <svg width="100%" height={height} viewBox={`0 0 ${Math.max(1, width)} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect className="sx-chart__base" x={0} y={height - 1} width={Math.max(1, width)} height={1} />
            {width > 0
              ? bars.map((b, i) => (
                  <g key={daily[i]!.day} className={`sx-bar${at === i ? " is-on" : ""}${at !== null && at !== i ? " is-dim" : ""}`} style={{ ["--i" as string]: i }}>
                    {b.segments.map((s) => (
                      <path key={s.platform} d={topRounded(b.x, s.y + TOP_PAD, b.w, s.h, s.top ? Math.min(4, b.w / 2) : 0)} style={{ fill: SERIES[s.platform] }} />
                    ))}
                  </g>
                ))
              : null}
            {width > 0 && cumMax > 0 ? <path className="sx-chart__line" d={linePath(line)} pathLength={1} /> : null}
            {width > 0 && pb ? <circle className="sx-chart__dot" cx={line[at!]!.x} cy={line[at!]!.y} r={4} /> : null}
          </svg>
          {picked ? <DayCard day={picked} platforms={shown} x={tipX} barW={pb?.w ?? 0} width={width} /> : null}
        </div>
        <span className="sx-chart__axis sx-chart__axis--right" aria-hidden="true" style={{ height }}>
          {rightTicks
            .slice()
            .reverse()
            .map((t) => (
              <span key={t}>{fmtCount(t)}</span>
            ))}
        </span>
        {/* Exactly the plot's width, so each date sits under its own bar. */}
        <span className="sx-chart__ticks" aria-hidden="true">
          {dayTicks(daily.map((d) => d.day)).map((t, i) => (
            <span key={`${i}-${t}`}>{t}</span>
          ))}
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {tip}
      </p>
      <span className="sx-legend" role="group" aria-label="Colours">
        {shown.map((p) => (
          <span key={p} className="sx-legend__item">
            <span className="sx-legend__swatch" style={{ background: SERIES[p] }} aria-hidden="true" />
            <PlatformMark platform={p} size={16} title={PLATFORM_LABEL[p]} />
            <span className="sx-legend__name" aria-hidden="true">
              {PLATFORM_LABEL[p]}
            </span>
          </span>
        ))}
        {cumMax > 0 ? (
          <span className="sx-legend__item">
            <span className="sx-legend__line" aria-hidden="true" />
            <span className="sx-legend__text">
              Total<span className="sx-legend__side"> (right side)</span>
            </span>
          </span>
        ) : null}
      </span>
      <div className="sr-only">
        <table>
          <caption>Views per day</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              {shown.map((p) => (
                <th key={p} scope="col">
                  {PLATFORM_LABEL[p]}
                </th>
              ))}
              <th scope="col">Views</th>
              <th scope="col">Total so far</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.day}>
                <th scope="row">{longDay(d.day)}</th>
                {shown.map((p) => (
                  <td key={p}>{full(d.byPlatform[p] ?? 0)}</td>
                ))}
                <td>{full(d.total)}</td>
                <td>{full(d.cumulative)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
