// WebKit's liquid glass (CONTRACTS §62, ADR-120): the page's backdrop read as layers (lib/glassMirror.ts), painted into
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
  it("keeps the words' tint over the copy, thinned only over the outermost rim inside every surface's padding", () => {
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::after\{[^}]*background:inherit/);
    expect(MIRROR_CSS).toMatch(/\.lg-mirror::before\{[^}]*box-shadow:inherit/);
    expect(MIRROR_CSS).toContain("var(--lg-clear,14px)");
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
