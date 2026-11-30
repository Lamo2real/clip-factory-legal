import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BAND_SHORT_CLEAR, DEPTH_SHORT, LENS_FOLD, RIM_SLOPE, LIQUID_MAX_ONE, SHIFT_MAX, lensFilterMarkup, lensPixel, lensPixels, lensReach, lensRimPixels, lensScale, pickLiquid, rimPixel, tokenShape, watchLiquidGlass, zoomShift, type LensShape } from "../src/lib/liquidGlass.ts";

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
  it("bends once, then splits red and blue a fixed px at the rim only (the rim map), and lights it: no blur (§63)", () => {
    // (owner, 2026-11-30: no rainbow smears. The fringe was the whole bend scaled by 1 ± a share, so the zoom split
    // the colours across the content; it is now a fixed 1.5 px along the rim's normal, read from a rim map.)
    const m = lensFilterMarkup("data:x", { w: 400, h: 240 }, CARD, { fringe: 1.5, spec: 0.42 }, { rim: "data:rim" });
    expect(m).toMatch(/^<feImage href="data:x" x="0" y="0" width="400" height="240" preserveAspectRatio="none" result="map"\/>/);
    expect(m).toContain('<feImage href="data:rim" x="0" y="0" width="400" height="240" preserveAspectRatio="none" result="rim"/>');
    const s = lensScale(CARD);
    // one bend for every colour
    expect(m.match(/in2="map"/g)).toHaveLength(1);
    expect(m).toContain(`<feDisplacementMap in="SourceGraphic" in2="map" scale="${s.toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="base"/>`);
    // red a hair further in, blue a hair less: ∓0.75 px at the very edge (the rim map's full swing is ±0.498)
    expect(m).toContain(`<feDisplacementMap in="base" in2="rim" scale="${(-0.75 / 0.498).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="dr"/>`);
    expect(m).toContain(`<feDisplacementMap in="base" in2="rim" scale="${(0.75 / 0.498).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="db"/>`);
    expect(m.match(/<feDisplacementMap/g)).toHaveLength(3);
    expect(m).toContain('values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0.420 0 0"');
    expect(m).not.toMatch(/feTurbulence|feGaussianBlur|feOffset/);
    // No fringe, or no rim map: one pass.
    expect(lensFilterMarkup("data:x", { w: 10, h: 10 }, CARD, { fringe: 0, spec: 0.5 }, { rim: "data:rim" }).match(/<feDisplacementMap/g)).toHaveLength(1);
    expect(lensFilterMarkup("data:x", { w: 10, h: 10 }, CARD, { fringe: 1.5, spec: 0.5 }).match(/<feDisplacementMap/g)).toHaveLength(1);
    // never more than 2 px apart
    expect(lensFilterMarkup("data:x", { w: 400, h: 240 }, CARD, { fringe: 9, spec: 0.5 }, { rim: "data:rim" })).toContain(`scale="${(-1 / 0.498).toFixed(2)}"`);
  });

  it("splits nothing away from the rim: the rim map is still past its outer 10 px and at the middle", () => {
    const shape = { ...CARD, w: 400, h: 240 };
    expect(rimPixel(200, 120, shape)).toEqual([0, 0]);
    expect(rimPixel(10.5, 120, shape)).toEqual([0, 0]);
    expect(rimPixel(30, 120, shape)).toEqual([0, 0]);
    // the very edge: the whole way out (left rim: n points left)
    const [ex, ey] = rimPixel(0.01, 120, shape);
    expect(ex).toBeLessThan(-0.99);
    expect(ey + 0).toBe(0);
    // easing in between
    expect(Math.abs(rimPixel(5, 120, shape)[0])).toBeGreaterThan(0);
    expect(Math.abs(rimPixel(5, 120, shape)[0])).toBeLessThan(0.5);
    const { data } = lensRimPixels(shape);
    const mid = (60 * 200 + 100) * 4;
    expect([data[mid], data[mid + 1]]).toEqual([128, 128]);
  });
});

