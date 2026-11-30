// WebKit's liquid glass (CONTRACTS §63, ADR-122): the page's backdrop read as layers (lib/glassMirror.ts), painted into
// one picture (lib/backdropRaster.ts) and bent on the GPU by the same lens as Chromium's (lib/lensGL.ts), inside each
// surface (lib/mirrorGlass.ts).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layersKey, readPageBackdrop } from "../src/lib/glassMirror.ts";
import { len, placeImage, pos, splitTop, stops } from "../src/lib/backdropRaster.ts";
import { tailOf, type LensGL } from "../src/lib/lensGL.ts";
import { LENS_FOLD } from "../src/lib/liquidGlass.ts";
import { clippedAbove, MIRROR_CSS, OVERSCAN, watchMirrorGlass } from "../src/lib/mirrorGlass.ts";
import { luminance } from "../src/lib/background.ts";
import { layersFor, layersOf, paneProbe, paneSmoke, poolGrid, rgbOf, smokedLuminance, solveSmoke, SMOKE_CAP, SMOKE_CELL, SMOKE_EVERY, SMOKE_FLOOR, SMOKE_HYST, SMOKE_LIFT, SMOKE_MARGIN, SMOKE_PEAK, SMOKE_RGB, type LumGrid } from "../src/lib/glassSmoke.ts";

const SRC = join(__dirname, "..", "src");

describe("reading the backdrop's CSS", () => {
  it("splits a list at its top-level commas only", () => {
    expect(splitTop("none, linear-gradient(rgba(1, 2, 3, 0), red), url(\"a,b.png\")")).toEqual(["none", "linear-gradient(rgba(1, 2, 3, 0), red)", 'url("a,b.png")']);
  });
  it("reads lengths and positions as the browser computes them", () => {
    expect(len("12px", 100)).toBe(12);
    expect(len("25%", 200)).toBe(50);
    expect(len("auto", 200)).toBeNull();
    expect(pos(["100%", "48%"], 1000, 500)).toEqual([1000, 240]);
    expect(pos(["center"], 1000, 500)).toEqual([500, 250]);
    expect(pos(["top", "left"], 1000, 500)).toEqual([0, 0]);
  });
  it("spreads the stops without a position evenly, and never runs one backwards", () => {
    expect(stops(["red", "green", "blue"], 100)).toEqual([
      { color: "red", at: 0 },
      { color: "green", at: 0.5 },
      { color: "blue", at: 1 },
    ]);
    expect(stops(["rgba(0, 0, 0, 0) 0px", "rgba(10, 6, 3, 0.62) 40%", "rgba(0, 0, 0, 0) 30%"], 200).map((s) => s.at)).toEqual([0, 0.4, 0.4]);
  });
  it("lays the owner's picture over the window as background-size cover does", () => {
    // a tall picture in a wide window: as wide as the window, centred top to bottom
    expect(placeImage("cover", "50% 50%", 1000, 500, 100, 200)).toEqual({ x: 0, y: -750, w: 1000, h: 2000 });
    expect(placeImage("cover", "center center", 1000, 500, 400, 100)).toEqual({ x: -500, y: 0, w: 2000, h: 500 });
  });
});

describe("the surface's own tail", () => {
  it("is its saturate() and brightness(), in either order and in %", () => {
    expect(tailOf("saturate(1.4) brightness(0.87)")).toEqual({ sat: 1.4, bright: 0.87 });
    expect(tailOf("brightness(90%) saturate(1)")).toEqual({ sat: 1, bright: 0.9 });
    expect(tailOf("")).toEqual({ sat: 1, bright: 1 });
  });
});

