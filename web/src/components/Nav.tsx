import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { useSession } from "../app/session.tsx";
import { useShellHosted } from "../app/shell.ts";
import { ClipMark } from "./ClipMark.tsx";
import { Glide } from "./Glide.tsx";
import { Roll } from "./Roll.tsx";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { section, useRoute, type Route } from "../lib/router.ts";
import { plural } from "../lib/format.ts";
import { useDeletedJobs } from "../lib/jobDeletes.ts";
import { useThrownPending } from "../lib/throwAways.ts";
import { useInstall } from "../lib/pwa.ts";
import { useLiveStatus } from "../lib/live.ts";
import { LiveDot } from "./LiveDot.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { A } from "./ui.tsx";
import { calmNow, EASE_MOVE } from "../lib/drawIn.tsx";
import { useNavClass } from "../lib/navClass.ts";
import { IconTile } from "./reel/IconTile.tsx";
import { trapTab } from "./Sheet.tsx";

interface Item {
  key: "home" | "jobs" | "review" | "library" | "stats" | "money" | "settings";
  href: string;
  label: string;
  icon: IconName;
}

// The menu's order (CONTRACTS §100.3): the way a clip goes (make it, check it, find it), how the clips do (Statistics, §117),
// then the jobs behind it, the money and the settings. The phone's tab bar shows the first three and Money, and keeps
// Jobs, Statistics and Settings in More.
const ITEMS: Item[] = [
  { key: "home", href: "/", label: "Home", icon: "home" },
  { key: "review", href: "/review", label: "Review", icon: "review" },
  { key: "library", href: "/library", label: "Library", icon: "library" },
  { key: "stats", href: "/stats", label: "Statistics", icon: "chart" },
  { key: "jobs", href: "/jobs", label: "Jobs", icon: "layers" },
  { key: "money", href: "/money", label: "Money", icon: "coin" },
  { key: "settings", href: "/settings", label: "Settings", icon: "settings" },
];
/**
 * Money is the owner's (§109): a person whose features say no does not get its tab. Statistics is the owner's alone (§117: it
 * shows the AI cost), so a member never gets it (no role, an old server, reads as the owner).
 */
const shownTo = (me: { role?: "owner" | "member"; features?: { money?: boolean } } | null | undefined) => (item: { key: string }) =>
  item.key === "money" ? me?.features?.money !== false : item.key === "stats" ? me?.role !== "member" : true;
/** The phone's four tabs before More (the owner's answer, 2026-12-16). */
const TABS: Item["key"][] = ["home", "review", "library", "money"];
/** What More holds on a phone, then Get the app while the app is not installed. */
const MORE: Item["key"][] = ["jobs", "stats", "settings"];

/**
 * `at`: the page the nav lights (Clip Factory's shell gives its kept page: while it is not on screen next to Clips
 * Funded, the address is Clips Funded's, and a slide back to Clip Factory brings its sidebar and tab bar in with that
 * page already lit). Else the address's own page.
 */
function useNavState(at?: Route) {
  const live = useRoute();
  const route = at ?? live;
  const { me } = useSession();
  const active = section(route);
  // A job deleted here comes off the counts at once, until the server's own counts include it (§34.5).
  const gone = useDeletedJobs();
  // A clip thrown away in Review comes off at once too, while its Undo counts down, and back on Undo (§79 R4).
  const thrownPending = useThrownPending();
  const review = Math.max(0, (me?.counts.review ?? 0) - gone.reviewClips - thrownPending);
  const running = Math.max(0, (me?.counts.running ?? 0) - gone.working);
  const accessible = (item: Item) =>
    item.key === "review" && review > 0 ? `${item.label}, ${plural(review, "clip")} waiting` : item.label;
  return { active, review, running, accessible };
}

function Badge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="badge" aria-hidden="true">
      <Roll n={n} text={n > 99 ? "99+" : String(n)} />
    </span>
  );
}

