// Lamo Stories engine: the engine synth (CONTRACTS §45.54). One built-in engine of engineSounds.ts (or the owner's
// own recording), at a vehicle's idle, redline and pitch, following an rpm curve, turned into 48 kHz mono samples.
// The agent's Python mixer (stories/agent/.../engine_sound.py) does exactly the same sums, so a video sounds like
// the play button; fixtures/engine-golden.json pins both (web/test/storiesEngineSounds.test.ts writes it).
// Deterministic: the noise is a counter hash of the sample number and the seed, never Math.random.

import { engineSound } from "./engineSounds.ts";
import type { VehicleEngine } from "./types.ts";

/** samples per second */
export const SR = 48000;

/** The owner's own engine recording: mono samples at 48 kHz and the rpm it was recorded at. */
export interface OwnEngineSamples {
  samples: Float32Array;
  recordedRpm: number;
}

const TAU = 2 * Math.PI;
/** a pulse whose ringing has died down this many decay times is skipped (exp(-16) ≈ 1e-7) */
const DEAD = 16;
const FADE_IN = Math.round(0.02 * SR);
const FADE_OUT = Math.round(0.03 * SR);
const CLIP = Math.tanh(1.5);

// The pulses' ringing is the hot loop (up to 16 pulses × 4 tones a sample), so it reads sin and exp from tables with
// linear steps between entries (error below 1e-6, far inside the golden's 2e-4; the Python mixer computes them
// exactly). Everything else uses Math.sin.
const SIN_N = 8192;
const SIN_K = SIN_N / TAU;
const SIN_T = Float64Array.from({ length: SIN_N + 1 }, (_, j) => Math.sin((TAU * j) / SIN_N));
const EXP_N = 8192;
const EXP_K = EXP_N / DEAD;
const EXP_T = Float64Array.from({ length: EXP_N + 2 }, (_, j) => Math.exp(-j / EXP_K));

/** sin(a) for 0 ≤ a < 2^31 / SIN_K (the ages of a cycle, never the crank angle). */
function sinT(a: number): number {
  const u = a * SIN_K;
  const j = Math.floor(u);
  const f = u - j;
  const m = j & (SIN_N - 1);
  const s0 = SIN_T[m]!;
  return s0 + (SIN_T[m + 1]! - s0) * f;
}

/** exp(-x) for x ≥ 0; 0 past DEAD. */
function expT(x: number): number {
  if (x >= DEAD) return 0;
  const u = x * EXP_K;
  const j = Math.floor(u);
  const e0 = EXP_T[j]!;
  return e0 + (EXP_T[j + 1]! - e0) * (u - j);
}

/** Counter hash noise in [-1, 1) for sample i (murmur3's finalizer). */
export function noiseAt(i: number, seed: number): number {
  let h = (Math.imul(i, 2654435761) + Math.imul(seed, 40503) + 0x9e3779b9) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 2147483648 - 1;
}

/** rpm at time t: held before the first point and after the last, smoothstep between points, never below 0. */
export function rpmAt(curve: readonly (readonly [number, number])[], t: number): number {
  const n = curve.length;
  if (n === 0) return 0;
  if (t <= curve[0]![0]) return Math.max(0, curve[0]![1]);
  if (t >= curve[n - 1]![0]) return Math.max(0, curve[n - 1]![1]);
  let k = 0;
  while (k < n - 2 && t >= curve[k + 1]![0]) k += 1;
  return Math.max(0, between(curve[k]!, curve[k + 1]!, t));
}

function between(a: readonly [number, number], b: readonly [number, number], t: number): number {
  const span = b[0] - a[0];
  if (span <= 0) return b[1];
  const u = (t - a[0]) / span;
  const s = u * u * (3 - 2 * u);
  return a[1] + (b[1] - a[1]) * s;
}

/** The rpm of every sample, walking the curve once. */
function rpmTrack(curve: readonly (readonly [number, number])[], n: number): Float64Array {
  const out = new Float64Array(n);
  const m = curve.length;
  if (m === 0) return out;
  let k = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / SR;
    let r: number;
    if (t <= curve[0]![0]) r = curve[0]![1];
    else if (t >= curve[m - 1]![0]) r = curve[m - 1]![1];
    else {
      while (k < m - 2 && t >= curve[k + 1]![0]) k += 1;
      r = between(curve[k]!, curve[k + 1]!, t);
    }
    out[i] = r > 0 ? r : 0;
  }
  return out;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The engine's sound: `round(seconds × SR)` samples, peak 0.9 (silent stays silent). `own` (the owner's recording)
 * plays instead of the built-in engine when given; without it `spec.sound` plays. */
export function renderEngine(spec: VehicleEngine, curve: readonly (readonly [number, number])[], seconds: number, seed: number, own?: OwnEngineSamples | null): Float32Array {
  const n = Math.max(0, Math.round(seconds * SR));
  const rpm = rpmTrack(curve, n);
  const idle = spec.idleRpm;
  const span = Math.max(1, spec.redlineRpm - idle);
  const pitch = spec.pitch;
  const x = new Float64Array(n);
  if (own && own.samples.length > 0) {
    playOwn(x, rpm, own, idle, span, pitch);
    finish(x, false);
  } else {
    synth(x, rpm, spec, idle, span, pitch, seed);
    finish(x, true);
  }
  return Float32Array.from(x);
}

