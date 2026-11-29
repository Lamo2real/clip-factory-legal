// Clips Funded engine: the drive (CONTRACTS §45.56, owner request 2026-11-29). How a car drives in a scene (launch,
// accelerate, cruise, brake, coast, idle, burnout) runs through its gearbox (gear ratios, final drive, wheel size,
// shift point) into the engine's rpm, the throttle, the gear changes and the overrun pops, all a pure function of
// time, so the sound stays locked to the motion. The steps come from the scene's own `drive` (the writer may write
// it) or, left out, from the car's moves and the scene's words (deriveDrive). tracks.ts puts the result on every
// engine effect of the car (`rpm`, `load`, `pops`, `gears`); engineSynth.ts and engineBands.ts play it.

import { engineSound, gearboxFor, rpmWords, type EngineFamily, type Gearbox } from "./engineSounds.ts";
import { drives } from "./scene.ts";
import type { DriveDo, DriveStep, EngineEvent, Scene, SceneProp, StoryScript, VehicleEngine } from "./types.ts";

export { defaultShiftRpm, GEARBOX_DEFAULTS, GEARBOX_LIMITS, gearboxFor, type Gearbox } from "./engineSounds.ts";

/** the simulation's time step, seconds */
export const DRIVE_DT = 0.01;
/** the time between two points of an engine event's curves, seconds */
export const DRIVE_SAMPLE = 0.05;
/** the most points of an event's rpm and load */
export const DRIVE_POINTS = 2048;
/** the most pops of an event */
export const DRIVE_POPS = 64;
/** the most steps a scene's drive has per car */
export const DRIVE_STEPS = 8;
/** the fastest step, km/h */
export const DRIVE_KMH_MAX = 400;
export const DRIVE_DOS: readonly DriveDo[] = ["idle", "launch", "accelerate", "cruise", "brake", "coast", "burnout"];

/** km/h a launch heads for when the step gives none */
const LAUNCH_KMH = 100;
/** km/h an accelerate adds when the step gives none */
const ACCEL_KMH = 40;
/** km/h a car that is already moving at a scene's start (cruise, brake or coast first) goes at least */
const MOVING_KMH = 50;
const CRUISE_A = 1.5;
const BRAKE_A = 8;
const COAST_A = 0.8;
const SHIFT_S = 0.25;
const BLIP_S = 0.15;
const POP_AFTER = [0.04, 0.11, 0.21];

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One gear change of the simulation. */
export interface DriveShift {
  /** seconds from the scene's start */
  t: number;
  /** gears from 1 */
  from: number;
  to: number;
  /** the rpm just before the change */
  rpm: number;
  /** up: a full-throttle upshift at the shift point; short: an early upshift while cruising; down: a downshift (with
   * a blip); stop: back to 1st as the car stops */
  kind: "up" | "short" | "down" | "stop";
}

/** The simulation, one value per DRIVE_DT from t = 0. */
export interface DriveTrace {
  /** samples: t = k × DRIVE_DT */
  n: number;
  rpm: Float64Array;
  /** throttle 0..1 */
  th: Float64Array;
  /** gear index from 0 */
  gear: Int32Array;
  /** m/s */
  v: Float64Array;
  /** the step running at each sample (−1: none) */
  step: Int32Array;
  /** overrun pops, seconds from the start, sorted */
  pops: number[];
  shifts: DriveShift[];
  box: Gearbox;
}

/** The rpm at speed `v` (m/s) in gear index `g`. */
export function rpmFrom(box: Gearbox, v: number, g: number): number {
  return (v / box.tyreM) * 60 * box.ratios[g]! * box.finalDrive;
}

/** The speed (m/s) at rpm `rpm` in gear index `g`. */
export function speedAt(box: Gearbox, rpm: number, g: number): number {
  return (rpm * box.tyreM) / (60 * box.ratios[g]! * box.finalDrive);
}

/** Steps sorted by `at` (stable), only those with a known `do` and numbers. */
function cleanSteps(steps: readonly DriveStep[]): DriveStep[] {
  return steps
    .filter((s) => isObj(s) && DRIVE_DOS.includes(s.do) && isNum(s.at) && isNum(s.dur) && s.dur > 0)
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.at - b.s.at || a.i - b.i)
    .map((x) => x.s);
}

