import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AA, contrast, DARK_TEXT_TOKENS, hexToRgb, luminance, mix, SMOKE, TEXT_TOKENS, WARN_INK, type Rgb } from "../src/lib/background.ts";
import { chooseInks, chooseRamp, INK_PEAK, rampAt, rampHolds, inksHold, newInkMemo, paneProbe, poolGrid, probeInk, solveDarkMax, solveSmoke, SMOKE_CAP, SMOKE_FLOOR, type Ink, type InkNeed } from "../src/lib/glassSmoke.ts";
import { inkPairs, pairOf } from "../src/lib/mirrorGlass.ts";

// Adaptive ink (§63 G13, owner 2026-11-30): each block of words on a pane takes bone or its dark twin by what lies
// under it, and the pane keeps the lightest smoke at which every block holds AA.

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const SKY: Rgb = [178, 206, 232];
const look = { rgb: SMOKE, layers: [], lift: 0 };
const darkL = Math.max(...Object.values(DARK_TEXT_TOKENS).map((h) => luminance(hexToRgb(h))));

describe("dark ink's most smoke", () => {
  it("holds over white and a bright sky with a light smoke, never over black", () => {
    expect(solveDarkMax(WHITE, WHITE, look, darkL)).toBeGreaterThan(0.4);
    expect(solveDarkMax(SKY, SKY, look, darkL)).toBeGreaterThan(0.25);
    expect(solveDarkMax(BLACK, BLACK, look, darkL)).toBe(-1);
  });
  it("is the most smoke that still holds AA for every dark twin", () => {
    const a = solveDarkMax(SKY, SKY, look, darkL);
    for (const hex of Object.values(DARK_TEXT_TOKENS)) expect(contrast(hexToRgb(hex), mix(SMOKE, SKY, a))).toBeGreaterThanOrEqual(AA);
    if (a < SMOKE_CAP) expect(contrast(hexToRgb("#5c0f08"), mix(SMOKE, SKY, a + 0.02))).toBeLessThan(AA * 1.05 + 0.2);
  });
  it("every dark twin keeps AA over white under the lightest smoke the glass ever has (0.3)", () => {
    for (const hex of Object.values(DARK_TEXT_TOKENS)) expect(contrast(hexToRgb(hex), mix(SMOKE, WHITE, 0.3)), hex).toBeGreaterThanOrEqual(AA);
  });
});

describe("chooseInks", () => {
  const need = (light: number, dark: number, cur: InkNeed["cur"] = null, fixed = false): InkNeed => ({ light, dark, cur, fixed });
  it("a bright block goes dark and a dark block stays cream: the pane keeps the floor", () => {
    const r = chooseInks([need(0.8, 0.6), need(SMOKE_FLOOR, -1)]);
    expect(r.smoke).toBe(SMOKE_FLOOR);
    expect(r.inks).toEqual(["dark", "light"]);
  });
  it("the worst block decides the smoke when dark ink cannot help it", () => {
    const r = chooseInks([need(0.4, -1), need(0.8, 0.6)]);
    expect(r.smoke).toBe(0.4);
    expect(r.inks).toEqual(["light", "dark"]);
  });
  it("a fixed block stays cream", () => {
    const r = chooseInks([need(0.5, 0.9, null, true)]);
    expect(r.smoke).toBe(0.5);
    expect(r.inks).toEqual(["light"]);
  });
  it("hysteresis: cream takes dark only with room to spare; dark keeps dark while it holds", () => {
    expect(chooseInks([need(SMOKE_FLOOR, SMOKE_FLOOR + 0.02, "light")]).inks).toEqual(["light"]);
    expect(chooseInks([need(SMOKE_FLOOR, SMOKE_FLOOR, "dark")]).inks).toEqual(["dark"]);
    // (cream no longer holds at the floor and dark has only a hair of room: the pane darkens for cream instead)
    expect(chooseInks([need(0.2, SMOKE_FLOOR + 0.01, "light")])).toEqual({ smoke: 0.2, inks: ["light"] });
    expect(chooseInks([need(0.3, SMOKE_FLOOR + 0.06, "light")])).toEqual({ smoke: SMOKE_FLOOR, inks: ["dark"] });
    // (the band never costs much: cream would need far more smoke, so dark is taken as soon as it holds)
    expect(chooseInks([need(0.8, SMOKE_FLOOR + 0.02, "light"), need(0.87, 0.6, "dark")])).toEqual({ smoke: SMOKE_FLOOR, inks: ["dark", "dark"] });
  });
  it("inksHold says whether what is there may wait", () => {
    expect(inksHold([need(0.3, 0.5)], 0.4, ["light"])).toBe(true);
    expect(inksHold([need(0.3, 0.5)], 0.2, ["light"])).toBe(false);
    expect(inksHold([need(0.3, 0.5)], 0.2, ["dark"])).toBe(true);
    expect(inksHold([need(0.3, 0.5)], 0.6, ["dark"])).toBe(false);
  });
});

