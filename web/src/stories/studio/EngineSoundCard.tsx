// A vehicle's engine in its Sounds part (docs/CONTRACTS.md §45.54), above its car sounds: the engine it has (its name
// and one line), a big "Hear it rev", "Change engine" (the list of engines, each with its play button, filtered by
// Cars, Motorbikes, Trucks or Electric, the owner's own sounds too) and "No engine sound" (the old hum); the "Rev like"
// presets (a tap sets the engine, idle, redline and pitch); the Idle RPM, Redline RPM and Pitch sliders (letting go
// plays the rev); "Save as my preset"; and the way to the Engine sounds page. Saving the vehicle is the editor's own.
// Round 3 (§45.56): one line on top says "This car's engine: “name”" (the owner's name for a built-in, "(your file)"
// when the owner replaced it, which is then what plays); "Hear a launch" plays a launch, three upshifts and a stop;
// a closed "More details" fold holds the gearbox (Gears, Gear ratios, Final drive, Wheel size, Shift at, "Use the
// usual ones"). The gearbox stays when a preset or another engine is picked (a Shift at above the new redline goes).
import { useEffect, useId, useState } from "react";
import { A } from "../../components/ui.tsx";
import { storiesApi } from "../api/client.ts";
import type { EngineLibrary } from "../api/types.ts";
import { checkEngine, ENGINE_LIMITS, engineSound, GEARBOX_LIMITS, gearboxFor, rpmWords, type EngineFamily } from "../engine/engineSounds.ts";
import type { GearboxSettings, VehicleEngine } from "../engine/types.ts";
import { storiesHref } from "../routes.ts";
import { playEngine, useEngine, type OwnSoundRef } from "./enginePlayer.ts";
import {
  ENGINE_WORDS as W,
  engineFrom,
  engineLabel,
  engineSlot,
  FAMILIES,
  heardEngine,
  NameSheet,
  ownPresetItem,
  ownRef,
  pitchWords,
  readyLine,
  readySounds,
  replacementOf,
  shownPresets,
  shownSounds,
  useEngineLibrary,
  usingLine,
} from "./EngineSoundLib.tsx";
import { celebrate, Chip, HearButton, Notice, Pick, Slider, StSheet, type HearProp } from "./kit.tsx";
import { say } from "./words.ts";
import "../styles/sd-engine.css";
import { StIcon } from "../ui.tsx";

/** How many "Rev like" presets show before "More presets". */
const FIRST_PRESETS = 8;

/** A picked engine keeps the car's own gearbox (a Shift at above its redline goes). */
export function keepGearbox(next: VehicleEngine, was: VehicleEngine | undefined): VehicleEngine {
  const g = was?.gearbox;
  if (!g) return next;
  const { shiftRpm, ...rest } = g;
  const gearbox: GearboxSettings = shiftRpm !== undefined && shiftRpm <= next.redlineRpm ? g : rest;
  return Object.keys(gearbox).length ? { ...next, gearbox } : next;
}

/** "3.6, 2.2, 1.5" */
export function ratiosWords(r: readonly number[]): string {
  return r.map((v) => String(Math.round(v * 100) / 100)).join(", ");
}

/** The ratios as typed ("3.6, 2.2 1.5"), or null when it is not a list of numbers. */
export function ratiosFrom(text: string): number[] | null {
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return null;
  const n = parts.map(Number);
  return n.every((v) => Number.isFinite(v)) ? n : null;
}

/** The most gears these ratios can grow to: each added one at least 0.01 below the one before, none under 0.3. */
export function gearsMaxFor(r: readonly number[]): number {
  const G = GEARBOX_LIMITS;
  const last = r[r.length - 1];
  if (last === undefined) return G.gearsMax;
  return Math.max(r.length, Math.min(G.gearsMax, r.length + Math.round(last * 100) - Math.round(G.ratioMin * 100)));
}