/** The gear a car already moving at `v` is in: the highest whose rpm is still above the downshift point. */
function gearFor(box: Gearbox, v: number, low: number): number {
  for (let g = box.ratios.length - 1; g >= 0; g -= 1) if (rpmFrom(box, v, g) >= low) return g;
  return 0;
}

/** Runs the drive for `seconds` from the scene's start (DRIVE_DT steps). Deterministic. */
export function simulateDrive(spec: VehicleEngine, stepsIn: readonly DriveStep[], seconds: number): DriveTrace {
  const box = gearboxFor(spec);
  const steps = cleanSteps(stepsIn);
  const n = Math.max(1, Math.round(Math.max(0, seconds) / DRIVE_DT) + 1);
  const idle = spec.idleRpm;
  const red = spec.redlineRpm;
  const last = box.ratios.length - 1;
  const electric = box.electric;
  const low = Math.max(idle * 1.6, 0.35 * red);
  const launchRpm = 0.7 * red;
  const out: DriveTrace = { n, rpm: new Float64Array(n), th: new Float64Array(n), gear: new Int32Array(n), v: new Float64Array(n), step: new Int32Array(n), pops: [], shifts: [], box };

  // a car whose scene starts with cruising, braking or coasting is already moving
  const first = steps[0];
  let v = 0;
  if (first && first.at <= DRIVE_SAMPLE + 1e-9) {
    if (first.do === "cruise") v = (first.toKmh ?? MOVING_KMH) / 3.6;
    else if (first.do === "brake" || first.do === "coast") v = Math.max(MOVING_KMH, (first.toKmh ?? 0) + 30) / 3.6;
  }
  let g = electric || v <= 0 ? 0 : gearFor(box, v, low);
  let shiftT = 0;
  let blipT = 0;
  let prevTh = 0;
  let cur = -2;
  let target = 0;
  let reached = false;
  let lastPop = -1;

  for (let k = 0; k < n; k += 1) {
    const t = k / 100;
    // the step running now: the last one started (a later one wins over an earlier one still running)
    let si = -1;
    for (let j = 0; j < steps.length; j += 1) {
      const s = steps[j]!;
      if (s.at <= t + 1e-9 && t < s.at + s.dur - 1e-9) si = j;
    }
    const step = si >= 0 ? steps[si]! : null;
    if (si !== cur) {
      cur = si;
      reached = false;
      const kmh = step?.toKmh;
      const now = v * 3.6;
      if (!step) target = now < 0.5 ? 0 : now;
      else if (step.do === "launch") target = kmh ?? LAUNCH_KMH;
      else if (step.do === "accelerate") target = kmh ?? now + ACCEL_KMH;
      else if (step.do === "cruise") target = kmh ?? now;
      else if (step.do === "brake" || step.do === "coast") target = Math.min(kmh ?? 0, now);
      else target = 0;
      target /= 3.6;
    }
    const mode: DriveDo | "hold" = step ? step.do : "hold";

    let a = 0;
    let th = 0;
    let rpmOver: number | null = null;
    let cruising = false;
    if ((mode === "launch" || mode === "accelerate") && !reached && v < target) {
      th = 1;
      a = box.aMax * Math.pow(box.ratios[g]! / box.ratios[0]!, 0.7);
      // a launch slips the clutch at the launch revs until the car catches up with them in 1st
      if (mode === "launch" && !electric && g === 0 && rpmFrom(box, v, 0) < launchRpm) {
        rpmOver = launchRpm;
        a = box.aMax;
      }
    } else if (mode === "launch" || mode === "accelerate") {
      reached = true;
      cruising = true;
    } else if (mode === "burnout") {
      th = 1;
      a = v < 1 ? 2 : 0;
      rpmOver = 0.85 * red;
    } else if (mode === "brake" || mode === "coast") {
      if (v > target + 1e-9) a = -(mode === "brake" ? BRAKE_A : COAST_A);
      else cruising = target > 0;
    } else if (mode === "idle") {
      if (v > 0) a = -BRAKE_A;
    } else {
      cruising = target > 0;
    }
    if (cruising) {
      const diff = target - v;
      th = diff < -1e-9 ? 0.15 : 0.3;
      a = Math.abs(diff) <= CRUISE_A * DRIVE_DT ? diff / DRIVE_DT : Math.sign(diff) * CRUISE_A;
    }

    // a gear change in progress: off the throttle while the clutch is in; a blip on the way down
    const wantTh = th;
    if (shiftT > 0) {
      th = 0;
      if (a > 0) a = 0;
      shiftT -= DRIVE_DT;
    } else if (blipT > 0) {
      th = 0.6;
      blipT -= DRIVE_DT;
    }
    if (!electric && shiftT <= 1e-9 && blipT <= 1e-9 && mode !== "burnout") {
      const r = rpmFrom(box, v, g);
      if (wantTh >= 0.5 && g < last && r >= box.shiftRpm) {
        out.shifts.push({ t: round3(t), from: g + 1, to: g + 2, rpm: Math.round(Math.min(red, r)), kind: "up" });
        g += 1;
        shiftT = SHIFT_S;
        th = 0;
        if (a > 0) a = 0;
      } else if (wantTh < 0.5 && g > 0 && r < low && v > 0.05 && rpmFrom(box, v, g - 1) <= box.shiftRpm) {
        // only into a gear that keeps the revs under the shift point (widely spaced gears would jump to the redline,
        // and its cap would cut the speed at once)
        out.shifts.push({ t: round3(t), from: g + 1, to: g, rpm: Math.round(Math.max(idle, r)), kind: "down" });
        g -= 1;
        blipT = BLIP_S;
        th = 0.6;
      } else if (cruising && wantTh < 0.5 && g < last && r > 0.55 * red && rpmFrom(box, v, g + 1) >= low * 1.15) {
        // short-shifting while cruising: nobody cruises near the redline
        out.shifts.push({ t: round3(t), from: g + 1, to: g + 2, rpm: Math.round(r), kind: "short" });
        g += 1;
        shiftT = SHIFT_S;
        th = 0;
      }
    }

    if (k > 0) {
      v = Math.max(0, v + a * DRIVE_DT);
      if (mode === "burnout") v = Math.min(v, 2);
      // the redline is a hard cap: in a gear the car goes no faster than the redline lets it
      v = Math.min(v, speedAt(box, red, electric ? 0 : g));
    }
    if (v <= 1e-6 && mode !== "burnout") {
      v = 0;
      if (g !== 0 && !electric) {
        out.shifts.push({ t: round3(t), from: g + 1, to: 1, rpm: Math.round(idle), kind: "stop" });
        g = 0;
      }
    }
    let rpm = rpmOver ?? (electric ? rpmFrom(box, v, 0) : Math.max(idle, rpmFrom(box, v, g)));
    rpm = Math.min(red, rpm);

    // overrun pops: the throttle snaps shut at high revs
    if (!electric && prevTh >= 0.6 && th <= 0.1 && rpm >= 0.5 * red && t > lastPop) {
      for (const d of POP_AFTER) out.pops.push(round3(t + d));
      lastPop = t + POP_AFTER[POP_AFTER.length - 1]!;
    }
    prevTh = th;
    out.rpm[k] = rpm;
    out.th[k] = th;
    out.gear[k] = g;
    out.v[k] = v;
    out.step[k] = si;
  }
  out.pops = out.pops.filter((p) => p < seconds);
  return out;
}

