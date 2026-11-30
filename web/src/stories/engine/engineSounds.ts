// Lamo Stories engine: the engine sounds of the vehicles (CONTRACTS §45.54). The table below is engineSounds.json
// (the one source; the agent's Python mixer reads that file) written out as TypeScript, because the engine folder
// imports only ./*.ts files (Deno runs it as is). web/test/storiesEngineSounds.test.ts checks the two are the same;
// after changing the JSON, write this table again (that test prints how). engineSynth.ts turns an entry into sound.

import type { EngineSoundId, VehicleEngine } from "./types.ts";

export type EngineFamily = "car" | "motorbike" | "truck" | "electric";

/** One built-in engine: how its pulses fire and ring (engineSynth.ts reads every field). */
export interface EngineSound {
  id: EngineSoundId;
  /** short name */
  label: string;
  /** one plain line */
  line: string;
  family: EngineFamily;
  cylinders: number;
  /** 720 four-stroke, 360 rotary */
  cycleDeg: number;
  /** degrees in the cycle when each pulse fires (empty: electric) */
  fire: number[];
  /** per pulse */
  gains: number[];
  /** exhaust resonances */
  res: { hz: number; decayMs: number; gain: number }[];
  /** weights of harmonics 1..n of the firing frequency */
  body: number[];
  /** combustion noise 0..1 */
  noise: number;
  /** constant noise */
  hiss: number;
  /** a tone at `order` × crank revolutions per second */
  whine: { order: number; gain: number }[];
  /** diesel knock */
  clatter: { hz: number; decayMs: number; gain: number } | null;
  idleRpm: number;
  redlineRpm: number;
  examples: string[];
}

/** A built-in rev preset ("Rev like"): an engine at a car's own revs and tone. */
export interface EnginePresetBuiltIn {
  id: string;
  name: string;
  sound: EngineSoundId;
  idleRpm: number;
  redlineRpm: number;
  pitch: number;
}

export interface EngineLimits {
  idleMin: number;
  idleMax: number;
  idleStep: number;
  redlineMin: number;
  redlineMax: number;
  redlineStep: number;
  /** the redline is at least this far above idle */
  gapMin: number;
  pitchMin: number;
  pitchMax: number;
  pitchStep: number;
  /** the most own sounds a workspace keeps */
  ownSounds: number;
  /** the most own presets */
  presets: number;
  /** the biggest own sound file, in bytes */
  ownBytes: number;
  /** the longest name */
  nameMax: number;
}

export interface EngineTable {
  version: number;
  limits: EngineLimits;
  /** the rev the play buttons play: [seconds, "idle" | "redline"] */
  preview: [number, "idle" | "redline"][];
  sounds: EngineSound[];
  presets: EnginePresetBuiltIn[];
}

