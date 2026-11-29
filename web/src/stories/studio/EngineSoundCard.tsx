// A vehicle's engine in its Sounds part (docs/CONTRACTS.md §45.54), above its car sounds: the engine it has (its name
// and one line), a big "Hear it rev", "Change engine" (the list of engines, each with its play button, filtered by
// Cars, Motorbikes, Trucks or Electric, the owner's own sounds too) and "No engine sound" (the old hum); the "Rev like"
// presets (a tap sets the engine, idle, redline and pitch); the Idle RPM, Redline RPM and Pitch sliders (letting go
// plays the rev); "Save as my preset"; and the way to the Engine sounds page. Saving the vehicle is the editor's own.
import { useState } from "react";
import { A } from "../../components/ui.tsx";
import { storiesApi } from "../api/client.ts";
import type { EngineLibrary } from "../api/types.ts";
import { checkEngine, ENGINE_LIMITS, engineSound, rpmWords, type EngineFamily } from "../engine/engineSounds.ts";
import type { VehicleEngine } from "../engine/types.ts";
import { storiesHref } from "../routes.ts";
import { useEngine, type OwnSoundRef } from "./enginePlayer.ts";
import { ENGINE_WORDS as W, engineFrom, FAMILIES, NameSheet, ownPresetItem, ownRef, pitchWords, readySounds, recordedLine, shownPresets, shownSounds, useEngineLibrary } from "./EngineSoundLib.tsx";
import { celebrate, Chip, HearButton, Notice, Pick, Slider, StSheet, type HearProp } from "./kit.tsx";
import { say } from "./words.ts";
import "../styles/sd-engine.css";

/** How many "Rev like" presets show before "More presets". */
const FIRST_PRESETS = 8;

/** The own sound the engine uses, when it is still there. */
function ownOf(lib: EngineLibrary | null, e: VehicleEngine | undefined) {
  return e?.ownSoundId ? lib?.sounds.find((s) => s.soundId === e.ownSoundId) : undefined;
}

