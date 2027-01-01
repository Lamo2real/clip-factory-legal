// The Clips Funded shell (docs/CONTRACTS.md §45.16.2): its own navigation and look ("an animation studio"), the
// workspace check, the Needs you bar, then the page. Only reached while Clips Funded is switched on
// (web/src/stories/flag.ts); Lamo Clips keeps its own Shell, untouched. The first time a studio opens, its setup
// (/stories/setup, §45.29) opens by itself, on its own without the navigation; after that it is one page among the
// others, reached from the dashboard's card until it is finished. Nothing of Clip Factory's own is shown here (its
// Ask, its setup to-do, its Content Rewards banner, its toasts and sounds); the shell draws what both apps share
// outside both panes (the workspace switch with the Live chip, the app badge, the Mac download host and the update
// bar), and this rail, top bar and every page leave the switch's box free (§45.38). The page title and the theme
// colour go back to Lamo Clips' when this is hidden or unmounts. With Clip Factory on screen it stays mounted behind it, hidden and inert
// (stories/pane.tsx, §45.34), so coming back shows the page exactly as it was; meanwhile it is quiet (no title, no
// focus move, no workspace check, no dashboard poll). Its workspace is picked at once from the list the switcher
// already read, and checked again in the background. Clicks and sounds follow Clips Funded's own sound setting
// (stories/prefs.ts).
import "./styles/stories.css";
import { flushSync } from "react-dom";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ApiError } from "../api/errors.ts";
import { playPageIn } from "../lib/pageIn.ts";
import { notePage, usePageAgain } from "../lib/pageSeen.ts";
import { appSwitched, onDockRoom, setStoriesWorkspaceShown, setSwitchBare } from "../app/shell.ts";
import { TopBarSwitch } from "../app/WorkspaceDock.tsx";
import { trapTab } from "../components/Sheet.tsx";
import { useToast } from "../components/Toasts.tsx";
import { Glide } from "../components/Glide.tsx";
import { A } from "../components/ui.tsx";
import { STORIES_BRAND, WorkspaceMark, WorkspaceWordmark } from "../components/WorkspaceMark.tsx";
import { holdPageTop, navigate, takePageTop, toPageTop, useHash } from "../lib/router.ts";
import { loadStoriesApi, setStoriesApi, storiesApiLoaded } from "./api/client.ts";
import { GlideCalm } from "../components/Glide.tsx";
import { AWAY_RAN_OUT, takeParkedStoriesAway, takeParkedStoriesForce, takeParkedStoriesGo, useAppPane } from "./pane.tsx";
import { THEME_COLOUR, useStoriesBackground } from "./look.ts";
import { Count } from "./glass/index.ts";
import { IconTile } from "./glass/reel/index.ts";
import { useStNav } from "./nav.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { followStoriesClicks, storiesReduceMotion } from "./prefs.ts";
import type { StoriesApi, StoriesConfig, Workspace } from "./api/types.ts";
import { noteHelperComputer } from "../lib/helperComputer.ts";
import { storiesHref, type StoriesPage } from "./routes.ts";
import { CarsScreen } from "./screens/Cars.tsx";
import { CharactersScreen } from "./screens/Characters.tsx";
import { ChatScreen } from "./screens/Chat.tsx";
import { ConnectionsScreen } from "./screens/Connections.tsx";
import { ConnectionScreen } from "./screens/SocialPlatform.tsx";
import { DashboardScreen } from "./screens/Dashboard.tsx";
import { IdeasScreen } from "./screens/Ideas.tsx";
import { LibraryScreen } from "./screens/Library.tsx";
import { ProductionScreen } from "./screens/Production.tsx";
import { ReferencesScreen } from "./screens/References.tsx";
import { ReviewScreen } from "./screens/Review.tsx";
import { SeriesScreen } from "./screens/Series.tsx";
import { SettingsScreen } from "./screens/Settings.tsx";
import { SetupScreen } from "./screens/Setup.tsx";
import { WorkspaceArt } from "./studio/art.tsx";
import type { StoriesScreenProps } from "./screens/types.ts";
import { NeedsYouBar, refreshOnboarding, StBoundary, StEmpty, StError, StIcon, StLinkButton, StLoading, useDashboard, type StIconName } from "./ui.tsx";
import {
  onChoiceChange,
  rememberStoriesPath,
  restoreScroll,
  serverWorkspaces,
  setKnownWorkspaces,
  setStoriesPrefs,
  storiesPrefs,
  storiesTitle,
  takeStoriesScroll,
  wantedStoriesWorkspace,
} from "./workspace.ts";

/** Where a page sits in the sidebar (§101 S13): Dashboard on top, then Make, Check and Talk, then the studio's own. */
type NavGroup = "top" | "make" | "check" | "talk" | "own";

interface NavItem {
  label: string;
  /** A shorter word where the 80 px rail has no room for the whole name (its full name stays in its tip and label). */
  short?: string;
  icon: StIconName;
  page: StoriesPage;
  match: StoriesPage["name"][];
  group: NavGroup;
}

