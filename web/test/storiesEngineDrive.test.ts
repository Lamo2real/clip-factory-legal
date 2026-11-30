// The drive (CONTRACTS §45.56, owner request 2026-11-29): how fast a car goes and how hard it accelerates, through
// its gearbox, decides its engine's RPM, throttle, gears and overrun pops; the sound follows the throttle. The golden
// (fixtures/engine-drive-golden.json) is shared with the agent's Python mixer (tests/test_engine_drive.py, 2e-4).
// STORIES_GOLDENS=write npx vitest run test/storiesEngineDrive.test.ts writes it again.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveDrive, drivePlanWords, driveSteps, eventCurves, launchDemo, rpmFrom, simulateDrive, speedAt } from "../src/stories/engine/drive.ts";
import { fitDuration, normalizeScript, validateScript } from "../src/stories/engine/engine.ts";
import { renderBands, type EngineBandSamples } from "../src/stories/engine/engineBands.ts";
import { checkEngine, defaultShiftRpm, gearboxFor } from "../src/stories/engine/engineSounds.ts";
import { renderEngine, SR } from "../src/stories/engine/engineSynth.ts";
import type { DriveStep, Scene, SceneProp, StoryScript, VehicleEngine } from "../src/stories/engine/types.ts";

const ENGINE = join(import.meta.dirname, "../src/stories/engine");
const GOLDEN = join(ENGINE, "fixtures", "engine-drive-golden.json");
const WRITE = process.env.STORIES_GOLDENS === "write";
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const GT3: VehicleEngine = { sound: "flat6", idleRpm: 950, redlineRpm: 10000, pitch: 1.1 };
const TESLA: VehicleEngine = { sound: "electric", idleRpm: 0, redlineRpm: 18000, pitch: 1 };

describe("the gearbox", () => {
  it("has the usual one per family and redline", () => {
    expect(gearboxFor(GT3)).toEqual({ ratios: [3.9, 2.6, 1.9, 1.5, 1.2, 1.0, 0.85], finalDrive: 3.9, tyreM: 2.05, shiftRpm: 9700, aMax: 8, electric: false });
    expect(gearboxFor({ sound: "i4", idleRpm: 800, redlineRpm: 7000, pitch: 1 }).ratios).toEqual([3.6, 2.2, 1.5, 1.15, 0.92, 0.75]);
    expect(gearboxFor({ sound: "diesel", idleRpm: 650, redlineRpm: 3500, pitch: 1 })).toMatchObject({ finalDrive: 3.9, tyreM: 2.4, aMax: 3, shiftRpm: 3400 });
    expect(gearboxFor({ sound: "vtwin", idleRpm: 900, redlineRpm: 5500, pitch: 1 })).toMatchObject({ finalDrive: 6, aMax: 7 });
    expect(gearboxFor(TESLA)).toMatchObject({ ratios: [9], finalDrive: 1, electric: true });
    // never below idle + 1,000
    expect(defaultShiftRpm({ idleRpm: 2000, redlineRpm: 3100 })).toBe(3000);
  });

  it("uses the car's own good parts", () => {
    const g = gearboxFor({ ...GT3, gearbox: { ratios: [3, 2, 1], shiftRpm: 8000, tyreM: 9 } });
    expect(g.ratios).toEqual([3, 2, 1]);
    expect(g.shiftRpm).toBe(8000);
    expect(g.tyreM).toBe(2.05);
  });

  it("checkEngine checks the gearbox in one plain sentence", () => {
    expect(checkEngine({ ...GT3, gearbox: {} })).toBeNull();
    expect(checkEngine({ ...GT3, gearbox: { ratios: [3.6, 2.2, 1.5], finalDrive: 3.7, tyreM: 2, shiftRpm: 9000 } })).toBeNull();
    expect(checkEngine({ ...GT3, gearbox: { ratios: [2, 2.5] } })).toBe("Gear ratios must be 1 to 10 numbers from 0.3 to 6, each smaller than the one before.");
    expect(checkEngine({ ...GT3, gearbox: { ratios: [] } })).toMatch(/^Gear ratios/);
    expect(checkEngine({ ...GT3, gearbox: { finalDrive: 13 } })).toBe("Final drive must be a number from 1 to 12.");
    expect(checkEngine({ ...GT3, gearbox: { tyreM: 1 } })).toBe("Wheel size must be a number from 1.2 to 3 m.");
    expect(checkEngine({ ...GT3, gearbox: { shiftRpm: 10100 } })).toBe("Shift at must be a whole number from 1,000 RPM to the redline (10,000 RPM).");
    expect(checkEngine({ ...GT3, gearbox: { turbo: 1 } })).toBe('The gearbox has a part it does not know: "turbo".');
  });
});

