// The floating "Set up posting" to-do list (docs/CONTRACTS.md §17.13), mounted once in the signed-in shell. One row
// per platform that is not skipped, with Set up and Skip. A confirmed skip takes its row off the list and out of the
// count at once ("0/4"); only Settings › Posting › Set up posting keeps it, with Un-skip. It stays on screen until
// every platform is ready or skipped, then celebrates and slides away; it comes back when a platform needs the owner.
//
// Where it sits: wide screens (1440 px and up, where every page still has the room its layout was made for) keep it
// open in a column of its own at the top right, which the page leaves free, so it never covers anything. Smaller
// screens (and a clip's page, which needs the whole width) show a pill at the top right in a strip the page also
// leaves free. Once the page scrolls, that strip turns into a glass bar the page slides under, so the pill is always
// there and never sits on a control. Tapping it opens the list.
//
// On Home (§100.4) it is neither: it is one slate card in Home's own flow (Home renders <SetupSlot />, the list portals
// into it). The card shows the step dots, the step number ("03/05"), the next place's tile and name, and one Set up
// with its Skip; every place is in its fold. Skip and its confirm, the celebration and the slide-away are the same.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Platform } from "../api/types.ts";
import { useSession } from "../app/session.tsx";
import { DRAW_TOKENS, staggerStyle } from "../lib/drawIn.tsx";
import { useMedia } from "../lib/hooks.ts";
import { prefersReducedMotion } from "../lib/prefs.ts";
import { useRoute } from "../lib/router.ts";
import {
  doneLine,
  listCount,
  listRows,
  staleSkips,
  TODO_CELEBRATE_MS,
  TODO_COLLAPSED_KEY,
  TODO_RAIL_QUERY,
  TODO_SEEN_KEY,
  todoHiddenOn,
  todoNoRailOn,
  todoRows,
  todoVisible,
  type TodoRow,
} from "../lib/setupTodo.ts";
import { sounds } from "../lib/sounds.ts";
import { GUIDES, SETUP_ORDER } from "../setup/index.ts";
import { burstAfterTick } from "../screens/settings/setup/bits.tsx";
import { useSetup } from "../screens/settings/setup/useSetup.ts";
import { useSkips } from "../screens/settings/setup/useSkips.ts";
import { DoneTick } from "./DoneTick.tsx";
import { DrawIcon, Icon } from "./Icon.tsx";
import { PlatformMark } from "./PlatformMark.tsx";
import { StepDots, stepPair } from "./reel/StepDots.tsx";
import { IconTile } from "./reel/IconTile.tsx";
import { ProgressRing } from "./ProgressRing.tsx";
import { trapTab } from "./Sheet.tsx";
import { SkipConfirm } from "./SkipConfirm.tsx";
import { Button, LinkButton } from "./ui.tsx";
import { local } from "../lib/storage.ts";

/** How long the "All set!" card takes to slide away. */
const LEAVE_MS = 520;
/** The "All set!" card is half lifted when its tick starts to draw (the confetti follows the tick). */
const DONE_TICK_AT = DRAW_TOKENS["--dur-lift"] * 0.5;

const store = local;

type Phase = "list" | "celebrate" | "leaving" | "gone";

// Home's slot for the slate card (§100.4): Home renders <SetupSlot />, and while it is on screen the list draws into it.
let slotEl: HTMLElement | null = null;
const slotSubs = new Set<() => void>();
const slotSubscribe = (f: () => void) => {
  slotSubs.add(f);
  return () => slotSubs.delete(f);
};
const setSlot = (el: HTMLElement | null) => {
  if (el === slotEl) return;
  slotEl = el;
  for (const f of slotSubs) f();
};

/** Where Home's setup card goes. Empty (and taking no room) when there is nothing to set up. */
export function SetupSlot() {
  const ref = useCallback((el: HTMLDivElement | null) => {
    setSlot(el);
    return () => {
      if (slotEl === el) setSlot(null);
    };
  }, []);
  return <div ref={ref} className="home-setup" data-setup-slot="" />;
}

function useSlot(): HTMLElement | null {
  return useSyncExternalStore(
    slotSubscribe,
    () => slotEl,
    () => null,
  );
}

/** Focus is on something of the list (a row's button, the pill, the panel), which is about to go away with it. */
const inTodo = (el: Element | null) => !!el?.closest(".setup-todo, .setup-todo-scrim");

