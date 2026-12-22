// "Forecast" (Stats page, section 7): one card per platform with views, followers and likes: now, in 30 days and in
// 90 days. Tapping a row draws its line: history solid, the guess dashed inside a soft band (8 in 10 outcomes). The
// way we guess (method, growth per week, the days used) is folded. Fewer than 14 days of numbers: "not enough yet".
import { useState } from "react";
import type { Platform, StatsForecast, StatsForecastMetric } from "../../api/types.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL, PLATFORM_ORDER } from "../../lib/format.ts";
import { fmtCount, forecastGeometry, growthText, howWeGuess, metricLabel, shortDay } from "../../lib/statsView.ts";
import { Fold, SectionHead, SERIES } from "./parts.tsx";

const METRICS: readonly StatsForecastMetric[] = ["views", "followers", "likes"];
const W = 320;
const H = 96;

/** The forecasts grouped by platform, in the usual order, each with its metrics in a fixed order. */
export function byPlatform(list: readonly StatsForecast[]): { platform: Platform; items: StatsForecast[] }[] {
  return PLATFORM_ORDER.map((platform) => ({
    platform,
    items: METRICS.map((m) => list.find((f) => f.platform === platform && f.metric === m)).filter((f): f is StatsForecast => !!f),
  })).filter((g) => g.items.length > 0);
}

function ForecastLine({ f }: { f: StatsForecast }) {
  const g = forecastGeometry(f, W, H);
  if (!g.history && !g.future) return <div className="sx-fc__chart is-empty" aria-hidden="true" />;
  const lastFuture = f.future.at(-1);
  return (
    <figure className="sx-fc__chart" style={{ ["--sx-line" as string]: SERIES[f.platform] }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={H} aria-hidden="true" focusable="false">
        {g.band ? <path className="sx-fc__band" d={g.band} /> : null}
        <line className="sx-fc__now" x1={g.nowX} x2={g.nowX} y1={4} y2={H - 4} />
        {g.history ? <path className="sx-fc__hist" d={g.history} /> : null}
        {g.future ? <path className="sx-fc__future" d={g.future} /> : null}
      </svg>
      <figcaption className="sx-fc__ticks" aria-hidden="true">
        <span>{f.history[0] ? shortDay(f.history[0].day) : ""}</span>
        <span>Today</span>
        <span>{lastFuture ? shortDay(lastFuture.day) : ""}</span>
      </figcaption>
    </figure>
  );
}

function ForecastCard({ platform, items }: { platform: Platform; items: StatsForecast[] }) {
  const firstOk = items.find((f) => f.state === "ok") ?? items[0]!;
  const [pick, setPick] = useState<StatsForecastMetric>(firstOk.metric);
  const shown = items.find((f) => f.metric === pick) ?? firstOk;
  return (
    <article className="sx-fc glass" aria-labelledby={`sx-fc-${platform}`} data-platform={platform}>
      <header className="sx-fc__head">
        <PlatformMark platform={platform} size={22} />
        <h3 className="sx-fc__name" id={`sx-fc-${platform}`}>
          {PLATFORM_LABEL[platform]}
        </h3>
      </header>
      <div className="sx-fc__rows" role="group" aria-label={`${PLATFORM_LABEL[platform]} forecast`}>
        {items.map((f) => {
          const name = metricLabel(f.metric, platform);
          const ok = f.state === "ok";
          return (
            <button
              key={f.metric}
              type="button"
              className={`sx-fc__row${f.metric === shown.metric ? " is-on" : ""}`}
              aria-pressed={f.metric === shown.metric}
              aria-label={ok ? `${name}: now ${fmtCount(f.now)}, in 30 days about ${fmtCount(f.in30)}, in 90 days about ${fmtCount(f.in90)}` : `${name}: not enough days yet`}
              onClick={() => setPick(f.metric)}
            >
              <span className="sx-fc__metric">{name}</span>
              {ok ? (
                <span className="sx-fc__path" aria-hidden="true">
                  <span className="sx-fc__v">{fmtCount(f.now)}</span>
                  <span className="sx-fc__arrow">→</span>
                  <span className="sx-fc__v">{fmtCount(f.in30)}</span>
                  <span className="sx-fc__arrow">→</span>
                  <span className="sx-fc__v sx-fc__v--end">{fmtCount(f.in90)}</span>
                </span>
              ) : (
                <span className="sx-fc__wait" aria-hidden="true">
                  Not enough yet
                </span>
              )}
            </button>
          );
        })}
        <span className="sx-fc__legend" aria-hidden="true">
          <span>Now</span>
          <span>30 days</span>
          <span>90 days</span>
        </span>
      </div>
      {shown.state === "ok" ? <ForecastLine f={shown} /> : <div className="sx-fc__chart is-empty" aria-hidden="true" />}
      <Fold q="How we guess">
        <p>{howWeGuess(shown)}</p>
        {shown.state === "ok" && shown.low90 !== null && shown.high90 !== null ? (
          <p>
            In 90 days: {fmtCount(shown.low90)} to {fmtCount(shown.high90)}
            {shown.growthPerWeek !== null ? ` (${growthText(shown.growthPerWeek)})` : ""}.
          </p>
        ) : null}
      </Fold>
    </article>
  );
}

export function ForecastCards({ forecast }: { forecast: readonly StatsForecast[] }) {
  const groups = byPlatform(forecast);
  return (
    <section className="sx-forecast" aria-labelledby="sx-fc-h" data-help="stats-forecast">
      <div className="glass sx-forecast__heading">
        <SectionHead id="sx-fc-h" title="Forecast" note="A guess, not a promise" />
      </div>
      {groups.length ? (
        <div className="sx-fc-grid">
          {groups.map((g) => (
            <ForecastCard key={g.platform} platform={g.platform} items={g.items} />
          ))}
        </div>
      ) : (
        <p className="sx-none sx-card glass">Post for two weeks and a forecast appears here.</p>
      )}
    </section>
  );
}
