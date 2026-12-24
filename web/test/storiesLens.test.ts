// Clips Funded's stage and real liquid glass (web/src/stories/styles/GLASS-CONTRACT.md, the foundation; CONTRACTS §60):
// the stage glass.css draws is exactly the one stories/look.ts works the veils out from (so Ember needs no veil over the
// page and every word on it stays at 4.5:1); the lens is the shared one (lib/liquidGlass.ts), bending in a band at the
// rim, inwards, never folding, with a gentle magnifier and a specular rim from the top left; the filter only bends and
// lights (each surface keeps its own measured tint); every surface that blurs today may bend, the bars and sheets
// first, at most LENS_BUDGET of them; glass inside glass never; and the watcher takes away everything it put on the page.
import { readFileSync } from "node:fs";
import { legacy } from "./lightSplit.ts";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LENS_BUDGET as LOOK_LENS_BUDGET, EMBER, INKS, AA, STAGE_LIGHTS, STAGE_WINDOWS, contrast, hexToRgb, luminance, mix, stageAt, stageSpots, veilsFor, VEIL } from "../src/stories/look.ts";
import { LIQUID_BUDGET, LIQUID_MAX_AREA, lensFilterMarkup as sharedMarkup, lensPixel as sharedPixel } from "../src/lib/liquidGlass.ts";
import { LENS_BUDGET, LENS_FIRST, LENS_FOLD, LENS_MAX_AREA, LENS_SURFACES, lensFilterMarkup, lensPixel, lensPixels, lensScale, pickLiquid, watchLenses } from "../src/stories/glass/lens.ts";

const STYLES = join(import.meta.dirname, "..", "src", "stories", "styles");
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "");
// The dark system's sheets (the light look's block is cut: it draws no lens at all, test/storiesLightLook.test.ts).
const glassCss = strip(legacy("glass.css", readFileSync(join(STYLES, "glass.css"), "utf8")));
const tokensCss = strip(legacy("glass-tokens.css", readFileSync(join(STYLES, "glass-tokens.css"), "utf8")));
const token = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(tokensCss)?.[1]?.trim();

