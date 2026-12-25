import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildStats } from "../src/api/mock/kpis.ts";
import type { StatsDays } from "../src/api/types.ts";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { fmtWould } from "../src/screens/stats/IfMonetized.tsx";
import { StatsPage } from "../src/screens/stats/StatsPage.tsx";
import { countryName, fmtAgainst, fmtPerClip, fmtRate, fmtUsd, heroLine, journeyNumber, timesCheaper, tipPlace, turnedOnTrack, viewsChange } from "../src/lib/statsView.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let member = false;
vi.mock("../src/app/session.tsx", async (orig) => ({
  ...(await orig<object>()),
  useSessionIfAny: () => (member ? { me: { role: "member" } } : null),
}));
const getStats = vi.fn(async (days: StatsDays) => buildStats("owner", days, Date.now()));
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => ({ getStats }) }));

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  forgetLoaded();
  sessionStorage.removeItem("cf-stats-days");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  getStats.mockClear();
  member = false;
});

it("shows the hero, three big figures and five small ones, and updates the saved period", async () => {
  await act(async () => root.render(<StatsPage />));
  expect(getStats).toHaveBeenCalledWith(28);
  expect(host.querySelectorAll("[data-kpi]")).toHaveLength(9);
  expect(host.querySelector("h1")?.textContent).toBe("Statistics");
  expect([...host.querySelectorAll("[data-kpi]")].slice(0, 4).map((e) => e.getAttribute("data-kpi"))).toEqual(["views", "per-clip", "cost", "finish"]);
  for (const title of ["Views per day", "Cost and value", "What works", "Journey", "Markets", "Forecast", "What the words mean", "Save PDF"]) expect(host.textContent).toContain(title);
  expect(host.textContent).toContain("vs the 28 days before");
  expect(host.textContent).not.toMatch(/\bCPM\b|NaN|Infinity/);
  const seven = host.querySelector<HTMLElement>('input[type="radio"]')!;
  await act(async () => seven.click());
  expect(getStats).toHaveBeenLastCalledWith(7);
  expect(sessionStorage.getItem("cf-stats-days")).toBe("7");
});

it("says what is missing instead of making numbers up", async () => {
  getStats.mockResolvedValueOnce(buildStats("bare", 28, Date.now()));
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector('[data-kpi="finish"]')?.textContent).toContain("No data");
  expect(host.querySelector('[data-kpi="cost"]')?.textContent).toContain("Set ads price");
  expect(host.textContent).toContain("Add audiences");
  expect(host.textContent).toContain("Country numbers come from YouTube once a day.");
  expect(host.textContent).toContain("Views per clip by length");
});

it("shows where the viewers are, in total and per platform, and never guesses for TikTok", async () => {
  await act(async () => root.render(<StatsPage />));
  const card = host.querySelector(".sx-vw")!;
  expect(card.querySelector(".sx-vw__top")?.textContent).toMatch(/Sweden|United States/);
  expect(card.querySelectorAll(".sx-vw__row")).toHaveLength(5);
  const of = (p: string) => card.querySelector(`[data-platform="${p}"]`)?.textContent;
  expect(of("youtube")).toContain("Sweden");
  expect(of("instagram")).toContain("By people reached");
  expect(of("facebook")).toContain("No countries yet");
  expect(of("tiktok")).toContain("TikTok doesn't share countries");
});

it("never calls followers viewers", async () => {
  const view = buildStats("owner", 28, Date.now());
  const rows = [{ country: "SE", share: 1 }];
  const place = { platform: "facebook" as const, state: "ok" as const, basis: "followers" as const, asOf: "2026-12-25", rows };
  getStats.mockResolvedValueOnce({ ...view, viewers: { days: 28, total: { rows, coverage: ["facebook"], viewsCovered: 1 }, platforms: [place] } });
  await act(async () => root.render(<StatsPage />));
  const card = host.querySelector(".sx-vw")!;
  expect(card.querySelector("h2")?.textContent).toBe("Where your followers are");
  expect(card.textContent).not.toMatch(/viewers/i);
  expect(card.textContent).toContain("Most followers");
  expect(card.textContent).toContain("of followers, all platforms together");
  expect(card.querySelector('[data-platform="facebook"]')?.textContent).toContain("By followers");
});