// .act-turn gives the span its own box (motion.css); only the angle is set here.
const TURN = { "--act-turn": "180deg" } as CSSProperties;
const FLIP: CSSProperties = { display: "inline-grid", transform: "rotate(180deg)" };

/** The sidebar's words fade before it folds, and after it opens (--t-tap). */
export const SIDEBAR_FADE_MS = 140;
/** The page follows the sidebar's new edge by transform (--t-move, --ease-move). */
/** How long the menu's and the tab bar's highlight takes from the old page to the new one, slow in, slow out. */
export const NAV_GLIDE_MS = 140;
export const PAGE_FOLLOW_MS = 360;
/** The page's follow slide (WAAPI id). */
export const PAGE_FOLLOW_ID = "page-follow";

/**
 * Runs `change` (which moves the page's left edge: the sidebar folds or opens) and slides the page from where it was
 * to its new place by transform alone (FLIP, §79 S1). The rail's width and the page's padding change in one frame:
 * nothing of the layout is animated, and the glass rail is never clipped or scaled (it would fight the lens).
 */
function followPage(nav: HTMLElement | null, change: () => void) {
  const page = nav?.closest(".app")?.querySelector<HTMLElement>(":scope > .shell > .main") ?? null;
  for (const a of page?.getAnimations?.() ?? []) if (a.id === PAGE_FOLLOW_ID) a.cancel();
  const was = page?.getBoundingClientRect().left;
  change();
  if (!page || was === undefined || typeof page.animate !== "function" || calmNow()) return;
  const dx = Math.round(was - page.getBoundingClientRect().left);
  if (!dx) return;
  page.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
    duration: PAGE_FOLLOW_MS,
    easing: `cubic-bezier(${EASE_MOVE.join(", ")})`,
    id: PAGE_FOLLOW_ID,
  });
}

