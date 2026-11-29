// Lamo Stories engine: the band sampler (CONTRACTS §45.54, round 2: the owner's own recordings). The agent's check
// cuts an owner's recording into up to 6 steady loops, one per RPM band; this plays them like a racing game: every
// band is resampled to the rpm of the moment, and the two nearest bands crossfade (equal power, on a log rpm scale).
// The agent's Python mixer (stories/agent/.../engine_bands.py) does exactly the same sums, so a video sounds like the
// play button; fixtures/engine-bands-golden.json pins both (web/test/storiesEngineBands.test.ts writes it).
//
// Per sample i (t = i / SR): r = rpmAt(curve, t); load = clamp01((r − idle) / max(1, redline − idle)). Every band k
// is read at its own position pos_k (start 0, linear between samples, wrapping modulo its length), and only then
// advanced: pos_k += clamp(r / rpm_k, 0.5, 2.0) × pitch. Mix (bands sorted by rpm): r ≤ rpm_0 → band 0 alone;
// r ≥ rpm_last → the last alone; else the neighbours lo, hi with w = ln(r / rpm_lo) / ln(rpm_hi / rpm_lo) and gains
// cos(w·π/2), sin(w·π/2). Times 0.35 + 0.65 × load. r < 1 (an electric motor stopped): 0 (the positions still move).
// Then the end of engineSynth.ts's step 8 without the soft clip: fade in 960 samples, fade out 1440, peak 0.9.
// §45.56: with the drive's `load` the gain is 0.25 + 0.45 × load + 0.30 × throttle instead, and its `pops` are added
// (noise seed 0) after the mix and before the fades; without them every sample is the old one.

import { addPops, engineAmp, rpmAt, SR, throttleTrack, type DriveSound } from "./engineSynth.ts";
import type { VehicleEngine } from "./types.ts";

/** One steady loop of the owner's recording: the rpm it runs at and its 48 kHz mono samples. */
export interface EngineBandSamples {
  rpm: number;
  samples: Float32Array;
}

const FADE_IN = 960;
const FADE_OUT = 1440;
/** a band is never sped up or slowed down more than this */
export const STEP_MIN = 0.5;
export const STEP_MAX = 2.0;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** How far band `rpm` reads ahead for one output sample at rpm `r`. */
export function bandStep(r: number, rpm: number, pitch: number): number {
  const s = r / rpm;
  return (s < STEP_MIN ? STEP_MIN : s > STEP_MAX ? STEP_MAX : s) * pitch;
}

/** Each band's gain at rpm `r` (`rpms` sorted low to high): one band alone at the ends, else two neighbours. */
export function bandGains(rpms: readonly number[], r: number): number[] {
  const n = rpms.length;
  const g = new Array<number>(n).fill(0);
  if (n === 0) return g;
  if (r <= rpms[0]!) {
    g[0] = 1;
    return g;
  }
  if (r >= rpms[n - 1]!) {
    g[n - 1] = 1;
    return g;
  }
  let lo = 0;
  while (lo < n - 2 && r >= rpms[lo + 1]!) lo += 1;
  const a = rpms[lo]!;
  const b = rpms[lo + 1]!;
  const w = Math.log(r / a) / Math.log(b / a);
  g[lo] = Math.cos((w * Math.PI) / 2);
  g[lo + 1] = Math.sin((w * Math.PI) / 2);
  return g;
}

/** The bands' sound along `curve`: `round(seconds × SR)` samples, peak 0.9 (silent stays silent). */
export function renderBands(
  bands: readonly EngineBandSamples[],
  spec: Pick<VehicleEngine, "idleRpm" | "redlineRpm" | "pitch"> & DriveSound,
  curve: readonly (readonly [number, number])[],
  seconds: number,
): Float32Array {
  const n = Math.max(0, Math.round(seconds * SR));
  const x = new Float64Array(n);
  const sorted = bands.filter((b) => b.samples.length > 0 && b.rpm > 0).sort((a, b) => a.rpm - b.rpm);
  const m = sorted.length;
  if (m === 0 || n === 0) return new Float32Array(n);
  const rpms = sorted.map((b) => b.rpm);
  const pos = new Float64Array(m);
  const idle = spec.idleRpm;
  const span = Math.max(1, spec.redlineRpm - idle);
  const pitch = spec.pitch;
  const read = new Float64Array(m);
  const th = throttleTrack(spec.load, n);
  for (let i = 0; i < n; i += 1) {
    const r = rpmAt(curve, i / SR);
    for (let k = 0; k < m; k += 1) {
      const src = sorted[k]!.samples;
      const len = src.length;
      const p = pos[k]!;
      const j = Math.floor(p);
      const f = p - j;
      const a = src[j % len]!;
      const b = src[(j + 1) % len]!;
      read[k] = a + (b - a) * f;
      let q = p + bandStep(r, rpms[k]!, pitch);
      if (q >= len) q %= len;
      pos[k] = q;
    }
    if (r < 1) continue;
    const g = bandGains(rpms, r);
    let v = 0;
    for (let k = 0; k < m; k += 1) if (g[k]! !== 0) v += g[k]! * read[k]!;
    x[i] = v * engineAmp(clamp01((r - idle) / span), th ? th[i]! : null);
  }
  addPops(x, spec.pops, 0);
  for (let i = 0; i < n; i += 1) x[i] = x[i]! * Math.min(1, i / FADE_IN) * Math.min(1, (n - 1 - i) / FADE_OUT);
  let peak = 0;
  for (let i = 0; i < n; i += 1) {
    const v = Math.abs(x[i]!);
    if (v > peak) peak = v;
  }
  if (peak > 0) for (let i = 0; i < n; i += 1) x[i] = (x[i]! * 0.9) / peak;
  return Float32Array.from(x);
}
