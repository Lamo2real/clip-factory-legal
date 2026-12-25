// The money dashboard's chart (docs/CONTRACTS.md §27.4, in the beat-bar look of §100.7): reported money per day (or
// per week for a year), drawn by hand in SVG. No gridlines, axis lines or borders: one soft baseline, the highest
// value on top ("Top day") and at most three mono dates underneath. Bars stand on the baseline: only their top
// corners are rounded. One app's money is one neutral series with the latest day (today) in vermilion, the screen's
// one chart; two apps' money stays stacked in their own two tones with a legend. A tap, a pointer or the arrow keys
// show one bar's card (components/DayCard.tsx, as on Statistics): the day, the amount, a row for each app that shares
// money and whose estimate it is, said in words in a polite live line. An app with no number for that day says "No
// data", never a made-up $0. "Show as a list" lists every value with the same parts.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MoneyChartPoint, MoneyCurrencySummary, MoneySummary, Platform } from "../../api/types.ts";
import { DayCard } from "../../components/DayCard.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { useMedia } from "../../lib/hooks.ts";
import { formatMoney } from "../../lib/money.ts";
import { appsWithMoney, barHeights, barLayout, nearestBar, plainDay, plainShort, stackShares, topRoundedBar } from "../../lib/moneyDash.ts";
import { stepPick } from "../../lib/statsView.ts";

const TOP_PAD = 6;
const FILL: Partial<Record<Platform, string>> = { youtube: "var(--dash-yt)", facebook: "var(--dash-fb)" };
/** One series (§100.7): neutral bars, and the latest day, the beat, in the accent. */
export const BAR_OFF = "var(--bar-off)";
export const BAR_BEAT = "var(--vermilion)";

/** At most three dates under the chart: the first, the middle and the last (§100.2 P10). */
export function chartTicks(points: readonly MoneyChartPoint[]): string[] {
  if (!points.length) return [];
  const first = plainShort(points[0]!.start);
  const last = plainShort(points.at(-1)!.end);
  if (points.length < 3) return first === last ? [first] : [first, last];
  const mid = points[Math.floor((points.length - 1) / 2)]!;
  return [first, plainShort(mid.start === mid.end ? mid.end : mid.start), last];
}

function pointLabel(p: MoneyChartPoint, bucket: "day" | "week"): string {
  if (bucket === "day") return plainDay(p.end);
  return p.start === p.end ? plainDay(p.end) : `${plainShort(p.start)} – ${plainShort(p.end)}`;
}

/** Each app's part of one bar ("YouTube $8.00, Facebook $4.40"), for a chart with more than one app's money. */
export function splitText(p: MoneyChartPoint, apps: readonly Platform[], currency: string): string {
  return apps.map((a) => `${PLATFORM_LABEL[a]} ${formatMoney(p.byPlatform[a] ?? 0, currency)}`).join(", ");
}

