// §101 S14 (the reel look, 2026-12-16): the counts are CountStats of unequal widths (views wide, then Made, To review
// and Posted), the setup's progress is the slate's step dots (a progress bar with its words), the videos being made
// are slate rows (the eight dots with their words). The checks below are the same, against the new parts.
//
// The Dashboard on the liquid-glass contract (web/src/stories/styles/GLASS-CONTRACT.md): the counts are big light
// numerals with a small unit (StatNumeral), one solid cream card sits among the glass tiles (the next video, with an
// orange toggle that saves its music in the workspace's settings), the setup's progress is an arc with a knob
// (ArcDial, a progress bar with words), and pills pick what "What happened lately" shows. The tiles keep the
// contract's order (§45.16.3), and nothing on the page is ever `disabled` (kid-proof: aria-disabled instead).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import { mockStoriesApi } from "../src/stories/api/mock/index.ts";
import { setMockLatency } from "../src/stories/api/mock/store.ts";
import type { StoriesApi, StoriesDashboard } from "../src/stories/api/types.ts";
import { forgetDashboards, forgetOnboarding, refreshDashboard, refreshOnboarding } from "../src/stories/ui.tsx";
import { resetWorkspaceMemory } from "../src/stories/workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../src/lib/router.ts", async (orig) => {
  const real = await orig<typeof import("../src/lib/router.ts")>();
  return { ...real, navigate: () => undefined };
});

const { DashboardScreen, activityPills, splitCount, videosUnit } = await import("../src/stories/screens/Dashboard.tsx");

const line = (kind: StoriesDashboard["activity"][number]["kind"], i: number): StoriesDashboard["activity"][number] => ({ at: new Date(Date.now() - i * 60_000).toISOString(), kind, storyId: `S${i}`, title: `Story ${i}` });

describe("the numerals and the pills", () => {
  it("splitCount: a big numeral and its small unit (plain counts have none)", () => {
    expect(splitCount(5)).toEqual({ num: "5" });
    expect(splitCount(214)).toEqual({ num: "214" });
    expect(splitCount(1500)).toEqual({ num: "1.5", unit: "K" });
    expect(splitCount(2_000_000)).toEqual({ num: "2", unit: "M" });
  });

  it("videosUnit: the small unit of a count of videos (one video, K videos)", () => {
    expect(videosUnit(1)).toBe("video");
    expect(videosUnit(0)).toBe("videos");
    expect(videosUnit(5)).toBe("videos");
    expect(videosUnit(1500)).toBe("K videos");
  });

  it("activityPills: All, then only the kinds in the list, in one fixed order; no pills for one kind", () => {
    expect(activityPills([])).toEqual([]);
    expect(activityPills([line("made", 1), line("made", 2)])).toEqual([]);
    expect(activityPills([line("posted", 1), line("made", 2), line("failed", 3), line("made", 4)]).map((p) => p.label)).toEqual(["All", "Made", "Posted", "Stopped"]);
  });
});

