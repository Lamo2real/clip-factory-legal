// Clips Funded › one design job's page (/stories/vehicles/draft/{draftId}). The design runs on the server, so the
// owner can leave: this page reads the job every 2 s while it designs (the seconds count from the server's start time,
// so a reload keeps them).
// §67, a new vehicle (the owner: "there should be a page where I could go back and see what the process looks like, and
// how many percents that it's developed so far"): while it designs, a big percent (jobPercent, kept from going back),
// the eased bar, the step in one plain line, the owner's photos (the one being looked at lit, only while it really is),
// the seconds, Cancel, and "You can leave. It keeps going." When it is done the server has saved the vehicle by itself
// (`savedCharacterId`): its big moving drawing, its name, a celebration once (even when seen later), and one main
// button, Open; folded under More: Make more and Delete job (the vehicle stays; no Design it again, whose new design
// would never be saved or shown). Ready but not saved yet (the server's save is tried again on the next read):
// "Saving…" while the page keeps reading, never Keep it (that would make a second one). When the server could not save
// it (`saveProblem`), or for a job made before §67 (several to pick from), Keep it saves the picked one as before
// (createCharacter, its name made unique, its photos kept with it). When it stopped: the plain sentence, Try again and
// Delete. §68: the finished vehicle's own photo (its photo picture) sits above its moving drawing.
// §66: every Design with AI is such a job, so this page serves a new person's too (the people to pick from, then the
// person editor; back goes to Characters; unchanged by §67). A redesign's job opens its character's own page instead
// (with `?draft=`).
import "../styles/studio.css";
import "../styles/sd-cars.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { A } from "../../components/ui.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { usePoll } from "../../lib/hooks.ts";
import { PressLabel } from "../../lib/press.tsx";
import { storiesApi } from "../api/client.ts";
import { ApiError } from "../../api/errors.ts";
import { isCar, type CarInput, type Character, type CharacterInput, type ModelOverride, type PersonInput, type PhotoPicture, type VehicleDraft } from "../api/types.ts";
import { GlassPill } from "../glass/index.ts";
import { storiesGoLater } from "../pane.tsx";
import { storiesHref } from "../routes.ts";
import { merged, ModelMenu, SettingsFix, sendPick, TaskLine, useAiInfo, usualFor } from "../studio/ai.tsx";
import { CarOptions } from "../studio/CarOptions.tsx";
import { CharacterEditor } from "../studio/CharacterEditor.tsx";
import { useWidth } from "../studio/hooks.ts";
import { Busy, celebrate, Notice, Pick, ProgressBar, TechDetails } from "../studio/kit.tsx";
import { CarPreview, drawnBand } from "../preview/CarPreview.tsx";
import { useArt } from "../preview/art.tsx";
import { CastPreview } from "../preview/CastPreview.tsx";
import { VehiclePhoto } from "../preview/VehiclePhoto.tsx";
import {
  ConfirmDelete,
  draftKind,
  draftRun,
  draftTitle,
  holdStopped,
  jobHref,
  jobStep,
  forgetPhotos,
  keptPercent,
  kindWord,
  lookingAt,
  markSeenReady,
  photosToKeep,
  POLL_FAST_MS,
  announcement,
  retryAsMore,
  secondsSince,
  seenReady,
  uniqueName,
  useNow,
  withOwnerWords,
} from "../studio/VehicleDrafts.tsx";
import { say } from "../studio/words.ts";
import { MakeIcon } from "./Ideas.tsx";
import { characterHref, deleteAsks, keepPhotos } from "./Characters.tsx";
import "../styles/sd-vjob.css";

/** The most cartoon vehicles a draft keeps. */
export const MAX_DRAFT_OPTIONS = 4;

/** The draft's vehicles, with what the owner typed before Design it (description, personality, traits) on each. */
const carsOf = (d: VehicleDraft): CarInput[] => d.options.filter(isCar).map((c) => withOwnerWords(d.draftId, c));

/** A person job's people (§66), the same way. */
const peopleOf = (d: VehicleDraft): PersonInput[] => d.options.filter((c): c is PersonInput => !isCar(c)).map((c) => withOwnerWords(d.draftId, c));

