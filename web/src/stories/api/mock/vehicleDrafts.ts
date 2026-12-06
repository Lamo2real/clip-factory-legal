// Clips Funded mock: the vehicle drafts part. A vehicle draft (VDESIGN#) is one "Design with AI" run (§66: a design
// job: a new person, a new vehicle, or a redesign of a saved character), kept on the server so the owner can leave the
// screen and come back: it owns the design task (the character_design task of the characters part) and mirrors its
// state, with its stage while it runs (waiting, looking, drawing, checking). The practice run really waits: 8 to 12
// seconds (knob `vehicleSeconds` sets it), through queued and running to done; knob `vehicleFail` (true, or the
// sentence), or words with "fail please" in them, make the run fail. Cancel stops a run; Delete ends its task too. Rules, as the API's: one design per draft at a time (a second press is a 409 and never a second task),
// at most 3 designing at once, at most 20 drafts, at most 4 options, a designing draft is settled whenever it is read
// (a task that has gone missing, or has run for over 15 minutes, is failed with a plain sentence). Nothing is saved as
// a vehicle until the owner taps Save (createCharacter, then the page deletes the draft), except (§67) a new vehicle
// made from photos only (count 1, no words: `autoSave`), which is saved by itself once, as the API does at settle:
// one character from option 1, its name made unique, the job's photos as its references (`savedCharacterId`; a save
// that fails leaves `saveProblem`, and knob `vehicleSaveFail` makes it fail). §67's percent: the run says `progress`
// with the agent's own milestones (start 2, each photo read 5..25, the model asked 30, the answer 85 and checking,
// each option checked up to 97), taken from the run's own timing, and `stageAt`. A photo sent with "fail please" (or
// "fail-please") in its file name makes the run fail too. §68: a vehicle run's picture answer (result.picture) is kept
// as the draft's `picture` once (a Make more never replaces it) and shown as `photoPicture`; the auto-save hands it on.
import { isCar, type CarInput, type CharacterInput, type DesignBody, type DesignStage, type StoriesApi, type VehicleDraft, type VehicleType } from "../types.ts";
import { VEHICLE_OF } from "../../engine/types.ts";
import { designPhotoName, designTask, draftPhotoPicture, picture, saveDesigned, type DesignPicture } from "./characters.ts";
import { settleTasks } from "./ideas.ts";
import { delay, type MockStore, type StoredVehicleDraft } from "./store.ts";
import { clone, fail, guardWs, iso, mockId } from "./stories.ts";

export const KEYS = ["listVehicleDrafts", "getVehicleDraft", "createVehicleDraft", "redesignVehicleDraft", "deleteVehicleDraft", "cancelVehicleDraft"] as const;

export const MAX_VEHICLE_DRAFTS = 20;
export const MAX_DESIGNING = 3;
export const MAX_OPTIONS = 4;
/** A run that is still queued or running after this long is given up on. */
export const GIVE_UP_MS = 15 * 60_000;

export const STILL = "It is still designing. Wait for it.";
export const TOO_MANY_RUNNING = "3 designs are running. Wait for one to finish.";
export const SAVED_ALREADY = "It is saved already. Tap Make more for others.";
export const FULL = "You have 20 designs. Delete one first.";
export const GONE = "That draft is gone.";
export const PLENTY = "That's plenty. Pick one.";
export const CANCELLED = "Stopped. Tap Try again.";
export const CHARACTER_GONE = "That character is gone.";
const STOPPED = "The helper stopped. Tap Try again.";
/** Words (or a photo's file name) with this in them make the practice run fail (for screenshots of a stopped job). */
const FAIL_WORDS = /fail[\s_-]please/i;
/** §67: what a vehicle that could not be saved by itself says (the page then offers Keep it). */
export const SAVE_PROBLEM = "It could not be saved by itself. Tap Keep it.";
const NAME_MAX = 60;