describe("the Dashboard's glass", () => {
  let host: HTMLElement;
  let root: Root;
  let api: StoriesApi;
  const $ = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);
  const $$ = <T extends Element = HTMLElement>(sel: string) => Array.from(host.querySelectorAll<T>(sel));
  const settle = async () => {
    for (let i = 0; i < 8; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
  };

  beforeEach(async () => {
    localStorage.clear();
    resetWorkspaceMemory();
    forgetDashboards();
    forgetOnboarding();
    forgetLoaded();
    setMockLatency(0);
    api = mockStoriesApi();
    setStoriesApi(api);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () =>
      root.render(
        <ToastProvider>
          <DashboardScreen ws="stories" page={{ name: "dashboard" }} />
        </ToastProvider>,
      ),
    );
    await settle();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setStoriesApi(null);
  });

  it("keeps the tiles in the contract's order, each a glass card; the counts are big numerals", () => {
    const tiles = $$(".st-tiles > .st-tile");
    expect(tiles.map((e) => (e.querySelector(".st-tile__title, .st-reel-stat__label")?.textContent ?? "").replace(/\d+$/, "").trim())).toEqual([
      "Needs you",
      "Views",
      "Made",
      "To review",
      "Posted",
      "Being made now",
      "Connected accounts",
      "How the videos do",
      "What happened lately",
    ]);
    for (const t of tiles) expect(t.classList.contains("st-glass"), t.className).toBe(true);
    const stats = $$(".st-dash-stat");
    expect(stats).toHaveLength(4);
    // §101 S14: the views lead the row, wide; the three counts of videos are compact.
    expect(stats.map((s) => s.classList.contains("st-dash-stat--wide"))).toEqual([true, false, false, false]);
    for (const s of stats) {
      expect(s.querySelector(".st-reel-stat__fig")?.textContent).toMatch(/^\d/);
      // Readers hear the count once with what it is; no icon fills the tile (a CountStat is a label, a figure, a line).
      expect(s.querySelector(".sr-only")?.textContent).toMatch(/^(Views|Made|To review|Posted): \d/);
      expect(s.querySelector("svg, .st-round-btn")).toBeNull();
    }
    for (const s of stats.slice(1)) expect(s.querySelector(".st-reel-stat__chg")?.textContent).toMatch(/^videos?$/);
    expect(stats[0]!.querySelector(".st-reel-stat__chg")?.textContent).toMatch(/^(No numbers yet|from \d+ posts?)$/);
    // The views are the row's wide figure, so How the videos do shows the other three (no number twice).
    // §101 S4 (one number face a page, changed on purpose): the three are count stats, as is Connected accounts' "1 of 5".
    expect($$(".st-perf__item .st-reel-stat__label").map((e) => e.textContent)).toEqual(["Likes", "Comments", "Shares"]);
    expect($(".st-tile .st-tile__big .st-reel-stat__fig")?.textContent).toMatch(/^\d+$/);
    expect($(".st-tile .st-tile__big .st-reel-stat__chg")?.textContent).toBe("of 5");
  });

  it("has one cream card, the next video, whose orange toggle saves its music in the workspace", async () => {
    const creams = $$(".st-cream");
    expect(creams).toHaveLength(1);
    const card = creams[0]!;
    expect(card.classList.contains("st-tile")).toBe(false);
    expect(card.querySelector("h2")?.textContent).toBe("Next video");
    const before = (await api.getWorkspace("stories")).configuration.defaultDurationSec;
    expect(card.querySelector(".st-dash-next__num")?.textContent).toBe(String(before));
    // The page's one number face (§101 S4): the mono figures.
    expect(card.querySelector(".st-dash-next__len")).not.toBeNull();
    const music = card.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(music.getAttribute("aria-label")).toBe("Music");
    const was = music.getAttribute("aria-checked") === "true";
    await act(async () => music.click());
    await settle();
    expect(music.getAttribute("aria-checked")).toBe(String(!was));
    expect((await api.getWorkspace("stories")).configuration.musicOn).toBe(!was);
    // The word beside it is its label: a tap on "Music" flips it back.
    await act(async () => card.querySelector<HTMLLabelElement>("label")!.click());
    await settle();
    expect((await api.getWorkspace("stories")).configuration.musicOn).toBe(was);
  });

  it("has its head on a backing plate and one orange main action: the setup's way on while it is open", async () => {
    const o = await api.getOnboarding("stories");
    expect(o.finishedAt).toBeFalsy();
    // One plate: the shell's page head itself, never a second plate around it or inside it.
    expect($(".st-dash > header.st-head.st-plate")).not.toBeNull();
    expect($$(".st-dash .st-plate .st-head, .st-dash .st-head .st-plate")).toEqual([]);
    const mains = $$(".st-dash .st-btn--main");
    expect(mains.map((m) => m.textContent?.trim())).toEqual(["Carry on"]);
    expect($(".st-setupcard .st-btn--main")).not.toBeNull();
    // Every Needs you row opens with a glass button.
    expect($$(".st-needs-list__item a.st-btn").length).toBeGreaterThan(0);
    expect($$(".st-needs-list .st-btn--main")).toEqual([]);
  });

  it("shows the setup's progress on the slate's step dots: a progress bar with its words", async () => {
    const o = await api.getOnboarding("stories");
    const dots = $('.st-setupcard [role="progressbar"]')!;
    expect(dots.classList.contains("st-reel-dots")).toBe(true);
    expect(dots.querySelectorAll(".st-reel-dot")).toHaveLength(o.total);
    expect(dots.querySelectorAll(".st-reel-dot--done")).toHaveLength(o.done);
    expect(dots.getAttribute("aria-valuetext")).toBe(`${o.done} of ${o.total} done`);
    expect(dots.getAttribute("aria-valuenow")).toBe(String(o.done));
    // §96: the title is short: the next step, with one caption; the done count is the dots' own words (above).
    const left = o.steps.filter((s) => s.state !== "done" && s.step !== "done");
    expect($(".st-setupcard h2")?.textContent).toBe(left[0]!.label);
    // Changed on purpose (the craft review): the dots, the figure and the title tell one step. Each dot is its own
    // step's state, the next step is the lit one, and the figure is its own number (03/11), for sight only.
    const counted = o.steps.filter((s) => !(s.state === "skipped" && ["instagram", "tiktok", "youtube", "facebook", "x"].includes(s.step)));
    const at = counted.findIndex((s) => s.step === left[0]!.step);
    expect(Array.from(dots.querySelectorAll(".st-reel-dot")).map((d) => d.getAttribute("data-state"))).toEqual(
      counted.map((s, i) => (i === at ? "now" : s.state === "done" ? "done" : s.state === "skipped" ? "skipped" : "off")),
    );
    expect($(".st-setupcard__num")?.textContent).toBe(`${String(at + 1).padStart(2, "0")}/${String(o.total).padStart(2, "0")}`);
    // Carry on is the one main action, a solid fill (st-dashboard.css: no glow).
    expect($(".st-setupcard .st-btn--main")?.textContent).toBe("Carry on");
  });

  it("picks what happened lately with pills: one tap shows only that kind, All shows everything again", async () => {
    const all = $$(".st-activity__row").length;
    const pills = $$<HTMLButtonElement>('.st-dash-pills [role="radio"]');
    expect(pills[0]?.textContent).toBe("All");
    expect(pills[0]?.getAttribute("aria-checked")).toBe("true");
    const made = pills.find((p) => p.textContent === "Made")!;
    await act(async () => made.click());
    expect(made.getAttribute("aria-checked")).toBe("true");
    const shown = $$(".st-activity__row");
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(all);
    for (const r of shown) expect(r.classList.contains("st-activity__row--made")).toBe(true);
    await act(async () => pills[0]!.click());
    expect($$(".st-activity__row")).toHaveLength(all);
  });

  /** The Connected accounts tile, after the dashboard and the setup were read again. */
  const accountsTile = async () => {
    await act(async () => {
      await refreshDashboard("stories");
      await refreshOnboarding("stories");
    });
    await settle();
    return $$(".st-tile").find((t) => t.querySelector("h2")?.textContent?.includes("Connected accounts"))!;
  };

  it("counts only the platforms not skipped: X skipped is gone from the tile, its line and the setup's list (the owner, 24 Nov)", async () => {
    const before = await accountsTile();
    expect(before.querySelector(".st-tile__big .st-reel-stat__chg")?.textContent).toBe("of 5");
    expect($$(".st-accounts__row")).toHaveLength(5);
    await api.patchOnboarding("stories", { step: "x", skipped: true });
    const tile = await accountsTile();
    const connected = (await api.social("stories")).accounts.filter((a) => a.connectionStatus === "connected" && !a.skipped).length;
    expect(tile.querySelector(".st-tile__big .st-reel-stat__fig")?.textContent).toBe(String(connected));
    expect(tile.querySelector(".st-tile__big .st-reel-stat__chg")?.textContent).toBe("of 4");
    expect($$(".st-accounts__row")).toHaveLength(4);
    expect($$(".st-accounts__row .sr-only").map((n) => n.textContent)).toEqual(["YouTube: ", "TikTok: ", "Instagram: ", "Facebook: "]);
    // Nothing on the dashboard asks for X any more: not Needs you, not the setup card's "Still to do".
    expect($$(".st-needs-list__item").some((i) => i.querySelector(".st-needs-list__mark")?.getAttribute("title") === "X")).toBe(false);
    expect($(".st-setupcard")?.textContent).not.toContain("Connect X");
    const o = await api.getOnboarding("stories");
    const left = o.steps.filter((s) => s.state !== "done" && s.step !== "done" && s.step !== "x");
    expect(o.steps.find((s) => s.step === "x")?.state).toBe("skipped");
    expect(left.length).toBeGreaterThan(3);
    // §96: the next step as the slate's title (never a skipped one); the dots say how many are done.
    expect($(".st-setupcard h2")?.textContent).toBe(left[0]!.label);
    expect(o.total).toBe(10);
    expect($$(".st-setupcard .st-reel-dot")).toHaveLength(10);
    expect($('.st-setupcard [role="progressbar"]')?.getAttribute("aria-valuetext")).toBe(`${o.done} of 10 done`);
  });

  it("says Nothing to connect, with no number, when every platform is skipped", async () => {
    await api.disconnectSocial("stories", "youtube");
    for (const step of ["youtube", "tiktok", "instagram", "facebook", "x"] as const) await api.patchOnboarding("stories", { step, skipped: true });
    const tile = await accountsTile();
    expect(tile.querySelector(".st-tile__big")).toBeNull();
    expect(tile.querySelector(".st-tile__note")?.textContent).toBe("Nothing to connect.");
    expect(tile.querySelectorAll(".st-accounts__row")).toHaveLength(0);
    expect(tile.querySelector("a")?.getAttribute("href")).toBe("/stories/connections");
    expect(tile.querySelector("a")?.textContent).toBe("Open Social accounts");
    expect(tile.textContent).not.toMatch(/of 0|of 5/);
  });

  it("is kid-proof: nothing on it is ever disabled, and the videos being made are slate rows that open the studio", () => {
    expect($$(".st-dash button:disabled, .st-dash [disabled]")).toEqual([]);
    const row = $<HTMLAnchorElement>("a.st-making__row");
    expect(row?.getAttribute("href")).toMatch(/^\/stories\/production\//);
    // The eight step dots, read as the video and its step ("Its title, step 4 of 8: Animate"), and 04/08 beside them.
    const dots = row?.querySelector(".st-reel-dots[role='img']");
    expect(dots?.querySelectorAll(".st-reel-dot")).toHaveLength(8);
    expect(dots?.getAttribute("aria-label")).toMatch(/, step \d of 8: /);
    expect(row?.querySelector(".st-making__step")?.textContent).toMatch(/^0\d\/08 · /);
  });

  // Changed on purpose (the review: never drop which account, an error or its fix): a post's or an account's sentence is
  // on the row itself; the same check that every such row names its account and says what to do.
  // Changed again on purpose (§105, the owner, 16 Dec: "the text is just everywhere"): the row keeps the sentence's first
  // part (what is wrong, which account) on the row, and the rest (the how) waits in one How fold beside the row's fix
  // button, as the shell's Needs you bar has done since §79 C7. Nothing of the sentence is lost: the row and its fold
  // together say all of it.
  it("names the account on every Needs you row that offers posting or reconnecting, its sentence on the row", () => {
    const rows = $$(".st-needs-list__item").filter((r) => r.querySelector(".st-needs-list__mark[title]"));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.querySelector(".st-needs-list__who")?.textContent?.length).toBeGreaterThan(0);
      const line = r.querySelector(".st-needs-list__text .st-needs-list__line")?.textContent ?? "";
      expect(line.length).toBeGreaterThan(0);
      // The fold, when there is one, is the How (never the More of a check), and it holds the rest of the sentence.
      const how = r.querySelector("details.st-needs-list__more");
      if (how) {
        expect(how.classList.contains("st-needs-list__how")).toBe(true);
        expect(how.querySelector("summary")?.textContent?.trim()).toBe("How");
        expect(how.querySelector(".st-needs-list__why")?.textContent?.trim().length).toBeGreaterThan(0);
      }
      expect(r.querySelector(".st-needs-list__actions")).not.toBeNull();
    }
  });
});