describe("the GPU lens is Chromium's lens", () => {
  it("folds at the same depth, splits red and blue a fixed px at the rim only, holds the shift, and has no blur", () => {
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain(`min(depth,b*${LENS_FOLD})`);
    // (owner, 2026-11-30: no rainbow smears. The split was the whole shift times 1 ± fringe; it is now a fixed px
    // along the rim's normal, weighted to 0 past the outer 10 px: the test measures the new lens.)
    expect(gl).toContain("o+d-fo");
    expect(gl).toContain("o+d+fo");
    expect(gl).toContain("vec2 fo=n*(fringe*.5)*rw;");
    expect(gl).toContain("float fb=min(b,10.);");
    expect(gl).not.toMatch(/d\*\(1\.[+-]fringe\)/);
    // the soft hold on the whole shift (S·tanh(|d|/S)), the same as lensPixel's
    expect(gl).toContain("d*=S*((e2-1.)/(e2+1.))/L");
    expect(gl).toMatch(/uniform float [^;]*maxShift/);
    // the same key light as lensPixel (top left)
    expect(gl).toContain("vec2(-.62,-.78)");
    for (const f of ["lensGL.ts", "mirrorGlass.ts", "backdropRaster.ts"]) expect(readFileSync(join(SRC, "lib", f), "utf8"), f).not.toMatch(/filter\s*[:=]\s*["'`]?blur|\.filter = .*blur/);
  });
});

// §63 G12 (owner, 2026-11-30: the lens "should be fixed on the background"): the copy is fixed to the window and the
// pane only clips it, so a frame the browser scrolls ahead of the page slides the pane over a still picture. The
// browser checks (e2e/glass-scroll-lock.spec.ts) measure it; these hold the parts in place.
describe("the lens is fixed to the backdrop", () => {
  const rect = (l: number, t: number, w: number, h: number) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t, toJSON: () => ({}) }) as DOMRect;
  afterEach(() => {
    document.body.replaceChildren();
  });
  it("a window-fixed canvas, clipped by its pane, reaching past it by the overscan", () => {
    expect(MIRROR_CSS).toMatch(/\.lg-mirror>\.lg-mirror__canvas--fixed\{position:fixed;[^}]*will-change:transform/);
    // (the pane clips it: clip-path clips a fixed box inside it, an overflow does not)
    expect(MIRROR_CSS).toMatch(/\.lg-mirror\{[^}]*clip-path:border-box/);
    expect(OVERSCAN.y).toBeGreaterThanOrEqual(64);
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    // (the shader draws the canvas's area round the pane, the lens measured from the pane itself; no rim past it)
    expect(gl).toContain("vec2 p=area.xy-rect.xy+uv*area.zw;");
    expect(gl).toContain("float ov=inside<-1.?1.:0.;");
  });
  it("keeps the canvas inside a pane that something round it clips or scrolls", () => {
    const outer = document.createElement("div");
    const pane = document.createElement("div");
    outer.append(pane);
    document.body.append(outer);
    vi.spyOn(pane, "getBoundingClientRect").mockReturnValue(rect(10, 10, 100, 100));
    vi.spyOn(outer, "getBoundingClientRect").mockReturnValue(rect(0, 0, 500, 500));
    expect(clippedAbove(pane), "nothing clips it").toBe(false);
    outer.style.overflow = "hidden";
    expect(clippedAbove(pane), "a clip that holds all of it").toBe(false);
    vi.spyOn(outer, "getBoundingClientRect").mockReturnValue(rect(0, 0, 60, 500));
    expect(clippedAbove(pane), "a clip that cuts it").toBe(true);
    vi.spyOn(outer, "getBoundingClientRect").mockReturnValue(rect(0, 0, 500, 500));
    Object.defineProperty(outer, "scrollHeight", { value: 900 });
    Object.defineProperty(outer, "clientHeight", { value: 500 });
    expect(clippedAbove(pane), "a scroller of its own").toBe(true);
  });
});

describe("what there is to copy", () => {
  afterEach(() => {
    document.documentElement.className = "";
    document.body.replaceChildren();
  });
  it("nothing in the see-through window (the desktop is not part of the page)", () => {
    document.documentElement.classList.add("see-through");
    expect(readPageBackdrop()).toBeNull();
    expect(layersKey(null)).toBe("");
  });
  it("Clip Factory's backdrop, its own gradients first", () => {
    const b = document.createElement("div");
    b.className = "backdrop has-image";
    b.style.cssText = "position:fixed;inset:0;background-color:rgb(1, 2, 3)";
    document.body.append(b);
    // (jsdom lays nothing out: the backdrop's box is the window's)
    b.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const layers = readPageBackdrop();
    expect(layers?.[0]).toMatchObject({ x: 0, y: 0, w: 800, h: 600 });
    expect(layers?.[0]?.css["background-color"]).toBe("rgb(1, 2, 3)");
  });
});

