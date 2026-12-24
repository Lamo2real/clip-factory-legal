// Getting a screen's data on its way early (§73). While the app starts, the calls of the screen the app opens at go
// out together with that screen's code, not after it (they used to wait for the code to arrive and draw). Once the
// first screen is up and the browser is idle, the main tabs' first calls are made too, so opening one of them the
// first time shows its data at once (each screen still loads again when it opens, as before).
import type { Route } from "../lib/router.ts";
import { prefetch } from "../lib/hooks.ts";
import { startCr } from "../lib/contentRewards.ts";
import { screens } from "./screens.tsx";
import { afterFirstScreen } from "../lib/firstScreen.ts";
import {
  startCampaignCards,
  startMoneyPage,
  loadMoney,
  loadFollowers,
  loadFollows,
  loadHomeLists,
  loadJobs,
  loadLibrary,
  loadSetup,
  loadViews,
  loadViral,
  loadStats,
  reviewClips,
  STATS_CACHE,
  STATS_DAYS,
} from "../screens/loaders.ts";

type Ahead = () => Promise<void>;

/** Never a stray "Uncaught (in promise)": a screen whose code cannot come loads (or shows its error) on its own. */
const quiet = (p: Promise<unknown>): Promise<void> =>
  p.then(
    () => undefined,
    () => undefined,
  );

/**
 * The first calls of a screen, with the cache name and key its `useLoad` reads. `ahead`: for a screen not open yet
 * (the app opening at Money makes the page's own calls as it draws, so its page-only numbers are not asked twice).
 */
function callsOf(route: Route, ahead: boolean): Ahead[] {
  switch (route.name) {
    case "home":
      return [
        () => prefetch("home", "", loadHomeLists),
        () => prefetch("home-views", "", loadViews),
        () => prefetch("streamers", "", loadFollows),
        () => prefetch("followers", "", loadFollowers),
        () => prefetch("money", "", loadMoney),
        () => prefetch("viral", "", loadViral),
      ];
    case "review":
      // Each card's "Upload to" waits for the places that are set up (§73: it was the last call on Review's first open).
      // Opening at Review: its campaign clips' cards also read the overview and their campaigns (started as soon as
      // the clip list is here).
      if (route.jobId) return [() => prefetch("setup", "", loadSetup)];
      return ahead
        ? [() => prefetch("review", "", () => reviewClips(null)), () => prefetch("setup", "", loadSetup)]
        : [
            () =>
              prefetch("review", "", () =>
                reviewClips(null).then((clips) => {
                  startCampaignCards(clips);
                  return clips;
                }),
              ),
            () => prefetch("setup", "", loadSetup),
            () => quiet(startCr()),
          ];
    case "jobs":
      return [() => prefetch("jobs", "", loadJobs)];
    case "library":
      return route.view === "week" ? [] : [() => prefetch("library", "", loadLibrary), () => prefetch("setup", "", loadSetup)];
    case "money":
      // Money keeps its own numbers (MoneyDashboard's cache): its code is fetched ahead too (preloadTabs). Opening at
      // Money: the page's own first calls start now and the page takes them (`takeEarly`), never twice.
      return ahead
        ? [() => prefetch("money", "", loadMoney), () => quiet(screens.money.load().then((m) => m.prefetchMoney()))]
        : [() => prefetch("money", "", loadMoney), () => quiet(startMoneyPage(location.search))];
    case "stats":
      // The owner's numbers for the period the page opens with (a member's call is refused and stays quiet).
      return [() => prefetch(STATS_CACHE, String(STATS_DAYS), () => loadStats(STATS_DAYS))];
    case "campaigns":
      // The Content Rewards overview (the store every Content Rewards screen shares) and the places that are set up.
      return [() => quiet(startCr()), () => prefetch("setup", "", loadSetup)];
    case "campaigns_find":
      return [() => prefetch("setup", "", loadSetup)];
    case "settings":
      return [() => prefetch("setup", "", loadSetup)];
    default:
      return [];
  }
}

/** Starts the screen's first calls now (the app is starting at this address). */
export function warmRoute(route: Route): void {
  for (const call of callsOf(route, false)) void call();
}

let aheadDone = false;

/**
 * The main tabs' first calls, together once the first screen has settled, once per visit (each is a small call). `from`
 * is the screen already open (its own calls are on their way). `owner`: false for a member, who never gets Stats (§117).
 */
export function warmTabs(from: Route, owner = true): void {
  if (aheadDone || typeof window === "undefined") return;
  aheadDone = true;
  const tabs: Route[] = [{ name: "home" }, { name: "review", jobId: null }, { name: "jobs" }, { name: "library", view: "all", week: null }, { name: "stats" }, { name: "money" }];
  const calls = tabs.filter((t) => t.name !== from.name && (owner || t.name !== "stats")).flatMap((t) => callsOf(t, true));
  afterFirstScreen(() => {
    for (const call of calls) void call();
  });
}

/** When each screen's calls were last started on the owner's way to its tab (by its route's name). */
const intentAt = new Map<string, number>();
/** A pointer over the same tab again within this long starts nothing more. */
const INTENT_MS = 15_000;

/**
 * The pointer came to a tab, or a finger touched it (§107): its first calls start now, with its code, so the tap that
 * follows finds its data in place (a page loaded a moment ago asks nothing: lib/hooks.ts prefetch). Once per screen
 * per 15 s.
 */
export function warmIntent(route: Route): void {
  const now = Date.now();
  if (now - (intentAt.get(route.name) ?? -Infinity) < INTENT_MS) return;
  intentAt.set(route.name, now);
  for (const call of callsOf(route, true)) void call();
}
