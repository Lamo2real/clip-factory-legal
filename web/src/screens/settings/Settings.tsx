// Settings as a tree (docs/CONTRACTS.md §15): the field (all of Settings, with "Find a setting"), the trees, their
// branches, and on each branch the apples (settings) with their leaves (help). Phones drill down page by page with
// a big Back button; from 1024 px a folder panel on the left shows the whole tree.
import { useHelperComputer, useSay } from "../../lib/helperComputer.ts";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AskMark } from "../../components/AskMark.tsx";
import { Icon } from "../../components/Icon.tsx";
import { IconTile } from "../../components/reel/index.ts";
import { A, ActGlyph, LinkButton, PageHeader } from "../../components/ui.tsx";
import { useAction } from "../../lib/motion.ts";
import { plural } from "../../lib/format.ts";
import { prefersReducedMotion, setPrefs, usePrefs } from "../../lib/prefs.ts";
import { useInstall } from "../../lib/pwa.ts";
import { navigate, useHash, type Route } from "../../lib/router.ts";
import {
  findBranch,
  findTree,
  searchSettings,
  settingsPath,
  visibleTrees,
  type Access,
  type Branch,
  type SearchHit,
  type Tree,
} from "../../lib/settingsTree.ts";
import type { GetPaidPlace, Platform } from "../../api/types.ts";
import { placeName } from "../../getpaid/index.ts";
import { GetPaidList } from "../getpaid/GetPaidList.tsx";
import { GetPaidPage } from "../getpaid/GetPaidPage.tsx";
import { BankPage } from "../getpaid/bank/BankPage.tsx";
import { backLabel, backLink } from "../../lib/backLink.ts";
import { BANK_PATH } from "../../getpaid/bank.ts";
import { GUIDES } from "../../setup/index.ts";
import {
  AccountBranch,
  BackgroundBranch,
  ClipsBranch,
  GetAppBranch,
  MotionBranch,
  UpdatesBranch,
  WhereBranch,
  YoutubeBranch,
} from "./branches.tsx";
import { Trail } from "./parts.tsx";
import { SkillScreen } from "./SkillPages.tsx";
import { SkillsSection } from "./SkillsSection.tsx";
import { LearnedBranch } from "./LearnedBranch.tsx";
import { FollowBranch } from "./FollowBranch.tsx";
import { SoundsBranch } from "./SoundsBranch.tsx";
import { MoneyBranch } from "./MoneyBranch.tsx";
import { UsersBranch } from "./UsersBranch.tsx";
import { EmailsBranch } from "./EmailsBranch.tsx";
import { useSessionIfAny } from "../../app/session.tsx";
import { MySettingsBranch } from "./MySettingsBranch.tsx";
import { AutoPostBranch } from "./AutoPostBranch.tsx";
import { TikTokMacBranch } from "./TikTokMacBranch.tsx";
import { AskBranch } from "./AskBranch.tsx";
import { NotifyBranch } from "./NotifyBranch.tsx";
import { SetupList } from "./setup/SetupList.tsx";
import { SetupPlatform } from "./setup/SetupPlatform.tsx";
import { CrSetup } from "./setup/CrSetup.tsx";
import { openHelp } from "../../features/help/context.ts";
import { useHelpSwitch } from "../../features/help/status.ts";

/** What each branch page shows, by `tree/branch`. */
const BRANCHES: Record<string, () => ReactNode> = {
  "clip-making/clips": () => <ClipsBranch />,
  "clip-making/skills": () => <SkillsSection />,
  "clip-making/learned": () => <LearnedBranch />,
  "clip-making/streamers": () => <FollowBranch />,
  "clip-making/youtube": () => <YoutubeBranch />,
  "posting/setup": () => <SetupList />,
  "posting/getpaid": () => <GetPaidList />,
  "posting/where": () => <WhereBranch />,
  "posting/my-settings": () => <MySettingsBranch />,
  "posting/auto": () => <AutoPostBranch />,
  "posting/tiktok-mac": () => <TikTokMacBranch />,
  "posting/money": () => <MoneyBranch />,
  "look-and-feel/sounds": () => <SoundsBranch />,
  "look-and-feel/motion": () => <MotionBranch />,
  "look-and-feel/background": () => <BackgroundBranch />,
  "app/get-the-app": () => <GetAppBranch />,
  "app/notifications": () => <NotifyBranch />,
  "app/ask": () => <AskBranch />,
  "app/updates": () => <UpdatesBranch />,
  "app/users": () => <UsersBranch />,
  "app/emails": () => <EmailsBranch />,
  "app/account": () => <AccountBranch />,
};

