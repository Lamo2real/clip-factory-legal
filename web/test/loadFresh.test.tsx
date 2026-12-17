// useLoad's freshness window and equal answers (owner, 2026-12-17: "When switching between tabs, it's too slow";
// CONTRACTS §107): back on a page within 30 s of its last load, with nothing changed since, it asks the server nothing;
// an answer equal to the one shown (its signed links aside) keeps the shown value, so the screen does not draw again.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRESH_MS, forgetLoaded, peekLoaded, prefetch, sameAnswer, setFreshForTests, staleAll, useLoad, watchWrites } from "../src/lib/hooks.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let renders = 0;
let shown: unknown = null;
function Page({ load }: { load: () => Promise<{ items: string[]; cover?: string }> }) {
  const { data } = useLoad(load, "", "fresh-test");
  renders++;
  shown = data;
  return null;
}
const mount = async (load: () => Promise<{ items: string[]; cover?: string }>) => {
  host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root.render(<Page load={load} />));
  await act(async () => undefined);
};
const unmount = () => act(() => root.unmount());

beforeEach(() => {
  forgetLoaded();
  setFreshForTests(true);
  renders = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  setFreshForTests(false);
  vi.useRealTimers();
});

describe("the freshness window", () => {
  it("back within 30 s asks nothing; after it, or after a change, asks again", async () => {
    const load = vi.fn(async () => ({ items: ["a"] }));
    await mount(load);
    expect(load).toHaveBeenCalledTimes(1);
    unmount();
    await mount(load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(shown).toEqual({ items: ["a"] });
    unmount();
    vi.setSystemTime(Date.now() + FRESH_MS + 1);
    await mount(load);
    expect(load).toHaveBeenCalledTimes(2);
    unmount();
    // A change (a write through the API, or live news) makes every page ask again on its next showing.
    staleAll();
    await mount(load);
    expect(load).toHaveBeenCalledTimes(3);
    unmount();
  });

  it("a write through the API forgets what is fresh; a read does not", async () => {
    const api = watchWrites({ listThings: async () => 1, saveThing: async () => 2 }, (n) => n.startsWith("list"));
    const load = vi.fn(async () => ({ items: ["a"] }));
    await mount(load);
    unmount();
    await api.listThings();
    await mount(load);
    expect(load).toHaveBeenCalledTimes(1);
    unmount();
    await api.saveThing();
    await mount(load);
    expect(load).toHaveBeenCalledTimes(2);
    unmount();
  });
});

describe("equal answers", () => {
  it("an answer equal to the one shown keeps the shown value and draws nothing again", async () => {
    let n = 0;
    const load = vi.fn(async () => ({ items: ["a"], cover: `https://b.s3.amazonaws.com/c.jpg?X-Amz-Date=2026121${n++}T000000Z&X-Amz-Signature=${n}` }));
    await mount(load);
    const first = shown;
    staleAll();
    unmount();
    renders = 0;
    await mount(load);
    expect(load).toHaveBeenCalledTimes(2);
    // (the same object: React drew the page once, for its mount, and not again for the equal answer)
    expect(shown).toBe(first);
    expect(renders).toBe(1);
    unmount();
  });

  it("tells answers apart by what they say, not by their links' signatures", () => {
    expect(sameAnswer({ u: "https://x/a.jpg?X-Amz-Date=1&X-Amz-Signature=2" }, { u: "https://x/a.jpg?X-Amz-Date=3&X-Amz-Signature=4" })).toBe(true);
    expect(sameAnswer({ u: "https://x/a.jpg?X-Amz-Date=1" }, { u: "https://x/b.jpg?X-Amz-Date=1" })).toBe(false);
    expect(sameAnswer({ n: 1 }, { n: 2 })).toBe(false);
  });
});

describe("a read that started before a change", () => {
  it("is shown but not fresh when it lands after the change", async () => {
    let land: (v: { items: string[] }) => void = () => undefined;
    const slow = prefetch("late-test", "", () => new Promise<{ items: string[] }>((r) => (land = r)));
    staleAll();
    land({ items: ["old"] });
    await slow;
    expect(peekLoaded("late-test", "").fresh).toBe(false);
  });
  it("is fresh when nothing changed meanwhile", async () => {
    await prefetch("late-test2", "", async () => ({ items: ["a"] }));
    expect(peekLoaded("late-test2", "").fresh).toBe(true);
  });
});