// ---- engineSounds.json, written out (do not edit by hand) ----------------------------------------------------
export const ENGINE_TABLE: EngineTable = {
  version: 1,
  limits: {"idleMin":0,"idleMax":3000,"idleStep":50,"redlineMin":1500,"redlineMax":20000,"redlineStep":100,"gapMin":1000,"pitchMin":0.5,"pitchMax":2,"pitchStep":0.05,"ownSounds":30,"presets":50,"ownBytes":524288000,"nameMax":40},
  preview: [[0,"idle"],[0.6,"idle"],[2.2,"redline"],[2.5,"redline"],[3.5,"idle"],[4,"idle"]],
  sounds: [
    {"id":"i3","label":"3-cylinder","line":"Thrummy little buzz. Small cars.","family":"car","cylinders":3,"cycleDeg":720,"fire":[0,240,480],"gains":[1,0.95,0.9],"res":[{"hz":180,"decayMs":6,"gain":1},{"hz":520,"decayMs":3,"gain":0.5}],"body":[0.5,0.3,0.15],"noise":0.15,"hiss":0,"whine":[],"clatter":null,"idleRpm":850,"redlineRpm":6500,"examples":["Ford Fiesta ST","Toyota GR Yaris"]},
    {"id":"i4","label":"4-cylinder","line":"Busy, buzzy hum. Hot hatches.","family":"car","cylinders":4,"cycleDeg":720,"fire":[0,180,360,540],"gains":[1,1,1,1],"res":[{"hz":220,"decayMs":5,"gain":1},{"hz":700,"decayMs":2.5,"gain":0.5}],"body":[0.5,0.35,0.15],"noise":0.15,"hiss":0,"whine":[],"clatter":null,"idleRpm":800,"redlineRpm":7000,"examples":["Honda Civic Type R","VW Golf GTI"]},
    {"id":"i5","label":"5-cylinder","line":"Warbly, off-beat growl. Audi RS3.","family":"car","cylinders":5,"cycleDeg":720,"fire":[0,144,288,432,576],"gains":[1,0.92,1,0.95,0.9],"res":[{"hz":200,"decayMs":6,"gain":1},{"hz":600,"decayMs":3,"gain":0.55}],"body":[0.5,0.3,0.2],"noise":0.15,"hiss":0,"whine":[],"clatter":null,"idleRpm":800,"redlineRpm":7000,"examples":["Audi RS3","Audi Quattro"]},
    {"id":"i6","label":"Inline 6","line":"Smooth, silky howl. BMW M3, Supra.","family":"car","cylinders":6,"cycleDeg":720,"fire":[0,120,240,360,480,600],"gains":[1,1,1,1,1,1],"res":[{"hz":260,"decayMs":5,"gain":1},{"hz":900,"decayMs":2.5,"gain":0.5}],"body":[0.55,0.3,0.15],"noise":0.12,"hiss":0,"whine":[],"clatter":null,"idleRpm":750,"redlineRpm":7200,"examples":["BMW M3","Toyota Supra"]},
    {"id":"v6","label":"V6","line":"Raspy, hard growl. Nissan GT-R.","family":"car","cylinders":6,"cycleDeg":720,"fire":[0,120,240,360,480,600],"gains":[1,0.85,1,0.85,1,0.85],"res":[{"hz":230,"decayMs":5,"gain":1},{"hz":800,"decayMs":2.5,"gain":0.6}],"body":[0.5,0.3,0.2],"noise":0.18,"hiss":0,"whine":[],"clatter":null,"idleRpm":750,"redlineRpm":7100,"examples":["Nissan GT-R","Ford GT"]},
    {"id":"v8_cross","label":"V8 muscle","line":"Deep, lumpy rumble. Muscle cars.","family":"car","cylinders":8,"cycleDeg":720,"fire":[0,92,178,272,360,452,540,632],"gains":[1,0.78,0.78,1,0.78,1,1,0.78],"res":[{"hz":140,"decayMs":8,"gain":1},{"hz":420,"decayMs":4,"gain":0.5}],"body":[0.6,0.3,0.15],"noise":0.2,"hiss":0,"whine":[],"clatter":null,"idleRpm":700,"redlineRpm":7000,"examples":["Ford Mustang GT","Chevrolet Camaro SS"]},
    {"id":"v8_super","label":"V8 supercharged","line":"Big rumble plus a whine. Hellcat.","family":"car","cylinders":8,"cycleDeg":720,"fire":[0,92,178,272,360,452,540,632],"gains":[1,0.78,0.78,1,0.78,1,1,0.78],"res":[{"hz":150,"decayMs":7,"gain":1},{"hz":450,"decayMs":4,"gain":0.5}],"body":[0.6,0.3,0.15],"noise":0.2,"hiss":0,"whine":[{"order":9,"gain":0.22},{"order":18,"gain":0.08}],"clatter":null,"idleRpm":750,"redlineRpm":6200,"examples":["Dodge Challenger Hellcat"]},
    {"id":"v8_flat","label":"V8 racing","line":"Sharp, screaming wail. Ferrari, Z06.","family":"car","cylinders":8,"cycleDeg":720,"fire":[0,90,180,270,360,450,540,630],"gains":[1,0.97,1,0.97,1,0.97,1,0.97],"res":[{"hz":300,"decayMs":4,"gain":1},{"hz":1100,"decayMs":2,"gain":0.55}],"body":[0.5,0.35,0.2],"noise":0.15,"hiss":0,"whine":[],"clatter":null,"idleRpm":900,"redlineRpm":9000,"examples":["Ferrari 458 Italia","Chevrolet Corvette Z06"]},
    {"id":"v10","label":"V10","line":"High, wild scream. Lamborghini.","family":"car","cylinders":10,"cycleDeg":720,"fire":[0,72,144,216,288,360,432,504,576,648],"gains":[1,1,1,1,1,1,1,1,1,1],"res":[{"hz":320,"decayMs":4,"gain":1},{"hz":1200,"decayMs":2,"gain":0.6}],"body":[0.5,0.35,0.2],"noise":0.14,"hiss":0,"whine":[],"clatter":null,"idleRpm":1000,"redlineRpm":8500,"examples":["Lamborghini Huracán","Lexus LFA"]},
    {"id":"v12","label":"V12","line":"Rich, smooth, singing roar. Ferrari 812.","family":"car","cylinders":12,"cycleDeg":720,"fire":[0,60,120,180,240,300,360,420,480,540,600,660],"gains":[1,1,1,1,1,1,1,1,1,1,1,1],"res":[{"hz":340,"decayMs":4,"gain":1},{"hz":1300,"decayMs":2,"gain":0.6},{"hz":2600,"decayMs":1,"gain":0.25}],"body":[0.5,0.35,0.25],"noise":0.12,"hiss":0,"whine":[],"clatter":null,"idleRpm":950,"redlineRpm":8900,"examples":["Ferrari 812 Superfast","Lamborghini Aventador"]},
    {"id":"w12","label":"W12","line":"Deep, smooth whoosh. Bentley.","family":"car","cylinders":12,"cycleDeg":720,"fire":[0,60,120,180,240,300,360,420,480,540,600,660],"gains":[1,1,1,1,1,1,1,1,1,1,1,1],"res":[{"hz":200,"decayMs":5,"gain":1},{"hz":650,"decayMs":3,"gain":0.5}],"body":[0.55,0.3,0.15],"noise":0.25,"hiss":0,"whine":[],"clatter":null,"idleRpm":700,"redlineRpm":6500,"examples":["Bentley Continental GT"]},
    {"id":"w16","label":"W16","line":"Huge, smooth roar. Bugatti.","family":"car","cylinders":16,"cycleDeg":720,"fire":[0,45,90,135,180,225,270,315,360,405,450,495,540,585,630,675],"gains":[1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],"res":[{"hz":180,"decayMs":5,"gain":1},{"hz":600,"decayMs":3,"gain":0.55}],"body":[0.55,0.3,0.15],"noise":0.3,"hiss":0,"whine":[],"clatter":null,"idleRpm":750,"redlineRpm":6700,"examples":["Bugatti Chiron","Bugatti Veyron"]},
    {"id":"flat4","label":"Flat 4 (boxer)","line":"Lumpy, burbly rumble. Subaru WRX.","family":"car","cylinders":4,"cycleDeg":720,"fire":[0,190,360,530],"gains":[1,0.8,1,0.8],"res":[{"hz":170,"decayMs":6,"gain":1},{"hz":520,"decayMs":3,"gain":0.5}],"body":[0.55,0.3,0.15],"noise":0.18,"hiss":0,"whine":[],"clatter":null,"idleRpm":800,"redlineRpm":6700,"examples":["Subaru WRX STI","Toyota GR86"]},
    {"id":"flat6","label":"Flat 6 (boxer)","line":"Sharp, metal howl. Porsche 911.","family":"car","cylinders":6,"cycleDeg":720,"fire":[0,120,240,360,480,600],"gains":[1,0.9,1,0.9,1,0.9],"res":[{"hz":280,"decayMs":4,"gain":1},{"hz":950,"decayMs":2,"gain":0.6},{"hz":1900,"decayMs":1,"gain":0.3}],"body":[0.5,0.35,0.2],"noise":0.14,"hiss":0,"whine":[],"clatter":null,"idleRpm":900,"redlineRpm":9000,"examples":["Porsche 911 GT3 RS","Porsche 911 Turbo S"]},
    {"id":"rotary","label":"Rotary","line":"Buzzy brap-brap. Mazda RX-7.","family":"car","cylinders":2,"cycleDeg":360,"fire":[0,180],"gains":[1,1],"res":[{"hz":350,"decayMs":3,"gain":1},{"hz":1100,"decayMs":1.5,"gain":0.6}],"body":[0.45,0.35,0.2],"noise":0.35,"hiss":0,"whine":[],"clatter":null,"idleRpm":900,"redlineRpm":8000,"examples":["Mazda RX-7","Mazda RX-8"]},
    {"id":"single","label":"1-cylinder bike","line":"Thumping putt-putt. Dirt bikes.","family":"motorbike","cylinders":1,"cycleDeg":720,"fire":[0],"gains":[1],"res":[{"hz":120,"decayMs":10,"gain":1},{"hz":400,"decayMs":4,"gain":0.4}],"body":[0.5,0.3,0.2],"noise":0.3,"hiss":0,"whine":[],"clatter":null,"idleRpm":1300,"redlineRpm":9000,"examples":["Dirt bike","Scooter"]},
    {"id":"vtwin","label":"V-twin bike","line":"Potato-potato rumble. Cruiser bikes.","family":"motorbike","cylinders":2,"cycleDeg":720,"fire":[0,405],"gains":[1,0.95],"res":[{"hz":110,"decayMs":10,"gain":1},{"hz":350,"decayMs":4,"gain":0.45}],"body":[0.6,0.3,0.15],"noise":0.25,"hiss":0,"whine":[],"clatter":null,"idleRpm":900,"redlineRpm":5500,"examples":["Harley-Davidson cruiser","Ducati Monster"]},
    {"id":"i4_bike","label":"4-cylinder bike","line":"Super high scream. Sport bikes.","family":"motorbike","cylinders":4,"cycleDeg":720,"fire":[0,180,360,540],"gains":[1,1,1,1],"res":[{"hz":400,"decayMs":3,"gain":1},{"hz":1500,"decayMs":1.5,"gain":0.6}],"body":[0.45,0.35,0.2],"noise":0.15,"hiss":0,"whine":[],"clatter":null,"idleRpm":1200,"redlineRpm":14000,"examples":["Yamaha R1","Kawasaki Ninja"]},
    {"id":"diesel","label":"Diesel","line":"Clattery, low chug. Trucks and vans.","family":"truck","cylinders":6,"cycleDeg":720,"fire":[0,120,240,360,480,600],"gains":[1,1,1,1,1,1],"res":[{"hz":110,"decayMs":9,"gain":1},{"hz":330,"decayMs":4,"gain":0.4}],"body":[0.6,0.3,0.15],"noise":0.2,"hiss":0,"whine":[],"clatter":{"hz":3200,"decayMs":1,"gain":0.35},"idleRpm":650,"redlineRpm":3500,"examples":["Diesel pickup truck","Delivery van"]},
    {"id":"electric","label":"Electric","line":"Quiet, sci-fi whine. Tesla and other EVs.","family":"electric","cylinders":0,"cycleDeg":720,"fire":[],"gains":[],"res":[],"body":[],"noise":0,"hiss":0.04,"whine":[{"order":6,"gain":1},{"order":12,"gain":0.4},{"order":20,"gain":0.2}],"clatter":null,"idleRpm":0,"redlineRpm":18000,"examples":["Tesla Model S","Porsche Taycan"]},
  ],
  presets: [
    {"id":"gt3rs","name":"Porsche 911 GT3 RS","sound":"flat6","idleRpm":950,"redlineRpm":10000,"pitch":1.1},
    {"id":"turbo_s","name":"Porsche 911 Turbo S","sound":"flat6","idleRpm":900,"redlineRpm":7200,"pitch":0.9},
    {"id":"gt4rs","name":"Porsche 718 Cayman GT4 RS","sound":"flat6","idleRpm":950,"redlineRpm":9000,"pitch":1.15},
    {"id":"mustang","name":"Ford Mustang GT","sound":"v8_cross","idleRpm":700,"redlineRpm":7500,"pitch":1},
    {"id":"hellcat","name":"Dodge Challenger Hellcat","sound":"v8_super","idleRpm":750,"redlineRpm":6200,"pitch":0.9},
    {"id":"z06","name":"Chevrolet Corvette Z06","sound":"v8_flat","idleRpm":900,"redlineRpm":8600,"pitch":1},
    {"id":"f458","name":"Ferrari 458 Italia","sound":"v8_flat","idleRpm":1000,"redlineRpm":9000,"pitch":1.1},
    {"id":"huracan","name":"Lamborghini Huracán","sound":"v10","idleRpm":1000,"redlineRpm":8250,"pitch":1},
    {"id":"lfa","name":"Lexus LFA","sound":"v10","idleRpm":1050,"redlineRpm":9000,"pitch":1.15},
    {"id":"f812","name":"Ferrari 812 Superfast","sound":"v12","idleRpm":950,"redlineRpm":8900,"pitch":1.05},
    {"id":"bentley","name":"Bentley Continental GT","sound":"w12","idleRpm":700,"redlineRpm":6500,"pitch":0.9},
    {"id":"chiron","name":"Bugatti Chiron","sound":"w16","idleRpm":750,"redlineRpm":6700,"pitch":0.9},
    {"id":"m3","name":"BMW M3","sound":"i6","idleRpm":750,"redlineRpm":7200,"pitch":1},
    {"id":"supra","name":"Toyota Supra","sound":"i6","idleRpm":750,"redlineRpm":6500,"pitch":0.95},
    {"id":"gtr","name":"Nissan GT-R","sound":"v6","idleRpm":750,"redlineRpm":7100,"pitch":1},
    {"id":"rs3","name":"Audi RS3","sound":"i5","idleRpm":800,"redlineRpm":7000,"pitch":1},
    {"id":"type_r","name":"Honda Civic Type R","sound":"i4","idleRpm":800,"redlineRpm":7000,"pitch":1.05},
    {"id":"s2000","name":"Honda S2000 (AP1)","sound":"i4","idleRpm":900,"redlineRpm":9000,"pitch":1.1},
    {"id":"wrx","name":"Subaru WRX STI","sound":"flat4","idleRpm":800,"redlineRpm":6700,"pitch":1},
    {"id":"rx7","name":"Mazda RX-7","sound":"rotary","idleRpm":900,"redlineRpm":8000,"pitch":1},
    {"id":"fiesta","name":"Ford Fiesta ST","sound":"i3","idleRpm":850,"redlineRpm":6500,"pitch":1},
    {"id":"pickup","name":"Diesel pickup truck","sound":"diesel","idleRpm":650,"redlineRpm":3500,"pitch":1},
    {"id":"r1","name":"Yamaha R1","sound":"i4_bike","idleRpm":1300,"redlineRpm":14500,"pitch":1},
    {"id":"cruiser","name":"Cruiser motorbike","sound":"vtwin","idleRpm":900,"redlineRpm":5500,"pitch":1},
    {"id":"dirt","name":"Dirt bike","sound":"single","idleRpm":2000,"redlineRpm":14000,"pitch":1.1},
    {"id":"tesla","name":"Tesla Model S","sound":"electric","idleRpm":0,"redlineRpm":18000,"pitch":1},
  ],
};

