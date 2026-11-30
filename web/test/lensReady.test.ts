import { afterEach, describe, expect, it, vi } from "vitest";
import { watchLiquidGlass } from "../src/lib/liquidGlass.ts";
import { decideLens, lensIsReady, lensPart, LENS_READY_EVENT } from "../src/lib/lensReady.ts";

// The page's lens-ready mark (lib/lensReady.ts): what the browser tests wait for instead of a timer (refract.spec.ts).

const frame = () => new Promise((r) => setTimeout(r, 30));

describe("the lens-ready mark", () => {
  afterEach(() => {
    decideLens(null);
    vi.unstubAllGlobals();
  });
  const frames = () => {
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  };

  it("is never on before it is known whether the lens runs", async () => {
    frames();
    const p = lensPart();
    p.set(true);
    await frame();
    expect(lensIsReady()).toBe(false);
    decideLens(true);
    await frame();
    expect(lensIsReady()).toBe(true);
    p.dispose();
  });

  it("waits for every part, and comes off at once (before any frame) when one is not settled", async () => {
    frames();
    decideLens(true);
    const a = lensPart();
    const b = lensPart();
    let heard = 0;
    const on = () => heard++;
    addEventListener(LENS_READY_EVENT, on);
    a.set(true);
    await frame();
    expect(lensIsReady()).toBe(false);
    b.set(true);
    await frame();
    expect(lensIsReady()).toBe(true);
    expect(heard).toBe(1);
    b.set(false);
    expect(lensIsReady()).toBe(false);
    b.set(true);
    await frame();
    expect(lensIsReady()).toBe(true);
    expect(heard).toBe(2);
    removeEventListener(LENS_READY_EVENT, on);
    a.dispose();
    b.dispose();
    expect(lensIsReady()).toBe(false);
  });

  it("needs a frame of stillness: settled then unsettled within the frame never marks it", async () => {
    frames();
    decideLens(true);
    const a = lensPart();
    a.set(true);
    a.set(false);
    await frame();
    expect(lensIsReady()).toBe(false);
    a.dispose();
  });

  it("is on at once where nothing bends (more contrast, see-through)", async () => {
    frames();
    decideLens(false);
    await frame();
    expect(lensIsReady()).toBe(true);
  });
});

describe("the watcher's settled signal", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });
  const fake = () => {
    class FakeResize {
      constructor(public cb: ResizeObserverCallback) {}
      observe(el: Element) {
        this.cb([{ target: el, borderBoxSize: [{ inlineSize: 320, blockSize: 180 }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResize);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  };

  it("says settled only once every chosen lens's map is decoded and on", async () => {
    fake();
    document.body.innerHTML = '<section class="pane" id="p"></section><section class="pane" id="q"></section><section class="pane" id="r"></section>';
    const said: boolean[] = [];
    let open: (() => void) | null = null;
    const decoding = new Promise<void>((r) => (open = r));
    // (each pane its own key: three maps, two a frame; every map waits for the one decode)
    const shapeOf = (el: HTMLElement) => ({ band: 20, depth: 8, mag: 0, zoom: 1, barrel: 0, fringe: 0, spec: 0.4 + 0.01 * "pqr".indexOf(el.id) });
    stop = watchLiquidGlass(document.body, { selector: ".pane", shapeOf, makeMap: () => "data:image/png;base64,AA", ready: () => decoding, onSettled: (s) => said.push(s) });
    await frame();
    await frame();
    expect(said.length).toBeGreaterThan(0);
    expect(said.includes(true)).toBe(false);
    expect(document.querySelectorAll(".lg-on")).toHaveLength(0);
    open!();
    await frame();
    await frame();
    expect(said.at(-1)).toBe(true);
    expect(document.querySelectorAll(".lg-on")).toHaveLength(3);
  });

  it("says not settled at once (before any frame) when a part of the page is added", async () => {
    fake();
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const said: boolean[] = [];
    stop = watchLiquidGlass(document.body, { selector: ".pane", makeMap: () => "data:image/png;base64,AA", ready: () => Promise.resolve(), onSettled: (s) => said.push(s) });
    await frame();
    await frame();
    expect(said.at(-1)).toBe(true);
    const main = document.createElement("main");
    main.innerHTML = '<section class="pane"></section>';
    document.body.append(main);
    // (a mutation record is read in a microtask: before any frame or test poll)
    await Promise.resolve();
    expect(said.at(-1)).toBe(false);
    await frame();
    await frame();
    expect(said.at(-1)).toBe(true);
    expect(document.querySelectorAll(".lg-on")).toHaveLength(2);
  });

  it("is settled at once where nothing can bend", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const said: boolean[] = [];
    stop = watchLiquidGlass(document.body, { selector: ".pane", onSettled: (s) => said.push(s) });
    expect(said).toEqual([true]);
  });
});