const NAV: NavItem[] = [
  { label: "Dashboard", short: "Home", icon: "home", page: { name: "dashboard" }, match: ["dashboard"], group: "top" },
  { label: "Ideas", icon: "bulb", page: { name: "ideas" }, match: ["ideas"], group: "make" },
  { label: "Characters", short: "Cast", icon: "face", page: { name: "characters" }, match: ["characters", "character", "character_new"], group: "make" },
  // The vehicles' own place, right under Characters (§45.42.10, the owner: "where are cars? i need cars as well";
  // shown as Vehicles since §45.47, the page names stay).
  { label: "Vehicles", icon: "car", page: { name: "cars" }, match: ["cars", "car_new", "car", "car_draft", "engine_sounds"], group: "make" },
  { label: "Production", short: "Make", icon: "clapper", page: { name: "production" }, match: ["production", "production_new", "production_story"], group: "make" },
  { label: "Series", icon: "folder", page: { name: "series" }, match: ["series", "series_one"], group: "make" },
  { label: "Review", icon: "screen", page: { name: "review" }, match: ["review", "review_story"], group: "check" },
  { label: "Library", icon: "boxes", page: { name: "library", kind: null, storyId: null }, match: ["library"], group: "check" },
  { label: "Chat", icon: "chat", page: { name: "chat" }, match: ["chat", "chat_conv"], group: "talk" },
  { label: "References", short: "Refs", icon: "film", page: { name: "references" }, match: ["references", "reference"], group: "talk" },
  { label: "Social accounts", short: "Social", icon: "plug", page: { name: "connections", platform: null, result: null, ws: null }, match: ["connections", "connection"], group: "own" },
  { label: "Settings", icon: "sliders", page: { name: "settings", section: "ai" }, match: ["settings", "setup"], group: "own" },
];

/** The sidebar's section names (mono captions, never read twice: each page says its own name). */
const GROUP_NAME: Partial<Record<NavGroup, string>> = { make: "Make", check: "Check", talk: "Talk" };

const byName = (name: StoriesPage["name"]) => NAV.find((n) => n.page.name === name)!;

/**
 * The name a page's link is read by when it shows a shorter word: it starts with the word on screen (WCAG 2.5.3, so
 * saying "Home" works), then the page's full name. None when the word is the whole name.
 */
export function shortName(word: string, label: string): string | undefined {
  if (word === label) return undefined;
  return label.toLowerCase().startsWith(word.toLowerCase()) ? label : `${word}, ${label}`;
}

/**
 * The phone's tabs (§101 S13, ADR-169): Home, Ideas, Make, Review and More, each an icon over its word since the light
 * look (§115.6, as Clip Factory's bar; icons only from §106 until then). The aria-label starts with the word on screen.
 * Chat is the round button at the end of the bar (where Clip Factory had Ask), and More holds every other page, so all
 * twelve stay one or two taps away.
 */
const TABS: { item: NavItem; word: string }[] = [
  { item: byName("dashboard"), word: "Home" },
  { item: byName("ideas"), word: "Ideas" },
  { item: byName("production"), word: "Make" },
  { item: byName("review"), word: "Review" },
];
const CIRCLE = byName("chat");
const MORE = NAV.filter((n) => n !== CIRCLE && !TABS.some((t) => t.item === n));

/** A tab's name for screen readers: its word first (so saying "Home" works), then the page's full name. */
export const tabName = (word: string, label: string) => shortName(word, label) ?? label;

/** A More tile's word: the whole name, or the rail's short word where the whole one would need two lines. */
export const tileWord = (item: { label: string; short?: string }) => (item.label.length > 11 && item.short ? item.short : item.label);

/** How long the rail's and the tab bar's highlight takes from the old page to the new one, slow in, slow out (as Clip
 * Factory's menu, components/Nav.tsx NAV_GLIDE_MS, §103). */
export const ST_NAV_GLIDE_MS = 300;

/** Where every page is in each nav (for the checks, test/storiesReelNav.test.ts). */
export const NAV_PLAN = {
  sidebar: NAV.map((n) => ({ label: n.label, group: n.group, rail: n.short ?? n.label })),
  tabs: [...TABS.map((t) => t.word), "More"],
  circle: CIRCLE.label,
  more: MORE.map((n) => n.label),
  tiles: MORE.map((n) => tileWord(n)),
} as const;

/**
 * The first time (§45.29): a studio whose setup has not started (nothing done, nothing skipped, not finished) and
 * that has not opened its setup on this device yet. Only from the dashboard, the page the switch lands on first:
 * an OAuth return or a link to another page is never taken away.
 */
export function opensSetup(
  page: StoriesPage,
  ws: string,
  o: {
    done: number;
    finishedAt: string | null;
    steps: { state: string }[];
  } | null,
  shown: readonly string[],
): boolean {
  if (page.name !== "dashboard" || !o || o.finishedAt || shown.includes(ws)) return false;
  return o.done === 0 && o.steps.every((s) => s.state === "todo");
}

/** Picks the workspace to show: a checked id from the server's own list, never one taken from the address alone. */
export function pickWorkspace(list: Workspace[], wanted: string | null): string | null {
  const stories = list.filter((w) => w.workspaceType === "stories");
  if (wanted && stories.some((w) => w.workspaceId === wanted)) return wanted;
  return stories[0]?.workspaceId ?? null;
}

/**
 * The workspace to open (§45.16.2): the callback's `?ws=` when it is one of the owner's Clips Funded workspaces, else
 * the last one used on this device when it still is one, else the first.
 */
export function chooseWorkspace(list: Workspace[], fromAddress: string | null, last: string | null, skip: readonly string[] = []): string | null {
  const usable = list.filter((w) => !skip.includes(w.workspaceId));
  const stories = usable.filter((w) => w.workspaceType === "stories").map((w) => w.workspaceId);
  if (fromAddress && stories.includes(fromAddress)) return fromAddress;
  return pickWorkspace(usable, last);
}

const GONE = Symbol.for("cf.stories.watched");

