// Getting a screen's data on its way early (§73). While the app starts, the calls of the screen the app opens at go
// out together with that screen's code, not after it (they used to wait for the code to arrive and draw). Once the
// first screen is up and the browser is idle, the main tabs' first calls are made too, so opening one of them the
// first time shows its data at once (each screen still loads again when it opens, as before).
import type { Route } from "../lib/router.ts";
import { prefetch } from "../lib/hooks.ts";
import { screens } from "./screens.tsx";
import { loadMoney, loadFollowers, loadFollows, loadHomeLists, loadJobs, loadLibrary, loadSetup, loadViews, reviewClips } from "../screens/loaders.ts";

type Ahead = () => Promise<void>;

/** The first calls of a screen, with the cache name and key its `useLoad` reads. */
function callsOf(route: Route): Ahead[] {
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
      return route.jobId ? [] : [() => prefetch("review", "", () => reviewClips(null))];
    case "jobs":
      return [() => prefetch("jobs", "", loadJobs)];
    case "library":
      return route.view === "week" ? [] : [() => prefetch("library", "", loadLibrary)];
    case "money":
      // Money keeps its own numbers (MoneyDashboard's cache): its code is fetched ahead too (preloadTabs).
      return [() => prefetch("money", "", loadMoney), () => screens.money.load().then((m) => m.prefetchMoney())];
    case "settings":
      return [() => prefetch("setup", "", loadSetup)];
    default:
      return [];
  }
}

/** Starts the screen's first calls now (the app is starting at this address). */
export function warmRoute(route: Route): void {
  for (const call of callsOf(route)) void call();
}

let aheadDone = false;

/**
 * The main tabs' first calls, one tab after another while the browser is idle, once per visit. `from` is the screen
 * already open (its own calls are on their way).
 */
export function warmTabs(from: Route): void {
  if (aheadDone || typeof window === "undefined") return;
  aheadDone = true;
  const tabs: Route[] = [{ name: "home" }, { name: "review", jobId: null }, { name: "jobs" }, { name: "library", view: "all", week: null }, { name: "money" }];
  const calls = tabs.filter((t) => t.name !== from.name).flatMap(callsOf);
  const idle = (
    window as Window & {
      requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  const later = (fn: () => void) => (idle ? idle(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  const next = (i: number) => {
    const call = calls[i];
    if (call) later(() => void call().then(() => next(i + 1)));
  };
  next(0);
}

/** Tests only. */
export function resetWarm(): void {
  aheadDone = false;
}