describe("the watcher", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });
  it("starts nothing without a GPU, and leaves every surface as it is", () => {
    document.body.innerHTML = '<div class="glass" style="width:300px;height:200px"></div>';
    const stop = watchMirrorGlass(document.body, { selector: ".glass", renderer: () => null as unknown as LensGL });
    expect(document.querySelector(".lg-mirror")).toBeNull();
    stop();
  });
});

describe("corner gradients", () => {
  it("'to top right' runs perpendicular to the other diagonal, as CSS draws it", async () => {
    const { paintGradient } = await import("../src/lib/backdropRaster.ts");
    const calls: number[][] = [];
    const ctx = { createLinearGradient: (...a: number[]) => (calls.push(a), { addColorStop: () => undefined }), fillRect: () => undefined } as unknown as CanvasRenderingContext2D;
    paintGradient(ctx, "linear-gradient(to top right, red, blue)", 200, 100);
    const [x0, y0, x1, y1] = calls[0]!;
    // CSS: the angle is atan(h / w) = 26.565 deg from the vertical, towards the top right
    expect((Math.atan2(x1! - x0!, -(y1! - y0!)) * 180) / Math.PI).toBeCloseTo(26.565, 2);
  });
});

describe("Clips Funded's glass tier", () => {
  it("bends everywhere it can (no blur to fall back on, §63); solid when less transparency is asked", async () => {
    const { glassTier } = await import("../src/stories/look.ts");
    const env = { refract: false, reducedTransparency: false, backdrop: true, lowPower: false, mirror: false };
    expect(glassTier({ ...env, refract: true }, undefined)).toBe("liquid");
    expect(glassTier({ ...env, refract: true, lowPower: true }, undefined)).toBe("liquid");
    expect(glassTier({ ...env, mirror: true }, undefined)).toBe("liquid");
    expect(glassTier({ ...env }, undefined)).toBe("simple");
    expect(glassTier({ ...env, refract: true, reducedTransparency: true }, undefined)).toBe("solid");
  });
});