describe("the backdrop grid keeps its darkest per cell too", () => {
  it("lo is the darkest pixel, rgb the brightest", () => {
    const d = new Uint8ClampedArray([255, 255, 255, 255, 10, 10, 10, 255, 128, 128, 128, 255, 200, 200, 200, 255]);
    const g = poolGrid(d, 2, 2, 2);
    expect(Array.from(g.rgb)).toEqual([255, 255, 255]);
    expect(Array.from(g.lo!)).toEqual([10, 10, 10]);
  });
});

describe("ink pairs", () => {
  const pairs = inkPairs(TEXT_TOKENS, DARK_TEXT_TOKENS);
  it("every text token has a dark twin, and a colour mid crossfade still finds its pair", () => {
    expect(pairs.map((p) => p.token).sort()).toEqual(Object.keys(TEXT_TOKENS).sort());
    const v = pairs.find((p) => p.token === "--vermilion-ink")!;
    expect(pairOf(mix(v.dark, v.light, 0.5), pairs)?.token).toBe("--vermilion-ink");
    expect(pairOf(hexToRgb("#efe7da"), pairs)?.light).toEqual(hexToRgb("#efe7da"));
    expect(pairOf(hexToRgb("#1c1c1c"), pairs)).not.toBeNull();
    expect(pairOf(hexToRgb("#ffffff"), pairs)).toBeNull();
    expect(pairOf(hexToRgb("#ffeec4"), pairs)).toBeNull();
  });
  it("glass.css flips exactly these tokens to their twins, and back to the tokens' own values", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles", "glass.css"), "utf8");
    const block = (sel: string) => new Map([...css.slice(css.indexOf(`${sel} {`)).split("}")[0]!.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
    // (each token follows a registered colour on the block, so the flip eases for every word under it)
    const via = block("[data-ink]");
    const resolve = (m: Map<string, string>, token: string) => m.get(/^var\((--[\w-]+)\)$/.exec(via.get(token) ?? "")?.[1] ?? "");
    const dark = block('[data-ink="dark"]');
    const light = block('[data-ink="light"]');
    for (const [t, v] of Object.entries(DARK_TEXT_TOKENS)) expect(resolve(dark, t), t).toBe(v);
    for (const [t, v] of Object.entries(TEXT_TOKENS)) expect(resolve(light, t), t).toBe(v);
    expect(resolve(dark, "--warn-ink")).toBe(WARN_INK.dark);
    expect(resolve(light, "--warn-ink")).toBe(WARN_INK.light);
    expect(dark.get("--text-glow")).toMatch(/255 255 255/);
    expect(contrast(hexToRgb(WARN_INK.dark), mix(SMOKE, [255, 255, 255], 0.3))).toBeGreaterThanOrEqual(AA);
    // (the tokens on :root are never registered: what the page reads there stays the hex it always was)
    expect(css).not.toMatch(/@property --(ink|ink-2|ink-3|vermilion-ink|green-ink|green-text|warn-ink) /);
    expect(css).not.toMatch(/stories-app|--st-|\.st-[a-z]/);
  });
});

describe("probeInk", () => {
  const lens = { radius: 24, band: 20, depth: 12, mag: 2, zoom: 1, barrel: 0, spec: 0 };
  const plain = { sat: 1, inkL: 0.8, layers: [], lift: 0, pad: { l: 16, t: 16, r: 16, b: 16 } };
  const view = { w: 400, h: 200 };
  const grid = (paint: (x: number, y: number) => Rgb) => {
    const d = new Uint8ClampedArray(view.w * view.h * 4);
    for (let y = 0; y < view.h; y++)
      for (let x = 0; x < view.w; x++) {
        const c = paint(x, y);
        d.set([...c, 255], (y * view.w + x) * 4);
      }
    return poolGrid(d, view.w, view.h, 8);
  };
  const words = [{ x: 40, y: 60, w: 240, h: 40 }];
  it("over an even white backdrop: AA everywhere, the same as the plain solves", () => {
    const g = grid(() => WHITE);
    const p = paneProbe(320, 160, lens, plain, words, 512);
    const r = probeInk(g, p, 40, 20, plain, view, darkL, [], [], false);
    expect(r.light).toBe(solveSmoke(WHITE, WHITE, plain, INK_PEAK));
    expect(r.dark).toBe(solveDarkMax(WHITE, WHITE, { layers: [], lift: 0 }, darkL, 1.05, INK_PEAK));
    expect(r.enter).toBeLessThanOrEqual(r.dark);
    expect(r.enter).toBeGreaterThan(SMOKE_FLOOR);
  });
  it("one dark speck under a bright sky never takes dark ink away (the tail, not the extreme, holds AA)", () => {
    // (a 6 px dark speck under the words: 1 cell of the 8 px grid among about 150)
    const g = grid((x, y) => (x >= 120 && x < 126 && y >= 84 && y < 90 ? [20, 20, 20] : SKY));
    const p = paneProbe(320, 160, lens, plain, words, 512);
    const r = probeInk(g, p, 40, 20, plain, view, darkL, [], [], false);
    expect(r.dark).toBeGreaterThan(SMOKE_FLOOR);
    // (and a bright hairline never sets cream's smoke by itself)
    const h = grid((x, y) => (x >= 200 && x < 202 && y >= 84 && y < 90 ? WHITE : [60, 60, 60]));
    const q = probeInk(h, p, 40, 20, plain, view, darkL, [], [], false);
    expect(q.light).toBeLessThan(solveSmoke(WHITE, WHITE, plain, 4.5));
  });
  it("a dark half under the words still takes it away", () => {
    const g = grid((x) => (x < 160 ? [20, 20, 20] : SKY));
    const p = paneProbe(320, 160, lens, plain, words, 512);
    expect(probeInk(g, p, 40, 20, plain, view, darkL, [], [], false).dark).toBe(-1);
  });
  it("remembers its last solves", () => {
    const g = grid(() => SKY);
    const p = paneProbe(320, 160, lens, plain, words, 512);
    const memo = newInkMemo();
    const a = probeInk(g, p, 40, 20, plain, view, darkL, [], [], false, memo);
    expect(probeInk(g, p, 41, 20, plain, view, darkL, [], [], false, memo)).toEqual(a);
    expect(memo.lk).toBeGreaterThan(0);
  });
  it("pays for the pane's light from above only where it reaches the block (a road under a card's body is not taxed for its top 14 px)", () => {
    // (owner's car-at-sunset: a grey road; the pane's own top light fades out by 14 px, its words start lower)
    const g = grid(() => [110, 110, 110]);
    const lit = { ...plain, layers: [{ rgb: [239, 231, 218] as Rgb, a: 0.075, y1: 14 }] };
    const p = paneProbe(320, 160, lens, lit, words, 512);
    expect(probeInk(g, p, 40, 20, lit, view, darkL, [], [], false).light).toBe(probeInk(g, p, 40, 20, plain, view, darkL, [], [], false).light);
    // (a block it does reach pays for it, and a fill under the block always counts)
    const top = paneProbe(320, 160, lens, lit, [{ x: 40, y: 4, w: 240, h: 30 }], 512);
    expect(probeInk(g, top, 40, 20, lit, view, darkL, [], [], false).light).toBeGreaterThan(probeInk(g, top, 40, 20, plain, view, darkL, [], [], false).light);
    const fill = [{ rgb: [239, 231, 218] as Rgb, a: 0.075 }];
    expect(probeInk(g, p, 40, 20, lit, view, darkL, fill, [], false).light).toBeGreaterThan(probeInk(g, p, 40, 20, plain, view, darkL, [], [], false).light);
  });
});

describe("the ink never pulses as a pane scrolls", () => {
  // (the mirror's loop: each frame a block's needs, its ink now, and INK_DWELL after it had to leave dark ink)
  const run = (frames: { light: number; dark: number; enter: number }[]) => {
    let cur: Ink | null = "light";
    let left = -Infinity;
    const out: Ink[] = [];
    frames.forEach((f, t) => {
      const ink = chooseInks([{ ...f, cur, fixed: false, wait: t * 16 - left < 600 }]).inks[0]!;
      if (cur === "dark" && ink === "light") left = t * 16;
      cur = ink;
      out.push(ink);
    });
    return out;
  };
  it("dark held at the floor, then lost, then back: one flip each way at most within the dwell", () => {
    const frames = Array.from({ length: 30 }, (_, i) => (i % 2 ? { light: 0.7, dark: -1, enter: -1 } : { light: 0.7, dark: SMOKE_FLOOR, enter: SMOKE_FLOOR }));
    const inks = run(frames);
    const flips = inks.filter((k, i) => i && k !== inks[i - 1]).length;
    expect(flips).toBeLessThanOrEqual(2);
  });
  it("dark that holds only without the margin to spare is never taken", () => {
    const frames = Array.from({ length: 20 }, (_, i) => ({ light: 0.7, dark: i % 3 ? SMOKE_FLOOR + 0.05 : -1, enter: -1 }));
    expect(new Set(run(frames))).toEqual(new Set(["light"]));
  });
  it("once dark, it stays dark while it keeps holding, though the margin comes and goes", () => {
    const frames = [{ light: 0.7, dark: 0.3, enter: 0.25 }, ...Array.from({ length: 20 }, (_, i) => ({ light: 0.7, dark: 0.2, enter: i % 2 ? -1 : 0.15 }))];
    expect(new Set(run(frames))).toEqual(new Set(["dark"]));
  });
});

describe("calm motion: the ink and the smoke change at once", () => {
  it("glass.css stops the ink's crossfade and MIRROR_CSS the smoke's under prefers-reduced-motion", async () => {
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles", "glass.css"), "utf8");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*html :where\(\[data-ink\]\) \{\s*transition: none;\s*\}\s*:root \{\s*--ink-dur: 0s;/);
    expect(css).toMatch(/html:where\(\.reduce-motion\) :where\(\[data-ink\]\) \{\s*transition: none;/);
    expect(css).toMatch(/:root\.reduce-motion \{\s*--ink-dur: 0s;/);
    const { MIRROR_CSS } = await import("../src/lib/mirrorGlass.ts");
    expect(MIRROR_CSS).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\.lg-mirrored>\.lg-mirror::after\{transition:none\}\}/);
  });
});

describe("Clips Funded's dark twins (stories/look.ts)", () => {
  it("are near black or a deep tone (luminance 0.055 at most) and keep AA over white at the lightest smoke", async () => {
    const { DARK_INK_TOKENS, DARK_INK_MAX_L, INK_TOKENS } = await import("../src/stories/look.ts");
    expect(Object.keys(DARK_INK_TOKENS).sort()).toEqual(Object.keys(INK_TOKENS).sort());
    expect(DARK_INK_MAX_L).toBeLessThanOrEqual(0.055);
    for (const hex of Object.values(DARK_INK_TOKENS)) expect(contrast(hexToRgb(hex), mix(SMOKE, WHITE, 0.3)), hex).toBeGreaterThanOrEqual(AA);
    // (the cream side is what glass-tokens.css declares today)
    const tokens = readFileSync(join(import.meta.dirname, "..", "src", "stories", "styles", "glass-tokens.css"), "utf8");
    for (const [t, v] of Object.entries(INK_TOKENS)) expect(tokens, t).toMatch(new RegExp(`${t}:\\s*${v};`, "i"));
  });
  it("reads a custom property's colour as the page holds it", async () => {
    const { colourOf } = await import("../src/stories/glass/lens.ts");
    expect(colourOf(" #141414")).toEqual([20, 20, 20]);
    expect(colourOf("#fff")).toEqual([255, 255, 255]);
    expect(colourOf("rgb(12 34 56 / 0.5)")).toEqual([12, 34, 56]);
    expect(colourOf("var(--x)")).toBeNull();
  });
});

describe("the smoke's ramp top to foot (one cream-only block never darkens the whole pane)", () => {
  const need = (light: number, dark: number, cur: InkNeed["cur"] = null): InkNeed => ({ light, dark, enter: dark, cur, fixed: false });
  it("a rail over a bright sky with one cream-only row at its foot: light glass and dark words above, smoke only below", () => {
    const sky = Array.from({ length: 8 }, () => need(0.82, 0.4));
    const spans = [...sky.map((_, i) => ({ y0: 0.03 + i * 0.05, y1: 0.06 + i * 0.05 })), { y0: 0.9, y1: 0.93 }];
    const needs = [...sky, need(0.47, -1)];
    const r = chooseRamp(needs, spans);
    expect(r.inks.slice(0, 8)).toEqual(Array(8).fill("dark"));
    expect(r.inks[8]).toBe("light");
    expect(rampAt(r.stops, 0.2)).toBeLessThanOrEqual(0.4);
    expect(rampAt(r.stops, 0)).toBe(SMOKE_FLOOR);
    expect(rampAt(r.stops, 0.92)).toBeGreaterThanOrEqual(0.47);
    expect(rampHolds(needs, spans, r.stops, r.inks)).toBe(true);
  });
  it("no band round cream words: the ramp neither dips between them nor fades past them", () => {
    const needs = [need(0.6, -1), need(0.12, -1), need(0.6, -1)];
    const spans = [{ y0: 0.1, y1: 0.2 }, { y0: 0.45, y1: 0.55 }, { y0: 0.8, y1: 0.9 }];
    const r = chooseRamp(needs, spans);
    expect(Math.min(...r.stops)).toBe(0.6);
  });
  it("blocks with no span are the even smoke of chooseInks", () => {
    const needs = [need(0.8, 0.6), need(0.4, -1)];
    const r = chooseRamp(needs, [null, null]);
    expect(new Set(r.stops)).toEqual(new Set([chooseInks(needs).smoke]));
    expect(r.inks).toEqual(chooseInks(needs).inks);
  });
});