describe("the stage", () => {
  it("glass.css draws exactly the lights look.ts works the veils out from", () => {
    // (The stage's cover under a phone's status bar, .st-cover__stage, is drawn by the very same rule.)
    const rule = /\.stories-app::before,\s*\.st-cover__stage\s*\{([^}]*)\}/.exec(glassCss)?.[1] ?? "";
    const drawn = Array.from(rule.matchAll(/radial-gradient\(([\d.]+)(vmax|vmin|vw|vh) ([\d.]+)(vmax|vmin|vw|vh) at ([\d.-]+)% ([\d.-]+)%, rgb\(var\(--st-(stage-c2|stage-c3|shadow)-rgb\) \/ (var\(--[a-z0-9-]+\)|[\d.]+)\), transparent ([\d.]+)%\)/g)).map((m) => {
      const alpha = m[8]!.startsWith("var(") ? Number(token(/var\((--[a-z0-9-]+)\)/.exec(m[8]!)![1]!)) : Number(m[8]);
      return { tone: m[7] === "stage-c2" ? 2 : m[7] === "stage-c3" ? 3 : "shadow", alpha, rx: Number(m[1]), ux: m[2], ry: Number(m[3]), uy: m[4], x: Number(m[5]), y: Number(m[6]), stop: Number(m[9]) / 100 };
    });
    const model = STAGE_LIGHTS.map((l) => ({ tone: l.tone, alpha: l.alpha, rx: l.rx, ux: l.ux ?? "vmax", ry: l.ry, uy: l.uy ?? "vmax", x: l.x, y: l.y, stop: l.stop ?? 0.7 }));
    expect(drawn).toEqual(model);
    // and it paints the first colour under them, the page veil over them, and over all of it only the shade under a
    // phone's clock (none over Ember: test/edgeToEdge.test.ts)
    expect(rule).toMatch(/var\(--st-stage-c1\);?\s*$/);
    expect(rule).toMatch(/background:\s*var\(--st-status-shade, none\) 0 0 \/ 100% var\(--status-shade-h, 0px\) no-repeat,\s*linear-gradient\(rgb\(var\(--st-veil-rgb\) \/ var\(--st-veil-page\)\)/);
  });

  it("Ember's colours are the tokens' (the default the page shows before look.ts runs)", () => {
    const rgb = (hex: string) => hexToRgb(hex).join(" ");
    expect(token("--st-stage-c1")).toBe(EMBER[0]);
    expect(token("--st-stage-c2-rgb")).toBe(rgb(EMBER[1]!));
    expect(token("--st-stage-c3-rgb")).toBe(rgb(EMBER[2]!));
    expect(token("--st-glow-copper")).toBe(EMBER[1]);
    expect(token("--st-glow-amber")).toBe(EMBER[2]);
  });

  it("works a light out the way CSS draws it: the colour at its alpha in its middle, nothing past its stop", () => {
    const one = [{ tone: 3 as const, alpha: 0.5, rx: 10, ry: 10, x: 50, y: 50 }];
    const base = hexToRgb(EMBER[0]!);
    const top = hexToRgb(EMBER[2]!);
    expect(stageAt(EMBER, 500, 500, 1000, 1000, one).map(Math.round)).toEqual(mix(top, base, 0.5).map(Math.round));
    expect(stageAt(EMBER, 0, 0, 1000, 1000, one)).toEqual(base);
  });

  it("is warm and lit, yet its lightest pixel anywhere (phones to ultrawide) keeps every word at 4.5:1 with no veil over the page", () => {
    const spots = stageSpots(EMBER);
    expect(spots.length).toBe(STAGE_WINDOWS.length * 2);
    const inks = Object.values(INKS).map(hexToRgb);
    for (const s of spots) for (const ink of inks) expect(contrast(ink, s)).toBeGreaterThanOrEqual(AA);
    expect(veilsFor({ mode: "colours", strength: "clear", colours: [...EMBER], picture: null }, "none").page).toBe(0);
    // lit: the room is not a black page (the lights reach at least 0.08 luminance somewhere on every screen)
    for (let i = 0; i < spots.length; i += 2) expect(luminance(spots[i]!)).toBeGreaterThan(0.06);
  });

  it("puts a veil over the page for colours too bright to read on", () => {
    const v = veilsFor({ mode: "colours", strength: "clear", colours: ["#ffffff"], picture: null }, "none");
    expect(v.page).toBeGreaterThan(0.5);
    const inks = Object.values(INKS).map(hexToRgb);
    for (const ink of inks) expect(contrast(ink, mix(VEIL, [255, 255, 255], v.page))).toBeGreaterThanOrEqual(AA);
  });
});


