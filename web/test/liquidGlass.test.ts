import { afterEach, describe, expect, it, vi } from "vitest";
import { LENS_FOLD, LIQUID_MAX_ONE, lensFilterMarkup, lensPixel, lensPixels, lensScale, pickLiquid, watchLiquidGlass, type LensShape } from "../src/lib/liquidGlass.ts";

// Real liquid glass (CONTRACTS §60, ADR-117): the map that bends the backdrop like the thick rounded edge of glass.

const CARD: LensShape = { w: 400, h: 240, radius: 24, band: 34, depth: 16, mag: 12 };
const still = (v: number) => Math.abs(v - 128) <= 1;

describe("the lens map", () => {
  it("bends inwards at the rim, most at the very edge, and never reads from outside the surface", () => {
    // Left rim, half way down: reads from the right (red over 128), nothing up or down.
    const [r0, g0] = lensPixel(0.5, 120, CARD);
    const [r1] = lensPixel(10, 120, CARD);
    const [r2] = lensPixel(30, 120, CARD);
    expect(r0).toBeGreaterThan(r1);
    expect(r1).toBeGreaterThan(r2);
    expect(r2).toBeGreaterThan(128);
    expect(still(g0)).toBe(true);
    // Right rim: reads from the left; top rim: reads from below; bottom rim: from above.
    expect(lensPixel(399.5, 120, CARD)[0]).toBeLessThan(128);
    expect(lensPixel(200, 0.5, CARD)[1]).toBeGreaterThan(128);
    expect(lensPixel(200, 239.5, CARD)[1]).toBeLessThan(128);
  });

  it("is a clear, gently magnifying middle: still at the centre, no rim, no light", () => {
    const [r, g, b] = lensPixel(200, 120, CARD);
    expect(still(r) && still(g)).toBe(true);
    expect(b).toBe(0);
    // Past the band only the magnifier moves it, and only a little (mag of the whole swing).
    const [rm] = lensPixel(60, 120, CARD);
    const swing = lensScale(CARD) * 0.498;
    expect(((rm - 128) / 127) * swing).toBeLessThanOrEqual(CARD.mag + 0.5);
    expect(rm).toBeGreaterThan(128);
  });

  it("follows the rounded corner: the corner's rim points along its diagonal", () => {
    const [r, g] = lensPixel(3, 3, { ...CARD, radius: 40 });
    expect(r).toBeGreaterThan(160);
    expect(g).toBeGreaterThan(160);
    expect(Math.abs(r - g)).toBeLessThan(12);
  });

  it("lights the rim from the top left, faintly bottom right", () => {
    const topLeft = lensPixel(200, 0.5, CARD)[2] + lensPixel(0.5, 120, CARD)[2];
    const bottomRight = lensPixel(200, 239.5, CARD)[2] + lensPixel(399.5, 120, CARD)[2];
    expect(topLeft).toBeGreaterThan(bottomRight * 2);
    expect(bottomRight).toBeGreaterThan(0);
  });

  it("never folds: the rim's bend is at most LENS_FOLD of the band", () => {
    const deep = { ...CARD, depth: 100, mag: 0 };
    const [r] = lensPixel(0.5, 120, deep);
    const moved = ((r - 128) / 127) * (lensScale(deep) * 0.498);
    expect(moved).toBeLessThanOrEqual(deep.band * LENS_FOLD + 0.5);
  });

  it("is drawn at half size and stays opaque", () => {
    const { data, w, h } = lensPixels(CARD);
    expect([w, h]).toEqual([200, 120]);
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) throw new Error(`alpha at ${i}`);
  });
});

describe("the filter", () => {
  it("bends with a prism fringe at the rim and lights it: no blur, no turbulence (§63)", () => {
    const m = lensFilterMarkup("data:x", { w: 400, h: 240 }, CARD, { fringe: 0.16, spec: 0.42 });
    expect(m).toMatch(/^<feImage href="data:x" x="0" y="0" width="400" height="240" preserveAspectRatio="none" result="map"\/>/);
    // red bends a little more and blue a little less than green (the middle bends nothing, so it never splits)
    const s = lensScale(CARD);
    expect(m).toContain(`<feDisplacementMap in="SourceGraphic" in2="map" scale="${(s * 1.16).toFixed(2)}"`);
    expect(m).toContain(`<feDisplacementMap in="SourceGraphic" in2="map" scale="${s.toFixed(2)}"`);
    expect(m).toContain(`<feDisplacementMap in="SourceGraphic" in2="map" scale="${(s * 0.84).toFixed(2)}"`);
    expect(m).toContain('values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0.420 0 0"');
    expect(m).not.toMatch(/feTurbulence|feGaussianBlur/);
    // No fringe: one pass.
    expect(lensFilterMarkup("data:x", { w: 10, h: 10 }, CARD, { fringe: 0, spec: 0.5 }).match(/<feDisplacementMap/g)).toHaveLength(1);
  });
});

describe("the budget", () => {
  const view = { w: 1000, h: 800 };
  it("takes surfaces in order up to the count and the area", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ el: i, w: 300, h: 300 }));
    expect(pickLiquid(items, view, 12, 2.5)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    // 2.5 windows = 2 000 000 px²: 22 of 90 000 would fit; the count stops it first. With a small area cap, the area.
    expect(pickLiquid(items, view, 12, 0.5)).toHaveLength(4);
  });
  it("leaves out the tiny and the huge, and lets smaller ones after a huge one in", () => {
    const items = [
      { el: "tiny", w: 20, h: 300 },
      { el: "huge", w: 2000, h: LIQUID_MAX_ONE / 2000 + 1 },
      { el: "ok", w: 300, h: 300 },
    ];
    expect(pickLiquid(items, view)).toEqual(["ok"]);
  });
});

