// The owner's engine library (docs/CONTRACTS.md §45.54), shared by a vehicle's Sounds part (EngineSoundCard.tsx) and
// the Engine sounds page (screens/EngineSounds.tsx): the built-in engines and rev presets (engine/engineSounds.ts),
// the owner's own sounds and presets, and the built-in ones they removed (hidden; "Bring back" shows them again). One
// copy per workspace, kept here, so a change on one screen shows on the other at once. Also the few pieces both use:
// the words, the family filter, the "can't be undone" sheet and the name sheet.
// Round 3 (§45.56): any built-in engine or effect can be replaced by the owner's own file (ENGLIB ownFor) or renamed
// (names). A file sent to replace one is checked first; the slot is set once its check is ready (kept until then in
// this browser, so it is set on whichever screen gets the library next). Replaced effects play the owner's file.
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { storiesApi } from "../api/client.ts";
import type { EngineLibrary, EnginePreset, EngineSlot, EngineSoundProblem, OwnEngineSound } from "../api/types.ts";
import { CATALOG } from "../engine/catalog.ts";
import { ENGINE_LIMITS, ENGINE_PRESETS, ENGINE_SOUNDS, engineSound, rpmWords, type EngineFamily, type EngineSound } from "../engine/engineSounds.ts";
import type { EngineSoundId, SfxId, VehicleEngine } from "../engine/types.ts";
import type { OwnSoundRef } from "./enginePlayer.ts";
import { setSfxFiles } from "./samples.ts";
import { StSheet, TextField, type PickOption } from "./kit.tsx";
import { isConflict, say } from "./words.ts";

export const ENGINE_WORDS = {
  engine: "Engine",
  hear: "Hear it rev",
  change: "Change engine",
  none: "No engine sound",
  noneLine: "It hums like any car.",
  pick: "Pick an engine",
  revLike: "Rev like",
  idle: "Idle RPM",
  redline: "Redline RPM",
  pitch: "Pitch",
  savePreset: "Save as my preset",
  library: "Engine sounds",
  yours: "Your sounds",
  builtIn: "Built-in engines",
  presets: "Rev presets",
  remove: "Remove",
  bringBack: "Bring back",
  edit: "Edit",
  delete: "Delete",
  keep: "Keep it",
  save: "Save",
  cancel: "Cancel",
  drop: "Drop sound or video files here",
  checking: "Checking your sound…",
  checkAgain: "Check again",
  noSound: "That video has no sound. Delete it and add another one.",
  sweep: "Hear the sweep",
  single: "Only one steady sound found. Other RPMs are made from it.",
  free: "Use your own recordings or free ones. Not from YouTube or TV.",
  engineType: "Engine type",
  revsFrom: "It revs from",
  letGo: "Let go to add",
  pickFile: "Pick a file",
  failedOwn: "Your sound didn't play. This is the built-in one.",
  loadFailed: "We could not get your engine sounds.",
  useMine: "Use my own file instead",
  back: "Back to the built-in sound",
  rename: "Rename",
  resetName: "Reset name",
  carSounds: "Car sounds",
  moreSounds: "More sounds",
  checkingFile: "Checking your file…",
  goBack: "Go back",
  keepFile: "Keep my file",
  thisCar: "This car's engine:",
  yourFile: "(your file)",
  moreDetails: "More details",
  hearLaunch: "Hear a launch",
  usual: "Use the usual ones",
} as const;

/** "Using your file: “My V8”" */
export function usingLine(name: string): string {
  return `Using your file: “${name}”`;
}

/** "Go back to the built-in V8 muscle? Your file stays in Your sounds." */
export function backLine(label: string): string {
  return `Go back to the built-in ${label}? Your file stays in Your sounds.`;
}

/** The family filter of the engine list. */
export const FAMILIES: PickOption<EngineFamily | "all">[] = [
  { value: "all", label: "All" },
  { value: "car", label: "Cars" },
  { value: "motorbike", label: "Motorbikes" },
  { value: "truck", label: "Trucks" },
  { value: "electric", label: "Electric" },
];

/** The pitch in words: Deeper, Normal, Higher. */
export function pitchWords(p: number): string {
  if (p < 0.95) return "Deeper";
  if (p > 1.05) return "Higher";
  return "Normal";
}

