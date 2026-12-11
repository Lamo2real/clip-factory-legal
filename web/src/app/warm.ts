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
  reviewClips,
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
 * is the screen already open (its own calls are on their way).
 */
export function warmTabs(from: Route): void {
  if (aheadDone || typeof window === "undefined") return;
  aheadDone = true;
  const tabs: Route[] = [{ name: "home" }, { name: "review", jobId: null }, { name: "jobs" }, { name: "library", view: "all", week: null }, { name: "money" }];
  const calls = tabs.filter((t) => t.name !== from.name).flatMap((t) => callsOf(t, true));
  afterFirstScreen(() => {
    for (const call of calls) void call();
  });
}

/** Tests only. */
export function resetWarm(): void {
  aheadDone = false;
}
