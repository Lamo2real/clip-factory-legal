import "../styles/contentrewards.css";
import { say } from "../lib/helperComputer.ts";
import "../styles/finder.css";
import "../styles/app-slide.css";
import { lazy, memo, Suspense, use, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentType, type MouseEvent as ReactMouseEvent } from "react";
import { initApi } from "../api/index.ts";
import { auth, onSignedOut } from "../lib/auth.ts";
import { startConfig } from "../lib/config.ts";
import { getPrefs, usePrefs } from "../lib/prefs.ts";
import { useNavClass } from "../lib/navClass.ts";
import { pageShown } from "../lib/tabTiming.ts";
import { holdPageTop, match, navigate, takePageTop, toPageTop, useHash, useRoute, type Route } from "../lib/router.ts";
import { findBranch, findTree, legacySettingsRedirect } from "../lib/settingsTree.ts";
import { forgetLoaded } from "../lib/hooks.ts";
import { keepStart, keepStop } from "../lib/keep.ts";
import { resetCr } from "../lib/contentRewards.ts";
import { resetGetPaid } from "../lib/getPaid.ts";
import { resetFinder } from "../lib/finder.ts";
import { sounds } from "../lib/sounds.ts";
import { useLiquidGlass } from "./useLiquidGlass.ts";
import { playPageIn } from "../lib/pageIn.ts";
import { ClipsBackdrop } from "./ClipsBackdrop.tsx";
import { Sidebar, TabBar } from "../components/Nav.tsx";
import { ToastProvider, ToastScope, useToast } from "../components/Toasts.tsx";
import { UpdateBar } from "../components/UpdateBar.tsx";
import { useOldStatusBarHint } from "./statusBar.ts";
import { GetAppPanel } from "../components/GetApp.tsx";
import { LiveDot } from "../components/LiveDot.tsx";
import { ClipMark } from "../components/ClipMark.tsx";
import { A, Button, Empty, LinkButton } from "../components/ui.tsx";
import { Home } from "../screens/home/Home.tsx";
import { chunkOf, preloadScreen, preloadTabs, screens, ScreenLoading } from "./screens.tsx";
import { warmIntent, warmRoute, warmTabs } from "./warm.ts";
import { onLinkIntent } from "../lib/linkIntent.ts";
import { weekTitle } from "../screens/library/WeekView.tsx";
import { SignIn } from "../screens/SignIn.tsx";
import { Welcome } from "../screens/Welcome.tsx";
import { Unsubscribe } from "../screens/signup/Unsubscribe.tsx";
import { ListPaused } from "../screens/signup/ListPaused.tsx";
import { unsubToken } from "../lib/unsubLink.ts";
import { clearListPause, listPaused, onListPause } from "../lib/listPause.ts";
import { forgetWelcomeLink, isWelcomePath } from "../lib/welcomeLink.ts";
import { SessionProvider, useSession } from "./session.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { MockConsent } from "../screens/settings/setup/MockConsent.tsx";
import { MockCrConsent } from "../screens/campaigns/MockCrConsent.tsx";
import { CrSendNow } from "../components/CrSendNow.tsx";
import { BankDone, MockBankPage } from "../screens/getpaid/bank/BankDone.tsx";
import { BANK_DONE_PATH } from "../getpaid/bank.ts";
import { resetBank } from "../lib/bank.ts";
import { GUIDES } from "../setup/index.ts";
import { AskClipFactory } from "../features/help/HelpLauncher.tsx";
import { AskMemoryProvider } from "../features/help/askMemory.tsx";
import { SetupTodo } from "../components/SetupTodo.tsx";
import { AppBadge } from "../lib/badge.ts";
import { MacFetchHost } from "./MacFetchHost.tsx";
import { forgetDevice } from "../lib/push.ts";
import { chooseClips, currentChoice, redirectAtStart, restoreScroll, storiesTitle, takeClipsScroll } from "../stories/workspace.ts";
import { storiesEnabled } from "../stories/flag.ts";
import { matchStories, type StoriesPage } from "../stories/routes.ts";
import { AppPanes, loadStoriesApp, storiesModule, StoriesPaneBoundary } from "../stories/pane.tsx";
import { WorkspaceMark } from "../components/WorkspaceMark.tsx";
import { calmPage, followStoriesMotion, storiesDeniedSound } from "../stories/prefs.ts";
import { notePage, usePageAgain } from "../lib/pageSeen.ts";
import { appSwitched, KeptSearchProvider, storiesOnScreen, takeParkedClipsGo, useAppActive, useShellHosted } from "./shell.ts";
import { TopBarSwitch, WorkspaceDock } from "./WorkspaceDock.tsx";
/**
 * The motion gallery (§20.10): mock builds only. Tested on import.meta.env directly (not isMock) so a real build
 * drops the import and does not even carry the code.
 */
