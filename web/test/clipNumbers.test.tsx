// Clip page › Best time to post, Your weeks and Compare (docs/CONTRACTS.md §84).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { mockNumbers } from "../src/api/mock/numbers.ts";
import type { BestTime, ClipPerformance, NumbersView, WeekTotal } from "../src/api/types.ts";
import { BestTimes, WeekHistory } from "../src/screens/clip/ClipNumbers.tsx";
import { CompareTable } from "../src/screens/clip/ClipCompare.tsx";
import { bestRows, compareRows, lift, localHour, weekBars, WEEKS_SHOWN } from "../src/screens/clip/numbers.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});
function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function week(i: number, views: number, posts = 3): WeekTotal {
  const from = new Date(Date.UTC(2026, 11, 7) - i * 7 * 86_400_000);
  return {
    week: `W${i}`,
    from: from.toISOString(),
    to: new Date(from.getTime() + 7 * 86_400_000).toISOString(),
    posts,
    views,
    day7Views: 0,
    measured: 0,
    platforms: {},
    final: false,
  };
}

function perf(hook: string, totals: Partial<ClipPerformance["totals"]>): ClipPerformance {
  return {
    clip: { clipId: hook, hook } as ClipPerformance["clip"],
    posts: [],
    series: {},
    totals: { views: 0, likes: 0, comments: 0, shares: 0, platformsPosted: 1, ...totals },
    bestPlatform: null,
    bestThisWeek: false,
    week: null,
    weekAnchorAt: "",
  };
}

describe("best time", () => {
  it("shows the UTC hour in the owner's own clock", () => {
    const at = new Date(Date.UTC(2026, 11, 14, 12));
    const local = new Date(Date.UTC(2026, 11, 14, 18)).toLocaleTimeString("en-US", { hour: "numeric" });
    expect(localHour(18, at, "en-US")).toBe(local);
  });

  it("only says a lead when the best hour really beats the usual", () => {
    const b: BestTime = { platform: "tiktok", measured: 9, hourUtc: 1, views: 1000, typical: 600, lift: 1.7 };
    expect(lift(b)).toBe(1.7);
    expect(lift({ ...b, lift: null })).toBeNull();
    expect(lift({ platform: "x", measured: 2, needed: 4 })).toBeNull();
  });

  it("lists answers first and hides apps with no posts", () => {
    const view: NumbersView = {
      bestTimes: [
        { platform: "youtube", measured: 2, needed: 4 },
        { platform: "tiktok", measured: 8, hourUtc: 19, views: 10, typical: 5, posts: 3 },
        { platform: "x", measured: 0, needed: 6 },
      ],
      bestTimesAt: null,
      weeks: [],
    };
    expect(bestRows(view).map((r) => r.platform)).toEqual(["tiktok", "youtube"]);
    const html = mount(<BestTimes view={view} />);
    expect(html.textContent).toContain("Best time to post");
    expect(html.textContent).toContain("4 more posts to know");
    // Never changes auto-posting: the fold says the owner's times stay.
    expect(html.textContent).toContain("Auto-posting keeps the times you set");
  });

  it("shows nothing before the first daily run", () => {
    const html = mount(<BestTimes view={{ bestTimes: [], bestTimesAt: null, weeks: [] }} />);
    expect(html.textContent).toBe("");
  });
});

describe("your weeks", () => {
  it("shows the newest weeks oldest first, each against the tallest", () => {
    const weeks = Array.from({ length: 12 }, (_, i) => week(i, (i + 1) * 100));
    const bars = weekBars(weeks, Date.UTC(2026, 11, 9));
    expect(bars).toHaveLength(WEEKS_SHOWN);
    expect(bars.map((b) => b.week)).toEqual(["W7", "W6", "W5", "W4", "W3", "W2", "W1", "W0"]);
    expect(bars[0]!.share).toBe(1);
    expect(bars.at(-1)!.share).toBeCloseTo(0.125);
    expect(bars.at(-1)!.current).toBe(true);
    expect(bars[0]!.current).toBe(false);
  });

  it("speaks every week and says the totals are kept", () => {
    const html = mount(<WeekHistory view={mockNumbers(Date.UTC(2026, 11, 14, 9))} now={Date.UTC(2026, 11, 14, 9)} />);
    expect(html.querySelectorAll(".perf-weeks__week")).toHaveLength(WEEKS_SHOWN);
    expect(html.textContent).toContain("This week:");
    expect(html.textContent).toContain("Kept for good");
  });
});

describe("compare", () => {
  it("marks the side with more on each row, and a tie as same", () => {
    const rows = compareRows(perf("A", { views: 900, likes: 5, comments: 2 }), perf("B", { views: 300, likes: 9, comments: 2 }));
    expect(rows.map((r) => r.more)).toEqual(["a", "b", "same", "same"]);
  });

  it("shows both clips side by side", () => {
    const html = mount(<CompareTable a={perf("A", { views: 1200 })} b={perf("The other one", { views: 40 })} onChange={() => {}} />);
    expect(html.textContent).toContain("This clip");
    expect(html.textContent).toContain("The other one");
    expect(html.querySelector("tr[data-more='a'] td.is-more")?.textContent).toBe("1,200");
  });
});
