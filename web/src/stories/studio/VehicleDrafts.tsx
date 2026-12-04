// Clips Funded › vehicle drafts (the owner: "when i click design … i should be able to go into elsewhere in the app and
// the car process should still be running under vehicles as a draft until its either successful or failed"). A vehicle
// draft is one "Design with AI" run for a new vehicle, kept on the server: it owns the design task and says how it is
// going. This file holds what the Vehicles list and the draft's own page share: the gentle polling (every 2 s while
// anything is designing, else every 20 s, and again the moment the tab is seen), the eased progress, the seconds that
// keep counting from the server's start time (so a reload does not start them over), the card, and the photos a new
// vehicle keeps (the files stay in this tab for Save; a draft opened later fetches them again).
//
// §66 (ADR-126): every Design with AI on Characters is such a draft, a design job: a new person, a new vehicle or a
// redesign of a saved character. Its card (DesignJobCard) shows the job's stage while it runs (Waiting, Looking,
// Drawing, Checking) with an eased bar that only goes forward, Cancel, and when it is done Open, or Try again and Delete.
import "../styles/sd-vdrafts.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { A } from "../../components/ui.tsx";
import { StIcon } from "../ui.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { usePoll } from "../../lib/hooks.ts";
import { storiesApi } from "../api/client.ts";
import type { AiTask, DesignStage, VehicleDraft } from "../api/types.ts";
import { storiesHref } from "../routes.ts";
import { cx } from "../glass/index.ts";
import { modelLine, type AiInfo, type useAiTask } from "./ai.tsx";
import { arrive } from "./arrive.ts";
import { celebrate, ProgressBar, StSheet, Tag } from "./kit.tsx";
import type { Photo } from "./Photos.tsx";
import { VEHICLE_KINDS } from "./VehicleKind.tsx";
import { say } from "./words.ts";

/** How often the draft list is read while any draft is designing, and when none is. */
export const POLL_FAST_MS = 2000;
export const POLL_SLOW_MS = 20_000;

export const pollEvery = (items: readonly Pick<VehicleDraft, "status">[]): number => (items.some((d) => d.status === "designing") ? POLL_FAST_MS : POLL_SLOW_MS);

/** A run is about this long (the progress bar's pace); it never says 100% before the draft is ready. */
const EXPECTED_SEC = 40;

/**
 * The eased bar for a run that has taken `seconds`: slow at the start, fast in the middle, slow again near the end, and
 * always a little short of full (it creeps on after the expected time, but never reaches 1; only "Ready" fills it).
 */
export function easedProgress(seconds: number): number {
  const t = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const x = Math.min(1, t / EXPECTED_SEC);
  const smooth = x * x * x * (x * (x * 6 - 15) + 10); // smootherstep: 0 to 1, flat at both ends
  const late = Math.max(0, t - EXPECTED_SEC);
  return 0.9 * smooth + 0.08 * (1 - Math.exp(-late / 60));
}

/** Whole seconds since the server started the run (never negative, so a clock a little behind shows 0). */
export function secondsSince(startedAt: string | null | undefined, now = Date.now()): number {
  const t = startedAt ? Date.parse(startedAt) : NaN;
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / 1000));
}

export const STATUS_WORD: Record<VehicleDraft["status"], string> = { designing: "Designing", ready: "Ready", failed: "Stopped" };

/** The kind in words ("Truck"). */
export const kindWord = (v: VehicleDraft["vehicle"]): string => VEHICLE_KINDS.find((k) => k.value === v)?.label ?? "Vehicle";

/** A draft's kind (§66): a person or a vehicle; an older draft has none and is a vehicle. */
export const draftKind = (d: Pick<VehicleDraft, "kind">): "person" | "car" => (d.kind === "person" ? "person" : "car");

/** A draft's name, or "New vehicle" ("New character" for a person). */
export const draftTitle = (d: Pick<VehicleDraft, "name" | "kind">): string => d.name.trim() || (draftKind(d) === "person" ? "New character" : "New vehicle");

/** The one word of a running job's stage (§66). */
export const STAGE_WORD: Record<DesignStage, string> = { waiting: "Waiting", looking: "Looking", drawing: "Drawing", checking: "Checking" };

