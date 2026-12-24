// Clip Factory's screens, each in its own chunk (§73): the app's first download carries Home and the shell, and every
// other screen comes when it is opened, or before: the screen of the address the app opens at is fetched while the
// app starts (App.tsx), the main tabs while the browser is idle after the first screen is up, and any page as soon as
// the pointer or the keyboard comes to its link (Nav). A chunk that failed to load is asked for again on Try again.
import type { Route } from "../lib/router.ts";
import { Skeleton } from "../components/ui.tsx";
import { afterFirstScreen } from "../lib/firstScreen.ts";

export interface Chunk<M> {
  /** The module's code, fetched once (a failed fetch is tried again on the next ask). */
  load(): Promise<M>;
  /** The module when it is already here, else null. */
  now(): M | null;
}

function chunk<M>(get: () => Promise<M>): Chunk<M> {
  let on: Promise<M> | null = null;
  let mod: M | null = null;
  return {
    load() {
      on ??= get().then(
        (m) => (mod = m),
        (e: unknown) => {
          on = null;
          throw e;
        },
      );
      return on;
    },
    now: () => mod,
  };
}

export const screens = {
  jobs: chunk(() => import("../screens/jobs/Jobs.tsx")),
  job: chunk(() => import("../screens/jobs/JobDetail.tsx")),
  review: chunk(() => import("../screens/review/Review.tsx")),
  library: chunk(() => import("../screens/library/Library.tsx")),
  clip: chunk(() => import("../screens/clip/ClipPerformance.tsx")),
  money: chunk(() => import("../screens/money/MoneyDashboard.tsx")),
  stats: chunk(() => import("../screens/stats/StatsPage.tsx")),
  settings: chunk(() => import("../screens/settings/Settings.tsx")),
  campaigns: chunk(() => import("../screens/campaigns/CampaignsPage.tsx")),
  find: chunk(() => import("../screens/campaigns/FindPage.tsx")),
  campaign: chunk(() => import("../screens/campaigns/CampaignPage.tsx")),
};

/** The chunk a route's screen lives in (null: Home and the small pages are in the app's first download). */
export function chunkOf(route: Route): Chunk<unknown> | null {
  switch (route.name) {
    case "jobs":
      return screens.jobs;
    case "job":
      return screens.job;
    case "review":
      return screens.review;
    case "library":
      return screens.library;
    case "clip":
      return screens.clip;
    case "money":
      return screens.money;
    case "stats":
      return screens.stats;
    case "settings":
    case "cr_setup":
    case "getpaid":
    case "getpaid-bank":
    case "skill":
      return screens.settings;
    case "campaigns":
      return screens.campaigns;
    case "campaigns_find":
      return screens.find;
    case "campaign":
      return screens.campaign;
    default:
      return null;
  }
}

/** Fetches a route's screen now (quiet when it cannot: opening the page asks again and shows the error there). */
export function preloadScreen(route: Route): Promise<void> {
  const c = chunkOf(route);
  return c
    ? c.load().then(
        () => undefined,
        () => undefined,
      )
    : Promise.resolve();
}

let idleDone = false;

/** The main tabs' screens, fetched one after another while the browser is idle (once per visit). */
export function preloadTabs(): void {
  if (idleDone || typeof window === "undefined") return;
  idleDone = true;
  const order = [screens.review, screens.library, screens.jobs, screens.money, screens.stats, screens.settings, screens.job, screens.campaigns];
  const idle = (
    window as Window & {
      requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  const later = (fn: () => void) => (idle ? idle(fn, { timeout: 3000 }) : setTimeout(fn, 800));
  const next = (i: number) => {
    const c = order[i];
    if (!c) return;
    later(
      () =>
        void c.load().then(
          () => next(i + 1),
          () => next(i + 1),
        ),
    );
  };
  afterFirstScreen(() => next(0));
}

/** What a page shows while its screen's code arrives: the same quiet skeleton the screens show while they load. */
export function ScreenLoading() {
  return (
    <div className="page" aria-busy="true">
      <span className="sr-only" role="status">
        Loading
      </span>
      <Skeleton className="line-skel" style={{ width: "40%", height: "2.2rem" }} />
      <div className="job-list">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="job-skel" />
        ))}
      </div>
    </div>
  );
}
