// "Forecast" (Statistics page): one card with a platform picker and that platform's views, followers and likes: now,
// in 30 days and in 90 days. Tapping a row draws its line: history solid, the guess dashed inside a soft band, today's
// and the 90th day's figures on it. The way we guess is folded. Fewer than 14 days of numbers: "not enough yet".
import { useId, useState } from "react";
import type { Platform, StatsForecast, StatsForecastMetric } from "../../api/types.ts";
import { Glide } from "../../components/Glide.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL, PLATFORM_ORDER } from "../../lib/format.ts";
import { fmtCount, forecastGeometry, howWeGuess, metricLabel, shortDay } from "../../lib/statsView.ts";
import { Fold, SectionHead, SERIES } from "./parts.tsx";

const METRICS: readonly StatsForecastMetric[] = ["views", "followers", "likes"];
const W = 1000;
const H = 140;

/** The handout's forecast: every platform's figures on one row each, not only the one picked on screen. */
function PrintForecast({ groups }: { groups: ReturnType<typeof byPlatform> }) {
  const titles = { views: "Total views", followers: "Followers", likes: "Total likes" };
  return (
    <div className="sx-print-only">
      <table className="sx-table sx-fcprint">
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              Platform
            </th>
            {METRICS.map((m) => (
              <th key={m} scope="colgroup" colSpan={3}>
                {titles[m]}
              </th>
            ))}
          </tr>
          <tr>
            {METRICS.flatMap((m) =>
              ["Now", "30 days", "90 days"].map((h) => (
                <th key={`${m}-${h}`} scope="col" className={`is-num${h === "Now" ? " is-group" : ""}`}>
                  {h}
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.platform}>
              <th scope="row">{PLATFORM_LABEL[g.platform]}</th>
              {METRICS.map((m) => {
                const f = g.items.find((x) => x.metric === m);
                return f?.state === "ok" ? (
                  [f.now, f.in30, f.in90].map((v, i) => (
                    <td key={`${m}-${i}`} className={`is-num${i ? "" : " is-group"}`}>
                      {fmtCount(v)}
                    </td>
                  ))
                ) : (
                  <td key={m} colSpan={3} className="is-num is-group">
                    Not enough yet
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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
  const label = metricLabel(f.metric, f.platform);
  // Where today sits across the box: the date and the figure stand there, wherever the history ends.
  const at = g.nowX / W;
  return (
    <figure className="sx-fc__chart" style={{ ["--sx-line" as string]: SERIES[f.platform] }}>
      <p className="sx-fc__what" aria-hidden="true">
        {label}
      </p>
      <div className="sx-fc__plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={H} aria-hidden="true" focusable="false">
          {g.band ? <path className="sx-fc__band" d={g.band} /> : null}
          <line className="sx-fc__now" x1={g.nowX} x2={g.nowX} y1={4} y2={H - 4} />
          {g.history ? <path className="sx-fc__hist" d={g.history} /> : null}
          {g.future ? <path className="sx-fc__future" d={g.future} /> : null}
        </svg>
        <span className={`sx-fc__val is-now${at < 0.2 ? " is-start" : ""}`} style={{ left: `${at * 100}%`, top: g.nowY }} aria-hidden="true">
          {fmtCount(f.now)}
        </span>
        <span className="sx-fc__val is-end" style={{ top: g.endY }} aria-hidden="true">
          {fmtCount(f.in90)}
        </span>
      </div>
      <figcaption className="sr-only">{`${PLATFORM_LABEL[f.platform]} ${label.toLowerCase()}: history solid, guess dashed.`}</figcaption>
      <div className="sx-fc__ticks" aria-hidden="true">
        {at >= 0.2 && f.history[0] ? <span>{shortDay(f.history[0].day)}</span> : null}
        <span className={`sx-fc__today${at < 0.2 ? " is-start" : ""}`} style={{ left: `${at * 100}%` }}>
          Today
        </span>
        <span className="sx-fc__last">{lastFuture ? shortDay(lastFuture.day) : ""}</span>
      </div>
    </figure>
  );
}

export function ForecastCards({ forecast }: { forecast: readonly StatsForecast[] }) {
  const groups = byPlatform(forecast);
  const name = useId();
  const [platformPick, setPlatform] = useState<Platform | null>(null);
  const [metric, setMetric] = useState<StatsForecastMetric>("views");
  // The picked platform, else the first one with a guess to show.
  const group = groups.find((g) => g.platform === platformPick) ?? groups.find((g) => g.items.some((f) => f.state === "ok")) ?? groups[0];
  const shown = group?.items.find((f) => f.metric === metric) ?? group?.items[0];
  return (
    <section className="sx-card glass sx-forecast" aria-labelledby="sx-fc-h" data-help="stats-forecast">
      <SectionHead id="sx-fc-h" title="Forecast" note="A guess, not a promise" />
      {!group || !shown ? (
        <p className="sx-none">Post for two weeks and a forecast appears here.</p>
      ) : (
        <>
          <PrintForecast groups={groups} />
          <div className="segmented sx-platforms" role="radiogroup" aria-label="Platform">
            <Glide active=".segmented__opt.is-on" />
            {groups.map((g) => (
              <label key={g.platform} className={`segmented__opt${g.platform === group.platform ? " is-on" : ""}`}>
                <input type="radio" name={name} checked={g.platform === group.platform} onChange={() => setPlatform(g.platform)} />
                <PlatformMark platform={g.platform} size={20} />
                <span className="sr-only">{PLATFORM_LABEL[g.platform]}</span>
              </label>
            ))}
          </div>
          <h3 className="sx-sub">{PLATFORM_LABEL[group.platform]}</h3>
          <div className="sx-fc__rows" role="group" aria-label={`${PLATFORM_LABEL[group.platform]} forecast`}>
            <div className="sx-fc__grid sx-fc__legend" aria-hidden="true">
              <span />
              <span>Now</span>
              <span>30 days</span>
              <span>90 days</span>
            </div>
            {group.items.map((f) => {
              const label = metricLabel(f.metric, group.platform);
              const ok = f.state === "ok";
              return (
                <button
                  key={f.metric}
                  type="button"
                  className={`sx-fc__grid sx-fc__row${f.metric === shown.metric ? " is-on" : ""}`}
                  aria-pressed={f.metric === shown.metric}
                  aria-label={ok ? `${label}: now ${fmtCount(f.now)}, in 30 days about ${fmtCount(f.in30)}, in 90 days about ${fmtCount(f.in90)}` : `${label}: not enough days yet`}
                  onClick={() => setMetric(f.metric)}
                >
                  <span>{label}</span>
                  {ok ? (
                    <>
                      <span className="sx-fc__v">{fmtCount(f.now)}</span>
                      <span className="sx-fc__v">{fmtCount(f.in30)}</span>
                      <span className="sx-fc__v sx-fc__v--end">{fmtCount(f.in90)}</span>
                    </>
                  ) : (
                    <span className="sx-fc__wait">Not enough yet</span>
                  )}
                </button>
              );
            })}
          </div>
          {shown.state === "ok" ? <ForecastLine f={shown} /> : <div className="sx-fc__chart is-empty" aria-hidden="true" />}
          <Fold q="How we guess">
            <p>{howWeGuess(shown)}</p>
            {shown.state === "ok" && shown.low90 !== null && shown.high90 !== null ? (
              <p>
                In 90 days: {shown.low90 === shown.high90 ? `about ${fmtCount(shown.low90)}` : `${fmtCount(shown.low90)} to ${fmtCount(shown.high90)}`}.
              </p>
            ) : null}
          </Fold>
        </>
      )}
    </section>
  );
}