// ---- end of engineSounds.json --------------------------------------------------------------------------------

export const ENGINE_SOUNDS: readonly EngineSound[] = ENGINE_TABLE.sounds;
export const ENGINE_PRESETS: readonly EnginePresetBuiltIn[] = ENGINE_TABLE.presets;
export const ENGINE_LIMITS: EngineLimits = ENGINE_TABLE.limits;
export const ENGINE_SOUND_IDS: readonly EngineSoundId[] = ENGINE_SOUNDS.map((s) => s.id);

const BY_ID = new Map<string, EngineSound>(ENGINE_SOUNDS.map((s) => [s.id, s]));

/** The built-in engine of this id; an unknown id gets the V8 muscle sound (the fallback everywhere). */
export function engineSound(id: string): EngineSound {
  return BY_ID.get(id) ?? BY_ID.get("v8_cross")!;
}

export const isEngineSoundId = (id: unknown): id is EngineSoundId => typeof id === "string" && BY_ID.has(id);

/** "9,000 RPM" */
export function rpmWords(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  return `${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",").replace(/^/, v < 0 ? "-" : "")} RPM`;
}

/** The rev the play buttons play (4 s: idle, up to the redline, hold, back down), as [seconds, rpm] points. */
export function previewCurve(spec: Pick<VehicleEngine, "idleRpm" | "redlineRpm">): [number, number][] {
  return ENGINE_TABLE.preview.map(([t, at]) => [t, at === "idle" ? spec.idleRpm : spec.redlineRpm]);
}