it("prints final figures and the open word list", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  await act(async () => root.render(<StatsPage />));
  const words = () => host.querySelector<HTMLDetailsElement>(".sx-words details")!;
  expect(words().open).toBe(false);
  const save = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save PDF")!;
  await act(async () => save.click());
  expect(print).toHaveBeenCalledTimes(1);
  expect(words().open).toBe(true);
  await act(async () => void window.dispatchEvent(new Event("afterprint")));
  vi.unstubAllGlobals();
});

it("gives a fresh account a direct path to review", async () => {
  getStats.mockResolvedValueOnce(buildStats("start", 28, Date.now()));
  await act(async () => root.render(<StatsPage />));
  expect(host.textContent).toContain("No numbers yet");
  expect(host.querySelector(".empty a")?.getAttribute("href")).toBe("/review");
});

it("celebrates only a transition to on track", () => {
  const step = { ...buildStats("owner", 28, Date.now()).journey[0]!, state: "on_track" as const };
  expect(turnedOnTrack(null, [step])).toEqual([]);
  expect(turnedOnTrack(new Map([[step.key, "watch"]]), [step])).toEqual([step.key]);
  expect(turnedOnTrack(new Map([[step.key, "on_track"]]), [step])).toEqual([]);
});

it("keeps owner figures private on a direct link after a role change", async () => {
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelectorAll("[data-kpi]")).toHaveLength(9);
  member = true;
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector("[data-kpi]")).toBeNull();
  expect(host.textContent).toContain("Only the owner");
  expect(getStats).toHaveBeenCalledTimes(1);
});

it("compares only with a fair earlier period and never rounds a cost down to nothing", () => {
  expect(viewsChange(118, 100, 28)).toEqual({ text: "+18% vs the 28 days before", tone: "up" });
  expect(viewsChange(50, 100, 7)?.tone).toBe("down");
  expect(viewsChange(50, 0, 7)).toBeNull();
  expect(viewsChange(50, null, 90)).toBeNull();
  expect(fmtUsd(0.004)).toBe("<$0.01");
  expect(countryName("SE")).toBe("Sweden");
  const view = buildStats("owner", 28, Date.now());
  expect(heroLine({ ...view, reach: { ...view.reach, milestone: { views: 100_000, days: 1 }, clipsPosted: 24 } })).toBe("100K views in 1 day. 24 clips posted.");
});

it("shows a platform that gained views without a new post in the chart", async () => {
  const view = buildStats("owner", 7, Date.now());
  getStats.mockResolvedValueOnce({ ...view, platforms: [] });
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector(".sx-chart table thead")?.textContent).toContain("TikTok");
});

it("keeps the page in a quiet period after posting, and says so", async () => {
  const view = buildStats("owner", 7, Date.now());
  getStats.mockResolvedValueOnce({
    ...view,
    reach: { ...view.reach, totalViews: 0, clipsPosted: 0, viewsPerClip: null, milestone: null, previousViews: null },
    efficiency: { ...view.efficiency, clipsMade: 0, clipsPublished: 0, publishedShare: null },
  });
  await act(async () => root.render(<StatsPage />));
  expect(host.textContent).toContain("Nothing in the last 7 days.");
  expect(host.textContent).not.toContain("No numbers yet");
  expect(host.textContent).toContain("Forecast");
});

it("writes per-clip views in full, floors times cheaper and never rounds a missed target onto it", () => {
  expect(fmtPerClip(1010.1)).toBe("1,010");
  expect(fmtPerClip(21_300)).toBe("21.3K");
  expect(timesCheaper(0.56, 9.5)).toBe("16x cheaper");
  expect(timesCheaper(2, 1)).toBe("Ads are cheaper");
  const step = { key: "perform", value: 34.6, target: 35, better: "higher", state: "watch" } as const;
  expect(journeyNumber(step)).toBe("34.6%");
  expect(journeyNumber(step, 0.34996)).toBe("34.9%");
  expect(fmtRate(0.346)).toBe("35%");
  expect(fmtAgainst(0.346, 0.35, "higher")).toBe("34.6%");
  expect(journeyNumber({ ...step, key: "grow", value: 0.2, target: 50, better: "lower", state: "on_track" }, 0.0025)).toBe("0.3%");
  expect(fmtRate(0.0004)).toBe("<0.1%");
  expect(journeyNumber({ ...step, key: "grow", value: 50.2, target: 50, better: "lower" })).toBe("50.2%");
});

