// Clips Funded mock: engine sounds (§45.54), in memory. The owner's own engine sounds (ENGSND#), own rev presets
// (ENGPRE#) and the built-in engines and presets they hid (ENGLIB), with the API's rules and words: ≤ 30 sounds,
// ≤ 50 presets, files ≤ 500 MB of the listed sound types, names 1..40, idle 0..3000, redline 1500..20000 and at least
// 1,000 RPM above idle, pitch 0.5..2, versions that must match. An uploaded file goes through a pretend presigned PUT
// (mock://, which api/upload.ts plays out); once complete its `url` is a small made-up engine loop (a WAV object URL),
// since the practice app never sees the file itself (the page plays the file it just sent from its own copy).
// Round 2: sound and video files up to 500 MB; complete (and checkEngineSound) start a pretend check that ends after
// CHECK_MS on the next list: ready with 3 steady bands made by the engine synth at 900, 3,000 and 6,000 RPM (WAV
// object URLs), or a problem when the file's name says so ("wind" too_windy, "short" too_short, "silent" no_audio).
// Round 3 (§45.56): an sfx-kind sound's check ends ready with one short sound (a made-up 0.4 s chirp: its `url`, as
// the API gives an sfx sound's checked sfx.wav);
// ENGLIB's ownFor (slot → own soundId, the kinds must match) and names (slot → 1..40) are saved with the version, and
// deleting an own sound frees its slots (the version goes up).
import table from "../../engine/engineSounds.json";
import { CATALOG } from "../../engine/catalog.ts";
import { renderEngine, SR } from "../../engine/engineSynth.ts";
import type { EngineSoundId } from "../../engine/types.ts";
import type { EngineLibrary, EngineLibraryBody, EnginePreset, EngineSlot, EnginePresetBody, EngineSoundBand, EngineSoundProblem, OwnEngineSound, StoriesApi } from "../types.ts";
import { delay, type MockStore } from "./store.ts";
import { clone, fail, guardWs, iso, mockId } from "./stories.ts";

export const KEYS = [
  "listEngineSounds",
  "engineSoundUpload",
  "engineSoundComplete",
  "checkEngineSound",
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
const SFX_IDS = new Set<string>(CATALOG.sfx.map((e) => e.id));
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
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-m4v": "m4v",
  "video/x-matroska": "mkv",
};
/** the most one video may be: 500 MB (a sound file: limits.ownBytes, also 500 MB) */
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
/** how long the pretend check takes */
let checkMs = 1500;
/** For tests: how long the pretend check takes. */
export function setCheckMsForTests(ms: number): void {
  checkMs = ms;
}

export const WORDS = {
  tooBig: "That file is too big. Pick one under 500 MB.",
  videoTooBig: "That file is too big. Pick one under 500 MB.",
  badType: "Pick a sound or video file: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, MOV, MKV or WebM.",
  stillChecking: "Still checking this sound. Try again in a moment.",
  noAudioAgain: "That video has no sound. Delete it and add another one.",
  fullSounds: "You have 30 sounds. Delete one first.",
  fullPresets: "You have 50 presets. Delete one first.",
  gap: "The redline must be at least 1,000 RPM above idle.",
  name: "Give it a name (up to 40 letters).",
  changed: "It changed somewhere else. Look again and try once more.",
  soundGone: "That sound is gone.",
  presetGone: "That preset is gone.",
  notSent: "That file didn't arrive. Try again.",
  badSlot: "Pick a sound from the list.",
  wrongKind: "That file is for another kind of sound.",
} as const;

interface EngineState {
  sounds: OwnEngineSound[];
  presets: EnginePreset[];
  hiddenSounds: EngineSoundId[];
  hiddenPresets: string[];
  ownFor: Partial<Record<EngineSlot, string>>;
  names: Partial<Record<EngineSlot, string>>;
  version: number;
}

const states = new WeakMap<MockStore, Map<string, EngineState>>();
/** each sound's file name and when its pretend check started (by sound id) */
const sent = new Map<string, { filename: string; startedAt: number }>();

