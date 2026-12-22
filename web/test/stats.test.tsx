import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildStats } from "../src/api/mock/kpis.ts";
import type { StatsDays } from "../src/api/types.ts";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { StatsPage } from "../src/screens/stats/StatsPage.tsx";
import { turnedOnTrack } from "../src/lib/statsView.ts";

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

it("shows eight reach figures and updates the saved period", async () => {
  await act(async () => root.render(<StatsPage />));
  expect(getStats).toHaveBeenCalledWith(28);
  expect(host.querySelectorAll("[data-kpi]")).toHaveLength(8);
  expect(host.textContent).toContain("Views per day");
  expect(host.textContent).not.toMatch(/\bCPM\b|NaN|Infinity/);
  const seven = host.querySelector<HTMLElement>('input[type="radio"]')!;
  await act(async () => seven.click());
  expect(getStats).toHaveBeenLastCalledWith(7);
  expect(sessionStorage.getItem("cf-stats-days")).toBe("7");
});

it("gives a fresh account a direct path to review", async () => {
  getStats.mockResolvedValueOnce(buildStats("start", 28, Date.now()));
  await act(async () => root.render(<StatsPage />));
  expect(host.textContent).toContain("No numbers yet");
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/review");
});

it("celebrates only a transition to on track", () => {
  const step = { ...buildStats("owner", 28, Date.now()).journey[0]!, state: "on_track" as const };
  expect(turnedOnTrack(null, [step])).toEqual([]);
  expect(turnedOnTrack(new Map([[step.key, "watch"]]), [step])).toEqual([step.key]);
  expect(turnedOnTrack(new Map([[step.key, "on_track"]]), [step])).toEqual([]);
});

it("keeps owner figures private on a direct link after a role change", async () => {
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelectorAll("[data-kpi]")).toHaveLength(8);
  member = true;
  await act(async () => root.render(<StatsPage />));
  expect(host.querySelector("[data-kpi]")).toBeNull();
  expect(host.textContent).toContain("Only the owner");
  expect(getStats).toHaveBeenCalledTimes(1);
});
