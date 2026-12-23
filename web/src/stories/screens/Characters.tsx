// Clips Funded › Characters (docs/CONTRACTS.md §45.8, §45.16.5; spec §5.C). The cast gallery (each rig moving), New
// character (the five-part stepper with a live preview, and Design with AI: the character agent's first try from the
// owner's words and/or a picture, which the owner changes and saves), and each character's own page: edit with its
// version (a 409 means it changed elsewhere: a friendly Reload), Design with AI from words or its own pictures (a
// redesign of this character, §45.34: which parts change is shown before "Use this" puts only those parts into the
// editor, on top of the changes not saved yet), the reference pictures, the AI picture when it is on (else the way to
// Settings › Video › Picture maker), and Delete.
// A vehicle is a character too (kind "car", §45.42, §45.47): the gallery here shows the people and the vehicles (each
// with its Vehicle tag) and a "Make a vehicle" next to New character. §67: New character is for people; a vehicle is
// made from photos only (screens/NewVehicle.tsx: `?kind=car` opens it too), and its page has its big moving drawing,
// its Sounds and Name, its photos and AI picture, and Design with AI again from its photos ("Use this" saves it at
// once: there is no look editor for a vehicle). Vehicles have their own place in the rail, right under Characters
// (Vehicles, screens/Cars.tsx, which uses CharacterPage from here): a vehicle's page always opens there
// (/stories/vehicles/{id}).
// §66 (ADR-126): every Design with AI is a design job on the server. The gallery shows the jobs under "Designs", above
// the cast, each with its stage and eased bar until it is ready (persons, vehicles and redesigns alike); a character's
// own page shows its redesign job while it runs and, once ready (here or later through `?draft=`), what changes.
// §68: a vehicle's card shows its own photo (its photo picture, cropped by data) when it has one, else its moving
// drawing; its page leads with that photo in a glass card (Change picture with 2 or more outside photos), the moving
// drawing still below.
import "../styles/studio.css";
import "../styles/sd-cars.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { putFile } from "../../api/upload.ts";
import { A } from "../../components/ui.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { usePoll } from "../../lib/hooks.ts";
import { useStoriesLoad } from "../load.ts";
import { ApiError } from "../../api/errors.ts";
import { storiesApi } from "../api/client.ts";
import { isCar, type CarLook, type Character, type CharacterInput, type CharacterKind, type CharacterLook, type PhotoPicture, type StoriesConfig, type VehicleDraft } from "../api/types.ts";
import { CATALOG } from "../engine/catalog.ts";
import { cx, Glass, GlassPill } from "../glass/index.ts";
import { storiesGoLater } from "../pane.tsx";
import { CastPreview } from "../preview/CastPreview.tsx";
import { CharacterPreview } from "../preview/CharacterPreview.tsx";
import { VehiclePhoto } from "../preview/VehiclePhoto.tsx";
import { storiesHref } from "../routes.ts";
import { useAiInfo } from "../studio/ai.tsx";
import { CarOptions } from "../studio/CarOptions.tsx";
import { arrive, useArrival } from "../studio/arrive.ts";
import { CharacterEditor } from "../studio/CharacterEditor.tsx";
import { CarDesign, DesignPanel, RedesignCompare } from "../studio/Design.tsx";
import { useWorkspace } from "../studio/hooks.ts";
import { Busy, celebrate, Notice, StSheet } from "../studio/kit.tsx";
import { CAR_MOVE_LINE, CHAR_LIMITS, DEFAULT_LOOK, inputOf, MOVE_LINE, newCharacter } from "../studio/looks.ts";
import type { Photo } from "../studio/Photos.tsx";
import { Portrait, References } from "../studio/References.tsx";
import { ConfirmDelete, DesignJobCard, holdStopped, POLL_FAST_MS, retryAsMore, useCastReload, useVehicleDrafts } from "../studio/VehicleDrafts.tsx";
import { count, isConflict, say } from "../studio/words.ts";
import { StIcon } from "../ui.tsx";
import { Tag as ReelTag } from "../glass/reel/index.ts";
import { MakeIcon } from "./Ideas.tsx";
import { NewVehicle } from "./NewVehicle.tsx";
import type { StoriesScreenProps } from "./types.ts";

export function CharactersScreen({ ws, page }: StoriesScreenProps) {
  // §67: a new vehicle (?kind=car) is the photos-only New vehicle page.
  if (page.name === "character_new") return page.kind === "car" ? <NewVehicle ws={ws} /> : <NewCharacter ws={ws} />;
  if (page.name === "character") return <CharacterPage ws={ws} characterId={page.characterId} draftId={page.draft} />;
  return <Gallery ws={ws} />;
}