describe("the physics", () => {
  const launch: DriveStep[] = [{ at: 0, dur: 0.5, do: "idle" }, { at: 0.5, dur: 12, do: "launch", toKmh: 200 }, { at: 12.5, dur: 7, do: "brake" }];
  const tr = simulateDrive(GT3, launch, 20);
  const box = gearboxFor(GT3);

  it("idles at a standstill and holds the launch revs while the clutch slips", () => {
    for (let k = 0; k < 50; k += 1) expect(tr.rpm[k]).toBe(950);
    expect(tr.rpm[60]).toBe(7000);
    expect(tr.th[60]).toBe(1);
    expect(tr.rpm[tr.n - 1]).toBe(950);
    expect(tr.v[tr.n - 1]).toBe(0);
    expect(tr.gear[tr.n - 1]).toBe(0);
  });

  it("drops the revs on each upshift to the next gear's, and never passes the redline", () => {
    const ups = tr.shifts.filter((s) => s.kind === "up");
    expect(ups.length).toBeGreaterThanOrEqual(3);
    for (const s of ups) {
      const k = Math.round(s.t / 0.01);
      const g = s.from - 1;
      expect(tr.rpm[k]!).toBeLessThan(box.shiftRpm * (box.ratios[g + 1]! / box.ratios[g]!) + 50);
      expect(s.rpm).toBeGreaterThanOrEqual(box.shiftRpm);
    }
    expect(Math.max(...tr.rpm)).toBeLessThanOrEqual(GT3.redlineRpm);
    // the drop is right for this car: 1st → 2nd at 9,700 lands near 6,470
    expect(tr.rpm[Math.round(ups[0]!.t / 0.01)]!).toBeCloseTo(9700 * (2.6 / 3.9), -2);
    // downshifts on the way down, with a blip
    expect(tr.shifts.some((s) => s.kind === "down")).toBe(true);
    // pops when the throttle snaps shut at high revs
    expect(tr.pops.length).toBeGreaterThan(0);
  });

  it("the redline is a hard cap in top gear too", () => {
    const t = simulateDrive({ ...GT3, gearbox: { ratios: [3.9] } }, [{ at: 0, dur: 10, do: "accelerate", toKmh: 400 }], 10);
    expect(Math.max(...t.rpm)).toBe(10000);
    expect(t.v[t.n - 1]).toBeCloseTo(speedAt(gearboxFor({ ...GT3, gearbox: { ratios: [3.9] } }), 10000, 0), 6);
  });

  it("braking with widely spaced gears never jumps to the redline: speed drops no faster than the brakes", () => {
    const wide: VehicleEngine = { ...GT3, gearbox: { ratios: [3.5, 0.4] } };
    const wbox = gearboxFor(wide);
    const t = simulateDrive(wide, [{ at: 0, dur: 14, do: "launch", toKmh: 250 }, { at: 14, dur: 12, do: "brake" }], 26);
    expect(t.shifts.some((s) => s.kind === "up")).toBe(true);
    expect(t.v[1400]!).toBeGreaterThan(speedAt(wbox, wbox.shiftRpm, 0));
    for (let k = 1; k < t.n; k += 1) expect(t.v[k - 1]! - t.v[k]!).toBeLessThanOrEqual(8 * 0.01 + 1e-9);
    for (const s of t.shifts.filter((x) => x.kind === "down")) expect(rpmFrom(wbox, t.v[Math.round(s.t / 0.01)]!, s.to - 1)).toBeLessThanOrEqual(wbox.shiftRpm + 1e-6);
    expect(t.v[t.n - 1]).toBe(0);
  });

  it("an electric car has one gear, no idle, no pops", () => {
    const t = simulateDrive(TESLA, [{ at: 0, dur: 6, do: "launch", toKmh: 150 }, { at: 6, dur: 7, do: "brake" }], 13);
    expect(t.rpm[0]).toBe(0);
    expect(new Set(t.gear)).toEqual(new Set([0]));
    expect(t.pops).toEqual([]);
    expect(t.rpm[t.n - 1]).toBe(0);
    expect(t.rpm[300]).toBeCloseTo(rpmFrom(gearboxFor(TESLA), t.v[300]!, 0), 6);
  });

  it("a burnout screams at 85 % of the redline, barely moving", () => {
    const t = simulateDrive(GT3, [{ at: 0, dur: 3, do: "burnout" }], 3);
    expect(t.rpm[100]).toBe(8500);
    expect(t.th[100]).toBe(1);
    expect(Math.max(...t.v)).toBeLessThanOrEqual(2);
  });

  it("an event's curves: every 0.05 s, the throttle at the same times, gear changes and pops", () => {
    const c = eventCurves(tr, 1, 10);
    expect(c.rpm[0]![0]).toBe(0);
    expect(c.rpm[1]![0]).toBe(0.05);
    expect(c.rpm[c.rpm.length - 1]![0]).toBe(10);
    expect(c.load!.map(([t]) => t)).toEqual(c.rpm.map(([t]) => t));
    expect(c.gears![0]).toEqual([0, 1]);
    expect(c.gears!.map(([, g]) => g).slice(0, 4)).toEqual([1, 2, 3, 4]);
    for (const p of c.pops!) expect(p >= 0 && p < 10).toBe(true);
  });

  it("is deterministic", () => {
    expect(simulateDrive(GT3, launch, 20).rpm).toEqual(tr.rpm);
  });
});