const MotionGallery = import.meta.env.VITE_MOCK === "1" ? lazy(() => import("../dev/MotionGallery.tsx").then((m) => ({ default: m.MotionGallery }))) : null;

// Opening the app at "/" when Clips Funded was the last choice goes to the last Clips Funded page (§45.16.1), before
// the first screen draws. Nothing happens while Clips Funded is switched off.
redirectAtStart();

type Boot = { state: "loading" } | { state: "signed_out"; note: string | null } | { state: "ready" } | { state: "broken" };

const TITLES: Record<Route["name"], string> = {
  home: "Home",
  jobs: "Jobs",
  job: "Job",
  review: "Review",
  library: "Library",
  clip: "Clip numbers",
  money: "Money",
  stats: "Statistics",
  settings: "Settings",
  skill: "Skill",
  get_app: "Get the app",
  welcome: "Welcome",
  mock_oauth: "Pretend sign-in",
  mock_cr_consent: "Pretend Content Rewards",
  cr_setup: "Content Rewards setup · Settings",
  getpaid: "Get paid · Settings",
  "getpaid-bank": "Your bank · Get paid · Settings",
  campaigns: "Your campaigns",
  campaigns_find: "Find campaigns",
  campaign: "Campaign",
  motion_gallery: "Motion gallery",
  stories: "Clips Funded",
  not_found: "Not found",
};

/** The tab title: deeper Settings pages name where you are ("Sounds · Settings"). */
export function titleFor(route: Route): string {
  if (route.name === "settings" && route.platform) return `${GUIDES[route.platform].name} setup · Settings`;
  if (route.name === "getpaid") return `${route.place === "contentrewards" ? "Content Rewards" : GUIDES[route.place].name} · Get paid · Settings`;
  if (route.name === "settings" && route.tree) {
    const tree = findTree(route.tree);
    const branch = tree && route.branch ? findBranch(tree, route.branch) : undefined;
    return say(`${branch?.name ?? tree?.name ?? "Settings"} · Settings`);
  }
  if (route.name === "skill") return `${route.mode === "new" ? "Write a skill" : route.mode === "edit" ? "Change a skill" : "Skill"} · Settings`;
  if (route.name === "stats" && route.page === "people") return "Your users · Statistics";
  if (route.name === "library" && route.view === "week") return `${weekTitle(route.week)} · Library`;
  if (route.name === "stories") return storiesTitle(route.page);
  return TITLES[route.name];
}

/** BankID's way back (§40.5.2): /bank-done is shown before the sign-in gate. */
export const isBankDone = (pathname: string) => (pathname.replace(/\/+$/, "") || "/") === BANK_DONE_PATH;

/**
 * The screen the app opens at (§73). Its code is asked for before anything else (index.html's open script already
 * started it); its first calls go out as soon as the API is set up (`calls`), not after its code has arrived and
 * drawn. The shell waits for the code (`code`), so the first frame is the screen itself, never a skeleton between the
 * start screen and the page. Clips Funded's addresses start on their own.
 */
function openAt(): { code: Promise<void>; calls: () => void } {
  if (location.pathname.startsWith("/stories")) return { code: Promise.resolve(), calls: () => undefined };
  const at = match(location.pathname, location.search);
  return { code: preloadScreen(at), calls: () => warmRoute(at) };
}

