// The numbers that matter first (Statistics page): the hero (views, how they changed, one sentence and the running
// total), three big figures (views per clip, cost per 1,000 views, finish rate) and one quiet strip with five more.
// A rate says which platforms fed it with their small marks, and "No data" when none reports it: never a guess.
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Platform, StatsView } from "../../api/types.ts";
import { CountStat } from "../../components/reel/CountStat.tsx";
import { Button } from "../../components/ui.tsx";
import { finishShare, fmtAgainst, fmtCount, fmtPerClip, fmtRate, fmtUsd, heroClauses, totalShape, viewsChange } from "../../lib/statsView.ts";
import { Coverage, openPrices } from "./parts.tsx";

interface Tile {
  key: string;
  label: string;
  /** One short line: what the number means. */
  hint: ReactNode;
  value: number | null;
  format: (n: number) => string;
  coverage?: readonly Platform[];
}

/** One figure: it counts up once, the first time it is seen (never while the page is being printed). */
function Figure({ tile, days, printing, size }: { tile: Tile; days: number; printing: boolean; size: "big" | "small" }) {
  return (
    <div className={`sx-kpi sx-kpi--${size}`} data-kpi={tile.key}>
      {tile.value === null ? (
        <div className="sx-kpi__empty">
          <span className="count-stat__label">{tile.label}</span>
          <span className="sx-kpi__none">No data</span>
        </div>
      ) : (
        <CountStat key={printing ? "print" : "screen"} label={tile.label} spoken={tile.label} value={tile.value} format={tile.format} seenKey={printing ? undefined : `stats-${tile.key}-${days}`} />
      )}
      <div className="sx-kpi__foot">
        <span className="sx-kpi__hint">{tile.hint}</span>
        {tile.coverage?.length && tile.value !== null ? <Coverage platforms={tile.coverage} /> : null}
      </div>
    </div>
  );
}

/** The running total, edge to edge along the bottom of the hero. */
function TotalLine({ daily }: { daily: StatsView["daily"] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el?.clientWidth) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => el.clientWidth && setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shape = totalShape(daily, width, 100);
  return (
    <div ref={box} className="sx-hero__line" aria-hidden="true">
      <svg viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" width="100%" height="100%" focusable="false">
        <path className="sx-hero__area" d={shape.area} />
        <path className="sx-hero__stroke" d={shape.line} />
      </svg>
    </div>
  );
}

export function Hero({ view, printing }: { view: StatsView; printing: boolean }) {
  const change = viewsChange(view.reach.totalViews, view.reach.previousViews, view.days);
  return (
    <section className="sx-hero glass glass--lead" aria-label="Views" data-help="stats-kpis" data-kpi="views">
      <div className="sx-hero__text">
        <CountStat
          key={printing ? "print" : "screen"}
          className="sx-hero__stat"
          label="Views"
          spoken="Views"
          value={view.reach.totalViews}
          format={fmtCount}
          seenKey={printing ? undefined : `stats-views-${view.days}`}
        />
        {change ? <p className={`sx-change is-${change.tone}`}>{change.text}</p> : null}
        <p className="sx-hero__say">
          {heroClauses(view).map((c) => (
            <Fragment key={c}>
              <span className="sx-nowrap">{c}</span>{" "}
            </Fragment>
          ))}
        </p>
      </div>
      <TotalLine daily={view.daily} />
    </section>
  );
}

export function BigNumbers({ view, printing }: { view: StatsView; printing: boolean }) {
  const { reach, efficiency: eff, days } = view;
  const finishTarget = (view.journey.find((s) => s.key === "perform")?.target ?? 35) / 100;
  const tiles: Tile[] = [
    { key: "per-clip", label: "Views per clip", hint: "Per posted clip", value: reach.viewsPerClip, format: fmtPerClip },
    {
      key: "cost",
      label: "Cost per 1,000 views",
      hint:
        eff.paidPer1000Usd !== null ? (
          `Ads cost ${fmtUsd(eff.paidPer1000Usd)}`
        ) : (
          <Button size="sm" variant="glass" className="sx-setprice" onClick={openPrices}>
            Set ads price
          </Button>
        ),
      value: eff.costPer1000Usd,
      format: fmtUsd,
    },
    { key: "finish", label: "Finish rate", hint: "Watched to the end", value: finishShare(view), format: (n) => fmtAgainst(n, finishTarget, "higher"), coverage: reach.completionRate?.coverage },
  ];
  return (
    <section className="sx-big" aria-label="Key numbers">
      {tiles.map((t) => (
        <div key={t.key} className={`sx-big__card sx-big__card--${t.key} glass`}>
          <Figure tile={t} days={days} printing={printing} size="big" />
        </div>
      ))}
    </section>
  );
}

export function SmallNumbers({ view, printing }: { view: StatsView; printing: boolean }) {
  const { reach, days } = view;
  const tiles: Tile[] = [
    { key: "hook", label: "Hook rate", hint: "Still watching at 3 s", value: reach.hookRate?.value ?? null, format: fmtRate, coverage: reach.hookRate?.coverage },
    { key: "engage", label: "Engagement", hint: "Likes, comments, shares", value: reach.engagementRate?.value ?? null, format: fmtRate, coverage: reach.engagementRate?.coverage },
    { key: "share", label: "Share rate", hint: "Sent to a friend", value: reach.shareRate?.value ?? null, format: fmtRate, coverage: reach.shareRate?.coverage },
    { key: "followers", label: "Followers gained", hint: "New this period", value: reach.followersGained, format: fmtCount },
    { key: "links", label: "Link clicks", hint: "Per view", value: reach.linkClickRate?.value ?? null, format: fmtRate, coverage: reach.linkClickRate?.coverage },
  ];
  return (
    <section className="sx-strip glass" aria-label="More numbers">
      {tiles.map((t) => (
        <Figure key={t.key} tile={t} days={days} printing={printing} size="small" />
      ))}
    </section>
  );
}
