// The Statistics page (GET /v1/stats?days=, owner only): proof that the clips work, what the system learns and where
// each platform is heading. Simple first, more on the way down: views (the hero), three big figures and five small
// ones; if you were monetized; views per day; where the viewers are; cost and value; what works; the journey; markets; the forecast; what the words mean. "Save
// PDF" prints it as a handout (stats.css @media print). Live: a new post reads the numbers again; otherwise it looks
// again every 15 minutes (every minute without the live connection), and not at all while hidden behind Clips Funded.
// One small celebration when a journey step turns on track. Money is never converted: USD.
import "../../styles/stats.css";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { loadStats, STATS_CACHE, STATS_DAYS } from "../loaders.ts";
import type { StatsBenchmarks, StatsDays, StatsJourneyState, StatsView } from "../../api/types.ts";
import { ApiError } from "../../api/errors.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { useAppActive } from "../../app/shell.ts";
import { Button, Empty, ErrorPanel, LinkButton, PageHeader, Segmented, Skeleton } from "../../components/ui.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { usePoll, useLoad } from "../../lib/hooks.ts";
import { useLiveEvents, useLiveStatus } from "../../lib/live.ts";
import { audienceLine, longDay, summaryLine, turnedOnTrack } from "../../lib/statsView.ts";
import { CostValue } from "./CostValue.tsx";
import { Definitions } from "./Definitions.tsx";
import { ForecastCards } from "./ForecastCards.tsx";
import { IfMonetized } from "./IfMonetized.tsx";
import { JourneySteps } from "./JourneySteps.tsx";
import { LearnSection } from "./LearnSection.tsx";
import { Markets } from "./Markets.tsx";
import { PeopleNumbersPage } from "./PeopleNumbers.tsx";
import { SectionHead } from "./parts.tsx";
import { BigNumbers, Hero, SmallNumbers } from "./StatsKpis.tsx";
import { Viewers } from "./Viewers.tsx";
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

/**
 * True when there has never been anything to show: nothing posted ever (no views or likes history), and no clip made
 * in the period. A quiet period after posting is not this: the page stays and says so.
 */
export function isEmptyView(v: StatsView): boolean {
  const everPosted = v.forecast.some((f) => f.metric !== "followers" && f.history.length > 0);
  return !everPosted && v.reach.clipsPosted === 0 && v.reach.totalViews === 0 && v.efficiency.clipsMade === 0;
}

