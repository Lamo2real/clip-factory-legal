import { describe, expect, it } from "vitest";
import { LENS_FOLD, LIQUID_MAX_ONE, lensFilterMarkup, lensPixel, lensPixels, lensScale, pickLiquid, type LensShape } from "../src/lib/liquidGlass.ts";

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
  it("frosts lightly, bends once, lights the rim: no turbulence", () => {
    const m = lensFilterMarkup("data:x", { w: 400, h: 240 }, CARD, { frost: 1.5, spec: 0.42 });
    expect(m).toMatch(/^<feImage href="data:x" x="0" y="0" width="400" height="240" preserveAspectRatio="none" result="map"\/>/);
    expect(m).toContain('<feGaussianBlur in="SourceGraphic" stdDeviation="1.5"');
    expect(m).toContain(`<feDisplacementMap in="soft" in2="map" scale="${lensScale(CARD)}"`);
    expect(m).toContain('values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0.420 0 0"');
    expect(m).not.toMatch(/feTurbulence/);
    // A perfectly clear one skips the blur.
    expect(lensFilterMarkup("data:x", { w: 10, h: 10 }, CARD, { frost: 0, spec: 0.5 })).not.toMatch(/feGaussianBlur/);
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