describe("a tame lens (owner, 2026-11-30: no smears, no tearing)", () => {
  const cs = (v: Record<string, string>) => ({ getPropertyValue: (n: string) => v[n] ?? "" }) as unknown as CSSStyleDeclaration;
  const el = {} as HTMLElement;
  // (the lens tokens as they ship, read from both apps' sheets: the checks follow the real values)
  const tokensIn = (file: string) => {
    const css = readFileSync(join(__dirname, "..", "src", ...file.split("/")), "utf8");
    const out: Record<string, string> = { "--lg-mag": "4px" };
    for (const n of ["--lg-band-clear", "--lg-depth-clear", "--lg-zoom-clear", "--lg-barrel-clear"]) {
      const m = new RegExp(`${n}:\\s*([\\d.]+(?:px)?)`).exec(css);
      expect(m, `${n} in ${file}`).not.toBeNull();
      out[n] = m![1]!;
    }
    return out;
  };
  const clearTokens = tokensIn("styles/glass.css");
  const shipped = [clearTokens, tokensIn("stories/styles/glass-tokens.css")];

  it("ties a short wide row's rim to its short side: never all rim, never folded", () => {
    // the Library's clip row (about 775 × 76)
    const s = tokenShape(el, cs(clearTokens), 775, 76, true)!;
    expect(s.band).toBeLessThanOrEqual(BAND_SHORT_CLEAR * 76);
    expect(s.band * 2).toBeLessThan(76);
    expect(s.depth).toBeLessThanOrEqual(DEPTH_SHORT * 76);
    expect(s.depth).toBeLessThanOrEqual(s.band * LENS_FOLD);
    // the barrel never passes zoom − 1 (so the magnifier never reads outwards)
    expect(s.barrel!).toBeLessThanOrEqual(s.zoom! - 1 + 1e-9);
    // a big pane's depth stays under 24 px
    expect(tokenShape(el, cs(clearTokens), 1200, 800, true)!.depth).toBeLessThanOrEqual(24);
  });

  it("never stretches the picture across the rim more than RIM_SLOPE allows (no streaks in a pane's foot)", () => {
    for (const tokens of shipped)
      for (const [w, h] of [[775, 76], [1200, 800], [400, 200], [300, 120], [220, 900], [137, 105], [485, 271]] as const) {
        const s = tokenShape(el, cs(tokens), w, h, true)!;
        expect((2 * s.depth) / s.band, `${w}x${h}`).toBeLessThanOrEqual(RIM_SLOPE + 1e-9);
        // measured down the middle of the foot band: how far apart the rows it reads from are, against the columns
        // there (4 px apart, past the map's rounding): on average across the band the rows are at least 0.65 as far
        // apart as the columns (the old lens, slope 0.72: about 0.5, streaks in the road's grain), and nowhere fold.
        const shape: LensShape = { w, h, radius: 22, ...s };
        const swing = lensScale(shape) * 0.498;
        const src = (x: number, y: number) => {
          const [r, g] = lensPixel(x, y, shape);
          return [x + ((r - 128) / 127) * swing, y + ((g - 128) / 127) * swing] as const;
        };
        const x = w / 2;
        let sum = 0;
        let n = 0;
        for (let y = h - s.band; y + 4 < h; y += 2) {
          const dy = (src(x, y + 4)[1] - src(x, y)[1]) / 4;
          const dx = (src(x + 2, y + 2)[0] - src(x - 2, y + 2)[0]) / 4;
          expect(dy, `${w}x${h} at ${y}`).toBeGreaterThan(0);
          sum += dy / dx;
          n++;
        }
        expect(sum / n, `${w}x${h}`).toBeGreaterThan(0.65);
      }
  });

  it("moves the picture at most SHIFT_MAX px anywhere, and each row still reads in order", () => {
    // (at the zoom and barrel both apps ship, on the shapes the review checked)
    const shapes: LensShape[] = [];
    for (const tokens of shipped)
      for (const [w, h, radius] of [[775, 76, 22], [1200, 800, 28], [400, 200, 22], [300, 120, 22], [220, 900, 22]] as const) shapes.push({ w, h, radius, ...tokenShape(el, cs(tokens), w, h, true)! });
    for (const shape of shapes) {
      const swing = lensScale(shape) * 0.498;
      expect(lensReach(shape)).toBeLessThanOrEqual(SHIFT_MAX);
      for (const y of [0.5, shape.h / 4, shape.h / 2]) {
        let last = -Infinity;
        for (let x = 0.5; x < shape.w; x += 1) {
          const [r, g] = lensPixel(x, y, shape);
          const dx = ((r - 128) / 127) * swing;
          const dy = ((g - 128) / 127) * swing;
          expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(SHIFT_MAX + 0.5);
          // (never folds: where each pixel reads from only moves on, give or take the map's rounding)
          expect(x + dx, `${shape.w}x${shape.h} at ${x},${y}`).toBeGreaterThanOrEqual(last - 0.6);
          last = x + dx;
        }
      }
    }
  });

  it("magnifies the same in every direction and never reads outwards (no shear on a wide row)", () => {
    // equal radius on the x and y axes of a wide row: the same shift
    const [ax] = zoomShift(30, 0, 775, 76, 1.32, 0.32);
    const [, ay] = zoomShift(0, 30, 775, 76, 1.32, 0.32);
    expect(Math.abs(ax)).toBeCloseTo(Math.abs(ay), 6);
    const zb = [[1.32, 0.45], ...shipped.map((t) => [Number(t["--lg-zoom-clear"]), Number(t["--lg-barrel-clear"])])];
    for (const [zoom, barrel] of zb)
      for (const [px, py] of [[0, 38], [387, 0], [387, 38], [-387, -38], [100, 20]] as const) {
        const [zx, zy] = zoomShift(px, py, 775, 76, zoom!, barrel!);
        // (reads from nearer the middle, or from where it is: k <= 0)
        expect(zx * px + zy * py).toBeLessThanOrEqual(1e-9);
      }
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
    const shapeOf = () => ({ band: 20, depth: 8, mag: 0, zoom: 1.32, barrel: 0.32, fringe: 1.5, spec: 0.4 });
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