/** "Idle 950 · Redline 9,000 RPM" */
export function rpmLine(idle: number, red: number): string {
  return `Idle ${rpmWords(idle).replace(" RPM", "")} · Redline ${rpmWords(red)}`;
}

/** The engine a vehicle gets from a built-in sound at its own RPMs. */
export function engineFrom(sound: EngineSound): VehicleEngine {
  return { sound: sound.id, idleRpm: sound.idleRpm, redlineRpm: sound.redlineRpm, pitch: 1 };
}

/** A rev preset, built-in or the owner's, as one list item. */
export interface PresetItem {
  id: string;
  name: string;
  builtIn: boolean;
  engine: VehicleEngine;
  own?: EnginePreset;
}

export function builtInPresetItems(): PresetItem[] {
  return ENGINE_PRESETS.map((p) => ({ id: p.id, name: p.name, builtIn: true, engine: { sound: p.sound, idleRpm: p.idleRpm, redlineRpm: p.redlineRpm, pitch: p.pitch, presetId: p.id } }));
}

export function ownPresetItem(p: EnginePreset): PresetItem {
  return {
    id: p.presetId,
    name: p.name,
    builtIn: false,
    own: p,
    engine: { sound: p.sound, ...(p.ownSoundId ? { ownSoundId: p.ownSoundId } : {}), idleRpm: p.idleRpm, redlineRpm: p.redlineRpm, pitch: p.pitch, presetId: p.presetId },
  };
}

/** The presets to pick from: the built-in ones not removed, then the owner's. */
export function shownPresets(lib: EngineLibrary | null): PresetItem[] {
  const hidden = new Set(lib?.hiddenPresets ?? []);
  return [...builtInPresetItems().filter((p) => !hidden.has(p.id)), ...(lib?.presets ?? []).map(ownPresetItem)];
}

/** The built-in engines to pick from (the removed ones left out, except the one this vehicle has). */
export function shownSounds(lib: EngineLibrary | null, keep?: EngineSoundId): EngineSound[] {
  const hidden = new Set(lib?.hiddenSounds ?? []);
  return ENGINE_SOUNDS.filter((s) => !hidden.has(s.id) || s.id === keep);
}

// ---------- replaced and renamed built-ins (§45.56) ----------

export const engineSlot = (id: EngineSoundId): EngineSlot => `engine:${id}`;
export const sfxSlot = (id: SfxId | string): EngineSlot => `sfx:${id}`;

const SFX_LABELS = new Map<string, string>(CATALOG.sfx.map((e) => [e.id, e.label]));

/** An own sound's kind (missing = engine). */
export function kindOf(s: Pick<OwnEngineSound, "kind">): "engine" | "sfx" {
  return s.kind === "sfx" ? "sfx" : "engine";
}

/** The own sound set in a slot (any state), or undefined. */
export function ownForSlot(lib: EngineLibrary | null, slot: EngineSlot): OwnEngineSound | undefined {
  const id = lib?.ownFor?.[slot];
  return id ? lib?.sounds.find((s) => s.soundId === id) : undefined;
}

/** The own sound that plays in a slot now: set there and ready. */
export function replacementOf(lib: EngineLibrary | null, slot: EngineSlot): OwnEngineSound | undefined {
  const s = ownForSlot(lib, slot);
  return s && soundState(s) === "ready" ? s : undefined;
}

/** A built-in engine's name: the owner's, else its own label. */
export function engineLabel(lib: EngineLibrary | null, id: EngineSoundId): string {
  return lib?.names?.[engineSlot(id)] ?? engineSound(id).label;
}

/** A built-in effect's name: the owner's, else its own label. */
export function sfxName(lib: EngineLibrary | null, id: SfxId | string): string {
  return lib?.names?.[sfxSlot(id)] ?? SFX_LABELS.get(id) ?? id;
}

/** The built-in name of a slot (never the owner's). */
export function builtInLabel(slot: EngineSlot): string {
  const id = slot.slice(slot.indexOf(":") + 1);
  return slot.startsWith("engine:") ? engineSound(id).label : (SFX_LABELS.get(id) ?? id);
}

