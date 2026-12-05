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
//
// §67: a job says a real percent (jobPercent): the agent's own milestones (`progress`), eased only within the current
// band (never up to the next real one), 100 only when ready, kept from going back per run in memory and localStorage
// (keptPercent, useJobPercent). A new vehicle from photos only is saved by the server itself (`savedCharacterId`): its
// card opens the vehicle. A finished job celebrates once per draft, even when seen later (seenReady, markSeenReady).
import "../styles/sd-vdrafts.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { A } from "../../components/ui.tsx";
import { StIcon } from "../ui.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { usePoll } from "../../lib/hooks.ts";
import { storiesApi } from "../api/client.ts";
import { isCar, VEHICLE_OF, type AiTask, type DesignStage, type VehicleDraft } from "../api/types.ts";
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

/**
 * A job card's kind tag: "Person", else the vehicle's kind. §67: a vehicle from photos only sends no kind (the helper
 * reads it from the photos), so the stored "car" is only a default: once there is a design its own family names it
 * ("Motorbike"), and before that it says "Vehicle".
 */
export function jobKindWord(d: Pick<VehicleDraft, "kind" | "vehicle" | "options" | "autoSave">): string {
  if (draftKind(d) === "person") return "Person";
  const first = d.options.find(isCar);
  if (first) return kindWord(VEHICLE_OF[first.car.body] ?? d.vehicle);
  return d.autoSave ? "Vehicle" : kindWord(d.vehicle);
}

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

// ---- §67: the real percent ----------------------------------------------------------------------------------------

/** 0..1, flat at both ends (smootherstep): slow in, slow out. */
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** Seconds (with their fraction) since an ISO time, never negative; 0 when it is not a time. */
const secsFrom = (at: string | null | undefined, now: number): number => {
  const t = at ? Date.parse(at) : NaN;
  return Number.isNaN(t) ? 0 : Math.max(0, (now - t) / 1000);
};

/** The highest a job shows while the model is drawing and no answer has come (the answer is 85). */
export const DRAWING_TOP = 80;

/**
 * How long the model usually draws (the pace of 30 → 80): longer for Opus and for higher effort, so the bar does not
 * sit at the top for minutes.
 */
export function drawingSeconds(d: Pick<VehicleDraft, "model" | "effort">): number {
  const model = (d.model ?? "").toLowerCase();
  const effort = (d.effort ?? "").toLowerCase();
  const m = model.includes("opus") ? 1.6 : model.includes("haiku") ? 0.6 : 1;
  const e = effort === "max" ? 1.6 : effort === "high" ? 1.3 : effort === "low" ? 0.8 : 1;
  return Math.round(45 * m * e);
}

/** The number of a real progress (a whole 0..100), or null when the API sent none. */
const realProgress = (p: unknown): number | null => (typeof p === "number" && Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : null);

/** The agent's milestone once photo `i` of `n` is read (design.py `_Progress.photo`: 5 + 20*i//n). */
const photoMark = (i: number, n: number): number => 5 + Math.floor((20 * i) / Math.max(1, n));

/** How many of `n` photos are read at milestone `p`: the agent's own rule worked forward, so any n is exact. */
function photosRead(p: number, n: number): number {
  let read = 0;
  while (read < n && photoMark(read + 1, n) <= p) read += 1;
  return read;
}

/** A repair round's band (88 up to the repaired answer, 92): the model is asked again, so it eases like drawing. */
const REPAIR_FROM = 88;
const REPAIRED = 92;

/**
 * A design job's percent (§67), a whole number. Ready: 100. Stopped: 0 (keptPercent keeps where it stopped).
 * Designing with the agent's `progress` (its real milestone): eased on only within the current band, never up to the
 * next real one: waiting ≤ 2; the start (2) up to 4; looking from photo i of n towards (not to) the next photo; drawing
 * 30 → 80 over drawingSeconds, slow in and slow out (the answer is 85: never reached by time alone); a repair round
 * (88) eases towards, never to, its answer (92); the other checking steps hold their real number (the next one may be
 * a single step up). An older API without `progress`: the stage bar (stagedProgress), capped at 80 until the answer
 * (checking). It never sits at 99 waiting: without a real answer the most is 80.
 *
 * `seenAt` is when this milestone was first seen (keptPercent): within the looking and checking bands the agent writes
 * no new stage, so the stage's start (`stageAt`) would make each new milestone jump to the top of its ease at once.
 * Left out, the stage's start is used.
 */
