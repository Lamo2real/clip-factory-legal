// WebKit's liquid glass (CONTRACTS §63, ADR-122): the page's backdrop read as layers (lib/glassMirror.ts), painted into
// one picture (lib/backdropRaster.ts) and bent on the GPU by the same lens as Chromium's (lib/lensGL.ts), inside each
// surface (lib/mirrorGlass.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layersKey, readPageBackdrop } from "../src/lib/glassMirror.ts";
import { len, placeImage, pos, splitTop, stops } from "../src/lib/backdropRaster.ts";
import { tailOf, type LensGL } from "../src/lib/lensGL.ts";
import { LENS_FOLD } from "../src/lib/liquidGlass.ts";
import { MIRROR_CSS, watchMirrorGlass } from "../src/lib/mirrorGlass.ts";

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
  it("folds at the same depth, bends red more and blue less, and has no blur", () => {
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain(`min(depth,b*${LENS_FOLD})`);
    expect(gl).toContain("d*(1.+fringe)");
    expect(gl).toContain("d*(1.-fringe)");
    // the same key light as lensPixel (top left)
    expect(gl).toContain("vec2(-.62,-.78)");
    for (const f of ["lensGL.ts", "mirrorGlass.ts", "backdropRaster.ts"]) expect(readFileSync(join(SRC, "lib", f), "utf8"), f).not.toMatch(/filter\s*[:=]\s*["'`]?blur|\.filter = .*blur/);
  });
  it("keeps the words' tint over the copy, only where something is read or tapped (the scrim)", () => {
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::after\{[^}]*background:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::before\{[^}]*box-shadow:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::after\{[^}]*mask:var\(--lg-scrim/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirrored\{[^}]*backdrop-filter:none!important/);
    expect(MIRROR_CSS).not.toMatch(/blur/);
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

describe("the scrim: clear glass, the tint only under what is read or tapped (§63 G4)", () => {
  // (jsdom's Range lays out nothing and has no getClientRects: each test gives it its own)
  const ranges = Range.prototype as unknown as { getClientRects?: unknown };
  const rangeRects = (f: (r: Range) => object[]) => (ranges.getClientRects = function (this: Range) {
    return f(this);
  });
  afterEach(() => {
    delete ranges.getClientRects;
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });
  it("dims and keeps the rim light off under the words, so every contrast holds", () => {
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain("mix(1.,bright,m)");
    expect(gl).toContain("spec*(1.-m)");
  });
  it("holds a tight plate to every line at full tint, with a short hard-ish edge, never a wide wash (owner, 2026-11-30)", async () => {
    const { SCRIM_BASE, SCRIM_PAD, SCRIM_PAD_ICON, SCRIM_PAD_BOX, SCRIM_FEATHER, SCRIM_STEP, scrimAlpha } = await import("../src/lib/glassScrim.ts");
    expect(SCRIM_BASE).toBeLessThanOrEqual(0.2); // (0 since §63 G10)
    // full tint at least 3 px past every line box, after the mask's own resampling (one scrim px)
    expect(SCRIM_PAD).toBeGreaterThanOrEqual(SCRIM_STEP + 2);
    expect(SCRIM_PAD_ICON).toBeGreaterThanOrEqual(SCRIM_STEP + 1);
    expect(SCRIM_PAD_BOX).toBeGreaterThanOrEqual(SCRIM_STEP);
    expect(SCRIM_STEP).toBeLessThanOrEqual(1);
    // the plate's edge: short, and never back up as it goes out
    expect(SCRIM_FEATHER).toBeLessThanOrEqual(4);
    expect(scrimAlpha(0)).toBe(1);
    expect(scrimAlpha(-3)).toBe(1);
    expect(scrimAlpha(SCRIM_FEATHER + 0.01)).toBe(SCRIM_BASE);
    let last = 1;
    for (let d = 0; d <= SCRIM_FEATHER + 1; d += 0.25) {
      expect(scrimAlpha(d)).toBeLessThanOrEqual(last);
      last = scrimAlpha(d);
    }
  });
  it("draws full tint over each mark and its room, steps down at the edge, and clear beyond it", async () => {
    const { drawScrim, SCRIM_PAD, SCRIM_FEATHER, scrimAlpha } = await import("../src/lib/glassScrim.ts");
    // a canvas stub that keeps what each fill lays (its alpha, its shapes), composited source-over per point
    const fills: { alpha: number; rects: number[][] }[] = [];
    let alpha = 1;
    let path: number[][] = [];
    const ctx = {
      setTransform: () => undefined,
      clearRect: () => undefined,
      scale: () => undefined,
      fillRect: (x: number, y: number, w: number, h: number) => fills.push({ alpha, rects: [[x, y, w, h]] }),
      beginPath: () => (path = []),
      roundRect: (x: number, y: number, w: number, h: number) => path.push([x, y, w, h]),
      fill: () => fills.push({ alpha, rects: path }),
      set globalAlpha(a: number) {
        alpha = a;
      },
      get globalAlpha() {
        return alpha;
      },
      fillStyle: "",
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    drawScrim(document, 200, 100, [{ x: 50, y: 40, w: 60, h: 16 }], canvas);
    expect(canvas.width).toBe(200);
    const at = (px: number, py: number) => fills.reduce((a, f) => (f.rects.some(([x, y, w, h]) => px >= x! && px <= x! + w! && py >= y! && py <= y! + h!) ? a + (1 - a) * f.alpha : a), 0);
    // inside the mark and its room: all of it
    expect(at(80, 48)).toBeCloseTo(1, 6);
    expect(at(50 - SCRIM_PAD + 0.1, 48)).toBeCloseTo(1, 6);
    // the edge: exactly the steps scrimAlpha says, a px apart
    for (let d = 0.5; d < SCRIM_FEATHER; d += 1) expect(at(50 - SCRIM_PAD - d, 48)).toBeCloseTo(scrimAlpha(d), 6);
    // past it: the clear glass
    expect(at(50 - SCRIM_PAD - SCRIM_FEATHER - 0.5, 48)).toBe(0);
    expect(at(10, 10)).toBe(0);
  });
  it("hands the tint's mask the same plates as SVG (no PNG encoded on the page's thread), each ring once", async () => {
    const { scrimSvg, SCRIM_FEATHER, SCRIM_PAD } = await import("../src/lib/glassScrim.ts");
    const svg = decodeURIComponent(scrimSvg(200, 100, [{ x: 50, y: 40, w: 60, h: 16 }, { x: 52, y: 44, w: 10, h: 10 }]).replace(/^url\("data:image\/svg\+xml,|"\)$/g, ""));
    expect(svg).toMatch(/^<svg [^>]*width="200" height="100"[^>]*preserveAspectRatio="none"/);
    // (the full-tint plate: the mark and its room, not in a group; the edge rings each one group at its own opacity)
    expect(svg).toContain(`<rect x="${50 - SCRIM_PAD}" y="${40 - SCRIM_PAD}" width="${60 + 2 * SCRIM_PAD}" height="${16 + 2 * SCRIM_PAD}"`);
    expect(svg.match(/<g opacity=/g)?.length).toBe(SCRIM_FEATHER);
    expect(svg).not.toMatch(/blur|filter/);
    // (no marks: the whole pane at full tint)
    expect(decodeURIComponent(scrimSvg(10, 10, null))).toContain('<rect width="10" height="10"/>');
  });
  it("lays a box whose rows scroll as one plate, and no plate for what a box cuts off", async () => {
    const { readMarks } = await import("../src/lib/glassScrim.ts");
    document.body.innerHTML = '<div id="pane"><p id="head">Head</p><div id="list" style="overflow-y:auto"><p>Row one</p><p>Row two</p></div><div id="cut" style="overflow:hidden"><span id="long">Long words</span></div></div>';
    const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON: () => ({}) }) as DOMRect;
    const boxes: Record<string, DOMRect> = { pane: rect(0, 0, 300, 400), head: rect(10, 10, 100, 20), list: rect(10, 40, 280, 100), cut: rect(10, 200, 100, 20), long: rect(10, 200, 160, 20) };
    for (const [id, r] of Object.entries(boxes)) document.getElementById(id)!.getBoundingClientRect = () => r;
    const list = document.getElementById("list")!;
    Object.defineProperties(list, { scrollHeight: { value: 300 }, clientHeight: { value: 100 }, clientWidth: { value: 280 }, scrollWidth: { value: 280 } });
    const cut = document.getElementById("cut")!;
    Object.defineProperties(cut, { clientWidth: { value: 100 }, clientHeight: { value: 20 } });
    // (jsdom lays out no text: each text's line box is its parent's box)
    rangeRects((r) => [boxes[r.startContainer.parentElement!.id] ?? rect(10, 60, 80, 20)]);
    const marks = readMarks(document.getElementById("pane")!)!;
    // the scroller: one mark, its own box; its rows lay none of their own
    expect(marks.filter((m) => m.x === 10 && m.y === 40 && m.w === 280 && m.h === 100)).toHaveLength(1);
    expect(marks.some((m) => m.y === 60)).toBe(false);
    // the long words: cut to the box that clips them
    expect(marks.find((m) => m.y === 200)?.w).toBe(100);
    expect(marks.some((m) => m.x === 10 && m.y === 10)).toBe(true);
  });
  it("lays words that change in place again sooner only when they outgrow their plates", async () => {
    const { insideMarks } = await import("../src/lib/glassScrim.ts");
    document.body.innerHTML = '<div id="pane"><b id="n">9</b></div>';
    const pane = document.getElementById("pane")!;
    pane.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    let w = 10;
    rangeRects(() => [{ left: 20, top: 20, width: w, height: 16, right: 20 + w, bottom: 36 }]);
    const marks = [{ x: 20, y: 20, w: 10, h: 16, pad: 4 }];
    const text = document.getElementById("n")!.firstChild!;
    expect(insideMarks(pane, marks, [text])).toBe(true);
    w = 20;
    expect(insideMarks(pane, marks, [text])).toBe(false);
    expect(insideMarks(pane, null, [text])).toBe(true);
  });
  it("bends the backdrop the same under the words as around them (no streaks at a plate's edge)", () => {
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain("vec2 d=-n*bend-u*mag+z;");
    expect(gl).not.toMatch(/\*\(1\.-\.8\*m\)/);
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
    // the middle stays where it is; half way out it reads from nearer the middle: zoomed
    expect(zoomShift(0, 0, 400, 200, 1.32, 0.45).map((v) => v + 0)).toEqual([0, 0]);
    const [hx] = zoomShift(100, 0, 400, 200, 1.32, 0.45);
    expect(hx).toBeLessThan(0);
    // at a corner the barrel eases it back towards where it is (the lines bow outwards there)
    const [cx] = zoomShift(200, 100, 400, 200, 1.32, 0.45);
    expect(Math.abs(cx / 200)).toBeLessThan(Math.abs(hx / 100));
    // no zoom, no shift; and the map's swing covers the largest shift
    expect(zoomShift(120, 40, 400, 200, 1, 0)).toEqual([0, 0]);
    expect(lensReach({ band: 20, depth: 8, mag: 0, zoom: 1.32, barrel: 0.45, w: 400, h: 200 })).toBeGreaterThanOrEqual(200 * (1 - 1 / 1.32));
    const gl = readFileSync(join(SRC, "lib", "lensGL.ts"), "utf8");
    expect(gl).toContain("(1.+barrel*dot(u,u)*.5)/zoom-1.");
  });
  it("clear glass keeps no tint across the pane, only under its words", async () => {
    const { SCRIM_BASE } = await import("../src/lib/glassScrim.ts");
    expect(SCRIM_BASE).toBe(0);
  });
});
