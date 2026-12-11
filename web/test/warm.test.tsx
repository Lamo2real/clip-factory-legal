// The first open of each screen (docs/CONTRACTS.md §73): calls shared while on their way, data loaded ahead into the
// slot a screen reads, each route's own code chunk, and money celebrations only from the server's own answer.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetLoaded, prefetch, shared, startEarly, takeEarly, useLoad } from "../src/lib/hooks.ts";
import { chunkOf, screens } from "../src/app/screens.tsx";
import { match } from "../src/lib/router.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function later<T>() {
  let done: (v: T) => void = () => undefined;
  const promise = new Promise<T>((r) => (done = r));
  return { promise, done };
}

beforeEach(() => forgetLoaded());
afterEach(() => forgetLoaded());

describe("shared", () => {
  it("a second ask while the call is on its way gets the same answer, and a later ask calls again", async () => {
    const answer = later<string>();
    const call = vi.fn(() => answer.promise);
    const a = shared("x", call);
    const b = shared("x", call);
    expect(call).toHaveBeenCalledTimes(1);
    answer.done("one");
    expect(await a).toBe("one");
    expect(await b).toBe("one");
    await shared("x", () => Promise.resolve("two"));
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("a failed call is not kept: the next ask tries again", async () => {
    await expect(shared("y", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(await shared("y", () => Promise.resolve(3))).toBe(3);
  });
});

describe("prefetch", () => {
  function Screen({ load, seen }: { load: () => Promise<string>; seen: (d: string | null) => void }) {
    const { data } = useLoad(load, "", "ahead");
    seen(data);
    return null;
  }

  it("a screen opened after its data was loaded ahead draws it on its very first frame", async () => {
    await prefetch("ahead", "", () => Promise.resolve("ready"));
    const firsts: (string | null)[] = [];
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Screen load={() => new Promise(() => undefined)} seen={(d) => firsts.push(d)} />));
    expect(firsts[0]).toBe("ready");
    act(() => root.unmount());
  });

  it("is skipped once this visit loaded the slot, and quiet when the call fails", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Screen load={() => Promise.resolve("fresh")} seen={() => undefined} />));
    const again = vi.fn(() => Promise.resolve("older"));
    await prefetch("ahead", "", again);
    expect(again).not.toHaveBeenCalled();
    act(() => root.unmount());
    await expect(prefetch("other", "", () => Promise.reject(new Error("offline")))).resolves.toBeUndefined();
  });

  it("an answer that lands after a sign-out is never kept", async () => {
    const answer = later<string>();
    const on = prefetch("ahead", "", () => answer.promise);
    forgetLoaded();
    answer.done("someone's");
    await on;
    const firsts: (string | null)[] = [];
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Screen load={() => new Promise(() => undefined)} seen={(d) => firsts.push(d)} />));
    expect(firsts[0]).toBeNull();
    act(() => root.unmount());
  });
});

describe("a screen's later loads", () => {
  it("the first load takes the call already on its way; a reload (a live event, Try again) asks anew", async () => {
    const answers: ReturnType<typeof later<string>>[] = [];
    const load = () =>
      shared("later", () => {
        const a = later<string>();
        answers.push(a);
        return a.promise;
      });
    const early = load();
    let reload: () => Promise<void> = async () => undefined;
    const seen: (string | null)[] = [];
    function Screen() {
      const loaded = useLoad(load, "", "later");
      reload = loaded.reload;
      seen.push(loaded.data);
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Screen />));
    expect(answers).toHaveLength(1);
    // A change lands on the server while that call is still on its way: the reload must not take the older answer.
    let again: Promise<void> = Promise.resolve();
    act(() => void (again = reload()));
    expect(answers).toHaveLength(2);
    await act(async () => answers[0]!.done("before the change"));
    await act(async () => answers[1]!.done("after the change"));
    await act(async () => again);
    await early;
    expect(seen.at(-1)).toBe("after the change");
    act(() => root.unmount());
  });
});