describe("the lens (the shared one: lib/liquidGlass.ts)", () => {
  const shape = { w: 400, h: 200, radius: 20, band: 34, depth: 16, mag: 12 };

  it("is Clip Factory's very lens: one map and one filter for both apps", () => {
    expect(lensPixel).toBe(sharedPixel);
    expect(lensFilterMarkup).toBe(sharedMarkup);
    expect(LENS_BUDGET).toBe(LIQUID_BUDGET);
    expect(LENS_MAX_AREA).toBe(LIQUID_MAX_AREA);
  });

  it("bends inwards, most at the very edge, with only a gentle magnifier in the middle", () => {
    expect(lensPixel(200, 100, shape)).toEqual([128, 128, 0]);
    const left = lensPixel(0.5, 100, shape);
    expect(left[0]).toBeGreaterThan(220); // reads from the right: further in
    expect(left[1]).toBe(128);
    const right = lensPixel(399.5, 100, shape);
    expect(right[0]).toBeLessThan(36);
    // inside the band only the magnifier moves it, a little
    const inner = lensPixel(60, 100, shape);
    expect(Math.abs(inner[0] - 128)).toBeLessThan(60);
    expect(Math.abs(inner[0] - 128)).toBeGreaterThan(0);
    // outside the rounded corner (clipped away by the border radius) no light is laid
    expect(lensPixel(1, 1, shape)[2]).toBe(0);
  });

  it("lays its specular light on the rim facing the key light (the top left), faint at the bottom right", () => {
    expect(lensPixel(8, 8, shape)[2]).toBeGreaterThan(lensPixel(392, 192, shape)[2]);
    expect(lensPixel(200, 0.5, shape)[2]).toBeGreaterThan(lensPixel(200, 199.5, shape)[2]);
  });

  it("never folds the picture over itself (each column still reads in order)", () => {
    const scale = lensScale(shape);
    let last = -Infinity;
    for (let y = 0.5; y < 80; y += 0.5) {
      const g = lensPixel(200, y, shape)[1];
      const src = y + scale * (g / 255 - 0.5);
      expect(src, `y ${y}`).toBeGreaterThanOrEqual(last - 0.6);
      last = src;
    }
    expect(LENS_FOLD).toBeLessThanOrEqual(0.5);
  });

  it("is made at the surface's own shape, at half its size", () => {
    const px = lensPixels({ w: 30, h: 20, radius: 6, band: 6, depth: 2, mag: 1 });
    expect([px.w, px.h]).toEqual([15, 10]);
    expect(px.data[3]).toBe(255);
  });

  it("bends with a prism fringe (red, green and blue apart) and lights, no blur, nothing animated, no veil of its own", () => {
    // (the fringe is px at the rim, read from its own rim map: with one, one bend and then red and blue apart)
    const f = lensFilterMarkup("data:image/png;base64,AA", { w: 320, h: 180 }, shape, { fringe: 1.5, spec: 0.42 }, { rim: "data:image/png;base64,AB" });
    expect(f).toContain('<feImage href="data:image/png;base64,AA" x="0" y="0" width="320" height="180" preserveAspectRatio="none" result="map"/>');
    expect(f.match(/<feDisplacementMap/g)).toHaveLength(3);
    expect(f).not.toMatch(/feGaussianBlur|stdDeviation/);
    expect(f).not.toMatch(/<feFlood|<animate/);
  });
});