const STAGES: readonly DesignStage[] = ["waiting", "looking", "drawing", "checking"];

/** A stage the card knows, or null (an older API sends none; an unknown word reads as drawing). */
export function stageOf(stage: string | null | undefined): DesignStage | null {
  if (!stage) return null;
  return (STAGES as readonly string[]).includes(stage) ? (stage as DesignStage) : "drawing";
}

/** A job card's one status word: the stage while designing, then Ready or Stopped. */
export function jobWord(d: Pick<VehicleDraft, "status" | "stage">): string {
  if (d.status !== "designing") return STATUS_WORD[d.status];
  const st = stageOf(d.stage);
  return st ? STAGE_WORD[st] : STATUS_WORD.designing;
}

/**
 * Where each stage's bar sits: from its floor up to just below the next stage's floor, so a later stage never shows
 * less than an earlier one (waiting ≤ 0.08, looking 0.1 to 0.29, drawing 0.3 to 0.84, checking 0.85 to 0.95).
 */
const STAGE_BAND: Record<DesignStage, readonly [number, number]> = { waiting: [0, 0.08], looking: [0.1, 0.29], drawing: [0.3, 0.84], checking: [0.85, 0.95] };

/**
 * The bar of a running job (§66): its stage's floor, eased on by the time it has taken (the larger of the time's own
 * ease and the ease within the stage's band), and capped below the next stage. It only goes forward while a run goes
 * on, and is never full before Ready. No stage (an older API): the time's ease alone.
 */
export function stagedProgress(stage: DesignStage | string | null | undefined, seconds: number): number {
  const time = easedProgress(seconds);
  const st = stageOf(stage);
  if (!st) return time;
  const [lo, hi] = STAGE_BAND[st];
  return Math.min(hi, Math.max(lo + (hi - lo) * time, time));
}

/** Ticks once a second while `on` (the seconds of a run keep counting). */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** The drafts' ways to say it is ready, once: the ids whose draft turned from designing to ready on this screen. */
export function turnedReady(before: ReadonlyMap<string, VehicleDraft["status"]>, now: readonly VehicleDraft[]): string[] {
  return now.filter((d) => d.status === "ready" && before.get(d.draftId) === "designing").map((d) => d.draftId);
}

/** The most cartoon vehicles a draft keeps (the server's limit). */
const MAX_KEPT = 4;

/** Try again after a failed run: a draft that has options (a failed Make more) runs as more, else it designs fresh. */
export const retryAsMore = (d: Pick<VehicleDraft, "options">): boolean => d.options.length > 0 && d.options.length < MAX_KEPT;

/** The sentence a screen reader hears when a draft turns ready or stopped while watched. */
export const announcement = (d: Pick<VehicleDraft, "name" | "status" | "kind">): string => `${draftTitle(d)} is ${d.status === "ready" ? "ready" : "stopped"}.`;

/** The drafts that turned from designing to ready or stopped since `before`. */
export function turnedDone(before: ReadonlyMap<string, VehicleDraft["status"]>, now: readonly VehicleDraft[]): VehicleDraft[] {
  return now.filter((d) => d.status !== "designing" && before.get(d.draftId) === "designing");
}

/**
 * A job the owner stopped stays Stopped on screen: a read that began before the Cancel (it still says designing, on the
 * same task) must not bring back the stage word, the bar and Cancel. The hold ends once the server says otherwise.
 */
export function holdStopped(stopped: Map<string, VehicleDraft>, d: VehicleDraft): VehicleDraft {
  const s = stopped.get(d.draftId);
  if (!s) return d;
  if (d.status === "designing" && d.taskId === s.taskId) return s;
  stopped.delete(d.draftId);
  return d;
}

/**
 * The vehicle drafts (§66: every design job) of a workspace, newest first, kept fresh: fast while one designs, slow when
 * none does, and again the moment the tab is seen (usePoll).
 */