describe("calls started early for a screen's own state", () => {
  it("are handed to the screen's first load once, and never after a sign-out", async () => {
    const call = vi.fn(() => Promise.resolve("early"));
    const p = startEarly("summary", call);
    expect(startEarly("summary", call)).toBe(p);
    expect(call).toHaveBeenCalledTimes(1);
    expect(takeEarly("summary")).toBe(p);
    expect(takeEarly("summary")).toBeUndefined();
    void startEarly("summary", call);
    forgetLoaded();
    expect(takeEarly("summary")).toBeUndefined();
  });

  it("an early call older than a few seconds is not handed over: it may predate a change", () => {
    vi.useFakeTimers();
    try {
      void startEarly("old", () => Promise.resolve(1));
      vi.advanceTimersByTime(20_000);
      expect(takeEarly("old")).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failed early call is no unhandled rejection", async () => {
    const p = startEarly("fails", () => Promise.reject(new Error("offline")));
    await expect(p).rejects.toThrow("offline");
  });
});

describe("a screen that opens while two loads of its data are on their way", () => {
  it("shows the older (sooner) answer first, then the newer one when it lands", async () => {
    const answers: ReturnType<typeof later<string>>[] = [];
    const load = () =>
      shared("two", () => {
        const a = later<string>();
        answers.push(a);
        return a.promise;
      });
    let reloadA: () => Promise<void> = async () => undefined;
    const seenB: (string | null)[] = [];
    function A() {
      reloadA = useLoad(load, "", "two").reload;
      return null;
    }
    function B() {
      seenB.push(useLoad(load, "", "two").data);
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () =>
      root.render(
        <>
          <A />
        </>,
      ),
    );
    // A live event reloads A while its first call is still on its way.
    act(() => void reloadA());
    expect(answers).toHaveLength(2);
    // B opens now: it joins the older call, the one that answers first.
    await act(async () =>
      root.render(
        <>
          <A />
          <B />
        </>,
      ),
    );
    expect(answers).toHaveLength(2);
    await act(async () => answers[0]!.done("older"));
    expect(seenB.at(-1)).toBe("older");
    await act(async () => answers[1]!.done("newer"));
    expect(seenB.at(-1)).toBe("newer");
    act(() => root.unmount());
  });
});

describe("a reload while the first load is on its way", () => {
  it("the first answer still shows at once; the reload's newer one replaces it; never an older one over a newer", async () => {
    const answers: ReturnType<typeof later<string>>[] = [];
    let n = 0;
    const load = () => {
      const a = later<string>();
      answers.push(a);
      n++;
      return a.promise;
    };
    let reload: () => Promise<void> = async () => undefined;
    const seen: (string | null)[] = [];
    function S() {
      const l = useLoad(load, "", "first-then");
      reload = l.reload;
      seen.push(l.data);
      return null;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<S />));
    act(() => void reload());
    expect(n).toBe(2);
    await act(async () => answers[0]!.done("first"));
    expect(seen.at(-1)).toBe("first");
    await act(async () => answers[1]!.done("newer"));
    expect(seen.at(-1)).toBe("newer");
    // Another reload whose answer lands after a newer one's: the older never comes back.
    act(() => void reload());
    act(() => void reload());
    await act(async () => answers[3]!.done("newest"));
    await act(async () => answers[2]!.done("stale"));
    expect(seen.at(-1)).toBe("newest");
    act(() => root.unmount());
  });
});

describe("screen chunks", () => {
  it("every page but Home and the small pages has its own chunk", () => {
    expect(chunkOf(match("/"))).toBeNull();
    expect(chunkOf(match("/get-app"))).toBeNull();
    expect(chunkOf(match("/review"))).toBe(screens.review);
    expect(chunkOf(match("/jobs"))).toBe(screens.jobs);
    expect(chunkOf(match("/jobs/J1"))).toBe(screens.job);
    expect(chunkOf(match("/library"))).toBe(screens.library);
    expect(chunkOf(match("/money"))).toBe(screens.money);
    expect(chunkOf(match("/settings/posting/getpaid/youtube"))).toBe(screens.settings);
    expect(chunkOf(match("/campaigns/find"))).toBe(screens.find);
  });

  it("a chunk is fetched once and is there at once after", async () => {
    const one = screens.jobs.load();
    expect(screens.jobs.load()).toBe(one);
    const mod = await one;
    expect(screens.jobs.now()).toBe(mod);
    expect(typeof mod.Jobs).toBe("function");
  });
});