export function App() {
  const [boot, setBoot] = useState<Boot>({ state: "loading" });
  const [bankDone] = useState(() => typeof location !== "undefined" && isBankDone(location.pathname));
  // The invitation email's page (§109.6) is public like BankID's: shown before the sign-in gate, until the person is in.
  const [welcome, setWelcome] = useState(() => typeof location !== "undefined" && isWelcomePath(location.pathname));
  // The unsubscribe link in every email (§112) is public too: its own page, before the sign-in gate, no sign-in needed.
  const [unsub] = useState(() => (typeof location !== "undefined" ? unsubToken(location.pathname) : null));
  // Left the owner's email list (§112): the pages are replaced by one kind screen until they join again.
  const [leftList, setLeftList] = useState(listPaused);
  useEffect(() => {
    setLeftList(listPaused());
    return onListPause(() => setLeftList(listPaused()));
  }, []);
  const prefs = usePrefs();
  useLiquidGlass();
  // Which navigation the window gets (CONTRACTS §100.3, ADR-167), from its size and its pointer, on <html data-nav>
  // for every stylesheet of both apps: the tab bar, the rail or the sidebar. Before paint, again on every resize.
  const navClass = useNavClass();
  useLayoutEffect(() => {
    document.documentElement.dataset.nav = navClass;
    window.dispatchEvent(new Event("cf:nav"));
  }, [navClass]);

  const start = useCallback(async () => {
    try {
      const opening = openAt();
      await startConfig();
      await initApi();
      // A sign-in kept on this device opens the app at once (§72): the token is fetched (or refreshed) while the
      // first screen draws from what it showed last time, and a sign-in that has ended shows Sign in again.
      if (auth().signedInHere()) {
        void auth()
          .accessToken()
          .catch(() => undefined);
        opening.calls();
        await opening.code;
        setBoot({ state: "ready" });
        return;
      }
      const user = await auth().currentUser();
      if (user) {
        opening.calls();
        await opening.code;
      }
      setBoot(user ? { state: "ready" } : { state: "signed_out", note: null });
    } catch (e) {
      console.error(e);
      setBoot({ state: "broken" });
    }
  }, []);

  useEffect(() => {
    void start();
  }, [start]);

  // A link the pointer or the keyboard came to: its screen's code starts loading (§73).
  useEffect(() => {
    onLinkIntent((href, hover) => {
      const [path = "/", search = ""] = href.split("#")[0]!.split("?");
      const to = match(path, search ? `?${search}` : "");
      void preloadScreen(to);
      // ...and its first calls (§107: the tap then finds its data in place)
      if (!hover) warmIntent(to);
    });
    return () => onLinkIntent(null);
  }, []);

  useEffect(
    () =>
      onSignedOut(() => {
        clearListPause();
        forgetLoaded();
        keepStop();
        resetCr();
        resetGetPaid();
        resetBank();
        resetFinder();
        setBoot({ state: "signed_out", note: "Your sign-in on this device has ended. Please sign in again." });
      }),
    [],
  );

  // Calm motion (Settings › Look & feel). While a Clips Funded page is on screen, Clips Funded's own switch (§45.34).
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", calmPage(prefs.reduceMotion));
  }, [prefs.reduceMotion]);

  // Signed in: what the screens show is kept on the device again (§72).
  const signedIn = useCallback(() => {
    keepStart();
    setBoot({ state: "ready" });
  }, []);

  // A new person finished the welcome page: whatever an earlier person left on this device is wiped (the same as a
  // sign-out does), then the app opens at Home.
  const welcomed = useCallback(() => {
    forgetLoaded();
    keepStop();
    resetCr();
    resetGetPaid();
    resetBank();
    resetFinder();
    forgetWelcomeLink();
    signedIn();
    setWelcome(false);
    navigate("/", { replace: true });
  }, [signedIn]);

  const signOut = useCallback(async () => {
    await Promise.race([forgetDevice(), new Promise<void>((done) => setTimeout(done, 4000))]);
    await auth().signOut();
    clearListPause();
    forgetLoaded();
    keepStop();
    resetCr();
    resetGetPaid();
    resetBank();
    resetFinder();
    setBoot({ state: "signed_out", note: null });
  }, []);

  return (
    <ToastProvider onError={() => (storiesOnScreen() ? storiesDeniedSound() : sounds.play("deny"))}>
      {/* Clip Factory's own backdrop: only while Clip Factory is on screen (always, while Clips Funded is off). */}
      <ClipsBackdrop />
      {/* The desktop window's title bar band (macOS, §11.1): invisible, and only there when look.ts set
          data-titlebar="overlay". Pressing it moves the window, and a double click zooms it, like a title bar. */}
      <div className="titlebar-drag" data-tauri-drag-region="" aria-hidden="true" />
      {/* BankID's way back (§40.5.2): a public page, before the sign-in gate, with no API call and no data. */}
      {bankDone ? (
        <BankDone boot={boot.state} />
      ) : unsub && (boot.state === "signed_out" || boot.state === "ready") ? (
        <Unsubscribe token={unsub} onOpenApp={() => location.assign("/")} />
      ) : welcome && (boot.state === "signed_out" || boot.state === "ready") ? (
        <Welcome onDone={welcomed} replaceSession={boot.state === "ready" ? signOut : undefined} />
      ) : boot.state === "loading" ? (
        <div className="boot" role="status" aria-label="Loading Clip Factory">
          <ClipMark className="brand__mark--boot" />
        </div>
      ) : boot.state === "broken" ? (
        <main className="boot" id="main">
          <Empty icon="alert" title="Clip Factory could not start" action={<Button variant="primary" icon="retry" act="retry" onClick={() => location.reload()}>Try again</Button>}>
            Check that you are online (Wi-Fi or mobile data), then tap Try again.
          </Empty>
        </main>
      ) : boot.state === "signed_out" ? (
        <SignIn note={boot.note} onDone={signedIn} />
      ) : leftList ? (
        <ListPaused
          onJoined={() => {
            forgetLoaded();
            clearListPause();
          }}
          onSignOut={() => {
            clearListPause();
            void signOut();
          }}
        />
      ) : (
        <SessionProvider onSignOut={signOut}>
          {/* Ask's conversation sits above the Clip Factory / Clips Funded branch, so a switch keeps it (§45.16.1). */}
          <AskMemoryProvider><Apps /></AskMemoryProvider>
        </SessionProvider>
      )}
      {!bankDone && !unsub && (boot.state === "ready" || boot.state === "signed_out") ? <UpdateBar /> : null}
      {!bankDone && boot.state === "ready" ? <OldStatusBarHint /> : null}
    </ToastProvider>
  );
}