export function SetupTodo() {
  const { data, error, reload } = useSetup();
  const { me } = useSession();
  const { skipped, skip, drop } = useSkips();
  const route = useRoute();
  const wide = useMedia(TODO_RAIL_QUERY);
  // Only once both the setups and the settings are known: deciding early would flash the list or celebrate wrongly.
  const ready = !!data && !!me;
  // A person the owner invited (§110) sees only the places they started setting up with their own app (§124): a one tap
  // place has no steps to remind them of, and "own" can be a default they never picked (TikTok posts from their Mac).
  const isMember = me?.role === "member";
  const rows = useMemo(() => {
    if (!ready || !data) return null;
    const all = todoRows(data.platforms, skipped);
    if (!isMember) return all;
    return all.filter((r) =>
      data.platforms.some((p) => p.platform === r.platform && p.keysMode === "own" && (p.stepsDone.length > 0 || p.keys.saved)),
    );
  }, [ready, data, skipped, isMember]);
  const visible = todoVisible(rows);
  // The column starts folded to its slim pill, so it never squeezes the page; opening it is remembered (21 Dec 2026).
  const [collapsed, setCollapsed] = useState(() => store.get(TODO_COLLAPSED_KEY) !== "0");
  // The page the panel was opened on. It is open only there, so a page change closes it in that same render
  // (Set up just went to the platform's page) and the page's own focus move is not held back.
  const page = JSON.stringify(route);
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [asking, setAsking] = useState<Platform | null>(null);
  const [phase, setPhase] = useState<Phase>("gone");
  // The list was on this device's screen the last time it looked, so it very likely still is: its room is kept from
  // the first paint (`decided` turns true once the setups are in), and the page does not jump when it arrives.
  const [expected] = useState(() => store.get(TODO_SEEN_KEY) === "1");
  const [decided, setDecided] = useState(false);
  const shown = useRef(false);
  // What was on screen first: a mode that appears later (Home's slate gives way to the rail on a page change) comes
  // without its entry, so a page change keeps the window still (§100.4).
  const everDrawn = useRef(false);
  const entry = useRef<{ key: string; settled: boolean } | null>(null);
  const keepFocus = useRef(false);
  // The platform of the skip just confirmed: its row leaves the list, and the keyboard's place (its Skip) with it.
  const leftRow = useRef<Platform | null>(null);
  const card = useRef<HTMLElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const path = typeof location === "undefined" ? "" : location.pathname;
  const hiddenHere = todoHiddenOn(path);
  // The open column is for wide screens, except on pages that need the whole width (a clip's five columns).
  const slot = useSlot();
  // Home holds the slate card: there the list is in the page's flow, never the column or the pill.
  const slateHere = !!slot && !hiddenHere;
  const railHere = !slateHere && wide && !todoNoRailOn(path);
  const rail = railHere && !collapsed;
  const mode = slateHere ? "slate" : rail ? "rail" : "pill";
  const open = !railHere && openOn === page;
  const scrolled = useScrolled(phase !== "gone" && mode === "pill" && !hiddenHere);
  usePillRoom(pill, phase !== "gone" && mode === "pill" && !hiddenHere);

  // Open → shown; finished after being shown (here, or on an earlier visit on this device) → celebrate, then leave.
  useEffect(() => {
    if (!rows) return;
    setDecided(true);
    // No places with steps (a member on one tap only): nothing to show and nothing to celebrate.
    if (rows.length === 0) {
      shown.current = false;
      store.set(TODO_SEEN_KEY, null);
      setPhase("gone");
      return;
    }
    if (visible) {
      shown.current = true;
      store.set(TODO_SEEN_KEY, "1");
      setPhase("list");
      return;
    }
    if (shown.current || store.get(TODO_SEEN_KEY) === "1") {
      shown.current = false;
      store.set(TODO_SEEN_KEY, null);
      keepFocus.current = inTodo(document.activeElement) || leftRow.current !== null;
      leftRow.current = null;
      setOpenOn(null);
      setAsking(null);
      setPhase("celebrate");
      sounds.play("success");
      // The card lifts in, its tick draws, then the confetti bursts from the card (read where it is by then).
      burstAfterTick(
        () => {
          const r = card.current?.getBoundingClientRect();
          return r ? { x: r.left + r.width / 2, y: r.top + Math.min(r.height, 80) } : undefined;
        },
        110,
        DONE_TICK_AT,
      );
      return;
    }
    setPhase("gone");
    // `rows` changes identity with the data; what matters is whether the list is open and that data is in.
  }, [visible, rows === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // The keyboard's place was on the list (the last Skip, the panel) and went away with it: it moves to the page, so
  // the next Tab starts there instead of at the top of the document. The "All set!" card is a status, read out anyway.
  useLayoutEffect(() => {
    if (phase !== "celebrate" || !keepFocus.current) return;
    keepFocus.current = false;
    const now = document.activeElement;
    if (!now || now === document.body || !now.isConnected || inTodo(now)) document.getElementById("main")?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => {
    if (phase !== "celebrate" && phase !== "leaving") return;
    const t = setTimeout(
      () => setPhase(phase === "celebrate" ? "leaving" : "gone"),
      phase === "celebrate" ? (prefersReducedMotion() ? TODO_CELEBRATE_MS / 2 : TODO_CELEBRATE_MS) : prefersReducedMotion() ? 0 : LEAVE_MS,
    );
    return () => clearTimeout(t);
  }, [phase]);

  // A confirmed skip took its row away, and with it the button the question gives the focus back to: the keyboard's
  // place moves to the next row's Set up (the last row's, after the last one), never to the page behind the list.
  useEffect(() => {
    const p = leftRow.current;
    if (!p || !rows || !visible) return;
    leftRow.current = null;
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) return;
    // Home's slate card: its one Set up is the next place's.
    const go = document.querySelector<HTMLElement>(".setup-todo--slate .setup-slate__go");
    if (go) return go.focus({ preventScroll: true });
    const left = Array.from(document.querySelectorAll<HTMLElement>(".setup-todo--rail .todo-row, .setup-todo-panel .todo-row"));
    const after = left.find((r) => SETUP_ORDER.indexOf(r.dataset.platform as Platform) > SETUP_ORDER.indexOf(p)) ?? left.at(-1);
    after?.querySelector<HTMLElement>(".todo-row__go")?.focus({ preventScroll: true });
  }, [rows, visible]);

  // A skipped platform that is ready now is no longer skipped (so if it stops being ready, its row comes back).
  const stale = rows ? staleSkips(rows, skipped).join(",") : "";
  useEffect(() => {
    if (stale) void drop(stale.split(",") as Platform[]);
  }, [stale, drop]);

  // The list lives for the whole visit, so it asks again on every page change: what the owner just did on a setup
  // page shows here even when no live update arrives (live `setup` events are the fast path, §17.4). The panel that
  // was open on the page before is forgotten, so coming back to that page does not open it again.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    setOpenOn(null);
    void reload();
  }, [page, reload]);

  const toggleCollapsed = useCallback((next: boolean) => {
    setCollapsed(next);
    store.set(TODO_COLLAPSED_KEY, next ? "1" : "0");
  }, []);

  const closePanel = useCallback(() => {
    setOpenOn(null);
    requestAnimationFrame(() => pill.current?.focus({ preventScroll: true }));
  }, []);

  // Only the confirmed answer saves; asking changes nothing.
  const confirmSkip = useCallback(
    (p: Platform) => {
      setAsking(null);
      leftRow.current = p;
      // A skip that did not save took no row away: nothing to move the focus for later.
      return skip(p).then((ok) => {
        if (!ok && leftRow.current === p) leftRow.current = null;
        return ok;
      });
    },
    [skip],
  );

  if (!rows || !decided) {
    // Still loading: only the room. (If the setups could not be read, the page takes its room back.) Home's card
    // takes its place in the page once it is known, so there is no room to keep.
    if (slateHere) return null;
    return expected && !hiddenHere && !error ? <aside className="setup-todo setup-todo--hold" data-mode={mode} aria-hidden="true" /> : null;
  }
  if (phase === "gone") return null;
  if (phase === "list" && hiddenHere) return null;
  const drawnKey = phase !== "list" ? "done" : slateHere && slot ? "slate" : rail ? "rail" : "pill";
  if (entry.current?.key !== drawnKey) entry.current = { key: drawnKey, settled: everDrawn.current };
  everDrawn.current = true;
  const settled = entry.current.settled ? " is-settled" : "";

  // Skipped platforms are not counted: "0/4" with one skipped (rule S, the same count as Set up posting's).
  const { ready: finished, total } = listCount(rows);
  // The bar is the strip that takes the taps; its glass is a child that runs on a little below it and melts into the
  // page there, so the soft edge never takes a tap meant for what shows through it.
  const bar = (
    <div className={`setup-todo-bar${scrolled ? " is-scrolled" : ""}`} aria-hidden="true">
      <div className="setup-todo-bar__glass glass" />
    </div>
  );

  if (phase !== "list") {
    // Where the list was on screen its room stays until the card has left (the page moves once, afterwards); on the
    // setup pages, which had no list, the card floats over the page and takes no room, so the page does not jump.
    const doneMode = hiddenHere ? "done" : mode;
    const done = (
      <>
        {doneMode === "pill" ? bar : null}
        <aside
          ref={card}
          className={`setup-todo setup-todo--done glass glass--lead${phase === "leaving" ? " is-leaving" : ""}${settled}`}
          data-mode={doneMode}
          aria-label="Set up posting"
          role="status"
        >
          <span className="setup-todo__done-icon" aria-hidden="true">
            {/* The one "done" tick (§79): it draws itself, then pops once. */}
            <DoneTick size={28} delay={DONE_TICK_AT} />
          </span>
          <span className="setup-todo__done-text">
            <strong>All set!</strong>
            <span>{doneLine(rows)}</span>
          </span>
        </aside>
      </>
    );
    return doneMode === "slate" && slot ? createPortal(done, slot) : done;
  }

  const list = <TodoList rows={listRows(rows)} onSkip={setAsking} />;
  const askingRow = asking ? rows.find((r) => r.platform === asking) : undefined;
  const confirm = asking ? (
    <SkipConfirm platform={asking} connected={!!askingRow?.connected} onKeep={() => setAsking(null)} onSkip={() => confirmSkip(asking)} />
  ) : null;

  if (slateHere && slot) {
    const next = listRows(rows).find((r) => r.state !== "ready");
    return (
      <>
        {createPortal(
          <aside ref={card} className="setup-todo setup-todo--slate glass" data-mode="slate" aria-labelledby="setup-slate-title">
            <SetupSlate next={next} finished={finished} total={total} onSkip={setAsking}>
              {list}
            </SetupSlate>
          </aside>,
          slot,
        )}
        {confirm}
      </>
    );
  }

  if (rail) {
    return (
      <>
        <aside ref={card} className={`setup-todo setup-todo--rail glass${settled}`} data-mode="rail" aria-labelledby="setup-todo-title">
          <TodoHead finished={finished} total={total} titleId="setup-todo-title">
            <button type="button" className="icon-btn setup-todo__fold" aria-label="Make the setup list small" onClick={() => toggleCollapsed(true)}>
              <Icon name="minus" size={20} />
            </button>
          </TodoHead>
          <TodoScroll>
            {list}
            <p className="setup-todo__foot">It goes away when each one is done or skipped.</p>
          </TodoScroll>
        </aside>
        {confirm}
      </>
    );
  }

  return (
    <>
      {bar}
      <aside ref={card} className={`setup-todo setup-todo--pill${settled}`} data-mode="pill" aria-label="Set up posting">
        <button
          ref={pill}
          type="button"
          className="setup-todo__pill glass"
          aria-label={`Set up posting: ${finished} of ${total} done`}
          aria-expanded={railHere ? false : open}
          aria-controls={open ? "setup-todo-panel" : undefined}
          onClick={() => {
            if (railHere) return toggleCollapsed(false);
            setOpenOn((on) => (on === page ? null : page));
          }}
        >
          {/* The setup chip (§100.3): a dot per platform, the done ones bone and the next one lit, then the words and the
              mono count. The dots give way on a phone, where the words and the count say it in less room. */}
          <span aria-hidden="true" className="setup-todo__pill-ring">
            <StepDots total={total} step={finished + 1} size="sm" />
          </span>
          <span className="setup-todo__pill-word" aria-hidden="true">
            Set up posting
          </span>
          <span className="setup-todo__pill-count" aria-hidden="true">
            {finished}/{total}
          </span>
        </button>
      </aside>
      {open ? (
        <TodoPanel onClose={closePanel} finished={finished} total={total}>
          {list}
        </TodoPanel>
      ) : null}
      {confirm}
    </>
  );
}