function state(store: MockStore, ws: string): EngineState {
  let all = states.get(store);
  if (!all) states.set(store, (all = new Map()));
  let s = all.get(ws);
  if (!s) all.set(ws, (s = { sounds: [], presets: [], hiddenSounds: [], hiddenPresets: [], ownFor: {}, names: {}, version: 0 }));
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

/** "It revs from … to … RPM": both or neither, 0..20000, to above from. */
function hints(from: unknown, to: unknown): { hintFromRpm?: number; hintToRpm?: number } {
  if (from === undefined && to === undefined) return {};
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 20000;
  if (!ok(from) || !ok(to) || to <= from) bad("It revs from: give both numbers, the second one higher.");
  return { hintFromRpm: from, hintToRpm: to };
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

/** 48 kHz mono 16-bit WAV of `x`, as an object URL (a mock:// address without Blob URLs). */
function wavUrl(x: Float32Array, name: string): string {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" || typeof Blob === "undefined") return `mock://stories/engine-sounds/${name}.wav`;
  const n = x.length;
  const data = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (o: number, t: string) => [...t].forEach((ch, i) => data.setUint8(o + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  data.setUint32(4, 36 + n * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, SR, true);
  data.setUint32(28, SR * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  text(36, "data");
  data.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) data.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i]!)) * 32767), true);
  return URL.createObjectURL(new Blob([data.buffer], { type: "audio/wav" }));
}

/** A made-up short sound effect: a 0.4 s chirp that falls away. */
function fakeSfx(seed: number): Float32Array {
  const n = Math.round(SR * 0.4);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    x[i] = 0.9 * Math.exp(-t * 8) * Math.sin(2 * Math.PI * (500 + (seed % 5) * 120) * t * (1 + t));
  }
  return x;
}

/** Whether a slot names a built-in sound: "engine:{id}" or "sfx:{id}". */
export function isSlot(v: string): v is EngineSlot {
  const [kind, id] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
  return (kind === "engine" && SOUND_IDS.has(id)) || (kind === "sfx" && SFX_IDS.has(id));
}

const BAND_RPMS = [900, 3000, 6000] as const;
const BAND_SECONDS = 1;

/** The pretend check's answer for this file name: a problem, or 3 steady bands. */
function checked(x: OwnEngineSound, filename: string): NonNullable<OwnEngineSound["check"]> {
  const n = filename.toLowerCase();
  const problem: EngineSoundProblem | null = n.includes("wind") ? "too_windy" : n.includes("short") ? "too_short" : n.includes("silent") ? "no_audio" : null;
  const checkedAt = iso();
  if (problem) return { status: "problem", problem, checkedAt };
  if (x.kind === "sfx") {
    if (x.url?.startsWith("blob:")) URL.revokeObjectURL(x.url);
    x.url = wavUrl(fakeSfx(x.soundId.length + x.name.length), `${x.soundId}-sfx`);
    return { status: "ready", sfxKey: `ws/mock/engine-sounds/${x.soundId}/sfx.wav`, seconds: 0.4, checkedAt };
  }
  const bands: EngineSoundBand[] = BAND_RPMS.map((rpm, k) => ({
    rpm,
    key: `ws/mock/engine-sounds/${x.soundId}/band-${k}.wav`,
    seconds: BAND_SECONDS,
    url: wavUrl(renderEngine({ sound: x.like, idleRpm: 0, redlineRpm: 9000, pitch: 1 }, [[0, rpm]], BAND_SECONDS, 7 + k), `${x.soundId}-band-${k}`),
  }));
  return { status: "ready", bands, rpmMin: BAND_RPMS[0], rpmMax: BAND_RPMS[BAND_RPMS.length - 1]!, single: false, checkedAt };
}

/** Starts the pretend check (the old band links go). */
function startCheck(x: OwnEngineSound): void {
  for (const b of x.check?.bands ?? []) if (b.url?.startsWith("blob:")) URL.revokeObjectURL(b.url);
  const was = sent.get(x.soundId);
  sent.set(x.soundId, { filename: was?.filename ?? x.name, startedAt: Date.now() });
  x.check = { status: "checking", taskId: mockId() };
}

/** Ends every pretend check whose time is up (as the API settles them from their tasks on a list). */
function settleChecks(s: EngineState): void {
  for (const x of s.sounds) {
    if (x.check?.status !== "checking") continue;
    const at = sent.get(x.soundId);
    // one put straight into the store (a test) has no pretend task: it stays checking
    if (!at || Date.now() - at.startedAt < checkMs) continue;
    x.check = checked(x, at.filename);
  }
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

/** ENGLIB's ownFor as sent: known slots, own sounds of this workspace, of the slot's kind. */
function ownForFrom(s: EngineState, v: unknown): Partial<Record<EngineSlot, string>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) bad(WORDS.badSlot);
  const out: Partial<Record<EngineSlot, string>> = {};
  for (const [slot, id] of Object.entries(v as Record<string, unknown>)) {
    if (!isSlot(slot)) bad(WORDS.badSlot);
    const x = typeof id === "string" ? s.sounds.find((y) => y.soundId === id) : undefined;
    if (!x) bad(WORDS.soundGone);
    if ((x.kind ?? "engine") !== (slot.startsWith("sfx:") ? "sfx" : "engine")) bad(WORDS.wrongKind);
    out[slot] = x.soundId;
  }
  return out;
}

