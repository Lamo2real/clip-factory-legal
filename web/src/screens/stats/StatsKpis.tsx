// The eight KPI tiles (Stats page, section 2). Each figure rolls (CountStat). A rate says which platforms fed it with
// their small marks, and "No data" when no platform reports it: never a guess (TikTok gives no watch data).
import type { Platform, StatsRate, StatsReach } from "../../api/types.ts";
import { CountStat } from "../../components/reel/CountStat.tsx";
import { fmtCount, fmtRate } from "../../lib/statsView.ts";
import { Coverage } from "./parts.tsx";

interface Tile {
  key: string;
  label: string;
  /** One short line under the label: what the number means. */
  hint: string;
  value: number | null;
  format: (n: number) => string;
  coverage?: readonly Platform[];
  hero?: boolean;
}

const rateFmt = (n: number) => fmtRate(n);
const rate = (r: StatsRate | null) => (r ? r.value : null);

export function kpiTiles(reach: StatsReach): Tile[] {
  return [
    { key: "views", label: "Views", hint: `From ${reach.clipsPosted.toLocaleString("en")} ${reach.clipsPosted === 1 ? "clip" : "clips"}`, value: reach.totalViews, format: fmtCount, hero: true },
    { key: "per-clip", label: "Views per clip", hint: "Average", value: reach.viewsPerClip, format: fmtCount },
    { key: "hook", label: "Hook rate", hint: "Still watching at 3 s", value: rate(reach.hookRate), format: rateFmt, coverage: reach.hookRate?.coverage ?? [] },
    { key: "finish", label: "Finish rate", hint: "Watched to the end", value: rate(reach.completionRate), format: rateFmt, coverage: reach.completionRate?.coverage ?? [] },
    { key: "engage", label: "Engagement", hint: "Likes, comments, shares", value: rate(reach.engagementRate), format: rateFmt, coverage: reach.engagementRate?.coverage ?? [] },
    { key: "share", label: "Share rate", hint: "Sent to a friend", value: rate(reach.shareRate), format: rateFmt, coverage: reach.shareRate?.coverage ?? [] },
    { key: "followers", label: "Followers gained", hint: "New this period", value: reach.followersGained, format: fmtCount },
    { key: "links", label: "Link clicks", hint: "Per view", value: rate(reach.linkClickRate), format: rateFmt, coverage: reach.linkClickRate?.coverage ?? [] },
  ];
}

export function StatsKpis({ reach, days }: { reach: StatsReach; days: number }) {
  return (
    <section className="sx-kpis" aria-label="Key numbers" data-help="stats-kpis">
      {kpiTiles(reach).map((t) => (
        <div key={t.key} className={`sx-kpi glass${t.hero ? " glass--lead sx-kpi--hero" : ""}`} data-kpi={t.key}>
          {t.value === null ? (
            <div className="sx-kpi__empty">
              <span className="count-stat__label">{t.label}</span>
              <span className="sx-kpi__none">No data</span>
            </div>
          ) : (
            <CountStat label={t.label} spoken={t.label} value={t.value} format={t.format} seenKey={`stats-${t.key}-${days}`} />
          )}
          <span className="sx-kpi__foot">
            <span className="sx-kpi__hint">{t.hint}</span>
            {t.coverage && t.value !== null ? <Coverage platforms={t.coverage} /> : null}
          </span>
        </div>
      ))}
    </section>
  );
}
