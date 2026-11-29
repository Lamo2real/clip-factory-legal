// Engine sounds for Clips Funded vehicles (CONTRACTS §45.54): the built-in table (engineSounds.json, written out as
// engineSounds.ts), the synth both the play buttons and the agent's mixer use (engineSynth.ts; the Python one checks
// the same golden), the kid-proof checks, and a car's engine in the audio track.
// STORIES_GOLDENS=write npx vitest run test/storiesEngineSounds.test.ts writes engineSounds.ts's table and
// fixtures/engine-golden.json again.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { audioTrack, normalizeScript, validateCharacter, validateScript } from "../src/stories/engine/engine.ts";
import { checkEngine, ENGINE_LIMITS, ENGINE_PRESETS, ENGINE_SOUNDS, ENGINE_TABLE, engineSound, previewCurve, PREVIEW_SECONDS, rpmWords } from "../src/stories/engine/engineSounds.ts";
import { noiseAt, renderEngine, rpmAt, SR } from "../src/stories/engine/engineSynth.ts";
import type { StoryScript, VehicleEngine } from "../src/stories/engine/types.ts";

const ENGINE = join(import.meta.dirname, "../src/stories/engine");
const JSON_PATH = join(ENGINE, "engineSounds.json");
const TS_PATH = join(ENGINE, "engineSounds.ts");
const GOLDEN = join(ENGINE, "fixtures", "engine-golden.json");
const WRITE = process.env.STORIES_GOLDENS === "write";
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const SPEC: VehicleEngine = { sound: "v8_cross", idleRpm: 900, redlineRpm: 9000, pitch: 1 };
const GOLDEN_SOUNDS = ["v8_cross", "flat6", "electric", "rotary"] as const;
const GOLDEN_AT = [0, 1000, 12345, 48000, 96000, 150000, 191999];

interface Golden {
  sr: number;
  seconds: number;
  seed: number;
  spec: Omit<VehicleEngine, "sound">;
  curve: [number, number][];
  indices: number[];
  sounds: Record<string, { samples: number[]; rms: number }>;
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const peak = (x: Float32Array) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);

/** engineSounds.ts with its table written out from engineSounds.json. */
function tableSource(json: typeof ENGINE_TABLE): string {
  const j = (v: unknown) => JSON.stringify(v);
  let s = "export const ENGINE_TABLE: EngineTable = {\n";
  s += `  version: ${j(json.version)},\n  limits: ${j(json.limits)},\n  preview: ${j(json.preview)},\n  sounds: [\n`;
  for (const x of json.sounds) s += `    ${j(x)},\n`;
  s += "  ],\n  presets: [\n";
  for (const x of json.presets) s += `    ${j(x)},\n`;
  s += "  ],\n};\n\n";
  const src = readFileSync(TS_PATH, "utf8");
  const a = src.indexOf("export const ENGINE_TABLE");
  const b = src.indexOf("// ---- end of engineSounds.json");
  return src.slice(0, a) + s + src.slice(b);
}

describe("the engine table", () => {
  const json = JSON.parse(readFileSync(JSON_PATH, "utf8")) as typeof ENGINE_TABLE;

  it("engineSounds.ts holds exactly engineSounds.json", () => {
    if (WRITE) writeFileSync(TS_PATH, tableSource(json));
    expect(clone(ENGINE_TABLE), "engineSounds.json changed: run STORIES_GOLDENS=write npx vitest run test/storiesEngineSounds.test.ts").toEqual(json);
  });

  it("has 20 engines and 26 presets, each preset on a known engine and within the limits", () => {
    expect(ENGINE_SOUNDS).toHaveLength(20);
    expect(new Set(ENGINE_SOUNDS.map((s) => s.id)).size).toBe(20);
    expect(ENGINE_PRESETS).toHaveLength(26);
    for (const p of ENGINE_PRESETS) expect(checkEngine({ sound: p.sound, idleRpm: p.idleRpm, redlineRpm: p.redlineRpm, pitch: p.pitch, presetId: p.id }), p.id).toBeNull();
    for (const s of ENGINE_SOUNDS) {
      expect(s.gains).toHaveLength(s.fire.length);
      expect(checkEngine({ sound: s.id, idleRpm: s.idleRpm, redlineRpm: s.redlineRpm, pitch: 1 }), s.id).toBeNull();
    }
    expect(ENGINE_PRESETS.find((p) => p.id === "gt3rs")?.redlineRpm).toBe(10000);
    expect(ENGINE_PRESETS.find((p) => p.id === "turbo_s")?.redlineRpm).toBe(7200);
  });

  it("an unknown engine id falls back to the V8 muscle sound", () => {
    expect(engineSound("flat6").id).toBe("flat6");
    expect(engineSound("nope").id).toBe("v8_cross");
  });

  it("the preview revs from idle to the redline and back in 4 s", () => {
    expect(PREVIEW_SECONDS).toBe(4);
    const c = previewCurve({ idleRpm: 950, redlineRpm: 9000 });
    expect(c[0]).toEqual([0, 950]);
    expect(c.some(([, r]) => r === 9000)).toBe(true);
    expect(c[c.length - 1]).toEqual([4, 950]);
  });

  it("says RPMs the way people read them", () => {
    expect(rpmWords(9000)).toBe("9,000 RPM");
    expect(rpmWords(850)).toBe("850 RPM");
    expect(rpmWords(20000)).toBe("20,000 RPM");
    expect(rpmWords(7199.6)).toBe("7,200 RPM");
  });
});