/**
 * What plays for an engine: its own sound when it has one; else the owner's file in its built-in's slot (ready);
 * else the built-in itself.
 */
export function heardEngine(lib: EngineLibrary | null, spec: VehicleEngine): { spec: VehicleEngine; ref: OwnSoundRef | null } {
  if (spec.ownSoundId) {
    const own = lib?.sounds.find((s) => s.soundId === spec.ownSoundId);
    return { spec, ref: ownRef(own) };
  }
  const r = replacementOf(lib, engineSlot(spec.sound));
  return r ? { spec: { ...spec, ownSoundId: r.soundId }, ref: ownRef(r) } : { spec, ref: null };
}

/** The owner's files that play in place of built-in effects (ready, of the sfx kind, with a link). */
export function sfxFilesOf(lib: EngineLibrary | null): Partial<Record<SfxId, string>> {
  const out: Partial<Record<SfxId, string>> = {};
  for (const [slot, id] of Object.entries(lib?.ownFor ?? {})) {
    if (!slot.startsWith("sfx:")) continue;
    const s = lib?.sounds.find((x) => x.soundId === id);
    if (s && kindOf(s) === "sfx" && soundState(s) === "ready" && s.url) out[slot.slice(4) as SfxId] = s.url;
  }
  return out;
}

// A file sent to replace a built-in waits for its check here (soundId → its slot and when it was sent), kept in this
// browser.
interface Waiting {
  slot: EngineSlot;
  at: number;
}
const PENDING_KEY = (ws: string) => `cf.stories.engineReplace.${ws}`;
const pendingMem = new Map<string, Record<string, Waiting>>();

function readPending(ws: string): Record<string, Waiting> {
  const known = pendingMem.get(ws);
  if (known) return known;
  let got: Record<string, Waiting> = {};
  try {
    const raw = localStorage.getItem(PENDING_KEY(ws));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object") {
      for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
        const w = v as Partial<Waiting>;
        if (typeof w?.slot === "string" && typeof w.at === "number") got[id] = { slot: w.slot as EngineSlot, at: w.at };
      }
    }
  } catch {
    got = {};
  }
  pendingMem.set(ws, got);
  return got;
}

function writePending(ws: string, next: Record<string, Waiting>): void {
  pendingMem.set(ws, next);
  try {
    if (Object.keys(next).length) localStorage.setItem(PENDING_KEY(ws), JSON.stringify(next));
    else localStorage.removeItem(PENDING_KEY(ws));
  } catch {
    // No storage here: it is kept for this visit only.
  }
}

/** The own sound waiting (being checked, or with a problem) to go in a slot, or undefined. */
export function pendingFor(lib: EngineLibrary | null, ws: string | null, slot: EngineSlot): OwnEngineSound | undefined {
  if (!ws) return undefined;
  const id = Object.entries(readPending(ws)).find(([, v]) => v.slot === slot)?.[0];
  return id ? lib?.sounds.find((s) => s.soundId === id) : undefined;
}

/** A file was sent for this slot: it goes in once its check is ready (an earlier one waiting for it is dropped). */
export function queueReplacement(ws: string, slot: EngineSlot, soundId: string): void {
  const next = Object.fromEntries(Object.entries(readPending(ws)).filter(([, v]) => v.slot !== slot));
  next[soundId] = { slot, at: Date.now() };
  writePending(ws, next);
}

/** Drops whatever waits for this slot. */
export function dropPending(ws: string, slot: EngineSlot): void {
  writePending(ws, Object.fromEntries(Object.entries(readPending(ws)).filter(([, v]) => v.slot !== slot)));
}

/** Saves ENGLIB with the version it has; after a 409, gets it again and tries once more. */
export async function saveLibrary(ws: string, fn: (lib: EngineLibrary) => Partial<Pick<EngineLibrary, "hiddenSounds" | "hiddenPresets" | "ownFor" | "names">>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const lib = slot(ws).lib;
    if (!lib) throw new Error("no library");
    const change = fn(lib);
    try {
      const r = await storiesApi().saveEngineLibrary(ws, {
        version: lib.version,
        hiddenSounds: change.hiddenSounds ?? lib.hiddenSounds,
        hiddenPresets: change.hiddenPresets ?? lib.hiddenPresets,
        ...(change.ownFor ? { ownFor: change.ownFor } : {}),
        ...(change.names ? { names: change.names } : {}),
      });
      patchEngineLibrary(ws, (l) => ({ ...l, ...r }));
      return;
    } catch (e) {
      if (attempt > 0 || !isConflict(e)) throw e;
      await load(ws, true);
    }
  }
}