/** Larger screens: a glass sidebar that folds down to icons. The choice is remembered on this device. */
export function Sidebar({ route }: { route?: Route } = {}) {
  const { active, review, running, accessible } = useNavState(route);
  const { me } = useSession();
  const { sidebarCollapsed, sidebarChosen } = usePrefs();
  const nav = useRef<HTMLElement>(null);
  // Until the owner folds or opens the menu himself, it follows the window (§100.3, ADR-167): the folded rail with its
  // words on a tablet or a short window, the open sidebar on a computer. Before paint, so it never shows the other.
  const navClass = useNavClass();
  useLayoutEffect(() => {
    if (sidebarChosen) return;
    // Anything but a full computer window folds: a phone on its side (wider than 767) shows the rail, not the open menu.
    const fold = navClass !== "sidebar";
    if (fold !== sidebarCollapsed) setPrefs({ sidebarCollapsed: fold });
  }, [navClass, sidebarChosen, sidebarCollapsed]);
  // "folding": the words fade out, then the rail folds. "opening": the rail is open, its words still at 0, about to fade in.
  const [fade, setFade] = useState<"" | "folding" | "opening">("");
  // After a tap the toggle's tip rests until the pointer leaves it, so it never sits over the page it just moved (S2).
  const [tipRest, setTipRest] = useState(false);
  const toggle = () => {
    if (fade === "folding") return;
    setTipRest(true);
    if (calmNow()) {
      followPage(nav.current, () => flushSync(() => setPrefs({ sidebarCollapsed: !sidebarCollapsed, sidebarChosen: true })));
      return;
    }
    if (!sidebarCollapsed) {
      setFade("folding");
      setTimeout(() => {
        followPage(nav.current, () =>
          flushSync(() => {
            setPrefs({ sidebarCollapsed: true, sidebarChosen: true });
            setFade("");
          }),
        );
      }, SIDEBAR_FADE_MS);
      return;
    }
    followPage(nav.current, () =>
      flushSync(() => {
        setFade("opening");
        setPrefs({ sidebarCollapsed: false, sidebarChosen: true });
      }),
    );
    // Drawn once at 0, then the words fade in on their own transition.
    requestAnimationFrame(() => requestAnimationFrame(() => setFade("")));
  };
  const toggleLabel = sidebarCollapsed ? "Show menu" : "Hide menu";
  const { installed } = useInstall();
  // Next to Clips Funded the shell draws the workspace switch and the Live chip for both apps, in this very place
  // (app/WorkspaceDock.tsx, §45.38): the rows under them stay exactly where they are.
  const hosted = useShellHosted();
  const live = useLiveStatus() === "live";
  return (
    <nav
      ref={nav}
      className={`sidebar glass${sidebarCollapsed ? " is-collapsed" : ""}${fade ? ` is-${fade}` : ""}`}
      aria-label="Main"
    >
      <div className="sidebar__top">
        <A href="/" className="brand" aria-label="Clip Factory home">
          <ClipMark />
          <span className="brand__name">
            Clip <em>Factory</em>
          </span>
        </A>
        <button
          type="button"
          className="icon-btn sidebar__toggle"
          aria-expanded={!sidebarCollapsed}
          aria-controls="sidebar-list"
          aria-label={toggleLabel}
          data-tip={tipRest ? undefined : toggleLabel}
          onPointerLeave={() => setTipRest(false)}
          onBlur={() => setTipRest(false)}
          onClick={toggle}
        >
          {/* §20.11: state-driven, no shot. The wrapper turns 180° with aria-expanded (240 ms, instant under reduced
              motion); the panel glyph is drawn pre-turned so it still reads the right way round when open. */}
          <span className="act-turn sidebar__turn" style={TURN} aria-hidden="true">
            {sidebarCollapsed ? (
              <Icon name="menu" />
            ) : (
              <span style={FLIP}>
                <Icon name="sidebar" />
              </span>
            )}
          </span>
        </button>
      </div>
      <ul className="sidebar__list" id="sidebar-list" data-ws-tab-after={hosted ? "" : undefined}>
        <Glide active=".sidebar__item.is-active" className="glide--menu" as="li" ms={NAV_GLIDE_MS} />
        {ITEMS.filter(shownTo(me)).map((item) => (
          <li key={item.key}>
            <A
              href={item.href}
              className={`sidebar__item${active === item.key ? " is-active" : ""}`}
              data-press=""
              data-help={`nav-${item.key}`}
              data-send-target={item.key}
              aria-current={active === item.key ? "page" : undefined}
              aria-label={sidebarCollapsed ? accessible(item) : undefined}
              data-tip={sidebarCollapsed ? item.label : undefined}
            >
              <span className="sidebar__icon">
                <IconTile size={28}>
                  <Icon name={item.icon} />
                </IconTile>
                {sidebarCollapsed && item.key === "review" ? <Badge n={review} /> : null}
              </span>
              <span className="sidebar__label">{item.label}</span>
              {!sidebarCollapsed && item.key === "review" && review > 0 ? (
                <span className="sidebar__count" aria-label={`${plural(review, "clip")} waiting`}>
                  <Roll n={review} text={String(review)} />
                </span>
              ) : null}
            </A>
          </li>
        ))}
      </ul>
      <div className="sidebar__foot">
        {hosted ? (
          // The room of the Live chip's row the shell draws here, so every row of the foot stays where it was.
          live ? <span className="sidebar__live-room" aria-hidden="true" /> : null
        ) : (
          <span className="sidebar__live">
            <LiveDot compact={sidebarCollapsed} />
          </span>
        )}
        {!installed ? (
          <A
            href="/get-app"
            className={`sidebar__item sidebar__getapp${active === "get_app" ? " is-active" : ""}`}
            aria-current={active === "get_app" ? "page" : undefined}
            aria-label={sidebarCollapsed ? "Get the app" : undefined}
            data-tip={sidebarCollapsed ? "Get the app" : undefined}
          >
            <span className="sidebar__icon">
              <IconTile size={28}>
                <Icon name="download" />
              </IconTile>
            </span>
            <span className="sidebar__label">
              {/* The rail's words are short: "Get app" fits its 80 px; the full name is the tip and the label. */}
              {sidebarCollapsed ? "Get app" : "Get the app"}
            </span>
          </A>
        ) : null}
        {running > 0 ? (
          <A href="/jobs" className="sidebar__status" data-tip={sidebarCollapsed ? `${plural(running, "job")} working` : undefined} aria-label={`${plural(running, "job")} working`}>
            <span className="pulse-dot" aria-hidden="true" />
            <span className="sidebar__label">{plural(running, "job")} working</span>
          </A>
        ) : null}
      </div>
    </nav>
  );
}