/** The preview's length in seconds. */
export const PREVIEW_SECONDS: number = ENGINE_TABLE.preview[ENGINE_TABLE.preview.length - 1]![0];

const ENGINE_KEYS = new Set(["sound", "ownSoundId", "idleRpm", "redlineRpm", "pitch", "presetId", "gearbox"]);
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The first problem with a vehicle's engine as one short, plain sentence, or null when it is fine. */
export function checkEngine(value: unknown): string | null {
  const L = ENGINE_LIMITS;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "Pick an engine.";
  const e = value as Record<string, unknown>;
  const extra = Object.keys(e).find((k) => !ENGINE_KEYS.has(k));
  if (extra !== undefined) return `The engine has a part it does not know: "${extra.slice(0, 40)}".`;
  if (!isEngineSoundId(e.sound)) return "Pick an engine from the list.";
  if (e.ownSoundId !== undefined && (typeof e.ownSoundId !== "string" || !ULID.test(e.ownSoundId))) return "That sound file is not one of yours. Pick it again.";
  if (e.presetId !== undefined && (typeof e.presetId !== "string" || !e.presetId || e.presetId.length > 64)) return "That rev preset is not in the list. Pick it again.";
  if (!isInt(e.idleRpm) || e.idleRpm < L.idleMin || e.idleRpm > L.idleMax) return `Idle must be a whole number from ${rpmWords(L.idleMin)} to ${rpmWords(L.idleMax)}.`;
  if (!isInt(e.redlineRpm) || e.redlineRpm < L.redlineMin || e.redlineRpm > L.redlineMax) return `The redline must be a whole number from ${rpmWords(L.redlineMin)} to ${rpmWords(L.redlineMax)}.`;
  if (e.redlineRpm < e.idleRpm + L.gapMin) return `The redline must be at least ${rpmWords(L.gapMin)} above idle.`;
  if (!isNum(e.pitch) || e.pitch < L.pitchMin || e.pitch > L.pitchMax) return `Pitch must be a number from ${L.pitchMin} to ${L.pitchMax}.`;
  if (e.gearbox !== undefined) return checkGearbox(e.gearbox, e.redlineRpm);
  return null;
}