let settling = false;
/** Puts every waiting file whose check is ready in its slot; forgets ones that are gone. */
async function settlePending(ws: string): Promise<void> {
  if (settling) return;
  const lib = slot(ws).lib;
  if (!lib) return;
  const waiting = readPending(ws);
  const ready: [string, EngineSlot][] = [];
  const keep: Record<string, Waiting> = {};
  const listedAt = slot(ws).startedAt;
  for (const [id, w] of Object.entries(waiting)) {
    const s = lib.sounds.find((x) => x.soundId === id);
    // gone: only when the list was asked for after it was sent (an older list never had it)
    if (!s) {
      if (listedAt <= w.at) keep[id] = w;
      continue;
    }
    if (soundState(s) === "ready") ready.push([id, w.slot]);
    else keep[id] = w;
  }
  if (!ready.length) {
    if (Object.keys(keep).length !== Object.keys(waiting).length) writePending(ws, keep);
    return;
  }
  settling = true;
  try {
    await saveLibrary(ws, (l) => {
      const ownFor = { ...(l.ownFor ?? {}) };
      for (const [id, sl] of ready) ownFor[sl] = id;
      return { ownFor };
    });
    writePending(ws, keep);
  } catch {
    // tried again on the next load
  } finally {
    settling = false;
  }
}

/** Each check problem's one line, with its fix. */
export const PROBLEM_WORDS: Record<EngineSoundProblem, string> = {
  too_short: "Too short. Use 10 seconds or more.",
  too_quiet: "Too quiet. Record closer to the engine.",
  clipped: "Too loud: it crackles. Record a bit further away.",
  too_windy: "Too much wind. Record out of the wind.",
  not_engine: "We can't hear an engine clearly. Record close to it, with no talking or music.",
  no_audio: "That video has no sound.",
  unreadable: "That file could not be read. Try another one.",
};

/** Where an own sound stands: half-sent, being checked, a problem, or ready (an old one with no check is ready). */
export function soundState(s: OwnEngineSound): "sending" | "checking" | "problem" | "ready" {
  if (s.status !== "ready") return "sending";
  if (!s.check) return "ready";
  if (s.check.status === "checking") return "checking";
  if (s.check.status === "problem") return "problem";
  return "ready";
}

/** The owner's own engine sounds that can be played and picked: sent and checked ready (or old ones with no check).
 * Sound effects (kind sfx) are never engines. */
export function readySounds(lib: EngineLibrary | null): OwnEngineSound[] {
  return (lib?.sounds ?? []).filter((s) => soundState(s) === "ready" && kindOf(s) === "engine");
}

/** A problem sound's one line with its fix: the API's own sentence, else ours. */
export function problemLine(s: OwnEngineSound): string {
  if (s.check?.problemWords) return s.check.problemWords;
  if (kindOf(s) === "sfx" && s.check?.problem === "too_short") return "Too short. Pick a sound you can hear.";
  return PROBLEM_WORDS[s.check?.problem ?? "unreadable"];
}

/** "Ready: 900 to 8,500 RPM" */
export function readyLine(s: OwnEngineSound): string {
  const c = s.check;
  if (kindOf(s) === "sfx") return c?.seconds !== undefined ? `Sound effect · ${Math.round(c.seconds * 10) / 10} s` : "Sound effect";
  if (!c || c.rpmMin === undefined || c.rpmMax === undefined) return recordedLine(s);
  return `Ready: ${rpmWords(c.rpmMin).replace(" RPM", "")} to ${rpmWords(c.rpmMax)}`;
}

/**
 * The player's reference to one own sound. Its play link lasts an hour (URL_SECONDS), so `fresh` gets the link again
 * from the kept library, loading it anew when it is older than 50 minutes (or always, after a link that failed).
 */