/**
 * Phones: the glass tab bar (CONTRACTS §103, redrawn 2026-12-18): edge to edge along the bottom, Home, Review, Library
 * and Money, icons only (the owner, 2026-12-16: "remove the text on the navigation bar completely"; each tab keeps its
 * name for screen readers in its aria-label), then More, which opens a small menu above it with Jobs, Settings and
 * Get the app. The chosen tab is its icon in full ink with a thin indicator gliding along the top edge; no circles.
 * Ask is the sixth tab at the bar's end (features/help/HelpLauncher.tsx, help.css): its own mark, same cell size.
 */
export function TabBar({ route }: { route?: Route } = {}) {
  const { active, review, running, accessible } = useNavState(route);
  const { me } = useSession();
  const { installed } = useInstall();
  const [more, setMore] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLElement>(null);
  // More is lit while one of its pages is open, so the bar always says where the owner is.
  const inMore = active === "get_app" || MORE.includes(active as Item["key"]);
  const close = () => {
    setMore(false);
    requestAnimationFrame(() => moreBtn.current?.focus({ preventScroll: true }));
  };
  const jobs = running > 0 ? `Jobs, ${plural(running, "job")} working,` : "Jobs";
  const moreLabel = shownTo(me)({ key: "stats" }) ? `More: ${running > 0 ? jobs : "Jobs,"} Statistics and Settings` : `More: ${jobs} and Settings`;
  return (
    <nav ref={bar} className="tabbar glass" aria-label="Main" data-bottom-bar="">
      <ul className="tabbar__list">
        <Glide active=".tabbar__item.is-active" className="glide--tabbar" as="li" ms={NAV_GLIDE_MS} />
        {TABS.filter((key) => shownTo(me)({ key })).map((key) => {
          const item = ITEMS.find((i) => i.key === key)!;
          return (
            <li key={item.key} className="tabbar__cell">
              <A
                href={item.href}
                className={`tabbar__item${active === item.key ? " is-active" : ""}`}
                data-press=""
                data-help={`nav-${item.key}`}
                data-send-target={item.key}
                aria-current={active === item.key ? "page" : undefined}
                aria-label={accessible(item)}
              >
                <span className="tabbar__icon">
                  <Icon name={item.icon} size={18} />
                  {item.key === "review" ? <Badge n={review} /> : null}
                </span>
                <span className="tabbar__label" aria-hidden="true">
                  {item.label}
                </span>
              </A>
            </li>
          );
        })}
        <li className="tabbar__cell">
          <button
            ref={moreBtn}
            type="button"
            className={`tabbar__item tabbar__more${inMore ? " is-active" : ""}`}
            data-press=""
            data-help="nav-more"
            data-send-target="jobs" // Jobs lives in More on a phone: what is sent there lands on it (lib/press.tsx).
            aria-haspopup="dialog"
            aria-expanded={more}
            aria-label={moreLabel}
            onClick={() => setMore((m) => !m)}
          >
            <span className="tabbar__icon">
              <Icon name="more" size={18} />
            </span>
            <span className="tabbar__label" aria-hidden="true">
              More
            </span>
          </button>
        </li>
      </ul>
      {more ? <MoreSheet active={active} running={running} getApp={!installed} anchor={bar.current} onClose={close} /> : null}
    </nav>
  );
}