/** "We could not find that workspace." on a workspace call: the list is asked again once and another one is used. */
export function isWorkspaceGone(e: unknown): boolean {
  return e instanceof ApiError && e.code === "not_found" && /could not find that workspace/i.test(e.message);
}

/** Who hears about a workspace that is gone: the mounted StoriesApp (none while Lamo Clips is on screen). */
let onGone: ((ws: string) => void) | null = null;

/** Wraps the client (once) so every screen's call that finds its workspace gone tells the shell. */
export function watchWorkspace(api: StoriesApi): StoriesApi {
  if ((api as unknown as Record<symbol, boolean>)[GONE]) return api;
  const out: Record<string | symbol, unknown> = { [GONE]: true };
  for (const [key, fn] of Object.entries(api)) {
    if (typeof fn !== "function") continue;
    out[key] = (...args: unknown[]) =>
      (fn as (...a: unknown[]) => Promise<unknown>).apply(api, args).catch((e: unknown) => {
        if (key !== "listWorkspaces" && typeof args[0] === "string" && isWorkspaceGone(e)) onGone?.(args[0]);
        throw e;
      });
  }
  return out as unknown as StoriesApi;
}

function Screen(props: StoriesScreenProps) {
  switch (props.page.name) {
    case "dashboard":
      return <DashboardScreen {...props} />;
    case "ideas":
      return <IdeasScreen {...props} />;
    case "characters":
    case "character":
    case "character_new":
      return <CharactersScreen {...props} />;
    case "cars":
    case "car_new":
    case "car":
    case "car_draft":
    case "engine_sounds":
      return <CarsScreen {...props} />;
    case "production":
    case "production_new":
    case "production_story":
      return <ProductionScreen {...props} />;
    case "review":
    case "review_story":
      return <ReviewScreen {...props} />;
    case "library":
      return <LibraryScreen {...props} />;
    case "series":
    case "series_one":
      return <SeriesScreen {...props} />;
    case "connections":
      return <ConnectionsScreen {...props} />;
    case "connection":
      return <ConnectionScreen {...props} />;
    case "settings":
      return <SettingsScreen {...props} />;
    case "chat":
    case "chat_conv":
      return <ChatScreen {...props} />;
    case "references":
    case "reference":
      return <ReferencesScreen {...props} />;
    case "setup":
      return <SetupScreen {...props} />;
    default:
      return (
        <section className="st-page">
          <h1 className="sr-only">We could not find that page</h1>
          <StEmpty
            mood="think"
            tone="sky"
            title="We could not find that page"
            action={
              <StLinkButton href={storiesHref({ name: "dashboard" })} main>
                Go to the dashboard
              </StLinkButton>
            }
          >
            The link may be old or have a typo.
          </StEmpty>
        </section>
      );
  }
}

/** The brand in the rail and the phone top bar: Clip Factory's mark in Stories' colours and "Clips Funded". */
function Brand() {
  return (
    <A href="/stories" className="st-brand" aria-label={`${STORIES_BRAND} dashboard`}>
      <WorkspaceMark className="st-brand__mark" />
      <WorkspaceWordmark className="st-brand__name" />
    </A>
  );
}

/** The waiting count on Review (stories ready to watch or needing a check). */
function ReviewCount({ ws }: { ws: string | null }) {
  return ws ? <ReviewCountFor ws={ws} /> : null;
}

function ReviewCountFor({ ws }: { ws: string }) {
  const { data } = useDashboard(ws);
  const n = (data?.counts.review ?? 0) + (data?.counts.needsCheck ?? 0);
  if (n <= 0) return null;
  return (
    <span className="st-count" aria-label={`${n} waiting`}>
      {/* It counts to a new number (§79 C1); the label says it at once. */}
      {n > 99 ? "99+" : <Count value={n} />}
    </span>
  );
}

/** Below this width the sheets sit at the bottom of the screen, where the toasts are too. */
const PHONE_MAX = 767;
/** The action bars of Clips Funded's sheets (the studio's and the chat's). */
const SHEET_BARS = ".st-s-sheet__actions, .st-chat-sheet__actions";

/**
 * How far above the bottom of the window the toasts go so they clear an open sheet's buttons on a phone (its action
 * bar's top, plus 8 px of air); 0 when no sheet is open, on wider screens, or for a bar that is not on screen.
 */
export function toastLift(bar: Pick<HTMLElement, "getBoundingClientRect"> | null, width: number, height: number): number {
  if (!bar || width > PHONE_MAX) return 0;
  const r = bar.getBoundingClientRect();
  const top = landedTop(bar, r.top);
  if (r.height <= 0 || top >= height) return 0;
  return Math.max(0, Math.round(height - top + 8));
}

/**
 * Where an element's top is once it has landed: a sheet and its button bar lift into place (a translateY that eases
 * to 0, draw.css), so the move still running on it and on its parents is taken off. The toasts then go where the
 * buttons end up, never where they are passing through.
 */
function landedTop(el: Pick<HTMLElement, "getBoundingClientRect">, top: number): number {
  if (typeof HTMLElement === "undefined" || !(el instanceof HTMLElement) || typeof DOMMatrixReadOnly === "undefined") return top;
  let landed = top;
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    const t = getComputedStyle(node).transform;
    if (t && t !== "none") landed -= new DOMMatrixReadOnly(t).m42;
  }
  return landed;
}

/**
 * While Clips Funded is on screen: the page's toasts (global, Clip Factory's own stack) are lifted above an open
 * sheet's action bar on phones. It sets `st-toasts-up` and `--st-toast-lift` on the page's body, which only Lamo
 * Stories' own stylesheet reads, and takes both away when the sheet closes or Clips Funded is hidden.
 */