// ---- the gearbox (§45.56): drive.ts turns a car's drive into rpm with it ------------------------------------

/** What a car's own gearbox may be (More details in the vehicle editor; the API and the agent check the same). */
export const GEARBOX_LIMITS = { gearsMin: 1, gearsMax: 10, ratioMin: 0.3, ratioMax: 6, finalMin: 1, finalMax: 12, tyreMin: 1.2, tyreMax: 3, shiftMin: 1000 } as const;

/** A whole gearbox, every part filled in. */
export interface Gearbox {
  /** 1st gear first, strictly decreasing */
  ratios: number[];
  finalDrive: number;
  /** tyre circumference, metres */
  tyreM: number;
  /** the rpm a full-throttle upshift happens at */
  shiftRpm: number;
  /** the hardest acceleration in 1st gear, m/s² (by family; not a setting) */
  aMax: number;
  /** an electric motor: one gear, no idle, no shifts, no pops */
  electric: boolean;
}

interface GearboxDefault {
  ratios: number[];
  finalDrive: number;
  tyreM: number;
  aMax: number;
}

/** The usual gearbox of each engine family (a car's by its redline). */
export const GEARBOX_DEFAULTS: { carLow: GearboxDefault; carHigh: GearboxDefault; truck: GearboxDefault; motorbike: GearboxDefault; electric: GearboxDefault } = {
  carLow: { ratios: [3.6, 2.2, 1.5, 1.15, 0.92, 0.75], finalDrive: 3.7, tyreM: 2.0, aMax: 6 },
  carHigh: { ratios: [3.9, 2.6, 1.9, 1.5, 1.2, 1.0, 0.85], finalDrive: 3.9, tyreM: 2.05, aMax: 8 },
  truck: { ratios: [4.7, 2.9, 1.8, 1.3, 1.0, 0.8], finalDrive: 3.9, tyreM: 2.4, aMax: 3 },
  motorbike: { ratios: [2.8, 2.0, 1.6, 1.35, 1.2, 1.08], finalDrive: 6.0, tyreM: 1.9, aMax: 7 },
  electric: { ratios: [9.0], finalDrive: 1.0, tyreM: 2.1, aMax: 9 },
};

