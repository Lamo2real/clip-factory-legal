// The money chart (screens/money/MoneyChart.tsx, docs/CONTRACTS.md §27.4 and the package-14 §, in the beat-bar look
// of §100.7): one app's money is one neutral series with the latest day (today) in vermilion, stacked bars keep their
// two tones, the "partial" look and round only their top, the tip and the list give each app's part, the highest
// amount says "Top day", and at most three dates sit under it.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MoneyChartPoint, MoneyCurrencySummary, MoneySummary, Platform } from "../src/api/types.ts";
import { BAR_BEAT, BAR_OFF, chartTicks, MoneyChart, splitText } from "../src/screens/money/MoneyChart.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const change = { previousPeriodMicros: null, changePct: null, direction: "none" as const };
function entryOf(platforms: Platform[], points: MoneyChartPoint[]): MoneyCurrencySummary {
  return {
    currency: "USD",
    tag: "Apps' estimates",
    platforms,
    coveredDays: 30,
    monthly: { amountMicros: 0, from: "2026-11-01", to: "2026-11-03", ...change },
    weekly: { amountMicros: 0, from: "2026-11-01", to: "2026-11-03", ...change },
    daily: { averageMicros: 0, from: "2026-11-01", to: "2026-11-03", latest: null, ...change },
    yearly: { paceMicros: 0, last365Micros: null },
    chart: { period: 7, bucket: "day", from: "2026-11-01", to: "2026-11-03", points },
  };
}
const summary = { through: "2026-11-03" } as MoneySummary;
const day = (d: string, byPlatform: Partial<Record<Platform, number>>, partial = false): MoneyChartPoint => ({
  start: d,
  end: d,
  amountMicros: Object.values(byPlatform).reduce((a, v) => a + (v ?? 0), 0),
  byPlatform,
  ...(partial ? { partial: true as const } : {}),
});

let host: HTMLDivElement;
let root: Root;
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 300 });
  (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  if (width) Object.defineProperty(HTMLElement.prototype, "clientWidth", width);
});
const draw = (e: MoneyCurrencySummary) => act(() => root.render(<MoneyChart summary={summary} entry={e} />));
const fills = () => [...host.querySelectorAll<SVGElement>(".dash-bar")].map((b) => b.style.fill);

