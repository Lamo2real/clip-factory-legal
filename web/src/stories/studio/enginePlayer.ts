// The engine sounds' play buttons (docs/CONTRACTS.md §45.54): one rev (idle, up to the redline, hold, back down) made
// here by the engine synth (engine/engineSynth.ts, the same sums the videos' mixer does) into a 48 kHz AudioBuffer and
// played through one AudioContext of this file's own, made and resumed inside the tap (iOS needs that). The owner's
// own recordings are fetched from their link (or read from the file just sent), decoded and resampled to 48 kHz once.
// One rev plays at a time; a second tap on the same button stops it. Clips Funded's Sounds switch turns it off, and
// none plays while Clip Factory is on screen (the same rules as samples.ts, whose sample it stops first).
// Round 2: an own sound the agent's check made ready has steady loops per RPM band; every band is fetched, decoded
// and resampled to 48 kHz once, and the rev is made by the band sampler (engine/engineBands.ts, as the videos are).
// Round 3 (§45.56): "Hear a launch" plays the drive's launch (engine/drive.ts launchDemo: idle, launch, three
// upshifts, brake to a stop) with the car's engine, RPMs, pitch and gearbox instead of the plain rev. A built-in
// engine the owner replaced is played by the caller passing the replacement (EngineSoundLib heardEngine).
import { useEffect, useSyncExternalStore } from "react";
import { isMock } from "../../lib/config.ts";
import { launchDemo } from "../engine/drive.ts";
import { renderBands, type EngineBandSamples } from "../engine/engineBands.ts";
import { PREVIEW_SECONDS, previewCurve } from "../engine/engineSounds.ts";
import { renderEngine, SR, type DriveSound, type OwnEngineSamples } from "../engine/engineSynth.ts";
import type { VehicleEngine } from "../engine/types.ts";
import { useAppActive } from "../pane.tsx";
import { useStoriesDevicePrefs } from "../prefs.ts";
import { hearState, stopSample, type HearState } from "./samples.ts";

/** An own sound the player can load: its id, its link (ready ones) and the RPM it was recorded at. */
export interface OwnSoundRef {
  soundId: string;
  url?: string;
  recordedRpm: number;
  /** the play link got again (it lasts an hour): `force` after a link that failed */
  fresh?: (force: boolean) => Promise<string | undefined>;
  /** the check's steady loops (a ready check): played by the band sampler instead of the one file */
  bands?: { rpm: number; url?: string }[];
  /** names this set of bands (a new check makes new ones) */
  bandsKey?: string;
  /** the band links got again (they last an hour) */
  freshBands?: (force: boolean) => Promise<{ rpm: number; url?: string }[] | undefined>;
}

export interface EngineLogEntry {
  at: number;
  key: string;
  action: "play" | "stop" | "off" | "error";
}

declare global {
  interface Window {
    /** Test hook: every rev played, stopped, refused or failed, in order. */
    __cfEngineLog?: EngineLogEntry[];
  }
}

function log(key: string, action: EngineLogEntry["action"]): void {
  if (typeof window === "undefined" || !(isMock || import.meta.env.DEV || import.meta.env.MODE === "test")) return;
  const list = (window.__cfEngineLog ??= []);
  list.push({ at: Math.round(performance.now()), key, action });
  if (list.length > 200) list.splice(0, list.length - 200);
}

interface Now {
  key: string;
  token: number;
  source: AudioBufferSourceNode | null;
}

let ctx: AudioContext | null = null;
let now: Now | null = null;
let failed: string | null = null;
let tokens = 0;
let watching = false;
const listeners = new Set<() => void>();
/** decoded own sounds by id (48 kHz mono) */
const owns = new Map<string, Promise<OwnEngineSamples>>();
/** decoded band sets by bandsKey */
const bandSets = new Map<string, Promise<EngineBandSamples[]>>();
/** files the owner just sent, by sound id: played from this copy (no download) */
const localFiles = new Map<string, Blob>();

function emit(): void {
  for (const fn of listeners) fn();
}

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    if (ctx.state !== "running" && ctx.state !== "closed") {
      const resumed: Promise<void> | undefined = ctx.resume();
      resumed?.catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

function watchPage(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") stopEngine();
  });
}

/** Keeps the file the owner just sent, so its play button plays it at once. */
export function rememberOwnFile(soundId: string, file: Blob): void {
  localFiles.set(soundId, file);
  owns.delete(soundId);
}