function useToastLift(root: { current: HTMLElement | null }, active: boolean): void {
  useEffect(() => {
    const box = root.current;
    if (!active || !box || typeof window === "undefined") return;
    const body = document.body;
    let frame = 0;
    const measure = () => {
      const lift = toastLift(box.querySelector<HTMLElement>(SHEET_BARS), window.innerWidth, window.innerHeight);
      body.classList.toggle("st-toasts-up", lift > 0);
      if (lift > 0) body.style.setProperty("--st-toast-lift", `${lift}px`);
      else body.style.removeProperty("--st-toast-lift");
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const mo = new MutationObserver(soon);
    mo.observe(box, { childList: true, subtree: true });
    window.addEventListener("resize", soon);
    // A sheet rises into place: measured again once it is there.
    box.addEventListener("animationend", soon);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener("resize", soon);
      box.removeEventListener("animationend", soon);
      body.classList.remove("st-toasts-up");
      body.style.removeProperty("--st-toast-lift");
    };
  }, [root, active]);
}

/**
 * More (phones, §106): the other pages in a small menu standing just above the tab bar's row, sized to its seven tiles
 * (two rows of four), never a half-screen sheet. It acts as a modal dialog (§96): focus moves to its first page, Tab
 * stays inside, Escape closes it and gives focus back to the More button (`back`). A tap on the shade closes it too.
 * Each page is an icon tile with its word under it on one line, all there at once (no stagger, as a recap row).
 */