/** "Pick one" for a person job: each person moving, its name under it; the picked one is in the editor. */
function PeopleOptions({ options, picked, onPick }: { options: PersonInput[]; picked: number; onPick: (i: number) => void }) {
  return (
    <section className="st-s-caropts" aria-labelledby="st-people-title">
      <h3 className="st-s-caropts__title" id="st-people-title">
        Pick one
      </h3>
      <Pick
        label="The ones to pick from"
        hideLabel
        big
        className="st-s-caropts__grid"
        value={String(picked)}
        options={options.map((o, i) => ({
          value: String(i),
          label: o.name || `Character ${i + 1}`,
          line: i === picked ? "Picked" : undefined,
          art: <CastPreview c={o} size={120} label={`${o.name || `Character ${i + 1}`}, moving`} />,
        }))}
        onChange={(v) => onPick(Number(v))}
      />
    </section>
  );
}

/** The photos of a job, outside then inside (a person's: its one picture), each kept with its place in `photos`. */
function JobPhotos({ draft, person, looking }: { draft: VehicleDraft; person: boolean; looking: number | null }) {
  if (!draft.photos.length) return null;
  const all = draft.photos.map((p, i) => ({ ...p, i }));
  const groups: [string, typeof all][] = person
    ? [["Picture", all]]
    : [
        ["Outside", all.filter((p) => p.side !== "inside")],
        ["Inside", all.filter((p) => p.side === "inside")],
      ];
  return (
    <div className="st-vdp__sides">
      {groups.map(([label, list]) =>
        list.length ? (
          <figure key={label} className="st-vdp__side">
            <figcaption>{label}</figcaption>
            <ul className={looking === null ? "st-vdp__photos" : "st-vdp__photos st-vdp__photos--looking"}>
              {list.map((p) => (
                <li key={p.assetId}>
                  <img src={p.url} alt={`${label} photo`} width={88} height={88} data-looking={looking === p.i ? "" : undefined} />
                </li>
              ))}
            </ul>
          </figure>
        ) : null,
      )}
    </div>
  );
}

/**
 * A finished vehicle, big and moving (the stage follows the page's width). §68: with its photo picture (the saved
 * vehicle's, else the job's), the photo sits above the moving drawing on the same stage; the drawing stays the one canvas.
 */
/**
 * Under the photo (§68) only the band of the square drawing the moving vehicle really uses shows, so the photo and the
 * drawing sit together with no empty sky between them. The band is measured for this vehicle over its whole bounce
 * (drawnBand), with room to spare. Where it cannot be measured, this one fits every vehicle: measured on 6 Dec over the
 * whole bounce, every 1/30 s, all 12 bodies at lengths and heights 0.7..1.4, fitted or not, and fitted realistic
 * profiles from the tallest (length/height 150, roof 100) to the longest, reach 0.17 (a tall van mid-bounce) to 0.73
 * (the shadow) of the square.
 */
export const DRAWING_BAND = { top: 0.13, height: 0.64 } as const;

function BigCar({ c, label, photo }: { c: CarInput | Character; label: string; photo?: PhotoPicture | null }) {
  const [box, width] = useWidth<HTMLDivElement>(320);
  const art = useArt();
  const car = isCar(c) ? c.car : null;
  const fit = car ? car.detail !== undefined : false;
  const style = c.movementStyle;
  const band = useMemo(() => (photo && car ? (drawnBand(car, style, "bounce", art, fit) ?? DRAWING_BAND) : DRAWING_BAND), [photo, car, style, art, fit]);
  const size = Math.max(160, Math.min(360, width - 24));
  if (!isCar(c)) return null;
  const drawing = <CarPreview car={c.car} movementStyle={c.movementStyle} move="bounce" fit={fit} size={size} label={label} />;
  return (
    <div className="st-vjob__stage st-lens" ref={box}>
      {photo ? <VehiclePhoto picture={photo} name={c.name || "The vehicle"} tall={260} /> : null}
      {photo ? (
        // §68: under the photo, only the band of the square the vehicle moves in (the rest is empty sky and ground).
        <span className="st-vjob__band" style={{ width: size, height: Math.ceil(size * band.height) }}>
          <span className="st-vjob__band-in" style={{ marginTop: -Math.floor(size * band.top) }}>
            {drawing}
          </span>
        </span>
      ) : (
        drawing
      )}
    </div>
  );
}