describe("MoneyChart", () => {
  // §100.7 changed this on purpose: a one-app chart was coloured by its app; it is now one neutral series (the app is
  // in the tip, the list and the tag), and only today, the latest day, is the accent. Still checked per bar.
  it("draws a one-app chart as one neutral series; a today with no money draws no accent bar", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { facebook: 2_000_000 }), day("2026-11-02", { facebook: 1_000_000 }), day("2026-11-03", {})]));
    expect(fills()).toEqual([BAR_OFF, BAR_OFF]);
    expect(host.querySelectorAll(".dash-bar.is-beat")).toHaveLength(0);
    expect(host.querySelector(".dash-legend")).toBeNull();
  });

  it("lights only today, the latest day, in the accent", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { youtube: 2_000_000 }), day("2026-11-02", { youtube: 500_000 })]));
    expect(fills()).toEqual([BAR_OFF, BAR_BEAT]);
    expect(host.querySelectorAll(".dash-bar.is-beat")).toHaveLength(1);
  });

  it("puts at most three dates under the chart: the first, the middle and the last", () => {
    const days = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"].map((d) => day(d, { youtube: 1 }));
    expect(chartTicks(days)).toHaveLength(3);
    expect(chartTicks(days.slice(0, 2))).toHaveLength(2);
    expect(chartTicks([])).toEqual([]);
    draw(entryOf(["youtube"], days));
    expect(host.querySelectorAll(".dash-chart__ticks > span")).toHaveLength(3);
  });

  it("stacks two apps: partial days stay faint, only the top piece is rounded, each app's part in the list", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { youtube: 1_000_000, facebook: 3_000_000 }), day("2026-11-02", { youtube: 2_000_000 }, true)]));
    const stacks = [...host.querySelectorAll(".dash-bar-stack")];
    expect(stacks).toHaveLength(2);
    expect(stacks[1]!.classList.contains("is-partial")).toBe(true);
    const [bottom, topPiece] = [...stacks[0]!.querySelectorAll("path")];
    expect(bottom!.getAttribute("d")).not.toContain("A");
    expect(topPiece!.getAttribute("d")).toContain("A");
    // The second day's only piece (YouTube) is its top, so it is rounded even though Facebook is stacked above.
    expect(stacks[1]!.querySelector("path")!.getAttribute("d")).toContain("A");
    const split = [...host.querySelectorAll(".dash-chart__split")].map((s) => s.textContent);
    expect(split).toEqual(["YouTube $2.00, Facebook $0.00", "YouTube $1.00, Facebook $3.00"]);
  });

  it("labels the highest amount Top day", () => {
    draw(entryOf(["youtube"], [day("2026-11-01", { youtube: 2_500_000 })]));
    expect(host.querySelector(".dash-chart__max")!.textContent).toBe("Top day $2.50");
  });

  const card = () => host.querySelector(".sx-tip__card");
  const rows = () => [...host.querySelectorAll(".sx-tip__rows .sx-tip__row")].map((r) => [r.querySelector(".sx-tip__name")!.textContent, r.querySelector(".sx-tip__val")!.textContent]);
  const plot = () => host.querySelector<HTMLElement>(".dash-chart__plot")!;
  const key = (k: string) => act(() => void plot().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
  const pointer = (type: string, pointerType: string, clientX = 0) =>
    act(() => {
      const e = new MouseEvent(type, { bubbles: true, clientX });
      Object.defineProperty(e, "pointerType", { value: pointerType });
      plot().dispatchEvent(e);
    });

  it("shows the picked day as a card: date, total, a row with a mark for each app that shares money, whose estimate", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { youtube: 1_000_000 }), day("2026-11-02", { youtube: 2_000_000, facebook: 500_000 })]));
    expect(card()).toBeNull();
    key("End");
    expect(card()!.querySelector(".sx-tip__day")!.textContent).not.toBe("");
    expect(card()!.querySelector(".sx-tip__sum")!.textContent).toBe("$2.50");
    expect(rows()).toEqual([["YouTube", "$2.00"], ["Facebook", "$0.50"]]);
    expect(card()!.querySelectorAll("svg.mark")).toHaveLength(2);
    expect(card()!.textContent).toContain("Apps' estimates");
    // Facebook had no number yet on the first day: it says so, and nowhere makes up a $0.
    key("Home");
    expect(rows()).toEqual([["YouTube", "$1.00"], ["Facebook", "No data"]]);
    expect(host.querySelector('[aria-live="polite"]')!.textContent).not.toContain("$0.00");
    key("ArrowRight");
    expect(card()!.querySelector(".sx-tip__sum")!.textContent).toBe("$2.50");
  });

  it("has no row for an app that shares no money", () => {
    draw(entryOf(["youtube"], [day("2026-11-01", { youtube: 1_000_000 })]));
    key("End");
    expect(rows()).toEqual([["YouTube", "$1.00"]]);
  });

  it("follows a mouse and lets go when it leaves; a finger's card stays until the chart loses focus", () => {
    draw(entryOf(["youtube"], [day("2026-11-01", { youtube: 1 }), day("2026-11-02", { youtube: 2 })]));
    pointer("pointermove", "mouse");
    expect(card()).not.toBeNull();
    pointer("pointerout", "mouse");
    expect(card()).toBeNull();
    pointer("pointerdown", "touch");
    pointer("pointerout", "touch");
    expect(card()).not.toBeNull();
    act(() => {
      plot().focus();
      plot().blur();
    });
    expect(card()).toBeNull();
  });

  it("words each app's part", () => {
    expect(splitText(day("2026-11-01", { youtube: 1_500_000 }), ["youtube", "facebook"], "USD")).toBe("YouTube $1.50, Facebook $0.00");
  });
});