function MoreSheet({ on, onClose }: { on: (item: NavItem) => boolean; onClose: (back: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".st-more__item")?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="st-more"
      id="st-more"
      role="dialog"
      aria-modal="true"
      aria-label="More pages"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose(true);
          return;
        }
        trapTab(e, box.current);
      }}
    >
      {/* A sheet's order (draw.css): the shade leads, then the sheet lifts into place, its pages with it. */}
      <button type="button" className="st-more__shade fade-in fade-in--scrim" aria-label="Close" tabIndex={-1} onClick={() => onClose(false)} />
      <ul className="st-more__sheet st-glass st-glass--float lift-in seq-surface">
        {MORE.map((item) => (
          <li key={item.label}>
            <A
              href={storiesHref(item.page)}
              className={`st-more__item${on(item) ? " is-active" : ""}`}
              data-press=""
              aria-current={on(item) ? "page" : undefined}
              aria-label={tileWord(item) === item.label ? undefined : item.label}
            >
              <IconTile size={40}>
                <StIcon name={item.icon} size={22} />
              </IconTile>
              <span className="st-more__label">{tileWord(item)}</span>
            </A>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The fold button's mark: a panel with its menu column (open) or three lines (folded), the shell's own two shapes. */
function FoldMark({ open }: { open: boolean }) {
  return (
    <svg className="st-icon" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={open ? "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16" : "M4 7h16M4 12h16M4 17h16"} />
    </svg>
  );
}

/**
 * The pages of the sidebar and the rail (§101 S13): one row per page, an icon tile, its word, Review's waiting count, and
 * the accent dot left of the chosen page's tile, under the sliding lens. Open (252 px) the pages stand in their
 * sections; folded (the 80 px rail) each word stands under its tile, a short one where the whole name has no room.
 */
function NavList({ full, on, ws, listRef, id, tabAfter }: { full: boolean; on: (item: NavItem) => boolean; ws: string | null; listRef?: { current: HTMLUListElement | null }; id: string; tabAfter?: boolean }) {
  return (
    // For the keyboard the shell's switch comes right after the rail's list, where it is drawn (data-ws-tab-after).
    <ul className="st-rail__list" id={id} data-ws-tab-after={tabAfter ? "" : undefined} ref={listRef}>
      <Glide active=".st-rail__item.is-active" className="glide--st-rail" as="li" ms={ST_NAV_GLIDE_MS} />
      {NAV.map((item, i) => {
        const group = item.group !== NAV[i - 1]?.group ? item.group : null;
        const word = !full && item.short ? item.short : item.label;
        return (
          <Fragment key={item.label}>
            {group && i > 0 ? (
              <li className="st-rail__group" aria-hidden="true">
                {GROUP_NAME[group] ?? ""}
              </li>
            ) : null}
            <li>
              <A
                href={storiesHref(item.page)}
                data-send-target={item.page.name === "production" ? "production" : undefined}
                className={`st-rail__item${on(item) ? " is-active" : ""}`}
                aria-current={on(item) ? "page" : undefined}
                aria-label={shortName(word, item.label)}
                data-tip={word !== item.label ? item.label : undefined}
              >
                <span className="st-rail__dot" aria-hidden="true" />
                <IconTile size={28}>
                  <StIcon name={item.icon} size={16} />
                </IconTile>
                <span className="st-rail__label">{word}</span>
                {item.label === "Review" ? <ReviewCount ws={ws} /> : null}
              </A>
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}

/**
 * On a tablet the rail's fold button opens the whole sidebar over the page, as a sheet with a shade (§101 S13): a modal
 * dialog (focus inside, Escape or the shade closes it, focus goes back to the fold button). Picking a page closes it.
 */
function RailSheet({ on, ws, onClose }: { on: (item: NavItem) => boolean; ws: string | null; onClose: (back: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".st-rail__item.is-active, .st-rail__item")?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="st-railsheet"
      role="dialog"
      aria-modal="true"
      aria-label="Clips Funded pages"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose(true);
          return;
        }
        trapTab(e, box.current);
      }}
    >
      <button type="button" className="st-railsheet__shade fade-in fade-in--scrim" aria-label="Close" tabIndex={-1} onClick={() => onClose(false)} />
      <nav className="st-rail st-railsheet__panel st-glass st-glass--float lift-in seq-surface" aria-label="Clips Funded">
        <div className="st-rail__top">
          <button type="button" className="st-rail__fold" data-press="" aria-label="Hide menu" aria-expanded="true" onClick={() => onClose(true)}>
            <FoldMark open />
          </button>
          <Brand />
        </div>
        <NavList full on={on} ws={ws} id="st-railsheet-list" />
      </nav>
    </div>
  );
}

/** A tap on the old page while the new one is on its way does nothing. */
function holdTap(e: ReactMouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

/** The workspace the switcher's list already names (null until the server answered this visit). */
function quickWorkspace(fromAddress: string | null): string | null {
  const list = serverWorkspaces();
  return list ? chooseWorkspace(list, fromAddress, wantedStoriesWorkspace()) : null;
}

export function StoriesApp({ page }: { page: StoriesPage }) {
  // Its sliding highlights follow Clips Funded's own calm-motion switch, never Clip Factory's once it has its own.
  return (
    <GlideCalm.Provider value={storiesReduceMotion}>
      <StoriesShell page={page} />
    </GlideCalm.Provider>
  );
}

function StoriesShell({ page }: { page: StoriesPage }) {
  // On screen (Clip Factory's shell may stay mounted behind it, and this one behind Clip Factory: stories/pane.tsx).
  const { active } = useAppPane();
  const fromAddress = page.name === "connections" || page.name === "connection" ? page.ws : null;
  const [chosen, setWs] = useState<string | null>(() => quickWorkspace(fromAddress));
  // The screens draw once the client is loaded (a small import): the workspace can be known at once from the list
  // kept on the device (§72), before the client is there, and a screen's first call must not fail for that.
  const [apiReady, setApiReady] = useState(storiesApiLoaded);
  useEffect(() => {
    if (apiReady) return;
    let live = true;
    void loadStoriesApi().then(() => live && setApiReady(true));
    return () => {
      live = false;
    };
  }, [apiReady]);
  const ws = apiReady ? chosen : null;
  // Mounted ahead of a slide, hidden behind Clip Factory (stories/pane.tsx), its workspace was chosen then. Coming on
  // screen it opens the one the switcher picked since (§45.35 D19: Studio 3 from a list of four), chosen in this same
  // render, so nothing on screen remembers the old one first (the remembering below would write it back as the choice).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    const quick = active ? quickWorkspace(fromAddress) : null;
    if (quick && quick !== chosen) setWs(quick);
  }
  const [problem, setProblem] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  // Which nav this window gets (the shell's choice, stories/nav.ts), and whether the left column is folded: by the one
  // remembered choice Clip Factory's sidebar reads too (prefs.sidebarCollapsed), because the shell's switch is drawn
  // over both and follows that one value (app/WorkspaceDock.tsx), so it is the same size over both columns (§45.38 S1,
  // S2). Until the owner folds or opens it himself it follows the window as Clip Factory's does (components/Nav.tsx,
  // §98.3 N4): folded on the rail, open on a computer. Before paint, so it never shows the other.
  const nav = useStNav();
  const { sidebarCollapsed, sidebarChosen } = usePrefs();
  useLayoutEffect(() => {
    if (sidebarChosen || nav === "tabbar") return;
    const fold = nav === "rail";
    if (fold !== sidebarCollapsed) setPrefs({ sidebarCollapsed: fold });
  }, [nav, sidebarChosen, sidebarCollapsed]);
  const folded = nav !== "tabbar" && sidebarCollapsed;
  const [railSheet, setRailSheet] = useState(false);
  const foldButton = useRef<HTMLButtonElement>(null);
  /** The setup opened by itself: it shows on its own until the owner leaves it. */
  const [alone, setAlone] = useState(false);
  const tried = useRef<Set<string>>(new Set());
  const helperRead = useRef<Set<string>>(new Set());
  const main = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const hash = useHash();
  const toast = useToast();
  const pageKey = JSON.stringify(page);
  // The tap draws first, the page second (§106, as Clip Factory's shell, §103; the owner, 16 Dec: "too laggy... I want
  // it to be smooth"): the rail's or the tab bar's highlight changes in a light render of its own and starts its slide
  // on the next frame, and only then is the new page drawn, two frames on (or 150 ms on, for a window that draws no
  // frames). The old page stays whole on screen until then and takes no taps, so there is never an empty frame or a
  // jump between the two. Hidden behind Clip Factory it keeps up at once.
  const [drawnKey, setDrawnKey] = useState(pageKey);
  useLayoutEffect(() => {
    if (drawnKey === pageKey) return;
    if (!active || typeof requestAnimationFrame !== "function") {
      setDrawnKey(pageKey);
      return;
    }
    const go = () => setDrawnKey(pageKey);
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(go);
    });
    const late = setTimeout(go, 150);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(late);
    };
  }, [pageKey, drawnKey, active]);
  const drawn = drawnKey === pageKey ? page : (JSON.parse(drawnKey) as StoriesPage);
  const waiting = drawnKey !== pageKey;
  // (a page this visit has shown already draws at once, its cards at rest: lib/pageSeen.ts, §107)
  if (active) notePage(`stories:${drawnKey}`);
  // (marked on the page's own <main>, written with it: draw.css stops its entrances)
  const again = usePageAgain(active, drawnKey);
  // The page change (§115.7, lib/pageIn.ts, as Clip Factory's shell): the new page's parts sharpen in the frame they are
  // drawn. Keyed by the page's name, so a jump within a page (a Settings section, a conversation) does not replay it.
  const playKey = drawn.name === "chat_conv" ? "chat" : drawn.name;
  const playedKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    if (playedKey.current !== null && playedKey.current !== playKey) playPageIn(main.current);
    playedKey.current = playKey;
  }, [playKey, active]);
  // A page change's jump to the top waits for the new page (lib/router.ts holdPageTop), so the old page never jumps up a
  // frame before the new one replaces it.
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
  // The background behind the glass (Stories › Settings › Look, the glass contract): data-look and the veils on the root.
  useStoriesBackground(root, active);

  const check = useCallback(
    async (skip: string[] = []) => {
      const api = await loadStoriesApi();
      const list = await api.listWorkspaces();
      setKnownWorkspaces(list);
      const id = chooseWorkspace(list, fromAddress, wantedStoriesWorkspace(), skip);
      // Mac or PC (lib/helperComputer.ts), read early while this workspace's helper posts, so every page says it right.
      const config = list.find((w) => w.workspaceId === id)?.configuration as Partial<StoriesConfig> | undefined;
      if (id && config?.tiktokMac?.on && !helperRead.current.has(id)) {
        helperRead.current.add(id);
        void Promise.resolve()
          .then(() => api.macStatus(id))
          .then((s) => noteHelperComputer(s.helper))
          .catch(() => undefined);
      }
      return id;
    },
    [fromAddress],
  );

  // The workspace check (§45.16.2, §45.34): at once from the list the switcher already read, then the server's list
  // again in the background, which wins when it disagrees (before the first screen when there is no list yet).
  // listWorkspaces also makes "Clips Funded" on first use. While Clip Factory is on screen it rests; coming back
  // checks again.
  useEffect(() => {
    if (!active) return;
    let live = true;
    const run = () => {
      const quick = quickWorkspace(fromAddress);
      if (quick) {
        setWs(quick);
        setProblem(null);
      }
      check()
        .then((id) => {
          if (!live) return;
          if (id) {
            setWs(id);
            setProblem(null);
          } else setProblem("Clips Funded is not ready yet. Try again in a minute.");
        })
        .catch(() => live && !quick && setProblem("Clips Funded could not load. Check that you are online, then try again."));
    };
    run();
    // The switcher picked another Clips Funded workspace: check again.
    const off = onChoiceChange(run);
    return () => {
      live = false;
      off();
    };
  }, [check, active, fromAddress]);

  // A screen found its workspace gone: ask for the list once more and use another one (once per id).
  useEffect(() => {
    let live = true;
    void loadStoriesApi().then((api) => {
      const watched = watchWorkspace(api);
      if (watched !== api) setStoriesApi(watched);
    });
    onGone = (gone) => {
      if (tried.current.has(gone)) return;
      tried.current.add(gone);
      void check([...tried.current])
        .then((id) => {
          if (!live) return;
          if (id) setWs(id);
          else setProblem("We could not find that workspace. Tap Try again.");
        })
        .catch(() => live && setProblem("Clips Funded could not load. Check that you are online, then try again."));
    };
    return () => {
      live = false;
      onGone = null;
    };
  }, [check]);

  // Every Clips Funded page is where switching back lands, and the shell's switch marks the workspace shown.
  useEffect(() => {
    if (active && ws) rememberStoriesPath(location.pathname + location.search + location.hash, ws);
  }, [ws, pageKey, hash, active]);
  useEffect(() => {
    if (active) setStoriesWorkspaceShown(ws);
  }, [ws, active]);

  // The first time this studio opens, its setup opens by itself (once per studio on this device).
  const pageName = page.name;
  useEffect(() => {
    if (!active || !ws || pageName !== "dashboard") return;
    let live = true;
    void refreshOnboarding(ws).then((o) => {
      if (!live || !opensSetup({ name: "dashboard" }, ws, o, storiesPrefs().setupShown)) return;
      setStoriesPrefs({ setupShown: [...storiesPrefs().setupShown, ws] });
      setAlone(true);
      navigate("/stories/setup", { replace: true });
    });
    return () => {
      live = false;
    };
  }, [ws, pageName, active]);
  useEffect(() => {
    if (pageName !== "setup") setAlone(false);
  }, [pageName]);

  // Its own theme colour and title while on screen, given back when it is hidden or leaves.
  useLayoutEffect(() => {
    if (!active) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const colour = meta?.getAttribute("content") ?? null;
    const title = document.title;
    meta?.setAttribute("content", THEME_COLOUR);
    return () => {
      if (meta && colour !== null) meta.setAttribute("content", colour);
      document.title = title;
    };
  }, [active]);

  // The tab title names the page ("Ideas · Clips Funded · Clip Factory", as App.tsx's titleFor does).
  useEffect(() => {
    if (active) document.title = `${storiesTitle(JSON.parse(pageKey) as StoriesPage)} · Clip Factory`;
  }, [pageKey, active]);

  // After a page change (or coming back from Clip Factory), focus moves to the page so screen readers start at its
  // heading.
  useEffect(() => {
    if (!active) return;
    if (first.current) {
      first.current = false;
      // The visit's first screen keeps focus where the browser put it; Clips Funded coming on screen by a switch (its
      // first slide in included) takes it, as every later page change does.
      if (!appSwitched()) return;
    }
    // (after the new page's first paint: a focus asks the browser for the page's styles, which then fell on the tap's
    // own frames, §107)
    let late = 0;
    const id = requestAnimationFrame(() => {
      late = window.setTimeout(() => main.current?.focus({ preventScroll: true }), 0);
    });
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(late);
    };
  }, [pageKey, active]);
  useEffect(() => {
    setMore(false);
    setRailSheet(false);
  }, [pageKey]);
  // The window turned or was resized into another nav: a sheet of the old one closes.
  useEffect(() => {
    if (nav !== "tabbar") setMore(false);
    if (nav !== "rail" || !folded) setRailSheet(false);
  }, [nav, folded]);

  // Clicks follow Clips Funded's own sound setting while it is on screen.
  useEffect(() => (active ? followStoriesClicks() : undefined), [active]);

  // Back on screen: a move to another site that waited while Clip Factory was shown goes now (Connect's sign-in page,
  // stories/pane.tsx storiesAwayLater), a page change that waited happens now (storiesGoLater), else the page opens
  // where the window was when the owner switched away.
  useEffect(() => {
    if (!active) return;
    const away = takeParkedStoriesAway();
    if (away && !away.expired) {
      location.assign(away.url);
      return;
    }
    // Its sign-in state ran out while Clip Factory was on screen: opening it would only end in a refusal.
    if (away) toast.info(AWAY_RAN_OUT);
    const at = location.pathname + location.search + location.hash;
    const to = takeParkedStoriesGo();
    const force = takeParkedStoriesForce();
    if (to) {
      takeStoriesScroll(at);
      navigate(to, { replace: true, force });
      return;
    }
    const y = takeStoriesScroll(at);
    return y === null ? undefined : restoreScroll(y);
  }, [active, toast]);

  // On phones the toasts sit above an open sheet's buttons, never over them (§45.35 D21).
  useToastLift(root, active);

  const on = (item: NavItem) => item.match.includes(page.name);
  const moreOn = MORE.some(on);
  const solo = alone && page.name === "setup";
  // On a computer the shell's switch is drawn over the rail; on its own Setup there is none, so the page tells the shell
  // while it is on screen, and the shell's switch carries a plate of its own there (app/shell.ts setSwitchBare).
  useLayoutEffect(() => {
    if (!active || !solo) return;
    setSwitchBare(true);
    return () => setSwitchBare(false);
  }, [active, solo]);

  // A short window: the rail's list of pages stops above the shell's switch and scrolls; the chosen page is always
  // scrolled into its view (the switch never covers a page, and the chosen one is never cut off at the list's end).
  const railList = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = railList.current;
    if (!list) return;
    // A fade at the list's foot while there are pages below the view (§96); none once the last is in view.
    const fade = () => list.classList.toggle("has-more", list.scrollTop + list.clientHeight < list.scrollHeight - 1);
    const show = () => {
      fade();
      const item = list.querySelector<HTMLElement>(".st-rail__item.is-active");
      if (!item || list.scrollHeight <= list.clientHeight) return;
      // A row pinned at the foot (st-frame.css, a short window) is always in view; the others scroll to above the two.
      const row = item.closest("li");
      if (row && getComputedStyle(row).position === "sticky") return;
      const pinned = parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0;
      const box = list.getBoundingClientRect();
      const at = item.getBoundingClientRect();
      const top = at.top - box.top + list.scrollTop;
      const bottom = at.bottom - box.top + list.scrollTop;
      if (top >= list.scrollTop && bottom <= list.scrollTop + list.clientHeight - pinned) return;
      list.scrollTop = Math.max(0, bottom - list.clientHeight + Math.max(6, pinned));
      fade();
    };
    show();
    // The list's room changes after the first paint (the shell lays out its switch, the fonts arrive, the window
    // is resized): the chosen page stays in view. The shell's dock and the fonts are followed in the very task they
    // change the room: a ResizeObserver only hears a change on the next frame drawn, which on a slow machine (CI's
    // software paint under the glass) came hundreds of ms later, and until then the chosen page sat cut off at the
    // list's end (Settings at 1280 x 830, once a row of the shell's foot arrived and the dock took 41 px more room).
    const offDock = onDockRoom(show);
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    fonts?.addEventListener?.("loadingdone", show);
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(show) : null;
    watch?.observe(list);
    list.addEventListener("scroll", fade, { passive: true });
    return () => {
      list.removeEventListener("scroll", fade);
      offDock();
      fonts?.removeEventListener?.("loadingdone", show);
      watch?.disconnect();
    };
  }, [page.name, solo, nav, folded]);

  // The folded rail on a tablet opens as a sheet over the page; anywhere else the button folds or opens the column, the
  // owner's own choice from then on (as Clip Factory's sidebar remembers it).
  const sheet = nav === "rail" && folded;
  const foldLabel = folded ? "Show menu" : "Hide menu";
  const fold = () => {
    if (sheet) setRailSheet(true);
    else setPrefs({ sidebarCollapsed: !sidebarCollapsed, sidebarChosen: true });
  };

  return (
    <div ref={root} className={`stories-app${solo ? " is-alone" : ""}`} data-ws={ws ?? undefined} data-st-nav={nav} data-st-fold={folded ? "" : undefined}>
      <a className="st-skip" href="#main">
        Skip to content
      </a>
      {solo ? null : (
        <nav className={`st-rail st-glass${folded ? " is-folded" : ""}`} aria-label="Clips Funded">
          <div className="st-rail__top">
            {/* The same fold button in the same place as Clip Factory's sidebar: the shell's switch can sit beside it. */}
            <button
              type="button"
              ref={foldButton}
              className="st-rail__fold"
              data-press=""
              aria-label={foldLabel}
              aria-expanded={sheet ? railSheet : !folded}
              aria-controls={sheet ? undefined : "st-rail-list"}
              data-tip={foldLabel}
              onClick={fold}
            >
              <FoldMark open={!folded} />
            </button>
            <Brand />
          </div>
          <NavList full={!folded} on={on} ws={ws} listRef={railList} id="st-rail-list" tabAfter />
          {/* The shell's workspace switch and Live chip sit here, over the rail (app/WorkspaceDock.tsx): the list of
              pages stops above them. */}
          <div className="st-rail__foot" aria-hidden="true" />
        </nav>
      )}
      <div className="st-frame">
        {/* The phone top bar: the brand at the left, the shell's switch at the right, on the stage with no band (a
            backing plate for its words only over a picture or the desktop, where they need one). */}
        <header className="st-top st-plate">
          <Brand />
          <TopBarSwitch />
        </header>
        <main
          className="st-main"
          id={active ? "main" : undefined}
          ref={main}
          tabIndex={-1}
          onClickCapture={waiting ? holdTap : undefined}
          // The page drawn now (a frame or two after the address on a tap): what checks wait for.
          data-st-page={storiesHref(drawn)}
          data-page-again={again ? "" : undefined}
        >
          {/* The Dashboard shows Needs you as its own first tile, so the bar is not on it a second time (§96). */}
          {ws && !solo && drawn.name !== "dashboard" ? <NeedsYouBar ws={ws} here={storiesHref(drawn)} /> : null}
          {problem ? (
            <section className="st-page">
              <h1 className="sr-only">Clips Funded</h1>
              <StError message={problem} onRetry={() => location.reload()} />
            </section>
          ) : ws ? (
            <StBoundary resetKey={drawnKey}>
              {/* Every preview on the page draws in this workspace's drawing style (§45.45). */}
              <WorkspaceArt key={ws} ws={ws}>
                <Screen key={ws} ws={ws} page={drawn} />
              </WorkspaceArt>
            </StBoundary>
          ) : (
            <section className="st-page">
              <h1 className="sr-only">Clips Funded</h1>
              <StLoading label="Opening the studio…" />
            </section>
          )}
        </main>
      </div>
      {solo ? null : (
        <nav className="st-tabbar st-glass st-glass--bar" aria-label="Clips Funded" data-bottom-bar="">
          <ul className="st-tabbar__list">
            {/* The lens slides between the tabs: each tab's own 48 px circle, 4 px inside the 56 px bar (§106). */}
            <Glide active=".st-tabbar__item.is-active > .st-tabbar__lens" className="glide--st-tab" as="li" ms={ST_NAV_GLIDE_MS} />
            {TABS.map(({ item, word }) => (
              <li key={item.label} className="st-tabbar__cell">
                <A
                  href={storiesHref(item.page)}
                  className={`st-tabbar__item${on(item) ? " is-active" : ""}`}
                  data-send-target={item.page.name === "production" ? "production" : undefined}
                  aria-current={on(item) ? "page" : undefined}
                  aria-label={tabName(word, item.label)}
                >
                  <span className="st-tabbar__lens" aria-hidden="true" />
                  <span className="st-tabbar__dot" aria-hidden="true" />
                  <StIcon name={item.icon} size={26} />
                  <span className="st-tabbar__word">{word}</span>
                  {item.label === "Review" ? <ReviewCount ws={ws} /> : null}
                </A>
              </li>
            ))}
            <li className="st-tabbar__cell">
              <button
                type="button"
                className={`st-tabbar__item${moreOn && !more ? " is-active" : ""}${more ? " is-open" : ""}`}
                ref={moreButton}
                data-press=""
                aria-label="More pages"
                aria-expanded={more}
                aria-controls="st-more"
                onClick={() => setMore((m) => !m)}
              >
                <span className="st-tabbar__lens" aria-hidden="true" />
                <span className="st-tabbar__dot" aria-hidden="true" />
                <StIcon name="more" size={26} />
                <span className="st-tabbar__word">More</span>
              </button>
            </li>
          </ul>
        </nav>
      )}
      {/* Chat, Clips Funded's own helper, in the round button beside the bar: where Clip Factory has Ask (§101 S13). */}
      {solo ? null : (
        <A
          href={storiesHref(CIRCLE.page)}
          className={`st-circle${on(CIRCLE) ? " is-active" : ""}`}
          aria-current={on(CIRCLE) ? "page" : undefined}
          aria-label={CIRCLE.label}
          data-press=""
        >
          <span className="st-tabbar__dot" aria-hidden="true" />
          <StIcon name={CIRCLE.icon} size={26} />
          <span className="st-tabbar__word">{CIRCLE.label}</span>
        </A>
      )}
      {more ? (
        <MoreSheet
          on={on}
          onClose={(back) => {
            setMore(false);
            if (back) moreButton.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
      {railSheet ? (
        <RailSheet
          on={on}
          ws={ws}
          onClose={(back) => {
            // The rail under the sheet shows its words again once the sheet is gone, so the focus goes back after that.
            flushSync(() => setRailSheet(false));
            if (back) foldButton.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
      {/* The stage once more under a phone's status bar, over the page (glass.css .st-cover: drawn only while there is
          one): what scrolls up to the clock fades into the stage. */}
      <div className="st-cover" aria-hidden="true">
        <div className="st-cover__stage" />
      </div>
    </div>
  );
}