/** Every branch route in the tree, for tests: each must have a page. */
export const BRANCH_ROUTES = Object.keys(BRANCHES);

/** The tree's words as they are read: "PC" for "Mac" while a Windows PC posts TikTok (lib/computerWords.ts). */
function sayTree(t: Tree, say: (text: string) => string): Tree {
  return {
    ...t,
    name: say(t.name),
    line: say(t.line),
    branches: t.branches.map((b) => ({ ...b, name: say(b.name), line: say(b.line), apples: b.apples.map((a) => ({ ...a, name: say(a.name), leaf: say(a.leaf) })) })),
  };
}

export function Settings({
  tree: treeSlug = null,
  branch: branchSlug = null,
  skill = null,
  platform = null,
  contentRewards = false,
  getPaid = null,
  bank = false,
}: {
  tree?: string | null;
  branch?: string | null;
  /** A page under the Skills branch (§18.7): new, read or edit. */
  skill?: Omit<Extract<Route, { name: "skill" }>, "name"> | null;
  /** Posting › Set up posting › one platform's steps (§17.1). */
  platform?: Platform | null;
  /** Posting › Set up posting › Content Rewards (§38.3): its own page, not a sixth platform. */
  contentRewards?: boolean;
  /** Posting › Get paid › one place's page (§40.1 item 2). */
  getPaid?: GetPaidPlace | null;
  /** Posting › Get paid › Your bank (§40.5.2). */
  bank?: boolean;
}) {
  const { installed } = useInstall();
  // Many users (§109): a member never sees People, and only the parts their features allow. No session (a unit test's
  // bare draw) and an old server that sends no role read as the owner.
  const me = useSessionIfAny()?.me;
  const access = useMemo<Access>(() => ({ owner: me?.role !== "member", features: me?.features }), [me?.role, me?.features]);
  const say = useSay();
  const trees = useMemo(() => visibleTrees(installed, access).map((t) => sayTree(t, say)), [installed, access, say]);
  if (skill) {
    treeSlug = "clip-making";
    branchSlug = "skills";
  }
  const found = treeSlug ? findTree(treeSlug) : undefined;
  const tree = useMemo(() => (found ? sayTree(found, say) : undefined), [found, say]);
  const branch = tree && branchSlug ? findBranch(tree, branchSlug) : undefined;
  // Deeper in the tree reads forward: a branch's content slides in from the reading side, and Back from the other.
  const depth = skill || bank || getPaid || contentRewards || platform ? 3 : branch ? 2 : tree ? 1 : 0;
  const enter = useEnterSide(depth, `${tree?.slug ?? ""}/${branch?.slug ?? ""}/${depth}`);

  return (
    <div className="page settings">
      <div className="settings-layout">
        <FolderPanel trees={trees} tree={tree?.slug ?? null} branch={branch?.slug ?? null} installed={installed} access={access} />
        <div className="settings-content">
          {skill && tree && branch ? (
            <SkillScreen tree={tree} branch={branch} mode={skill.mode} skillId={skill.skillId} />
          ) : tree && branch && bank ? (
            <>
              <Trail tree={tree} branch={branch} extra={[{ name: "Your bank" }]} />
              <BankPage />
            </>
          ) : tree && branch && getPaid ? (
            <>
              <Trail tree={tree} branch={branch} extra={[{ name: placeName(getPaid) }]} />
              <GetPaidPage key={getPaid} place={getPaid} />
            </>
          ) : tree && branch && contentRewards ? (
            <>
              <Trail tree={tree} branch={branch} extra={[{ name: "Content Rewards" }]} />
              <CrSetup />
            </>
          ) : tree && branch && platform ? (
            <>
              <Trail tree={tree} branch={branch} extra={[{ name: GUIDES[platform].name }]} />
              <SetupPlatform key={platform} platform={platform} />
            </>
          ) : tree && branch ? (
            <BranchPage tree={tree} branch={branch} enter={enter} />
          ) : tree ? (
            <TreePage tree={trees.find((t) => t.slug === tree.slug) ?? tree} />
          ) : (
            <FieldPage trees={trees} installed={installed} access={access} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- The field: all of Settings ----------

function FieldPage({ trees, installed, access }: { trees: Tree[]; installed: boolean; access: Access }) {
  return (
    <>
      <PageHeader
        title={
          <>
            Make it <em>yours</em>
          </>
        }
        lede="How your clips are made, where they go, and how the app looks and sounds."
      />
      <FindSetting installed={installed} access={access} />
      <ul className="tree-cards" aria-label="Settings groups">
        {trees.map((t) => (
          <li key={t.slug}>
            <A href={settingsPath(t.slug)} className="tree-card glass" data-press="">
              {/* §100.7: each group's icon sits on an icon tile (the row glass, no edge), not a lit disc. */}
              <IconTile size={56} className="tree-card__icon">
                <Icon name={t.icon} size={26} />
              </IconTile>
              <span className="tree-card__text">
                <span className="tree-card__name">{t.name}</span>
                <span className="tree-card__line">{t.line}</span>
                {/* What is inside, by name (no count: nobody acts on it). */}
                <span className="tree-card__count">{t.branches.map((b) => b.name).join(", ")}</span>
              </span>
              <Icon name="chevronRight" size={22} className="icon tree-card__go" />
            </A>
          </li>
        ))}
      </ul>
    </>
  );
}

/** How many results "Find a setting" lists at most. */
const MAX_HITS = 8;

/**
 * The search box over every apple and leaf. Its results are a listbox: Up and Down move through them, Enter opens
 * the one marked (or the best match), Escape clears, and a tap opens one. `compact` is the folder panel's copy.
 */
function FindSetting({ installed, access, compact = false }: { installed: boolean; access?: Access; compact?: boolean }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const id = useId();
  // The settings' own words say Mac; someone with a Windows helper types PC.
  const windows = useHelperComputer() === "windows";
  const hits = useMemo(() => searchSettings(windows ? query.replace(/\bpc\b/gi, "mac") : query, installed, access).slice(0, MAX_HITS), [query, windows, installed, access]);
  const typed = query.trim().length > 0;
  const open = typed && hits.length > 0;
  const helpOn = useHelpSwitch() === "on";
  const optionId = (i: number) => `${id}-hit-${i}`;
  const clearAct = useAction("clear");
  const askAct = useAction("send");

  function go(hit: SearchHit | undefined) {
    if (!hit) return;
    setQuery("");
    setActive(-1);
    navigate(hit.href);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    go(hits[active] ?? hits[0]);
  }

  function keys(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (!query) return;
      e.preventDefault();
      setQuery("");
      setActive(-1);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && open) {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i < 0 ? (step > 0 ? 0 : hits.length - 1) : (i + step + hits.length) % hits.length));
    }
  }

  // Keeps the marked result in view in a short panel.
  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  return (
    <div className={`find${compact ? " find--compact" : " glass"}`} role="search" aria-label="Search settings">
      <form className="find__form" onSubmit={submit}>
        <label className={compact ? "sr-only" : "find__label"} htmlFor={`${id}-q`}>
          Find a setting
        </label>
        <div className="find__box">
          <Icon name="search" size={20} />
          <input
            id={`${id}-q`}
            className="find__input"
            type="search"
            role="combobox"
            value={query}
            placeholder={compact ? "Find a setting" : "Try “sound” or “skills”"}
            autoComplete="off"
            enterKeyHint="go"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-describedby={`${id}-status`}
            aria-controls={`${id}-results`}
            aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(-1);
            }}
            onKeyDown={keys}
          />
          {typed ? (
            <button data-press=""
              type="button"
              className="find__clear"
              aria-label="Clear the search"
              data-act="clear"
              onClick={() => {
                setQuery("");
                setActive(-1);
                clearAct.play();
              }}
            >
              <ActGlyph act={clearAct}>
                <Icon name="x" size={18} />
              </ActGlyph>
            </button>
          ) : null}
        </div>
      </form>
      <p className={typed ? "find__status" : "sr-only"} id={`${id}-status`} role="status">
        {!typed ? "" : hits.length ? `${plural(hits.length, "setting")} found. Tap one to go there.` : `Nothing found for “${query.trim()}”. Try a shorter word, like “sound”.`}
      </p>
      <ul className="find__results" id={`${id}-results`} role="listbox" aria-label="Settings found" hidden={!open}>
        {open
          ? hits.map((hit, i) => <FindResult key={hit.apple.id} id={optionId(i)} hit={hit} active={i === active} onOpen={() => go(hit)} />)
          : null}
      </ul>
      {typed && !hits.length && helpOn ? (
        <button data-press=""
          type="button"
          className="find__ask"
          data-act="send"
          onClick={() => {
            openHelp(query.trim());
            askAct.play();
          }}
        >
          <ActGlyph act={askAct}>
            <AskMark size={22} />
          </ActGlyph>
          <span className="find__ask-text">
            <span className="find__ask-name">Ask Clip Factory</span>
            <span className="find__ask-q user-text">{query.trim()}</span>
          </span>
          <Icon name="chevronRight" size={20} />
        </button>
      ) : null}
    </div>
  );
}