/** Forgets an own sound (it was deleted). */
export function forgetOwnSound(soundId: string): void {
  localFiles.delete(soundId);
  owns.delete(soundId);
  for (const k of [...bandSets.keys()]) if (k.startsWith(`${soundId}:`)) bandSets.delete(k);
}

/** Mono at 48 kHz: OfflineAudioContext resamples it (and mixes the channels down). */
async function toMono48k(decoded: AudioBuffer): Promise<Float32Array> {
  const Offline = typeof window !== "undefined" ? (window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext) : undefined;
  if (decoded.sampleRate === SR && decoded.numberOfChannels === 1) return decoded.getChannelData(0).slice();
  if (!Offline) return decoded.getChannelData(0).slice();
  const length = Math.max(1, Math.ceil(decoded.duration * SR));
  const off = new Offline(1, length, SR);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return out.getChannelData(0).slice();
}

function loadOwn(c: AudioContext, own: OwnSoundRef): Promise<OwnEngineSamples> {
  const known = owns.get(own.soundId);
  if (known) return known.then((s) => ({ ...s, recordedRpm: own.recordedRpm }));
  const local = localFiles.get(own.soundId);
  const get = (url: string | undefined): Promise<ArrayBuffer> =>
    url
      ? fetch(url).then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        })
      : Promise.reject(new Error("no file"));
  const fresh = own.fresh;
  // A link older than 50 minutes is got again first; a link that fails is got again once and tried once more.
  const bytes: Promise<ArrayBuffer> = local
    ? local.arrayBuffer()
    : fresh
      ? fresh(false)
          .catch(() => own.url)
          .then((url) => get(url ?? own.url))
          .catch(() => fresh(true).then(get))
      : get(own.url);
  const made = bytes
    .then((b) => c.decodeAudioData(b))
    .then(toMono48k)
    .then((samples) => ({ samples, recordedRpm: own.recordedRpm }));
  made.catch(() => owns.delete(own.soundId));
  owns.set(own.soundId, made);
  return made;
}

function fetchBytes(url: string | undefined): Promise<ArrayBuffer> {
  return url
    ? fetch(url).then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.arrayBuffer();
      })
    : Promise.reject(new Error("no file"));
}

/** Every band of a ready check, decoded to 48 kHz mono (links got again once when one fails). */
function loadBands(c: AudioContext, own: OwnSoundRef): Promise<EngineBandSamples[]> {
  const key = own.bandsKey ?? own.soundId;
  const known = bandSets.get(key);
  if (known) return known;
  const decode = (list: { rpm: number; url?: string }[]) =>
    Promise.all(
      list.map((b) =>
        fetchBytes(b.url)
          .then((bytes) => c.decodeAudioData(bytes))
          .then(toMono48k)
          .then((samples) => ({ rpm: b.rpm, samples })),
      ),
    );
  const fresh = own.freshBands;
  const made = decode(own.bands ?? []).catch((e: unknown) => {
    if (!fresh) throw e;
    return fresh(true).then((list) => decode(list ?? []));
  });
  made.catch(() => bandSets.delete(key));
  bandSets.set(key, made);
  return made;
}

/** The samples of one preview rev of this engine from a ready check's bands. */
export function previewBandSamples(spec: VehicleEngine, bands: readonly EngineBandSamples[]): Float32Array {
  return renderBands(bands, spec, previewCurve(spec), PREVIEW_SECONDS);
}

/** Stops the rev that plays (nothing when none does). */
export function stopEngine(): void {
  if (!now) return;
  const { key, source } = now;
  now = null;
  try {
    source?.stop();
  } catch {
    // It had not started yet, or it had ended.
  }
  log(key, "stop");
  emit();
}

/** What one play button plays: the 4 s rev, or the drive's launch. */
export type EngineTake = "rev" | "launch";

/** The rpm curve and length of one take, and (a launch) its throttle and overrun pops. */
function takeCurve(spec: VehicleEngine, take: EngineTake): { curve: [number, number][]; seconds: number; drive: DriveSound } {
  if (take === "launch") {
    const d = launchDemo(spec);
    return { curve: d.rpm, seconds: d.seconds, drive: { load: d.load, pops: d.pops } };
  }
  return { curve: previewCurve(spec), seconds: PREVIEW_SECONDS, drive: {} };
}

