// The two glass watchers on one page (app/useLiquidGlass.ts, stories/glass/lens.ts): the copy of the backdrop
// (lib/mirrorGlass.ts) and the liquid lens (lib/liquidGlass.ts) share a class on the same surfaces. They must never wake
// each other up: a pane the copy leaves out (over its budget) while the liquid lens bends it used to lose its class to
// the copy, get it back from the lens, and so on every frame, forever (owner, 2026-12-17: "When switching between
// tabs, it's too slow"; CONTRACTS §107).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LensGL } from "../src/lib/lensGL.ts";

vi.mock("../src/lib/backdropRaster.ts", () => ({ rasterBackdrop: () => Promise.resolve({ width: 1, height: 1 }) }));

const { classChanges, watchLiquidGlass } = await import("../src/lib/liquidGlass.ts");
const { watchMirrorGlass } = await import("../src/lib/mirrorGlass.ts");

const frame = () => new Promise((r) => setTimeout(r, 20));

describe("the two glass watchers on one surface", () => {
  let stops: (() => void)[] = [];
  afterEach(() => {
    stops.forEach((s) => s());
    stops = [];
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });
  const fakes = () => {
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
  const renderer = { transfers: false, setBackdrop: () => undefined, draw: () => undefined, lost: () => false, dispose: () => undefined } as unknown as LensGL;
  const shapeOf = () => ({ band: 20, depth: 8, mag: 0, zoom: 1, barrel: 0, fringe: 0, spec: 0.4 });

  for (const [name, quiet] of [
    ["sharing the class (Clips Funded), the copy taking off only what it put on", [] as string[]],
    ["the copy told the lens's class is not its business (Clip Factory)", ["lg-on"]],
  ] as const)
    it(`a pane over the copy's budget, bent by the lens, keeps its class: it flips at most once (${name})`, async () => {
      fakes();
      document.body.innerHTML = '<section class="pane" id="p"></section>';
      const pane = document.getElementById("p")!;
      let flips = 0;
      let had = false;
      const count = new MutationObserver(() => {
        const has = pane.classList.contains("lg-on");
        if (has !== had) flips++;
        had = has;
      });
      count.observe(pane, { attributes: true, attributeFilter: ["class"] });
      let mirrorPasses = 0;
      let lensPasses = 0;
      // (budget 0: the copy chooses nothing, and the liquid lens bends the pane)
      stops.push(watchMirrorGlass(document.body, { selector: ".pane", budget: 0, renderer: () => renderer, layers: () => [{ x: 0, y: 0, w: 100, h: 100, css: { "background-color": "red" } }], shapeOf, quiet, onSettled: () => mirrorPasses++ }));
      stops.push(watchLiquidGlass(document.body, { selector: ".pane", shapeOf, makeMap: () => "data:image/png;base64,AA", ready: () => Promise.resolve(), onSettled: () => lensPasses++ }));
      for (let i = 0; i < 12; i++) await frame();
      expect(pane.classList.contains("lg-on")).toBe(true);
      expect(flips).toBeLessThanOrEqual(1);
      // Still: neither watcher keeps running once the pane is bent.
      const m = mirrorPasses;
      const l = lensPasses;
      for (let i = 0; i < 6; i++) await frame();
      expect(mirrorPasses - m).toBe(0);
      expect(lensPasses - l).toBe(0);
      count.disconnect();
    });

  it("reads a batch's class changes per element, first old value against the class now", () => {
    const el = document.createElement("div");
    el.className = "a b c";
    const recs = [
      { type: "attributes", attributeName: "class", target: el, oldValue: "a b" },
      { type: "attributes", attributeName: "class", target: el, oldValue: "a b x" },
    ] as unknown as MutationRecord[];
    expect(classChanges(recs).get(el)).toEqual({ added: ["c"], removed: [] });
  });
});