const CREATE_KEYS = new Set(["design", "name"]);
const REDESIGN_KEYS = new Set(["more", "override"]);

/** How long a practice run takes: the knob, else 8 to 12 seconds (a little different each time). */
export function runSeconds(store: MockStore): number {
  // vehicleSeconds, else the other practice tasks' knob (taskSeconds), so the browser tests that speed those up speed this up.
  for (const k of [store.knobs.vehicleSeconds, store.knobs.taskSeconds]) {
    const n = Number(k);
    if (k !== undefined && k !== null && Number.isFinite(n) && n > 0) return n;
  }
  return 8 + ((store.vehicleDrafts.length * 7 + store.tasks.length * 3) % 5);
}

/** A practice run: when it started, how long it runs, how many photos it reads and how many options it checks. */
interface Run {
  at: number;
  ms: number;
  photos: number;
  options: number;
}

/** When each practice task started and how long it runs (the stage and percent are worked out from them), per store. */
const runs = new WeakMap<MockStore, Map<string, Run>>();

function runsOf(store: MockStore): Map<string, Run> {
  let r = runs.get(store);
  if (!r) {
    r = new Map();
    runs.set(store, r);
  }
  return r;
}

/** Where each stage begins in a practice run (a share of its time); looking only with photos. */
const LOOK_AT = 0.1;
const DRAW_AT = 0.3;
const CHECK_AT = 0.85;

/** What a designing draft's run is doing now (§66) and how far it really is (§67), as the API says it. */
export interface RunState {
  stage: DesignStage;
  /** the agent's last milestone, 0..97 (null while its task is queued or lost) */
  progress: number | null;
  /** when the current stage began (ISO), null when not known */
  stageAt: string | null;
}

/**
 * A designing draft's run now, from its own timing, with the agent's milestones (stories/agent tasks/design.py):
 * "waiting" while its task is queued (or the first tenth of the run: progress 2 once it runs), then "looking" at the
 * photos (only with photos: 5, then 5 + 20·i/n as photo i of n is read), "drawing" (30: the model is asked), and
 * "checking" once the answer came (85, then each option checked up to 97, as a first answer that passes: the mock never
 * plays a repair round, whose 88 and 92 only the agent writes). A task the store has lost is "waiting" with no progress
 * (the next read settles it). The numbers only ever go up within a run.
 */
export function runState(store: MockStore, d: StoredVehicleDraft, now = Date.now()): RunState {
  const task = store.tasks.find((t) => t.taskId === d.taskId);
  const run = runsOf(store).get(d.taskId);
  if (!task || task.status === "queued" || !run) return { stage: "waiting", progress: null, stageAt: null };
  const f = Math.max(0, (now - run.at) / run.ms);
  const at = (share: number) => iso(run.at + share * run.ms);
  if (f < LOOK_AT) return { stage: "waiting", progress: 2, stageAt: null };
  if (run.photos > 0 && f < DRAW_AT) {
    const read = Math.min(run.photos - 1, Math.floor(((f - LOOK_AT) / (DRAW_AT - LOOK_AT)) * run.photos));
    return { stage: "looking", progress: Math.floor(5 + (20 * read) / run.photos), stageAt: at(LOOK_AT) };
  }
  if (f < CHECK_AT) return { stage: "drawing", progress: 30, stageAt: at(run.photos > 0 ? DRAW_AT : LOOK_AT) };
  // The answer (85), each option checked below the repair mark (85 + 2·i/n: a first answer may still go back), then
  // 97 once the answer is taken (the agent's _Progress.option and _checking).
  const steps = run.options + 1;
  const step = Math.min(steps - 1, Math.floor(((f - CHECK_AT) / (1 - CHECK_AT)) * steps));
  const progress = step === 0 ? 85 : step === run.options ? 97 : 85 + Math.floor((2 * step) / run.options);
  return { stage: "checking", progress, stageAt: at(CHECK_AT) };
}