export function EngineSoundCard({ ws, engine, onChange }: { ws: string | null; engine: VehicleEngine | undefined; onChange: (e: VehicleEngine | undefined) => void }) {
  const { lib, error, reload, patch } = useEngineLibrary(ws);
  const player = useEngine();
  const [savedName, setSavedName] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const [naming, setNaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [morePresets, setMorePresets] = useState(false);

  const own = ownOf(lib, engine);
  const ownGone = !!engine?.ownSoundId && !!lib && !own;
  const built = engine ? engineSound(engine.sound) : null;
  const presets = shownPresets(lib);
  const problem = engine ? checkEngine(engine) : null;

  const hear = (key: string, label: string, spec: VehicleEngine, ref?: OwnSoundRef | null): HearProp => ({
    label,
    playing: player.playing === key,
    state: player.state,
    onHear: () => player.toggle(key, spec, ref ?? null),
  });

  /** A slider moved: the engine at the new number, no longer the preset it came from. */
  const set = (patchE: Partial<VehicleEngine>) => {
    if (!engine) return;
    const { presetId: _from, ...rest } = engine;
    onChange({ ...rest, ...patchE });
  };
  const playNow = (spec: VehicleEngine) => player.play("card", spec, ownRef(ownOf(lib, spec)));

  async function savePreset(name: string, from: HTMLElement | null) {
    if (!ws || !engine) return;
    setSaving(true);
    setSaveProblem(null);
    try {
      const p = await storiesApi().createEnginePreset(ws, {
        name,
        sound: engine.sound,
        ...(engine.ownSoundId ? { ownSoundId: engine.ownSoundId } : {}),
        idleRpm: engine.idleRpm,
        redlineRpm: engine.redlineRpm,
        pitch: engine.pitch,
      });
      patch((l) => ({ ...l, presets: [...l.presets, p] }));
      onChange(ownPresetItem(p).engine);
      setNaming(false);
      celebrate(from, 80);
      setSavedName(p.name);
    } catch (e) {
      setSaveProblem(say(e, "That preset didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const title = own ? own.name : built ? built.label : W.none;
  const line = own ? recordedLine(own) : ownGone ? `Your sound is gone. It uses the ${built!.label} sound.` : built ? built.line : W.noneLine;
  const shown = morePresets ? presets : presets.slice(0, FIRST_PRESETS);

  return (
    <section className="st-s-field st-eng" aria-labelledby="st-eng-t">
      <div className="st-eng-card">
        <span className="st-s-field__label" id="st-eng-t">
          {W.engine}
        </span>
        <p className="st-eng-card__name">{title}</p>
        <p className="st-eng-card__line">{line}</p>
        <div className="st-eng-card__btns">
          {engine ? (
            <HearButton {...hear("card", `${title} revving`, engine, ownRef(own))} className="st-eng-card__hear">
              <span className="st-sd-hearrow__word">{W.hear}</span>
            </HearButton>
          ) : null}
          <button type="button" className="st-btn" aria-haspopup="dialog" onClick={() => setListing(true)}>
            {engine ? W.change : W.pick}
          </button>
          {engine ? (
            <button type="button" className="st-btn" onClick={() => onChange(undefined)}>
              {W.none}
            </button>
          ) : null}
        </div>
      </div>

      {error && !lib ? (
        <Notice tone="bad" action={<button type="button" className="st-btn" onClick={() => void reload()}>Try again</button>}>
          {error}
        </Notice>
      ) : null}
      {savedName ? <Notice tone="good">{`“${savedName}” is saved.`}</Notice> : null}
      {player.failed === "card" ? <Notice tone="bad">{W.failedOwn}</Notice> : null}

      <div className="st-s-field" role="group" aria-labelledby="st-eng-rev">
        <span className="st-s-field__label" id="st-eng-rev">
          {W.revLike}
        </span>
        <div className="st-s-chips st-sd-chips">
          {shown.map((p) => (
            <Chip key={p.id} on={engine?.presetId === p.id} onToggle={() => onChange(p.engine)} hear={{ ...hear(`preset:${p.id}`, p.name, p.engine, ownRef(ownOf(lib, p.engine))), playWord: "Hear" }}>
              {p.name}
            </Chip>
          ))}
        </div>
        {presets.length > FIRST_PRESETS ? (
          <button type="button" className="st-btn st-sd-more" aria-expanded={morePresets} onClick={() => setMorePresets(!morePresets)}>
            {morePresets ? "Fewer presets" : "More presets"}
          </button>
        ) : null}
      </div>

      {engine ? (
        <div className="st-eng-sliders">
          <Slider
            label={W.idle}
            min={ENGINE_LIMITS.idleMin}
            max={ENGINE_LIMITS.idleMax}
            step={ENGINE_LIMITS.idleStep}
            value={engine.idleRpm}
            words={rpmWords(engine.idleRpm)}
            onChange={(idleRpm) => set({ idleRpm })}
            onCommit={(idleRpm) => playNow({ ...engine, idleRpm })}
          />
          <Slider
            label={W.redline}
            min={ENGINE_LIMITS.redlineMin}
            max={ENGINE_LIMITS.redlineMax}
            step={ENGINE_LIMITS.redlineStep}
            value={engine.redlineRpm}
            words={rpmWords(engine.redlineRpm)}
            onChange={(redlineRpm) => set({ redlineRpm })}
            onCommit={(redlineRpm) => playNow({ ...engine, redlineRpm })}
          />
          <Slider
            label={W.pitch}
            min={ENGINE_LIMITS.pitchMin}
            max={ENGINE_LIMITS.pitchMax}
            step={ENGINE_LIMITS.pitchStep}
            value={engine.pitch}
            words={pitchWords(engine.pitch)}
            onChange={(pitch) => set({ pitch: Math.round(pitch * 100) / 100 })}
            onCommit={(pitch) => playNow({ ...engine, pitch: Math.round(pitch * 100) / 100 })}
          />
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
          <div className="st-eng-card__btns">
            <button
              type="button"
              className="st-btn"
              aria-disabled={!ws || !!problem || undefined}
              title={problem ?? undefined}
              onClick={() => {
                if (ws && !problem) {
                  setSaveProblem(null);
                  setSavedName(null);
                  setNaming(true);
                }
              }}
            >
              {W.savePreset}
            </button>
            <A href={storiesHref({ name: "engine_sounds" })} className="st-btn st-eng-link">
              {W.library}
            </A>
          </div>
        </div>
      ) : (
        <A href={storiesHref({ name: "engine_sounds" })} className="st-btn st-eng-link">
          {W.library}
        </A>
      )}

      {listing ? (
        <EngineList
          lib={lib}
          engine={engine}
          hear={hear}
          onClose={() => setListing(false)}
          onPick={(next) => {
            setListing(false);
            onChange(next);
          }}
        />
      ) : null}
      {naming ? (
        <NameSheet
          title={W.savePreset}
          busy={saving}
          problem={saveProblem}
          onCancel={() => setNaming(false)}
          onSave={(name) => void savePreset(name, document.querySelector(".st-eng-card"))}
        />
      ) : null}
    </section>
  );
}

/** "Change engine": every engine as a row (play, name, line), the owner's own sounds first, a family filter on top. */
function EngineList({
  lib,
  engine,
  hear,
  onClose,
  onPick,
}: {
  lib: EngineLibrary | null;
  engine: VehicleEngine | undefined;
  hear: (key: string, label: string, spec: VehicleEngine, ref?: OwnSoundRef | null) => HearProp;
  onClose: () => void;
  onPick: (e: VehicleEngine) => void;
}) {
  const [family, setFamily] = useState<EngineFamily | "all">("all");
  const sounds = shownSounds(lib, engine && !engine.ownSoundId ? engine.sound : undefined).filter((s) => family === "all" || s.family === family);
  const owns = family === "all" ? readySounds(lib) : [];
  return (
    <StSheet title={engine ? W.change : W.pick} onClose={onClose} wide className="st-eng-list-sheet">
      <Pick label="Show" value={family} options={FAMILIES} onChange={setFamily} />
      {owns.length ? (
        <>
          <h3 className="st-eng-list__head">{W.yours}</h3>
          <ul className="st-eng-list" aria-label={W.yours}>
            {owns.map((s) => {
              const like = engineSound(s.like);
              const spec: VehicleEngine = { sound: s.like, ownSoundId: s.soundId, idleRpm: engine?.idleRpm ?? like.idleRpm, redlineRpm: engine?.redlineRpm ?? like.redlineRpm, pitch: 1 };
              const on = engine?.ownSoundId === s.soundId;
              return (
                <li key={s.soundId} className={`st-eng-row${on ? " is-on" : ""}`}>
                  <HearButton {...hear(`own:${s.soundId}`, s.name, spec, ownRef(s))} playWord="Hear" />
                  <span className="st-eng-row__text">
                    <span className="st-eng-row__name">{s.name}</span>
                    <span className="st-eng-row__line">{recordedLine(s)}</span>
                  </span>
                  <button type="button" className={`st-btn${on ? "" : " st-eng-row__pick"}`} aria-pressed={on} onClick={() => onPick(spec)}>
                    {on ? "Picked ✓" : "Pick"}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <h3 className="st-eng-list__head">{W.builtIn}</h3>
      {sounds.length ? (
        <ul className="st-eng-list" aria-label={W.builtIn}>
          {sounds.map((s) => {
            const spec = engineFrom(s);
            const on = !!engine && !engine.ownSoundId && engine.sound === s.id;
            return (
              <li key={s.id} className={`st-eng-row${on ? " is-on" : ""}`}>
                <HearButton {...hear(`sound:${s.id}`, s.label, spec)} playWord="Hear" />
                <span className="st-eng-row__text">
                  <span className="st-eng-row__name">{s.label}</span>
                  <span className="st-eng-row__line">{s.line}</span>
                </span>
                <button type="button" className="st-btn" aria-pressed={on} onClick={() => onPick(on ? engine! : spec)}>
                  {on ? "Picked ✓" : "Pick"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="st-eng-sheet__line">None here. Bring some back on the Engine sounds page.</p>
      )}
    </StSheet>
  );
}