/** A character-shaped empty state: a friendly figure waiting to be made. */
export function EmptyCast({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Glass lens className="st-s-empty st-s-make-empty">
      <CharacterPreview look={{ ...DEFAULT_LOOK, outfit: { ...DEFAULT_LOOK.outfit, top: "#62c6ff" } }} movementStyle="bouncy" expression="happy" action="wave" size={140} label="A friendly character waving" />
      <h2 className="st-s-empty__title">{title}</h2>
      <p className="st-s-empty__text">{children}</p>
      {action}
    </Glass>
  );
}

/** Where a character's pages live: a person's under Characters, a vehicle's under Vehicles (§45.42.10, §45.47). */
export type CastPlace = "characters" | "cars";

/** Back to the cast: the studio kit's back link with its round glass orb (the same as Production's and Review's). */
function BackToCast({ place = "characters" }: { place?: CastPlace }) {
  return (
    <A data-press="" href={storiesHref({ name: place })} className="st-s-back st-s-back--orb">
      <span className="st-s-back__orb">‹</span> {place === "cars" ? "Vehicles" : "Characters"}
    </A>
  );
}

/** A character's own page: a vehicle's is under Vehicles (/stories/vehicles/{id}). */
export const characterHref = (c: { characterId: string; kind?: CharacterKind }) => storiesHref(c.kind === "car" ? { name: "car", characterId: c.characterId } : { name: "character", characterId: c.characterId });

