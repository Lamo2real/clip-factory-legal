// "Design with AI" on the Characters page (docs/CONTRACTS.md §45.5, §45.8, §45.26): the owner says what a character is
// like, adds a picture (sent straight to storage with a presigned PUT, kept as a design picture the Library never
// lists, or one of the character's own pictures), or both; Lamo Stories' character agent suggests the whole rig, the
// faces, the moves and the sounds. Nothing is saved until the owner taps Save. On a saved character's page it
// redesigns that character (`characterId`, §45.34): the agent keeps its name and changes only what the owner asks, and
// the page shows which parts changed (RedesignCompare) before "Use this" puts the new version in the editor. A picture
// dropped on the open panel is the picture to start from, as if picked (docs/CONTRACTS.md §45.40).
//
// A vehicle (§45.42, §45.47, CarDesign): real photos in two strips (Photos.tsx: "Outside", up to 6, and "Inside", up to
// 4, 8 in all) and the owner's words go to the model on the chip in one call that makes 3 cartoon vehicles to pick
// from, with each photo's side (`referenceSides`) and the kind picked in "What is it?" (`vehicle`).
//
// §65 (ADR-126, the owner: "after I click design it I don't have to be in that page"): every Design it starts a design
// job on the server (a vehicle draft, useJobStart). A new person or vehicle moves to Characters, where the job's card
// shows how it goes until it is ready; a redesign's job is shown on its character's page. Photos still sending when
// Design it is tapped are waited for ("Keep this open while photos send."), then the job starts by itself.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { putFile } from "../../api/upload.ts";
import { ReloadBar, ReloadSpark, useReloadWait } from "../../components/UpdateBar.tsx";
import { DropOverlay } from "../../components/DropOverlay.tsx";
import { staggerStyle } from "../../lib/drawIn.tsx";
import { useFileDrop } from "../../lib/useFileDrop.ts";
import { Icon } from "../chat/kit.tsx";
import { storiesApi } from "../api/client.ts";
import { isCar, type AiTask, type CarInput, type CharacterInput, type ModelOverride, type PersonInput, type PhotoSide, type VehicleDraft, type VehicleDraftBody, type VehicleType } from "../api/types.ts";
import type { CarLook, Expression } from "../engine/types.ts";
import { ModelMenu, sendPick, usualFor, type AiInfo } from "./ai.tsx";
import { CastPreview } from "../preview/CastPreview.tsx";
import { celebrate, Notice, ProgressBar, Tag, TextField } from "./kit.tsx";
import { DEFAULT_LOOK, DEFAULT_VOICE, newCar, newCharacter } from "./looks.ts";
import { Photos, type Photo } from "./Photos.tsx";
import { fileProblem } from "./References.tsx";
import { say } from "./words.ts";
import { storiesGoLater } from "../pane.tsx";
import { storiesReduceMotion } from "../prefs.ts";
import { storiesHref } from "../routes.ts";
import { rememberPhotos, rememberWords, type OwnerWords } from "./VehicleDrafts.tsx";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);
const text = (raw: Record<string, unknown>) => ({
  name: str(raw.name, "").slice(0, 30),
  description: str(raw.description, "").slice(0, 400),
  personality: str(raw.personality, "").slice(0, 400),
  traits: Array.isArray(raw.traits) ? raw.traits.filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.slice(0, 30)).slice(0, 8) : [],
});

/** A suggested car, filled out to a whole CarInput (no voice, the faces rule of §45.42) so the editor can draw it. */
function carOf(raw: Record<string, unknown>): CarInput {
  const base = newCar();
  const car = isObj(raw.car) ? raw.car : {};
  const voice = isObj(raw.voice) ? raw.voice : {};
  const look: CarLook = {
    ...base.car,
    ...(car as Partial<CarLook>),
    wheels: { ...base.car.wheels, ...(isObj(car.wheels) ? car.wheels : {}) },
    lights: { ...base.car.lights, ...(isObj(car.lights) ? car.lights : {}) },
    face: { ...base.car.face, ...(isObj(car.face) ? car.face : {}) },
  } as CarLook;
  // §45.48: a `detail` that is not an object is no detail (the vehicle draws the classic way)
  if (look.detail !== undefined && !isObj(look.detail)) delete look.detail;
  const faces = Array.isArray(raw.expressions) ? (raw.expressions.filter((e) => typeof e === "string") as Expression[]) : [];
  return {
    kind: "car",
    ...text(raw),
    movementStyle: (typeof raw.movementStyle === "string" ? raw.movementStyle : base.movementStyle) as CharacterInput["movementStyle"],
    expressions: look.face.eyes === "none" ? ["neutral"] : faces.includes("neutral") ? faces : ["neutral", ...faces],
    car: look,
    voice: { style: "none", pitch: 1, noises: [], sfx: Array.isArray(voice.sfx) ? (voice.sfx as CharacterInput["voice"]["sfx"]).slice(0, 8) : [...base.voice.sfx] },
  };
}