/** What a designing draft's run is doing now (runState's stage). */
export function stageOf(store: MockStore, d: StoredVehicleDraft, now = Date.now()): DesignStage {
  return runState(store, d, now).stage;
}

/** Ends a designing draft's practice task (Cancel, Delete): it is failed and never finishes. */
function endTask(store: MockStore, taskId: string, why: string, now = Date.now()): void {
  const task = store.tasks.find((t) => t.taskId === taskId);
  if (!task || task.status === "done" || task.status === "failed") return;
  task.status = "failed";
  task.error = why;
  task.updatedAt = iso(now);
}

/** Starts a draft's practice task (its run is remembered for the stage). */
async function startRun(store: MockStore, ws: string, design: DesignBody) {
  const seconds = runSeconds(store);
  const knob = nextFailure(store);
  const refs = [...new Set([...(design.referenceAssetId ? [design.referenceAssetId] : []), ...(design.referenceAssetIds ?? [])])];
  const failWords = FAIL_WORDS.test(design.description ?? "") || refs.some((a) => FAIL_WORDS.test(designPhotoName(store, a) ?? ""));
  const fails = knob ?? (failWords ? STOPPED : undefined);
  const task = await designTask(store, ws, design, { seconds, fail: fails });
  const options = Math.max(1, Math.min(MAX_OPTIONS, design.count ?? (design.kind === "person" ? 1 : 3)));
  runsOf(store).set(task.taskId, { at: Date.now(), ms: seconds * 1000, photos: refs.length, options });
  return task;
}

/** The knob's failure for the next run (used once), or undefined. */
function nextFailure(store: MockStore): string | undefined {
  const k = store.knobs.vehicleFail;
  if (!k) return undefined;
  store.knobs.vehicleFail = null;
  return typeof k === "string" ? k : STOPPED;
}

function find(store: MockStore, ws: string, draftId: string): StoredVehicleDraft {
  const d = store.vehicleDrafts.find((x) => x.draftId === draftId && x.workspaceId === ws);
  if (!d) fail(404, "not_found", GONE);
  return d;
}

/** The draft's kind (an older item has none: a car). */
const kindOf = (d: Pick<StoredVehicleDraft, "kind">): "person" | "car" => (d.kind === "person" ? "person" : "car");

/** What a finished design task made of the draft's kind (result.characters, else result.character), as the API's options_of. */
function optionsOf(result: Record<string, unknown> | null, kind: "person" | "car"): CharacterInput[] {
  const list = Array.isArray(result?.characters) && result.characters.length ? (result.characters as unknown[]) : [result?.character];
  const all = list.filter((c): c is CharacterInput => !!c && typeof c === "object");
  return kind === "car" ? all.filter(isCar) : all.filter((c) => !isCar(c));
}

/** Settles one designing draft from its task (idempotent: only a draft still waiting on that task changes). */
export function settleDraft(store: MockStore, d: StoredVehicleDraft, now = Date.now()): void {
  if (d.status !== "designing" || d.starting) return;
  settleTasks(store, now);
  const taskId = d.taskId;
  const task = store.tasks.find((t) => t.taskId === taskId);
  const end = (patch: Partial<StoredVehicleDraft>) => {
    if (d.status !== "designing" || d.taskId !== taskId) return;
    Object.assign(d, patch, { finishedAt: iso(now), updatedAt: iso(now), version: d.version + 1 });
  };
  if (!task) return end({ status: "failed", message: "The helper stopped. Tap Try again." });
  if (task.status === "done") {
    const kind = kindOf(d);
    // The name typed before Design it stamps a new one's options (never a redesign's: it keeps its own name).
    const made = optionsOf(task.result, kind).map((c) => (d.name && !d.characterId ? { ...c, name: d.name } : c));
    if (!made.length) return end({ status: "failed", message: kind === "car" ? "None came back. Tap Try again." : "The helper made no character. Tap Try again." });
    const more = d.more;
    // §68: the design's picture, only when the draft has none yet (a Make more never replaces it)
    const pic = kind === "car" && !d.picture ? pictureOf(task.result) : null;
    end({ status: "ready", options: more ? [...d.options, ...made].slice(0, MAX_OPTIONS) : made.slice(0, MAX_OPTIONS), model: task.model, effort: task.effort, ...(pic ? { picture: pic } : {}) });
    // §67: a photos-only new vehicle is saved by itself, once (Make more's options are kept by hand).
    if (!more && d.taskId === taskId) autoSave(store, d);
    return;
  }
  if (task.status === "failed") return end({ status: "failed", message: task.error || STOPPED, model: task.model, effort: task.effort });
  if (now - Date.parse(d.startedAt) > GIVE_UP_MS) end({ status: "failed", message: "That took too long. Tap Try again." });
}