describe("refreshDashboard after a skip or an Un-skip", () => {
  afterEach(() => {
    forgetDashboards();
    setStoriesApi(null);
  });

  it("fresh waits for a read already on its way (it may have left before the change), then reads once more", async () => {
    forgetDashboards();
    setMockLatency(0);
    const real = mockStoriesApi();
    const open: (() => void)[] = [];
    let reads = 0;
    setStoriesApi({
      ...real,
      dashboard: (ws: string) => {
        reads++;
        return new Promise<StoriesDashboard>((resolve, reject) => open.push(() => void real.dashboard(ws).then(resolve, reject)));
      },
    });
    const poll = refreshDashboard("stories");
    // Without `fresh`, a second call joins the read on its way.
    expect(refreshDashboard("stories")).toBe(poll);
    expect(reads).toBe(1);
    let done = false;
    const after = refreshDashboard("stories", { fresh: true }).then(() => {
      done = true;
    });
    expect(reads).toBe(1);
    open.shift()!();
    await poll;
    // The old read is in; one more starts and the change waits for it.
    await vi.waitFor(() => expect(reads).toBe(2));
    expect(done).toBe(false);
    open.shift()!();
    await after;
    expect(done).toBe(true);
    expect(reads).toBe(2);
  });

  it("fresh with nothing on its way is a plain read", async () => {
    forgetDashboards();
    setMockLatency(0);
    const real = mockStoriesApi();
    let reads = 0;
    setStoriesApi({ ...real, dashboard: (ws: string) => (reads++, real.dashboard(ws)) });
    await refreshDashboard("stories", { fresh: true });
    expect(reads).toBe(1);
  });
});