it("shows what the views would have made, as an estimate, apart from real money and left out of the handout", async () => {
  await act(async () => root.render(<StatsPage />));
  const card = host.querySelector<HTMLElement>(".sx-if")!;
  expect(card.querySelector("h2")?.textContent).toBe("If you were monetized");
  expect(card.textContent).toContain("An estimate, in US dollars");
  expect(card.querySelector(".sx-if__about")?.textContent).toBe("Last 28 days, about ");
  expect(card.textContent).toContain("Reused clips may earn nothing.");
  expect(card.classList.contains("sx-noprint")).toBe(true);
  // Right after the five small figures, before the chart.
  expect(card.previousElementSibling?.classList.contains("sx-strip")).toBe(true);
  expect(card.nextElementSibling?.classList.contains("sx-views")).toBe(true);
  expect([...card.querySelectorAll(".sx-if__row")].map((r) => r.getAttribute("data-platform"))).toEqual(["youtube", "tiktok", "instagram", "facebook", "x"]);
  const tiktok = card.querySelector('[data-platform="tiktok"]')!;
  expect(tiktok.querySelector(".sx-if__num")?.textContent).toBe("$0.00");
  expect(tiktok.textContent).toMatch(/Only clips of 1 minute or more count\. At that length: about \$[\d.,]+, not counted\./);
  expect(card.querySelector(".sx-if__all")?.textContent).toMatch(/^All posts still in the app: about \$/);
  expect(card.querySelector('a[href="/money"]')?.textContent).toContain("Money you really earned is on Money");
  const sources = [...card.querySelectorAll('a[target="_blank"]')];
  expect(sources).toHaveLength(10);
  expect(card.textContent).toContain("Checked 24 Dec 2026");
  expect(card.textContent).not.toMatch(/\bRPM\b|\bCPM\b|NaN/);
});

it("leaves the estimate out when the server sends none", async () => {
  const { ifMonetized: _gone, ...old } = buildStats("owner", 28, Date.now());
  getStats.mockResolvedValueOnce(old);
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector(".sx-if")).toBeNull();
  expect(host.textContent).toContain("Views per day");
});

it("writes small amounts plainly", () => {
  expect([0, 0.004, 0.5, 99.999, 1234.4].map(fmtWould)).toEqual(["$0.00", "less than 1¢", "$0.50", "$100.00", "$1,234"]);
});

it("never says about less than a cent for clips that are too short", async () => {
  const data = buildStats("owner", 28, Date.now());
  const tiktok = data.ifMonetized!.rows.find((r) => r.platform === "tiktok")!;
  tiktok.ifLongerUsd = 0.0068;
  getStats.mockResolvedValueOnce(data);
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector('.sx-if__row[data-platform="tiktok"] .sx-if__why')?.textContent).toBe(
    "Only clips of 1 minute or more count. At that length: less than 1¢, not counted.",
  );
});

it("shows the picked day as a card: views, one row per platform with its mark, and the total", async () => {
  await act(async () => root.render(<StatsPage />));
  const plot = host.querySelector<HTMLElement>(".sx-chart__plot")!;
  await act(async () => plot.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  const card = plot.querySelector(".sx-tip__card")!;
  const rows = [...card.querySelectorAll(".sx-tip__rows .sx-tip__row")];
  expect(rows.length).toBe(host.querySelectorAll(".sx-legend .mark").length);
  for (const r of rows) {
    expect(r.querySelector("svg.mark")).not.toBeNull();
    expect(r.querySelector(".sx-tip__val")?.textContent).toMatch(/^\d/);
  }
  expect(card.textContent).toContain("Total so far");
  expect(host.querySelector('.sx-chart [aria-live="polite"]')?.textContent).toContain("in total");
});

it("keeps the day card inside the chart at every width", () => {
  for (const [width, bar] of [[240, 4], [330, 40], [495, 10], [520, 10], [700, 90], [1180, 160]] as const) {
    for (let x = 0; x <= width; x += 5) {
      const { side, left } = tipPlace(x, bar, width);
      const w = side === "above" ? Math.min(288, width) : 232;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + w).toBeLessThanOrEqual(width);
      if (side === "right") expect(left).toBeGreaterThan(x + bar / 2);
      if (side === "left") expect(left + w).toBeLessThan(x - bar / 2);
    }
  }
});
