// Clips Funded mock: engine sounds (§45.54), in memory. The owner's own engine sounds (ENGSND#), own rev presets
// (ENGPRE#) and the built-in engines and presets they hid (ENGLIB), with the API's rules and words: ≤ 30 sounds,
// ≤ 50 presets, files ≤ 15 MB of the listed sound types, names 1..40, idle 0..3000, redline 1500..20000 and at least
// 1,000 RPM above idle, pitch 0.5..2, versions that must match. An uploaded file goes through a pretend presigned PUT
// (mock://, which api/upload.ts plays out); once complete its `url` is a small made-up engine loop (a WAV object URL),
// since the practice app never sees the file itself (the page plays the file it just sent from its own copy).
import table from "../../engine/engineSounds.json";
import type { EngineSoundId } from "../../engine/types.ts";
import type { EngineLibrary, EnginePreset, EnginePresetBody, OwnEngineSound, StoriesApi } from "../types.ts";
import { delay, type MockStore } from "./store.ts";
import { clone, fail, guardWs, iso, mockId } from "./stories.ts";

export const KEYS = [
  "listEngineSounds",
  "engineSoundUpload",
  "engineSoundComplete",
  "updateEngineSound",
  "deleteEngineSound",
  "createEnginePreset",
  "updateEnginePreset",
  "deleteEnginePreset",
  "saveEngineLibrary",
] as const;

const L = table.limits;
const SOUND_IDS = new Set<string>(table.sounds.map((s) => s.id));
const PRESET_IDS = new Set<string>(table.presets.map((p) => p.id));
const TYPES: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/flac": "flac",
};

export const WORDS = {
  tooBig: "That sound file is too big. Pick one under 15 MB.",
  badType: "Pick an MP3, WAV, M4A, AAC, OGG, WebM or FLAC sound.",
  fullSounds: "You have 30 sounds. Delete one first.",
  fullPresets: "You have 50 presets. Delete one first.",
  gap: "The redline must be at least 1,000 RPM above idle.",
  name: "Give it a name (up to 40 letters).",
  changed: "It changed somewhere else. Look again and try once more.",
  soundGone: "That sound is gone.",
  presetGone: "That preset is gone.",
  notSent: "That file didn't arrive. Try again.",
} as const;

interface EngineState {
  sounds: OwnEngineSound[];
  presets: EnginePreset[];
  hiddenSounds: EngineSoundId[];
  hiddenPresets: string[];
  version: number;
}

const states = new WeakMap<MockStore, Map<string, EngineState>>();

function state(store: MockStore, ws: string): EngineState {
  let all = states.get(store);
  if (!all) states.set(store, (all = new Map()));
  let s = all.get(ws);
  if (!s) all.set(ws, (s = { sounds: [], presets: [], hiddenSounds: [], hiddenPresets: [], version: 0 }));
  return s;
}

/** For tests: the in-memory engine library of one workspace. */
export function engineState(store: MockStore, ws: string): EngineState {
  return state(store, ws);
}

function bad(message: string): never {
  fail(400, "bad_request", message);
}

function cleanName(v: unknown): string {
  const n = typeof v === "string" ? v.trim() : "";
  if (!n || n.length > L.nameMax) bad(WORDS.name);
  return n;
}

function soundId(v: unknown): EngineSoundId {
  if (typeof v !== "string" || !SOUND_IDS.has(v)) bad("Pick an engine from the list.");
  return v as EngineSoundId;
}

function recordedRpm(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 300 || v > 20000) bad("Recorded RPM: pick 300 to 20,000.");
  return v;
}

function rpms(idle: unknown, red: unknown, pitch: unknown): { idleRpm: number; redlineRpm: number; pitch: number } {
  if (typeof idle !== "number" || !Number.isInteger(idle) || idle < L.idleMin || idle > L.idleMax) bad("Idle RPM: pick 0 to 3,000.");
  if (typeof red !== "number" || !Number.isInteger(red) || red < L.redlineMin || red > L.redlineMax) bad("Redline RPM: pick 1,500 to 20,000.");
  if (red < idle + L.gapMin) bad(WORDS.gap);
  if (typeof pitch !== "number" || !Number.isFinite(pitch) || pitch < L.pitchMin || pitch > L.pitchMax) bad("Pitch: pick from Deeper to Higher.");
  return { idleRpm: idle, redlineRpm: red, pitch };
}

/** A short made-up engine loop as a WAV object URL (a buzzy 1 s at 1,000 RPM), or a mock:// address without Blob URLs. */
function fakeLoop(seed: number): string {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof Blob === "undefined") return `mock://stories/engine-sounds/${seed}`;
  const sr = 24000;
  const n = sr;
  const data = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (o: number, t: string) => [...t].forEach((ch, i) => data.setUint8(o + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  data.setUint32(4, 36 + n * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, sr, true);
  data.setUint32(28, sr * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  text(36, "data");
  data.setUint32(40, n * 2, true);
  const pulse = 1000 / 60 / 2 * 8; // a V8 at 1,000 RPM: 4 pulses per crank turn
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const age = (t * pulse) % 1;
    const v = Math.exp(-age * 6) * Math.sin(2 * Math.PI * (90 + (seed % 7) * 10) * (age / pulse)) * 0.6;
    data.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true);
  }
  return URL.createObjectURL(new Blob([data.buffer], { type: "audio/wav" }));
}

function findSound(s: EngineState, id: string): OwnEngineSound {
  const x = s.sounds.find((v) => v.soundId === id);
  if (!x) fail(404, "not_found", WORDS.soundGone);
  return x;
}