/**
 * Once on this device: the Home Screen app still has the old opaque bar iOS kept from when it was added (a flat green
 * band over the top of the screen, app/statusBar.ts oldStatusBar), so a toast says how to get the whole screen.
 */
function OldStatusBarHint() {
  const toast = useToast();
  useOldStatusBarHint(useCallback((text: string) => toast.info(text, { ms: 12_000, group: "old-status-bar" }), [toast]));
  return null;
}

/**
 * Clips Funded switched on (docs/CONTRACTS.md §45.16.2, §45.34, §45.35, §45.38): Clip Factory's Shell for every
 * Lamo Clips route and Clips Funded's own shell for /stories. Each, once shown, stays mounted while the other is on
 * screen (hidden and inert), so coming back shows it exactly as it was left. Home opened for a campaign
 * (`/?campaign=…`) is kept too: Clip Factory's pane carries the search of its kept page (useKeptSearch), so Home still
 * reads its own way while Clips Funded's address is shown. Only the skill editor opens fresh (it asks "Leave without
 * saving?", and unsaved typing is never carried across a switch). Each pane has its own error boundary: Clip Factory's
 * own (its fallback as it always was) and Clips Funded's card, so one app breaking never takes the other with it, and
 * its own toasts (a toast its app raises while hidden waits for it to be back). The shell itself draws what both share,
 * once, outside both panes: the workspace switch with the Live chip (WorkspaceDock), the app badge and the Mac download
 * host. The panes tell the shell which app is on screen (app/shell.ts): Clip Factory's own backdrop is drawn only while
 * Clip Factory is (ClipsBackdrop), and html.see-through is the wish of the app on screen, never one app's over the
 * other's.
 *
 * A switch slides the whole app like a sliding window (AppPanes, the owner, 23 Nov): the app not on screen can be
 * mounted a moment before it is shown, so it opens there at the page a switch to it lands on (the stored choice,
 * §45.16.1), and Clip Factory's own backdrop slides with Clip Factory's pane.
 */
function BothApps() {
  const route = useRoute();
  const inStories = route.name === "stories";
  const [opening] = useState(openingPages);
  const lastStories = useRef<StoriesPage>(inStories ? route.page : opening.stories);
  if (route.name === "stories") lastStories.current = route.page;
  const lastClips = useRef<Route>(inStories ? opening.clips : route);
  const lastClipsSearch = useRef(inStories ? opening.clipsSearch : typeof location === "undefined" ? "" : location.search);
  if (!inStories) {
    lastClips.current = route;
    lastClipsSearch.current = typeof location === "undefined" ? "" : location.search;
  }
  const held = lastClips.current;
  const fresh = held.name === "skill" && held.mode !== "read" ? "clips" : null;
  // The calm-motion class follows the app on screen (Clips Funded's own switch, Clip Factory's otherwise).
  useLayoutEffect(() => followStoriesMotion(clipsCalm), [inStories]);
  return (
    <>
      <AppPanes
        on={inStories ? "stories" : "clips"}
        fresh={fresh}
        alsoSlides={ALSO_SLIDES}
        clips={
          <KeptSearchProvider value={lastClipsSearch.current}>
            <ToastScope active={!inStories} onScreen={clipsOnScreen} onError={clipsDenied}>
              <ErrorBoundary scope="app">
                <Shell held={held} />
              </ErrorBoundary>
            </ToastScope>
          </KeptSearchProvider>
        }
        stories={
          <ToastScope active={inStories} onScreen={storiesOnScreen} onError={storiesDeniedSound} className="st-toast">
            <StoriesPaneBoundary onClips={() => navigate(chooseClips())}>
              <StoriesHost page={lastStories.current} />
            </StoriesPaneBoundary>
          </ToastScope>
        }
      />
      <WorkspaceDock />
      <AppBadge />
      <MacFetchHost />
    </>
  );
}