function TodoHead({ finished, total, titleId, children }: { finished: number; total: number; titleId: string; children?: ReactNode }) {
  return (
    <div className="setup-todo__head">
      <ProgressRing value={finished / Math.max(1, total)} size={46} stroke={6} label={`${finished} of ${total} done`}>
        {finished}/{total}
      </ProgressRing>
      <div className="setup-todo__titles">
        <h2 className="setup-todo__title" id={titleId}>
          Set up posting
        </h2>
        <p className="setup-todo__lede">Set up each place once. Then you can post there.</p>
      </div>
      {children}
    </div>
  );
}

/**
 * The rows' own scroller (the head stays put). When more is below than fits, its bottom fades out, so a short screen
 * shows that the list goes on.
 */
function TodoScroll({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const sized = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    sized?.observe(el);
    for (const child of Array.from(el.children)) sized?.observe(child);
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      sized?.disconnect();
    };
  }, []);
  return (
    <div ref={box} className={`setup-todo__scroll${more ? " has-more" : ""}`}>
      {children}
    </div>
  );
}

/**
 * The list over the page on smaller screens: a glass panel dropping from the pill, closed by ×, Escape or a tap
 * outside. It is a real dialog, like Ask's sheet on a phone (§19.8): the page behind it is inert and Tab goes round
 * inside it until it closes.
 */