/** The gear ratios for `gears` gears: the first ones kept, more made by going on the way the last two step, spaced
 * closer when that would go under 0.3, so they stay 0.3 or more and each smaller than the one before. */
export function ratiosFor(r: readonly number[], gears: number): number[] {
  const out = r.slice(0, Math.min(gears, gearsMaxFor(r)));
  const need = Math.min(gears, gearsMaxFor(r)) - out.length;
  if (need <= 0) return out;
  // in hundredths, so the rounding never makes two the same
  const min = Math.round(GEARBOX_LIMITS.ratioMin * 100);
  const last = Math.round((out[out.length - 1] ?? 3.6) * 100);
  let step = out.length >= 2 ? Math.min(0.95, out[out.length - 1]! / out[out.length - 2]!) : 0.75;
  if (last * Math.pow(step, need) < min) step = Math.pow(min / last, 1 / need);
  let prev = last;
  for (let k = 1; k <= need; k += 1) {
    const v = Math.max(min + (need - k), Math.min(prev - 1, Math.round(last * Math.pow(step, k))));
    out.push(v / 100);
    prev = v;
  }
  return out;
}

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

  /** A slider moved: the engine at the new number, no longer the preset it came from (a Shift at above a lowered
   * redline goes, so the car can still be saved). */
  const set = (patchE: Partial<VehicleEngine>) => {
    if (!engine) return;
    const { presetId: _from, ...rest } = engine;
    onChange(keepGearbox({ ...rest, ...patchE }, engine));
  };
  const playNow = (spec: VehicleEngine) => {
    const h = heardEngine(lib, spec);
    player.play("card", h.spec, h.ref);
  };
  const playLaunch = (spec: VehicleEngine) => {
    if (checkEngine(spec)) return;
    const h = heardEngine(lib, spec);
    playEngine("launch", h.spec, h.ref, "launch");
  };
  /** A preset or an engine picked: it keeps this car's gearbox. */
  const pickEngine = (next: VehicleEngine) => onChange(keepGearbox(next, engine));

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
      pickEngine(ownPresetItem(p).engine);
      setNaming(false);
      celebrate(from, 80);
      setSavedName(p.name);
    } catch (e) {
      setSaveProblem(say(e, "That preset didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const replaced = !own && engine ? replacementOf(lib, engineSlot(engine.sound)) : undefined;
  const builtName = engine ? engineLabel(lib, engine.sound) : null;
  const title = own ? own.name : builtName ?? W.none;
  const line = own ? readyLine(own) : ownGone ? `Your sound is gone. It uses the ${builtName} sound.` : replaced ? usingLine(replaced.name) : built ? built.line : W.noneLine;
  const heard = engine ? heardEngine(lib, engine) : null;
  const shown = morePresets ? presets : presets.slice(0, FIRST_PRESETS);

  return (
    <section className="st-s-field st-eng" aria-labelledby="st-eng-t">
      <div className="st-eng-card">
        <span className="st-s-field__label" id="st-eng-t">
          {W.engine}
        </span>
        {engine ? (
          <p className="st-eng-card__name st-eng-card__this">
            {W.thisCar} <strong>“{title}”</strong>
            {replaced ? <span className="st-eng-card__yours"> {W.yourFile}</span> : null}
          </p>
        ) : (
          <p className="st-eng-card__name">{title}</p>
        )}
        <p className="st-eng-card__line">{line}</p>
        <div className="st-eng-card__btns">
          {engine && heard ? (
            <HearButton {...hear("card", `${title} revving`, heard.spec, heard.ref)} className="st-eng-card__hear">
              <span className="st-sd-hearrow__word">{W.hear}</span>
            </HearButton>
          ) : null}
          {engine && heard ? (
            <HearButton label={`${title} launching`} playing={player.playing === "launch"} state={player.state} onHear={() => player.launch("launch", heard.spec, heard.ref)} className="st-eng-card__hear">
              <span className="st-sd-hearrow__word">{W.hearLaunch}</span>
            </HearButton>
          ) : null}
          <button data-press="" type="button" className="st-btn" aria-haspopup="dialog" onClick={() => setListing(true)}>
            {engine ? W.change : W.pick}
          </button>
          {engine ? (
            <button data-press="" type="button" className="st-btn" onClick={() => onChange(undefined)}>
              {W.none}
            </button>
          ) : null}
        </div>
      </div>

      {error && !lib ? (
        <Notice tone="bad" action={<button data-press="" type="button" className="st-btn" onClick={() => void reload()}>Try again</button>}>
          {error}
        </Notice>
      ) : null}
      {savedName ? <Notice tone="good">{`“${savedName}” is saved.`}</Notice> : null}
      {player.failed === "card" || player.failed === "launch" ? <Notice tone="bad">{W.failedOwn}</Notice> : null}

      <div className="st-s-field" role="group" aria-labelledby="st-eng-rev">
        <span className="st-s-field__label" id="st-eng-rev">
          {W.revLike}
        </span>
        <div className="st-s-chips st-sd-chips">
          {shown.map((p) => (
            <Chip key={p.id} on={engine?.presetId === p.id} onToggle={() => pickEngine(p.engine)} hear={{ ...hear(`preset:${p.id}`, p.name, heardEngine(lib, p.engine).spec, heardEngine(lib, p.engine).ref), playWord: "Hear" }}>
              {p.name}
            </Chip>
          ))}
        </div>
        {presets.length > FIRST_PRESETS ? (
          <button data-press="" type="button" className="st-btn st-sd-more" aria-expanded={morePresets} onClick={() => setMorePresets(!morePresets)}>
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
          <GearboxFold engine={engine} onChange={(gearbox) => onChange(gearbox ? { ...engine, gearbox } : withoutGearbox(engine))} onCommit={(gearbox) => playLaunch(gearbox ? { ...engine, gearbox } : withoutGearbox(engine))} />
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
          <div className="st-eng-card__btns">
            <button data-press=""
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
            <A data-press="" href={storiesHref({ name: "engine_sounds" })} className="st-btn st-eng-link">
              {W.library}
            </A>
          </div>
        </div>
      ) : (
        <A data-press="" href={storiesHref({ name: "engine_sounds" })} className="st-btn st-eng-link">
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
            pickEngine(next);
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
                    <span className="st-eng-row__line">{readyLine(s)}</span>
                  </span>
                  <button data-press="" type="button" className={`st-btn${on ? "" : " st-eng-row__pick"}`} aria-pressed={on} onClick={() => onPick(spec)}>
                    {on ? (
                      <>
                        Picked <StIcon name="check" size={16} />
                      </>
                    ) : (
                      "Pick"
                    )}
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
            const label = engineLabel(lib, s.id);
            const r = replacementOf(lib, engineSlot(s.id));
            const h = heardEngine(lib, spec);
            return (
              <li key={s.id} className={`st-eng-row${on ? " is-on" : ""}`}>
                <HearButton {...hear(`sound:${s.id}`, label, h.spec, h.ref)} playWord="Hear" />
                <span className="st-eng-row__text">
                  <span className="st-eng-row__name">{label}</span>
                  <span className="st-eng-row__line">{r ? usingLine(r.name) : s.line}</span>
                </span>
                <button data-press="" type="button" className="st-btn" aria-pressed={on} onClick={() => onPick(on ? engine! : spec)}>
                  {on ? (
                    <>
                      Picked <StIcon name="check" size={16} />
                    </>
                  ) : (
                    "Pick"
                  )}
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

function withoutGearbox(e: VehicleEngine): VehicleEngine {
  const { gearbox: _g, ...rest } = e;
  return rest;
}

/** "More details" (closed at first): this car's gearbox. Each part left as it is stays the usual one. */
function GearboxFold({ engine, onChange, onCommit }: { engine: VehicleEngine; onChange: (g: GearboxSettings | undefined) => void; onCommit: (g: GearboxSettings | undefined) => void }) {
  const G = GEARBOX_LIMITS;
  const id = useId();
  const box = gearboxFor(engine);
  const own = engine.gearbox;
  const electric = box.electric;
  const [text, setText] = useState(ratiosWords(box.ratios));
  const [typed, setTyped] = useState<string | null>(null);
  // the list shown follows the gearbox unless the owner is typing in it
  const shownRatios = ratiosWords(box.ratios);
  useEffect(() => {
    if (typed === null) setText(shownRatios);
  }, [shownRatios, typed]);
  const set = (patch: GearboxSettings) => {
    const next = { ...(own ?? {}), ...patch };
    onChange(next);
    return next;
  };
  const shiftMax = Math.max(G.shiftMin, engine.redlineRpm);
  const commitRatios = () => {
    if (typed === null) return;
    const r = ratiosFrom(typed);
    setTyped(null);
    if (r) onCommit(set({ ratios: r }));
    else setText(shownRatios);
  };
  return (
    <details className="st-s-tech st-eng-more">
      <summary className="st-s-tech__sum">{W.moreDetails}</summary>
      <div className="st-eng-more__body">
        {electric ? null : (
          <Slider
            label="Gears"
            min={G.gearsMin}
            max={gearsMaxFor(box.ratios)}
            step={1}
            value={box.ratios.length}
            words={String(box.ratios.length)}
            onChange={(n) => set({ ratios: ratiosFor(box.ratios, Math.round(n)) })}
            onCommit={(n) => onCommit({ ...(own ?? {}), ratios: ratiosFor(box.ratios, Math.round(n)) })}
          />
        )}
        {electric ? null : (
          <div className="st-s-field">
            <label className="st-s-field__label" htmlFor={`${id}-r`}>
              Gear ratios
            </label>
            <input
              id={`${id}-r`}
              className="st-s-input st-eng-more__ratios"
              inputMode="decimal"
              value={typed ?? text}
              placeholder="3.6, 2.2, 1.5 …"
              onChange={(e) => setTyped(e.target.value)}
              onBlur={commitRatios}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRatios();
              }}
            />
          </div>
        )}
        <Slider
          label="Final drive"
          min={G.finalMin}
          max={G.finalMax}
          step={0.1}
          value={box.finalDrive}
          words={String(Math.round(box.finalDrive * 10) / 10)}
          onChange={(n) => set({ finalDrive: Math.round(n * 10) / 10 })}
          onCommit={(n) => onCommit({ ...(own ?? {}), finalDrive: Math.round(n * 10) / 10 })}
        />
        <Slider
          label="Wheel size"
          min={G.tyreMin}
          max={G.tyreMax}
          step={0.05}
          value={box.tyreM}
          words={`${Math.round(box.tyreM * 100) / 100} m`}
          onChange={(n) => set({ tyreM: Math.round(n * 100) / 100 })}
          onCommit={(n) => onCommit({ ...(own ?? {}), tyreM: Math.round(n * 100) / 100 })}
        />
        {electric ? null : (
          <Slider
            label="Shift at"
            min={G.shiftMin}
            max={shiftMax}
            step={100}
            value={Math.min(box.shiftRpm, shiftMax)}
            words={rpmWords(box.shiftRpm)}
            onChange={(n) => set({ shiftRpm: Math.min(engine.redlineRpm, Math.round(n / 100) * 100) })}
            onCommit={(n) => onCommit({ ...(own ?? {}), shiftRpm: Math.min(engine.redlineRpm, Math.round(n / 100) * 100) })}
          />
        )}
        {own ? (
          <button data-press=""
            type="button"
            className="st-btn st-eng-link"
            onClick={() => {
              setTyped(null);
              onChange(undefined);
            }}
          >
            {W.usual}
          </button>
        ) : null}
      </div>
    </details>
  );
}