function playOwn(x: Float64Array, rpm: Float64Array, own: OwnEngineSamples, idle: number, span: number, pitch: number): void {
  const src = own.samples;
  const len = src.length;
  const rec = Math.max(1, own.recordedRpm);
  let pos = 0;
  for (let i = 0; i < x.length; i += 1) {
    const r = rpm[i]!;
    const load = clamp01((r - idle) / span);
    const j = Math.floor(pos);
    const f = pos - j;
    const a = src[j % len]!;
    const b = src[(j + 1) % len]!;
    x[i] = (a + (b - a) * f) * (0.35 + 0.65 * load);
    pos += Math.max(0.05, r / rec) * pitch;
    if (pos >= len) pos %= len;
  }
}

function synth(x: Float64Array, rpm: Float64Array, spec: VehicleEngine, idle: number, span: number, pitch: number, seed: number): void {
  const E = engineSound(spec.sound);
  const fire = Float64Array.from(E.fire);
  const gains = Float64Array.from(E.gains);
  const pulses = fire.length;
  const cyc = E.cycleDeg;
  const nr = E.res.length;
  const resW = Float64Array.from(E.res, (r) => TAU * r.hz * pitch);
  const resDecay = Float64Array.from(E.res, (r) => r.decayMs / 1000);
  const resGain = Float64Array.from(E.res, (r) => r.gain);
  const body = Float64Array.from(pulses > 0 ? E.body : [], (b) => b * 0.5);
  const nb = body.length;
  const whineOrder = Float64Array.from(E.whine, (w) => (w.order * pitch) / 360);
  const whineGain = Float64Array.from(E.whine, (w) => w.gain);
  const nw = whineOrder.length;
  const noise = E.noise;
  const hiss = E.hiss;
  const clat = E.clatter;
  const clatW = clat ? TAU * clat.hz * pitch : 0;
  const clatGain = clat ? clat.gain : 0;
  const clatDecay = clat ? clat.decayMs / 1000 : 0;
  const electric = pulses === 0;
  const inv = new Float64Array(nr);
  const bodyStep = TAU / cyc * pulses;
  let theta = 0;
  for (let i = 0; i < x.length; i += 1) {
    const r = rpm[i]!;
    const rps = r / 60;
    const load = clamp01((r - idle) / span);
    const nz = noiseAt(i, seed);
    let v = 0;
    // 3. the pulses: each firing rings the exhaust's resonances, with a burst of combustion noise and diesel knock
    const degPerSec = rps * 360;
    if (pulses > 0 && degPerSec >= 1e-6) {
      const cycleS = cyc / degPerSec;
      const spacingS = cycleS / pulses;
      const cap = Math.min(0.9 * spacingS, cycleS / 5);
      const bend = 1 + 0.35 * load;
      let dMax = 0;
      for (let q = 0; q < nr; q += 1) {
        const d = Math.min(resDecay[q]!, cap);
        inv[q] = 1 / d;
        if (d > dMax) dMax = d;
      }
      const d0 = Math.min(0.004, cap);
      if (d0 > dMax) dMax = d0;
      const inv0 = 1 / d0;
      const dc = clat ? Math.min(clatDecay, cap) : 0;
      if (dc > dMax) dMax = dc;
      const invC = clat ? 1 / dc : 0;
      const dead = DEAD * dMax;
      const c = theta % cyc;
      const perDeg = 1 / degPerSec;
      for (let k = 0; k < pulses; k += 1) {
        let ageDeg = (c - fire[k]!) % cyc;
        if (ageDeg < 0) ageDeg += cyc;
        const age = ageDeg * perDeg;
        if (age > dead) continue;
        const g = gains[k]!;
        let p = 0;
        for (let q = 0; q < nr; q += 1) p += resGain[q]! * expT(age * inv[q]!) * sinT(resW[q]! * bend * age);
        p += noise * expT(age * inv0) * nz;
        if (clat) p += clatGain * expT(age * invC) * sinT(clatW * age);
        v += g * p;
      }
    }
    // 4. the body: the firing frequency's harmonics
    if (nb > 0) {
      const phi = theta * bodyStep;
      for (let h = 1; h <= nb; h += 1) v += body[h - 1]! * Math.sin(h * phi);
    }
    // 5. whine (gears, turbo, motor): a tone at order × crank revs, louder with load
    if (nw > 0) {
      const wl = 0.15 + 0.85 * load;
      for (let q = 0; q < nw; q += 1) v += whineGain[q]! * wl * Math.sin(TAU * theta * whineOrder[q]!);
    }
    // 6. hiss
    v += hiss * (0.3 + 0.7 * load) * nz;
    // 7. louder with revs; an electric motor is silent when stopped
    v *= 0.35 + 0.65 * load;
    if (electric) v *= Math.min(1, r / 500);
    x[i] = v;
    theta += (rps * 360) / SR;
  }
}

function peakOf(x: Float64Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i += 1) {
    const a = Math.abs(x[i]!);
    if (a > p) p = a;
  }
  return p;
}

/** 8. soft clip (built-in engines), 20 ms fade in, 30 ms fade out, peak 0.9. */
function finish(x: Float64Array, clip: boolean): void {
  const n = x.length;
  if (clip) {
    const p = peakOf(x);
    if (p > 0) for (let i = 0; i < n; i += 1) x[i] = Math.tanh((1.5 * x[i]!) / p) / CLIP;
  }
  for (let i = 0; i < n; i += 1) x[i] = x[i]! * Math.min(1, i / FADE_IN) * Math.min(1, (n - 1 - i) / FADE_OUT);
  const p = peakOf(x);
  if (p > 0) for (let i = 0; i < n; i += 1) x[i] = (x[i]! * 0.9) / p;
}