/** Where More's menu stands: 8 px above the tab bar, its right edge on the More tab's. */
function placeMore(bar: HTMLElement | null): CSSProperties {
  const r = bar?.getBoundingClientRect();
  if (!r) return { right: 16, bottom: 96 };
  // Its right edge sits over the More tab's right edge.
  const more = bar?.querySelector<HTMLElement>(".tabbar__more")?.getBoundingClientRect();
  const edge = more ? more.right : r.right;
  return { right: Math.max(8, document.documentElement.clientWidth - edge), maxWidth: Math.max(0, edge - 8), bottom: Math.max(8, window.innerHeight - r.top + 8) };
}

/**
 * The phone's More menu (§103): a small glass menu standing just above the More tab, sized to its tiles (Jobs,
 * Statistics for the owner, Settings, then Get the app while the app is not installed), its right edge on the More tab's. A real dialog: focus goes
 * in, Tab stays inside, Escape, a tap outside or a choice closes it, and focus comes back to More.
 */
function MoreSheet({
  active,
  running,
  getApp,
  anchor,
  onClose,
}: {
  active: ReturnType<typeof section>;
  running: number;
  getApp: boolean;
  /** The tab bar it stands over. */
  anchor: HTMLElement | null;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { me } = useSession();
  // Placed from the bar's own box from its first frame: 8 px above it, its right edge on the bar's.
  const [at, setAt] = useState<CSSProperties>(() => placeMore(anchor));
  useLayoutEffect(() => {
    const place = () => setAt(placeMore(anchor));
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".more-sheet__item")?.focus({ preventScroll: true });
  }, []);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    trapTab(e, box.current);
  };
  const rows: { key: string; href: string; label: string; icon: IconName; note?: string }[] = [
    ...MORE.filter((key) => shownTo(me)({ key })).map((key) => {
      const item = ITEMS.find((i) => i.key === key)!;
      return { ...item, note: key === "jobs" && running > 0 ? `${running} working` : undefined };
    }),
    ...(getApp ? [{ key: "get_app", href: "/get-app", label: "Get the app", icon: "download" as IconName }] : []),
  ];
  return createPortal(
    <div className="sheet-scrim more-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="sheet more-sheet glass" role="dialog" aria-modal="true" aria-label="More" style={at} onKeyDown={keys}>
        <ul className="more-sheet__grid">
          {rows.map((r) => (
            <li key={r.key}>
              <A
                href={r.href}
                className={`more-sheet__item${active === r.key ? " is-active" : ""}`}
                aria-current={active === r.key ? "page" : undefined}
                aria-label={r.note ? `${r.label}, ${r.note}` : undefined}
                onClick={onClose}
              >
                <IconTile size={44}>
                  <Icon name={r.icon} />
                </IconTile>
                <span className="more-sheet__label">{r.label}</span>
                {r.note ? (
                  <span className="more-sheet__note" aria-hidden="true">
                    {r.note}
                  </span>
                ) : null}
              </A>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The rows the sidebar foot shows under the Live chip: Get the app (until the app is installed) and the jobs line
 * (while jobs are working), from the same state the sidebar draws them from. Next to Clips Funded the shell's
 * workspace switch and Live chip sit right above them in both apps (app/WorkspaceDock.tsx, §45.38), so it reads them
 * here. `known`: the session's first answer is in (until then the counts are not the owner's yet).
 */
export function useFootRows(): { getApp: boolean; jobs: boolean; known: boolean; menuCount: number } {
  const { running } = useNavState();
  const { installed } = useInstall();
  const { me } = useSession();
  return { getApp: !installed, jobs: running > 0, known: me !== null, menuCount: ITEMS.filter(shownTo(me)).length };
}