describe("smoked glass: one even, neutral smoke per pane, just enough for AA (owner, 2026-11-30, §63)", () => {
  const BONE_L = luminance([0xef, 0xe7, 0xda]);
  const lens = { radius: 16, band: 4, depth: 0, mag: 0, zoom: 1, barrel: 0, spec: 0 };
  const look = { sat: 1, inkL: BONE_L, layers: [], lift: 0, pad: { l: 0, t: 0, r: 0, b: 0 } };
  const view = { w: 800, h: 400 };
  /** A grid of the whole view, every cell `rgb`, or `at(x, y)` per CSS px of its cell's corner. */
  const gridOf = (at: (x: number, y: number) => readonly [number, number, number]): LumGrid => {
    const cols = view.w / SMOKE_CELL;
    const rows = view.h / SMOKE_CELL;
    const rgb = new Uint8Array(cols * rows * 3);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) rgb.set(at(c * SMOKE_CELL, r * SMOKE_CELL), (r * cols + c) * 3);
    return { cols, rows, cell: SMOKE_CELL, rgb };
  };
  const box = { x: 200, y: 100, w: 400, h: 200 };
  const shown = (a: number, p: readonly [number, number, number], l: Partial<typeof look> = {}) => smokedLuminance(a, p, { ...look, ...l });
  const ratio = (L: number) => (BONE_L + 0.05) / (L + 0.05);

  it("is one flat neutral colour over the whole pane: no mask, no plates, no inherited (green) tint, no blur", () => {
    // (the even part, and over it a neutral ramp top to foot that adds smoke only where words need it, §63 G13: still no
    // mask, no plate, no hue)
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored>\.lg-mirror::after\{[^}]*background:linear-gradient\(180deg,(rgb\(var\(--smoke-rgb,12 12 12\)\/var\(--lg-r\d+,0\)\) \d+%,?)+\),rgb\(var\(--smoke-rgb,12 12 12\)\/var\(--lg-smoke,[.\d]+\)\)!important/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored>\.lg-mirror::after\{[^}]*mask:none!important/);
    expect(MIRROR_CSS).not.toMatch(/--lg-scrim|background:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::before\{[^}]*box-shadow:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored\{[^}]*backdrop-filter:none!important/);
    expect(MIRROR_CSS).toMatch(/prefers-reduced-motion:reduce\)\{\.lg-mirrored>\.lg-mirror::after\{transition:none/);
    expect(MIRROR_CSS).not.toMatch(/blur/);
    expect(SMOKE_RGB[0]).toBe(SMOKE_RGB[1]);
    expect(SMOKE_RGB[1]).toBe(SMOKE_RGB[2]);
    // (the scrim is gone: no plates, no masks, nothing round the words)
    const src = readFileSync(join(SRC, "lib", "mirrorGlass.ts"), "utf8");
    expect(src).not.toMatch(/glassScrim|readMarks|--lg-scrim/);
    expect(existsSync(join(SRC, "lib", "glassScrim.ts"))).toBe(false);
  });
  it("over a white picture: bone keeps AA plus 5%, at the least smoke that does", () => {
    const g = gridOf(() => [255, 255, 255]);
    const a = paneSmoke(g, box, lens, look, view);
    expect(a).toBeGreaterThan(SMOKE_FLOOR);
    expect(a).toBeLessThan(SMOKE_CAP);
    expect(ratio(shown(a, [255, 255, 255]))).toBeGreaterThanOrEqual(4.5 * SMOKE_MARGIN);
    expect(ratio(shown(a - 0.01, [255, 255, 255]))).toBeLessThan(4.5 * SMOKE_MARGIN);
    // (a picture the page cannot read back is solved as white: the safe side)
    expect(paneSmoke(null, box, lens, look, view)).toBe(a);
  });
  it("over a dark photo: light and see-through (its floor)", () => {
    expect(paneSmoke(gridOf(() => [10, 12, 14]), box, lens, look, view)).toBe(SMOKE_FLOOR);
  });
  it("one bright spot does not black out the pane: only its 3:1 guard binds", () => {
    const g = gridOf((x, y) => (x === 400 && y === 200 ? [255, 255, 255] : [0, 0, 0]));
    const a = paneSmoke(g, box, lens, look, view);
    const white = paneSmoke(gridOf(() => [255, 255, 255]), box, lens, look, view);
    expect(a).toBeLessThan(white);
    expect(ratio(shown(a, [255, 255, 255]))).toBeGreaterThanOrEqual(SMOKE_PEAK);
    expect(ratio(shown(a - 0.01, [255, 255, 255]))).toBeLessThan(SMOKE_PEAK);
  });
  it("under its words: AA at the very brightest spot under any word (a city light, the rim-lit corner)", () => {
    // one small highlight right under the words: the whole-pane percentile would skip it, the words' rule does not
    const g = gridOf((x, y) => (x === 216 && y === 112 ? [255, 255, 255] : [0, 0, 0]));
    const words = [{ x: 8, y: 8, w: 160, h: 18 }];
    const a = paneSmoke(g, box, lens, look, view, words);
    expect(ratio(shown(a, [255, 255, 255]))).toBeGreaterThanOrEqual(4.5);
    expect(a).toBeGreaterThan(paneSmoke(g, box, lens, look, view));
    // a magnified highlight between two samples still counts (each sample stands for its footprint)
    const sparse = paneSmoke(gridOf((x, y) => (x === 240 && y === 104 ? [255, 255, 255] : [0, 0, 0])), box, lens, look, view, [{ x: 0, y: 0, w: 400, h: 200 }]);
    expect(ratio(shown(sparse, [255, 255, 255]))).toBeGreaterThanOrEqual(4.5);
  });
  it("is set where the words are: a bright part of the pane with no words over it leaves it clear", () => {
    // the pane's top half white, its words in the dark bottom half
    const g = gridOf((_x, y) => (y < 200 ? [255, 255, 255] : [0, 0, 0]));
    expect(paneSmoke(g, box, lens, look, view, [{ x: 16, y: 150, w: 200, h: 20 }])).toBe(SMOKE_FLOOR);
    expect(paneSmoke(g, box, lens, look, view)).toBeGreaterThan(SMOKE_FLOOR);
  });
  it("samples what the magnifier shows there, not what lies under the pane", () => {
    // bright only in the pane's outer 36 px: the zoom reads its words' part from nearer the middle (dark)
    const g = gridOf((x, y) => (x >= box.x + 36 && x < box.x + box.w - 36 && y >= box.y + 36 && y < box.y + box.h - 36) || x < box.x || x >= box.x + box.w || y < box.y || y >= box.y + box.h ? [0, 0, 0] : [255, 255, 255]);
    const flat = paneSmoke(g, box, lens, { ...look, pad: { l: 16, t: 16, r: 16, b: 16 } }, view);
    const zoomed = paneSmoke(g, box, { ...lens, zoom: 1.5 }, { ...look, pad: { l: 16, t: 16, r: 16, b: 16 } }, view);
    expect(flat).toBeGreaterThan(SMOKE_FLOOR);
    expect(zoomed).toBe(SMOKE_FLOOR);
  });
  it("pays for the light laid over it and for a raised row's or a hover's lift", () => {
    const g = gridOf(() => [200, 200, 200]);
    const bare = paneSmoke(g, box, lens, look, view);
    expect(paneSmoke(g, box, lens, { ...look, lift: SMOKE_LIFT }, view)).toBeGreaterThan(bare);
    expect(paneSmoke(g, box, lens, { ...look, layers: layersOf("linear-gradient(rgba(255, 243, 228, 0.08), rgba(255, 243, 228, 0) 40%)") }, view)).toBeGreaterThan(bare);
    // (and the pane's saturate())
    expect(paneSmoke(gridOf(() => [120, 200, 60]), box, lens, { ...look, sat: 1.6 }, view)).toBeGreaterThanOrEqual(paneSmoke(gridOf(() => [120, 200, 60]), box, lens, look, view));
  });
  it("never passes its cap, and lays a new smoke only past its hysteresis", () => {
    expect(solveSmoke([255, 255, 255], [255, 255, 255], { inkL: 0.2, layers: [], lift: 0 })).toBe(SMOKE_CAP);
    expect(SMOKE_HYST).toBeGreaterThan(0);
    expect(SMOKE_HYST).toBeLessThanOrEqual(0.02);
    expect(SMOKE_EVERY).toBeLessThanOrEqual(150);
  });
  it("reads the light's layers bottom first, each at its strongest stop", () => {
    expect(layersOf("none")).toEqual([]);
    expect(layersOf("linear-gradient(rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.02)), linear-gradient(rgb(1, 2, 3), rgb(1, 2, 3))")).toEqual([
      { rgb: [1, 2, 3], a: 1 },
      { rgb: [255, 255, 255], a: 0.1 },
    ]);
    expect(rgbOf(" 44 44 44")).toEqual([44, 44, 44]);
    expect(rgbOf("var(--x)")).toBeNull();
  });
  it("knows how far down a light from above reaches, and pays for it only under the words it reaches", () => {
    // (the pane's own light, .lg-mirror::before, as WebKit computes it: a top catch light and a 14 px fade)
    const light = "radial-gradient(60% 8px at 50% 0px, rgba(239, 231, 218, 0.06), rgba(0, 0, 0, 0)), linear-gradient(rgba(239, 231, 218, 0.075) 0px, rgba(239, 231, 218, 0.04) 6px, rgba(239, 231, 218, 0.01) 11px, rgba(239, 231, 218, 0) 14px)";
    expect(layersOf(light)).toEqual([
      { rgb: [239, 231, 218], a: 0.075, y1: 14 },
      { rgb: [239, 231, 218], a: 0.06, y1: 8 },
    ]);
    // (a % stop, another direction or a colour to the end: the whole pane, the safe side; a fill read at its weakest never)
    expect(layersOf("linear-gradient(rgba(255, 243, 228, 0.08), rgba(255, 243, 228, 0) 40%)")[0]!.y1).toBeUndefined();
    expect(layersOf("linear-gradient(90deg, rgba(255, 243, 228, 0.08) 0px, rgba(255, 243, 228, 0) 10px)")[0]!.y1).toBeUndefined();
    expect(layersOf("linear-gradient(rgba(255, 243, 228, 0.08) 0px, rgba(255, 243, 228, 0.02) 10px)")[0]!.y1).toBeUndefined();
    expect(layersOf(light, true).every((l) => l.y1 === undefined)).toBe(true);
    const g = gridOf(() => [150, 150, 150]);
    const lit = { ...look, layers: layersOf(light) };
    const low = [{ x: 16, y: 40, w: 200, h: 20 }];
    const high = [{ x: 16, y: 6, w: 200, h: 20 }];
    // words below the light: as if it were not there; words it reaches: paid in full
    expect(paneSmoke(g, box, lens, lit, view, low)).toBe(paneSmoke(g, box, lens, look, view, low));
    expect(paneSmoke(g, box, lens, lit, view, high)).toBeGreaterThan(paneSmoke(g, box, lens, look, view, high));
    expect(paneSmoke(g, box, lens, lit, view, high)).toBe(paneSmoke(g, box, lens, { ...look, layers: layersOf(light).map(({ rgb, a }) => ({ rgb, a })) }, view, high));
    // (a pane with no words listed is solved over its whole box: all its light counts)
    expect(layersFor(lit, paneProbe(box.w, box.h, lens, lit)).layers).toHaveLength(2);
    expect(layersFor(lit, paneProbe(box.w, box.h, lens, lit, low)).layers).toHaveLength(0);
    expect(layersFor(lit, paneProbe(box.w, box.h, lens, lit, [{ x: 16, y: 10, w: 200, h: 20 }])).layers).toEqual([{ rgb: [239, 231, 218], a: 0.075, y1: 14 }]);
  });
  it("keeps each cell's brightest pixel (a thin bright edge is never averaged away)", () => {
    const d = new Uint8Array(8 * 4 * 4);
    d.set([250, 250, 250, 255], (1 * 8 + 6) * 4);
    const g = poolGrid(d, 8, 4, 4);
    expect([g.cols, g.rows]).toEqual([2, 1]);
    expect(Array.from(g.rgb)).toEqual([0, 0, 0, 250, 250, 250]);
  });
});

