// Clips Funded › Vehicles › Engine sounds (docs/CONTRACTS.md §45.54, /stories/vehicles/engine-sounds; /stories/cars/…
// too): every engine a vehicle can have, and everything here can be changed or taken away (the owner: "nothing should
// not be deletable"). Built-in engines (▶, name, line, Remove; "Removed (n)" folds the removed ones with Bring back),
// the owner's own sounds (drop a file or Pick a file; Edit its name, the RPM it was recorded at and the engine it is
// most like; Delete after a "can't be undone" sheet) and the rev presets (built-in: Remove / Bring back; the owner's:
// Add, Edit, Delete). A built-in one is only hidden (ENGLIB), so Bring back always works.
// Round 3 (§45.56): every built-in engine and every built-in effect (a new "Car sounds" box: the car's own effects
// first, then "More sounds") has "Use my own file instead" (pick, or drop a file on its row: the #249 upload and
// check; the slot is set once the check is ready), "Back to the built-in sound" (asks first; the file stays in Your
// sounds) and "Rename" ("Reset name" inside). Own sound effects show in Your sounds too, with their own play button.
import "../styles/studio.css";
import "../styles/sd-sounds.css";
import "../styles/sd-engine.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { putFile } from "../../api/upload.ts";
import { A } from "../../components/ui.tsx";
import { PressLabel } from "../../lib/press.tsx";
import { DropOverlay } from "../../components/DropOverlay.tsx";
import { ReloadSpark } from "../../components/UpdateBar.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { useFileDrop } from "../../lib/useFileDrop.ts";
import { storiesApi } from "../api/client.ts";
import type { EngineLibrary, EnginePreset, EngineSlot, OwnEngineSound } from "../api/types.ts";
import { CATALOG } from "../engine/catalog.ts";
import { checkEngine, ENGINE_LIMITS, ENGINE_SOUNDS, engineSound, rpmWords, type EngineFamily } from "../engine/engineSounds.ts";
import type { EngineSoundId, SfxId, VehicleEngine } from "../engine/types.ts";
import { storiesHref } from "../routes.ts";
import { forgetOwnSound, rememberOwnFile, useEngine, type OwnSoundRef } from "../studio/enginePlayer.ts";
import {
  builtInLabel,
  builtInPresetItems,
  ConfirmEngineDelete,
  dropPending,
  ENGINE_WORDS as W,
  engineFrom,
  engineLabel,
  engineSlot,
  FAMILIES,
  heardEngine,
  kindOf,
  likeName,
  NameSheet,
  nameProblem,
  ownForSlot,
  ownPresetItem,
  ownRef,
  pendingFor,
  queueReplacement,
  saveLibrary,
  sfxName,
  sfxSlot,
  pitchWords,
  problemLine,
  readyLine,
  readySounds,
  recordedLine,
  soundState,
  rpmLine,
  useEngineLibrary,
  usingLine,
} from "../studio/EngineSoundLib.tsx";
import { Busy, celebrate, HearButton, Notice, Pick, ProgressBar, Slider, StSheet, TextField, type HearProp } from "../studio/kit.tsx";
import { CAR_SFX, SAMPLE_WORDS, sampleUrl, useSamples, type SampleRef } from "../studio/samples.ts";
import { isConflict, say } from "../studio/words.ts";
import { setStoriesDevicePref } from "../prefs.ts";
import { StIcon } from "../ui.tsx";

/** The sound and video files the API takes (a video's sound is taken, the video is not kept), by their ending. */
const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  webm: "audio/webm",
  flac: "audio/flac",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  mkv: "video/x-matroska",
};
const OK_TYPES = new Set([
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "video/x-matroska",
]);
/** The picker's filter: every sound, and the video kinds. */
export const ACCEPT = "audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska,.m4v,.mkv";
/** The most one video may be: 500 MB (its sound is taken). A sound file: ENGINE_LIMITS.ownBytes (also 500 MB). */
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
/** At most this many files are sent at once; the rest wait their turn. */
export const PARALLEL_SENDS = 2;
export const UPLOAD_WORDS = {
  badType: "Pick a sound or video file: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, MOV, MKV or WebM.",
  tooBig: "That file is too big. Pick one under 500 MB.",
  videoTooBig: "That file is too big. Pick one under 500 MB.",
  full: "You have 30 sounds. Delete one first.",
  none: "No sounds yet. Drop an engine recording here.",
  sendingLeft: "Sending…",
  waiting: "Waiting…",
  changed: "This changed somewhere else. Check it and save again.",
  hint: "Fill in both numbers, the second one higher.",
} as const;
const RECORDED = { min: 300, max: 20000, step: 100 } as const;
const HINT_MAX = 20000;

/** How often the list is got again while a sound is being checked. */
let pollMs = 2000;
/** For tests: how often the list is got again while a sound is being checked. */
export function setEnginePollForTests(ms: number): void {
  pollMs = ms;
}

/** The type the API is sent: the file's own, else from its ending (.mp3, .mov), else none. */
export function soundType(file: File): string | null {
  if (OK_TYPES.has(file.type)) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[ext] ?? null;
}

/** Why this file can't be a sound, or null. */
export function soundFileProblem(file: File): string | null {
  const type = soundType(file);
  if (!type) return UPLOAD_WORDS.badType;
  if (type.startsWith("video/")) return file.size > VIDEO_MAX_BYTES ? UPLOAD_WORDS.videoTooBig : null;
  if (file.size > ENGINE_LIMITS.ownBytes) return UPLOAD_WORDS.tooBig;
  return null;
}

/** A first name for a sent file: its name without the ending, up to 40 letters. */
export function nameFromFile(file: File): string {
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return (base || "My engine").slice(0, ENGINE_LIMITS.nameMax).trim();
}

/** The rev hint as typed (two boxes): none, both numbers, or the problem. */
export function hintFrom(from: string, to: string): { hint: { hintFromRpm: number; hintToRpm: number } | null; problem: string | null } {
  const f = from.trim();
  const t = to.trim();
  if (!f && !t) return { hint: null, problem: null };
  const a = Number(f);
  const b = Number(t);
  const ok = (n: number) => f !== "" && t !== "" && Number.isInteger(n) && n >= 0 && n <= HINT_MAX;
  if (!ok(a) || !ok(b) || b <= a) return { hint: null, problem: UPLOAD_WORDS.hint };
  return { hint: { hintFromRpm: a, hintToRpm: b }, problem: null };
}