function FindResult({ id, hit, active, onOpen }: { id: string; hit: SearchHit; active: boolean; onOpen: () => void }) {
  const say = useSay();
  return (
    // Picked with the pointer here, and with the keyboard from the search box (aria-activedescendant).
    <li id={id} role="option" aria-selected={active} className={`find-hit${active ? " is-active" : ""}`} onClick={onOpen}>
      <span className="find-hit__icon" aria-hidden="true">
        <Icon name={hit.branch.icon} size={20} />
      </span>
      <span className="find-hit__text">
        <span className="find-hit__name">{say(hit.apple.name)}</span>
        <span className="find-hit__path">
          {hit.tree.name} › {say(hit.branch.name)}
        </span>
        <span className={`find-hit__leaf${hit.found === "leaf" ? " is-match" : ""}`}>{say(hit.apple.leaf)}</span>
      </span>
      <Icon name="chevronRight" size={20} className="icon find-hit__go" />
    </li>
  );
}

// ---------- A tree: its branches ----------

function TreePage({ tree }: { tree: Tree }) {
  return (
    <>
      <Trail tree={tree} />
      <header className="page-head settings-head">
        <div className="page-head__text">
          <h1 className="page-head__title">{tree.name}</h1>
          <p className="page-head__lede">{tree.line}</p>
        </div>
      </header>
      <ul className="branch-cards" aria-label={`${tree.name} sections`}>
        {tree.branches.map((b) => (
          <li key={b.slug}>
            <A href={settingsPath(tree.slug, b.slug)} className="branch-card glass" data-press="">
              <IconTile size={44} className="branch-card__icon">
                <Icon name={b.icon} size={22} />
              </IconTile>
              <span className="branch-card__text">
                <span className="branch-card__name">{b.name}</span>
                <span className="branch-card__line">{b.line}</span>
              </span>
              <Icon name="chevronRight" size={20} className="icon branch-card__go" />
            </A>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------- A branch: its apples ----------

/** The found apple lights up for 2 seconds, once the page has had a moment to draw. */
const SHOW_AFTER_MS = 120;
const FOUND_MS = 2000;
/** How long an apple that draws once its data has loaded is waited for. */
const WAIT_FOR_MS = 10_000;

/**
 * Which side the page came from (§79 E4): 1 when he went deeper (or across), -1 when he went back up, 0 on the first
 * page of a visit (a page that just opens never slides). Worked out once per page change, during render.
 */
function useEnterSide(depth: number, key: string): -1 | 0 | 1 {
  const [seen, setSeen] = useState<{ key: string; depth: number; side: -1 | 0 | 1 }>({ key, depth, side: 0 });
  if (seen.key !== key) {
    const side = depth >= seen.depth ? 1 : -1;
    setSeen({ key, depth, side });
    return side;
  }
  return seen.side;
}

function BranchPage({ tree, branch, enter = 0 }: { tree: Tree; branch: Branch; enter?: -1 | 0 | 1 }) {
  const hash = useHash();
  // Your bank's "Pick my country" (§40.5.5) comes here with ?back= the bank page: its way back stays in view (pinned at
  // the bottom right) for as long as that ?back= is in the address. Read on every draw, so another branch reached in
  // the same tab never keeps it.
  const asked = typeof location === "undefined" ? null : backLink(location.search);
  const back = asked?.href === BANK_PATH ? asked : null;
  const body = useRef<HTMLDivElement>(null);
  const render = BRANCHES[`${tree.slug}/${branch.slug}`];

  // "Find a setting" (and old links) land here with #apple: bring it into view, light it up, and focus it.
  useEffect(() => {
    if (!hash) return;
    let el: HTMLElement | null = null;
    let fade: ReturnType<typeof setTimeout> | undefined;
    let watch: MutationObserver | undefined;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const jump = (): boolean => {
      const found = document.getElementById(hash);
      if (!found || !body.current?.contains(found)) return false;
      el = found;
      // A fold (Auto-posting's Test it first) opens, so what was found is on screen.
      if (el instanceof HTMLDetailsElement) el.open = true;
      // A tall apple (a grid of 30 sound cards) goes to the top, so its name and leaf stay on screen; a short one
      // sits in the middle.
      const tall = el.getBoundingClientRect().height > window.innerHeight * 0.6;
      el.scrollIntoView({ block: tall ? "start" : "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      el.classList.remove("is-found");
      void el.offsetWidth;
      el.classList.add("is-found");
      // A fold takes the focus on its summary: the part the keyboard reaches and opens with Enter or Space.
      const focusable = el instanceof HTMLDetailsElement ? (el.querySelector<HTMLElement>(":scope > summary") ?? el) : el;
      focusable.focus({ preventScroll: true });
      fade = setTimeout(() => el?.classList.remove("is-found"), FOUND_MS);
      return true;
    };
    const stop = () => {
      watch?.disconnect();
      watch = undefined;
      clearTimeout(giveUp);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
    };
    const show = setTimeout(() => {
      if (jump() || !body.current) return;
      // An apple that only draws once its list has loaded (Auto-posting's Didn't work): found as soon as it appears,
      // for a few seconds, unless he has started doing something else on the page.
      watch = new MutationObserver(() => {
        if (jump()) stop();
      });
      watch.observe(body.current, { childList: true, subtree: true });
      giveUp = setTimeout(stop, WAIT_FOR_MS);
      window.addEventListener("pointerdown", stop);
      window.addEventListener("keydown", stop);
    }, SHOW_AFTER_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(fade);
      stop();
      el?.classList.remove("is-found");
    };
  }, [hash, branch.slug]);

  return (
    <>
      <Trail tree={tree} branch={branch} />
      <header className="page-head settings-head">
        <div className="page-head__text">
          <h1 className="page-head__title">{branch.name}</h1>
          <p className="page-head__lede">{branch.line}</p>
        </div>
      </header>
      {/* Keyed on the branch so its slide (settings.css .branch-in) plays again on each branch; the page around it stays. */}
      <div
        key={branch.slug}
        className={`branch-body${enter ? ` branch-in${enter < 0 ? " is-back" : ""}` : ""}`}
        ref={body}
      >
        {render?.()}
      </div>
      {back ? (
        <div className="branch-back gp-pin" data-gp="back-pin">
          <LinkButton href={back.href} variant="glass" size="lg" icon="chevronLeft" data-gp="back" data-help-clear="">
            {backLabel(back)}
          </LinkButton>
        </div>
      ) : null}
    </>
  );
}

// ---------- The folder panel (1024 px and wider) ----------

/** The trees that start shut on a first visit: every one but the tree you are in. */
function firstVisitClosed(trees: readonly Tree[], tree: string | null): string[] {
  return trees.map((t) => t.slug).filter((slug) => slug !== tree);
}

/** The rows the arrow keys move between, top to bottom: All settings, each folder, and the branches in open folders. */
const ROWS = ".folders__home, .folders__toggle, .folders__branches:not([hidden]) .folders__branch";

function FolderPanel({
  trees,
  tree,
  branch,
  installed,
  access,
}: {
  trees: Tree[];
  tree: string | null;
  branch: string | null;
  installed: boolean;
  access: Access;
}) {
  const { closedTrees, foldersSet } = usePrefs();
  const id = useId();
  const nav = useRef<HTMLElement>(null);
  const closed = foldersSet ? closedTrees : firstVisitClosed(trees, tree);

  // A first visit opens only the current tree, and remembers that. After that, going into a tree opens its folder,
  // so the current page is always visible in the panel.
  useEffect(() => {
    if (!foldersSet) setPrefs({ closedTrees: firstVisitClosed(trees, tree), foldersSet: true });
    else if (tree && closedTrees.includes(tree)) setPrefs({ closedTrees: closedTrees.filter((t) => t !== tree) });
    // Only when the page changes: folding the current tree shut afterwards is the owner's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree]);

  const setOpen = (slug: string, open: boolean) => {
    if (open === !closed.includes(slug)) return;
    setPrefs({ closedTrees: open ? closed.filter((t) => t !== slug) : [...closed, slug], foldersSet: true });
  };

  // Arrow Up and Down move between rows, Right opens a folder (or steps into it), Left closes it (or steps out to
  // it from a branch), Home and End jump to the first and last row. Enter follows a link as usual.
  function keys(e: KeyboardEvent<HTMLElement>) {
    const row = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>(ROWS) : null;
    if (!row || !nav.current?.contains(row)) return;
    const rows = Array.from(nav.current.querySelectorAll<HTMLElement>(ROWS));
    const at = rows.indexOf(row);
    const folder = row.closest<HTMLElement>(".folders__tree");
    const slug = folder?.dataset.tree;
    const toggle = folder?.querySelector<HTMLElement>(".folders__toggle");
    let next: HTMLElement | undefined;
    if (e.key === "ArrowDown") next = rows[Math.min(at + 1, rows.length - 1)];
    else if (e.key === "ArrowUp") next = rows[Math.max(at - 1, 0)];
    else if (e.key === "Home") next = rows[0];
    else if (e.key === "End") next = rows[rows.length - 1];
    else if (e.key === "ArrowRight" && slug && row === toggle) {
      if (closed.includes(slug)) setOpen(slug, true);
      else next = folder?.querySelector<HTMLElement>(".folders__branch") ?? undefined;
    } else if (e.key === "ArrowLeft" && slug) {
      if (row === toggle) setOpen(slug, false);
      else next = toggle ?? undefined;
    } else return;
    e.preventDefault();
    next?.focus();
  }

  return (
    <nav className="folders glass" aria-label="Settings sections" ref={nav} onKeyDown={keys}>
      {/* The field has its own search box at the top; elsewhere the panel carries one. */}
      {tree ? <FindSetting installed={installed} access={access} compact /> : null}
      <A href={settingsPath()} className={`folders__home${!tree ? " is-current" : ""}`} aria-current={!tree ? "page" : undefined}>
        <Icon name="settings" size={20} />
        <span>All settings</span>
      </A>
      <ul className="folders__trees">
        {trees.map((t) => {
          const open = !closed.includes(t.slug);
          const here = tree === t.slug;
          return (
            <li key={t.slug} data-tree={t.slug} className={`folders__tree${open ? " is-open" : ""}${here ? " is-here" : ""}`}>
              <button data-press=""
                type="button"
                className={`folders__toggle${here && !branch ? " is-current" : ""}`}
                aria-expanded={open}
                aria-current={here && !branch ? "page" : undefined}
                aria-controls={`${id}-${t.slug}`}
                onClick={() => setOpen(t.slug, !open)}
              >
                <Icon name="chevronRight" size={16} className="icon folders__chevron act-turn" />
                <Icon name={t.icon} size={20} />
                <span className="folders__name" title={t.name}>
                  {t.name}
                </span>
              </button>
              <ul className="folders__branches" id={`${id}-${t.slug}`} hidden={!open}>
                {t.branches.map((b) => {
                  const current = here && branch === b.slug;
                  return (
                    <li key={b.slug}>
                      <A
                        href={settingsPath(t.slug, b.slug)}
                        className={`folders__branch${current ? " is-current" : ""}`}
                        aria-current={current ? "page" : undefined}
                        title={b.name}
                      >
                        <Icon name={b.icon} size={18} />
                        <span>{b.name}</span>
                      </A>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