export function ownRef(s: OwnEngineSound | undefined): OwnSoundRef | null {
  if (!s) return null;
  const ws = wsOfSound(s.soundId);
  const c = s.check;
  const bands = c?.status === "ready" && c.bands?.length ? c.bands : null;
  return {
    soundId: s.soundId,
    ...(s.url ? { url: s.url } : {}),
    recordedRpm: s.recordedRpm,
    ...(ws ? { fresh: (force: boolean) => freshOwnUrl(ws, s.soundId, force) } : {}),
    ...(bands
      ? {
          bands: bands.map((b) => ({ rpm: b.rpm, ...(b.url ? { url: b.url } : {}) })),
          bandsKey: `${s.soundId}:${c?.taskId ?? c?.checkedAt ?? ""}`,
          ...(ws ? { freshBands: (force: boolean) => freshOwnBands(ws, s.soundId, force) } : {}),
        }
      : {}),
  };
}

/** An own sound's line: "Recorded at 1,000 RPM". */
export function recordedLine(s: Pick<OwnEngineSound, "recordedRpm">): string {
  return `Recorded at ${rpmWords(s.recordedRpm)}`;
}

/** The choices for "Sounds most like": every built-in engine. */
export const LIKE_OPTIONS: PickOption<EngineSoundId>[] = ENGINE_SOUNDS.map((s) => ({ value: s.id, label: s.label }));

/** The name of the built-in sound a deleted own sound falls back to ("V8 muscle"). */
export function likeName(id: EngineSoundId): string {
  return engineSound(id).label;
}

/** A preset name problem, or null. */
export function nameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "Give it a name.";
  if (n.length > ENGINE_LIMITS.nameMax) return `Up to ${ENGINE_LIMITS.nameMax} letters.`;
  return null;
}

// ---------- the one copy per workspace ----------

interface Slot {
  lib: EngineLibrary | null;
  error: string | null;
  loading: Promise<void> | null;
  /** a fresh load queued behind the one in flight (that one may have started before the latest change) */
  next: Promise<void> | null;
  /** when `lib` came from the server (Date.now()) */
  loadedAt: number;
  /** when the list `lib` came from was asked for */
  startedAt: number;
}

/** An own sound's play link lasts an hour: the library is got again when it is older than this. */
export const STALE_MS = 50 * 60 * 1000;

const slots = new Map<string, Slot>();
const listeners = new Set<() => void>();
let ticks = 0;

function slot(ws: string): Slot {
  let s = slots.get(ws);
  if (!s) slots.set(ws, (s = { lib: null, error: null, loading: null, next: null, loadedAt: 0, startedAt: 0 }));
  return s;
}

function emit(): void {
  ticks += 1;
  for (const fn of listeners) fn();
}

/** Gets the library. `fresh`: never the answer of a load already in flight (it may have started before a sound
 * finished sending, and would show it as still sending): a new one runs right after it. */
function load(ws: string, fresh = false): Promise<void> {
  const s = slot(ws);
  if (s.loading) {
    if (!fresh) return s.loading;
    s.next ??= s.loading.then(() => {
      s.next = null;
      return load(ws);
    });
    return s.next;
  }
  const asked = Date.now();
  s.loading = Promise.resolve()
    .then(() => storiesApi().listEngineSounds(ws))
    .then(
      (lib) => {
        s.lib = lib;
        s.startedAt = asked;
        s.error = null;
        s.loadedAt = Date.now();
        setSfxFiles(sfxFilesOf(lib));
        void settlePending(ws);
      },
      (e: unknown) => {
        s.error = say(e, ENGINE_WORDS.loadFailed);
      },
    )
    .finally(() => {
      s.loading = null;
      emit();
    });
  return s.loading;
}

/** The workspace whose kept library has this own sound, or null. */
function wsOfSound(soundId: string): string | null {
  for (const [ws, s] of slots) if (s.lib?.sounds.some((x) => x.soundId === soundId)) return ws;
  return null;
}