/** The curves of one engine event that starts `at` seconds into the scene and lasts `len`: rpm and load every
 * DRIVE_SAMPLE (≤ DRIVE_POINTS, the last at `len`), the gear changes and the pops in it. */
export function eventCurves(trace: DriveTrace, at: number, len: number): Pick<EngineEvent, "rpm" | "load" | "pops" | "gears"> {
  const L = round3(Math.max(0, len));
  const idx = (t: number) => Math.min(trace.n - 1, Math.max(0, Math.round((at + t) / DRIVE_DT)));
  let step = DRIVE_SAMPLE;
  if (L / step > DRIVE_POINTS - 1) step = Math.ceil((L / (DRIVE_POINTS - 1)) * 100) / 100;
  const times: number[] = [];
  for (let j = 0; ; j += 1) {
    const t = round3(j * step);
    if (t >= L - 1e-9) break;
    times.push(t);
  }
  times.push(L);
  const rpm: [number, number][] = times.map((t) => [t, Math.round(trace.rpm[idx(t)]!)]);
  const load: [number, number][] = times.map((t) => [t, round3(trace.th[idx(t)]!)]);
  const gears: [number, number][] = [];
  const k0 = idx(0);
  const k1 = idx(L);
  for (let k = k0; k <= k1; k += 1) {
    const gr = trace.gear[k]! + 1;
    if (!gears.length || gears[gears.length - 1]![1] !== gr) gears.push([round3(Math.max(0, k * DRIVE_DT - at)), gr]);
  }
  const pops = trace.pops.filter((p) => p >= at - 1e-9 && p < at + L).map((p) => round3(Math.max(0, p - at))).slice(0, DRIVE_POPS);
  return { rpm, load, pops, gears };
}