/** A finished design's picture answer (result.picture: {best, boxes}), or null when it has none or it is malformed. */
function pictureOf(result: Record<string, unknown> | null): DesignPicture | null {
  const p = result?.picture as Partial<DesignPicture> | undefined;
  if (!p || typeof p !== "object" || !p.boxes || typeof p.boxes !== "object") return null;
  return { best: typeof p.best === "string" ? p.best : null, boxes: clone(p.boxes) };
}

/** Whether a new draft is saved by itself when ready (§67): a new vehicle, one option, no words. */
export const savesItself = (design: DesignBody, kind: "person" | "car", characterId?: string | null): boolean =>
  kind === "car" && !characterId && design.count === 1 && !(design.description ?? "").trim();

/**
 * Saves a ready photos-only vehicle by itself (§67), as the API does at settle: once (a draft that has one, or was
 * not made under the rule, is left alone); option 1 becomes the vehicle with the job's photos. A save that fails (the
 * knob `vehicleSaveFail`, or an option POST /characters would not take) leaves the draft ready with `saveProblem`.
 */
function autoSave(store: MockStore, d: StoredVehicleDraft): void {
  if (!d.autoSave || d.savedCharacterId || d.characterId || kindOf(d) !== "car" || d.status !== "ready" || !d.options[0]) return;
  const knob = store.knobs.vehicleSaveFail;
  if (knob) {
    store.knobs.vehicleSaveFail = null;
    Object.assign(d, { saveProblem: typeof knob === "string" ? knob : SAVE_PROBLEM, version: d.version + 1 });
    return;
  }
  try {
    const saved = saveDesigned(store, d.workspaceId, d.options[0], d.photos, d.picture ?? null);
    Object.assign(d, { savedCharacterId: saved.characterId, saveProblem: null, version: d.version + 1 });
  } catch (e) {
    Object.assign(d, { saveProblem: e instanceof Error && e.message ? e.message : SAVE_PROBLEM, version: d.version + 1 });
  }
}

function settleAll(store: MockStore, ws: string): void {
  for (const d of store.vehicleDrafts) if (d.workspaceId === ws) settleDraft(store, d);
}

function shown(store: MockStore, d: StoredVehicleDraft): VehicleDraft {
  const { design, more: _more, starting: _starting, stage: _stage, picture: _picture, ...rest } = d;
  void _more;
  void _starting;
  void _stage;
  void _picture;
  const run: RunState | null = d.status !== "designing" ? null : d.starting ? { stage: "waiting", progress: null, stageAt: null } : runState(store, d);
  return clone({
    ...rest,
    kind: kindOf(d),
    characterId: d.characterId ?? null,
    stage: run?.stage ?? null,
    // §67: the real percent only while designing, 100 when ready, else none
    progress: run ? run.progress : d.status === "ready" ? 100 : null,
    stageAt: run?.stageAt ?? null,
    autoSave: !!d.autoSave,
    savedCharacterId: d.savedCharacterId ?? null,
    saveProblem: d.saveProblem ?? null,
    // §68: the job's picture from its own photos (a vehicle with a stored picture only)
    photoPicture: draftPhotoPicture(kindOf(d), d.picture, d.photos),
    words: design.description?.trim() || null,
  });
}