const clipsCalm = () => getPrefs().reduceMotion;
/** Clip Factory alone for a person who may not open Clips Funded (§109: it stays the owner's); both apps otherwise. */
function Apps() {
  const { me } = useSession();
  return storiesEnabled() && me?.features?.stories !== false ? <BothApps /> : <Shell />;
}

const clipsOnScreen = () => !storiesOnScreen();
const clipsDenied = () => sounds.play("deny");

/**
 * Clip Factory's own backdrop (ClipsBackdrop, drawn outside both panes) slides with Clip Factory's pane, and so does its
 * cover under a phone's status bar (components/Backdrop.tsx), the same backdrop over the page.
 */
const ALSO_SLIDES = { clips: () => [...document.querySelectorAll<HTMLElement>(".backdrop")] };

/** A stored path's address parts: "/jobs?x=1#y" is ["/jobs", "?x=1"]. */
function pathParts(path: string): [string, string] {
  const [beforeHash = "/"] = path.split("#");
  const at = beforeHash.indexOf("?");
  return at < 0 ? [beforeHash || "/", ""] : [beforeHash.slice(0, at) || "/", beforeHash.slice(at)];
}

/** Each app's page as a switch to it opens it now: its last page, from the device's stored choice. */
function openingPages(): { stories: StoriesPage; clips: Route; clipsSearch: string } {
  const c = currentChoice();
  const [storiesPath, storiesSearch] = pathParts(c.lastStoriesPath);
  const [clipsPath, clipsSearch] = pathParts(c.lastClipsPath);
  return { stories: matchStories(storiesPath, storiesSearch), clips: match(clipsPath, clipsSearch), clipsSearch };
}

/**
 * Clips Funded's shell, from its own chunk: at once when the idle prefetch already brought it, else after it loads.
 * Each mount makes its own lazy app, so Try again on Clips Funded's error card fetches a chunk that failed once more.
 */
function StoriesHost({ page }: { page: StoriesPage }) {
  const [Stories] = useState<ComponentType<{ page: StoriesPage }>>(() => storiesModule()?.StoriesApp ?? lazy(() => loadStoriesApp().then((m) => ({ default: m.StoriesApp }))));
  return (
    <Suspense
      fallback={
        <div className="boot" role="status" aria-label="Loading Clips Funded">
          <WorkspaceMark boot />
        </div>
      }
    >
      <Stories page={page} />
    </Suspense>
  );
}

/**
 * Clip Factory's shell. `held` is the page it keeps next to Clips Funded (BothApps): mounted before it is on screen (a
 * slide to it, or Clips Funded opened first), it opens there, never at Clips Funded's address.
 */