// ---- where the steps come from -------------------------------------------------------------------------------

const FAST = /floor|launch|race|speed|zoom|rocket|accelerat|fast/;
const BRAKE = /brake|stop|halt|crash|skid|slam/;
const CRUISE = /cruis|drive|through|along|calm/;

/** The words of a scene the drive listens to (title, note, caption), lower case. */
function sceneWords(scene: Scene): string {
  return [scene.title, scene.note, scene.caption].filter((w): w is string => typeof w === "string").join(" ").toLowerCase();
}

const kmh1 = (v: number) => Math.round(v * 10) / 10;

/** The drive of car prop `prop` worked out from its moves and the scene's words, when the scene has no `drive` for it:
 * each move's speed from how far it goes on screen, the words deciding launch, accelerate, cruise and brake, and idle
 * (or cruising at 50 km/h, in a driving scene) between moves. */
export function deriveDrive(scene: Scene, prop: SceneProp, family: EngineFamily = "car"): DriveStep[] {
  const D = scene.durationSec;
  const words = sceneWords(scene);
  const fast = FAST.test(words);
  const brakes = BRAKE.test(words);
  const calm = CRUISE.test(words);
  const moves = scene.beats.filter((b) => b.who === prop.propId && b.to && isNum(b.to.x) && isNum(b.to.y) && b.dur > 0).sort((a, b) => a.at - b.at);
  // a driving scene even without this car's moves (someone drives: sits in a car, steers, brakes): the car rolls on
  const driving = drives({ ...scene, beats: scene.beats.filter((b) => !moves.includes(b)) });
  if (!moves.length) return [driving ? { at: 0, dur: D, do: "cruise", toKmh: MOVING_KMH } : { at: 0, dur: D, do: "idle" }];
  const steps: DriveStep[] = [];
  const push = (s: DriveStep) => {
    const at = round3(Math.max(0, s.at));
    const end = Math.min(D, s.at + s.dur);
    if (end - at > 0.005) steps.push({ ...s, at, dur: round3(end - at) });
  };
  let x = prop.x;
  let y = prop.y;
  let t = 0;
  let stopped = !driving;
  let coastNext = false;
  const gap = (until: number) => {
    if (until - t <= 0.005) return;
    if (driving) push({ at: t, dur: until - t, do: "cruise", toKmh: MOVING_KMH });
    else if (coastNext) {
      const c = Math.min(0.6, until - t);
      push({ at: t, dur: c, do: "coast" });
      push({ at: t + c, dur: until - t - c, do: "idle" });
    } else push({ at: t, dur: until - t, do: "idle" });
    coastNext = false;
    stopped = !driving;
  };
  moves.forEach((m, i) => {
    const at = Math.max(t, m.at);
    gap(at);
    const dur = Math.max(0.05, m.at + m.dur - at);
    const dist = Math.hypot(m.to!.x - x, m.to!.y - y);
    x = m.to!.x;
    y = m.to!.y;
    const speed = Math.min(220, Math.max(15, 25 + 140 * (dist / m.dur)));
    // in a driving scene the car already cruises at 50 km/h: a move there speeds it up (to at least 70 km/h)
    const toKmh = kmh1(Math.max(driving ? MOVING_KMH + 20 : 0, family === "truck" ? speed * 0.75 : speed));
    const brakeHere = brakes && i === moves.length - 1;
    const goEnd = brakeHere && dur >= 1.2 ? at + 0.65 * dur : at + dur;
    if (fast || m.do === "speed_up") push({ at, dur: goEnd - at, do: stopped ? "launch" : "accelerate", toKmh });
    else if (calm) push({ at, dur: goEnd - at, do: "cruise", toKmh });
    else {
      const split = Math.min(goEnd, at + 0.4 * dur);
      push({ at, dur: split - at, do: "accelerate", toKmh });
      push({ at: split, dur: goEnd - split, do: "cruise", toKmh });
    }
    if (brakeHere) {
      const b = dur >= 1.2 ? goEnd : at + dur;
      push({ at: b, dur: dur >= 1.2 ? at + dur - b : 0.8, do: "brake", toKmh: 0 });
      t = Math.min(D, b + (dur >= 1.2 ? at + dur - b : 0.8));
      stopped = true;
      coastNext = false;
    } else {
      t = Math.min(D, at + dur);
      stopped = false;
      coastNext = true;
    }
  });
  gap(D);
  return steps;
}