export function VehicleDraftPage({ ws, draftId }: { ws: string; draftId: string }) {
  const toast = useToast();
  const info = useAiInfo(ws);
  const usual = usualFor(info, "character_design");
  const [draft, setDraft] = useState<VehicleDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [pick, setPick] = useState<ModelOverride | null>(null);
  const [picked, setPicked] = useState(0);
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  /** §67: the vehicle the server saved from this job (null: not read yet; "gone": deleted since (404); "error": not
   * readable just now, shown from option 1 and read again). */
  const [saved, setSaved] = useState<{ id: string; c: Character | "gone" | "error" } | null>(null);
  const [savedTry, setSavedTry] = useState(0);
  /** set at once when a design starts: a double tap in the same moment starts one */
  const starting = useRef(false);
  const live = useRef(true);
  const box = useRef<HTMLElement>(null);
  const before = useRef<{ status: VehicleDraft["status"] | null; first: string }>({ status: null, first: "" });
  /** The job the owner just stopped (a read that began before the Cancel must not bring it back: holdStopped). */
  const stopped = useRef(new Map<string, VehicleDraft>());
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const take = useCallback((d: VehicleDraft) => {
    if (live.current) setDraft(holdStopped(stopped.current, d));
  }, []);

  const reload = useCallback(async () => {
    try {
      take(await storiesApi().getVehicleDraft(ws, draftId));
      if (live.current) setProblem(null);
    } catch (e) {
      if (!live.current) return;
      if (e instanceof ApiError && e.status === 404) setGone(true);
      else setProblem(say(e, "We could not get this draft."));
      throw e;
    }
  }, [ws, draftId, take]);

  useEffect(() => {
    void reload().catch(() => {});
  }, [reload]);

  const designing = draft?.status === "designing";
  const person = !!draft && draftKind(draft) === "person";
  /** Where this job lives: a person's under Characters, a vehicle's under Vehicles. */
  const home = person ? "characters" : "cars";
  // A redesign's job belongs on its character's own page (§66): it opens there.
  const elsewhere = draft?.characterId ? jobHref(draft) : null;
  useEffect(() => {
    if (elsewhere) storiesGoLater(elsewhere, { replace: true, force: true });
  }, [elsewhere]);
  // §67: ready and meant to save itself, but not saved yet (a photo copy failed, or a lost race): the next read saves it
  const savePending =
    !!draft && draftKind(draft) === "car" && draft.status === "ready" && draft.autoSave === true && !draft.characterId && !draft.savedCharacterId && !draft.saveProblem;
  usePoll(reload, !gone && (designing || draft === null || savePending), POLL_FAST_MS);
  const now = useNow(designing);

  // §67: the vehicle the server saved by itself, read once (its name and drawing as saved).
  const savedId = (!person && draft?.savedCharacterId) || null;
  useEffect(() => {
    if (!savedId) return;
    let off = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    storiesApi()
      .getCharacter(ws, savedId)
      .then(
        (c) => !off && setSaved({ id: savedId, c }),
        (e) => {
          if (off) return;
          // only a 404 means it is gone; a network hiccup or a 5xx keeps it saved (from option 1) and reads again
          if (e instanceof ApiError && e.status === 404) return setSaved({ id: savedId, c: "gone" });
          setSaved({ id: savedId, c: "error" });
          again = setTimeout(() => setSavedTry((n) => n + 1), 5000);
        },
      );
    return () => {
      off = true;
      if (again) clearTimeout(again);
    };
  }, [ws, savedId, savedTry]);

  // Ready: one small celebration. A person's only when it turned ready while watched; a vehicle's once per job on this
  // device, even when the owner comes back later (§67). A new set starts at the first one; "Make more" keeps the pick.
  useEffect(() => {
    if (!draft) return;
    const was = before.current;
    const first = JSON.stringify(draft.options[0] ?? null);
    if (draftKind(draft) === "person") {
      if (draft.status === "ready" && was.status === "designing") celebrate(box.current, 90);
    } else if (draft.status === "ready" && !draft.characterId && !seenReady(draft.draftId)) {
      markSeenReady(draft.draftId);
      celebrate(box.current, 90);
    }
    if (draft.status !== "designing" && was.status === "designing") setAnnounce(announcement(draft));
    if (draft.options.length && first !== was.first) {
      setPicked(0);
      setRound((n) => n + 1);
    }
    before.current = { status: draft.status, first };
  }, [draft]);

  async function redesign(more: boolean) {
    if (!draft || starting.current || draft.status === "designing") return;
    starting.current = true;
    setProblem(null);
    try {
      const override = sendPick(info, usual, pick);
      const next = await storiesApi().redesignVehicleDraft(ws, draft.draftId, { ...(more ? { more: true } : {}), ...(override ? { override } : {}) });
      stopped.current.delete(next.draftId);
      take(next);
    } catch (e) {
      setProblem(say(e, "The helper is busy. Try again in a minute."));
      void reload().catch(() => {});
    } finally {
      starting.current = false;
    }
  }

  /** Cancel (§66): Stopped at once; a failure says so and reads the job again. */
  async function cancel() {
    if (!draft || draft.status !== "designing") return;
    const off: VehicleDraft = { ...draft, status: "failed", stage: null, message: "Stopped. Tap Try again." };
    stopped.current.set(draft.draftId, off);
    setDraft(off);
    try {
      const next = await storiesApi().cancelVehicleDraft(ws, draft.draftId);
      if (next.status === "designing") stopped.current.delete(next.draftId);
      else stopped.current.set(next.draftId, next);
      take(next);
    } catch (e) {
      stopped.current.delete(draft.draftId);
      setProblem(say(e, "That design could not be stopped. Try again."));
      void reload().catch(() => {});
    }
  }

  async function remove() {
    if (!draft || leaving) return;
    setLeaving(true);
    try {
      await storiesApi().deleteVehicleDraft(ws, draft.draftId);
      forgetPhotos(draft.draftId);
      storiesGoLater(storiesHref({ name: home }), { replace: true });
    } catch (e) {
      setLeaving(false);
      setProblem(say(e, "That draft could not be deleted. Try again."));
    }
  }

  async function save(c: CharacterInput) {
    if (!draft || saving) return false;
    setSaving(true);
    setSaveProblem(null);
    try {
      // §67: a vehicle has no Name field here, so its name is made unique against the cast first (an old job named
      // before §67, or a name taken since, still saves: "Bolt 2"); the list unread leaves it as it is
      let body = c;
      if (isCar(c)) {
        const cast = await storiesApi()
          .listCharacters(ws)
          .catch(() => null);
        if (cast) body = { ...c, name: uniqueName(c.name, cast.map((x) => x.name)) };
      }
      const made = await storiesApi().createCharacter(ws, body);
      celebrate(document.querySelector(".st-s-editor__preview, .st-vjob__stage"), 130);
      toast.success(`Say hi to ${made.name}!`);
      // A vehicle keeps the photos it was made from as its pictures (a person, as on the page before, does not).
      if (isCar(c)) {
        setKeeping(true);
        const { photos, missed: lost } = await photosToKeep(draft);
        const missed = (photos.length ? await keepPhotos(ws, made.characterId, photos) : 0) + lost;
        if (missed) toast.info(missed === 1 ? "1 photo didn't stay. Add it on its page." : `${missed} photos didn't stay. Add them on its page.`);
      }
      // The vehicle is saved: its draft goes (a failure here only leaves the draft on the list).
      await storiesApi().deleteVehicleDraft(ws, draft.draftId).catch(() => {});
      forgetPhotos(draft.draftId);
      storiesGoLater(characterHref(made), { replace: true });
      return true;
    } catch (e) {
      setSaveProblem(say(e));
      setSaving(false);
      setKeeping(false);
      return false;
    }
  }

  const back = (
    <A data-press="" href={storiesHref({ name: home })} className="st-s-back st-s-back--orb">
      <span className="st-s-back__orb">‹</span> {person ? "Characters" : "Vehicles"}
    </A>
  );

  if (gone)
    return (
      <section className="st-page st-studio st-s-make st-s-castpage">
        <Notice tone="bad" action={<A data-press="" href={storiesHref({ name: home })} className="st-btn">{person ? "Back to Characters" : "Back to Vehicles"}</A>}>
          That draft is gone.
        </Notice>
      </section>
    );
  if (!draft || elsewhere)
    return (
      <section className="st-page st-studio st-s-make st-s-castpage">
        {problem ? (
          <Notice tone="bad" action={<button data-press="" type="button" className="st-btn" onClick={() => void reload().catch(() => {})}>Try again</button>}>
            {problem}
          </Notice>
        ) : (
          <Busy>Getting the draft…</Busy>
        )}
      </section>
    );

  const cars: CharacterInput[] = person ? peopleOf(draft) : carsOf(draft);
  const seconds = secondsSince(draft.startedAt, now);
  const failed = draft.status === "failed";
  const mainWord = designing ? "Designing…" : failed ? "Try again" : "Design it again";
  const askDelete = () => (deleteAsks(draft) ? setAsking(true) : void remove());
  const deleteSheet = asking ? (
    <ConfirmDelete
      draft={{ ...draft, name: draftTitle(draft) }}
      onKeep={() => setAsking(false)}
      onDelete={() => {
        setAsking(false);
        void remove();
      }}
    />
  ) : null;

  if (!person) {
    // §67: a new vehicle's job page.
    const pct = keptPercent(draft, now);
    const looking = lookingAt(draft);
    const options = cars as CarInput[];
    const at = Math.min(picked, Math.max(0, options.length - 1));
    const savedCar = saved && saved.id === savedId && saved.c !== "gone" && saved.c !== "error" ? saved.c : null;
    /** The saved vehicle is the one shown: the server's (option 1), unless the owner picked another after Make more. */
    const showSaved = !!savedId && at === 0 && saved?.c !== "gone";
    const shown: CarInput | Character | null = showSaved ? (savedCar ?? options[0] ?? null) : (options[at] ?? null);
    /** §68: once the saved vehicle is known its picture wins, even none (its outside photos were deleted); while it
     *  loads nothing (never a photo it may no longer use); the job's own photo only when it is not the saved view or
     *  the saved vehicle could not be read. */
    const savedFailed = !!saved && saved.id === savedId && saved.c === "error";
    const jobPhoto = showSaved ? (savedCar ? (savedCar.photoPicture ?? null) : savedFailed ? (draft.photoPicture ?? null) : null) : (draft.photoPicture ?? null);
    const title = showSaved && savedCar ? savedCar.name : draft.status === "ready" && shown ? shown.name || draftTitle(draft) : draftTitle(draft);
    const roomForMore = options.length > 0 && options.length < MAX_DRAFT_OPTIONS && options.length <= 1;
    return (
      <section className="st-page st-studio st-s-make st-vjob" data-status={draft.status}>
        <span className="st-s-sr" role="status" aria-live="polite">
          {announce}
        </span>
        <header className="st-s-head">
          <div className="st-plate st-s-head__text">
            {back}
            <h1 className="st-s-head__title">{title}</h1>
          </div>
        </header>
        <section className="st-s-design st-s-design--car st-glass st-glass--hero st-vjob__card" aria-labelledby="st-vd-title" ref={box}>
          <h2 className="st-s-sr" id="st-vd-title">
            {designing ? "Designing" : failed ? "Stopped" : "Ready"}
          </h2>
          {designing ? (
            <>
              <div className="st-vjob__now">
                <p className="st-vdp__pct" aria-hidden="true">
                  {pct}%
                </p>
                <div className="st-vjob__run">
                  <p className="st-vdp__step">{jobStep(draft)}</p>
                  <ProgressBar value={pct / 100} label={`Designing ${draftTitle(draft)}`} />
                  <span className="st-vjob__secs">
                    <span className="st-s-ai-secs" style={{ minWidth: `calc(${String(seconds).length}ch + 0.75em)` }}>
                      {seconds} s
                    </span>
                  </span>
                </div>
              </div>
              <JobPhotos draft={draft} person={false} looking={looking} />
              <p className="st-vdp__calm">You can leave. It keeps going.</p>
              {problem ? <Notice tone="bad">{problem}</Notice> : null}
              <div className="st-s-actionbar">
                <button data-press="" type="button" className="st-btn" onClick={() => void cancel()}>
                  Cancel
                </button>
              </div>
            </>
          ) : failed ? (
            <>
              <JobPhotos draft={draft} person={false} looking={null} />
              <Notice tone="bad" action={<SettingsFix sentence={draft.message} />}>
                {draft.message || "The helper stopped. Tap Try again."}
              </Notice>
              {problem ? <Notice tone="bad">{problem}</Notice> : null}
              <div className="st-s-actionbar">
                <button data-press="" type="button" className="st-btn" aria-disabled={leaving || undefined} onClick={() => void remove()}>
                  Delete
                </button>
                <ModelMenu info={info} usual={usual} value={pick} onChange={setPick} />
                <button data-press="strong" type="button" className="st-btn st-btn--main" onClick={() => void redesign(retryAsMore(draft))}>
                  Try again
                </button>
              </div>
            </>
          ) : (
            <>
              {shown ? <BigCar key={`${round}:${at}:${savedCar ? "saved" : "option"}`} c={shown} label={`${title}, moving`} photo={jobPhoto} /> : null}
              {options.length > 1 ? <CarOptions options={options} picked={at} onPick={setPicked} busy={false} max={MAX_DRAFT_OPTIONS} onMore={() => void redesign(true)} /> : null}
              {!savedId && draft.saveProblem ? <Notice tone="bad">{draft.saveProblem}</Notice> : null}
              {keeping ? <Busy>Saving photos…</Busy> : saveProblem ? <Notice tone="bad">{saveProblem}</Notice> : null}
              {problem ? <Notice tone="bad">{problem}</Notice> : null}
              <div className="st-s-actionbar">
                {showSaved ? (
                  <A data-press="strong" href={storiesHref({ name: "car", characterId: savedId })} className="st-btn st-btn--main">
                    Open {title}
                  </A>
                ) : savePending ? (
                  <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled="true">
                    Saving…
                  </button>
                ) : shown ? (
                  <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled={saving || undefined} onClick={() => void save(shown as CarInput)}>
                    <PressLabel state={saving ? "busy" : saveProblem ? "error" : "idle"} busy="Saving…">
                      Keep it
                    </PressLabel>
                  </button>
                ) : (
                  <button data-press="strong" type="button" className="st-btn st-btn--main" onClick={() => void redesign(false)}>
                    Design it again
                  </button>
                )}
              </div>
              <TechDetails label="More" className="st-vjob__more">
                <div className="st-s-actionbar">
                  <ModelMenu info={info} usual={usual} value={pick} onChange={setPick} />
                  {roomForMore ? (
                    <button data-press="" type="button" className="st-btn" onClick={() => void redesign(true)}>
                      Make more
                    </button>
                  ) : null}
                  {shown && !savedId ? (
                    <button data-press="" type="button" className="st-btn" onClick={() => void redesign(false)}>
                      Design it again
                    </button>
                  ) : null}
                  <button data-press="" type="button" className="st-btn" aria-disabled={leaving || undefined} onClick={askDelete}>
                    Delete job
                  </button>
                </div>
              </TechDetails>
            </>
          )}
        </section>
        {deleteSheet}
      </section>
    );
  }

  return (
    <section className="st-page st-studio st-s-make st-s-castpage">
      <span className="st-s-sr" role="status" aria-live="polite">
        {announce}
      </span>
      <header className="st-s-head">
        <div className="st-plate st-s-head__text">
          {back}
          <h1 className="st-s-head__title">{draftTitle(draft)}</h1>
          <p className="st-s-head__lede">
            {person ? "Person" : kindWord(draft.vehicle)}. {designing ? "Designing it now." : failed ? "It stopped." : "Pick one, then name it."}
          </p>
        </div>
        <GlassPill data-press="" icon={<MakeIcon name="delete" size={18} />} onClick={() => (cars.length ? setAsking(true) : void remove())}>
          Delete
        </GlassPill>
      </header>
      <section className="st-s-design st-glass st-glass--hero" aria-labelledby="st-vd-title" ref={box}>
        <h2 className="st-s-design__title" id="st-vd-title">
          Design with AI
        </h2>
        <JobPhotos draft={draft} person looking={null} />
        {draft.words ? <p className="st-vdp__words">{draft.words}</p> : null}
        {failed ? (
          <Notice tone="bad" action={<SettingsFix sentence={draft.message} />}>
            {draft.message || "The helper stopped. Tap Try again."}
          </Notice>
        ) : (
          <TaskLine info={info} kind="character_design" run={draftRun(draft, seconds)} expected={merged(info, usual, pick)} />
        )}
        {designing ? <p className="st-vdp__calm">You can leave. It keeps going in Characters.</p> : null}
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <div className="st-s-actionbar">
          <A data-press="" href={storiesHref({ name: home })} className="st-btn">
            Close
          </A>
          <ModelMenu info={info} usual={usual} value={pick} onChange={setPick} />
          <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled={designing || undefined} onClick={() => void redesign(failed && retryAsMore(draft))}>
            {mainWord}
          </button>
        </div>
        {cars.length ? <PeopleOptions options={cars as PersonInput[]} picked={picked} onPick={setPicked} /> : null}
      </section>
      {cars.length ? (
        <CharacterEditor
          key={`draft:${draft.draftId}:${round}:${picked}`}
          initial={cars[picked] ?? cars[0]!}
          saved={cars[picked] ?? cars[0]!}
          startPart="name"
          mode="new"
          saving={saving}
          onSave={save}
          serverProblem={keeping ? <Busy>Saving photos…</Busy> : saveProblem ? <Notice tone="bad">{saveProblem}</Notice> : null}
          hold={!leaving}
        />
      ) : null}
      {deleteSheet}
    </section>
  );
}
