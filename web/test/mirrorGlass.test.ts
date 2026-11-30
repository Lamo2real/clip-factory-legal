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
import { clippedAbove, GLASS_SMOKE_FALLBACK, MIRROR_CSS, OVERSCAN, watchMirrorGlass } from "../src/lib/mirrorGlass.ts";
import { AA, BONE, contrast, GLASS_SMOKE, glassOver, SMOKE } from "../src/lib/background.ts";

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

// One grey glass (owner, 2026-11-30, the Money pane: "please keep this and implement it for any other place, every
// single other place"; §63 G14). This suite held the per-pane smoke solver's tests (lib/glassSmoke.ts, an even smoke
// and a ramp worked out from the backdrop under the words); that solver is gone, and the suite asserts the fixed design.
describe("smoked glass: one fixed grey smoke on every pane, whatever is under it (§63 G14)", () => {
  it("is one flat neutral layer over the whole pane: no ramp, no mask, no plates, no inherited tint, no blur", () => {
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored>\.lg-mirror::after\{background:rgb\(var\(--smoke-rgb,44 44 44\)\/var\(--glass-smoke,0?\.8\)\)!important;/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored>\.lg-mirror::after\{[^}]*mask:none!important/);
    expect(MIRROR_CSS).not.toMatch(/--lg-scrim|background:inherit|linear-gradient|--lg-smoke|--lg-r\d|transition:background/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::before\{[^}]*box-shadow:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored\{[^}]*backdrop-filter:none!important/);
    expect(MIRROR_CSS).not.toMatch(/blur/);
    expect(GLASS_SMOKE_FALLBACK).toBe(GLASS_SMOKE);
    expect(SMOKE[0]).toBe(SMOKE[1]);
    expect(SMOKE[1]).toBe(SMOKE[2]);
    // (no scrim, no solver: nothing works a smoke out per pane, nothing writes one on a pane)
    const src = readFileSync(join(SRC, "lib", "mirrorGlass.ts"), "utf8");
    expect(src).not.toMatch(/glassScrim|readMarks|--lg-scrim|glassSmoke|setProperty\("--lg-smoke|dataset\.smoke|dataset\.ink/);
    expect(existsSync(join(SRC, "lib", "glassScrim.ts"))).toBe(false);
    expect(existsSync(join(SRC, "lib", "glassSmoke.ts"))).toBe(false);
  });
  it("the lens draws the backdrop unchanged (sat 1, bright 1): the smoke is the pane's only dimming", () => {
    const src = readFileSync(join(SRC, "lib", "mirrorGlass.ts"), "utf8");
    expect(src).toMatch(/sat: 1 \}/);
    expect(src).toMatch(/sat: tail\.sat, bright: 1 \}/);
  });
  it("bone keeps AA over a white picture at the one smoke, and the same smoke over a dark photo (no ramp)", () => {
    expect(contrast(BONE, glassOver([255, 255, 255]))).toBeGreaterThanOrEqual(AA);
    // (over a dark photo the pane is the same grey glass: no lighter smoke there, no darker smoke elsewhere)
    const dark = glassOver([10, 12, 14]);
    expect(dark[0]).toBeCloseTo(44 * GLASS_SMOKE + 10 * (1 - GLASS_SMOKE), 9);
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
});