describe("launchDemo (Hear a launch)", () => {
  it("launches, makes three upshifts and brakes to a stop", () => {
    const d = launchDemo(GT3);
    expect(d.rpm[0]).toEqual([0, 950]);
    expect(d.rpm[d.rpm.length - 1]).toEqual([d.seconds, 950]);
    expect(d.load).toHaveLength(d.rpm.length);
    expect(d.gears.map(([, g]) => g).slice(0, 4)).toEqual([1, 2, 3, 4]);
    expect(Math.max(...d.gears.map(([, g]) => g))).toBe(4);
    expect(d.pops.length).toBeGreaterThan(0);
    expect(d.seconds).toBeGreaterThan(8);
    expect(d.seconds).toBeLessThan(25);
    const e = launchDemo(TESLA);
    expect(e.gears).toEqual([[0, 1]]);
    expect(e.pops).toEqual([]);
  });
});

// ---- where the steps come from -------------------------------------------------------------------------------

function scene(over: Partial<Scene>): Scene {
  return { sceneId: "s1", title: "A road", durationSec: 8, set: "road_day", view: "side", camera: "wide", actors: [], props: [{ propId: "car1", kind: "car", x: 0.1, y: 0.7, scale: 1, rot: 0, castId: "c3" }], beats: [], sfx: [], caption: null, note: null, ...over } as Scene;
}
const PROP = (sc: Scene): SceneProp => sc.props[0]!;