function Shell({ held }: { held?: Route }) {
  // On screen (always, while Clips Funded is switched off). Hidden behind Clips Funded, it keeps its last page and
  // stays quiet: no title, no focus move, no redirect.
  const active = useAppActive();
  // Next to Clips Funded: the shell draws the switch and the Live chip, the app badge and the Mac download host.
  const hosted = useShellHosted();
  // (Stats is the owner's alone, §117: a member's idle warm-up never asks for it)
  const { me } = useSession();
  const live = useRoute();
  const kept = useRef(active || !held ? live : held);
  if (active) kept.current = live;
  // A page whose code is still on its way: the page on screen stays until it is here, then the new one draws whole,
  // so a page change never passes through a skeleton (§20.16, §73). If its code cannot load, the page shows its error.
  const wanted = kept.current;
  const tappedKey = JSON.stringify(wanted);
  // The tap draws first, the page second (the owner, 16 Dec: "too laggy"): the menu's highlight and the tab bar change
  // in a render of their own, light enough to show on the very next frame, and the highlight's slide starts on the
  // frame after (components/Glide.tsx). Only then is the new page drawn (not as a React transition: a busy window can starve one): the slide already runs on
  // the compositor, so drawing the page never holds it up, and the page on screen stays, whole, until the new one is
  // ready (no empty frame between them). Hidden behind Clips Funded, the shell keeps up at once.
  const [nextKey, setNextKey] = useState(tappedKey);
  useLayoutEffect(() => {
    if (nextKey === tappedKey) return;
    if (!active) {
      setNextKey(tappedKey);
      return;
    }
    const go = () => setNextKey(tappedKey);
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(go);
    });
    // (a window that draws no frames, hidden or minimised, still gets its page)
    const late = setTimeout(go, 150);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(late);
    };
  }, [tappedKey, nextKey, active]);
  const next = nextKey === tappedKey ? wanted : (JSON.parse(nextKey) as Route);
  const wantedKey = nextKey;
  const code = chunkOf(next);
  const shown = useRef(next);
  const failedFor = useRef<string | null>(null);
  const [, codeArrived] = useReducer((n: number) => n + 1, 0);
  // Code that has not come in 120 ms (a first visit on a slow line): the page's own skeleton shows at once, in the new
  // page's place, instead of the old page staying while the tap seems to do nothing (§110.4).
  const [impatientFor, setImpatientFor] = useState<string | null>(null);
  if (!code || code.now() || failedFor.current === wantedKey || impatientFor === wantedKey) shown.current = next;
  useEffect(() => {
    if (!code || code.now() || !active) return;
    const id = window.setTimeout(() => setImpatientFor(wantedKey), 120);
    return () => clearTimeout(id);
  }, [code, wantedKey, active]);
  useEffect(() => {
    if (!code) return;
    if (code.now()) {
      // Its code came between this draw and now (the idle prefetch, or an earlier load): draw the page it was waiting for.
      if (JSON.stringify(shown.current) !== wantedKey) codeArrived();
      return;
    }
    let alive = true;
    code.load().then(
      () => alive && codeArrived(),
      () => {
        failedFor.current = wantedKey;
        if (alive) codeArrived();
      },
    );
    return () => {
      alive = false;
    };
  }, [code, wantedKey]);
  const route = shown.current;
  // Waiting for the next page (its code, or its turn to draw): its tab is lit already (the tap shows at once) and the
  // old page takes no taps. Its clicks are stopped here, not by making the page inert: an `inert` written on the page
  // and taken off again restyled the whole page twice per page change (70 to 190 ms in WebKit, right on the frames the
  // highlight's slide starts on).
  const waiting = JSON.stringify(route) !== tappedKey;
  const hash = useHash();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  // Compared by value: a new route object for the same page (or a jump within it) is not a page change.
  const page = JSON.stringify(route);
  // (tap to page, kept as numbers for a real-run check: lib/tabTiming.ts)
  useLayoutEffect(() => {
    if (active) pageShown();
  }, [page, active]);
  // The page change itself (§115): the new page's parts blur in the frame they are drawn. Keyed by the page's name and
  // job, so a jump within a page (Library's week, Settings' branch) does not replay it.
  const pageKey = route.name === "job" || route.name === "review" || route.name === "clip" ? `${route.name}:${JSON.stringify(route)}` : route.name;
  const playedKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    if (playedKey.current !== null && playedKey.current !== pageKey) playPageIn(main.current);
    playedKey.current = pageKey;
  }, [pageKey, active]);
  // Skeleton to content (§115): a page that opened on grey skeletons (data not here yet) blurs its real content in once,
  // when the last skeleton goes, instead of swapping hard. One watch per page change, gone after the swap or 6 s.
  useEffect(() => {
    const el = main.current;
    if (!active || !el || typeof MutationObserver === "undefined") return;
    if (!el.querySelector(".skeleton")) return;
    const watch = new MutationObserver(() => {
      if (el.querySelector(".skeleton")) return;
      watch.disconnect();
      playPageIn(el);
    });
    watch.observe(el, { childList: true, subtree: true });
    const timer = window.setTimeout(() => watch.disconnect(), 6000);
    return () => {
      watch.disconnect();
      window.clearTimeout(timer);
    };
  }, [pageKey, active]);
  // (a page this visit has shown already draws at once, its cards at rest: lib/pageSeen.ts, §107)
  if (active) notePage(`clips:${page}`);
  // (marked on the page's own <main>, written with it: draw.css stops its entrances; never on <html>, which would
  // restyle the whole document once more on every tab change)
  const again = usePageAgain(active, page);

  // The first screen is up: the main tabs' code and first calls come while the browser is idle (§73), once per visit.
  useEffect(() => {
    if (!active) return;
    preloadTabs();
    warmTabs(route, me?.role !== "member");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // The page's jump to the top waits for the new page (lib/router.ts holdPageTop): the old page never jumps up a frame
  // before the new one replaces it. Checked on every draw, since the address can change without the page changing.
  useLayoutEffect(() => {
    if (!active) return;
    holdPageTop(true);
    return () => {
      holdPageTop(false);
      if (takePageTop()) toPageTop();
    };
  }, [active]);
  useLayoutEffect(() => {
    if (active && !waiting && takePageTop()) toPageTop();
  });

  // Old one-page Settings links (`/settings#skills`, the hooks API's `?account=…`) go to their branch (§15.1).
  useLayoutEffect(() => {
    if (!active) return;
    const to = legacySettingsRedirect(location.pathname, location.search, location.hash);
    if (to) navigate(to, { replace: true });
  }, [page, hash, active]);

  // After a page change (or coming back from Clips Funded), move focus to the page so screen readers start at its
  // heading.
  useEffect(() => {
    if (!active) return;
    document.title = `${titleFor(JSON.parse(page) as Route)} · Clip Factory`;
    if (first.current) {
      first.current = false;
      // The visit's first screen keeps focus where the browser put it; Clip Factory coming on screen by a switch (kept
      // behind Clips Funded, or mounted ahead of a slide) takes it, as every later page change does.
      if (!appSwitched()) return;
    }
    // (after the new page's first paint: a focus asks the browser for the page's styles, which then fell on the tap's
    // own frames, §107)
    // A part of the new page that took the focus meanwhile (Money's Content Rewards heading, from a link to it) keeps it.
    const before = document.activeElement;
    let late = 0;
    const id = requestAnimationFrame(() => {
      late = window.setTimeout(() => {
        const now = document.activeElement;
        if (now !== before && now && now !== document.body && main.current?.contains(now)) return;
        main.current?.focus({ preventScroll: true });
      }, 0);
    });
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(late);
    };
  }, [page, active]);

  // Back on screen next to Clips Funded: a page change that waited while Clips Funded was shown happens now (a
  // campaign added, a skill saved: clipsGoLater, §45.38), else the page opens where the owner left it (its lists may
  // still be loading, so it waits for the page to grow, and lets go as soon as the owner scrolls himself, §45.36 E1).
  useEffect(() => {
    if (!active || !hosted) return;
    const at = location.pathname + location.search + location.hash;
    const go = takeParkedClipsGo();
    if (go) {
      takeClipsScroll(at);
      navigate(go.to, { replace: go.replace, force: go.force });
      return;
    }
    const y = takeClipsScroll(at);
    return y === null ? undefined : restoreScroll(y);
  }, [active, hosted]);

  // Mock mode's pretend consent pages stand alone, like the platform's real page would.
  if (route.name === "mock_oauth") return <MockConsent platform={route.platform} />;
  if (route.name === "mock_cr_consent") return <MockCrConsent />;
  // Mock builds only: the pretend bank page a connect goes to (§40.5.11). It is a whole page load, so the address says.
  if (import.meta.env.VITE_MOCK === "1" && location.pathname === "/mock-bank") return <MockBankPage />;

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {/* Lit at the kept page: a slide back from Clips Funded brings it in with its page lit (the address changes on landing). */}
      <SidebarOnce route={wanted} />
      <div className="shell">
        <header className="topbar">
          <A href="/" className="brand" aria-label="Clip Factory home">
            <ClipMark />
            <span className="brand__name">
              Clip <em>Factory</em>
            </span>
          </A>
          {hosted ? <TopBarSwitch /> : <LiveDot />}
        </header>
        <main className="main" id={active ? "main" : undefined} ref={main} tabIndex={-1} onClickCapture={waiting ? holdTap : undefined} data-page-again={again ? "" : undefined}>
          {/* One broken screen never blanks the app; moving to another page clears the error. */}
          {/* The Mac app's "send this now" banner (§38.6): in the flow, so it never covers a control. */}
          <CrSendNowOnce route={route} />
          <ErrorBoundary resetKey={page} scope="page">
            {/* Only when the shell could not wait (the very first frame): a screen whose code is still on its way shows the
                page's skeleton meanwhile (§73). */}
            <Suspense fallback={<ScreenLoading />}>
              <PageScreen route={route} search={typeof location === "undefined" ? "" : location.search} />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <TabBarOnce route={wanted} />
      <AskOnce />
      <SetupTodoOnce />
      {hosted ? null : (
        <>
          <AppBadge />
          <MacFetchHost />
        </>
      )}
    </div>
  );
}