describe("checkEngine", () => {
  const ok: VehicleEngine = { sound: "flat6", idleRpm: 950, redlineRpm: 9000, pitch: 1.1, presetId: "gt3rs" };
  it("accepts a good engine and an own sound", () => {
    expect(checkEngine(ok)).toBeNull();
    expect(checkEngine({ ...ok, ownSoundId: "01JD2X8Q6M7Y9Z0ABCDEFGHJKM" })).toBeNull();
  });
  it("says what is wrong in one plain sentence", () => {
    expect(checkEngine(null)).toBe("Pick an engine.");
    expect(checkEngine({ ...ok, sound: "v99" })).toBe("Pick an engine from the list.");
    expect(checkEngine({ ...ok, redlineRpm: 1500, idleRpm: 900 })).toBe("The redline must be at least 1,000 RPM above idle.");
    expect(checkEngine({ ...ok, idleRpm: 3050 })).toBe("Idle must be a whole number from 0 RPM to 3,000 RPM.");
    expect(checkEngine({ ...ok, idleRpm: 900.5 })).toBe("Idle must be a whole number from 0 RPM to 3,000 RPM.");
    expect(checkEngine({ ...ok, redlineRpm: 20100 })).toBe("The redline must be a whole number from 1,500 RPM to 20,000 RPM.");
    expect(checkEngine({ ...ok, pitch: 2.5 })).toBe("Pitch must be a number from 0.5 to 2.");
    expect(checkEngine({ ...ok, ownSoundId: "abc" })).toBe("That sound file is not one of yours. Pick it again.");
    expect(checkEngine({ ...ok, turbo: true })).toBe('The engine has a part it does not know: "turbo".');
  });
  it("uses the table's limits", () => {
    expect(ENGINE_LIMITS.gapMin).toBe(1000);
    expect(checkEngine({ ...ok, idleRpm: 0, redlineRpm: 1500 })).toBeNull();
  });
});