function photosOf(design: DesignBody): VehicleDraft["photos"] {
  const ids = [...new Set([...(design.referenceAssetId ? [design.referenceAssetId] : []), ...(design.referenceAssetIds ?? [])])];
  const sides = design.referenceSides ?? [];
  return ids.map((assetId, i) => ({ assetId, url: picture("#26205a", "#ffc94a", "#ffd7b0"), side: sides[i] === "inside" ? ("inside" as const) : ("outside" as const) }));
}

/**
 * A job's design (§66): a new person, a new vehicle (kind left out = car), or a redesign of a saved character of this
 * workspace (characterId; its kind must match). The rest is checked by the same rules as the on-page design.
 */
function checkDesign(store: MockStore, ws: string, raw: unknown): { design: DesignBody; kind: "person" | "car"; saved: CharacterInput | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(400, "bad_request", "We could not read that design.");
  const d = raw as DesignBody & Record<string, unknown>;
  if (d.kind !== undefined && d.kind !== "car" && d.kind !== "person") fail(400, "bad_request", "Pick a person or a vehicle.");
  // Kind left out is a car, a redesign too (as the API's _ask): a person's redesign names its kind.
  const kind = d.kind === "person" ? "person" : "car";
  let saved: CharacterInput | null = null;
  if (d.characterId !== undefined) {
    if (typeof d.characterId !== "string" || !d.characterId) fail(400, "bad_request", "Something in that request was not right.");
    const c = store.characters.find((x) => x.workspaceId === ws && x.characterId === d.characterId);
    if (!c) fail(404, "not_found", CHARACTER_GONE);
    const savedKind = c.kind === "car" ? "car" : "person";
    if (kind !== savedKind) fail(400, "bad_request", `Keep the same kind: this character is a ${savedKind}.`);
    saved = c;
  }
  // The count is the body's (none: 3 for a car, 1 for a person, as the API's task_input).
  return { design: { ...d, kind }, kind, saved };
}

export function seed(_store: MockStore): void {}