describe("the watcher", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });
  /** A ResizeObserver that reports each surface at `size` (changeable), and frames as timers. */
  const fake = (size: { w: number; h: number }) => {
    const live: { cb: ResizeObserverCallback; els: Element[] }[] = [];
    class FakeResize {
      els: Element[] = [];
      constructor(public cb: ResizeObserverCallback) {
        live.push(this);
      }
      observe(el: Element) {
        this.els.push(el);
        this.cb([{ target: el, borderBoxSize: [{ inlineSize: size.w, blockSize: size.h }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResize);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    /** report every surface again at its current `size` (a resize, or display: none at 0 × 0) */
    return () => {
      for (const o of live) o.cb(o.els.map((target) => ({ target, borderBoxSize: [{ inlineSize: size.w, blockSize: size.h }] }) as unknown as ResizeObserverEntry), o as unknown as ResizeObserver);
    };
  };
  const opts = { selector: ".pane", makeMap: () => "data:image/png;base64,AA", ready: () => Promise.resolve() };
  const tick = () => new Promise((r) => setTimeout(r, 30));

  it("magnifies only where a GPU draws the page (§63 G10): the CPU's lens bends at the rim alone", async () => {
    fake({ w: 320, h: 180 });
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const seen: number[] = [];
    const shapeOf = () => ({ band: 20, depth: 8, mag: 0, zoom: 1.32, barrel: 0.45, fringe: 0.16, spec: 0.4 });
    stop = watchLiquidGlass(document.body, { ...opts, shapeOf, zoom: false, makeMap: (s) => (seen.push(s.zoom ?? 1), opts.makeMap()) });
    await tick();
    stop();
    stop = watchLiquidGlass(document.body, { ...opts, shapeOf, makeMap: (s) => (seen.push(s.zoom ?? 1), opts.makeMap()) });
    await tick();
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(1.32);
  });

  it("gives a surface its lens back when a re-render rewrites its class", async () => {
    fake({ w: 320, h: 180 });
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const p = document.getElementById("p")!;
    stop = watchLiquidGlass(document.body, opts);
    await tick();
    expect(p.classList.contains("lg-on")).toBe(true);
    const url = p.style.getPropertyValue("--lg-url");
    // React writes the whole attribute (the Ask launcher opening: "help-launcher glass is-open")
    p.className = "pane is-open";
    await tick();
    expect(p.classList.contains("lg-on")).toBe(true);
    expect(p.style.getPropertyValue("--lg-url")).toBe(url);
  });

  it("keeps a hidden surface's lens (the other app's pane at rest), so the slide never pops from blur to lens", async () => {
    const size = { w: 320, h: 180 };
    const report = fake(size);
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const p = document.getElementById("p")!;
    stop = watchLiquidGlass(document.body, opts);
    await tick();
    const url = p.style.getPropertyValue("--lg-url");
    Object.assign(size, { w: 0, h: 0 });
    report();
    await tick();
    expect(p.classList.contains("lg-on")).toBe(true);
    expect(p.style.getPropertyValue("--lg-url")).toBe(url);
    expect(document.querySelectorAll(".lg-defs filter")).toHaveLength(1);
    // a real resize still gets a lens of its new size
    Object.assign(size, { w: 400, h: 180 });
    report();
    await tick();
    await tick();
    const f = document.querySelector(`filter${p.style.getPropertyValue("--lg-url").slice(4, -1)}`);
    expect(f?.getAttribute("width")).toBe("400");
  });

  it("keeps the old lens on while the new size's lens is decoded, so a surface never drops to plain blur", async () => {
    const size = { w: 320, h: 180 };
    const report = fake(size);
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const p = document.getElementById("p")!;
    let open: (() => void) | null = null;
    let first = true;
    stop = watchLiquidGlass(document.body, {
      ...opts,
      ready: () => (first ? ((first = false), Promise.resolve()) : new Promise<void>((r) => (open = r))),
    });
    await tick();
    const url = p.style.getPropertyValue("--lg-url");
    Object.assign(size, { w: 400, h: 180 });
    report();
    await tick();
    // the new map is still being decoded: the old lens stays
    expect(p.classList.contains("lg-on")).toBe(true);
    expect(p.style.getPropertyValue("--lg-url")).toBe(url);
    open!();
    await tick();
    const f = document.querySelector(`filter${p.style.getPropertyValue("--lg-url").slice(4, -1)}`);
    expect(f?.getAttribute("width")).toBe("400");
    // and the old one is gone
    expect(document.querySelectorAll(".lg-defs filter")).toHaveLength(1);
  });

  it("lets the lens go when the surface itself is display: none (a card a narrower row leaves out)", async () => {
    const size = { w: 320, h: 180 };
    const report = fake(size);
    document.body.innerHTML = '<section class="pane" id="p"></section>';
    const p = document.getElementById("p")!;
    stop = watchLiquidGlass(document.body, opts);
    await tick();
    expect(p.classList.contains("lg-on")).toBe(true);
    p.style.display = "none";
    Object.assign(size, { w: 0, h: 0 });
    report();
    await tick();
    expect(p.classList.contains("lg-on")).toBe(false);
    expect(document.querySelectorAll(".lg-defs filter")).toHaveLength(0);
  });
});
