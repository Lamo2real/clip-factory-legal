// The Stats page (GET /v1/stats?days=, owner only): proof that the clips work, what the system learns and where each
// platform is heading. Top to bottom: the title with the period (7, 28 or 90 days) and one summary line; eight KPI
// tiles; views per day; cost and value (with the benchmarks); what works; the journey; the forecast. Live: a new post
// reads the numbers again; otherwise it looks again every minute. One small celebration when a journey step turns on
// track. Kid-proof words: "per 1,000 views", status in one word. Money is never converted: AI cost is USD.
import "../../styles/stats.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadStats, STATS_CACHE, STATS_DAYS } from "../loaders.ts";
import type { StatsBenchmarks, StatsDays, StatsJourneyState, StatsView } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { Empty, ErrorPanel, LinkButton, PageHeader, Segmented, Skeleton } from "../../components/ui.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { usePoll, useLoad } from "../../lib/hooks.ts";
import { useLiveEvents } from "../../lib/live.ts";
import { summaryLine, turnedOnTrack } from "../../lib/statsView.ts";
import { CostValue } from "./CostValue.tsx";
import { ForecastCards } from "./ForecastCards.tsx";
import { JourneySteps } from "./JourneySteps.tsx";
import { LearnSection } from "./LearnSection.tsx";
import { SectionHead } from "./parts.tsx";
import { StatsKpis } from "./StatsKpis.tsx";
import { ViewsChart } from "./ViewsChart.tsx";

const PERIODS: { value: `${StatsDays}`; label: string; short: string }[] = [
  { value: "7", label: "7 days", short: "7d" },
  { value: "28", label: "28 days", short: "28d" },
  { value: "90", label: "90 days", short: "90d" },
];
const DAYS_KEY = "cf-stats-days";

function savedDays(): StatsDays {
  try {
    const v = Number(sessionStorage.getItem(DAYS_KEY));
    return v === 7 || v === 90 ? v : STATS_DAYS;
  } catch {
    return STATS_DAYS;
  }
}

/** True when there is nothing at all to show yet: no clip made, none posted, no views. */
export function isEmptyView(v: StatsView): boolean {
  return v.reach.clipsPosted === 0 && v.reach.totalViews === 0 && v.efficiency.clipsMade === 0;
}

function StatsSkeleton() {
  return (
    <div className="sx-skel" aria-hidden="true">
      <div className="sx-kpis">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="sx-kpi glass">
            <Skeleton className="sx-skel__line" />
            <Skeleton className="sx-skel__fig" />
          </div>
        ))}
      </div>
      <div className="sx-card glass">
        <Skeleton className="sx-skel__chart" />
      </div>
    </div>
  );
}

export function StatsPage() {
  const session = useSessionIfAny();
  if (session?.me?.role === "member") {
    return (
      <div className="page stats">
        <PageHeader title="Stats" />
        <Empty icon="chart" title="Only the owner can see Stats" action={<LinkButton href="/">Home</LinkButton>}>
          This page includes the cost of making clips.
        </Empty>
      </div>
    );
  }
  return <OwnerStats />;
}

function OwnerStats() {
  const [days, setDaysRaw] = useState<StatsDays>(savedDays);
  const setDays = (d: StatsDays) => {
    setDaysRaw(d);
    try {
      sessionStorage.setItem(DAYS_KEY, String(d));
    } catch {
      // Storage refused: the choice lasts for this page only.
    }
  };
  const load = useCallback(() => loadStats(days), [days]);
  const { data, error, reload } = useLoad<StatsView>(load, String(days), STATS_CACHE);
  const session = useSessionIfAny();

  useLiveEvents(
    (e) => {
      if (e.type === "post") void reload();
    },
    () => void reload(),
  );
  usePoll(reload, data !== null, 60_000);

  // One small celebration when a journey step turns on track (never on the first look).
  const journeyRef = useRef<HTMLElement>(null);
  const states = useRef<Map<string, StatsJourneyState> | null>(null);
  useEffect(() => {
    if (!data) return;
    const turned = turnedOnTrack(states.current, data.journey);
    states.current = new Map(data.journey.map((s) => [s.key, s.state]));
    if (turned.length) celebrate(journeyRef.current, { size: "small" });
  }, [data]);

  const benchmarks: StatsBenchmarks | null = data
    ? (session?.me?.settings.statsBenchmarks ?? { paidPer1000Usd: data.efficiency.paidPer1000Usd, editMinutesPerClip: data.efficiency.minutesPerClip })
    : null;

  const picker = (
    <div className="glass sx-period">
      <Segmented label="Period" value={`${days}` as `${StatsDays}`} options={PERIODS} onChange={(v) => setDays(Number(v) as StatsDays)} />
    </div>
  );

  return (
    <div className="page stats" data-help="stats-page">
      <PageHeader title="Stats" lede={data ? summaryLine(data) : error ? null : "Reading your numbers…"} actions={picker} />
      {error && !data ? (
        <ErrorPanel message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <StatsSkeleton />
      ) : isEmptyView(data) ? (
        <Empty icon="chart" title="No numbers yet" action={<LinkButton href="/review" variant="primary" icon="review">Review clips</LinkButton>}>
          Post your first clip and its views show here. Tap Review clips to start.
        </Empty>
      ) : (
        <>
          <StatsKpis reach={data.reach} days={data.days} />
          <section className="sx-card glass sx-views" aria-labelledby="sx-views-h" data-help="stats-views">
            <SectionHead id="sx-views-h" title="Views per day" note={data.cadence.on ? `Posts every ${data.cadence.everyHours} h` : undefined} />
            <ViewsChart daily={data.daily} platforms={data.platforms} />
          </section>
          {benchmarks ? <CostValue eff={data.efficiency} benchmarks={benchmarks} onSaved={() => void reload()} /> : null}
          <LearnSection learn={data.learn} />
          <JourneySteps ref={journeyRef} steps={data.journey} />
          <ForecastCards forecast={data.forecast} />
        </>
      )}
    </div>
  );
}