describe("the stage as Chromium computes it", () => {
  it("reads vw, vh, vmin, vmax and calc() lengths", async () => {
    const { setViewport } = await import("../src/lib/backdropRaster.ts");
    setViewport({ w: 1440, h: 900 });
    expect(len("50vmax", 0)).toBe(720);
    expect(len("10vmin", 0)).toBe(90);
    expect(len("7vw", 0)).toBeCloseTo(100.8);
    expect(len("calc(10vw + 20px)", 0)).toBe(164);
  });
  it("fades a colour out through its own alpha, as CSS does (never through black)", async () => {
    const { premultiplied } = await import("../src/lib/backdropRaster.ts");
    expect(premultiplied([{ color: "rgba(226, 98, 31, 0.46)", at: 0 }, { color: "rgba(0, 0, 0, 0)", at: 0.7 }])[1]!.color).toBe("rgba(226, 98, 31, 0)");
    // between two colours, a clear stop is each of them, clear, at one place
    expect(premultiplied([{ color: "rgb(255, 0, 0)", at: 0 }, { color: "transparent", at: 0.5 }, { color: "rgb(0, 0, 255)", at: 1 }]).map((s) => s.color)).toEqual(["rgb(255, 0, 0)", "rgba(255, 0, 0, 0)", "rgba(0, 0, 255, 0)", "rgb(0, 0, 255)"]);
  });
});