/** Every character a finished design task suggests (result.characters, else result.character), each filled out. */
export function designsOf(task: AiTask): CharacterInput[] {
  const result = task.result as { character?: unknown; characters?: unknown } | null;
  const list = Array.isArray(result?.characters) && result.characters.length ? result.characters : [result?.character];
  return list.map((raw) => fill(raw)).filter((c): c is CharacterInput => c !== null);
}

/**
 * The character a finished design task suggests (result.character), filled out to a whole CharacterInput so the
 * editor can always draw it; null when the answer has no character in it.
 */
export function designOf(task: AiTask): CharacterInput | null {
  return fill((task.result as { character?: unknown } | null)?.character);
}

function fill(raw: unknown): CharacterInput | null {
  if (!isObj(raw)) return null;
  if (raw.kind === "car") return carOf(raw);
  const base = newCharacter();
  const look = isObj(raw.look) ? raw.look : {};
  const voice = isObj(raw.voice) ? raw.voice : {};
  const faces = Array.isArray(raw.expressions) ? (raw.expressions.filter((e) => typeof e === "string") as Expression[]) : base.expressions;
  return {
    ...text(raw),
    movementStyle: (typeof raw.movementStyle === "string" ? raw.movementStyle : base.movementStyle) as CharacterInput["movementStyle"],
    expressions: faces.includes("neutral") ? faces : ["neutral", ...faces],
    look: {
      ...DEFAULT_LOOK,
      ...(look as Partial<CharacterInput["look"]>),
      hair: { ...DEFAULT_LOOK.hair, ...(isObj(look.hair) ? look.hair : {}) },
      eyes: { ...DEFAULT_LOOK.eyes, ...(isObj(look.eyes) ? look.eyes : {}) },
      outfit: { ...DEFAULT_LOOK.outfit, ...(isObj(look.outfit) ? look.outfit : {}) },
    } as PersonInput["look"],
    voice: {
      ...DEFAULT_VOICE,
      ...(voice as Partial<CharacterInput["voice"]>),
      noises: Array.isArray(voice.noises) ? (voice.noises as CharacterInput["voice"]["noises"]).slice(0, 8) : [...DEFAULT_VOICE.noises],
      sfx: Array.isArray(voice.sfx) ? (voice.sfx as CharacterInput["voice"]["sfx"]).slice(0, 8) : [...DEFAULT_VOICE.sfx],
    },
  };
}

/** One part of a character the owner can see change, in plain words. */
export interface ChangedPart {
  part: "looks" | "faces" | "moves" | "sounds" | "name" | "description" | "personality" | "traits";
  label: string;
  /** what in it changed ("clothes, hair") */
  detail: string;
}