describe("the synth", () => {
  const curve = previewCurve(SPEC);

  it("noise is a stateless hash in [-1, 1)", () => {
    const xs = Array.from({ length: 5000 }, (_, i) => noiseAt(i, 7));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(noiseAt(123, 7)).toBe(noiseAt(123, 7));
    expect(noiseAt(123, 7)).not.toBe(noiseAt(123, 8));
    expect(Math.abs(xs.reduce((a, v) => a + v, 0) / xs.length)).toBeLessThan(0.05);
  });

  it("rpmAt holds the ends and eases between points", () => {
    const c: [number, number][] = [[0.5, 1000], [1.5, 3000]];
    expect(rpmAt(c, 0)).toBe(1000);
    expect(rpmAt(c, 2)).toBe(3000);
    expect(rpmAt(c, 1)).toBeCloseTo(2000, 9);
    expect(rpmAt(c, 0.75)).toBeCloseTo(1000 + 2000 * 0.15625, 9);
  });

  it("is deterministic, peak 0.9, faded in and out", () => {
    const a = renderEngine(SPEC, curve, 4, 7);
    const b = renderEngine(SPEC, curve, 4, 7);
    expect(a).toHaveLength(4 * SR);
    expect(a).toEqual(b);
    expect(peak(a)).toBeCloseTo(0.9, 5);
    expect(a[0]).toBe(0);
    expect(a[a.length - 1]).toBe(0);
    expect(renderEngine(SPEC, curve, 4, 8)).not.toEqual(a);
  });

  it("every built-in engine makes sound, and a higher redline sounds different", () => {
    for (const s of ENGINE_SOUNDS) {
      const x = renderEngine({ sound: s.id, idleRpm: s.idleRpm, redlineRpm: s.redlineRpm, pitch: 1 }, previewCurve(s), 1, 3);
      expect(Number.isFinite(rms(x)) && rms(x) > 0.01, s.id).toBe(true);
    }
    const lo = renderEngine({ ...SPEC, sound: "flat6", redlineRpm: 7200 }, previewCurve({ idleRpm: 900, redlineRpm: 7200 }), 4, 1);
    const hi = renderEngine({ ...SPEC, sound: "flat6", redlineRpm: 9000 }, previewCurve({ idleRpm: 900, redlineRpm: 9000 }), 4, 1);
    expect(lo).not.toEqual(hi);
  });

  it("an electric motor is silent when stopped", () => {
    const x = renderEngine({ sound: "electric", idleRpm: 0, redlineRpm: 15000, pitch: 1 }, [[0, 0]], 1, 1);
    expect(peak(x)).toBe(0);
  });

  it("plays the owner's own recording faster as the revs rise", () => {
    const src = Float32Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * 100 * i) / SR));
    const x = renderEngine({ ...SPEC, ownSoundId: "01JD2X8Q6M7Y9Z0ABCDEFGHJKM" }, [[0, 1000]], 1, 1, { samples: src, recordedRpm: 1000 });
    expect(peak(x)).toBeCloseTo(0.9, 5);
    // at its recorded rpm and pitch 1 it plays as recorded (scaled by the load and the peak)
    const mid = 24000;
    expect(x[mid]! / x[mid - 120]!).toBeCloseTo(src[mid]! / src[mid - 120]!, 3);
  });

  // About 30 ms on a laptop; a shared CI runner running many test files at once is several times slower.
  it("a 4 s preview renders in well under half a second", () => {
    const w16 = { ...SPEC, sound: "w16" as const };
    renderEngine(w16, curve, 4, 1);
    const t0 = performance.now();
    renderEngine(w16, curve, 4, 1);
    expect(performance.now() - t0).toBeLessThan(400);
  });

  it("matches the golden shared with the Python mixer", () => {
    const now: Golden = { sr: SR, seconds: 4, seed: 7, spec: { idleRpm: 900, redlineRpm: 9000, pitch: 1 }, curve, indices: GOLDEN_AT, sounds: {} };
    for (const id of GOLDEN_SOUNDS) {
      const x = renderEngine({ ...SPEC, sound: id }, curve, 4, 7);
      now.sounds[id] = { samples: GOLDEN_AT.map((i) => r6(x[i]!)), rms: r6(rms(x)) };
    }
    if (WRITE) writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + "\n");
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as Golden;
    expect(golden.curve).toEqual(curve);
    for (const id of GOLDEN_SOUNDS) {
      const g = golden.sounds[id]!;
      now.sounds[id]!.samples.forEach((v, k) => expect(Math.abs(v - g.samples[k]!), `${id} @${GOLDEN_AT[k]}`).toBeLessThan(2e-4));
      expect(Math.abs(now.sounds[id]!.rms - g.rms), `${id} rms`).toBeLessThan(2e-4);
    }
  });
});

// ---- a car's engine in the video ----------------------------------------------------------------------------

function night(): StoryScript {
  const raw = JSON.parse(readFileSync(join(ENGINE, "fixtures", "night-drive.json"), "utf8")) as unknown;
  const r = validateScript(raw);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return normalizeScript(r.script);
}

/** night drive with an "engine" effect on scene s1 at 1 s and a move of its car from 2 s to 4 s. */
function withEngineCue(s: StoryScript): StoryScript {
  const sc = s.scenes[0]!;
  sc.sfx = [...sc.sfx.filter((c) => c.sfx !== "engine"), { id: "own.engine", at: 1, sfx: "engine", volume: 0.6 }];
  sc.beats.push({ at: 1, dur: 4, who: "car1", do: "move", to: { x: 0.6, y: sc.props.find((p) => p.propId === "car1")!.y } });
  return s;
}