describe("a magnifying glass (owner, 2026-11-30: \"the kind of thing that detectives have\"; §63 G10)", () => {
  it("reads from nearer the middle by 1/zoom, easing towards the rim (barrel), in both lenses", async () => {
    const { zoomShift, lensReach } = await import("../src/lib/liquidGlass.ts");
    const { SHIFT_MAX, softClamp } = await import("../src/lib/liquidGlass.ts");
    // the middle stays where it is; half way out it reads from nearer the middle: zoomed
    expect(zoomShift(0, 0, 400, 200, 1.32, 0.32).map((v) => v + 0)).toEqual([0, 0]);
    const [hx] = zoomShift(100, 0, 400, 200, 1.32, 0.32);
    expect(hx).toBeLessThan(0);
    // at a corner the barrel eases it back towards where it is (the lines bow outwards there)
    const [cx] = zoomShift(200, 100, 400, 200, 1.32, 0.32);
    expect(Math.abs(cx / 200)).toBeLessThan(Math.abs(hx / 100));
    // (owner, 2026-11-30: no shear and no outward read. The test measures the new lens: k <= 0 everywhere, even for a
    // barrel past zoom − 1, and the same shift at the same distance on the x and y axes)
    // (and at the zoom and barrel that ship: glass.css)
    const css = readFileSync(join(SRC, "styles", "glass.css"), "utf8");
    const zoom = Number(/--lg-zoom-clear:\s*([\d.]+)/.exec(css)![1]);
    const barrel = Number(/--lg-barrel-clear:\s*([\d.]+)/.exec(css)![1]);
    for (const [z, b] of [[1.32, 0.45], [zoom, barrel]] as const)
      for (const [px, py] of [[200, 100], [200, 0], [0, 100], [-150, 80]] as const) {
        const [zx, zy] = zoomShift(px, py, 400, 200, z, b);
        expect(zx * px + zy * py).toBeLessThanOrEqual(1e-9);
      }
    expect(Math.abs(zoomShift(80, 0, 400, 200, 1.32, 0.32)[0])).toBeCloseTo(Math.abs(zoomShift(0, 80, 400, 200, 1.32, 0.32)[1]), 9);
    // no zoom, no shift; and the map's swing covers the largest shift, held under SHIFT_MAX
    expect(zoomShift(120, 40, 400, 200, 1, 0)).toEqual([0, 0]);
    const reach = lensReach({ band: 20, depth: 8, mag: 0, zoom: 1.32, barrel: 0.32, w: 400, h: 200 });
    expect(reach).toBeLessThanOrEqual(SHIFT_MAX);
    expect(reach).toBeGreaterThanOrEqual(Math.hypot(...softClamp(...zoomShift(200, 0, 400, 200, 1.32, 0.32))));
    expect(reach).toBeGreaterThanOrEqual(SHIFT_MAX * Math.tanh((Math.hypot(200, 100) * (1 - 1 / 1.32)) / SHIFT_MAX) - 1e-9);
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain("float R=max(length(size*.5),1.);");
    expect(gl).toContain("c*((1.+bz*rho2)/zoom-1.)");
    expect(gl).toContain("float bz=clamp(barrel,0.,max(zoom-1.,0.));");
  });
});