/** The same page by value (a new route object for the same page draws nothing again). */
const sameRoute = (a: { route?: Route }, b: { route?: Route }) => a.route === b.route || JSON.stringify(a.route) === JSON.stringify(b.route);
// The shell's parts around the page, drawn again only when what they show changes: a tap's renders, and every tap in
// Clips Funded while this shell waits behind it, pass them by (§107). Their own stores still draw them as before.
const SidebarOnce = memo((p: { route?: Route }) => <Sidebar route={p.route} />, sameRoute);
const TabBarOnce = memo((p: { route?: Route }) => <TabBar route={p.route} />, sameRoute);
const CrSendNowOnce = memo(CrSendNow, sameRoute);
const AskOnce = memo(AskClipFactory);
const SetupTodoOnce = memo(SetupTodo);

/** A tap on the old page while the new one is on its way does nothing. */
function holdTap(e: ReactMouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

/** The page itself, drawn again only when its page changes (the tap's own light render passes it by). */
const PageScreen = memo(Screen, (a, b) => a.search === b.search && JSON.stringify(a.route) === JSON.stringify(b.route));

// (`search` is only there so a page that reads its own address, as the Library does, is drawn again when it changes.)
function Screen({ route }: { route: Route; search?: string }) {
  switch (route.name) {
    case "home":
      return <Home />;
    case "jobs": {
      const { Jobs } = screens.jobs.now() ?? use(screens.jobs.load());
      return <Jobs />;
    }
    case "job": {
      const { JobDetail } = screens.job.now() ?? use(screens.job.load());
      return <JobDetail key={route.jobId} jobId={route.jobId} />;
    }
    case "review": {
      const { Review } = screens.review.now() ?? use(screens.review.load());
      return <Review jobId={route.jobId} />;
    }
    case "library": {
      const { Library } = screens.library.now() ?? use(screens.library.load());
      return <Library view={route.view} week={route.week} />;
    }
    case "clip": {
      const { ClipPerformance } = screens.clip.now() ?? use(screens.clip.load());
      return <ClipPerformance key={route.clipId} clipId={route.clipId} />;
    }
    case "money": {
      const { MoneyDashboard } = screens.money.now() ?? use(screens.money.load());
      return <MoneyDashboard />;
    }
    case "stats": {
      const { StatsPage } = screens.stats.now() ?? use(screens.stats.load());
      return <StatsPage page={route.page} />;
    }
    case "settings": {
      const { Settings } = screens.settings.now() ?? use(screens.settings.load());
      return <Settings tree={route.tree} branch={route.branch} platform={route.platform ?? null} />;
    }
    case "cr_setup": {
      const { Settings } = screens.settings.now() ?? use(screens.settings.load());
      return <Settings tree="posting" branch="setup" contentRewards />;
    }
    case "getpaid": {
      const { Settings } = screens.settings.now() ?? use(screens.settings.load());
      return <Settings tree="posting" branch="getpaid" getPaid={route.place} />;
    }
    case "getpaid-bank": {
      const { Settings } = screens.settings.now() ?? use(screens.settings.load());
      return <Settings tree="posting" branch="getpaid" bank />;
    }
    case "campaigns": {
      const { CampaignsPage } = screens.campaigns.now() ?? use(screens.campaigns.load());
      return <CampaignsPage />;
    }
    case "campaigns_find": {
      const { FindPage } = screens.find.now() ?? use(screens.find.load());
      return <FindPage />;
    }
    case "campaign": {
      const { CampaignPage } = screens.campaign.now() ?? use(screens.campaign.load());
      return <CampaignPage key={route.campaignId} campaignId={route.campaignId} />;
    }
    case "skill": {
      const { Settings } = screens.settings.now() ?? use(screens.settings.load());
      return <Settings skill={{ mode: route.mode, skillId: route.skillId }} />;
    }
    case "motion_gallery":
      return MotionGallery ? (
        <Suspense fallback={null}>
          <MotionGallery />
        </Suspense>
      ) : null;
    case "get_app":
      return (
        <div className="page page--narrow">
          <GetAppPanel headingLevel={1} installedNote />
        </div>
      );
    default:
      return (
        <div className="page">
          <h1 className="sr-only">Page not found</h1>
          <Empty icon="info" title="This page does not exist" action={<LinkButton href="/" variant="primary" icon="home">Go home</LinkButton>}>
            The link may be old or have a typo. Tap Go home to start again.
          </Empty>
        </div>
      );
  }
}