/** The usual shift point: 97 % of the redline to the nearest 100, never below idle + 1,000 (nor above the redline). */
export function defaultShiftRpm(spec: Pick<VehicleEngine, "idleRpm" | "redlineRpm">): number {
  return Math.min(spec.redlineRpm, Math.max(spec.idleRpm + 1000, Math.round((0.97 * spec.redlineRpm) / 100) * 100));
}

const goodRatios = (r: unknown): r is number[] => {
  const G = GEARBOX_LIMITS;
  if (!Array.isArray(r) || r.length < G.gearsMin || r.length > G.gearsMax) return false;
  for (let k = 0; k < r.length; k += 1) {
    const v = r[k] as unknown;
    if (!isNum(v) || v < G.ratioMin || v > G.ratioMax) return false;
    if (k > 0 && v >= (r[k - 1] as number)) return false;
  }
  return true;
};

/** The car's whole gearbox: its own parts where it has good ones, else the usual ones for its family and redline. */
export function gearboxFor(spec: Pick<VehicleEngine, "sound" | "idleRpm" | "redlineRpm"> & Partial<VehicleEngine>): Gearbox {
  const G = GEARBOX_LIMITS;
  const family = engineSound(spec.sound).family;
  const d = family === "car" ? (spec.redlineRpm >= 8000 ? GEARBOX_DEFAULTS.carHigh : GEARBOX_DEFAULTS.carLow) : GEARBOX_DEFAULTS[family];
  const own = spec.gearbox ?? {};
  const ratios = goodRatios(own.ratios) ? [...own.ratios] : [...d.ratios];
  const finalDrive = isNum(own.finalDrive) && own.finalDrive >= G.finalMin && own.finalDrive <= G.finalMax ? own.finalDrive : d.finalDrive;
  const tyreM = isNum(own.tyreM) && own.tyreM >= G.tyreMin && own.tyreM <= G.tyreMax ? own.tyreM : d.tyreM;
  const shiftRpm = isNum(own.shiftRpm) && own.shiftRpm >= G.shiftMin && own.shiftRpm <= spec.redlineRpm ? own.shiftRpm : defaultShiftRpm(spec);
  const electric = family === "electric";
  return { ratios: electric ? ratios.slice(0, 1) : ratios, finalDrive, tyreM, shiftRpm, aMax: d.aMax, electric };
}