describe("a canvas WebKit dropped is drawn again (its layer rebuilt), with no per-frame cost", () => {
  afterEach(() => document.documentElement.removeAttribute("data-ws-ink"));
  it("whenBack calls back when the page is shown again, and never while it is hidden", async () => {
    const { whenBack } = await import("../src/lib/mirrorGlass.ts");
    const back = vi.fn();
    const stop = whenBack(back);
    const state = vi.spyOn(document, "visibilityState", "get");
    state.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(back).not.toHaveBeenCalled();
    state.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
    expect(back).toHaveBeenCalledTimes(2);
    stop();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(back).toHaveBeenCalledTimes(2);
    state.mockRestore();
  });
  it("a part shown or hidden (an app pane coming back) rebuilds the layers; a class change does not", async () => {
    const { rebuildsLayers } = await import("../src/lib/mirrorGlass.ts");
    expect(rebuildsLayers([{ type: "attributes", attributeName: "class" }])).toBe(false);
    expect(rebuildsLayers([{ type: "childList", attributeName: null }, { type: "attributes", attributeName: "hidden" }])).toBe(true);
    // (and the watcher listens for it)
    expect(readFileSync(join(SRC, "lib", "mirrorGlass.ts"), "utf8")).toMatch(/attributeFilter: \[[^\]]*"hidden"/);
  });
  it("the switch's dark words stay while any app's pane under it chooses dark ink for them", async () => {
    const { sharedOverlayInk } = await import("../src/lib/mirrorGlass.ts");
    const clip = sharedOverlayInk("clip");
    const stories = sharedOverlayInk("stories");
    const ink = () => document.documentElement.getAttribute("data-ws-ink");
    clip("dark");
    stories("dark");
    clip(null);
    expect(ink()).toBe("dark");
    stories("light");
    expect(ink()).toBeNull();
  });
});