describe("deriveDrive", () => {
  it("a car that stands still idles; a driving scene with no moves cruises at 50 km/h", () => {
    const sc = scene({});
    expect(deriveDrive(sc, PROP(sc))).toEqual([{ at: 0, dur: 8, do: "idle" }]);
    const drv = scene({ actors: [{ castId: "p1", x: 0.1, y: 0.7, facing: "right", inCar: "car1" }] });
    expect(deriveDrive(drv, PROP(drv))).toEqual([{ at: 0, dur: 8, do: "cruise", toKmh: 50 }]);
  });

  it("speed from the motion; no words: accelerate for 40 %, then cruise; a coast after", () => {
    const sc = scene({ beats: [{ at: 1, dur: 4, who: "car1", do: "move", to: { x: 0.9, y: 0.7 } }] });
    // 0.8 frame / 4 s = 0.2 → 25 + 28 = 53 km/h
    expect(deriveDrive(sc, PROP(sc))).toEqual([
      { at: 0, dur: 1, do: "idle" },
      { at: 1, dur: 1.6, do: "accelerate", toKmh: 53 },
      { at: 2.6, dur: 2.4, do: "cruise", toKmh: 53 },
      { at: 5, dur: 0.6, do: "coast" },
      { at: 5.6, dur: 2.4, do: "idle" },
    ]);
    // a truck goes three quarters as fast
    expect(deriveDrive(sc, PROP(sc), "truck")[1]!.toKmh).toBe(39.8);
  });

  it("the words: floors it launches, slams the brakes brakes over the last 35 %", () => {
    const sc = scene({ title: "Zip floors it", note: "then slams the brakes", beats: [{ at: 0, dur: 4, who: "car1", do: "move", to: { x: 0.9, y: 0.7 } }] });
    expect(deriveDrive(sc, PROP(sc))).toEqual([
      { at: 0, dur: 2.6, do: "launch", toKmh: 53 },
      { at: 2.6, dur: 1.4, do: "brake", toKmh: 0 },
      { at: 4, dur: 4, do: "idle" },
    ]);
    const calm = scene({ caption: "Cruising along", beats: [{ at: 0, dur: 4, who: "car1", do: "move", to: { x: 0.9, y: 0.7 } }] });
    expect(deriveDrive(calm, PROP(calm))[0]).toEqual({ at: 0, dur: 4, do: "cruise", toKmh: 53 });
  });

  it("the scene's own drive wins", () => {
    const own: DriveStep[] = [{ at: 0, dur: 8, do: "burnout" }];
    const sc = scene({ drive: { c3: own } });
    expect(driveSteps(sc, PROP(sc), GT3)).toEqual(own);
  });
});

describe("drivePlanWords", () => {
  const script = (sc: Scene, two = false) =>
    ({ scenes: [sc], cars: { c3: { name: "Zip", voice: { engine: GT3 } }, ...(two ? { c4: { name: "Bolt", voice: { engine: TESLA } } } : {}) } }) as unknown as StoryScript;

  it("says the launch, the shifts, the cruise and the stop", () => {
    const sc = scene({ durationSec: 15, drive: { c3: [{ at: 0, dur: 8, do: "launch", toKmh: 160 }, { at: 8, dur: 3, do: "cruise" }, { at: 11, dur: 4, do: "brake" }] } });
    const [line] = drivePlanWords(script(sc), 0);
    // shifting at 9,700, 160 km/h comes in 3rd
    expect(line).toMatch(/^Launch, 1st → 2nd at 9,700, 2nd → 3rd at 9,700, cruise [\d,]+ RPM, brake to a stop$/);
    expect(line!.length).toBeLessThanOrEqual(140);
  });

  it("one line per car, its name first when there are two; none without an engine", () => {
    const sc = scene({ props: [...scene({}).props, { propId: "car2", kind: "car", x: 0.5, y: 0.7, scale: 1, rot: 0, castId: "c4" }] });
    const lines = drivePlanWords(script(sc, true), 0);
    expect(lines).toEqual(["Zip: Idle", "Bolt: Idle"]);
    expect(drivePlanWords({ scenes: [scene({})], cars: {} } as unknown as StoryScript, 0)).toEqual([]);
  });
});

// ---- a scene's drive in a script -----------------------------------------------------------------------------

function night(): StoryScript {
  const raw = JSON.parse(readFileSync(join(ENGINE, "fixtures", "night-drive.json"), "utf8")) as unknown;
  const r = validateScript(raw);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return normalizeScript(r.script);
}