/** ENGLIB's names as sent: known slots, names 1..40. */
function namesFrom(v: unknown): Partial<Record<EngineSlot, string>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) bad(WORDS.badSlot);
  const out: Partial<Record<EngineSlot, string>> = {};
  for (const [slot, name] of Object.entries(v as Record<string, unknown>)) {
    if (!isSlot(slot)) bad(WORDS.badSlot);
    out[slot] = cleanName(name);
  }
  return out;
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
      settleChecks(s);
      const lib: EngineLibrary = {
        // half-sent ones too (status "uploading"), as the API lists them; only ready ones have a play link
        sounds: s.sounds,
        presets: s.presets,
        hiddenSounds: s.hiddenSounds,
        hiddenPresets: s.hiddenPresets,
        ownFor: s.ownFor,
        names: s.names,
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
      if (body.contentType.startsWith("video/")) {
        if (body.size > VIDEO_MAX_BYTES) fail(413, "too_large", WORDS.videoTooBig);
      } else if (body.size > L.ownBytes) fail(413, "too_large", WORDS.tooBig);
      if (s.sounds.length >= L.ownSounds) fail(409, "conflict", WORDS.fullSounds);
      const name = cleanName(body.name);
      const rpm = body.recordedRpm === undefined ? 1000 : recordedRpm(body.recordedRpm);
      const like = body.like === undefined ? "v8_cross" : soundId(body.like);
      const hint = hints(body.hintFromRpm, body.hintToRpm);
      if (body.kind !== undefined && body.kind !== "engine" && body.kind !== "sfx") bad(WORDS.badSlot);
      const id = mockId();
      sent.set(id, { filename: body.filename, startedAt: 0 });
      const now = iso();
      const sound: OwnEngineSound = {
        soundId: id,
        name,
        recordedRpm: rpm,
        like,
        contentType: body.contentType,
        bytes: body.size,
        source: body.contentType.startsWith("video/") ? "video" : "audio",
        ...hint,
        ...(body.kind === "sfx" ? { kind: "sfx" as const } : {}),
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
        startCheck(x);
        x.version += 1;
        x.updatedAt = iso();
      }
      return clone(x);
    },
    async checkEngineSound(ws, id) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const x = findSound(s, id);
      if (x.status !== "ready") fail(409, "conflict", WORDS.notSent);
      settleChecks(s);
      if (x.check?.status === "checking") fail(409, "conflict", WORDS.stillChecking);
      if (x.check?.status === "problem" && x.check.problem === "no_audio" && (x.source === "video" || x.contentType.startsWith("video/"))) fail(409, "conflict", WORDS.noAudioAgain);
      startCheck(x);
      x.version += 1;
      x.updatedAt = iso();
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
      if (body.hintFromRpm !== undefined || body.hintToRpm !== undefined) {
        delete x.hintFromRpm;
        delete x.hintToRpm;
        if (body.hintFromRpm !== null || body.hintToRpm !== null) Object.assign(x, hints(body.hintFromRpm ?? undefined, body.hintToRpm ?? undefined));
      }
      Object.assign(x, { name, recordedRpm: rpm, like, version: x.version + 1, updatedAt: iso() });
      return clone(x);
    },
    async deleteEngineSound(ws, id) {
      guardWs(store, ws);
      await delay(80);
      const s = state(store, ws);
      const x = findSound(s, id);
      if (x.url?.startsWith("blob:")) URL.revokeObjectURL(x.url);
      for (const b of x.check?.bands ?? []) if (b.url?.startsWith("blob:")) URL.revokeObjectURL(b.url);
      sent.delete(x.soundId);
      s.sounds = s.sounds.filter((v) => v !== x);
      // its slots are freed in the same go (the built-in sound plays again)
      const freed = Object.entries(s.ownFor).filter(([, v]) => v === x.soundId);
      if (freed.length) {
        for (const [slot] of freed) delete s.ownFor[slot as EngineSlot];
        s.version += 1;
      }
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
      const ownFor = body.ownFor === undefined ? s.ownFor : ownForFrom(s, body.ownFor);
      const names = body.names === undefined ? s.names : namesFrom(body.names);
      s.hiddenSounds = [...new Set(body.hiddenSounds)];
      s.hiddenPresets = [...new Set(body.hiddenPresets)];
      s.ownFor = ownFor;
      s.names = names;
      s.version += 1;
      const out: EngineLibraryBody = { hiddenSounds: [...s.hiddenSounds], hiddenPresets: [...s.hiddenPresets], ownFor: { ...s.ownFor }, names: { ...s.names }, version: s.version };
      return out;
    },
  };
}
