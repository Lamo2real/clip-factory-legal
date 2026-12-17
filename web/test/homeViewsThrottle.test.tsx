// Home's views card (§78): a burst of live "post" events works the card out again at most every 30 seconds, plus once
// after the last of the burst, so the newest numbers still show.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, LiveEvent } from "../src/api/types.ts";
import { throttle } from "../src/lib/throttle.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake: Partial<Api> = {};
// Every part of Home that listens (Home itself, its tiles and rows) gets each event, as from the real hub.
const listeners = new Map<string, { onEvent: (e: LiveEvent) => void; onResync: () => void }>();
let order = 0;
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => fake as Api }));
vi.mock("../src/screens/home/NewJobForm.tsx", () => ({ NewJobForm: () => null }));
vi.mock("../src/screens/home/JobsLeft.tsx", () => ({ JobsLeft: () => null }));
vi.mock("../src/components/GetApp.tsx", () => ({ GetAppBanner: () => null }));
vi.mock("../src/screens/home/MoneyTile.tsx", () => ({ MoneyTile: () => null }));
vi.mock("../src/lib/live.ts", () => ({
  useLiveEvents: (onEvent: (e: LiveEvent) => void, onResync: () => void) => {
    // Keyed by where it is called from, so a component's newest handlers replace its own older ones.
    const at = new Error().stack?.split("\n")[2] ?? String(order++);
    listeners.set(at, { onEvent, onResync });
  },
  useLivePoll: () => undefined,
  onLiveSignal: () => () => undefined,
}));

const { Home, VIEWS_EVERY_MS } = await import("../src/screens/home/Home.tsx");
const { seed } = await import("../src/api/mock/fixtures.ts");

const send = (e: LiveEvent) => listeners.forEach((l) => l.onEvent(e));
const resync = () => listeners.forEach((l) => l.onResync());
const post = { type: "post", postId: "p1" } as unknown as LiveEvent;
const settle = () => act(async () => await vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(async () => await vi.advanceTimersByTimeAsync(ms));

describe("throttle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("runs the first call at once, then one trailing call per wait", () => {
    const fn = vi.fn();
    const t = throttle(fn, 1000);
    t.call();
    expect(fn).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) t.call();
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(999);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(2); // the trailing call: the last change shows
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(2); // nothing more came in, so nothing more runs
    t.call();
    expect(fn).toHaveBeenCalledTimes(3); // long after: at once again
    t.call();
    t.cancel();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(3); // a cancelled wait never runs
  });
});

describe("Home's views card under a burst of new numbers", () => {
  let host: HTMLElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    const s = seed();
    fake.listJobs = vi.fn(async () => ({ jobs: s.jobs.slice(0, 6), nextCursor: null }));
    fake.listClips = vi.fn(async () => s.clips.filter((c) => c.status === "review"));
    let views = 100;
    fake.recentViews = vi.fn(async () => ({ hours: 48, since: "2026-12-07T12:00:00.000Z", views: (views += 50), posts: 1 }));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it("asks at most every 30 seconds, and once more after the burst", async () => {
    act(() => root.render(<Home />));
    await settle();
    const calls = () => (fake.recentViews as ReturnType<typeof vi.fn>).mock.calls.length;
    const first = calls(); // Home's own first load
    expect(first).toBeGreaterThanOrEqual(1);
    await wait(VIEWS_EVERY_MS); // the first load is long past
    // 90 seconds of a stats refresh: a "post" event every 2 seconds, with a resync among them.
    for (let i = 0; i < 45; i++) {
      act(() => (i === 20 ? resync() : send(post)));
      await wait(2000);
    }
    await wait(VIEWS_EVERY_MS);
    // Before: 45 asks. Now: one at once, then one per 30 seconds, the last one after the burst.
    expect(calls() - first).toBe(4);
    await wait(VIEWS_EVERY_MS * 4);
    expect(calls() - first).toBe(4); // quiet: no more asks
  });
});