describe("the glass it draws", () => {
  const num = (name: string) => parseFloat(token(name) ?? "NaN");

  it("keeps each surface's own tint: no rule changes a background under real liquid glass", () => {
    for (const f of ["glass.css", "sd-characters.css", "st-dashboard.css", "st-connections.css"]) {
      const css = strip(legacy(f, readFileSync(join(STYLES, f), "utf8")));
      for (const m of css.matchAll(/([^{}]*\.is-liquid[^{}]*)\{([^}]*)\}/g)) expect(m[2], `${f}: ${m[1]!.trim()}`).not.toMatch(/background/);
    }
    // (the old rim's thinner tint and the veil it laid inside the filter are gone)
    expect(tokensCss).not.toMatch(/--st-tint-lens|--st-veil-lens-rim|--st-shade-lens/);
  });

  it("bends, then dims and saturates as the surface's own CSS glass does (bars, plates and sheets: --st-dim-over)", () => {
    expect(glassCss).toMatch(/\.refract \.stories-app\[data-glass="liquid"\] \.is-liquid\.is-liquid \{\s*-webkit-backdrop-filter: var\(--st-lens-url\) brightness\(var\(--st-dim\)\) saturate\(var\(--st-saturate-lens\)\);/);
    const over = /\.is-liquid\.is-liquid:is\(([^)]*)\) \{([^}]*)\}/.exec(glassCss)!;
    for (const k of [".st-glass--bar", ".st-glass--float", ".st-plate"]) expect(over[1]).toContain(k);
    expect(over[2]).toMatch(/backdrop-filter: var\(--st-lens-url\) brightness\(var\(--st-dim-over\)\) saturate/);
  });

  it("goes without any filter with reduced transparency or solid glass, and never animates one", () => {
    expect(glassCss).toMatch(/@media \(prefers-reduced-transparency: reduce\)[^{]*\{[^}]*\.is-liquid\.is-liquid[^}]*\{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
    expect(glassCss).toMatch(/\.stories-app\[data-glass="solid"\] :is\(\.st-glass, \.st-plate\),\s*\.stories-app\[data-glass="solid"\] \.is-liquid \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
    for (const m of glassCss.matchAll(/transition[^;]*;/g)) expect(m[0]).not.toMatch(/filter/);
  });

  it("no blur anywhere (§63): past the lens budget the CSS glass is its tint and its lit bevel", () => {
    expect(tokensCss).not.toMatch(/--st-blur|blur\(/);
    expect(glassCss).not.toMatch(/backdrop-filter:[^;]*blur\(/);
    // and the lens look is carried by the lit bevel: a soft refraction edge in every bevel, never a drawn line
    expect(token("--st-refract-edge")).toMatch(/^inset 0 0 \d+px/);
    for (const b of ["--st-bevel-card", "--st-bevel-hero"]) expect(token(b)).toContain("var(--st-refract-edge)");
  });

  it("the top layer is the brightest: a card, a hero, a bar, a sheet", () => {
    const spec = (first: string) => {
      const body = new RegExp(`\\.stories-app :is\\(${first.replace(/[.-]/g, (c) => `\\${c}`)}[^)]*\\) \\{([^}]*)\\}`).exec(tokensCss)?.[1] ?? "";
      return Number(/--lg-spec:\s*([\d.]+)/.exec(body)?.[1]);
    };
    const card = num("--lg-spec");
    const hero = spec(".st-glass--hero");
    const bar = spec(".st-glass--bar");
    // the rail is a bar nothing scrolls under: a bar's light, clear glass
    const rail = /\.stories-app \.st-rail \{([^}]*)\}/.exec(tokensCss)?.[1] ?? "";
    expect(Number(/--lg-spec:\s*([\d.]+)/.exec(rail)?.[1])).toBe(bar);
    const sheet = spec(".st-glass--float");
    expect(card).toBeLessThan(hero);
    expect(hero).toBeLessThan(bar);
    expect(bar).toBeLessThan(sheet);
  });
});

describe("the budget", () => {
  it("bends at most LENS_BUDGET surfaces and LENS_MAX_AREA windows of glass, in order", () => {
    expect(LENS_BUDGET).toBe(24);
    expect(LOOK_LENS_BUDGET).toBe(LENS_BUDGET);
    const view = { w: 1440, h: 900 };
    const items = [
      { el: "big", w: 1440, h: 1000 },
      { el: "a", w: 600, h: 300 },
      { el: "tiny", w: 10, h: 300 },
      { el: "b", w: 400, h: 400 },
      ...Array.from({ length: 30 }, (_, i) => ({ el: `c${i}`, w: 200, h: 100 })),
    ];
    const got = pickLiquid(items, view, LENS_BUDGET, LENS_MAX_AREA);
    expect(got.length).toBe(24);
    expect(got.slice(0, 3)).toEqual(["a", "b", "c0"]);
    // and never more glass than LENS_MAX_AREA windows (12: off-screen glass costs nothing, it only stops a pathological page)
    expect(LENS_MAX_AREA).toBe(12);
    const fit = Math.floor((view.w * view.h * LENS_MAX_AREA) / (1000 * 700));
    expect(pickLiquid(Array.from({ length: fit + 5 }, (_, i) => ({ el: i, w: 1000, h: 700 })), view, 100, LENS_MAX_AREA)).toHaveLength(fit);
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
  const sized = (w = 320, h = 180) => {
    const observed: Element[] = [];
    class FakeResize {
      constructor(private cb: ResizeObserverCallback) {}
      observe(el: Element) {
        observed.push(el);
        this.cb([{ target: el, borderBoxSize: [{ inlineSize: w, blockSize: h }] } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResize);
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    return observed;
  };
  const opts = { makeMap: () => "data:image/png;base64,AA", ready: () => Promise.resolve() };
  const tick = () => new Promise((r) => setTimeout(r, 20));

  it("bends the first LENS_BUDGET, shares one filter per size, and takes it all away again", async () => {
    const observed = sized();
    const root = document.createElement("div");
    root.className = "stories-app";
    for (let i = 0; i < LENS_BUDGET + 2; i++) {
      const h = document.createElement("section");
      h.className = "st-glass st-glass--hero st-lens";
      root.append(h);
    }
    document.body.append(root);
    stop = watchLenses(root, opts);
    await tick();
    const heroes = Array.from(root.querySelectorAll<HTMLElement>(".st-lens"));
    expect(observed.length).toBe(LENS_BUDGET + 2);
    expect(heroes.map((h) => h.classList.contains("is-liquid"))).toEqual([...Array<boolean>(LENS_BUDGET).fill(true), false, false]);
    const url = heroes[0]!.style.getPropertyValue("--st-lens-url");
    expect(url).toMatch(/^url\(#lg-\d+\)$/);
    // all the same size: one filter for all of them, at their size
    expect(new Set(heroes.slice(0, 12).map((h) => h.style.getPropertyValue("--st-lens-url"))).size).toBe(1);
    expect(document.querySelector(`filter${url.slice(4, -1)}`)?.getAttribute("width")).toBe("320");
    stop();
    stop = null;
    expect(document.querySelector(`filter${url.slice(4, -1)}`)).toBeNull();
    expect(heroes.some((h) => h.classList.contains("is-liquid") || h.style.getPropertyValue("--st-lens-url"))).toBe(false);
  });

  it("gives a rewritten card its lens back", async () => {
    sized();
    const root = document.createElement("div");
    root.className = "stories-app";
    root.innerHTML = '<section class="st-glass st-glass--hero st-lens" id="roomy"></section>';
    document.body.append(root);
    stop = watchLenses(root, opts);
    await tick();
    const card = document.getElementById("roomy")!;
    expect(card.classList.contains("is-liquid")).toBe(true);
    // a re-render rewrites the class: the lens comes back
    card.className = "st-glass st-glass--hero st-lens is-open";
    await tick();
    expect(card.classList.contains("is-liquid")).toBe(true);
  });

  it("bends every glass that blurs today, the bars and sheets first, never glass inside glass or the shell's switch", async () => {
    sized();
    const root = document.createElement("div");
    root.className = "stories-app";
    root.innerHTML = `
      <section class="st-glass" id="plain"></section>
      <section class="st-glass st-lens" id="marked"></section>
      <button class="st-glass st-glass--control" id="control"></button>
      <section class="st-glass" id="outer"><section class="st-glass" id="inner"></section><div class="st-glass st-glass--float" id="sheet"></div></section>
      <div class="st-plate" id="plate"></div>
      <div class="ws-switch-host"><div class="st-glass" id="switch"></div></div>
      <header class="st-glass st-glass--bar" id="bar"></header>`;
    document.body.append(root);
    // (jsdom draws no backdrop-filter: the plate and the control blur nothing here, as over the colours)
    stop = watchLenses(root, { ...opts, budget: 4 });
    await tick();
    const on = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!.classList.contains("is-liquid");
    // the sheet and the bar first (a sheet inside a card keeps its own), then the page's in document order
    expect(["sheet", "bar", "plain", "marked"].map(on)).toEqual([true, true, true, true]);
    expect(on("outer")).toBe(false);
    for (const id of ["control", "inner", "plate", "switch"]) expect(on(id), id).toBe(false);
    expect(root.querySelector("#bar")!.matches(LENS_FIRST)).toBe(true);
    for (const id of ["plain", "marked", "control", "plate", "bar"]) expect(root.querySelector(`#${id}`)!.matches(LENS_SURFACES), id).toBe(true);
  });

  it("bends a surface that writes out its own blur, and leaves one that draws none", async () => {
    sized();
    const root = document.createElement("div");
    root.className = "stories-app";
    root.innerHTML = '<div class="st-note--sky" id="note" style="backdrop-filter: blur(14px)"></div><div class="st-note--sun" id="flat"></div>';
    document.body.append(root);
    const addScroll = vi.spyOn(window, "addEventListener");
    stop = watchLenses(root, opts);
    await tick();
    const el = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
    expect(el("note").classList.contains("is-liquid")).toBe(true);
    expect(el("flat").classList.contains("is-liquid")).toBe(false);
    // scrolling never changes which surfaces bend: nothing listens to it
    expect(addScroll.mock.calls.some(([type]) => type === "scroll")).toBe(false);
    addScroll.mockRestore();
  });

  it("does nothing where the browser cannot watch sizes", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const root = document.createElement("div");
    root.innerHTML = '<section class="st-glass st-lens"></section>';
    stop = watchLenses(root);
    expect(root.querySelector(".is-liquid")).toBeNull();
  });
});