const GEARBOX_KEYS = new Set(["ratios", "finalDrive", "tyreM", "shiftRpm"]);

/** The first problem with a car's own gearbox as one short sentence, or null when it is fine. */
export function checkGearbox(value: unknown, redlineRpm: number): string | null {
  const G = GEARBOX_LIMITS;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "The gearbox is not right. Tap Use the usual ones.";
  const g = value as Record<string, unknown>;
  const extra = Object.keys(g).find((k) => !GEARBOX_KEYS.has(k));
  if (extra !== undefined) return `The gearbox has a part it does not know: "${extra.slice(0, 40)}".`;
  if (g.ratios !== undefined && !goodRatios(g.ratios)) return `Gear ratios must be ${G.gearsMin} to ${G.gearsMax} numbers from ${G.ratioMin} to ${G.ratioMax}, each smaller than the one before.`;
  if (g.finalDrive !== undefined && (!isNum(g.finalDrive) || g.finalDrive < G.finalMin || g.finalDrive > G.finalMax)) return `Final drive must be a number from ${G.finalMin} to ${G.finalMax}.`;
  if (g.tyreM !== undefined && (!isNum(g.tyreM) || g.tyreM < G.tyreMin || g.tyreM > G.tyreMax)) return `Wheel size must be a number from ${G.tyreMin} to ${G.tyreMax} m.`;
  if (g.shiftRpm !== undefined && (!isInt(g.shiftRpm) || g.shiftRpm < G.shiftMin || g.shiftRpm > redlineRpm)) return `Shift at must be a whole number from ${rpmWords(G.shiftMin)} to the redline (${rpmWords(redlineRpm)}).`;
  return null;
}
