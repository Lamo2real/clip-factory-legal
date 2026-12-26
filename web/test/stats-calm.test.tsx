import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import { buildStats } from "../src/api/mock/kpis.ts";
import type { LiveEvent, StatsDays } from "../src/api/types.ts";
import { PaneContext } from "../src/app/shell.ts";
import { forgetLoaded } from "../src/lib/hooks.ts";
import type { LiveStatus } from "../src/lib/live.ts";
import { StatsPage } from "../src/screens/stats/StatsPage.tsx";

// §129: one owner's page once asked 31 times in a minute, and every ask failed.
const getStats = vi.fn(async (days: StatsDays) => buildStats("owner", days, Date.now()));
let heard: (e: LiveEvent) => void = () => undefined;
let status: LiveStatus = "off";
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => ({ getStats }) }));
vi.mock("../src/lib/live.ts", async (orig) => ({
  ...(await orig<object>()),
  useLiveEvents: (onEvent: (e: LiveEvent) => void) => {
    heard = onEvent;
  },
  useLiveStatus: () => status,
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  getStats.mockReset();
  getStats.mockImplementation(async (days: StatsDays) => buildStats("owner", days, Date.now()));
  status = "off";
  forgetLoaded();
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const posts = (n: number) =>
  act(async () => {
    for (let i = 0; i < n; i++) heard({ type: "post", op: "delete", id: `p${i}` });
  });

it("turns a burst of post messages into one load, and backs off while loads fail, keeping the numbers", async () => {
  await act(async () => root.render(<StatsPage />));
  await pass(0);
  expect(getStats).toHaveBeenCalledTimes(1);
  const shown = host.querySelector(".sx-hero")?.textContent;
  expect(shown).toBeTruthy();

  await posts(31);
  await pass(31_000);
  expect(getStats).toHaveBeenCalledTimes(2);

  getStats.mockRejectedValue(new ApiError(503, "busy", "Busy right now. Try again in a moment.", undefined, 10));
  await pass(40_000);
  await posts(31);
  await pass(5_000);
  const afterFirstFailure = getStats.mock.calls.length;
  expect(afterFirstFailure).toBe(3);

  // Ten more minutes of messages every ten seconds: the waits double up to five minutes.
  for (let i = 0; i < 60; i++) {
    await posts(5);
    await pass(10_000);
  }
  expect(getStats.mock.calls.length - afterFirstFailure).toBeLessThanOrEqual(4);
  expect(host.querySelector(".sx-hero")?.textContent).toBe(shown);
});

it("lets a load that succeeds cut a long back-off short", async () => {
  await act(async () => root.render(<StatsPage />));
  await pass(0);
  getStats.mockRejectedValue(new ApiError(503, "busy", "Busy right now.", undefined, 600));
  await posts(1);
  await pass(31_000);
  expect(getStats).toHaveBeenCalledTimes(2);
  await posts(1); // now waiting out the ten minutes the server asked for
  await pass(3_000);

  getStats.mockImplementation(async (days: StatsDays) => buildStats("owner", days, Date.now()));
  const week = host.querySelector<HTMLInputElement>('.sx-period input[value="7"]');
  await act(async () => week?.click());
  await pass(0);
  const after = getStats.mock.calls.length;
  expect(after).toBe(3);
  await posts(1);
  await pass(40_000);
  expect(getStats.mock.calls.length).toBeGreaterThan(after);
});

it("looks again every minute without the live connection", async () => {
  await act(async () => root.render(<StatsPage />));
  await pass(0);
  await pass(63_000);
  expect(getStats).toHaveBeenCalledTimes(2);
});

it("looks again only every 15 minutes while live", async () => {
  status = "live";
  await act(async () => root.render(<StatsPage />));
  await pass(0);
  await pass(14 * 60_000);
  expect(getStats).toHaveBeenCalledTimes(1);
  await pass(63_000);
  expect(getStats).toHaveBeenCalledTimes(2);
});

/** The page in Clip Factory's pane: `active` false is hidden behind Clips Funded. */
const show = (active: boolean) =>
  act(async () =>
    root.render(
      <PaneContext.Provider value={{ active, clipsMounted: true, hosted: true }}>
        <StatsPage />
      </PaneContext.Provider>,
    ),
  );

it("loads nothing while hidden behind Clips Funded, and asks once on the return", async () => {
  await show(true);
  await pass(0);
  await show(false);
  await posts(5);
  await pass(5 * 60_000);
  expect(getStats).toHaveBeenCalledTimes(1);

  await show(true);
  await pass(3_000);
  expect(getStats).toHaveBeenCalledTimes(2);
  await pass(20_000);
  expect(getStats).toHaveBeenCalledTimes(2);
});

it("asks on a quick return only when something was skipped, even a load already waiting", async () => {
  status = "live";
  await show(true);
  await pass(0);
  await show(false);
  await pass(10_000);
  await show(true);
  await pass(5_000);
  expect(getStats).toHaveBeenCalledTimes(1);

  await posts(1); // waits for the gap between loads
  await show(false);
  await pass(20_000);
  expect(getStats).toHaveBeenCalledTimes(1);
  await show(true); // 35 s after the load: not old, but one was skipped
  await pass(3_000);
  expect(getStats).toHaveBeenCalledTimes(2);
});

it("asks on the return when the numbers are older than a minute", async () => {
  status = "live";
  await show(true);
  await pass(0);
  await show(false);
  await pass(61_000);
  await show(true);
  await pass(3_000);
  expect(getStats).toHaveBeenCalledTimes(2);
});

it("asks again after a failure's wait while live, not 15 minutes later, and never once closed", async () => {
  status = "live";
  await act(async () => root.render(<StatsPage />));
  await pass(0);
  getStats.mockRejectedValueOnce(new ApiError(503, "busy", "Busy right now."));
  await posts(1);
  await pass(31_000);
  expect(getStats).toHaveBeenCalledTimes(2);
  await pass(62_000);
  expect(getStats).toHaveBeenCalledTimes(3);

  getStats.mockRejectedValueOnce(new ApiError(503, "busy", "Busy right now."));
  await posts(1);
  await pass(31_000);
  expect(getStats).toHaveBeenCalledTimes(4);
  await act(async () => root.render(<div />));
  await pass(10 * 60_000);
  expect(getStats).toHaveBeenCalledTimes(4);
});