/** The family of the car's engine. */
const familyOf = (spec: VehicleEngine): EngineFamily => engineSound(spec.sound).family;

/** The steps of car prop `prop` in `scene`: the scene's own drive for its cast car, else deriveDrive. */
export function driveSteps(scene: Scene, prop: SceneProp, spec: VehicleEngine): DriveStep[] {
  const own = prop.castId ? scene.drive?.[prop.castId] : undefined;
  if (Array.isArray(own) && own.length) return cleanSteps(own);
  return deriveDrive(scene, prop, familyOf(spec));
}

/** The engine curves of an engine effect of car `prop` that starts `at` seconds into the scene and lasts `len`. */
export function driveEvent(scene: Scene, prop: SceneProp, spec: VehicleEngine, at: number, len: number): Pick<EngineEvent, "rpm" | "load" | "pops" | "gears"> {
  const trace = simulateDrive(spec, driveSteps(scene, prop, spec), Math.max(scene.durationSec, at + len));
  return eventCurves(trace, at, len);
}

// ---- the drive in words (Review) -----------------------------------------------------------------------------

const ORD = (g: number) => `${g}${g % 100 >= 11 && g % 100 <= 13 ? "th" : g % 10 === 1 ? "st" : g % 10 === 2 ? "nd" : g % 10 === 3 ? "rd" : "th"}`;
const num = (v: number) => rpmWords(v).replace(/ RPM$/, "");
const near100 = (v: number) => Math.round(v / 100) * 100;