/** The samples of one preview rev (4 s) of this engine, or of its launch. */
export function previewSamples(spec: VehicleEngine, own?: OwnEngineSamples | null, take: EngineTake = "rev"): Float32Array {
  const t = takeCurve(spec, take);
  return renderEngine({ ...spec, ...t.drive }, t.curve, t.seconds, 7, own ?? null);
}

/** The samples of the launch from a ready check's bands. */
function launchBandSamples(spec: VehicleEngine, bands: readonly EngineBandSamples[]): Float32Array {
  const t = takeCurve(spec, "launch");
  return renderBands(bands, { ...spec, ...t.drive }, t.curve, t.seconds);
}

/**
 * Plays one rev of `spec` under the name `key` (the button's own), in place of what plays. False when it cannot play
 * now (Sounds off, or Clip Factory on screen). Call it from the tap. With `own`, the owner's recording revs instead;
 * when it can't be loaded the built-in `spec.sound` plays and `failed` says so. Without Web Audio (jsdom) it only
 * logs, and plays until stopEngine.
 */
export function playEngine(key: string, spec: VehicleEngine, own?: OwnSoundRef | null, take: EngineTake = "rev"): boolean {
  if (hearState() !== "ok") {
    log(key, "off");
    return false;
  }
  stopEngine();
  stopSample();
  watchPage();
  failed = null;
  const token = ++tokens;
  const c = context();
  now = { key, token, source: null };
  log(key, "play");
  emit();
  if (!c) return true;
  const start = (samples: Float32Array) => {
    if (now?.token !== token) return;
    const b = c.createBuffer(1, samples.length, SR);
    b.getChannelData(0).set(samples);
    const src = c.createBufferSource();
    src.buffer = b;
    src.connect(c.destination);
    src.onended = () => {
      if (now?.token !== token) return;
      now = null;
      emit();
    };
    now.source = src;
    src.start();
  };
  const builtIn = () => start(previewSamples({ ...spec, ownSoundId: undefined }, null, take));
  if (own && spec.ownSoundId && own.bands?.length) {
    loadBands(c, own).then(
      (b) => start(take === "launch" ? launchBandSamples(spec, b) : previewBandSamples(spec, b)),
      () => {
        log(key, "error");
        if (now?.token !== token) return;
        failed = key;
        builtIn();
        emit();
      },
    );
  } else if (own && spec.ownSoundId) {
    loadOwn(c, own).then(
      (s) => start(previewSamples(spec, s, take)),
      () => {
        log(key, "error");
        if (now?.token !== token) return;
        failed = key;
        builtIn();
        emit();
      },
    );
  } else {
    // Let the tap's own frame draw the stop square first: the sums take a moment.
    setTimeout(() => {
      if (now?.token === token) builtIn();
    }, 0);
  }
  return true;
}

const playingNow = () => now?.key ?? null;
const failedNow = () => failed;
function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * For components: the key that plays, whether a rev can play, the key whose own sound did not load, and toggle (a
 * tap on the key that plays stops it). It stops what plays when the component goes, the app leaves the screen or
 * the Sounds switch goes off.
 */
export function useEngine(): {
  playing: string | null;
  state: HearState;
  failed: string | null;
  toggle(key: string, spec: VehicleEngine, own?: OwnSoundRef | null): void;
  play(key: string, spec: VehicleEngine, own?: OwnSoundRef | null): void;
  /** "Hear a launch": a tap on the key that plays stops it */
  launch(key: string, spec: VehicleEngine, own?: OwnSoundRef | null): void;
  stop(): void;
} {
  const playing = useSyncExternalStore(subscribe, playingNow, () => null);
  const lastFailed = useSyncExternalStore(subscribe, failedNow, () => null);
  useStoriesDevicePrefs();
  const active = useAppActive();
  const state = active ? hearState() : "behind";
  useEffect(() => {
    if (state !== "ok") stopEngine();
  }, [state]);
  useEffect(() => stopEngine, []);
  return {
    playing,
    state,
    failed: lastFailed,
    toggle: (key, spec, own) => {
      if (playingNow() === key) stopEngine();
      else playEngine(key, spec, own);
    },
    play: (key, spec, own) => {
      playEngine(key, spec, own);
    },
    launch: (key, spec, own) => {
      if (playingNow() === key) stopEngine();
      else playEngine(key, spec, own, "launch");
    },
    stop: stopEngine,
  };
}

/** For tests: forget the player's state. */
export function resetEngineForTests(): void {
  stopEngine();
  failed = null;
  owns.clear();
  bandSets.clear();
  localFiles.clear();
  ctx = null;
}