describe("scene.drive in the script", () => {
  it("is optional; a good one validates", () => {
    const s = night();
    s.scenes[0]!.drive = { c3: [{ at: 0, dur: 4, do: "launch", toKmh: 120 }, { at: 4, dur: 8, do: "cruise", toKmh: 90 }] };
    expect(validateScript(s).ok).toBe(true);
  });

  it("says what is wrong with a bad one", () => {
    const s = night();
    (s.scenes[0] as unknown as Record<string, unknown>).drive = { c3: [{ at: 0, dur: 1, do: "fly" }, { at: -1, dur: 0, do: "idle", rpm: 9000 }], c9: "x" };
    const r = validateScript(s);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const where = "scene 1 (s1) drive";
    expect(r.errors).toContain(`${where} c3 step 1: do must be one of idle, launch, accelerate, cruise, brake, coast, burnout.`);
    expect(r.errors).toContain(`${where} c3 step 2: has a part it does not know: "rpm" (the drive never gives an RPM).`);
    expect(r.errors).toContain(`${where} c3 step 2: at must be seconds from the scene's start (0 or more).`);
    expect(r.errors).toContain(`${where} c3 step 2: dur must be a number of seconds above 0.`);
    expect(r.errors).toContain(`${where} c9: must be a list of up to 8 steps { at, dur, do, toKmh? }.`);
  });

  it("normalize drops unknown cars, sorts, keeps steps inside the scene, at most 8, toKmh 0..400; idempotent", () => {
    const s = night();
    const steps: DriveStep[] = Array.from({ length: 10 }, (_, k) => ({ at: 11 - k, dur: 3, do: "cruise", toKmh: 500 - k }));
    s.scenes[0]!.drive = { c3: steps, ghost: [{ at: 0, dur: 1, do: "idle" }] };
    const n = normalizeScript(s);
    const d = n.scenes[0]!.drive!;
    expect(Object.keys(d)).toEqual(["c3"]);
    expect(d.c3).toHaveLength(8);
    expect(d.c3!.map((x) => x.at)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(d.c3!.every((x) => x.toKmh === 400 && x.at + x.dur <= 12 + 1e-9)).toBe(true);
    expect(normalizeScript(n)).toEqual(n);
    // nothing left: the drive is gone
    s.scenes[0]!.drive = { ghost: [{ at: 0, dur: 1, do: "idle" }] };
    expect("drive" in normalizeScript(s).scenes[0]!).toBe(false);
  });

  it("normalize drops a step that starts in the scene's last 50 ms (no 50 ms burst)", () => {
    const s = night();
    s.scenes[0]!.drive = { c3: [{ at: 0, dur: 6, do: "launch", toKmh: 120 }, { at: 11.97, dur: 2, do: "brake" }, { at: 30, dur: 1, do: "idle" }, { at: 11.9, dur: 1, do: "coast" }] };
    const n = normalizeScript(s);
    expect(n.scenes[0]!.drive!.c3).toEqual([{ at: 0, dur: 6, do: "launch", toKmh: 120 }, { at: 11.9, dur: 0.1, do: "coast" }]);
    expect(normalizeScript(n)).toEqual(n);
  });

  it("scales with its scene in fitDuration", () => {
    const s = night();
    s.scenes[0]!.drive = { c3: [{ at: 0, dur: 6, do: "launch", toKmh: 120 }, { at: 6, dur: 6, do: "brake" }] };
    const total = s.scenes.reduce((a, sc) => a + sc.durationSec, 0);
    const f = fitDuration(s, total / 2);
    const k = f.scenes[0]!.durationSec / 12;
    expect(f.scenes[0]!.drive!.c3!.map((x) => x.at)).toEqual([0, Math.round(6 * k * 1000) / 1000]);
    expect(validateScript(f).ok).toBe(true);
  });

  it("the audio track follows the scene's drive", async () => {
    const { audioTrack } = await import("../src/stories/engine/engine.ts");
    const s = night();
    s.cars!.c3!.voice.engine = clone(GT3);
    const sc = s.scenes[0]!;
    sc.sfx = [...sc.sfx.filter((c) => c.sfx !== "engine"), { id: "s1.amb9", at: 0, sfx: "engine", volume: 0.6 }];
    sc.drive = { c3: [{ at: 0, dur: 1, do: "idle" }, { at: 1, dur: 11, do: "launch", toKmh: 200 }] };
    const ev = audioTrack(s).find((e) => e.id === "engine" && e.engine && Math.abs(e.at) < 1e-9)!;
    expect(ev).toBeDefined();
    expect(ev.engine!.rpm[0]).toEqual([0, 950]);
    expect(ev.engine!.rpm.find(([t]) => t === 1.5)![1]).toBe(7000);
    expect(ev.engine!.gears!.length).toBeGreaterThan(2);
  });
});

// ---- the sound with load and pops (shared golden) -------------------------------------------------------------

interface BandDef {
  rpm: number;
  seconds: number;
  tones: [number, number][];
}
const BAND_DEFS: BandDef[] = [
  { rpm: 1000, seconds: 0.25, tones: [[66.67, 1], [133.3, 0.3]] },
  { rpm: 4000, seconds: 0.25, tones: [[266.7, 1], [533.3, 0.3]] },
];
const BAND_SPEC = { idleRpm: 900, redlineRpm: 6000, pitch: 1 };
const BAND_CURVE: [number, number][] = [[0, 900], [1.5, 6000], [2, 6000]];
const BAND_LOAD: [number, number][] = [[0, 0], [0.3, 1], [1.5, 1], [1.55, 0], [2, 0]];
const BAND_POPS = [1.56, 1.67];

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

describe("the sound with the drive", () => {
  it("without load and pops every sample is the old one", () => {
    const curve: [number, number][] = [[0, 950], [1, 9000], [2, 2000]];
    const a = renderEngine(GT3, curve, 2, 7);
    expect(renderEngine({ ...GT3, pops: [] }, curve, 2, 7)).toEqual(a);
    const bands = BAND_DEFS.map(band);
    expect(renderBands(bands, { ...BAND_SPEC, pops: [] }, BAND_CURVE, 2)).toEqual(renderBands(bands, BAND_SPEC, BAND_CURVE, 2));
  });

  it("full throttle is louder than lifting off at the same rpm", () => {
    const x = renderEngine({ ...GT3, load: [[0, 1], [0.5, 1], [0.5001, 0]] }, [[0, 6000]], 1, 7);
    const rms = (a: number) => Math.sqrt(x.slice(a, a + 9600).reduce((s, v) => s + v * v, 0) / 9600);
    expect(rms(4800)).toBeGreaterThan(1.1 * rms(33600));
  });

  it("matches the golden shared with the Python mixer", () => {
    const demo = launchDemo(GT3);
    const synthSpec = { ...GT3, rpm: demo.rpm, load: demo.load, pops: demo.pops };
    const synth = renderEngine(synthSpec, demo.rpm, demo.seconds, 7);
    const n = synth.length;
    const popAt = demo.pops.slice(0, 3).flatMap((p) => [Math.ceil(p * SR), Math.ceil(p * SR) + 37, Math.ceil(p * SR) + 300]);
    const synthAt = [...new Set([0, 1000, 30000, 96000, 150001, Math.floor(n / 2), n - 2000, n - 1, ...popAt])].filter((i) => i < n).sort((a, b) => a - b);
    const bandSpec = { ...BAND_SPEC, load: BAND_LOAD, pops: BAND_POPS };
    const bands = renderBands(BAND_DEFS.map(band), bandSpec, BAND_CURVE, 2);
    const bandAt = [0, 1000, 24000, 50000, Math.ceil(1.56 * SR) + 20, Math.ceil(1.67 * SR) + 5, 85000, 95999];
    const now = {
      sr: SR,
      synth: { seed: 7, seconds: demo.seconds, spec: synthSpec, at: synthAt, samples: synthAt.map((i) => r6(synth[i]!)) },
      bands: { seconds: 2, spec: bandSpec, curve: BAND_CURVE, bands: BAND_DEFS, at: bandAt, samples: bandAt.map((i) => r6(bands[i]!)) },
    };
    if (WRITE) writeFileSync(GOLDEN, JSON.stringify(now) + "\n");
    const g = JSON.parse(readFileSync(GOLDEN, "utf8")) as typeof now;
    expect(g.synth.spec).toEqual(synthSpec);
    expect(g.bands.spec).toEqual(bandSpec);
    g.synth.samples.forEach((v, k) => expect(Math.abs(synth[g.synth.at[k]!]! - v), `synth @${g.synth.at[k]}`).toBeLessThan(2e-4));
    g.bands.samples.forEach((v, k) => expect(Math.abs(bands[g.bands.at[k]!]! - v), `bands @${g.bands.at[k]}`).toBeLessThan(2e-4));
  });
});
