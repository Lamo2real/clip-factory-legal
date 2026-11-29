// The band sampler (CONTRACTS §45.54, round 2): the owner's recording, cut by the agent's check into steady loops per
// RPM band, plays like a racing game (each band resampled to the rpm of the moment, the two nearest crossfaded). The
// golden is shared with the agent's Python mixer (engine_bands.py reads it, tolerance 2e-4).
// STORIES_GOLDENS=write npx vitest run test/storiesEngineBands.test.ts writes fixtures/engine-bands-golden.json again.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bandGains, bandStep, renderBands, type EngineBandSamples } from "../src/stories/engine/engineBands.ts";
import { SR } from "../src/stories/engine/engineSynth.ts";

const GOLDEN = join(import.meta.dirname, "../src/stories/engine/fixtures/engine-bands-golden.json");
const WRITE = process.env.STORIES_GOLDENS === "write";

interface BandDef {
  rpm: number;
  seconds: number;
  /** [hz, amplitude]: the band is the sum of sin(2π·hz·t)·amplitude, t = j / SR */
  tones: [number, number][];
}
interface Golden {
  sr: number;
  seconds: number;
  spec: { idleRpm: number; redlineRpm: number; pitch: number };
  curve: [number, number][];
  bands: BandDef[];
  at: number[];
  samples: number[];
  rms: number;
}

const DEFS: BandDef[] = [
  { rpm: 1000, seconds: 0.25, tones: [[66.67, 1], [133.3, 0.3]] },
  { rpm: 4000, seconds: 0.25, tones: [[266.7, 1], [533.3, 0.3]] },
];
const SPEC = { idleRpm: 900, redlineRpm: 6000, pitch: 1 };
const CURVE: [number, number][] = [[0, 900], [1.5, 6000], [2, 6000]];
const AT = [0, 1000, 24000, 50000, 95999];

function band(d: BandDef): EngineBandSamples {
  const n = Math.round(d.seconds * SR);
  const samples = new Float32Array(n);
  for (let j = 0; j < n; j += 1) {
    const t = j / SR;
    let v = 0;
    for (const [hz, a] of d.tones) v += a * Math.sin(2 * Math.PI * hz * t);
    samples[j] = v;
  }
  return { rpm: d.rpm, samples };
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const rmsOf = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length));

describe("the band sampler", () => {
  it("matches the golden shared with the Python mixer", () => {
    const out = renderBands(DEFS.map(band), SPEC, CURVE, 2);
    expect(out.length).toBe(96000);
    const now: Golden = { sr: SR, seconds: 2, spec: SPEC, curve: CURVE, bands: DEFS, at: AT, samples: AT.map((i) => r6(out[i]!)), rms: r6(rmsOf(out)) };
    if (WRITE) writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + "\n");
    const g = JSON.parse(readFileSync(GOLDEN, "utf8")) as Golden;
    expect(g.curve).toEqual(CURVE);
    expect(g.bands).toEqual(DEFS);
    expect(g.at).toEqual(AT);
    g.samples.forEach((v, k) => expect(out[AT[k]!]!).toBeCloseTo(v, 4));
    expect(rmsOf(out)).toBeCloseTo(g.rms, 4);
    // the first sample is faded in, the peak is 0.9
    expect(out[0]).toBe(0);
    expect(Math.max(...Array.from(out, Math.abs))).toBeCloseTo(0.9, 5);
  });

  it("crossfades the two nearest bands with equal power, on a log rpm scale", () => {
    const rpms = [1000, 4000, 8000];
    expect(bandGains(rpms, 500)).toEqual([1, 0, 0]);
    expect(bandGains(rpms, 1000)).toEqual([1, 0, 0]);
    expect(bandGains(rpms, 9000)).toEqual([0, 0, 1]);
    const mid = bandGains(rpms, 2000); // halfway between 1,000 and 4,000 on a log scale
    expect(mid[0]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(mid[1]).toBeCloseTo(Math.SQRT1_2, 9);
    expect(mid[2]).toBe(0);
    for (const r of [1100, 3000, 4000, 5000, 7900]) {
      const g = bandGains(rpms, r);
      expect(g.reduce((s, v) => s + v * v, 0)).toBeCloseTo(1, 9);
      expect(g.filter((v) => v > 1e-12).length).toBeLessThanOrEqual(2);
    }
    expect(bandGains([], 3000)).toEqual([]);
  });

  it("never speeds a band up or slows it down past 2× and ½×, then applies the pitch", () => {
    expect(bandStep(1000, 1000, 1)).toBe(1);
    expect(bandStep(6000, 1000, 1)).toBe(2);
    expect(bandStep(100, 1000, 1)).toBe(0.5);
    expect(bandStep(1500, 1000, 1.2)).toBeCloseTo(1.8, 12);
    expect(bandStep(9000, 1000, 0.5)).toBe(1);
  });

  it("an electric motor that stands still is silent", () => {
    const bands = DEFS.map(band);
    expect(renderBands(bands, { idleRpm: 0, redlineRpm: 9000, pitch: 1 }, [[0, 0]], 0.5).every((v) => v === 0)).toBe(true);
    // below 1 rpm only: once it turns, it sounds
    const moving = renderBands(bands, { idleRpm: 0, redlineRpm: 9000, pitch: 1 }, [[0, 0], [0.25, 0], [0.5, 3000]], 1);
    expect(moving.slice(0, 11000).every((v) => v === 0)).toBe(true);
    expect(rmsOf(moving.slice(24000))).toBeGreaterThan(0.05);
  });

  it("no bands, or empty ones, are silence of the right length", () => {
    expect(renderBands([], SPEC, CURVE, 1)).toEqual(new Float32Array(48000));
    expect(renderBands([{ rpm: 1000, samples: new Float32Array(0) }], SPEC, CURVE, 0.5).length).toBe(24000);
  });
});