describe("audioTrack and a car's engine", () => {
  const ENG: VehicleEngine = { sound: "flat6", idleRpm: 950, redlineRpm: 9000, pitch: 1.1, presetId: "gt3rs" };
  const engined = (s: StoryScript) => {
    s.cars!.c3!.voice.engine = clone(ENG);
    return s;
  };

  it("leaves an old script's sound exactly as it was", () => {
    const s = withEngineCue(night());
    const a = audioTrack(s);
    expect(a.some((e) => e.id === "engine")).toBe(true);
    expect(a.some((e) => "engine" in e)).toBe(false);
  });

  it("gives every engine effect of a car with an engine its engine and revs", () => {
    const s = engined(withEngineCue(night()));
    expect(validateScript(s).ok).toBe(true);
    const plain = audioTrack(withEngineCue(night()));
    const a = audioTrack(s);
    const engines = a.filter((e) => e.id === "engine");
    expect(engines.length).toBeGreaterThan(0);
    for (const e of engines) {
      expect(e.engine, `engine at ${e.at}`).toBeDefined();
      const { rpm, load, pops, gears, ...rest } = e.engine!;
      expect(rest).toEqual(ENG);
      expect(rpm[0]![0]).toBe(0);
      expect(rpm.length).toBeLessThanOrEqual(2048);
      for (let k = 1; k < rpm.length; k += 1) expect(rpm[k]![0]).toBeGreaterThan(rpm[k - 1]![0]);
      expect(rpm[rpm.length - 1]![0]).toBe(e.dur);
      for (const [t, r] of rpm) expect(Number.isInteger(r) && Math.round(t * 1000) / 1000 === t).toBe(true);
      // §45.56: the drive gives the throttle at the same times, the gears and the pops
      expect(load!.map(([t]) => t)).toEqual(rpm.map(([t]) => t));
      for (const [, th] of load!) expect(th >= 0 && th <= 1).toBe(true);
      expect(gears![0]![0]).toBe(0);
      expect(pops!.length).toBeLessThanOrEqual(64);
      for (const [, r] of rpm) expect(r).toBeLessThanOrEqual(ENG.redlineRpm);
    }
    // the rest is the same as without the engine
    expect(a.map(({ engine: _, ...e }) => e)).toEqual(plain);
    // the owner's effect at 1 s in s1 (a driving scene): cruising, then the move speeds the car up through the gears
    const own = engines.find((e) => e.at === 1)!;
    const r = own.engine!.rpm;
    expect(r[0]![1]).toBeGreaterThan(ENG.idleRpm);
    expect(Math.max(...r.map(([, v]) => v))).toBeGreaterThan(r[0]![1]);
    expect(own.engine!.load!.some(([, th]) => th === 1)).toBe(true);
  });

  it("a scene's driving hum belongs to its first car with an engine", () => {
    const s = engined(night());
    for (const sc of s.scenes) sc.sfx = [...sc.sfx.filter((c) => c.sfx !== "engine"), { id: `${sc.sceneId}.amb9`, at: 0, sfx: "engine", volume: 0.3 }];
    const a = audioTrack(s);
    const withCar = new Set(s.scenes.filter((sc) => sc.props.some((p) => p.castId === "c3")).map((sc) => sc.sceneId));
    const starts = s.scenes.reduce<number[]>((acc, sc, i) => [...acc, i ? acc[i - 1]! + s.scenes[i - 1]!.durationSec : 0], []);
    a.filter((e) => e.id === "engine").forEach((e) => {
      const i = starts.indexOf(e.at);
      expect(!!e.engine, `scene ${s.scenes[i]?.sceneId}`).toBe(withCar.has(s.scenes[i]!.sceneId));
    });
    const beds = a.filter((e) => e.id === "engine" && e.engine);
    expect(beds.length).toBeGreaterThan(0);
    for (const e of beds) expect(e.engine?.sound).toBe("flat6");
  });
});

describe("checkVoice and engines", () => {
  it("a script's car may have an engine; a bad one is one plain sentence", () => {
    const s = night();
    s.cars!.c3!.voice.engine = { sound: "flat6", idleRpm: 950, redlineRpm: 1500, pitch: 1 };
    const r = validateScript(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toContain("cars.c3: voice.engine: The redline must be at least 1,000 RPM above idle.");
    s.cars!.c3!.voice.engine = { sound: "flat6", idleRpm: 950, redlineRpm: 9000, pitch: 1 };
    expect(validateScript(s).ok).toBe(true);
  });

  it("only a vehicle has an engine", () => {
    const s = night();
    const id = Object.keys(s.cast)[0]!;
    s.cast[id]!.voice.engine = { sound: "flat6", idleRpm: 950, redlineRpm: 9000, pitch: 1 };
    const r = validateScript(s);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((m) => m.endsWith("voice.engine: Only a vehicle has an engine."))).toBe(true);
  });

  it("a saved car character keeps its engine; unknown parts are an error", () => {
    const s = night();
    const car = s.cars!.c3!;
    const input = { kind: "car", name: car.name, description: "", personality: "", traits: [], car: car.car, movementStyle: car.movementStyle, voice: { ...car.voice, engine: { sound: "v12", idleRpm: 800, redlineRpm: 9000, pitch: 1 } }, expressions: car.expressions ?? ["neutral"] };
    expect(validateCharacter(input)).toEqual({ ok: true });
    const bad = validateCharacter({ ...input, voice: { ...input.voice, engine: { ...input.voice.engine, loud: 1 } } });
    expect(bad.ok).toBe(false);
  });
});
