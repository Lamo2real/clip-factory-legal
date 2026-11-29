// Clips Funded › Vehicles › Engine sounds (docs/CONTRACTS.md §45.54, /stories/vehicles/engine-sounds; /stories/cars/…
// too): every engine a vehicle can have, and everything here can be changed or taken away (the owner: "nothing should
// not be deletable"). Built-in engines (▶, name, line, Remove; "Removed (n)" folds the removed ones with Bring back),
// the owner's own sounds (drop a file or Pick a file; Edit its name, the RPM it was recorded at and the engine it is
// most like; Delete after a "can't be undone" sheet) and the rev presets (built-in: Remove / Bring back; the owner's:
// Add, Edit, Delete). A built-in one is only hidden (ENGLIB), so Bring back always works.
import "../styles/studio.css";
import "../styles/sd-sounds.css";
import "../styles/sd-engine.css";
import { useId, useRef, useState, type ReactNode } from "react";
import { putFile } from "../../api/upload.ts";
import { A } from "../../components/ui.tsx";
import { DropOverlay } from "../../components/DropOverlay.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { useFileDrop } from "../../lib/useFileDrop.ts";
import { storiesApi } from "../api/client.ts";
import type { EngineLibrary, EnginePreset, OwnEngineSound } from "../api/types.ts";
import { checkEngine, ENGINE_LIMITS, ENGINE_SOUNDS, engineSound, rpmWords, type EngineFamily } from "../engine/engineSounds.ts";
import type { EngineSoundId, VehicleEngine } from "../engine/types.ts";
import { storiesHref } from "../routes.ts";
import { forgetOwnSound, rememberOwnFile, useEngine, type OwnSoundRef } from "../studio/enginePlayer.ts";
import {
  builtInPresetItems,
  ConfirmEngineDelete,
  ENGINE_WORDS as W,
  engineFrom,
  FAMILIES,
  likeName,
  nameProblem,
  ownPresetItem,
  ownRef,
  pitchWords,
  readySounds,
  recordedLine,
  rpmLine,
  useEngineLibrary,
} from "../studio/EngineSoundLib.tsx";
import { Busy, celebrate, HearButton, Notice, Pick, ProgressBar, Slider, StSheet, TextField, type HearProp } from "../studio/kit.tsx";
import { SAMPLE_WORDS } from "../studio/samples.ts";
import { isConflict, say } from "../studio/words.ts";
import { setStoriesDevicePref } from "../prefs.ts";
import { StIcon } from "../ui.tsx";

/** The sound files the API takes, and their words. */
const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  webm: "audio/webm",
  flac: "audio/flac",
};
const OK_TYPES = new Set(["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/webm", "audio/flac"]);
const ACCEPT = [...OK_TYPES, ...Object.keys(TYPES).map((e) => `.${e}`)].join(",");
export const UPLOAD_WORDS = {
  badType: "Pick an MP3, WAV, M4A, AAC, OGG, WebM or FLAC sound.",
  tooBig: "That sound file is too big. Pick one under 15 MB.",
  full: "You have 30 sounds. Delete one first.",
  oneAtATime: "One file at a time.",
  none: "No sounds yet. Drop an engine recording here.",
  sendingLeft: "Sending…",
  changed: "This changed somewhere else. Check it and save again.",
} as const;
const RECORDED = { min: 300, max: 20000, step: 100 } as const;

/** The type the API is sent: the file's own, else from its ending (.mp3), else none. */
export function soundType(file: File): string | null {
  if (OK_TYPES.has(file.type)) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[ext] ?? null;
}

/** Why this file can't be a sound, or null. */
export function soundFileProblem(file: File): string | null {
  if (!soundType(file)) return UPLOAD_WORDS.badType;
  if (file.size > ENGINE_LIMITS.ownBytes) return UPLOAD_WORDS.tooBig;
  return null;
}

/** A first name for a sent file: its name without the ending, up to 40 letters. */
export function nameFromFile(file: File): string {
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  return (base || "My engine").slice(0, ENGINE_LIMITS.nameMax).trim();
}

/** How an own sound plays: its own recording, at the RPMs of the engine it is most like. */
function ownSpec(s: OwnEngineSound): VehicleEngine {
  const like = engineSound(s.like);
  return { sound: s.like, ownSoundId: s.soundId, idleRpm: like.idleRpm, redlineRpm: like.redlineRpm, pitch: 1 };
}

