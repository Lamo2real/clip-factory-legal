// useLiveArrival and useCountUp (§79): only what arrives after the list first showed lifts in, once, with no stagger;
// a count-up eases to its new value over --t-long; both are instant under calm motion.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calm = false;
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => calm }));
const { useLiveArrival, LIVE_ARRIVAL_MS } = await import("../src/lib/liveArrival.ts");
const { useCountUp, COUNT_UP_MS } = await import("../src/lib/countUp.ts");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  calm = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function List({ ids, ready }: { ids: string[]; ready: boolean }) {
  const arrive = useLiveArrival(ids, ready);
  return createElement(
    "ul",
    null,
    ids.map((id) => createElement("li", { key: id, id, className: `card${arrive(id)}` })),
  );
}
const show = (ids: string[], ready = true) => act(() => root.render(createElement(List, { ids, ready })));
const cls = (id: string) => host.querySelector(`#${id}`)!.className;

describe("useLiveArrival", () => {
  it("never lifts what was there when the list first showed", () => {
    show(["a"], false);
    show(["a", "b"]);
    expect(cls("a")).toBe("card");
    expect(cls("b")).toBe("card");
  });

  it("lifts a new arrival once, then rests", () => {
    show(["a"]);
    show(["a", "b"]);
    expect(cls("b")).toBe("card lift-in is-new");
    expect(cls("a")).toBe("card");
    act(() => vi.advanceTimersByTime(LIVE_ARRIVAL_MS));
    expect(cls("b")).toBe("card");
    show(["a", "b"]);
    expect(cls("b")).toBe("card");
  });

  it("does nothing under calm motion", () => {
    calm = true;
    show(["a"]);
    show(["a", "b"]);
    expect(cls("b")).toBe("card");
  });
});

let value = 0;
function Count({ n }: { n: number }) {
  value = useCountUp(n);
  return null;
}
describe("useCountUp", () => {
  it("shows the first value, then eases to a new one over --t-long", () => {
    act(() => root.render(createElement(Count, { n: 10 })));
    expect(value).toBe(10);
    act(() => root.render(createElement(Count, { n: 20 })));
    act(() => vi.advanceTimersByTime(COUNT_UP_MS / 2));
    expect(value).toBeGreaterThan(10);
    expect(value).toBeLessThan(20);
    act(() => vi.advanceTimersByTime(COUNT_UP_MS));
    expect(value).toBe(20);
  });

  it("is instant under calm motion", () => {
    calm = true;
    act(() => root.render(createElement(Count, { n: 10 })));
    act(() => root.render(createElement(Count, { n: 99 })));
    expect(value).toBe(99);
  });
});