export function api(store: MockStore): Pick<StoriesApi, (typeof KEYS)[number]> {
  return {
    async listVehicleDrafts(ws) {
      guardWs(store, ws);
      await delay(100);
      settleAll(store, ws);
      const items = store.vehicleDrafts.filter((d) => d.workspaceId === ws).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.draftId.localeCompare(a.draftId));
      return { items: items.map((d) => shown(store, d)) };
    },
    async getVehicleDraft(ws, draftId) {
      guardWs(store, ws);
      await delay(80);
      const d = find(store, ws, draftId);
      settleDraft(store, d);
      return shown(store, d);
    },
    async createVehicleDraft(ws, body) {
      guardWs(store, ws);
      for (const k of Object.keys(body ?? {})) if (!CREATE_KEYS.has(k)) fail(400, "bad_request", "Something in that request was not right.");
      const name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
      if (name.length > NAME_MAX) fail(400, "bad_request", "Keep the name to 60 letters.");
      const { design, kind, saved } = checkDesign(store, ws, body?.design);
      settleAll(store, ws);
      const mine = store.vehicleDrafts.filter((d) => d.workspaceId === ws);
      // §67: a job that saved itself and has nothing left to pick does not count (as the API)
      if (mine.filter((d) => !(d.savedCharacterId && d.status === "ready" && d.options.length <= 1)).length >= MAX_VEHICLE_DRAFTS) fail(409, "conflict", FULL);
      if (mine.filter((d) => d.status === "designing").length >= MAX_DESIGNING) fail(409, "conflict", TOO_MANY_RUNNING);
      const task = await startRun(store, ws, design);
      const now = iso();
      const draft: StoredVehicleDraft = {
        draftId: mockId(),
        workspaceId: ws,
        // A redesign is called by its character's name (read here); a new one by the name typed, if any.
        name: saved ? saved.name : name,
        kind,
        ...(saved && body.design.characterId ? { characterId: body.design.characterId } : {}),
        vehicle: (design.vehicle ?? (saved && isCar(saved) ? (VEHICLE_OF[saved.car.body] ?? "car") : "car")) as VehicleType,
        design,
        photos: photosOf(design),
        status: "designing",
        taskId: task.taskId,
        more: false,
        model: task.model,
        effort: task.effort,
        message: null,
        options: [],
        // §67: a photos-only new vehicle saves itself when ready
        ...(savesItself(design, kind, saved ? body.design.characterId : null) ? { autoSave: true } : {}),
        startedAt: now,
        finishedAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      store.vehicleDrafts.push(draft);
      return shown(store, draft);
    },
    async redesignVehicleDraft(ws, draftId, body) {
      guardWs(store, ws);
      for (const k of Object.keys(body ?? {})) if (!REDESIGN_KEYS.has(k)) fail(400, "bad_request", "Something in that request was not right.");
      const d = find(store, ws, draftId);
      settleDraft(store, d);
      // Claimed at once, before anything waits: a second press in the same moment finds it designing (a 409).
      if (d.status === "designing") fail(409, "conflict", STILL);
      settleAll(store, ws);
      if (store.vehicleDrafts.filter((x) => x.workspaceId === ws && x.status === "designing").length >= MAX_DESIGNING) fail(409, "conflict", TOO_MANY_RUNNING);
      const more = !!body?.more;
      // §67: a job that saved itself only makes more (a fresh design would never be saved or shown), as the API
      if (!more && d.savedCharacterId) fail(409, "conflict", SAVED_ALREADY);
      const count = more ? Math.min(3, MAX_OPTIONS - d.options.length) : 3;
      if (count <= 0) fail(409, "conflict", PLENTY);
      const before = { status: d.status, taskId: d.taskId, version: d.version };
      d.status = "designing";
      d.starting = true;
      d.version += 1;
      try {
        const car = kindOf(d) === "car";
        const run: DesignBody = {
          ...d.design,
          // Try again runs the stored design as it was (its count too); Make more asks for the room left (as the API).
          ...(more ? { count } : {}),
          ...(more && car ? { avoid: d.options.slice(-8).map((o) => (o as CarInput).car) } : {}),
          ...(body?.override ? { override: body.override } : {}),
        };
        const task = await startRun(store, ws, run);
        const now = iso();
        // A fresh design tries saving by itself again (as the API: saveProblem goes); Make more keeps it.
        if (!more) d.saveProblem = null;
        Object.assign(d, { starting: false, taskId: task.taskId, more, message: null, model: task.model, effort: task.effort, startedAt: now, finishedAt: null, updatedAt: now });
      } catch (e) {
        Object.assign(d, before, { starting: false });
        throw e;
      }
      return shown(store, d);
    },
    async deleteVehicleDraft(ws, draftId) {
      guardWs(store, ws);
      await delay(80);
      // A designing one's task is ended first (§66), so nothing keeps running for a draft that is gone.
      for (const d of store.vehicleDrafts) if (d.draftId === draftId && d.workspaceId === ws && d.status === "designing") endTask(store, d.taskId, "Deleted.");
      store.vehicleDrafts = store.vehicleDrafts.filter((d) => !(d.draftId === draftId && d.workspaceId === ws));
    },
    async cancelVehicleDraft(ws, draftId) {
      guardWs(store, ws);
      await delay(80);
      const d = find(store, ws, draftId);
      settleDraft(store, d);
      if (d.status !== "designing" || d.starting) return shown(store, d);
      const now = Date.now();
      endTask(store, d.taskId, CANCELLED, now);
      Object.assign(d, { status: "failed", message: CANCELLED, finishedAt: iso(now), updatedAt: iso(now), version: d.version + 1 });
      return shown(store, d);
    },
  };
}