function TodoPanel({ onClose, finished, total, children }: { onClose: () => void; finished: number; total: number; children: ReactNode }) {
  const id = useId();
  const scrim = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // A layout effect, so the page is usable again in the same commit that closes the panel: whoever moves focus to
  // the page next (a page change, "All set!") finds it ready.
  useLayoutEffect(() => {
    const changed: HTMLElement[] = [];
    // Everything beside the panel and beside each of its ancestors; messages stay tappable (they sit above it).
    for (let el: HTMLElement | null = scrim.current; el && el !== document.body; el = el.parentElement) {
      for (const sib of Array.from(el.parentElement?.children ?? [])) {
        if (sib === el || !(sib instanceof HTMLElement) || sib.hasAttribute("inert")) continue;
        if (sib.matches("script, style, .toasts, .sheet-scrim, .confetti")) continue;
        sib.setAttribute("inert", "");
        changed.push(sib);
      }
    }
    return () => {
      for (const el of changed) el.removeAttribute("inert");
    };
  }, []);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>(".setup-todo__close")?.focus({ preventScroll: true });
  }, []);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    trapTab(e, box.current);
  };
  return (
    <div ref={scrim} className="setup-todo-scrim" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} id="setup-todo-panel" className="setup-todo-panel glass" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} onKeyDown={keys}>
        <TodoHead finished={finished} total={total} titleId={`${id}-t`}>
          <button type="button" className="icon-btn setup-todo__close" aria-label="Close the setup list" onClick={onClose}>
            <Icon name="x" size={20} />
          </button>
        </TodoHead>
        <TodoScroll>
          {children}
          <p className="setup-todo__foot">It goes away when each one is done or skipped. It is always in Settings › Posting.</p>
        </TodoScroll>
      </div>
    </div>
  );
}