function Gallery({ ws }: { ws: string }) {
  const list = useStoriesLoad(() => storiesApi().listCharacters(ws), ws, "st-characters");
  // The whole cast: the people, then the vehicles (each with its Vehicle tag).
  const people = list.data ? [...list.data.filter((c) => !isCar(c)), ...list.data.filter(isCar)] : null;
  // The cards lift in, in order, when the cast first shows (studio/arrive.ts).
  const arriving = useArrival(!!people);
  // §66: the design jobs (every Design with AI), kept fresh while one runs. §67: a new vehicle from photos is saved by
  // the server when its job settles, so the cast is read again when a job newly saved one (its card then shows).
  const jobs = useVehicleDrafts(ws);
  useCastReload(jobs.saved, list.reload);
  const info = useAiInfo(ws);
  const jobsArriving = useArrival(jobs.loaded);
  const [asking, setAsking] = useState<VehicleDraft | null>(null);
  return (
    <section className="st-page st-studio st-s-make st-s-castpage">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <h1 className="st-s-head__title">Characters</h1>
        </div>
        <div className="st-s-head__actions">
          <A data-press="" href={`${storiesHref({ name: "character_new" })}#design`} className="st-btn">
            Design with AI
          </A>
          <A data-press="" href={storiesHref({ name: "car_new" })} className="st-btn st-s-makecar">
            <StIcon name="car" size={18} />
            Make a vehicle
          </A>
          <A data-press="strong" href={storiesHref({ name: "character_new" })} className="st-btn st-btn--main">
            New character
          </A>
        </div>
      </header>
      <span className="st-s-sr" role="status" aria-live="polite">
        {jobs.announce}
      </span>
      {jobs.items.length ? (
        <section className="st-s-jobs" aria-labelledby="st-jobs-title">
          <h2 className="st-plate st-s-jobs__title" id="st-jobs-title">
            Designs
          </h2>
          <ul className="st-djc-list">
            {jobs.items.map((d, i) => (
              <DesignJobCard
                key={d.draftId}
                i={i}
                arriving={jobsArriving}
                draft={d}
                info={info}
                celebrateNow={jobs.fresh.has(d.draftId)}
                onTryAgain={() => void jobs.again(d)}
                onCancel={() => void jobs.cancel(d)}
                onDelete={() => (deleteAsks(d) ? setAsking(d) : void jobs.remove(d))}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {asking ? (
        <ConfirmDelete
          draft={asking}
          onKeep={() => setAsking(null)}
          onDelete={() => {
            const d = asking;
            setAsking(null);
            void jobs.remove(d);
          }}
        />
      ) : null}
      {list.error && !list.data ? (
        <Notice tone="bad" action={<button data-press="" type="button" className="st-btn" onClick={() => void list.reload()}>Try again</button>}>
          {list.error}
        </Notice>
      ) : !people ? (
        <Busy>Getting your cast…</Busy>
      ) : people.length === 0 && jobs.items.length ? null : people.length === 0 ? (
        <EmptyCast title="No characters yet" action={<A data-press="strong" href={storiesHref({ name: "character_new" })} className="st-btn st-btn--main">Make your first character</A>}>
          Make one once. Use it in every video.
        </EmptyCast>
      ) : (
        <ul className="st-s-cast">
          {people.map((c, i) => (
            <li key={c.characterId}>
              <CastCard href={characterHref(c)} i={i} arriving={arriving}>
                <span className="st-s-cast__stage">
                  {isCar(c) && c.photoPicture ? <VehiclePhoto picture={c.photoPicture} name={c.name} size={132} /> : <CastPreview c={c} size={132} label={`${c.name}, moving`} />}
                </span>
                <span className="st-s-cast__name">{c.name}</span>
                <span className="st-s-cast__line">{c.personality || (isCar(c) ? c.description || CAR_MOVE_LINE[c.movementStyle] : MOVE_LINE[c.movementStyle])}</span>
                <span className="st-s-cast__tags">
                  {/* §101 S6, S15: the kind and the count as quiet mono tags. */}
                  <ReelTag>{isCar(c) ? "Vehicle" : (CATALOG.movementStyles.find((m) => m.id === c.movementStyle)?.label ?? c.movementStyle)}</ReelTag>
                  <ReelTag>In {count(c.storyCount, "video")}</ReelTag>
                </span>
              </CastCard>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Whether Delete on a job's card asks first: a finished job with designs to pick from that would go with it. A job the
 * server saved as a vehicle (§67) loses nothing (the vehicle stays), unless Make more added others.
 */
export const deleteAsks = (d: Pick<VehicleDraft, "status" | "options" | "savedCharacterId">): boolean => d.status === "ready" && d.options.length > (d.savedCharacterId ? 1 : 0);

/** One glass card of the cast (Characters and Vehicles): while the list arrives it lifts in at its place `i`. */
export function CastCard({ href, i, arriving, children }: { href: string; i: number; arriving: boolean; children: ReactNode }) {
  const lift = arrive(i, arriving);
  return (
    <A data-press="" href={href} className={cx("st-glass st-lens st-s-cast__card", lift.className)} style={lift.style}>
      {children}
    </A>
  );
}

/** A saved car keeps the photos it was made from as its pictures (§45.42), best effort, up to the pictures limit, 3
 * at a time (as the photos box sends them). Gives how many did not stay. */
export async function keepPhotos(ws: string, characterId: string, photos: Photo[]): Promise<number> {
  const todo = photos.filter((x) => x.state === "ready" && x.file.size > 0).slice(0, CHAR_LIMITS.refs);
  let missed = 0;
  const one = async (p: Photo) => {
    try {
      // An inside photo keeps its side (§45.47); left out, a picture is an outside one.
      const target = await storiesApi().referenceUpload(ws, characterId, { filename: p.file.name, contentType: p.file.type, size: p.file.size, ...(p.side === "inside" ? { side: "inside" as const } : {}) });
      await putFile({ key: target.assetId, uploadUrl: target.uploadUrl, headers: target.headers }, p.file);
      await storiesApi().referenceComplete(ws, characterId, target.assetId);
    } catch {
      missed += 1; // the car is saved; a photo that does not stay can be added on its page
    }
  };
  const lane = async () => {
    for (let p = todo.shift(); p; p = todo.shift()) await one(p);
  };
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, lane));
  return missed;
}

/** The look's parts a redesign changes as one ("body" is its shape, height and width; "face shape" its eyes to mouth). */
const LOOK_GROUPS: (keyof CharacterLook)[][] = [["body", "height", "width"], ["skin"], ["hair"], ["eyes", "brows", "nose", "mouth"], ["outfit"], ["accessory"], ["outline"]];
/** A car's parts the same way (§45.42; `detail` whole, §45.48; `interior`, §45.47), as the redesign's "What changes" names them (shape, paint, windows, …). */
const CAR_GROUPS: (keyof CarLook)[][] = [["body", "length", "height"], ["paint", "accent", "pattern"], ["windows"], ["wheels"], ["lights"], ["extra"], ["face"], ["outline"], ["detail"], ["interior"]];
const OTHER_PARTS = ["expressions", "movementStyle", "voice", "name", "description", "personality", "traits"] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * "Use this" on a redesign (§45.34): only the parts the redesign changed from the saved character (`before`) go into
 * the editor, on top of what the editor has now (`now`, with its changes not saved yet); every other part stays as
 * the owner left it.
 */
export function mergeRedesign(now: CharacterInput, before: CharacterInput, next: CharacterInput): CharacterInput {
  // A redesign keeps the kind; should one ever differ, there are no parts in common and the redesign goes in whole.
  if (isCar(now) !== isCar(next) || isCar(before) !== isCar(next)) return inputOf(next);
  const out = inputOf(now);
  const part = (c: CharacterInput) => (isCar(c) ? c.car : c.look) as unknown as Record<string, unknown>;
  const look = part(out);
  const was = part(before);
  const to = part(next);
  const base: string[][] = isCar(out) ? CAR_GROUPS : LOOK_GROUPS;
  const grouped = new Set<string>(base.flat());
  const groups: string[][] = [...base, ...Object.keys(to).filter((k) => !grouped.has(k)).map((k) => [k])];
  for (const g of groups) {
    if (!g.some((k) => !same(was[k], to[k]))) continue;
    for (const k of g) {
      if (to[k] === undefined) delete look[k];
      else look[k] = structuredClone(to[k]);
    }
  }
  const all = out as unknown as Record<string, unknown>;
  for (const k of OTHER_PARTS) if (!same(before[k], next[k])) all[k] = structuredClone(next[k]);
  // A vehicle's engine (§45.54) is the owner's pick: a redesign whose voice has none keeps the one it has now.
  const engine = now.voice?.engine;
  if (engine && !next.voice?.engine && !out.voice?.engine) out.voice = { ...out.voice, engine: structuredClone(engine) };
  return out;
}

/** New character (§45.8): a person (§67: a new vehicle is the photos-only New vehicle page, NewVehicle). */
export function NewCharacter({ ws }: { ws: string }) {
  const toast = useToast();
  const info = useAiInfo(ws);
  /** Nothing is saved yet: anything in the editor is unsaved (it asks before the page changes). */
  const [blank] = useState<CharacterInput>(() => newCharacter());
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [design] = useState(() => typeof location !== "undefined" && location.hash === "#design");
  /** The editor now: Design with AI takes its name and words along with the job. */
  const [editor, setEditor] = useState<CharacterInput | null>(null);
  const onEditorChange = useCallback((c: CharacterInput) => setEditor(c), []);

  async function save(c: CharacterInput) {
    setSaving(true);
    setProblem(null);
    try {
      const made = await storiesApi().createCharacter(ws, c);
      celebrate(document.querySelector(".st-s-editor__preview"), 130);
      toast.success(`Say hi to ${made.name}!`);
      // After the wait: never while Clip Factory is on screen (it happens once Clips Funded is back, §45.35 D17).
      storiesGoLater(characterHref(made), { replace: true });
      return true;
    } catch (e) {
      setProblem(say(e));
      setSaving(false);
      return false;
    }
  }

  return (
    <section className="st-page st-studio st-s-make st-s-castpage">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <BackToCast />
          <h1 className="st-s-head__title">New character</h1>
          <p className="st-s-head__lede">Pick their looks, face, moves and sounds. Then name them.</p>
        </div>
      </header>
      <DesignPanel key="person" ws={ws} info={info} startOpen={design} draftName={editor?.name ?? ""} draftWords={editor ?? undefined} />
      <CharacterEditor
        key="new:person"
        initial={blank}
        saved={blank}
        mode="new"
        saving={saving}
        onSave={save}
        onChange={onEditorChange}
        serverProblem={problem ? <Notice tone="bad">{problem}</Notice> : null}
      />
    </section>
  );
}

/** The most options a design job keeps (the server's limit). */
const MAX_JOB_OPTIONS = 4;

/**
 * A saved character's redesign job (§66): the one `?draft=` names, else this character's newest job on the server (so
 * coming back to the page finds it). Read every 2 s while it runs; Cancel, Try again, Make more and Drop (delete).
 * `fresh` is true when it turned ready while the owner watched (a small celebration, once).
 */
function useRedesignJob(ws: string, characterId: string, asked: string | undefined) {
  const toast = useToast();
  const [job, setJob] = useState<VehicleDraft | null>(null);
  const [fresh, setFresh] = useState(false);
  const live = useRef(true);
  const was = useRef<VehicleDraft["status"] | null>(null);
  /** The job as shown now (take reads it), and the one the owner just stopped (holdStopped). */
  const shownJob = useRef<VehicleDraft | null>(null);
  shownJob.current = job;
  const stopped = useRef(new Map<string, VehicleDraft>());
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const mine = useCallback((d: VehicleDraft | null | undefined) => (d && d.characterId === characterId ? d : null), [characterId]);

  useEffect(() => {
    let off = false;
    void (async () => {
      try {
        const found = asked ? await storiesApi().getVehicleDraft(ws, asked) : (await storiesApi().listVehicleDrafts(ws)).items.find((d) => d.characterId === characterId);
        if (!off && mine(found)) setJob(found ?? null);
      } catch {
        // No job to show (gone, or not read): the page is as it always was.
      }
    })();
    return () => {
      off = true;
    };
  }, [ws, characterId, asked, mine]);

  const read = useCallback(async () => {
    if (!job) return;
    try {
      const d = holdStopped(stopped.current, await storiesApi().getVehicleDraft(ws, job.draftId));
      if (live.current) setJob((now) => (now && now.draftId === d.draftId ? mine(d) : now));
    } catch (e) {
      if (live.current && e instanceof ApiError && e.status === 404) setJob(null);
      throw e;
    }
  }, [ws, job, mine]);
  usePoll(read, job?.status === "designing", POLL_FAST_MS);

  useEffect(() => {
    const status = job?.status ?? null;
    if (status === "ready" && was.current === "designing") setFresh(true);
    else if (status === "designing") setFresh(false);
    was.current = status;
  }, [job?.status]);

  /** A new job for this page. One it replaces that is not running (a ready proposal left untaken, or a failed one)
   * is deleted, as Drop does: it would stay on Characters' Designs, fill a slot, and come back here later. */
  const take = useCallback(
    (d: VehicleDraft) => {
      const old = shownJob.current;
      if (old && old.draftId !== d.draftId && old.status !== "designing") void storiesApi().deleteVehicleDraft(ws, old.draftId).catch(() => {});
      was.current = d.status;
      setFresh(false);
      setJob(d);
    },
    [ws],
  );

  const cancel = useCallback(async () => {
    if (!job) return;
    const off: VehicleDraft = { ...job, status: "failed", stage: null, message: "Stopped. Tap Try again." };
    stopped.current.set(job.draftId, off);
    setJob(off);
    try {
      const d = await storiesApi().cancelVehicleDraft(ws, job.draftId);
      if (d.status === "designing") stopped.current.delete(d.draftId);
      else stopped.current.set(d.draftId, d);
      if (live.current) setJob(mine(d));
    } catch (e) {
      stopped.current.delete(job.draftId);
      toast.error(say(e, "That design could not be stopped. Try again."));
      if (live.current) void read().catch(() => {});
    }
  }, [ws, job, mine, toast, read]);

  const again = useCallback(
    async (more = false) => {
      if (!job) return;
      try {
        const d = await storiesApi().redesignVehicleDraft(ws, job.draftId, more || retryAsMore(job) ? { more: true } : {});
        stopped.current.delete(d.draftId);
        if (live.current) setJob(mine(d));
      } catch (e) {
        toast.error(say(e, "The helper is busy. Try again in a minute."));
        if (live.current) void read().catch(() => {});
      }
    },
    [ws, job, mine, toast, read],
  );

  /** Drop the job (after Use this, Keep as now or Delete): gone from the page at once; a failure only leaves it listed. */
  const drop = useCallback(async () => {
    if (!job) return;
    const id = job.draftId;
    setJob(null);
    try {
      await storiesApi().deleteVehicleDraft(ws, id);
    } catch {
      // It stays on Characters' Designs, where it can be deleted again.
    }
  }, [ws, job]);

  return { job, fresh, take, cancel, again, drop };
}

/** A character's own page. A vehicle's lives under Vehicles: opened from /stories/characters/{id}, it moves there. */
export function CharacterPage({ ws, characterId, place = "characters", draftId }: { ws: string; characterId: string; place?: CastPlace; draftId?: string }) {
  const toast = useToast();
  const loaded = useStoriesLoad(() => storiesApi().getCharacter(ws, characterId), `${ws}:${characterId}`);
  const workspace = useWorkspace(ws);
  const info = useAiInfo(ws);
  const [draft, setDraft] = useState<CharacterInput | null>(null);
  /** The character as the editor has it now (its changes not saved yet too). */
  const [current, setCurrent] = useState<CharacterInput | null>(null);
  /** The redesign job (§66): shown while it runs; once ready, its pick is shown beside the character as it is (§45.34). */
  const redesign = useRedesignJob(ws, characterId, draftId);
  const job = redesign.job;
  const [picked, setPicked] = useState(0);
  // The picked AI picture maker makes the portraits (§45.37: Stability AI or the owner's own; Amazon ended Nova Canvas).
  const [switched, setSwitched] = useState<string | null>(null);
  const pictures = switched ?? ((workspace?.configuration ?? {}) as Partial<StoriesConfig>).providers?.images;
  const aiOn = pictures === "stability" || pictures === "own-images";
  // An older pick of Amazon Nova Canvas reads ended, with one tap to Stability AI's pictures (§45.37 G7).
  const pictureEnded = pictures === "nova-canvas";
  // The effects in videos come from another maker than the samples (§45.41): known only once the workspace is in.
  const audio = ((workspace?.configuration ?? {}) as Partial<StoriesConfig>).providers?.audio;
  const otherMaker = workspace && audio ? audio !== "builtin-synth" : undefined;
  const useStability = async () => {
    const w = await storiesApi().getWorkspace(ws);
    // Only the picture maker and its model: the API checks only what the body names.
    await storiesApi().patchWorkspace(ws, { configuration: { providers: { images: "stability", imageModel: null } }, version: w.version });
    setSwitched("stability");
    toast.success("Portraits now use Stability AI pictures.");
  };
  const [saving, setSaving] = useState(false);
  /** §68: photos taken out on this page, waiting for Undo's time: the picture card leaves them out at once too. */
  const [refsHidden, setRefsHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Bumped to start the editor again from what is saved (after Reload). */
  const [round, setRound] = useState(0);
  const c = loaded.data;
  const home: CastPlace = c ? (isCar(c) ? "cars" : "characters") : place;
  const wrongPlace = !!c && home !== place;

  useEffect(() => {
    // An older link (the dashboard's Continue, the library, a chat card) to a vehicle under Characters: the same page under Vehicles.
    if (wrongPlace && c) storiesGoLater(characterHref(c), { replace: true });
  }, [wrongPlace, c]);

  const replace = (next: Character) => loaded.setData(() => next);
  const savedNow = c ? inputOf(c) : null;
  const inEditor = current ?? draft ?? savedNow;
  // The ready job's options of this character's kind, each keeping its name (a redesign never renames it).
  const options = job && job.status === "ready" && c ? job.options.filter((o) => isCar(o) === isCar(c)).map((o) => ({ ...o, name: c.name })) : [];
  const shown = Math.min(picked, Math.max(0, options.length - 1));
  /** A redesign the owner has not taken yet: shown beside the character as it is (§45.34). */
  const proposal = options[shown] ?? null;
  const onJob = (d: VehicleDraft) => {
    setPicked(0);
    redesign.take(d);
  };
  const running = job?.status === "designing";

  async function save(input: CharacterInput) {
    if (!c) return false;
    setSaving(true);
    setProblem(null);
    setStale(false);
    try {
      const next = await storiesApi().putCharacter(ws, characterId, { ...input, version: c.version });
      replace(next);
      setDraft(null);
      celebrate(document.querySelector(".st-s-editor__preview"), 90);
      toast.success(`${next.name} is saved.`);
      return true;
    } catch (e) {
      if (isConflict(e) && !/already have/i.test(say(e))) setStale(true);
      else setProblem(say(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /**
   * "Use this" on a vehicle's redesign (§67): there is no look editor for a vehicle, so the new version is saved at
   * once (only the parts the redesign changed, on top of the editor's changes not saved yet; its engine stays). A 409
   * (changed elsewhere) shows Reload, as Save changes does.
   */
  async function saveCarRedesign(next: CharacterInput) {
    if (!c || saving) return;
    setSaving(true);
    setProblem(null);
    setStale(false);
    try {
      const saved = await storiesApi().putCharacter(ws, characterId, { ...next, version: c.version });
      replace(saved);
      setDraft(null);
      setRound((n) => n + 1);
      void redesign.drop();
      celebrate(document.querySelector(".st-s-editor__preview"), 90);
      toast.success(`${saved.name} is saved.`);
    } catch (e) {
      if (isConflict(e) && !/already have/i.test(say(e))) setStale(true);
      else setProblem(say(e));
    } finally {
      setSaving(false);
    }
  }

  async function reload() {
    await loaded.reload();
    setStale(false);
    setDraft(null);
    setRound((n) => n + 1);
  }

  async function remove() {
    if (!c) return;
    setDeleting(true);
    try {
      await storiesApi().deleteCharacter(ws, characterId);
      toast.success(`${c.name} is deleted.`);
      storiesGoLater(storiesHref({ name: home }), { replace: true });
    } catch (e) {
      setAsking(false);
      setProblem(say(e));
    } finally {
      setDeleting(false);
    }
  }

  const carPictures = c ? (
    <>
      <References ws={ws} character={c} onChange={replace} onHidden={setRefsHidden} />
      <Portrait ws={ws} character={c} aiOn={aiOn} ended={pictureEnded} onReplace={useStability} onChange={replace} />
    </>
  ) : null;

  if (loaded.error && !c)
    return (
      <section className="st-page st-studio st-s-make st-s-castpage">
        <Notice tone="bad" action={<A data-press="" href={storiesHref({ name: place })} className="st-btn">{place === "cars" ? "Back to Vehicles" : "Back to Characters"}</A>}>
          {loaded.error}
        </Notice>
      </section>
    );
  if (!c)
    return (
      <section className="st-page st-studio st-s-make st-s-castpage">
        <Busy>{place === "cars" ? "Getting the vehicle…" : "Getting the character…"}</Busy>
      </section>
    );

  return (
    <section className="st-page st-studio st-s-make st-s-castpage">
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          <BackToCast place={home} />
          <h1 className="st-s-head__title">{c.name}</h1>
          <p className="st-s-head__lede">
            In {count(c.storyCount, "video")}. Changes show in new videos and full remakes only.
          </p>
        </div>
        <GlassPill data-press="" icon={<MakeIcon name="delete" size={18} />} onClick={() => setAsking(true)}>
          Delete
        </GlassPill>
      </header>
      {/* §68: a vehicle's page leads with its own photo; the moving drawing stays below. */}
      {isCar(c) && c.photoPicture ? <VehiclePictureCard ws={ws} character={c} onChange={replace} hidden={refsHidden} /> : null}
      {isCar(c) ? (
        <CarDesign
          ws={ws}
          info={info}
          startOpen={false}
          name={c.name}
          characterId={c.characterId}
          pictures={c.references.map((r) => ({ assetId: r.assetId, url: r.url, ...(r.side ? { side: r.side } : {}) }))}
          onJob={onJob}
          running={running}
        />
      ) : (
        <DesignPanel
          ws={ws}
          info={info}
          name={c.name}
          characterId={c.characterId}
          pictures={c.references.map((r) => ({ assetId: r.assetId, url: r.url }))}
          onJob={onJob}
          running={running}
        />
      )}
      {job && job.status !== "ready" ? (
        <ul className="st-djc-list st-s-jobs__one" aria-label="This redesign">
          <DesignJobCard
            draft={job}
            info={info}
            celebrateNow={false}
            onCancel={() => void redesign.cancel()}
            onTryAgain={() => void redesign.again()}
            onDelete={() => void redesign.drop()}
          />
        </ul>
      ) : null}
      {job && isCar(c) && options.length > 1 ? (
        <CarOptions options={options.filter(isCar)} picked={shown} onPick={setPicked} busy={false} max={MAX_JOB_OPTIONS} onMore={() => void redesign.again(true)} />
      ) : null}
      {proposal && inEditor && savedNow ? (
        <RedesignCompare
          key={job?.draftId}
          now={inEditor}
          next={mergeRedesign(inEditor, savedNow, proposal)}
          celebrate={redesign.fresh}
          onDrop={() => void redesign.drop()}
          onUse={() => {
            const next = mergeRedesign(inEditor, savedNow, proposal);
            if (isCar(c)) return void saveCarRedesign(next);
            setDraft(next);
            void redesign.drop();
            setRound((n) => n + 1);
          }}
        />
      ) : null}
      {draft && !isCar(c) ? <Notice tone="info">The new version of {c.name} is in the editor. Nothing changes until you tap Save changes.</Notice> : null}
      <CharacterEditor
        key={`${c.characterId}:${round}`}
        initial={draft ?? inputOf(c)}
        saved={savedNow ?? undefined}
        onChange={setCurrent}
        hold={!deleting}
        mode="edit"
        saving={saving}
        otherMaker={otherMaker}
        onSave={save}
        serverProblem={
          stale ? (
            <Notice
              tone="bad"
              action={
                <button data-press="" type="button" className="st-btn" onClick={() => void reload()}>
                  Reload
                </button>
              }
            >
              {c.name} was changed somewhere else. Tap Reload, then make your change again.
            </Notice>
          ) : problem ? (
            <Notice tone="bad">{problem}</Notice>
          ) : null
        }
        aside={isCar(c) ? undefined : carPictures}
      />
      {/* §67: a vehicle's photos and AI picture sit on its page (its editor is only Sounds and Name). */}
      {isCar(c) ? <div className="st-s-carpage__more">{carPictures}</div> : null}
      {asking ? (
        <StSheet
          title={`Delete ${c.name}?`}
          onClose={() => setAsking(false)}
          actions={
            <>
              <button data-press="" type="button" className="st-btn" onClick={() => setAsking(false)}>
                Keep {c.name}
              </button>
              <button data-press="" type="button" className="st-btn st-s-danger" aria-disabled={deleting || undefined} onClick={() => !deleting && void remove()}>
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </>
          }
        >
          <p>Videos already made keep {c.name}. You can&apos;t undo this.</p>
        </StSheet>
      ) : null}
    </section>
  );
}

/** The outside photos of a vehicle, in its order (left out, a photo is an outside one). */
const outsidePhotos = (c: Character) => c.references.filter((r) => (r.side ?? "outside") === "outside");

const NONE_HIDDEN: ReadonlySet<string> = new Set();

/**
 * The picture while some photos wait for Undo's time (§68): the server's, unless its photo is being taken out; then,
 * as the server will fall back, the first outside photo left, shown whole (boxes never reach the page), and none when
 * no outside photo is left. The server's own answer replaces it once the delete is done.
 */
export function shownPicture(picture: PhotoPicture | null | undefined, outside: readonly { assetId: string; url: string }[], hidden: ReadonlySet<string>): PhotoPicture | null {
  if (!picture) return null;
  if (!hidden.has(picture.assetId)) return picture;
  const next = outside.find((r) => !hidden.has(r.assetId));
  return next ? { assetId: next.assetId, url: next.url, box: null, aspect: null, picked: false } : null;
}

/**
 * The top of a vehicle's page (§68): its picture, its own outside photo, in one glass card. With 2 or more outside
 * photos, one quiet Change picture unfolds them (and folds them again); a tap uses that one (setVehiclePicture) and
 * folds back. An error says so and keeps the row open.
 */
export function VehiclePictureCard({
  ws,
  character: c,
  onChange,
  hidden = NONE_HIDDEN,
}: {
  ws: string;
  character: Character;
  onChange: (next: Character) => void;
  /** Photos taken out on the page and waiting for Undo's time: left out here at once, back on Undo. */
  hidden?: ReadonlySet<string>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const outside = outsidePhotos(c).filter((r) => !hidden.has(r.assetId));
  const picture = shownPicture(c.photoPicture, outside, hidden);
  if (!isCar(c) || !picture) return null;
  function toggle() {
    setProblem(null);
    setOpen((o) => !o);
  }
  async function pick(assetId: string) {
    if (busy) return;
    if (assetId === picture?.assetId && picture.picked) {
      setOpen(false);
      return;
    }
    setBusy(assetId);
    setProblem(null);
    try {
      const next = await storiesApi().setVehiclePicture(ws, c.characterId, assetId);
      onChange(next);
      setDone(`${next.name}'s picture is changed.`);
      setOpen(false);
    } catch (e) {
      setProblem(say(e, "That photo could not be used. Try again."));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Glass as="section" lens className="st-vphoto-card" aria-label={`${c.name}'s picture`}>
      <VehiclePhoto picture={picture} name={c.name} />
      <span className="st-s-sr" role="status" aria-live="polite">
        {done}
      </span>
      {outside.length >= 2 ? (
        <div className="st-vphoto-pick">
          <button data-press="" type="button" className="st-btn" aria-expanded={open} onClick={() => toggle()}>
            Change picture
          </button>
          {open ? (
            <ul className="st-vphoto-pick__list" aria-label="Pick the picture">
              {outside.map((r, i) => (
                <li key={r.assetId}>
                  <button data-press=""
                    type="button"
                    className="st-vphoto-pick__item"
                    aria-pressed={r.assetId === picture.assetId}
                    aria-disabled={busy !== null || undefined}
                    aria-label={`Photo ${i + 1}`}
                    onClick={() => void pick(r.assetId)}
                  >
                    <img src={r.url} alt="" width={64} height={64} draggable={false} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {open && problem ? <Notice tone="bad">{problem}</Notice> : null}
        </div>
      ) : null}
    </Glass>
  );
}