/** An own sound's play link, from a library got in the last 50 minutes (`force`: got again now). */
export async function freshOwnUrl(ws: string, soundId: string, force: boolean): Promise<string | undefined> {
  const s = slot(ws);
  if (force || !s.lib || Date.now() - s.loadedAt > STALE_MS) await load(ws);
  return s.lib?.sounds.find((x) => x.soundId === soundId)?.url;
}

/** An own sound's band links, from a library got in the last 50 minutes (`force`: got again now). */
export async function freshOwnBands(ws: string, soundId: string, force: boolean): Promise<{ rpm: number; url?: string }[] | undefined> {
  const s = slot(ws);
  if (force || !s.lib || Date.now() - s.loadedAt > STALE_MS) await load(ws);
  return s.lib?.sounds.find((x) => x.soundId === soundId)?.check?.bands?.map((b) => ({ rpm: b.rpm, ...(b.url ? { url: b.url } : {}) }));
}

/** Changes the kept copy (after a call the server answered). */
export function patchEngineLibrary(ws: string, fn: (lib: EngineLibrary) => EngineLibrary): void {
  const s = slot(ws);
  if (!s.lib) return;
  s.lib = fn(s.lib);
  setSfxFiles(sfxFilesOf(s.lib));
  emit();
}

/** For tests: forget every kept library. */
export function resetEngineLibraryForTests(): void {
  slots.clear();
  pendingMem.clear();
  settling = false;
  setSfxFiles({});
  emit();
}

/** The workspace's engine library: loaded once, shared by every screen that shows it. */
export function useEngineLibrary(ws: string | null): { lib: EngineLibrary | null; error: string | null; reload: () => Promise<EngineLibrary | null>; patch: (fn: (lib: EngineLibrary) => EngineLibrary) => void } {
  useSyncExternalStore(
    useCallback((fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }, []),
    () => ticks,
    () => ticks,
  );
  useEffect(() => {
    if (ws && !slot(ws).lib) void load(ws);
  }, [ws]);
  const s = ws ? slot(ws) : null;
  return {
    lib: s?.lib ?? null,
    error: s?.error ?? null,
    reload: () => (ws ? load(ws, true).then(() => slot(ws).lib) : Promise.resolve(null)),
    patch: (fn) => {
      if (ws) patchEngineLibrary(ws, fn);
    },
  };
}

// ---------- the two sheets ----------

/** "Delete “X”?" with what goes with it, "Keep it" and "Delete". */
export function ConfirmEngineDelete({ name, line, onKeep, onDelete }: { name: string; line: string; onKeep: () => void; onDelete: () => void }) {
  return (
    <StSheet
      title={`Delete “${name}”?`}
      onClose={onKeep}
      actions={
        <>
          <button type="button" className="st-btn" onClick={onKeep}>
            {ENGINE_WORDS.keep}
          </button>
          <button type="button" className="st-btn st-btn--main" onClick={onDelete}>
            {ENGINE_WORDS.delete}
          </button>
        </>
      }
    >
      <p className="st-eng-sheet__line">{line}</p>
    </StSheet>
  );
}

/** Names a preset (Save as my preset, Add): one field, Save. */
export function NameSheet({
  title,
  start = "",
  busy,
  problem,
  onCancel,
  onSave,
  placeholder = "My fast car",
  extra,
}: {
  title: string;
  start?: string;
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onSave: (name: string) => void;
  placeholder?: string;
  /** one more button before Cancel (Rename's "Reset name") */
  extra?: ReactNode;
}) {
  const [name, setName] = useState(start);
  const bad = nameProblem(name);
  const [tried, setTried] = useState(false);
  const go = () => {
    setTried(true);
    if (!bad && !busy) onSave(name.trim());
  };
  return (
    <StSheet
      title={title}
      onClose={onCancel}
      actions={
        <>
          {extra}
          <button type="button" className="st-btn" onClick={onCancel}>
            {ENGINE_WORDS.cancel}
          </button>
          <button type="button" className="st-btn st-btn--main" aria-disabled={busy || undefined} onClick={go}>
            {busy ? "Saving…" : ENGINE_WORDS.save}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <TextField label="Name" value={name} onChange={setName} max={ENGINE_LIMITS.nameMax} placeholder={placeholder} problem={problem ?? (tried ? bad : null)} />
      </form>
    </StSheet>
  );
}