/** One car's drive as words: "Launch, 1st → 2nd at 9,300, 2nd → 3rd at 9,300, cruise 5,400 RPM, brake to a stop". */
export function traceWords(trace: DriveTrace, steps: readonly DriveStep[], max = 140): string {
  const clean = cleanSteps(steps);
  const items: { t: number; w: string }[] = [];
  const seen = new Set<number>();
  for (let k = 0; k < trace.n; k += 1) {
    const si = trace.step[k]!;
    if (si < 0 || seen.has(si)) continue;
    seen.add(si);
    const s = clean[si]!;
    const t = k * DRIVE_DT;
    let w: string;
    if (s.do === "launch") w = "launch";
    else if (s.do === "accelerate") w = "speed up";
    else if (s.do === "cruise") {
      const mid = Math.min(trace.n - 1, Math.round((s.at + s.dur / 2) / DRIVE_DT));
      w = `cruise ${num(near100(trace.rpm[mid]!))} RPM`;
    } else if (s.do === "brake") w = (s.toKmh ?? 0) > 0 ? `brake to ${Math.round(s.toKmh!)} km/h` : "brake to a stop";
    else if (s.do === "coast") w = "coast";
    else if (s.do === "burnout") w = "burnout";
    else w = "idle";
    items.push({ t, w });
  }
  for (const sh of trace.shifts) if (sh.kind === "up") items.push({ t: sh.t + 1e-4, w: `${ORD(sh.from)} → ${ORD(sh.to)} at ${num(near100(sh.rpm))}` });
  items.sort((a, b) => a.t - b.t);
  const words: string[] = [];
  for (const it of items) if (words[words.length - 1] !== it.w) words.push(it.w);
  // a lone idle at the start or the end of a drive that does something says nothing
  while (words.length > 1 && words[0] === "idle") words.shift();
  while (words.length > 1 && words[words.length - 1] === "idle") words.pop();
  let line = words.join(", ");
  if (line.length > max) {
    const cut = words.slice();
    while (cut.length > 1 && `${cut.join(", ")}, …`.length > max) cut.splice(cut.length - 2, 1);
    line = `${cut.join(", ")}, …`;
    if (line.length > max) line = line.slice(0, max - 1) + "…";
  }
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** Review's "Engine: …" words for scene `sceneIndex`: one line per car with an engine (its name first when the scene
 * has more than one), each at most 140 characters. Empty when no car of the scene has an engine. */
export function drivePlanWords(script: StoryScript, sceneIndex: number): string[] {
  const scene = script.scenes[sceneIndex];
  if (!scene) return [];
  const cars = scene.props
    .filter((p) => p.castId && script.cars?.[p.castId]?.voice?.engine)
    .filter((p, i, all) => all.findIndex((q) => q.castId === p.castId) === i);
  return cars.map((p) => {
    const car = script.cars![p.castId!]!;
    const spec = car.voice.engine!;
    const steps = driveSteps(scene, p, spec);
    const trace = simulateDrive(spec, steps, scene.durationSec);
    if (cars.length < 2) return traceWords(trace, steps);
    const name = (car.name || p.castId!).slice(0, 30);
    return `${name}: ${traceWords(trace, steps, Math.max(20, 138 - name.length))}`;
  });
}

// ---- Hear a launch -------------------------------------------------------------------------------------------

/** "Hear a launch" (the vehicle editor) and the agent's sample: idle, launch, three upshifts (fewer when the gearbox
 * has fewer gears; an electric car just pulls), brake to a stop, idle. The curves start at 0 and end at `seconds`. */
export function launchDemo(spec: VehicleEngine): { rpm: [number, number][]; load: [number, number][]; pops: number[]; gears: [number, number][]; seconds: number } {
  const box = gearboxFor(spec);
  const ups = Math.min(3, box.ratios.length - 1);
  const pre = 0.6;
  // a little past the shift point of the gear that makes the third upshift (and short of the redline in top gear)
  let v = box.electric || ups === 0 ? speedAt(box, 0.6 * spec.redlineRpm, 0) : speedAt(box, box.shiftRpm, ups - 1) * 1.1;
  v = Math.min(v, speedAt(box, 0.95 * spec.redlineRpm, box.electric ? 0 : ups));
  const toKmh = Math.min(DRIVE_KMH_MAX, v * 3.6);
  const first = simulateDrive(spec, [{ at: 0, dur: pre, do: "idle" }, { at: pre, dur: 60, do: "launch", toKmh }], pre + 60);
  let k = Math.round(pre / DRIVE_DT);
  while (k < first.n - 1 && first.v[k]! < toKmh / 3.6 - 1e-6) k += 1;
  const brakeAt = round3(k * DRIVE_DT);
  const stopIn = Math.ceil(((toKmh / 3.6 / BRAKE_A) + 0.1) * 100) / 100;
  const seconds = round3(brakeAt + stopIn + 0.8);
  const steps: DriveStep[] = [
    { at: 0, dur: pre, do: "idle" },
    { at: pre, dur: round3(brakeAt - pre), do: "launch", toKmh },
    { at: brakeAt, dur: stopIn, do: "brake", toKmh: 0 },
    { at: round3(brakeAt + stopIn), dur: 0.8, do: "idle" },
  ];
  const c = eventCurves(simulateDrive(spec, steps, seconds), 0, seconds);
  return { rpm: c.rpm, load: c.load!, pops: c.pops!, gears: c.gears!, seconds };
}