/**
 * Home's slate card (§100.4): the step dots, the step number ("03/05"), the next place's tile and name with its one line,
 * then one Set up and its Skip. Set up is glass: Make clips is Home's one vermilion button (ADR-166). Every place, each
 * with its own Set up and Skip, is in the fold under it.
 */
function SetupSlate({ next, finished, total, onSkip, children }: { next: TodoRow | undefined; finished: number; total: number; onSkip: (p: Platform) => void; children: ReactNode }) {
  const name = next ? GUIDES[next.platform].name : null;
  const step = Math.min(total, finished + 1);
  const [now, of] = stepPair(step, total).split("/");
  return (
    <>
      {/* The label leads and the dots follow, so the right end of the top row is empty and Ask's launcher (at 1440 x 900
          the slate's top sits right at its home spot) never rests on words or a control. */}
      <div className="setup-slate__top">
        <h2 className="setup-slate__label" id="setup-slate-title">
          Set up posting
        </h2>
        <StepDots total={total} step={finished + 1} name={name ? `Set up ${name}` : undefined} />
      </div>
      <div className="setup-slate__head">
        <span className="setup-slate__num" aria-hidden="true">
          {now}
          <span className="setup-slate__of">/{of}</span>
        </span>
        {next ? (
          <IconTile size={44} className={`setup-slate__tile is-${next.platform}`}>
            <PlatformMark platform={next.platform} size={22} />
          </IconTile>
        ) : null}
        {next && name ? (
          <span className="setup-slate__text">
            <span className="setup-slate__name">Set up {name}</span>
            <span className="setup-slate__line">{next.line}</span>
          </span>
        ) : null}
      </div>
      {next && name ? (
        <div className="setup-slate__actions">
          <LinkButton href={`/settings/posting/setup/${next.platform}`} variant="glass" className="setup-slate__go" aria-label={`Set up ${name}`}>
            Set up
          </LinkButton>
          <Button variant="ghost" className="setup-slate__skip" aria-label={`Skip ${name}`} onClick={() => onSkip(next.platform)}>
            Skip
          </Button>
        </div>
      ) : null}
      <details className="cr-fold setup-slate__all">
        <summary className="cr-fold__q">
          <span>Every place</span>
          <span className="setup-slate__count">
            {finished}/{total}
          </span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        <div className="cr-fold__body">
          {children}
          <p className="setup-todo__foot">It goes away when each one is done or skipped.</p>
        </div>
      </details>
    </>
  );
}

