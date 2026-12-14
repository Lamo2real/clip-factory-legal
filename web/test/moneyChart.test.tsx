// The money chart (screens/money/MoneyChart.tsx, docs/CONTRACTS.md §27.4 and the package-14 §): a chart with one
// app's money is coloured by the app that really has it, stacked bars keep the "partial" look and round only their
// top, the tip and the list give each app's part, and the highest amount says "Top day".
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MoneyChartPoint, MoneyCurrencySummary, MoneySummary, Platform } from "../src/api/types.ts";
import { MoneyChart, splitText } from "../src/screens/money/MoneyChart.tsx";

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
  it("colours a one-app chart by the app that has the money (YouTube and Facebook picked, only Facebook earned)", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { facebook: 2_000_000 }), day("2026-11-02", { facebook: 1_000_000 }), day("2026-11-03", {})]));
    expect(fills()).toEqual(["var(--dash-fb)", "var(--dash-fb)"]);
    expect(host.querySelector(".dash-legend")).toBeNull();
  });

  it("keeps YouTube's colour when YouTube alone has the money", () => {
    draw(entryOf(["youtube", "facebook"], [day("2026-11-01", { youtube: 2_000_000 })]));
    expect(fills()).toEqual(["var(--dash-yt)"]);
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

  it("words each app's part", () => {
    expect(splitText(day("2026-11-01", { youtube: 1_500_000 }), ["youtube", "facebook"], "USD")).toBe("YouTube $1.50, Facebook $0.00");
  });
});