export function jobPercent(
  d: Pick<VehicleDraft, "status" | "stage" | "progress" | "stageAt" | "startedAt" | "photos" | "model" | "effort">,
  now = Date.now(),
  seenAt?: number | null,
): number {
  if (d.status === "ready") return 100;
  if (d.status !== "designing") return 0;
  const st = stageOf(d.stage);
  const p = realProgress(d.progress);
  const since = secsFrom(d.stageAt ?? d.startedAt, now);
  /** how long this milestone has shown: from when it was first seen, else from the stage's start */
  const held = typeof seenAt === "number" && Number.isFinite(seenAt) ? Math.max(0, (now - seenAt) / 1000) : since;
  let v: number;
  if (p === null) {
    const bar = stagedProgress(d.stage, secondsSince(d.startedAt, now)) * 100;
    v = st === "checking" ? bar : Math.min(DRAWING_TOP, bar);
  } else if (st === "waiting") {
    v = Math.max(p, 2 * smooth(secsFrom(d.startedAt, now) / 10));
  } else if (p < 5) {
    v = p + (4 - p) * smooth(held / 6);
  } else if (p < 25) {
    const n = Math.max(1, d.photos.length);
    const next = Math.min(25, photoMark(photosRead(p, n) + 1, n));
    v = p + Math.max(0, next - 1 - p) * smooth(held / 4);
  } else if (p < 30) {
    v = p + (29 - p) * smooth(held / 4);
  } else if (p < 85) {
    v = Math.min(84, Math.max(p, 30 + (DRAWING_TOP - 30) * smooth(since / drawingSeconds(d))));
  } else if (p >= REPAIR_FROM && p < REPAIRED) {
    v = p + (REPAIRED - 1 - p) * smooth(held / drawingSeconds(d));
  } else {
    v = p;
  }
  if (st === "waiting") v = Math.min(2, v);
  return Math.max(0, Math.min(99, Math.floor(v)));
}

/** Where each run's highest percent is kept on this device (so a reload never shows less). */
export const PERCENT_KEY = "cf.stories.jobPercent";
/** The most runs kept there (the oldest go first). */
const PERCENT_KEEP = 40;
const heldPercent = new Map<string, number>();
/** When each run's current milestone was first seen on this screen (jobPercent's `seenAt`). */
const firstSeen = new Map<string, { p: number | null; at: number }>();

function storedPercents(): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PERCENT_KEY) ?? "null");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function storePercent(key: string, pct: number | null): void {
  try {
    const all = storedPercents();
    delete all[key];
    if (pct !== null) all[key] = pct;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - PERCENT_KEEP))) delete all[k];
    localStorage.setItem(PERCENT_KEY, JSON.stringify(all));
  } catch {
    // no storage (private mode): memory alone keeps it for this tab
  }
}

/** A run's key: the draft and its task (Try again makes a new task, so it starts over). */
export const runKey = (d: Pick<VehicleDraft, "draftId" | "taskId">): string => `${d.draftId}:${d.taskId}`;

/**
 * The percent to show (§67): jobPercent, but never less than this run already showed (kept per draftId:taskId in
 * memory and localStorage, so a reload, a late stage read or a second device's clock never take it back). Ready: 100
 * (the run is forgotten). Stopped: where it stopped.
 */
export function keptPercent(d: Pick<VehicleDraft, "draftId" | "taskId" | "status" | "stage" | "progress" | "stageAt" | "startedAt" | "photos" | "model" | "effort">, now = Date.now()): number {
  const key = runKey(d);
  if (d.status === "ready") {
    firstSeen.delete(key);
    if (heldPercent.delete(key)) storePercent(key, null);
    return 100;
  }
  const held = heldPercent.get(key) ?? (Number(storedPercents()[key]) || 0);
  if (d.status !== "designing") return Math.min(99, held);
  const real = realProgress(d.progress);
  const seen = firstSeen.get(key);
  if (!seen || seen.p !== real) firstSeen.set(key, { p: real, at: now });
  const pct = Math.max(held, jobPercent(d, now, firstSeen.get(key)!.at));
  if (pct !== heldPercent.get(key)) {
    heldPercent.set(key, pct);
    storePercent(key, pct);
  }
  return pct;
}

/** Test hook: forget the percents held in memory (as a reload does; localStorage stays). */
export function forgetPercents(): void {
  heldPercent.clear();
  firstSeen.clear();
}

/** A job's kept percent, ticking once a second while it designs. */
export function useJobPercent(d: VehicleDraft): number {
  const now = useNow(d.status === "designing");
  return keptPercent(d, now);
}

/** Which photo the agent is looking at now (its place in `photos`), only while it really is (stage looking); else null. */
export function lookingAt(d: Pick<VehicleDraft, "status" | "stage" | "progress" | "photos">): number | null {
  const p = realProgress(d.progress);
  if (d.status !== "designing" || stageOf(d.stage) !== "looking" || p === null || !d.photos.length) return null;
  const n = d.photos.length;
  return Math.min(n - 1, photosRead(p, n));
}

/**
 * The one plain line of a running job's step (§67): "Waiting for the helper", "Looking at your photos (2 of 4)",
 * "Drawing your car" ("your character" for a person), "Checking the details". Not designing: null.
 */
export function jobStep(d: Pick<VehicleDraft, "status" | "stage" | "progress" | "photos" | "kind">): string | null {
  if (d.status !== "designing") return null;
  const st = stageOf(d.stage);
  if (st === "waiting") return "Waiting for the helper";
  if (st === "looking") {
    const at = lookingAt(d);
    return at === null ? "Looking at your photos" : `Looking at your photos (${at + 1} of ${d.photos.length})`;
  }
  if (st === "checking") return "Checking the details";
  return draftKind(d) === "person" ? "Drawing your character" : "Drawing your car";
}