/** How an own sound plays: its own recording, at the RPMs of the engine it is most like. */
function ownSpec(s: OwnEngineSound): VehicleEngine {
  const like = engineSound(s.like);
  return { sound: s.like, ownSoundId: s.soundId, idleRpm: like.idleRpm, redlineRpm: like.redlineRpm, pitch: 1 };
}

export function EngineSoundsScreen({ ws }: { ws: string }) {
  const { lib, error, reload } = useEngineLibrary(ws);
  const player = useEngine();
  const samples = useSamples();
  const hear = (key: string, label: string, spec: VehicleEngine, ref?: OwnSoundRef | null): HearProp => ({
    label,
    playing: player.playing === key,
    state: player.state,
    onHear: () => player.toggle(key, spec, ref ?? null),
  });
  const hearSample = (label: string, ref: SampleRef): HearProp => ({
    label,
    playing: samples.playing === sampleUrl(ref),
    state: samples.state,
    onHear: () => samples.toggle(ref),
  });
  const replace = useReplace(ws, lib);
  return (
    <section className="st-page st-studio st-s-make st-eng-page">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          {/* on the head's plate, as on Characters and Production: never loose words on the picture */}
          <A data-press="" href={storiesHref({ name: "cars" })} className="st-s-back st-s-back--orb">
            <span className="st-s-back__orb">‹</span> Vehicles
          </A>
          <h1 className="st-s-head__title">{W.library}</h1>
          <p className="st-s-head__lede">Pick how your vehicles sound.</p>
        </div>
      </header>
      {player.state === "off" ? (
        <div className="st-sd-hint" role="status">
          <span className="st-sd-hint__text">{SAMPLE_WORDS.soundsOff}</span>
          <button data-press="" type="button" className="st-btn st-sd-hint__btn" onClick={() => setStoriesDevicePref("sound.enabled", true)}>
            {SAMPLE_WORDS.turnOn}
          </button>
        </div>
      ) : null}
      {error && !lib ? (
        <Notice tone="bad" action={<button data-press="" type="button" className="st-btn" onClick={() => void reload()}>Try again</button>}>
          {error}
        </Notice>
      ) : !lib ? (
        <Busy plate>Getting your engine sounds…</Busy>
      ) : (
        <>
          <BuiltInEngines ws={ws} lib={lib} hear={hear} replace={replace} />
          <CarSounds lib={lib} hear={hearSample} replace={replace} />
          <YourSounds ws={ws} lib={lib} hear={hear} hearSample={hearSample} failed={player.failed} />
          <RevPresets ws={ws} lib={lib} hear={hear} />
          {replace.sheets}
        </>
      )}
      {replace.input}
    </section>
  );
}

type Hear = (key: string, label: string, spec: VehicleEngine, ref?: OwnSoundRef | null) => HearProp;

/** Hides or brings back a built-in engine or preset (ENGLIB), with the version it has. */
function useHide(ws: string, lib: EngineLibrary) {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    async save(next: { hiddenSounds?: EngineSoundId[]; hiddenPresets?: string[] }, done: string) {
      if (busy) return;
      setBusy(true);
      try {
        const r = await storiesApi().saveEngineLibrary(ws, { version: lib.version, hiddenSounds: next.hiddenSounds ?? lib.hiddenSounds, hiddenPresets: next.hiddenPresets ?? lib.hiddenPresets });
        patch((l) => ({ ...l, ...r }));
        toast.success(done);
      } catch (e) {
        toast.error(say(e, "That didn't work. Try again."));
        void reload();
      } finally {
        setBusy(false);
      }
    },
  };
}