export function useVehicleDrafts(ws: string) {
  const toast = useToast();
  const [items, setItems] = useState<VehicleDraft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(new Map<string, VehicleDraft["status"]>());
  const gone = useRef(new Set<string>());
  /** Jobs the owner just stopped (holdStopped). */
  const stopped = useRef(new Map<string, VehicleDraft>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const take = useCallback((list: VehicleDraft[]) => {
    const shown = list.filter((d) => !gone.current.has(d.draftId)).map((d) => holdStopped(stopped.current, d));
    const ready = turnedReady(seen.current, shown);
    const done = turnedDone(seen.current, shown);
    if (done.length) setAnnounce(done.map(announcement).join(" "));
    seen.current = new Map(shown.map((d) => [d.draftId, d.status]));
    if (ready.length) setFresh((f) => new Set([...f, ...ready]));
    setItems(shown);
    setError(null);
  }, []);

  const reload = useCallback(async () => {
    try {
      const r = await storiesApi().listVehicleDrafts(ws);
      if (live.current) take(r.items);
    } catch (e) {
      // A failed first read shows no drafts (not a stall); the poll keeps trying.
      if (live.current) {
        setError(say(e, "We could not get your vehicle drafts."));
        setItems((all) => all ?? []);
      }
    }
  }, [ws, take]);

  useEffect(() => {
    setItems(null);
    seen.current = new Map();
    void reload();
  }, [reload]);

  usePoll(reload, true, pollEvery(items ?? []));

  /** Delete (the card is gone at once; a failure brings it back). */
  const remove = useCallback(
    async (d: VehicleDraft) => {
      gone.current.add(d.draftId);
      setItems((all) => (all ? all.filter((x) => x.draftId !== d.draftId) : all));
      try {
        await storiesApi().deleteVehicleDraft(ws, d.draftId);
      } catch (e) {
        gone.current.delete(d.draftId);
        toast.error(say(e, "That draft could not be deleted. Try again."));
        void reload();
      }
    },
    [ws, toast, reload],
  );

  /** Try again / Design it again: the stored design runs once more. A 409 ("still designing") is just read again. */
  const again = useCallback(
    async (d: VehicleDraft) => {
      try {
        const next = await storiesApi().redesignVehicleDraft(ws, d.draftId, retryAsMore(d) ? { more: true } : {});
        stopped.current.delete(next.draftId);
        if (live.current) setItems((all) => (all ? all.map((x) => (x.draftId === next.draftId ? next : x)) : all));
        seen.current.set(next.draftId, next.status);
      } catch (e) {
        toast.error(say(e, "The helper is busy. Try again in a minute."));
        void reload();
      }
    },
    [ws, toast, reload],
  );

  /** Cancel (§66): the card says Stopped at once; a failure says so and reads the list again. */
  const cancel = useCallback(
    async (d: VehicleDraft) => {
      const off: VehicleDraft = { ...d, status: "failed", stage: null, message: "Stopped. Tap Try again." };
      stopped.current.set(d.draftId, off);
      seen.current.set(d.draftId, "failed");
      setItems((all) => (all ? all.map((x) => (x.draftId === d.draftId ? off : x)) : all));
      try {
        const next = await storiesApi().cancelVehicleDraft(ws, d.draftId);
        if (next.status === "designing") stopped.current.delete(next.draftId);
        else stopped.current.set(next.draftId, next);
        seen.current.set(next.draftId, next.status);
        if (live.current) setItems((all) => (all ? all.map((x) => (x.draftId === next.draftId ? next : x)) : all));
      } catch (e) {
        stopped.current.delete(d.draftId);
        toast.error(say(e, "That design could not be stopped. Try again."));
        void reload();
      }
    },
    [ws, toast, reload],
  );

  return { items: items ?? [], loaded: items !== null, error, reload, remove, again, cancel, fresh, announce };
}

/** The draft as a task, so the one TaskLine wording ("Designing your character with <model> · <effort>… N s") serves it. */
export function draftRun(d: VehicleDraft, seconds: number): ReturnType<typeof useAiTask> {
  const phase = d.status === "designing" ? "working" : d.status === "ready" ? "done" : "failed";
  const task: AiTask = {
    taskId: d.taskId,
    kind: "character_design",
    status: d.status === "designing" ? "running" : d.status === "ready" ? "done" : "failed",
    model: d.model,
    effort: (d.effort as AiTask["effort"]) ?? null,
    effortApplied: d.effort ? true : null,
    result: null,
    createdAt: d.startedAt,
    updatedAt: d.updatedAt,
  };
  return { task, phase, problem: d.message, seconds, start: async () => {}, retry: () => {}, reset: () => {} };
}

/** The model line of a card ("Claude Opus 5.5 · High effort"), or the plain wait while the helper is not named yet. */
export function cardLine(info: AiInfo, d: VehicleDraft): string {
  return d.model ? modelLine(info, d.model, (d.effort as AiTask["effort"]) ?? null, d.effort ? true : null) : "your usual model and effort";
}

/** A sheet before a finished draft goes: its cartoon vehicles go with it. */
export function ConfirmDelete({ draft, onKeep, onDelete }: { draft: VehicleDraft; onKeep: () => void; onDelete: () => void }) {
  return (
    <StSheet
      title="Delete this draft?"
      onClose={onKeep}
      actions={
        <>
          <button type="button" className="st-btn" onClick={onKeep}>
            Keep it
          </button>
          <button type="button" className="st-btn st-btn--main" onClick={onDelete}>
            Delete
          </button>
        </>
      }
    >
      <p>
        {draftTitle(draft)} has {draft.options.length} {draftKind(draft) === "person" ? (draft.options.length === 1 ? "character" : "characters") : `cartoon ${draft.options.length === 1 ? "vehicle" : "vehicles"}`} to pick from. They go.
      </p>
    </StSheet>
  );
}

/** One draft on the Vehicles list: the kind, the first photos, one word of status and what goes with it. */
export function VehicleDraftCard({
  draft,
  i = 0,
  arriving = false,
  info,
  celebrateNow,
  onTryAgain,
  onDelete,
}: {
  draft: VehicleDraft;
  /** its place on the list, and whether the list is arriving (it then lifts in at that place: arrive.ts) */
  i?: number;
  arriving?: boolean;
  info: AiInfo;
  /** it turned ready while the owner was watching: a small celebration, once */
  celebrateNow: boolean;
  onTryAgain: () => void;
  onDelete: () => void;
}) {
  const box = useRef<HTMLLIElement>(null);
  const done = useRef(false);
  const designing = draft.status === "designing";
  const now = useNow(designing);
  const seconds = secondsSince(draft.startedAt, now);
  useEffect(() => {
    if (!celebrateNow || done.current) return;
    done.current = true;
    celebrate(box.current, 70);
  }, [celebrateNow]);
  const href = storiesHref({ name: "car_draft", draftId: draft.draftId });
  const photos = useMemo(() => draft.photos.slice(0, 3), [draft.photos]);
  const lift = arrive(i, arriving);
  return (
    <li ref={box} className={cx("st-glass st-lens st-vdc", `st-vdc--${draft.status}`, lift.className)} style={lift.style} data-status={draft.status}>
      <A href={href} className="st-vdc__main" aria-label={`${draftTitle(draft)}. ${STATUS_WORD[draft.status]}.`}>
        <span className="st-vdc__photos" aria-hidden="true">
          {photos.length ? photos.map((p) => <img key={p.assetId} src={p.url} alt="" width={56} height={56} />) : <span className="st-vdc__blank" />}
        </span>
        <span className="st-vdc__body">
          <span className="st-vdc__name">{draftTitle(draft)}</span>
          <span className="st-vdc__tags">
            <Tag tone="coral">{kindWord(draft.vehicle)}</Tag>
            <Tag tone={draft.status === "ready" ? "mint" : draft.status === "failed" ? "sun" : "sky"}>{STATUS_WORD[draft.status]}</Tag>
          </span>
          {designing ? (
            <span className="st-vdc__wait">
              <ProgressBar value={easedProgress(seconds)} label="Designing your vehicle" />
              <span className="st-vdc__line">
                <span className="st-s-ai-secs" style={{ minWidth: `calc(${String(seconds).length}ch + 0.75em)` }}>
                  {seconds} s
                </span>{" "}
                · {cardLine(info, draft)}
              </span>
            </span>
          ) : draft.status === "ready" ? (
            <span className="st-vdc__line">Pick one.</span>
          ) : (
            <span className="st-vdc__line st-vdc__line--bad">{draft.message || "The helper stopped."}</span>
          )}
        </span>
      </A>
      <span className="st-vdc__actions">
        {draft.status === "failed" ? (
          <button type="button" className="st-btn st-btn--main" onClick={onTryAgain}>
            Try again
          </button>
        ) : null}
        <button type="button" className="st-btn" aria-label={`Delete ${draftTitle(draft)}`} onClick={onDelete}>
          Delete
        </button>
      </span>
    </li>
  );
}

/**
 * Where a job's card goes (§66): a new design to its own draft page (persons too); a redesign to its character's own
 * page with `?draft=` (a vehicle's page for a vehicle).
 */
export function jobHref(d: Pick<VehicleDraft, "draftId" | "kind" | "characterId">): string {
  if (d.characterId) return storiesHref(draftKind(d) === "car" ? { name: "car", characterId: d.characterId, draft: d.draftId } : { name: "character", characterId: d.characterId, draft: d.draftId });
  return storiesHref({ name: "car_draft", draftId: d.draftId });
}

/** The last bar each run showed (per draft and run), so a card shown again never starts lower. */
const shownBar = new Map<string, number>();

/**
 * One design job (§66) on Characters (and wherever a job is shown): its photos (else a person or vehicle mark), its
 * name, one kind tag and one status word. Designing: the stage word, the eased bar, the seconds and Cancel. Ready: a
 * small celebration once (when it turned ready while watched), and the card opens it (Open). Stopped: the plain
 * sentence, Try again and Delete.
 */
export function DesignJobCard({
  draft,
  i = 0,
  arriving = false,
  info,
  celebrateNow,
  onTryAgain,
  onDelete,
  onCancel,
}: {
  draft: VehicleDraft;
  /** its place on the list, and whether the list is arriving (it then lifts in at that place: arrive.ts) */
  i?: number;
  arriving?: boolean;
  info: AiInfo;
  /** it turned ready while the owner was watching: a small celebration, once */
  celebrateNow: boolean;
  onTryAgain: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLLIElement>(null);
  const done = useRef(false);
  const designing = draft.status === "designing";
  const now = useNow(designing);
  const seconds = secondsSince(draft.startedAt, now);
  useEffect(() => {
    if (!celebrateNow || done.current) return;
    done.current = true;
    celebrate(box.current, 70);
  }, [celebrateNow]);
  const kind = draftKind(draft);
  const title = draftTitle(draft);
  const word = jobWord(draft);
  const href = jobHref(draft);
  const photos = useMemo(() => draft.photos.slice(0, 3), [draft.photos]);
  const lift = arrive(i, arriving);
  // The bar never goes back within a run (a stage read a moment late, a clock nudged): it keeps the most it showed.
  const runKey = `${draft.draftId}:${draft.taskId}`;
  let bar = 0;
  if (designing) {
    bar = Math.max(stagedProgress(draft.stage, seconds), shownBar.get(runKey) ?? 0);
    shownBar.set(runKey, bar);
  }
  const helper = draft.model ? ` with ${cardLine(info, draft)}` : "";
  return (
    <li ref={box} className={cx("st-glass st-lens st-djc", `st-djc--${draft.status}`, lift.className)} style={lift.style} data-status={draft.status} data-kind={kind} data-stage={designing ? (stageOf(draft.stage) ?? "") : undefined}>
      <A href={href} className="st-djc__main" aria-label={`${title}. ${word}.`}>
        <span className="st-djc__photos" aria-hidden="true">
          {photos.length ? (
            photos.map((p) => <img key={p.assetId} src={p.url} alt="" width={56} height={56} />)
          ) : (
            <span className="st-djc__mark">
              <StIcon name={kind === "person" ? "user" : "car"} size={26} />
            </span>
          )}
        </span>
        <span className="st-djc__body">
          <span className="st-djc__name">{title}</span>
          <span className="st-djc__tags">
            <Tag tone="coral">{kind === "person" ? "Person" : kindWord(draft.vehicle)}</Tag>
            <Tag tone={draft.status === "ready" ? "mint" : draft.status === "failed" ? "sun" : "sky"}>{word}</Tag>
          </span>
          {designing ? (
            <span className="st-djc__wait">
              <ProgressBar value={bar} label={`Designing ${title}${helper}`} />
              <span className="st-djc__line">
                <span className="st-s-ai-secs" style={{ minWidth: `calc(${String(seconds).length}ch + 0.75em)` }}>
                  {seconds} s
                </span>
              </span>
            </span>
          ) : draft.status === "failed" ? (
            <span className="st-djc__line st-djc__line--bad">{draft.message || "The helper stopped."}</span>
          ) : null}
        </span>
      </A>
      <span className="st-djc__actions">
        {designing ? (
          <button type="button" className="st-btn" aria-label={`Cancel ${title}`} onClick={onCancel}>
            Cancel
          </button>
        ) : draft.status === "ready" ? (
          <>
            <A href={href} className="st-btn st-btn--main" aria-label={`Open ${title}`}>
              Open
            </A>
            <button type="button" className="st-btn" aria-label={`Delete ${title}`} onClick={onDelete}>
              Delete
            </button>
          </>
        ) : (
          <>
            <button type="button" className="st-btn st-btn--main" onClick={onTryAgain}>
              Try again
            </button>
            <button type="button" className="st-btn" aria-label={`Delete ${title}`} onClick={onDelete}>
              Delete
            </button>
          </>
        )}
      </span>
    </li>
  );
}

// ---- the photos a new vehicle keeps -------------------------------------------------------------------------------

const kept = new Map<string, Photo[]>();

/** The photos a draft was made from (their files stay in this tab so Save can keep them with the vehicle). */
export function rememberPhotos(draftId: string, photos: Photo[]): void {
  kept.set(draftId, photos.filter((p) => p.state === "ready" && p.file.size > 0));
}

export function recallPhotos(draftId: string): Photo[] {
  return kept.get(draftId) ?? [];
}

export function forgetPhotos(draftId: string): void {
  kept.delete(draftId);
  words.delete(draftId);
}

/** What the owner typed in the editor before Design it (§45.53): it stays with the draft's vehicles in this tab. */
export interface OwnerWords {
  description: string;
  personality: string;
  traits: string[];
}

const words = new Map<string, OwnerWords>();

export function rememberWords(draftId: string, w: OwnerWords): void {
  const traits = w.traits.map((t) => t.trim()).filter(Boolean);
  if (w.description.trim() || w.personality.trim() || traits.length) words.set(draftId, { description: w.description.trim(), personality: w.personality.trim(), traits });
}

/** A vehicle with the owner's own words on it: what he typed wins over the helper's, and what he left empty does not. */
export function withOwnerWords<T extends OwnerWords>(draftId: string, c: T): T {
  const w = words.get(draftId);
  if (!w) return c;
  return { ...c, ...(w.description ? { description: w.description } : {}), ...(w.personality ? { personality: w.personality } : {}), ...(w.traits.length ? { traits: w.traits } : {}) };
}

/**
 * The photos to keep with a saved vehicle: the files this tab still holds, else each draft photo read again from its
 * address (best effort: one that cannot be read is left out, and Save says how many did not stay).
 */
export async function photosToKeep(draft: VehicleDraft): Promise<{ photos: Photo[]; missed: number }> {
  const held = recallPhotos(draft.draftId);
  if (held.length) return { photos: held, missed: Math.max(0, draft.photos.length - held.length) };
  const photos: Photo[] = [];
  let missed = 0;
  for (const p of draft.photos) {
    try {
      const blob = await (await fetch(p.url)).blob();
      const type = blob.type || "image/jpeg";
      photos.push({ key: `kept-${p.assetId}`, assetId: p.assetId, url: p.url, state: "ready", file: new File([blob], `photo-${photos.length + 1}.${type.split("/")[1] ?? "jpg"}`, { type }), ...(p.side === "inside" ? { side: "inside" as const } : {}) });
    } catch {
      missed += 1;
    }
  }
  return { photos, missed };
}