/** Where the drafts already celebrated as ready are kept on this device (§67: a celebration once, even seen later). */
export const SEEN_READY_KEY = "cf.stories.seenReady";
const SEEN_KEEP = 60;

function seenList(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SEEN_READY_KEY) ?? "null");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Whether this draft's Ready was already celebrated on this device. */
export const seenReady = (draftId: string): boolean => seenList().includes(draftId);

/** Marks this draft's Ready as celebrated (the next look does not celebrate again). */
export function markSeenReady(draftId: string): void {
  try {
    const list = [...seenList().filter((x) => x !== draftId), draftId].slice(-SEEN_KEEP);
    localStorage.setItem(SEEN_READY_KEY, JSON.stringify(list));
  } catch {
    // no storage: it may celebrate once more after a reload
  }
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

  /** §67: the vehicles the jobs saved by themselves (null until the first read), so a cast list can reload on a new one */
  const saved = useMemo(() => (items === null ? null : [...new Set(items.map((d) => d.savedCharacterId).filter(Boolean))].sort().join(" ")), [items]);

  return { items: items ?? [], loaded: items !== null, error, reload, remove, again, cancel, fresh, announce, saved };
}

/**
 * §67: reloads a cast list when a job has newly saved itself as a vehicle (the server makes the vehicle when the job
 * settles), so its card shows while the owner watches. The first read of the jobs only sets the start.
 */
export function useCastReload(saved: string | null, reload: () => Promise<unknown>): void {
  const last = useRef<string | null>(null);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    if (saved === null) return;
    const was = last.current;
    last.current = saved;
    if (was === null) return;
    const before = new Set(was.split(" "));
    if (saved.split(" ").some((id) => id && !before.has(id))) void reloadRef.current();
  }, [saved]);
}

/** A vehicle's name made unique against the cast's names, as the API does (case and spaces ignored: "Bolt", "Bolt 2"),
 * within the name limit; an empty name is "Vehicle". Keep it uses it, so an old named job or a later clash still saves. */
export const CHARACTER_NAME_MAX = 30;
export function uniqueName(name: string, taken: readonly string[]): string {
  const base = (name.split(/\s+/).filter(Boolean).join(" ").slice(0, CHARACTER_NAME_MAX).trimEnd()) || "Vehicle";
  const used = new Set(taken.map((t) => t.toLowerCase().split(/\s+/).filter(Boolean).join(" ")));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const tail = ` ${n}`;
    const candidate = base.slice(0, CHARACTER_NAME_MAX - tail.length).trimEnd() + tail;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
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
            <Tag tone="coral">{jobKindWord(draft)}</Tag>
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
 * page with `?draft=` (a vehicle's page for a vehicle); a job saved as a vehicle by itself (§67) to that vehicle, but
 * only once it is ready with nothing else to pick (while Make more runs, or with its extra options, the job's own page:
 * that is the only place to pick one of them).
 */
export function jobHref(d: Pick<VehicleDraft, "draftId"> & Partial<Pick<VehicleDraft, "kind" | "characterId" | "savedCharacterId" | "status" | "options">>): string {
  // §67: a job the server saved as a vehicle opens that vehicle
  if (d.savedCharacterId && d.status === "ready" && (d.options?.length ?? 0) <= 1) return storiesHref({ name: "car", characterId: d.savedCharacterId });
  if (d.characterId) return storiesHref(draftKind(d) === "car" ? { name: "car", characterId: d.characterId, draft: d.draftId } : { name: "character", characterId: d.characterId, draft: d.draftId });
  return storiesHref({ name: "car_draft", draftId: d.draftId });
}

/**
 * One design job (§66) on Characters (and wherever a job is shown): its photos (else a person or vehicle mark), its
 * name, one kind tag and one status word. Designing: the stage word with its percent (§67), the eased bar, the seconds
 * and Cancel. Ready: a small celebration once (when it turned ready while watched), and the card opens it (Open; a
 * vehicle the server saved by itself opens that vehicle). Stopped: the plain sentence, Try again and Delete.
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
  // §67: a job the server saved as a vehicle carries the vehicle's name, not "New vehicle".
  const title = draft.savedCharacterId && draft.status === "ready" && draft.options.length === 1 ? draft.options[0]?.name.trim() || draftTitle(draft) : draftTitle(draft);
  const word = jobWord(draft);
  const href = jobHref(draft);
  const photos = useMemo(() => draft.photos.slice(0, 3), [draft.photos]);
  const lift = arrive(i, arriving);
  // §67: the percent never goes back within a run (kept per run, a reload too); the bar is the same number.
  const pct = keptPercent(draft, now);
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
            <Tag tone="coral">{jobKindWord(draft)}</Tag>
            <Tag tone={draft.status === "ready" ? "mint" : draft.status === "failed" ? "sun" : "sky"}>{word}</Tag>
            {designing ? <span className="st-djc__pct">{pct}%</span> : null}
          </span>
          {designing ? (
            <span className="st-djc__wait">
              <ProgressBar value={pct / 100} label={`Designing ${title}${helper}`} />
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