const PART_LABEL: Record<ChangedPart["part"], string> = {
  looks: "Looks",
  faces: "Faces",
  moves: "Moves",
  sounds: "Sounds",
  name: "Name",
  description: "Description",
  personality: "Personality",
  traits: "Traits",
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Which parts of a character a redesign changes, and which stay the same (§45.34: shown before "Use this"). */
export function changedParts(now: CharacterInput, next: CharacterInput): { changed: ChangedPart[]; kept: ChangedPart["part"][] } {
  const looks = lookChanges(now, next);
  const faces = [...next.expressions.filter((e) => !now.expressions.includes(e)).map((e) => `+ ${e}`), ...now.expressions.filter((e) => !next.expressions.includes(e)).map((e) => `− ${e}`)];
  const checks: [ChangedPart["part"], boolean, string][] = [
    ["looks", looks.length > 0, looks.join(", ")],
    ["faces", faces.length > 0, faces.join(", ")],
    ["moves", now.movementStyle !== next.movementStyle, `${now.movementStyle} → ${next.movementStyle}`],
    ["sounds", !same(now.voice, next.voice), [now.voice.style !== next.voice.style ? "voice" : "", !same(now.voice.noises, next.voice.noises) ? "noises" : "", !same(now.voice.sfx, next.voice.sfx) ? "effects" : "", now.voice.pitch !== next.voice.pitch ? "pitch" : ""].filter(Boolean).join(", ")],
    ["name", now.name !== next.name, `${now.name} → ${next.name}`],
    ["description", now.description !== next.description, ""],
    ["personality", now.personality !== next.personality, ""],
    ["traits", !same(now.traits, next.traits), next.traits.join(", ")],
  ];
  return {
    changed: checks.filter(([, c]) => c).map(([part, , detail]) => ({ part, label: PART_LABEL[part], detail })),
    kept: checks.filter(([, c]) => !c).map(([part]) => part),
  };
}

/** Which parts of the look change, in plain words. */
function lookChanges(now: CharacterInput, next: CharacterInput): string[] {
  const looks: string[] = [];
  if (isCar(now) || isCar(next)) {
    if (!isCar(now) || !isCar(next)) return ["all of it"];
    const a = now.car;
    const b = next.car;
    if (a.body !== b.body || a.length !== b.length || a.height !== b.height) looks.push("shape");
    if (a.paint !== b.paint || a.accent !== b.accent || a.pattern !== b.pattern) looks.push("paint");
    if (a.windows !== b.windows) looks.push("windows");
    if (!same(a.wheels, b.wheels)) looks.push("wheels");
    if (!same(a.lights, b.lights)) looks.push("lights");
    if (a.extra !== b.extra) looks.push("extra");
    if (!same(a.face, b.face)) looks.push("face");
    if (a.outline !== b.outline) looks.push("outline");
    // §45.48: the realistic drawing's parts, and the colours seen inside (the inside photos)
    if (!same(a.detail, b.detail)) looks.push("details");
    if (!same(a.interior, b.interior)) looks.push("inside");
    return looks;
  }
  const a = now.look;
  const b = next.look;
  if (a.body !== b.body || a.height !== b.height || a.width !== b.width) looks.push("body");
  if (a.skin !== b.skin) looks.push("skin");
  if (!same(a.hair, b.hair)) looks.push("hair");
  if (!same(a.eyes, b.eyes) || a.brows !== b.brows || a.nose !== b.nose || a.mouth !== b.mouth) looks.push("face shape");
  if (!same(a.outfit, b.outfit)) looks.push("clothes");
  if (a.accessory !== b.accessory) looks.push("extra");
  if (a.outline !== b.outline) looks.push("outline");
  return looks;
}

/**
 * A redesign side by side with the character as it is, the parts that change, and "Use this" (§45.34). `celebrate`: its
 * job turned ready while the owner watched (§65): a small celebration, once.
 */
export function RedesignCompare({ now, next, onUse, onDrop, celebrate: party = false }: { now: CharacterInput; next: CharacterInput; onUse: () => void; onDrop: () => void; celebrate?: boolean }) {
  const { changed, kept } = changedParts(now, next);
  const box = useRef<HTMLElement>(null);
  const partied = useRef(false);
  useEffect(() => {
    if (!party || partied.current) return;
    partied.current = true;
    celebrate(box.current, 90);
  }, [party]);
  const pair = (title: string, c: CharacterInput, extra?: ReactNode) => (
    <figure className="st-s-redesign__fig">
      <CastPreview c={c} size={120} label={`${title}: ${c.name}`} />
      <figcaption className="st-s-redesign__cap">
        {title}
        {extra}
      </figcaption>
    </figure>
  );
  return (
    <section className="st-s-redesign st-glass st-glass--tinted lift-in" aria-labelledby="st-redesign-title" ref={box}>
      <h2 className="st-s-design__title" id="st-redesign-title">
        The new {now.name}
      </h2>
      <div className="st-s-redesign__pair">
        {pair("Now", now)}
        {pair("New", next)}
      </div>
      {changed.length ? (
        <>
          <p className="st-s-redesign__lede">What changes:</p>
          <ul className="st-s-redesign__list lift-stagger">
            {changed.map((c, i) => (
              <li key={c.part} className="st-s-redesign__item" style={staggerStyle(i)}>
                <Tag tone="sun">{c.label}</Tag>
                {c.detail ? <span className="st-s-redesign__detail">{c.detail}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="st-s-redesign__lede">Nothing changes. Say more about what should be different, then tap Design it again.</p>
      )}
      {kept.length ? <p className="st-s-field__hint">Stays the same: {kept.map((k) => PART_LABEL[k]).join(", ")}.</p> : null}
      <div className="st-s-actionbar">
        <button type="button" className="st-btn" onClick={onDrop}>
          Keep {now.name} as now
        </button>
        <button type="button" className="st-btn st-btn--main" aria-disabled={!changed.length || undefined} onClick={() => changed.length && onUse()}>
          Use this
        </button>
      </div>
    </section>
  );
}

/**
 * Design with AI for a person (§45.5; §65: a design job). Design it starts a design job on the server: a new person's
 * job moves this screen to Characters, where its card shows how it goes (the owner may go anywhere meanwhile); a saved
 * character's redesign (`characterId`) hands its job to the page (`onJob`), which shows it and, once ready, what
 * changes. A picture still sending when Design it is tapped is waited for, then the job starts by itself.
 */
export function DesignPanel({
  ws,
  info,
  startOpen = false,
  pictures = [],
  name,
  characterId,
  draftName = "",
  draftWords,
  onJob,
  running = false,
}: {
  ws: string;
  info: AiInfo;
  /** kept for older callers: a design now comes back as a job (§65), never into this screen's editor */
  onDraft?: (c: CharacterInput) => void;
  startOpen?: boolean;
  /** the character's own pictures, to design from one of them */
  pictures?: { assetId: string; url: string }[];
  /** an existing character keeps its name */
  name?: string;
  /** a saved character to redesign (the agent starts from it, §45.34) */
  characterId?: string;
  /** a NEW person's name as the editor has it now, if any (it goes with the job and names what it makes) */
  draftName?: string;
  /** what the owner typed in the editor (description, personality, traits): it goes with the job's people */
  draftWords?: OwnerWords;
  /** a redesign's job, once it is made (the page shows it) */
  onJob?: (d: VehicleDraft) => void;
  /** this character's redesign job is running: Design it waits for it */
  running?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [words, setWords] = useState("");
  const [picture, setPicture] = useState<{ assetId: string; url: string; own: boolean } | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pick, setPick] = useState<ModelOverride | null>(null);
  /** Design it was tapped while the picture was still sending: it starts once the picture is in */
  const [waitPhotos, setWaitPhotos] = useState(false);
  const job = useJobStart(ws);
  const wait = useReloadWait(job.starting || waitPhotos, storiesReduceMotion);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);
  const local = useRef<string[]>([]);
  /** Whether the picture last sent arrived: a failed one never lets the wait start the job with an older picture. */
  const arrived = useRef(true);
  const usual = usualFor(info, "character_design");
  const busy = job.starting || running;
  // One picture dropped on the open panel; while one is being sent, the next waits.
  const drop = useFileDrop({
    scope: "element",
    checkFile: fileProblem,
    onFiles: ([f]) => {
      if (f) void send(f);
    },
    enabled: open,
    busy: sending !== null ? "Sending the picture…" : null,
  });

  useEffect(() => {
    if (startOpen) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [startOpen]);

  useEffect(
    () => () => {
      for (const url of local.current) URL.revokeObjectURL(url);
    },
    [],
  );

  async function send(file: File) {
    setProblem(null);
    const bad = fileProblem(file);
    if (bad) return setProblem(bad);
    arrived.current = false;
    setSending(0);
    try {
      const target = await storiesApi().designUpload(ws, { filename: file.name, contentType: file.type, size: file.size });
      await putFile({ key: target.assetId, uploadUrl: target.uploadUrl, headers: target.headers }, file, setSending);
      const url = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
      if (url) local.current.push(url);
      setPicture({ assetId: target.assetId, url, own: false });
      arrived.current = true;
    } catch (e) {
      setProblem(say(e, "The picture did not arrive. Try again."));
    } finally {
      setSending(null);
    }
  }

  /** `waited`: called by the wait for the picture below (its own render still has waitPhotos set). */
  function design(waited = false) {
    if (busy || (waitPhotos && !waited)) return;
    const description = words.trim();
    if (description.length > 600) return setProblem("Keep it to 600 letters.");
    // The picture is still on its way: Design it waits for it (the owner keeps this open), then starts by itself.
    if (sending !== null) {
      setProblem(null);
      setWaitPhotos(true);
      return;
    }
    if (!description && !picture) return setProblem("Say what your character is like, or add a picture.");
    setProblem(null);
    const body: VehicleDraftBody["design"] = { kind: "person" };
    if (description) body.description = description;
    if (picture) body.referenceAssetIds = [picture.assetId];
    if (characterId) body.characterId = characterId;
    const override = sendPick(info, usual, pick);
    if (override) body.override = override;
    const given = draftName.replace(/\s+/g, " ").trim();
    const typed = draftWords;
    job.start(
      // A redesign is called by its character's name (the server reads it); a new person by the name typed, if any.
      { design: body, ...(given && !characterId ? { name: given } : {}) },
      (d, alive) => {
        if (characterId) {
          job.reset();
          if (alive) onJob?.(d);
          return;
        }
        if (typed) rememberWords(d.draftId, typed);
        // The job is on the server: the owner lands on Characters and sees its card (the editor's own "Leave without
        // saving?" must not hold this move: the name and the typed words went with the job).
        if (alive) storiesGoLater(storiesHref({ name: "characters" }), { replace: true, force: true });
      },
      setProblem,
    );
  }

  const designRef = useRef(design);
  designRef.current = design;
  // The picture Design it waited for: in, the job starts; it did not arrive (even with an older picture still
  // there), the owner is told what to do. Closed meanwhile: nothing starts.
  useEffect(() => {
    if (!waitPhotos || sending !== null) return;
    setWaitPhotos(false);
    if (!open) return;
    if (picture && arrived.current) designRef.current(true);
    else setProblem(PHOTO_FAILED);
  }, [waitPhotos, sending, picture, open]);

  if (!open)
    return (
      <section className="st-s-design st-s-design--closed st-glass st-glass--hero" aria-labelledby="st-design-title" ref={box}>
        <div>
          <h2 className="st-s-design__title" id="st-design-title">
            Design with AI
          </h2>
          <p className="st-s-design__lede">{name ? `Describe a new look for ${name}, or use one of its pictures. You check it before saving.` : "Describe your character or add a picture. You get a first try to change and save."}</p>
        </div>
        <button type="button" className="st-btn" onClick={() => setOpen(true)}>
          Design with AI
        </button>
      </section>
    );

  return (
    <section className="st-s-design st-glass st-glass--hero st-drop-host lift-in" aria-labelledby="st-design-title" ref={box} {...drop.bind}>
      <DropOverlay drop={drop} scope="element" look="stories" words={{ file: "Drop your picture here", busy: "Sending the picture…" }} icon={<Icon name="picture" size={40} />} />
      <h2 className="st-s-design__title" id="st-design-title">
        Design with AI
      </h2>
      <p className="st-s-design__lede">Say what {name ?? "your character"} is like, add a picture, or both. The character helper picks the looks, faces, moves and sounds. Nothing is saved until you tap Save.</p>
      <TextField
        label={name ? `What should ${name} look like?` : "What is your character like?"}
        multiline
        rows={3}
        value={words}
        max={600}
        onChange={setWords}
        placeholder="For example: a tall, clumsy robot called Zed in a blue cap who loves to dance"
      />
      <div className="st-s-field">
        <span className="st-s-field__label">A picture to start from (you can skip this)</span>
        {picture ? (
          <span className="st-s-design__pic">
            {picture.url ? <img src={picture.url} alt="The picture to design from" width={72} height={72} /> : <span className="st-s-design__noimg" aria-hidden="true" />}
            <button type="button" className="st-btn st-s-small" onClick={() => setPicture(null)}>
              Use no picture
            </button>
          </span>
        ) : sending !== null ? (
          <span className="st-s-refs__sending">
            <span>Sending the picture…</span>
            <ProgressBar value={sending} label="Sending the picture" />
          </span>
        ) : (
          <span className="st-s-design__pics">
            {pictures.map((p, i) => (
              <button key={p.assetId} type="button" className="st-s-design__own" aria-label={`Use picture ${i + 1}`} onClick={() => setPicture({ ...p, own: true })}>
                <img src={p.url} alt="" width={56} height={56} />
              </button>
            ))}
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="st-s-sr"
              id="st-design-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void send(f);
              }}
            />
            <label htmlFor="st-design-file" className="st-btn">
              Add a picture
            </label>
          </span>
        )}
      </div>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {waitPhotos ? <p className="st-s-field__hint st-s-design__keep">{KEEP_OPEN}</p> : null}
      <div className="st-s-actionbar">
        <button
          type="button"
          className="st-btn"
          onClick={() => {
            // Close calls off a Design it that waits for photos: nothing starts once they are in.
            setWaitPhotos(false);
            setOpen(false);
          }}
        >
          Close
        </button>
        <ModelMenu info={info} usual={usual} value={pick} onChange={setPick} />
        <GoButton starting={job.starting} waitPhotos={waitPhotos} wait={wait} running={running} onClick={() => design()} />
      </div>
    </section>
  );
}

/** How many cars one design makes (§45.42: one model call, the photos sent once). */
const CARS_PER_DESIGN = 3;
/** The most photos one design sends (§45.47: 6 outside and 4 inside, 8 in all). */
const MAX_PHOTOS = 8;
const MAX_OUTSIDE = 6;
const MAX_INSIDE = 4;
/** A new vehicle's Design it waits this long for the draft to start (the API answers within 29 s), then says so. */
export const START_LIMIT_MS = 35_000;
/** What Design it says when a new vehicle has no name yet (the owner, 29 Nov: give it a name first). */
export const NAME_FIRST = "Give it a name first.";
export const START_TOO_LONG = "That took too long. Tap Design it to try again.";

/** The promise, or a refusal once `ms` have gone by: nothing on this screen waits for ever. */
function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(START_TOO_LONG)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A saved picture of the vehicle in its photo strip (already in storage: never sent again). */
function savedPhoto(p: { assetId: string; url: string; side?: PhotoSide }): Photo {
  return { key: `saved-${p.assetId}`, assetId: p.assetId, url: p.url, state: "ready", file: new File([], "photo"), ...(p.side === "inside" ? { side: "inside" as const } : {}) };
}

const inside = (p: Photo) => p.side === "inside";

/** The photos, outside first then inside (the order they are sent in), within each side's limit and 8 in all. */
function sorted(list: Photo[]): Photo[] {
  const out = list.filter((p) => !inside(p)).slice(0, MAX_OUTSIDE);
  const ins = list.filter(inside).slice(0, MAX_INSIDE);
  return [...out, ...ins].slice(0, MAX_PHOTOS);
}

/** What Design it says while it waits for photos still sending (§65), and when one of them did not arrive. */
export const KEEP_OPEN = "Keep this open while photos send.";
export const PHOTO_FAILED = "A photo didn't send. Remove it or try again.";

/**
 * Starting a design job (§65, as #246 made it for a new vehicle): a double tap (or Enter twice) in the same moment
 * starts one; the start has a time limit (35 s) with a one-line error and a retry; a retry while the first start is
 * still on its way waits for that one, never a second job; and an answer after the screen is gone never moves the page
 * the owner is on now (`alive` is false then). `onMade` hears each job once.
 */
export function useJobStart(ws: string) {
  const [starting, setStarting] = useState(false);
  /** set at once when a job starts: a double tap in the same moment starts one */
  const startedRef = useRef(false);
  /** The start still on its way (kept past the time limit, so Design it again waits for it, never makes a second). */
  const pendingRef = useRef<Promise<VehicleDraft> | null>(null);
  /** The jobs already handed on (a late answer and a retry's answer are the same job). */
  const seenRef = useRef(new Set<string>());
  /** False once this screen is gone. */
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  function start(body: VehicleDraftBody, onMade: (d: VehicleDraft, alive: boolean) => void, onFail: (message: string) => void) {
    if (startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    const work = pendingRef.current ?? storiesApi().createVehicleDraft(ws, body);
    if (!pendingRef.current) {
      pendingRef.current = work;
      const done = () => {
        if (pendingRef.current === work) pendingRef.current = null;
      };
      work.then(done, done);
    }
    let made = false;
    // An answer that comes after the time limit still hands on its job (no second job on a retry).
    work.then(
      (d) => {
        made = true;
        if (seenRef.current.has(d.draftId)) return;
        seenRef.current.add(d.draftId);
        onMade(d, aliveRef.current);
      },
      () => undefined,
    );
    inTime(work, START_LIMIT_MS).catch((e: unknown) => {
      if (made || !aliveRef.current) return;
      startedRef.current = false;
      setStarting(false);
      onFail(say(e, "The helper is busy. Try again in a minute."));
    });
  }

  /** Ready for the next job (a redesign stays on its page). */
  function reset() {
    startedRef.current = false;
    setStarting(false);
  }

  return { starting, start, reset };
}

/**
 * Design it: its words at rest; the update bar's Reload animation (its spark and its eased bar), not words, while the
 * job starts or while it waits for photos still sending.
 */
function GoButton({ starting, waitPhotos, wait, running, onClick, label = "Design it" }: { starting: boolean; waitPhotos: boolean; wait: number; running: boolean; onClick: () => void; label?: string }) {
  if (starting || waitPhotos) {
    const words = waitPhotos && !starting ? "Sending photos" : "Starting your design";
    return (
      <button type="button" className="st-btn st-btn--main st-s-design__go is-starting" aria-disabled aria-busy aria-label={words}>
        <ReloadSpark size={18} className="st-s-design__spark" />
        <ReloadBar value={wait} label={words} className="st-s-design__bar" />
      </button>
    );
  }
  return (
    <button type="button" className="st-btn st-btn--main st-s-design__go" aria-disabled={running || undefined} onClick={onClick}>
      {running ? "Designing…" : label}
    </button>
  );
}

/**
 * "Design with AI" for a vehicle (§45.42; §65: a design job): the photo strips, the words, the model chip and Design
 * it, which starts a job of `{kind: "car", referenceAssetIds, count: 3}`. A NEW vehicle's job needs its name first and
 * moves this screen to Characters, where its card shows how it goes; the cartoon vehicles to pick from are on the
 * job's own page once it is ready. A saved vehicle's redesign (`characterId`) hands its job to the page (`onJob`). On a
 * saved vehicle's page its own pictures start the strip. Photos still sending when Design it is tapped are waited for.
 */
export function CarDesign({
  ws,
  info,
  startOpen = true,
  pictures = [],
  name,
  characterId,
  onPhotos,
  vehicle = "car",
  asDraft = false,
  draftName = "",
  draftWords,
  onNeedName,
  onJob,
  running = false,
}: {
  ws: string;
  info: AiInfo;
  /** kept for older callers: a design now comes back as a job (§65), never into this screen's editor */
  onDraft?: (c: CarInput) => void;
  startOpen?: boolean;
  /** the vehicle's own pictures (each with its side): they start the photo strips */
  pictures?: { assetId: string; url: string; side?: PhotoSide }[];
  /** a saved car keeps its name */
  name?: string;
  /** a saved car to redesign (the agent starts from it, §45.34) */
  characterId?: string;
  /** told whenever the photos change (New character keeps them with the car once it is saved) */
  onPhotos?: (photos: Photo[]) => void;
  /** the kind picked in "What is it?" (§45.47): the design keeps to its bodies; "car" is left out of the request */
  vehicle?: VehicleType;
  /** A NEW vehicle (Make a vehicle): Design it needs its name first (the owner, 29 Nov). */
  asDraft?: boolean;
  /** a NEW vehicle's name as the editor has it now: Design it needs one (it goes with the job) */
  draftName?: string;
  /** what the owner typed in the editor (description, personality, traits): it goes with the job's vehicles */
  draftWords?: OwnerWords;
  /** Design it was tapped with no name: the page opens the editor's Name and marks it */
  onNeedName?: () => void;
  /** a redesign's job, once it is made (the page shows it) */
  onJob?: (d: VehicleDraft) => void;
  /** this vehicle's redesign job is running: Design it waits for it */
  running?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [words, setWords] = useState("");
  /** Design it was tapped while photos were still sending: it starts once they are in */
  const [waitPhotos, setWaitPhotos] = useState(false);
  const job = useJobStart(ws);
  /** The Reload animation's eased bar while the job starts (the same curve as the update bar's Reload). */
  const wait = useReloadWait(job.starting || waitPhotos, storiesReduceMotion);
  const [photos, setPhotos] = useState<Photo[]>(() => sorted(pictures.map(savedPhoto)));
  /** the strip a paste anywhere on the page goes to: the one the owner last used */
  const [pasteTo, setPasteTo] = useState<PhotoSide>("outside");
  const [problem, setProblem] = useState<string | null>(null);
  const [pick, setPick] = useState<ModelOverride | null>(null);
  const box = useRef<HTMLElement>(null);
  const latest = useRef(photos);
  latest.current = photos;
  const usual = usualFor(info, "character_design");
  const ready = photos.filter((p) => p.state === "ready" && p.assetId);
  const sending = photos.some((p) => p.state === "sending");
  const busy = job.starting || running;

  useEffect(() => {
    onPhotos?.(photos);
  }, [photos, onPhotos]);

  // "Give it a name first." goes the moment the vehicle has one.
  const named = !!draftName.trim();
  useEffect(() => {
    if (named) setProblem((p) => (p === NAME_FIRST ? null : p));
  }, [named]);

  useEffect(
    () => () => {
      for (const p of latest.current) if (p.url.startsWith("blob:")) URL.revokeObjectURL(p.url);
    },
    [],
  );

  /** `waited`: called by the wait for photos below (its own render still has waitPhotos set). */
  function design(waited = false) {
    if (busy || (waitPhotos && !waited)) return;
    const fresh = !characterId;
    const given = draftName.replace(/\s+/g, " ").trim();
    if (asDraft && fresh && !given) {
      setProblem(NAME_FIRST);
      onNeedName?.();
      return;
    }
    const description = words.trim();
    if (description.length > 600) return setProblem("Keep it to 600 letters.");
    // Photos still on their way: Design it waits for them (the owner keeps this open), then starts by itself.
    if (sending) {
      setProblem(null);
      setWaitPhotos(true);
      return;
    }
    // A photo that did not send is never left out quietly: the owner removes it or sends it again first.
    if (photos.some((p) => p.state === "failed")) return setProblem(PHOTO_FAILED);
    if (!description && !ready.length) return setProblem("Add a photo of your vehicle, or say what it is like.");
    setProblem(null);
    const body: VehicleDraftBody["design"] = { kind: "car" };
    if (ready.length) body.referenceAssetIds = ready.map((p) => p.assetId!);
    // Left out when every photo is an outside one, and for a car (the API's defaults), so older bodies stay the same.
    if (ready.some(inside)) body.referenceSides = ready.map((p) => (inside(p) ? "inside" : "outside"));
    if (vehicle !== "car") body.vehicle = vehicle;
    body.count = CARS_PER_DESIGN;
    if (description) body.description = description;
    if (characterId) body.characterId = characterId;
    const override = sendPick(info, usual, pick);
    if (override) body.override = override;
    const kept = ready;
    const typed = draftWords;
    job.start(
      // A redesign is called by its vehicle's name (the server reads it); a new one by the name typed.
      { design: body, ...(fresh && given ? { name: given } : {}) },
      (d, alive) => {
        if (!fresh) {
          job.reset();
          if (alive) onJob?.(d);
          return;
        }
        rememberPhotos(d.draftId, kept);
        if (typed) rememberWords(d.draftId, typed);
        // Gone from New vehicle meanwhile: the job is on Characters (and Vehicles), and the page the owner is on stays.
        // The name and the typed words went with the job and the design replaces the looks, so the editor's own
        // "Leave without saving?" must not hold this move (it held it before: the button said Starting… for ever).
        if (alive) storiesGoLater(storiesHref({ name: "characters" }), { replace: true, force: true });
      },
      setProblem,
    );
  }

  const designRef = useRef(design);
  designRef.current = design;
  // The photos Design it waited for: all in, the job starts; one did not arrive, the owner is told what to do.
  // Closed meanwhile: nothing starts.
  useEffect(() => {
    if (!waitPhotos || sending) return;
    setWaitPhotos(false);
    if (!open) return;
    if (latest.current.some((p) => p.state === "failed")) setProblem(PHOTO_FAILED);
    else designRef.current(true);
  }, [waitPhotos, sending, open]);

  if (!open)
    return (
      <section className="st-s-design st-s-design--closed st-glass st-glass--hero" aria-labelledby="st-design-title" ref={box}>
        <div>
          <h2 className="st-s-design__title" id="st-design-title">
            Design with AI
          </h2>
          <p className="st-s-design__lede">{name ? `Add photos of ${name}, or say what to change. You check it before saving.` : "Add photos of your vehicle. You get cartoon ones to pick from."}</p>
        </div>
        <button type="button" className="st-btn" onClick={() => setOpen(true)}>
          Design with AI
        </button>
      </section>
    );

  const outs = photos.filter((p) => !inside(p));
  const ins = photos.filter(inside);
  // Each strip changes only its own photos; the list stays outside first, then inside.
  const setOutside = (next: Photo[]) => setPhotos((now) => [...next, ...now.filter(inside)]);
  const setInside = (next: Photo[]) => setPhotos((now) => [...now.filter((p) => !inside(p)), ...next]);
  const outMax = Math.min(MAX_OUTSIDE, MAX_PHOTOS - ins.length);
  const inMax = Math.min(MAX_INSIDE, MAX_PHOTOS - outs.length);
  const full = (max: number, side: number, words: string) => (max < side ? `Up to ${MAX_PHOTOS} photos. Remove one first.` : words);
  return (
    <section className="st-s-design st-s-design--car st-glass st-glass--hero lift-in" aria-labelledby="st-design-title" ref={box}>
      <h2 className="st-s-design__title" id="st-design-title">
        Design with AI
      </h2>
      <div className="st-s-photosides">
        <p className="st-s-photosides__hint">Drop, paste or pick photos.</p>
        <div onPointerDown={() => setPasteTo("outside")} onFocus={() => setPasteTo("outside")}>
          <Photos
            ws={ws}
            max={outMax}
            photos={outs}
            onChange={setOutside}
            side="outside"
            label="Outside"
            hint="Front, side, back. Up to 6."
            tooMany={full(outMax, MAX_OUTSIDE, "Up to 6 photos. Remove one first.")}
            catchPaste={pasteTo === "outside"}
          />
        </div>
        <div onPointerDown={() => setPasteTo("inside")} onFocus={() => setPasteTo("inside")}>
          <Photos
            ws={ws}
            max={inMax}
            photos={ins}
            onChange={setInside}
            side="inside"
            noun="inside photo"
            label="Inside"
            hint="Seats and dashboard. Up to 4."
            tooMany={full(inMax, MAX_INSIDE, "Up to 4 inside photos. Remove one first.")}
            catchPaste={pasteTo === "inside"}
          />
        </div>
      </div>
      <TextField
        label="What is it like? (you can skip this)"
        multiline
        rows={2}
        value={words}
        max={600}
        onChange={setWords}
        placeholder="For example: my red hatchback, a bit old"
      />
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {waitPhotos ? <p className="st-s-field__hint st-s-design__keep">{KEEP_OPEN}</p> : null}
      <div className="st-s-actionbar">
        <button
          type="button"
          className="st-btn"
          onClick={() => {
            // Close calls off a Design it that waits for photos: nothing starts once they are in.
            setWaitPhotos(false);
            setOpen(false);
          }}
        >
          Close
        </button>
        <ModelMenu info={info} usual={usual} value={pick} onChange={setPick} />
        <GoButton starting={job.starting} waitPhotos={waitPhotos} wait={wait} running={running} onClick={() => design()} />
      </div>
    </section>
  );
}