/** The rows that are not skipped (a skipped one is only in Settings, where Un-skip is). */
function TodoList({ rows, onSkip }: { rows: TodoRow[]; onSkip: (p: Platform) => void }) {
  // Every row's Set up is glass, the way Home's slate is: the page beside the list keeps its own one vermilion button
  // (Upload, Make clips, the Content Rewards and Get paid pages' own; SLOP_AUDIT C7, §100.4 H5).
  // The rows that were ready when the list arrived: their ticks are at rest; a row that gets ready later draws its tick.
  const [readyAtStart] = useState(() => new Set(rows.filter((r) => r.state === "ready").map((r) => r.platform)));
  return (
    <ul className="setup-todo__rows" aria-label="Places to set up">
      {rows.map((row, i) => {
        const name = GUIDES[row.platform].name;
        return (
          <li key={row.platform} className={`todo-row is-${row.state}`} data-platform={row.platform} data-state={row.state} style={staggerStyle(i)}>
            <span className={`todo-row__mark is-${row.platform}`} aria-hidden="true">
              <PlatformMark platform={row.platform} size={20} />
              {row.state === "ready" ? <TodoTick fresh={!readyAtStart.has(row.platform)} /> : null}
            </span>
            <span className="todo-row__text">
              <span className="todo-row__name">{name}</span>
              <span className="todo-row__state">{row.line}</span>
            </span>
            {row.state === "ready" ? null : (
              <span className="todo-row__actions">
                <LinkButton href={`/settings/posting/setup/${row.platform}`} size="sm" variant="glass" className="todo-row__go" aria-label={`Set up ${name}`}>
                  Set up
                </LinkButton>
                <Button size="sm" variant="ghost" className="todo-row__skip" aria-label={`Skip ${name}`} onClick={() => onSkip(row.platform)}>
                  Skip
                </Button>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A ready row's green tick. Ready when the list arrived: the dot grows in with its row, the tick at rest. Ready while
 * the list is open (just finished): the tick draws itself in, the moment it is done.
 */
function TodoTick({ fresh }: { fresh: boolean }) {
  return (
    <span className={`todo-row__tick${fresh ? " is-fresh" : ""}`}>{fresh ? <DrawIcon name="check" size={12} delay={DRAW_TOKENS["--dur-fade"] * 0.5} /> : <Icon name="check" size={12} />}</span>
  );
}

/**
 * True once the page has scrolled at all: the pill's strip then shows its glass bar, so whatever slides up the page
 * passes under the bar instead of under the bare pill (it never has to step aside).
 */
/**
 * Tells the page how wide the pill is (`--todo-pill-w` on <html>), so the title row the pill shares from 940 px leaves
 * it room (docs/CONTRACTS.md §11.1). Runs before paint, so the title never draws under the pill first.
 */
function usePillRoom(pill: RefObject<HTMLElement | null>, active: boolean): void {
  useLayoutEffect(() => {
    const el = pill.current;
    if (!active || !el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    // (written only when it changes, and never taken off and put back on a re-render: a custom property on <html>
    // restyles the whole page, which on a phone was a long part of every tab change, §107)
    const set = (w = el.getBoundingClientRect().width) => {
      const v = `${Math.ceil(w)}px`;
      if (root.style.getPropertyValue("--todo-pill-w") !== v) root.style.setProperty("--todo-pill-w", v);
    };
    set();
    const watch = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1]?.borderBoxSize?.[0];
      set(box ? box.inlineSize : undefined);
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--todo-pill-w");
    };
  }, [pill, active]);
}

function useScrolled(active: boolean): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!active) {
      setScrolled(false);
      return;
    }
    const check = () => setScrolled(window.scrollY > 0);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [active]);
  return scrolled;
}