function StatsSkeleton() {
  return (
    <div className="sx-skel" aria-hidden="true">
      <div className="sx-hero glass">
        <div className="sx-hero__text">
          <Skeleton className="sx-skel__line" />
          <Skeleton className="sx-skel__fig" />
        </div>
      </div>
      <div className="sx-big">
        {["per-clip", "cost", "finish"].map((k) => (
          <div key={k} className={`sx-big__card sx-big__card--${k} glass`}>
            <Skeleton className="sx-skel__line" />
            <Skeleton className="sx-skel__fig" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * True while the page is being printed: figures then show their final value (no count-up waiting to be seen) and the
 * word list is open. `print` is the Save PDF button.
 */
function usePrinting(): [boolean, () => void] {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const on = () => flushSync(() => setPrinting(true));
    const off = () => setPrinting(false);
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    return () => {
      window.removeEventListener("beforeprint", on);
      window.removeEventListener("afterprint", off);
    };
  }, []);
  const print = () => {
    flushSync(() => setPrinting(true));
    window.print();
  };
  return [printing, print];
}

/** One load for a burst of live messages: the stats poller changes many posts at once. */
const SETTLE_MS = 2_000;
/** Loads the page starts by itself are at least this far apart. */
const GAP_MS = 30_000;
/** After a failure: this long, doubling each time, at most `MAX_WAIT_MS` (or longer when the server asks). */
const FIRST_WAIT_MS = 60_000;
const MAX_WAIT_MS = 5 * 60_000;
/** How often the page looks again: the numbers change every 15 minutes, so that often while live news arrives. */
const LIVE_EVERY_MS = 15 * 60_000;
const OFFLINE_EVERY_MS = 60_000;
/** Back from behind Clips Funded, numbers older than this are asked for again. */
const STALE_MS = 60_000;

/** How the page's loads are going: `notBefore` is the earliest moment it may start one by itself. */
interface Calm {
  loading: number;
  failures: number;
  notBefore: number;
  /** When a load last succeeded (at first: when the page opened, as it may open on numbers just loaded). */
  loadedAt: number;
}

async function calmly<T>(calm: Calm, load: () => Promise<T>): Promise<T> {
  calm.loading++;
  try {
    const value = await load();
    calm.failures = 0;
    calm.loadedAt = Date.now();
    calm.notBefore = calm.loadedAt + GAP_MS;
    return value;
  } catch (e) {
    const wait = Math.min(FIRST_WAIT_MS * 2 ** calm.failures++, MAX_WAIT_MS);
    const asked = e instanceof ApiError ? (e.retryAfter ?? 0) * 1000 : 0;
    calm.notBefore = Date.now() + Math.max(wait, asked);
    throw e;
  } finally {
    calm.loading--;
  }
}

/**
 * The reload that live messages and the poll ask for (§129): however often they ask, at most one is waiting, none
 * overlaps a load, and failures space them out. The last numbers stay on screen. Try again and saving load at once.
 * While Clip Factory is not `active` none starts; back again, it asks once if one was skipped or the numbers are old.
 */
function useCalmReload(calm: RefObject<Calm>, reload: () => Promise<void>, active: boolean): () => void {
  const activeNow = useRef(active);
  activeNow.current = active;
  const skipped = useRef(false);
  const wasAway = useRef(false);
  const alive = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, []);
  // When the waiting timer fires: a load that succeeds meanwhile (Try again, another period) brings it forward.
  const due = useRef(0);
  const ask = useCallback(() => {
    if (!alive.current) return;
    if (!activeNow.current) {
      skipped.current = true;
      return;
    }
    const run = () => {
      if (!activeNow.current) {
        timer.current = undefined;
        skipped.current = true;
        return;
      }
      const c = calm.current;
      const wait = c.loading ? SETTLE_MS : c.notBefore - Date.now();
      if (wait > 0) {
        schedule(wait);
        return;
      }
      timer.current = undefined;
      if (document.visibilityState !== "hidden") void reload();
    };
    const schedule = (ms: number) => {
      due.current = Date.now() + ms;
      timer.current = setTimeout(run, ms);
    };
    const wait = Math.max(SETTLE_MS, calm.current.notBefore - Date.now());
    if (timer.current !== undefined) {
      if (Date.now() + wait >= due.current) return;
      clearTimeout(timer.current);
    }
    schedule(wait);
  }, [calm, reload]);
  useEffect(() => {
    if (!active) {
      wasAway.current = true;
      return;
    }
    if (!wasAway.current) return;
    wasAway.current = false;
    if (skipped.current || Date.now() - calm.current.loadedAt > STALE_MS) ask();
    skipped.current = false;
  }, [active, ask, calm]);
  return ask;
}

/** `page` "people" is the sub page "Your users" (§126). */
export function StatsPage({ page }: { page?: "people" }) {
  const session = useSessionIfAny();
  if (session?.me?.role === "member") {
    return (
      <div className="page stats">
        <PageHeader title="Statistics" />
        <Empty icon="chart" title="Only the owner can see Statistics" action={<LinkButton href="/">Home</LinkButton>}>
          This page includes the cost of making clips.
        </Empty>
      </div>
    );
  }
  return page === "people" ? <PeopleNumbersPage /> : <OwnerStats />;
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
  const calm = useRef<Calm>({ loading: 0, failures: 0, notBefore: 0, loadedAt: Date.now() });
  const retry = useRef<() => void>(() => undefined);
  // A load that failed is asked for again after its wait, not at the next look 15 minutes on.
  const load = useCallback(
    () =>
      calmly(calm.current, () => loadStats(days)).catch((e: unknown) => {
        retry.current();
        throw e;
      }),
    [days],
  );
  const { data, error, reload } = useLoad<StatsView>(load, String(days), STATS_CACHE);
  const ask = useCalmReload(calm, reload, useAppActive());
  retry.current = ask;
  const session = useSessionIfAny();

  useLiveEvents(
    (e) => {
      if (e.type === "post") ask();
    },
    ask,
  );
  usePoll(async () => ask(), data !== null, useLiveStatus() === "live" ? LIVE_EVERY_MS : OFFLINE_EVERY_MS);

  // One small celebration when a journey step turns on track (never on the first look).
  const [printing, print] = usePrinting();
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

  const ready = data !== null && !isEmptyView(data);
  const audience = data ? audienceLine(data.learn.byAudience ?? []) : null;
  const first = data?.daily[0]?.day;
  const last = data?.daily.at(-1)?.day;

  return (
    <div className="page stats" data-help="stats-page">
      <header className="page-head sx-title">
        <div className="sx-title__row">
          <div className="page-head__text">
            <h1 className="page-head__title">Statistics</h1>
          </div>
          <LinkButton href="/stats/people" size="sm" icon="users" className="sx-people-go sx-noprint">
            Your users
          </LinkButton>
          <div className="glass sx-period">
            <Segmented label="Period" value={`${days}` as `${StatsDays}`} options={PERIODS} onChange={(v) => setDays(Number(v) as StatsDays)} />
          </div>
          {ready ? (
            <Button size="sm" className="sx-save" onClick={print}>
              Save PDF
            </Button>
          ) : null}
        </div>
      </header>
      {ready && first && last ? (
        <div className="sx-print-only sx-printhead">
          <p>
            Last {data.days} days, {longDay(first)} to {longDay(last)} {last.slice(0, 4)}
          </p>
          <p>{summaryLine(data)}</p>
          {audience ? <p>{audience}.</p> : null}
        </div>
      ) : null}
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
          <Hero view={data} printing={printing} />
          <BigNumbers view={data} printing={printing} />
          <SmallNumbers view={data} printing={printing} />
          {data.ifMonetized ? <IfMonetized data={data.ifMonetized} days={data.days} /> : null}
          <section className="sx-card glass sx-views" aria-labelledby="sx-views-h" data-help="stats-views">
            <SectionHead id="sx-views-h" title="Views per day" note={data.cadence.on && !data.cadence.practice && data.cadence.places.length ? `Posts every ${data.cadence.everyHours} h` : undefined} />
            <ViewsChart daily={data.daily} printing={printing} />
          </section>
          {data.viewers?.platforms.length ? <Viewers data={data.viewers} /> : null}
          {benchmarks ? (
            <CostValue eff={data.efficiency} shareTarget={(data.journey.find((s) => s.key === "grow")?.target ?? 50) / 100} benchmarks={benchmarks} countries={(data.markets?.rows ?? []).map((r) => r.country)} onSaved={() => void reload()} />
          ) : null}
          <LearnSection learn={data.learn} onSaved={() => void reload()} />
          <JourneySteps ref={journeyRef} view={data} />
          <Markets markets={data.markets} ours={data.efficiency.costPer1000Usd} days={data.days} />
          <ForecastCards forecast={data.forecast} />
          <Definitions printing={printing} />
        </>
      )}
    </div>
  );
}