// ---- a scene's drive in a script (script.ts) -----------------------------------------------------------------

/** The problems with a scene's `drive` the writer must fix (what normalizeDrive can fix is not one). */
export function checkDrive(drive: unknown, where: string, err: (m: string) => void): void {
  if (!isObj(drive)) {
    err(`${where}: drive must be an object { castId: [steps] } (or left out).`);
    return;
  }
  for (const [id, steps] of Object.entries(drive)) {
    const dw = `${where} drive ${id.slice(0, 40)}`;
    if (!Array.isArray(steps)) {
      err(`${dw}: must be a list of up to ${DRIVE_STEPS} steps { at, dur, do, toKmh? }.`);
      continue;
    }
    steps.forEach((s, j) => {
      const sw = `${dw} step ${j + 1}`;
      if (!isObj(s)) return err(`${sw}: must be an object { at, dur, do, toKmh? }.`);
      const extra = Object.keys(s).find((k) => k !== "at" && k !== "dur" && k !== "do" && k !== "toKmh");
      if (extra !== undefined) err(`${sw}: has a part it does not know: "${extra.slice(0, 40)}" (the drive never gives an RPM).`);
      if (!DRIVE_DOS.includes(s.do as DriveDo)) err(`${sw}: do must be one of ${DRIVE_DOS.join(", ")}.`);
      if (!isNum(s.at) || s.at < 0) err(`${sw}: at must be seconds from the scene's start (0 or more).`);
      if (!isNum(s.dur) || s.dur <= 0) err(`${sw}: dur must be a number of seconds above 0.`);
      if (s.toKmh !== undefined && !isNum(s.toKmh)) err(`${sw}: toKmh must be a number (km/h, 0 to ${DRIVE_KMH_MAX}).`);
    });
  }
}

/** A scene's drive cleaned up: only cast cars of the scene, steps sorted, inside the scene, at most 8, toKmh 0..400.
 * Undefined when nothing is left. Idempotent. */
export function normalizeDrive(scene: Pick<Scene, "durationSec" | "props" | "drive">): Record<string, DriveStep[]> | undefined {
  const drive = scene.drive;
  if (!isObj(drive)) return undefined;
  const D = scene.durationSec;
  const cars = new Set(scene.props.filter((p) => p.castId).map((p) => p.castId!));
  const out: Record<string, DriveStep[]> = {};
  for (const [id, raw] of Object.entries(drive)) {
    if (!cars.has(id) || !Array.isArray(raw)) continue;
    const steps: DriveStep[] = [];
    for (const s of cleanSteps(raw)) {
      const at = round3(Math.max(0, s.at));
      // a step that starts in the scene's last 50 ms has no room: it goes (not squeezed into a 50 ms burst)
      if (at >= D - 0.05 - 1e-9) continue;
      const dur = round3(Math.min(s.dur, D - at));
      if (dur < 0.05 - 1e-9) continue;
      const step: DriveStep = { at, dur, do: s.do };
      if (isNum(s.toKmh)) step.toKmh = Math.round(Math.min(DRIVE_KMH_MAX, Math.max(0, s.toKmh)) * 10) / 10;
      steps.push(step);
      if (steps.length >= DRIVE_STEPS) break;
    }
    if (steps.length) out[id] = steps;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A scene's drive scaled with it (fitDuration): every step's at and dur × k, then cleaned for the new length. */
export function scaleDrive(scene: Pick<Scene, "durationSec" | "props" | "drive">, k: number): Record<string, DriveStep[]> | undefined {
  if (!isObj(scene.drive)) return undefined;
  const scaled: Record<string, DriveStep[]> = {};
  for (const [id, steps] of Object.entries(scene.drive)) {
    if (Array.isArray(steps)) scaled[id] = steps.map((s) => ({ ...s, at: round3(s.at * k), dur: round3(s.dur * k) }));
  }
  return normalizeDrive({ ...scene, drive: scaled });
}