export function MoneyChart({ summary, entry }: { summary: MoneySummary; entry: MoneyCurrencySummary }) {
  const { chart, currency, tag } = entry;
  // §100.7: 96 tall on a phone, 160 from 768 (the beat bars' heights).
  const mid = useMedia("(min-width: 768px)");
  const height = mid ? 160 : 96;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const [list, setList] = useState(false);
  const listId = useId();
  const points = chart.points;
  const stacked = appsWithMoney(entry.platforms, points);
  const split = stacked.length >= 2;
  const lastAt = points.length - 1;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new picture starts with no bar picked.
  useEffect(() => setAt(null), [chart.period, currency, summary.through]);

  const plotH = height - TOP_PAD;
  // Thin marks (§100.7): the beat bars' gaps, 4 on a phone and up to 10 wider (never more than 40 % of a slot).
  const bars = barLayout(points.length, width, mid ? 10 : 4);
  const totals = barHeights(
    points.map((p) => p.amountMicros),
    plotH,
  );
  const top = points.reduce<MoneyChartPoint | null>((best, p) => (!best || p.amountMicros > best.amountMicros ? p : best), null);
  const unit = chart.bucket === "week" ? "week" : "day";
  const label = top
    ? `Money per ${unit}, ${chart.period === 365 ? "the last year" : `${chart.period} days`} up to ${plainDay(chart.to)}. Highest: ${formatMoney(top.amountMicros, currency)} on ${pointLabel(top, chart.bucket)}. ${tag}.`
    : `No money days to show yet. ${tag}.`;
  const picked = at !== null ? points[at] : null;
  // The apps with a number for the picked day (one whose history starts later has none).
  const known = picked ? entry.platforms.filter((p) => picked.byPlatform[p] !== undefined) : [];
  const tip = picked
    ? `${pointLabel(picked, chart.bucket)} · ${formatMoney(picked.amountMicros, currency)}${split ? ` · ${splitText(picked, stacked.filter((p) => known.includes(p)), currency)}` : ""} · ${tag}`
    : "";
  const pb = at !== null ? bars[at] : undefined;
  const tipX = pb ? pb.x + pb.w / 2 : 0;

  function pick(clientX: number) {
    const el = box.current;
    if (!el || !points.length) return;
    const r = el.getBoundingClientRect();
    setAt(nearestBar(clientX - r.left, points.length, r.width));
  }

  return (
    <div className="dash-chart">
      {top ? (
        <p className="dash-chart__max">
          <span className="dash-chart__max-label">Top {unit}</span> <span className="dash-chart__max-num">{formatMoney(top.amountMicros, currency)}</span>
        </p>
      ) : null}
      <div
        ref={box}
        className="dash-chart__plot"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={`${label} Use the left and right arrow keys to read each ${unit}.`}
        aria-describedby={list ? listId : undefined}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setAt(null);
        }}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const next = stepPick(e.key, at, points.length);
          if (next === null) return;
          e.preventDefault();
          setAt(next);
        }}
      >
        <svg width="100%" height={height} viewBox={`0 0 ${Math.max(1, width)} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <rect className="dash-chart__base" x={0} y={height - 1} width={Math.max(1, width)} height={1} />
          {width > 0
            ? points.map((p, i) => {
                const b = bars[i]!;
                const h = totals[i]!;
                const r = Math.min(3, b.w / 2);
                if (!split) {
                  return h > 0 ? (
                    <path
                      key={p.start}
                      className={`dash-bar${at === i ? " is-on" : ""}${p.partial ? " is-partial" : ""}${i === lastAt ? " is-beat" : ""}`}
                      d={topRoundedBar(b.x, height - h, b.w, h, r)}
                      style={{ fill: i === lastAt ? BAR_BEAT : BAR_OFF, ["--i" as string]: i }}
                    />
                  ) : null;
                }
                // Stacked by app: each app's share of this bar's height, bottom up, in STATS order.
                const shares = stackShares(
                  stacked.map((s) => p.byPlatform[s] ?? 0),
                  h,
                );
                // Only the highest piece that is really there gets the round top; the rest are square.
                const last = shares.reduce((top, sh, k) => (sh > 0 ? k : top), -1);
                let y = height;
                return (
                  <g key={p.start} className={`dash-bar-stack${at === i ? " is-on" : ""}${p.partial ? " is-partial" : ""}`} style={{ ["--i" as string]: i }}>
                    {stacked.map((s, k) => {
                      const sh = shares[k]!;
                      y -= sh;
                      return sh > 0 ? <path key={s} className="dash-bar" d={topRoundedBar(b.x, y, b.w, sh, k === last ? r : 0)} style={{ fill: FILL[s] }} /> : null;
                    })}
                  </g>
                );
              })
            : null}
        </svg>
        {picked ? (
          <DayCard
            day={pointLabel(picked, chart.bucket)}
            sum={<span className="sx-tip__num">{formatMoney(picked.amountMicros, currency)}</span>}
            rows={entry.platforms.map((p) => {
              const n = picked.byPlatform[p];
              return {
                platform: p,
                value: n === undefined ? <span className="sx-tip__note">No data</span> : formatMoney(n, currency),
                color: split ? FILL[p] : undefined,
                quiet: !n,
              };
            })}
            foot={<span className="sx-tip__note">{tag}</span>}
            x={tipX}
            barW={pb?.w ?? 0}
            width={width}
          />
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {tip}
      </p>
      <div className="dash-chart__under">
        <span className="dash-chart__ticks" aria-hidden="true">
          {chartTicks(points).map((t, i) => (
            <span key={`${i}-${t}`}>{t}</span>
          ))}
        </span>
        {split ? (
          <span className="dash-legend" role="group" aria-label="Colours">
            {stacked.map((s) => (
              <span key={s} className="dash-legend__item">
                <span className="dash-legend__swatch" style={{ background: FILL[s] }} aria-hidden="true" />
                <PlatformMark platform={s} size={16} title={PLATFORM_LABEL[s]} />
              </span>
            ))}
          </span>
        ) : null}
      </div>
      <button type="button" className="text-link dash-chart__list-toggle" aria-expanded={list} aria-controls={listId} onClick={() => setList((l) => !l)}>
        {list ? "Hide the list" : "Show as a list"}
      </button>
      <ul className="dash-chart__list" id={listId} hidden={!list} aria-label={`Money per ${unit}`}>
        {[...points].reverse().map((p) => (
          <li key={p.start}>
            <span>{pointLabel(p, chart.bucket)}</span>
            <strong>{formatMoney(p.amountMicros, currency)}</strong>
            {split && p.amountMicros > 0 ? <span className="dash-chart__split">{splitText(p, stacked, currency)}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