function findPreset(s: EngineState, id: string): EnginePreset {
  const x = s.presets.find((v) => v.presetId === id);
  if (!x) fail(404, "not_found", WORDS.presetGone);
  return x;
}

function checkVersion(have: number, given: unknown): void {
  if (given !== have) fail(409, "conflict", WORDS.changed);
}

function presetFrom(s: EngineState, b: Partial<Omit<EnginePresetBody, "ownSoundId">> & { ownSoundId?: string | null }, base?: EnginePreset): Omit<EnginePreset, "presetId" | "version" | "createdAt" | "updatedAt"> {
  const name = cleanName(b.name ?? base?.name);
  const sound = soundId(b.sound ?? base?.sound);
  // `ownSoundId: null` takes it off (as the API's preset_patch); left out, the stored one stays
  const own = "ownSoundId" in b ? b.ownSoundId : base?.ownSoundId;
  if (own !== undefined && own !== null) {
    if (typeof own !== "string" || !s.sounds.some((x) => x.soundId === own)) bad(WORDS.soundGone);
  }
  const r = rpms(b.idleRpm ?? base?.idleRpm, b.redlineRpm ?? base?.redlineRpm, b.pitch ?? base?.pitch);
  return { name, sound, ...(own ? { ownSoundId: own } : {}), ...r };
}

export function seed(): void {
  // Nothing to seed: the library starts with the built-in engines and presets only.
}

export function api(store: MockStore): Pick<StoriesApi, (typeof KEYS)[number]> {
  return {
    async listEngineSounds(ws) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const lib: EngineLibrary = {
        // half-sent ones too (status "uploading"), as the API lists them; only ready ones have a play link
        sounds: s.sounds,
        presets: s.presets,
        hiddenSounds: s.hiddenSounds,
        hiddenPresets: s.hiddenPresets,
        version: s.version,
      };
      return clone(lib);
    },
    async engineSoundUpload(ws, body) {
      guardWs(store, ws);
      await delay(120);
      const s = state(store, ws);
      const ext = TYPES[body.contentType];
      if (!ext) bad(WORDS.badType);
      if (!Number.isInteger(body.size) || body.size <= 0) bad(WORDS.badType);
      if (body.size > L.ownBytes) fail(413, "too_large", WORDS.tooBig);
      if (s.sounds.length >= L.ownSounds) fail(409, "conflict", WORDS.fullSounds);
      const name = cleanName(body.name);
      const rpm = body.recordedRpm === undefined ? 1000 : recordedRpm(body.recordedRpm);
      const like = body.like === undefined ? "v8_cross" : soundId(body.like);
      const id = mockId();
      const now = iso();
      const sound: OwnEngineSound = {
        soundId: id,
        name,
        recordedRpm: rpm,
        like,
        contentType: body.contentType,
        bytes: body.size,
        status: "uploading",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      s.sounds.push(sound);
      return { sound: clone(sound), uploadUrl: `mock://stories/engine-sounds/${id}.${ext}`, headers: { "Content-Type": body.contentType } };
    },
    async engineSoundComplete(ws, id) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const x = findSound(s, id);
      if (x.status !== "ready") {
        x.status = "ready";
        x.url = fakeLoop(s.sounds.indexOf(x) + 1);
        x.version += 1;
        x.updatedAt = iso();
      }
      return clone(x);
    },
    async updateEngineSound(ws, id, body) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const x = findSound(s, id);
      checkVersion(x.version, body.version);
      const name = body.name === undefined ? x.name : cleanName(body.name);
      const rpm = body.recordedRpm === undefined ? x.recordedRpm : recordedRpm(body.recordedRpm);
      const like = body.like === undefined ? x.like : soundId(body.like);
      Object.assign(x, { name, recordedRpm: rpm, like, version: x.version + 1, updatedAt: iso() });
      return clone(x);
    },
    async deleteEngineSound(ws, id) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const x = findSound(s, id);
      if (x.url?.startsWith("blob:")) URL.revokeObjectURL(x.url);
      s.sounds = s.sounds.filter((v) => v !== x);
    },
    async createEnginePreset(ws, body) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      if (s.presets.length >= L.presets) fail(409, "conflict", WORDS.fullPresets);
      const now = iso();
      const p: EnginePreset = { presetId: mockId(), ...presetFrom(s, body), version: 1, createdAt: now, updatedAt: now };
      s.presets.push(p);
      return clone(p);
    },
    async updateEnginePreset(ws, id, body) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const p = findPreset(s, id);
      checkVersion(p.version, body.version);
      const next = presetFrom(s, body, p);
      const kept = { presetId: p.presetId, createdAt: p.createdAt };
      for (const k of Object.keys(p)) delete (p as unknown as Record<string, unknown>)[k];
      Object.assign(p, kept, next, { version: (body.version as number) + 1, updatedAt: iso() });
      return clone(p);
    },
    async deleteEnginePreset(ws, id) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const p = findPreset(s, id);
      s.presets = s.presets.filter((v) => v !== p);
    },
    async saveEngineLibrary(ws, body) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      checkVersion(s.version, body.version);
      if (!Array.isArray(body.hiddenSounds) || body.hiddenSounds.some((v) => !SOUND_IDS.has(v))) bad("Pick engines from the list.");
      if (!Array.isArray(body.hiddenPresets) || body.hiddenPresets.some((v) => !PRESET_IDS.has(v))) bad("Pick presets from the list.");
      s.hiddenSounds = [...new Set(body.hiddenSounds)];
      s.hiddenPresets = [...new Set(body.hiddenPresets)];
      s.version += 1;
      return { hiddenSounds: [...s.hiddenSounds], hiddenPresets: [...s.hiddenPresets], version: s.version };
    },
  };
}