function BuiltInEngines({ ws, lib, hear, replace }: { ws: string; lib: EngineLibrary; hear: Hear; replace: Replace }) {
  const [family, setFamily] = useState<EngineFamily | "all">("all");
  const hide = useHide(ws, lib);
  const hidden = new Set(lib.hiddenSounds);
  const shown = ENGINE_SOUNDS.filter((s) => !hidden.has(s.id) && (family === "all" || s.family === family));
  const removed = ENGINE_SOUNDS.filter((s) => hidden.has(s.id));
  return (
    <section className="st-glass st-eng-box lift-in" aria-labelledby="st-eng-built">
      <h2 className="st-eng-box__title" id="st-eng-built">
        {W.builtIn}
      </h2>
      <Pick label="Show" value={family} options={FAMILIES} onChange={setFamily} />
      {shown.length ? (
        <ul className="st-eng-list">
          {shown.map((s) => {
            const label = engineLabel(lib, s.id);
            const h = heardEngine(lib, engineFrom(s));
            return (
              <SlotRow key={s.id} slot={engineSlot(s.id)} label={label} line={s.line} lib={lib} replace={replace} hear={hear(`sound:${s.id}`, label, h.spec, h.ref)}>
                <button data-press="" type="button" className="st-btn" aria-label={`${W.remove} ${label}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenSounds: [...lib.hiddenSounds, s.id] }, `${label} is removed.`)}>
                  {W.remove}
                </button>
              </SlotRow>
            );
          })}
        </ul>
      ) : (
        <p className="st-eng-sheet__line">None here.</p>
      )}
      {removed.length ? (
        <details className="st-s-tech st-eng-removed">
          <summary className="st-s-tech__sum">Removed ({removed.length})</summary>
          <ul className="st-eng-list">
            {removed.map((s) => {
              const label = engineLabel(lib, s.id);
              const h = heardEngine(lib, engineFrom(s));
              return (
                <li key={s.id} className="st-eng-row">
                  <HearButton {...hear(`sound:${s.id}`, label, h.spec, h.ref)} playWord="Hear" />
                  <span className="st-eng-row__text">
                    <span className="st-eng-row__name">{label}</span>
                    <span className="st-eng-row__line">{s.line}</span>
                  </span>
                  <button data-press="" type="button" className="st-btn" aria-label={`${W.bringBack} ${label}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenSounds: lib.hiddenSounds.filter((x) => x !== s.id) }, `${label} is back.`)}>
                    {W.bringBack}
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

interface Sending {
  key: string;
  file: File;
  name: string;
  like: EngineSoundId;
  hint: { hintFromRpm: number; hintToRpm: number } | null;
  /** once the API made it */
  soundId?: string;
  progress: number;
  /** waiting for its turn (at most PARALLEL_SENDS go at once) */
  waiting: boolean;
}

/** "It revs from [ ] to [ ] RPM": two small number boxes, both or neither. */
function RevHint({ from, to, onFrom, onTo, problem }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void; problem: string | null }) {
  const id = useId();
  return (
    <div className="st-s-field st-eng-hint" role="group" aria-labelledby={`${id}-l`}>
      <span className="st-s-field__label" id={`${id}-l`}>
        {W.revsFrom}
      </span>
      <span className="st-eng-hint__row">
        <input className="st-s-input st-eng-hint__num" type="number" inputMode="numeric" min={0} max={HINT_MAX} step={100} placeholder="900" aria-label="From RPM" value={from} onChange={(e) => onFrom(e.target.value)} />
        <span className="st-eng-hint__word">to</span>
        <input className="st-s-input st-eng-hint__num" type="number" inputMode="numeric" min={0} max={HINT_MAX} step={100} placeholder="7000" aria-label="To RPM" value={to} onChange={(e) => onTo(e.target.value)} />
        <span className="st-eng-hint__word">RPM</span>
      </span>
      {problem ? <span className="st-s-field__problem">{problem}</span> : null}
    </div>
  );
}

/** How an own sound's sweep plays: its lowest steady RPM up to its highest and back. */
function sweepSpec(s: OwnEngineSound): VehicleEngine {
  const lo = s.check?.rpmMin ?? engineSound(s.like).idleRpm;
  const hi = s.check?.rpmMax ?? engineSound(s.like).redlineRpm;
  return { sound: s.like, ownSoundId: s.soundId, idleRpm: lo, redlineRpm: Math.max(lo, hi), pitch: 1 };
}

/** A video with no sound: the API deleted it, so it cannot be checked again. */
function noSound(s: OwnEngineSound): boolean {
  return s.check?.status === "problem" && s.check.problem === "no_audio" && (s.source === "video" || s.contentType.startsWith("video/"));
}

function YourSounds({ ws, lib, hear, hearSample, failed }: { ws: string; lib: EngineLibrary; hear: Hear; hearSample: (label: string, ref: SampleRef) => HearProp; failed: string | null }) {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<OwnEngineSound | null>(null);
  const [deleting, setDeleting] = useState<OwnEngineSound | null>(null);
  const [like, setLike] = useState<EngineSoundId>("v8_cross");
  const [hintLo, setHintLo] = useState("");
  const [hintHi, setHintHi] = useState("");
  const [hintTried, setHintTried] = useState(false);
  const hint = hintFrom(hintLo, hintHi);
  const queue = useRef<Sending[]>([]);
  const running = useRef(0);
  const count = useRef(0);
  count.current = lib.sounds.length + sending.filter((x) => !x.soundId).length;
  const full = lib.sounds.length >= ENGINE_LIMITS.ownSounds;

  // While a sound is being sent or checked the list is got again every 2 s (not while the page is hidden), and a
  // check that ends ready gets its celebration.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const checking = lib.sounds.some((s) => soundState(s) === "checking") || sending.length > 0;
  useEffect(() => {
    if (!checking) return;
    const t = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") void reloadRef.current();
    }, pollMs);
    return () => clearInterval(t);
  }, [checking]);
  const before = useRef(new Map<string, string>());
  useEffect(() => {
    for (const s of lib.sounds) {
      const now = soundState(s);
      const was = before.current.get(s.soundId);
      if (was === "checking" && now === "ready") {
        celebrate(box.current?.querySelector(`[data-sound-id="${s.soundId}"]`) ?? box.current, 90);
        toast.success(`“${s.name}” is ready.`);
      }
      before.current.set(s.soundId, now);
    }
  }, [lib.sounds, toast]);

  async function sendOne(job: Sending) {
    const update = (fn: (x: Sending) => Sending) => setSending((all) => all.map((x) => (x.key === job.key ? fn(x) : x)));
    update((x) => ({ ...x, waiting: false }));
    try {
      const up = await storiesApi().engineSoundUpload(ws, { filename: job.file.name, contentType: soundType(job.file)!, size: job.file.size, name: job.name, like: job.like, ...(job.hint ?? {}) });
      update((x) => ({ ...x, soundId: up.sound.soundId }));
      await putFile({ key: up.sound.soundId, uploadUrl: up.uploadUrl, headers: up.headers }, job.file, (progress) => update((x) => ({ ...x, progress })));
      const done = await storiesApi().engineSoundComplete(ws, up.sound.soundId);
      rememberOwnFile(done.soundId, job.file);
      patch((l) => ({ ...l, sounds: [...l.sounds.filter((s) => s.soundId !== done.soundId), done] }));
      toast.success(`“${done.name}” is added.`);
    } catch (e) {
      setProblem(say(e, "That sound didn't send. Try again."));
    } finally {
      setSending((all) => all.filter((x) => x.key !== job.key));
      void reloadRef.current(); // a list got while it was sending still shows it as sending
    }
  }

  function pump() {
    while (running.current < PARALLEL_SENDS && queue.current.length) {
      const job = queue.current.shift()!;
      running.current += 1;
      void sendOne(job).finally(() => {
        running.current -= 1;
        pump();
      });
    }
  }

  /** Every file becomes its own sound, named from its file, with the engine type and rev hint picked above. */
  function send(files: File[]) {
    setProblem(null);
    setHintTried(true);
    if (hint.problem) return;
    const jobs: Sending[] = [];
    let refused: string | null = null;
    for (const file of files) {
      const bad = soundFileProblem(file);
      if (bad) {
        refused ??= bad;
        continue;
      }
      if (count.current + jobs.length >= ENGINE_LIMITS.ownSounds) {
        refused ??= UPLOAD_WORDS.full;
        break;
      }
      jobs.push({ key: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, name: nameFromFile(file), like, hint: hint.hint, progress: 0, waiting: true });
    }
    if (refused) setProblem(refused);
    if (!jobs.length) return;
    setSending((all) => [...all, ...jobs]);
    queue.current.push(...jobs);
    pump();
  }

  const drop = useFileDrop({
    scope: "element",
    checkFile: soundFileProblem,
    maxFiles: ENGINE_LIMITS.ownSounds,
    tooMany: UPLOAD_WORDS.full,
    onFiles: (files) => send(files),
  });
  const shown = problem ?? drop.refused;

  async function remove(s: OwnEngineSound) {
    setDeleting(null);
    try {
      await storiesApi().deleteEngineSound(ws, s.soundId);
      forgetOwnSound(s.soundId);
      patch((l) => ({ ...l, sounds: l.sounds.filter((x) => x.soundId !== s.soundId) }));
      toast.success(`“${s.name}” is deleted.`);
      // the API freed the slots it was in (a new version): the built-in sounds play again
      void reloadRef.current();
    } catch (e) {
      toast.error(say(e, "That sound wasn't deleted. Try again."));
    }
  }

  async function checkAgain(s: OwnEngineSound) {
    try {
      const next = await storiesApi().checkEngineSound(ws, s.soundId);
      forgetOwnSound(s.soundId);
      patch((l) => ({ ...l, sounds: l.sounds.map((x) => (x.soundId === next.soundId ? next : x)) }));
    } catch (e) {
      toast.error(say(e, "That didn't work. Try again."));
    }
  }

  const sendingIds = new Set(sending.map((x) => x.soundId).filter(Boolean));
  const del = (s: OwnEngineSound, main = false) => (
    <button data-press="" type="button" className={main ? "st-btn st-btn--main" : "st-btn"} aria-label={`${W.delete} ${s.name}`} onClick={() => setDeleting(s)}>
      {W.delete}
    </button>
  );
  const edit = (s: OwnEngineSound) => (
    <button data-press="" type="button" className="st-btn" aria-label={`${W.edit} ${s.name}`} onClick={() => setEditing(s)}>
      {W.edit}
    </button>
  );

  function row(s: OwnEngineSound) {
    const st = soundState(s);
    if (st === "sending") {
      if (sendingIds.has(s.soundId)) return null;
      // half-sent (the file never arrived): no play, no pick, only Delete
      return (
        <li key={s.soundId} className="st-eng-row is-sending" data-sound-id={s.soundId}>
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line">{UPLOAD_WORDS.sendingLeft}</span>
          </span>
          <span className="st-eng-row__btns">{del(s)}</span>
        </li>
      );
    }
    if (st === "checking") {
      return (
        <li key={s.soundId} className="st-eng-row is-checking" data-sound-id={s.soundId}>
          <ReloadSpark size={18} className="st-eng-row__spark" />
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line" role="status">
              {W.checking}
            </span>
          </span>
          <span className="st-eng-row__btns">{del(s)}</span>
        </li>
      );
    }
    if (st === "problem" && noSound(s)) {
      // the video is gone (it had no sound to keep): nothing to check again, only Delete
      return (
        <li key={s.soundId} className="st-eng-row is-problem" data-sound-id={s.soundId}>
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line st-eng-row__problem">{W.noSound}</span>
          </span>
          <span className="st-eng-row__btns">{del(s, true)}</span>
        </li>
      );
    }
    if (st === "problem") {
      return (
        <li key={s.soundId} className="st-eng-row is-problem" data-sound-id={s.soundId}>
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line st-eng-row__problem">{problemLine(s)}</span>
          </span>
          <span className="st-eng-row__btns">
            <button data-press="strong" type="button" className="st-btn st-btn--main" aria-label={`${W.checkAgain} ${s.name}`} onClick={() => void checkAgain(s)}>
              {W.checkAgain}
            </button>
            {edit(s)}
            {del(s)}
          </span>
        </li>
      );
    }
    if (kindOf(s) === "sfx") {
      return (
        <li key={s.soundId} className="st-eng-row" data-sound-id={s.soundId}>
          {s.url ? <HearButton {...hearSample(s.name, { kind: "file", id: s.soundId, url: s.url })} playWord="Hear" /> : null}
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line">{readyLine(s)}</span>
          </span>
          <span className="st-eng-row__btns">
            {edit(s)}
            {del(s)}
          </span>
        </li>
      );
    }
    if (s.check) {
      return (
        <li key={s.soundId} className="st-eng-row" data-sound-id={s.soundId}>
          <span className="st-eng-row__text">
            <span className="st-eng-row__name">{s.name}</span>
            <span className="st-eng-row__line">{failed === `own:${s.soundId}` ? W.failedOwn : readyLine(s)}</span>
            {s.check.single ? <span className="st-eng-row__line">{W.single}</span> : null}
          </span>
          <span className="st-eng-row__btns">
            <HearButton {...hear(`own:${s.soundId}`, s.name, sweepSpec(s), ownRef(s))} playWord={`${W.sweep} of`} className="st-eng-row__sweep">
              <span className="st-sd-hearrow__word">{W.sweep}</span>
            </HearButton>
            {edit(s)}
            {del(s)}
          </span>
        </li>
      );
    }
    return (
      <li key={s.soundId} className="st-eng-row" data-sound-id={s.soundId}>
        <HearButton {...hear(`own:${s.soundId}`, s.name, ownSpec(s), ownRef(s))} playWord="Hear" />
        <span className="st-eng-row__text">
          <span className="st-eng-row__name">{s.name}</span>
          <span className="st-eng-row__line">{failed === `own:${s.soundId}` ? W.failedOwn : recordedLine(s)}</span>
        </span>
        <span className="st-eng-row__btns">
          {edit(s)}
          {del(s)}
        </span>
      </li>
    );
  }

  return (
    <section className="st-glass st-eng-box st-drop-host lift-in" aria-labelledby="st-eng-yours" ref={box} {...drop.bind}>
      <DropOverlay drop={drop} scope="element" look="stories" words={{ file: W.letGo, busy: "Sending the sound…" }} icon={<StIcon name="music" size={40} />} />
      <h2 className="st-eng-box__title" id="st-eng-yours">
        {W.yours}
      </h2>
      {lib.sounds.length || sending.length ? (
        <ul className="st-eng-list">
          {lib.sounds.map(row)}
          {sending.map((x) => (
            <li key={x.key} className="st-eng-row is-sending">
              <span className="st-eng-row__text">
                <span className="st-eng-row__name">{x.name}</span>
                {x.waiting ? <span className="st-eng-row__line">{UPLOAD_WORDS.waiting}</span> : <ProgressBar value={x.progress} label={`Sending ${x.name}`} />}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <EngineSelect label={W.engineType} value={like} onChange={(v) => setLike(v as EngineSoundId)} />
      <RevHint from={hintLo} to={hintHi} onFrom={setHintLo} onTo={setHintHi} problem={hintTried ? hint.problem : null} />
      <div className={`st-eng-drop${drop.over ? " is-over" : ""}`}>
        <span className="st-fan" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="st-eng-drop__words">{W.drop}</span>
        <input
          type="file"
          accept={ACCEPT}
          multiple
          className="st-s-sr"
          id={`${id}-f`}
          aria-disabled={full || undefined}
          onClick={(e) => {
            if (!full) return;
            e.preventDefault();
            setProblem(UPLOAD_WORDS.full);
          }}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) send(files);
          }}
        />
        <label data-press="strong" htmlFor={`${id}-f`} className="st-btn st-btn--main" aria-disabled={full || undefined}>
          <StIcon name="plus" size={20} />
          {W.pickFile}
        </label>
        <span className="st-s-field__hint">{W.free}</span>
      </div>
      {!lib.sounds.length && !sending.length ? <p className="st-eng-sheet__line">{UPLOAD_WORDS.none}</p> : null}
      {shown ? <Notice tone="bad">{shown}</Notice> : null}
      {editing ? <EditSound ws={ws} sound={editing} hear={hear} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmEngineDelete
          name={deleting.name}
          line={kindOf(deleting) === "sfx" ? "This can't be undone. The built-in sound plays again." : `This can't be undone. Vehicles that use it go back to the ${likeName(deleting.like)} sound.`}
          onKeep={() => setDeleting(null)}
          onDelete={() => void remove(deleting)}
        />
      ) : null}
    </section>
  );
}

/** A plain select of the built-in engines (20 of them: too many for a pick-one bar). */
function EngineSelect({ label, value, onChange, extra }: { label: string; value: string; onChange: (v: string) => void; extra?: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className="st-s-field">
      <label className="st-s-field__label" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="st-s-input st-eng-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {extra?.length ? (
          <optgroup label={W.yours}>
            {extra.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ) : null}
        <optgroup label={W.builtIn}>
          {ENGINE_SOUNDS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}

/** Edit an own sound: its name, engine type and rev hint (a checked one is checked again when those change); an old
 * one with no check keeps its Recorded RPM. */
function EditSound({ ws, sound, hear, onClose }: { ws: string; sound: OwnEngineSound; hear: Hear; onClose: () => void }) {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const [name, setName] = useState(sound.name);
  const [rpm, setRpm] = useState(sound.recordedRpm);
  const [like, setLike] = useState<EngineSoundId>(sound.like);
  const [hintLo, setHintLo] = useState(sound.hintFromRpm === undefined ? "" : String(sound.hintFromRpm));
  const [hintHi, setHintHi] = useState(sound.hintToRpm === undefined ? "" : String(sound.hintToRpm));
  /** the version saved against: got again after a 409 (the owner's typed edits stay) */
  const [version, setVersion] = useState(sound.version);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const bad = nameProblem(name);
  const hint = hintFrom(hintLo, hintHi);
  const checked = !!sound.check;
  const sfx = kindOf(sound) === "sfx";
  const draft: OwnEngineSound = { ...sound, name, recordedRpm: rpm, like };
  async function save() {
    setTried(true);
    if (bad || (!sfx && hint.problem) || busy) return;
    setBusy(true);
    setProblem(null);
    const hintChanged = (hint.hint?.hintFromRpm ?? null) !== (sound.hintFromRpm ?? null) || (hint.hint?.hintToRpm ?? null) !== (sound.hintToRpm ?? null);
    const recheck = !sfx && checked && (like !== sound.like || hintChanged);
    try {
      let next = await storiesApi().updateEngineSound(ws, sound.soundId, {
        version,
        name: name.trim(),
        ...(checked || sfx ? {} : { recordedRpm: rpm }),
        ...(sfx ? {} : { like }),
        ...(!sfx && hintChanged ? (hint.hint ?? { hintFromRpm: null, hintToRpm: null }) : {}),
      });
      if (recheck) {
        // saved; a check that still runs says so ("Still checking this sound…") and the owner taps Check again later
        try {
          next = await storiesApi().checkEngineSound(ws, sound.soundId);
          forgetOwnSound(sound.soundId);
        } catch (e) {
          toast.error(say(e, "That didn't work. Try again."));
        }
      }
      const saved = next;
      patch((l) => ({ ...l, sounds: l.sounds.map((s) => (s.soundId === saved.soundId ? saved : s)) }));
      celebrate(document.querySelector(".st-eng-edit"), 70);
      toast.success(`“${saved.name}” is saved.`);
      onClose();
    } catch (e) {
      if (isConflict(e)) {
        const fresh = (await reload())?.sounds.find((s) => s.soundId === sound.soundId);
        if (fresh) setVersion(fresh.version);
        setProblem(fresh ? UPLOAD_WORDS.changed : say(e, "That didn't save. Try again."));
      } else setProblem(say(e, "That didn't save. Try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <StSheet
      title={W.edit}
      className="st-eng-edit"
      onClose={onClose}
      actions={
        <>
          <button data-press="" type="button" className="st-btn" onClick={onClose}>
            {W.cancel}
          </button>
          <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled={busy || undefined} onClick={() => void save()}>
            <PressLabel state={busy ? "busy" : problem ? "error" : "idle"} busy="Saving…">
              {W.save}
            </PressLabel>
          </button>
        </>
      }
    >
      <TextField label="Name" value={name} onChange={setName} max={ENGINE_LIMITS.nameMax} problem={tried ? bad : null} />
      {sfx ? null : <EngineSelect label={W.engineType} value={like} onChange={(v) => setLike(v as EngineSoundId)} />}
      {sfx ? null : checked ? (
        <RevHint from={hintLo} to={hintHi} onFrom={setHintLo} onTo={setHintHi} problem={tried ? hint.problem : null} />
      ) : (
        <Slider label="Recorded RPM" min={RECORDED.min} max={RECORDED.max} step={RECORDED.step} value={rpm} words={rpmWords(rpm)} onChange={(n) => setRpm(Math.round(n))} />
      )}
      {!sfx && soundState(sound) === "ready" ? (
        <HearButton {...hear(`edit:${sound.soundId}`, `${name || sound.name} revving`, checked ? sweepSpec(draft) : ownSpec(draft), ownRef(draft))}>
          <span className="st-sd-hearrow__word">{checked ? W.sweep : W.hear}</span>
        </HearButton>
      ) : null}
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
    </StSheet>
  );
}

function RevPresets({ ws, lib, hear }: { ws: string; lib: EngineLibrary; hear: Hear }) {
  const { patch } = useEngineLibrary(ws);
  const toast = useToast();
  const hide = useHide(ws, lib);
  const [editing, setEditing] = useState<EnginePreset | "new" | null>(null);
  const [deleting, setDeleting] = useState<EnginePreset | null>(null);
  const hidden = new Set(lib.hiddenPresets);
  const builtIn = builtInPresetItems();
  const shown = builtIn.filter((p) => !hidden.has(p.id));
  const removed = builtIn.filter((p) => hidden.has(p.id));
  const full = lib.presets.length >= ENGINE_LIMITS.presets;
  const ownOf = (e: VehicleEngine) => ownRef(e.ownSoundId ? lib.sounds.find((s) => s.soundId === e.ownSoundId) : undefined);

  async function remove(p: EnginePreset) {
    setDeleting(null);
    try {
      await storiesApi().deleteEnginePreset(ws, p.presetId);
      patch((l) => ({ ...l, presets: l.presets.filter((x) => x.presetId !== p.presetId) }));
      toast.success(`“${p.name}” is deleted.`);
    } catch (e) {
      toast.error(say(e, "That preset wasn't deleted. Try again."));
    }
  }

  const row = (key: string, name: string, e: VehicleEngine, buttons: ReactNode) => (
    <li key={key} className="st-eng-row">
      <HearButton {...hear(`preset:${key}`, name, e, ownOf(e))} playWord="Hear" />
      <span className="st-eng-row__text">
        <span className="st-eng-row__name">{name}</span>
        <span className="st-eng-row__line">
          {e.ownSoundId ? (lib.sounds.find((s) => s.soundId === e.ownSoundId)?.name ?? engineSound(e.sound).label) : engineSound(e.sound).label} · {rpmLine(e.idleRpm, e.redlineRpm)}
        </span>
      </span>
      <span className="st-eng-row__btns">{buttons}</span>
    </li>
  );

  return (
    <section className="st-glass st-eng-box lift-in" aria-labelledby="st-eng-presets">
      <h2 className="st-eng-box__title" id="st-eng-presets">
        {W.presets}
      </h2>
      <h3 className="st-eng-list__head">Yours</h3>
      {lib.presets.length ? (
        <ul className="st-eng-list" aria-label="Your presets">
          {lib.presets.map((p) =>
            row(
              p.presetId,
              p.name,
              ownPresetItem(p).engine,
              <>
                <button data-press="" type="button" className="st-btn" aria-label={`${W.edit} ${p.name}`} onClick={() => setEditing(p)}>
                  {W.edit}
                </button>
                <button data-press="" type="button" className="st-btn" aria-label={`${W.delete} ${p.name}`} onClick={() => setDeleting(p)}>
                  {W.delete}
                </button>
              </>,
            ),
          )}
        </ul>
      ) : null}
      <button data-press=""
        type="button"
        className="st-btn st-eng-add"
        aria-disabled={full || undefined}
        title={full ? "You have 50 presets. Delete one first." : undefined}
        onClick={() => {
          if (full) toast.error("You have 50 presets. Delete one first.");
          else setEditing("new");
        }}
      >
        <StIcon name="plus" size={20} />
        Add
      </button>
      <h3 className="st-eng-list__head">Built-in</h3>
      <ul className="st-eng-list" aria-label="Built-in presets">
        {shown.map((p) =>
          row(
            p.id,
            p.name,
            p.engine,
            <button data-press="" type="button" className="st-btn" aria-label={`${W.remove} ${p.name}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenPresets: [...lib.hiddenPresets, p.id] }, `${p.name} is removed.`)}>
              {W.remove}
            </button>,
          ),
        )}
      </ul>
      {removed.length ? (
        <details className="st-s-tech st-eng-removed">
          <summary className="st-s-tech__sum">Removed ({removed.length})</summary>
          <ul className="st-eng-list">
            {removed.map((p) =>
              row(
                p.id,
                p.name,
                p.engine,
                <button data-press="" type="button" className="st-btn" aria-label={`${W.bringBack} ${p.name}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenPresets: lib.hiddenPresets.filter((x) => x !== p.id) }, `${p.name} is back.`)}>
                  {W.bringBack}
                </button>,
              ),
            )}
          </ul>
        </details>
      ) : null}
      {editing ? <PresetSheet ws={ws} lib={lib} preset={editing === "new" ? null : editing} hear={hear} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmEngineDelete name={deleting.name} line="This can't be undone. Vehicles keep the sound they have." onKeep={() => setDeleting(null)} onDelete={() => void remove(deleting)} />
      ) : null}
    </section>
  );
}

/** Add or Edit one of the owner's presets: a name, the engine (built-in or own), its RPMs and pitch. */
function PresetSheet({ ws, lib, preset, hear, onClose }: { ws: string; lib: EngineLibrary; preset: EnginePreset | null; hear: Hear; onClose: () => void }) {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const start: VehicleEngine = preset ? ownPresetItem(preset).engine : engineFrom(engineSound("v8_cross"));
  const [name, setName] = useState(preset?.name ?? "");
  const [e, setE] = useState<VehicleEngine>(start);
  /** the version saved against, and whether the stored preset has an own sound: both got again after a 409 */
  const [stored, setStored] = useState({ version: preset?.version ?? 0, hadOwn: !!preset?.ownSoundId });
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bad = nameProblem(name);
  const engineBad = checkEngine(e);
  const ready = readySounds(lib);
  const own = e.ownSoundId ? ready.find((s) => s.soundId === e.ownSoundId) : undefined;
  const pickValue = own ? `own:${own.soundId}` : e.sound;

  function pick(v: string) {
    if (v.startsWith("own:")) {
      const s = ready.find((x) => `own:${x.soundId}` === v);
      if (s) setE({ ...e, sound: s.like, ownSoundId: s.soundId });
      return;
    }
    const s = engineSound(v);
    setE({ sound: s.id, idleRpm: s.idleRpm, redlineRpm: s.redlineRpm, pitch: e.pitch });
  }

  async function save() {
    setTried(true);
    if (bad || engineBad || busy) return;
    setBusy(true);
    setProblem(null);
    const body = { name: name.trim(), sound: e.sound, ...(e.ownSoundId ? { ownSoundId: e.ownSoundId } : {}), idleRpm: e.idleRpm, redlineRpm: e.redlineRpm, pitch: e.pitch };
    try {
      // a preset that had an own sound and now has a built-in one says so (left out, the server keeps the own sound)
      const next = preset
        ? await storiesApi().updateEnginePreset(ws, preset.presetId, { ...body, ...(stored.hadOwn && !e.ownSoundId ? { ownSoundId: null } : {}), version: stored.version })
        : await storiesApi().createEnginePreset(ws, body);
      patch((l) => ({ ...l, presets: preset ? l.presets.map((p) => (p.presetId === next.presetId ? next : p)) : [...l.presets, next] }));
      celebrate(document.querySelector(".st-eng-preset"), 80);
      toast.success(`“${next.name}” is saved.`);
      onClose();
    } catch (err) {
      const fresh = preset && isConflict(err) ? (await reload())?.presets.find((p) => p.presetId === preset.presetId) : undefined;
      if (fresh) {
        setStored({ version: fresh.version, hadOwn: !!fresh.ownSoundId });
        setProblem(UPLOAD_WORDS.changed);
      } else setProblem(say(err, "That preset didn't save. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <StSheet
      title={preset ? W.edit : "New preset"}
      className="st-eng-preset"
      onClose={onClose}
      actions={
        <>
          <button data-press="" type="button" className="st-btn" onClick={onClose}>
            {W.cancel}
          </button>
          <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled={busy || undefined} onClick={() => void save()}>
            <PressLabel state={busy ? "busy" : problem ? "error" : "idle"} busy="Saving…">
              {W.save}
            </PressLabel>
          </button>
        </>
      }
    >
      <TextField label="Name" value={name} onChange={setName} max={ENGINE_LIMITS.nameMax} placeholder="My fast car" problem={tried ? bad : null} />
      <EngineSelect label={W.engine} value={pickValue} onChange={pick} extra={ready.map((s) => ({ value: `own:${s.soundId}`, label: s.name }))} />
      <Slider label={W.idle} min={ENGINE_LIMITS.idleMin} max={ENGINE_LIMITS.idleMax} step={ENGINE_LIMITS.idleStep} value={e.idleRpm} words={rpmWords(e.idleRpm)} onChange={(idleRpm) => setE({ ...e, idleRpm })} />
      <Slider label={W.redline} min={ENGINE_LIMITS.redlineMin} max={ENGINE_LIMITS.redlineMax} step={ENGINE_LIMITS.redlineStep} value={e.redlineRpm} words={rpmWords(e.redlineRpm)} onChange={(redlineRpm) => setE({ ...e, redlineRpm })} />
      <Slider label={W.pitch} min={ENGINE_LIMITS.pitchMin} max={ENGINE_LIMITS.pitchMax} step={ENGINE_LIMITS.pitchStep} value={e.pitch} words={pitchWords(e.pitch)} onChange={(pitch) => setE({ ...e, pitch: Math.round(pitch * 100) / 100 })} />
      {engineBad ? <Notice tone="bad">{engineBad}</Notice> : null}
      <HearButton {...hear("preset:sheet", `${name || "This preset"} revving`, e, ownRef(own))}>
        <span className="st-sd-hearrow__word">{W.hear}</span>
      </HearButton>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
    </StSheet>
  );
}

// ---------- replacing a built-in sound with the owner's own file (§45.56) ----------

interface Replace {
  ws: string;
  /** the file being sent for a slot: its progress 0..1 */
  sending: Partial<Record<EngineSlot, number>>;
  /** opens the file picker for this slot */
  pick(slot: EngineSlot): void;
  /** sends this file for this slot */
  send(slot: EngineSlot, file: File): void;
  back(slot: EngineSlot): void;
  rename(slot: EngineSlot): void;
  /** the one hidden file picker */
  input: ReactNode;
  /** the Back and Rename sheets */
  sheets: ReactNode;
}

/** Sends one file for a slot: an engine-kind sound "like" that engine, or an sfx-kind one; the slot waits for its check. */
async function sendForSlot(ws: string, slot: EngineSlot, file: File, onProgress: (n: number) => void): Promise<OwnEngineSound> {
  const id = slot.slice(slot.indexOf(":") + 1);
  const sfx = slot.startsWith("sfx:");
  const up = await storiesApi().engineSoundUpload(ws, {
    filename: file.name,
    contentType: soundType(file)!,
    size: file.size,
    name: nameFromFile(file),
    ...(sfx ? { kind: "sfx" as const } : { like: id as EngineSoundId }),
  });
  await putFile({ key: up.sound.soundId, uploadUrl: up.uploadUrl, headers: up.headers }, file, onProgress);
  const done = await storiesApi().engineSoundComplete(ws, up.sound.soundId);
  if (!sfx) rememberOwnFile(done.soundId, file);
  queueReplacement(ws, slot, done.soundId);
  return done;
}

function useReplace(ws: string, lib: EngineLibrary | null): Replace {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<EngineSlot | null>(null);
  const [sending, setSending] = useState<Partial<Record<EngineSlot, number>>>({});
  const [backing, setBacking] = useState<EngineSlot | null>(null);
  const [renaming, setRenaming] = useState<EngineSlot | null>(null);
  const [busy, setBusy] = useState(false);
  const [nameProblemText, setNameProblem] = useState<string | null>(null);
  const label = (slot: EngineSlot) => (slot.startsWith("engine:") ? engineLabel(lib, slot.slice(7) as EngineSoundId) : sfxName(lib, slot.slice(4)));

  // A slot that now has the owner's file gets its celebration.
  const had = useRef<Partial<Record<EngineSlot, string>> | null>(null);
  useEffect(() => {
    if (!lib) return;
    const now = lib.ownFor ?? {};
    const was = had.current;
    had.current = now;
    if (!was) return;
    for (const [slot, id] of Object.entries(now) as [EngineSlot, string][]) {
      if (was[slot] === id) continue;
      celebrate(document.querySelector(`[data-slot="${slot}"]`), 90);
      toast.success(`${label(slot)} uses your file.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib?.ownFor, toast]);

  function send(slot: EngineSlot, file: File) {
    const bad = soundFileProblem(file);
    if (bad) return toast.error(bad);
    if ((lib?.sounds.length ?? 0) >= ENGINE_LIMITS.ownSounds) return toast.error(UPLOAD_WORDS.full);
    if (sending[slot] !== undefined) return;
    setSending((all) => ({ ...all, [slot]: 0 }));
    void sendForSlot(ws, slot, file, (n) => setSending((all) => ({ ...all, [slot]: n })))
      .then((done) => {
        patch((l) => ({ ...l, sounds: [...l.sounds.filter((x) => x.soundId !== done.soundId), done] }));
      })
      .catch((e: unknown) => toast.error(say(e, "That sound didn't send. Try again.")))
      .finally(() => {
        setSending((all) => {
          const { [slot]: _gone, ...rest } = all;
          return rest;
        });
        void reload();
      });
  }

  async function goBack(slot: EngineSlot) {
    setBacking(null);
    dropPending(ws, slot);
    try {
      if (lib?.ownFor?.[slot]) {
        await saveLibrary(ws, (l) => {
          const { [slot]: _gone, ...ownFor } = l.ownFor ?? {};
          return { ownFor };
        });
      } else patch((l) => ({ ...l }));
      toast.success(`${label(slot)} is the built-in sound again.`);
    } catch (e) {
      toast.error(say(e, "That didn't work. Try again."));
      void reload();
    }
  }

  async function saveName(slot: EngineSlot, name: string | null) {
    setBusy(true);
    setNameProblem(null);
    try {
      await saveLibrary(ws, (l) => {
        const { [slot]: _old, ...names } = l.names ?? {};
        return { names: name && name !== builtInLabel(slot) ? { ...names, [slot]: name } : names };
      });
      celebrate(document.querySelector(`[data-slot="${slot}"]`), 70);
      toast.success(name ? `“${name}” is saved.` : `${builtInLabel(slot)} has its own name again.`);
      setRenaming(null);
    } catch (e) {
      setNameProblem(say(e, "That name didn't save. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const backLabel = backing ? builtInLabel(backing) : "";
  return {
    ws,
    sending,
    send,
    pick(slot) {
      target.current = slot;
      input.current?.click();
    },
    back: setBacking,
    rename(slot) {
      setNameProblem(null);
      setRenaming(slot);
    },
    input: (
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="st-s-sr st-eng-replace-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && target.current) send(target.current, file);
        }}
      />
    ),
    sheets: (
      <>
        {backing ? (
          <StSheet
            title={`Go back to the built-in ${backLabel}?`}
            onClose={() => setBacking(null)}
            actions={
              <>
                <button data-press="" type="button" className="st-btn" onClick={() => setBacking(null)}>
                  {W.keepFile}
                </button>
                <button data-press="strong" type="button" className="st-btn st-btn--main" onClick={() => void goBack(backing)}>
                  {W.goBack}
                </button>
              </>
            }
          >
            <p className="st-eng-sheet__line">Your file stays in Your sounds.</p>
          </StSheet>
        ) : null}
        {renaming ? (
          <NameSheet
            title={W.rename}
            start={label(renaming)}
            placeholder={builtInLabel(renaming)}
            busy={busy}
            problem={nameProblemText}
            onCancel={() => setRenaming(null)}
            onSave={(name) => void saveName(renaming, name)}
            extra={
              lib?.names?.[renaming] ? (
                <button data-press="" type="button" className="st-btn" aria-disabled={busy || undefined} onClick={() => !busy && void saveName(renaming, null)}>
                  {W.resetName}
                </button>
              ) : null
            }
          />
        ) : null}
      </>
    ),
  };
}

/** One built-in engine or effect: play, its name and line (or what its own file is doing), and its buttons. A file
 * dropped on the row replaces it too. */
function SlotRow({ slot, label, line, lib, replace, hear, children }: { slot: EngineSlot; label: string; line?: string; lib: EngineLibrary; replace: Replace; hear: HearProp; children?: ReactNode }) {
  const ws = replace.ws;
  const drop = useFileDrop({ scope: "element", checkFile: soundFileProblem, onFiles: (files) => files[0] && replace.send(slot, files[0]) });
  const progress = replace.sending[slot];
  const set = ownForSlot(lib, slot);
  const waiting = pendingFor(lib, ws, slot);
  const waitState = waiting ? soundState(waiting) : null;
  const replaced = !!set && soundState(set) === "ready";
  let status: ReactNode = line ? <span className="st-eng-row__line">{line}</span> : null;
  if (progress !== undefined) status = <ProgressBar value={progress} label={`Sending a file for ${label}`} />;
  else if (waitState === "checking" || waitState === "sending")
    status = (
      <span className="st-eng-row__line" role="status">
        {W.checkingFile}
      </span>
    );
  else if (waiting && waitState === "problem") status = <span className="st-eng-row__line st-eng-row__problem">{problemLine(waiting)}</span>;
  else if (replaced) status = <span className="st-eng-row__line st-eng-row__yours">{usingLine(set.name)}</span>;
  return (
    <li className={`st-eng-row st-eng-slot${drop.over ? " is-over" : ""}${replaced ? " is-replaced" : ""}`} data-slot={slot} {...drop.bind}>
      {waitState === "checking" && progress === undefined ? <ReloadSpark size={18} className="st-eng-row__spark" /> : null}
      <HearButton {...hear} playWord="Hear" />
      <span className="st-eng-row__text">
        <span className="st-eng-row__name">{label}</span>
        {status}
        {drop.refused ? <span className="st-eng-row__line st-eng-row__problem">{drop.refused}</span> : null}
      </span>
      <span className="st-eng-row__btns">
        <button data-press="" type="button" className="st-btn" aria-label={`${W.useMine}: ${label}`} aria-disabled={progress !== undefined || undefined} onClick={() => progress === undefined && replace.pick(slot)}>
          {W.useMine}
        </button>
        {replaced || waiting ? (
          <button data-press="" type="button" className="st-btn" aria-label={`${W.back}: ${label}`} onClick={() => replace.back(slot)}>
            {W.back}
          </button>
        ) : null}
        <button data-press="" type="button" className="st-btn" aria-label={`${W.rename} ${label}`} onClick={() => replace.rename(slot)}>
          {W.rename}
        </button>
        {children}
      </span>
    </li>
  );
}

/** "Car sounds": every built-in effect, the car's own first, then "More sounds" (folded). */
function CarSounds({ lib, hear, replace }: { lib: EngineLibrary; hear: (label: string, ref: SampleRef) => HearProp; replace: Replace }) {
  const others = CATALOG.sfx.map((e) => e.id).filter((id) => !CAR_SFX.includes(id));
  const row = (id: SfxId) => {
    const label = sfxName(lib, id);
    return <SlotRow key={id} slot={sfxSlot(id)} label={label} lib={lib} replace={replace} hear={hear(label, { kind: "sfx", id })} />;
  };
  return (
    <section className="st-glass st-eng-box lift-in" aria-labelledby="st-eng-car">
      <h2 className="st-eng-box__title" id="st-eng-car">
        {W.carSounds}
      </h2>
      <ul className="st-eng-list">{CAR_SFX.map(row)}</ul>
      <details className="st-s-tech st-eng-removed">
        <summary className="st-s-tech__sum">{W.moreSounds}</summary>
        <ul className="st-eng-list">{others.map(row)}</ul>
      </details>
    </section>
  );
}