export function EngineSoundsScreen({ ws }: { ws: string }) {
  const { lib, error, reload } = useEngineLibrary(ws);
  const player = useEngine();
  const hear = (key: string, label: string, spec: VehicleEngine, ref?: OwnSoundRef | null): HearProp => ({
    label,
    playing: player.playing === key,
    state: player.state,
    onHear: () => player.toggle(key, spec, ref ?? null),
  });
  return (
    <section className="st-page st-studio st-s-make st-eng-page">
      <A href={storiesHref({ name: "cars" })} className="st-s-back st-s-back--orb">
        <span className="st-s-back__orb">‹</span> Vehicles
      </A>
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <h1 className="st-s-head__title">{W.library}</h1>
          <p className="st-s-head__lede">Pick how your vehicles sound.</p>
        </div>
      </header>
      {player.state === "off" ? (
        <div className="st-sd-hint" role="status">
          <span className="st-sd-hint__text">{SAMPLE_WORDS.soundsOff}</span>
          <button type="button" className="st-btn st-sd-hint__btn" onClick={() => setStoriesDevicePref("sound.enabled", true)}>
            {SAMPLE_WORDS.turnOn}
          </button>
        </div>
      ) : null}
      {error && !lib ? (
        <Notice tone="bad" action={<button type="button" className="st-btn" onClick={() => void reload()}>Try again</button>}>
          {error}
        </Notice>
      ) : !lib ? (
        <Busy plate>Getting your engine sounds…</Busy>
      ) : (
        <>
          <BuiltInEngines ws={ws} lib={lib} hear={hear} />
          <YourSounds ws={ws} lib={lib} hear={hear} failed={player.failed} />
          <RevPresets ws={ws} lib={lib} hear={hear} />
        </>
      )}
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

function BuiltInEngines({ ws, lib, hear }: { ws: string; lib: EngineLibrary; hear: Hear }) {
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
          {shown.map((s) => (
            <li key={s.id} className="st-eng-row">
              <HearButton {...hear(`sound:${s.id}`, s.label, engineFrom(s))} playWord="Hear" />
              <span className="st-eng-row__text">
                <span className="st-eng-row__name">{s.label}</span>
                <span className="st-eng-row__line">{s.line}</span>
              </span>
              <button type="button" className="st-btn" aria-label={`${W.remove} ${s.label}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenSounds: [...lib.hiddenSounds, s.id] }, `${s.label} is removed.`)}>
                {W.remove}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="st-eng-sheet__line">None here.</p>
      )}
      {removed.length ? (
        <details className="st-s-tech st-eng-removed">
          <summary className="st-s-tech__sum">Removed ({removed.length})</summary>
          <ul className="st-eng-list">
            {removed.map((s) => (
              <li key={s.id} className="st-eng-row">
                <HearButton {...hear(`sound:${s.id}`, s.label, engineFrom(s))} playWord="Hear" />
                <span className="st-eng-row__text">
                  <span className="st-eng-row__name">{s.label}</span>
                  <span className="st-eng-row__line">{s.line}</span>
                </span>
                <button type="button" className="st-btn" aria-label={`${W.bringBack} ${s.label}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenSounds: lib.hiddenSounds.filter((x) => x !== s.id) }, `${s.label} is back.`)}>
                  {W.bringBack}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

interface Sending {
  key: string;
  /** once the API made it */
  soundId?: string;
  name: string;
  progress: number;
}

function YourSounds({ ws, lib, hear, failed }: { ws: string; lib: EngineLibrary; hear: Hear; failed: string | null }) {
  const { patch } = useEngineLibrary(ws);
  const toast = useToast();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<OwnEngineSound | null>(null);
  const [deleting, setDeleting] = useState<OwnEngineSound | null>(null);
  const full = lib.sounds.length >= ENGINE_LIMITS.ownSounds;

  async function send(file: File) {
    setProblem(null);
    if (sending) return;
    if (full) return setProblem(UPLOAD_WORDS.full);
    const bad = soundFileProblem(file);
    if (bad) return setProblem(bad);
    const name = nameFromFile(file);
    const key = `${Date.now()}`;
    setSending({ key, name, progress: 0 });
    try {
      const up = await storiesApi().engineSoundUpload(ws, { filename: file.name, contentType: soundType(file)!, size: file.size, name });
      setSending((s) => (s?.key === key ? { ...s, soundId: up.sound.soundId } : s));
      await putFile({ key: up.sound.soundId, uploadUrl: up.uploadUrl, headers: up.headers }, file, (progress) => setSending((s) => (s?.key === key ? { ...s, progress } : s)));
      const done = await storiesApi().engineSoundComplete(ws, up.sound.soundId);
      rememberOwnFile(done.soundId, file);
      patch((l) => ({ ...l, sounds: [...l.sounds.filter((s) => s.soundId !== done.soundId), done] }));
      celebrate(box.current, 90);
      toast.success(`“${done.name}” is added.`);
    } catch (e) {
      setProblem(say(e, "That sound didn't send. Try again."));
    } finally {
      setSending(null);
    }
  }

  const drop = useFileDrop({
    scope: "element",
    checkFile: soundFileProblem,
    maxFiles: 1,
    tooMany: UPLOAD_WORDS.oneAtATime,
    onFiles: (files) => void send(files[0]!),
    busy: sending ? "Wait a moment." : null,
  });
  const shown = problem ?? drop.refused;

  async function remove(s: OwnEngineSound) {
    setDeleting(null);
    try {
      await storiesApi().deleteEngineSound(ws, s.soundId);
      forgetOwnSound(s.soundId);
      patch((l) => ({ ...l, sounds: l.sounds.filter((x) => x.soundId !== s.soundId) }));
      toast.success(`“${s.name}” is deleted.`);
    } catch (e) {
      toast.error(say(e, "That sound wasn't deleted. Try again."));
    }
  }

  return (
    <section className="st-glass st-eng-box st-drop-host lift-in" aria-labelledby="st-eng-yours" ref={box} {...drop.bind}>
      <DropOverlay drop={drop} scope="element" look="stories" words={{ file: W.letGo, busy: "Sending the sound…" }} icon={<StIcon name="music" size={40} />} />
      <h2 className="st-eng-box__title" id="st-eng-yours">
        {W.yours}
      </h2>
      {lib.sounds.length || sending ? (
        <ul className="st-eng-list">
          {lib.sounds.map((s) =>
            s.status !== "ready" ? (
              sending?.soundId === s.soundId ? null : (
                // half-sent (the file never arrived): no play, no pick, only Delete
                <li key={s.soundId} className="st-eng-row is-sending">
                  <span className="st-eng-row__text">
                    <span className="st-eng-row__name">{s.name}</span>
                    <span className="st-eng-row__line">{UPLOAD_WORDS.sendingLeft}</span>
                  </span>
                  <span className="st-eng-row__btns">
                    <button type="button" className="st-btn" aria-label={`${W.delete} ${s.name}`} onClick={() => setDeleting(s)}>
                      {W.delete}
                    </button>
                  </span>
                </li>
              )
            ) : (
            <li key={s.soundId} className="st-eng-row">
              <HearButton {...hear(`own:${s.soundId}`, s.name, ownSpec(s), ownRef(s))} playWord="Hear" />
              <span className="st-eng-row__text">
                <span className="st-eng-row__name">{s.name}</span>
                <span className="st-eng-row__line">{failed === `own:${s.soundId}` ? W.failedOwn : recordedLine(s)}</span>
              </span>
              <span className="st-eng-row__btns">
                <button type="button" className="st-btn" aria-label={`${W.edit} ${s.name}`} onClick={() => setEditing(s)}>
                  {W.edit}
                </button>
                <button type="button" className="st-btn" aria-label={`${W.delete} ${s.name}`} onClick={() => setDeleting(s)}>
                  {W.delete}
                </button>
              </span>
            </li>
            ),
          )}
          {sending ? (
            <li className="st-eng-row is-sending">
              <span className="st-eng-row__text">
                <span className="st-eng-row__name">{sending.name}</span>
                <ProgressBar value={sending.progress} label={`Sending ${sending.name}`} />
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
      <div className={`st-eng-drop${drop.over ? " is-over" : ""}`}>
        <span className="st-eng-drop__words">{W.drop}</span>
        <input
          type="file"
          accept={ACCEPT}
          className="st-s-sr"
          id={`${id}-f`}
          aria-disabled={full || !!sending || undefined}
          onClick={(e) => {
            if (!full && !sending) return;
            e.preventDefault();
            if (full) setProblem(UPLOAD_WORDS.full);
          }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void send(f);
          }}
        />
        <label htmlFor={`${id}-f`} className="st-btn st-btn--main" aria-disabled={full || !!sending || undefined}>
          <StIcon name="plus" size={20} />
          {W.pickFile}
        </label>
        <span className="st-s-field__hint">MP3, WAV, M4A, AAC, OGG, WebM or FLAC. Up to 15 MB.</span>
      </div>
      {!lib.sounds.length && !sending ? <p className="st-eng-sheet__line">{UPLOAD_WORDS.none}</p> : null}
      {shown ? <Notice tone="bad">{shown}</Notice> : null}
      {editing ? <EditSound ws={ws} sound={editing} hear={hear} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmEngineDelete
          name={deleting.name}
          line={`This can't be undone. Vehicles that use it go back to the ${likeName(deleting.like)} sound.`}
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

function EditSound({ ws, sound, hear, onClose }: { ws: string; sound: OwnEngineSound; hear: Hear; onClose: () => void }) {
  const { patch, reload } = useEngineLibrary(ws);
  const toast = useToast();
  const [name, setName] = useState(sound.name);
  const [rpm, setRpm] = useState(sound.recordedRpm);
  const [like, setLike] = useState<EngineSoundId>(sound.like);
  /** the version saved against: got again after a 409 (the owner's typed edits stay) */
  const [version, setVersion] = useState(sound.version);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const bad = nameProblem(name);
  const draft: OwnEngineSound = { ...sound, name, recordedRpm: rpm, like };
  async function save() {
    setTried(true);
    if (bad || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const next = await storiesApi().updateEngineSound(ws, sound.soundId, { version, name: name.trim(), recordedRpm: rpm, like });
      patch((l) => ({ ...l, sounds: l.sounds.map((s) => (s.soundId === next.soundId ? next : s)) }));
      celebrate(document.querySelector(".st-eng-edit"), 70);
      toast.success(`“${next.name}” is saved.`);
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
          <button type="button" className="st-btn" onClick={onClose}>
            {W.cancel}
          </button>
          <button type="button" className="st-btn st-btn--main" aria-disabled={busy || undefined} onClick={() => void save()}>
            {busy ? "Saving…" : W.save}
          </button>
        </>
      }
    >
      <TextField label="Name" value={name} onChange={setName} max={ENGINE_LIMITS.nameMax} problem={tried ? bad : null} />
      <Slider label="Recorded RPM" min={RECORDED.min} max={RECORDED.max} step={RECORDED.step} value={rpm} words={rpmWords(rpm)} onChange={(n) => setRpm(Math.round(n))} />
      <EngineSelect label="Sounds most like" value={like} onChange={(v) => setLike(v as EngineSoundId)} />
      <HearButton {...hear(`edit:${sound.soundId}`, `${name || sound.name} revving`, ownSpec(draft), ownRef(draft))}>
        <span className="st-sd-hearrow__word">{W.hear}</span>
      </HearButton>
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
                <button type="button" className="st-btn" aria-label={`${W.edit} ${p.name}`} onClick={() => setEditing(p)}>
                  {W.edit}
                </button>
                <button type="button" className="st-btn" aria-label={`${W.delete} ${p.name}`} onClick={() => setDeleting(p)}>
                  {W.delete}
                </button>
              </>,
            ),
          )}
        </ul>
      ) : null}
      <button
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
            <button type="button" className="st-btn" aria-label={`${W.remove} ${p.name}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenPresets: [...lib.hiddenPresets, p.id] }, `${p.name} is removed.`)}>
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
                <button type="button" className="st-btn" aria-label={`${W.bringBack} ${p.name}`} aria-disabled={hide.busy || undefined} onClick={() => void hide.save({ hiddenPresets: lib.hiddenPresets.filter((x) => x !== p.id) }, `${p.name} is back.`)}>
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
          <button type="button" className="st-btn" onClick={onClose}>
            {W.cancel}
          </button>
          <button type="button" className="st-btn st-btn--main" aria-disabled={busy || undefined} onClick={() => void save()}>
            {busy ? "Saving…" : W.save}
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
