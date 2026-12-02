// Clips Funded mock: the vehicle drafts part. A vehicle draft (VDESIGN#) is one "Design with AI" run (§65: a design
// job: a new person, a new vehicle, or a redesign of a saved character), kept on the server so the owner can leave the
// screen and come back: it owns the design task (the character_design task of the characters part) and mirrors its
// state, with its stage while it runs (waiting, looking, drawing, checking). The practice run really waits: 8 to 12
// seconds (knob `vehicleSeconds` sets it), through queued and running to done; knob `vehicleFail` (true, or the
// sentence), or words with "fail please" in them, make the run fail. Cancel stops a run; Delete ends its task too. Rules, as the API's: one design per draft at a time (a second press is a 409 and never a second task),
// at most 3 designing at once, at most 20 drafts, at most 4 options, a designing draft is settled whenever it is read
// (a task that has gone missing, or has run for over 15 minutes, is failed with a plain sentence). Nothing is saved as
// a vehicle until the owner taps Save (createCharacter, then the page deletes the draft).
import { isCar, type CarInput, type CharacterInput, type DesignBody, type DesignStage, type StoriesApi, type VehicleDraft, type VehicleType } from "../types.ts";
import { VEHICLE_OF } from "../../engine/types.ts";
import { designFromWords, designTask, picture } from "./characters.ts";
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
export const FULL = "You have 20 designs. Delete one first.";
export const GONE = "That draft is gone.";
export const PLENTY = "That's plenty. Pick one.";
export const CANCELLED = "Stopped. Tap Try again.";
export const CHARACTER_GONE = "That character is gone.";
const STOPPED = "The helper stopped. Tap Try again.";
/** Words with this in them make the practice run fail (for screenshots of a stopped job). */
const FAIL_WORDS = /fail please/i;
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

/** When each practice task started and how long it runs (the stage is worked out from them), per store. */
const runs = new WeakMap<MockStore, Map<string, { at: number; ms: number; photos: boolean }>>();

function runsOf(store: MockStore): Map<string, { at: number; ms: number; photos: boolean }> {
  let r = runs.get(store);
  if (!r) {
    r = new Map();
    runs.set(store, r);
  }
  return r;
}

/**
 * What a designing draft's run is doing now, as the API says it (§65): "waiting" while its task is queued (or the
 * first tenth of the practice run), then "looking" at the photos (only with photos), "drawing", and "checking" at the
 * end. A task the store has lost is "waiting" (the next read settles it).
 */
export function stageOf(store: MockStore, d: StoredVehicleDraft, now = Date.now()): DesignStage {
  const task = store.tasks.find((t) => t.taskId === d.taskId);
  const run = runsOf(store).get(d.taskId);
  if (!task || task.status === "queued" || !run) return "waiting";
  const f = (now - run.at) / run.ms;
  if (f < 0.1) return "waiting";
  if (run.photos && f < 0.3) return "looking";
  if (f < 0.85) return "drawing";
  return "checking";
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
  const fails = knob ?? (FAIL_WORDS.test(design.description ?? "") ? STOPPED : undefined);
  const task = await designTask(store, ws, design, { seconds, fail: fails });
  const photos = !!design.referenceAssetId || (design.referenceAssetIds ?? []).length > 0;
  runsOf(store).set(task.taskId, { at: Date.now(), ms: seconds * 1000, photos });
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

/** The practice person helper makes one person a run: a new person gets one or two more to pick from (the real one sends 2 to 3). */
function morePeople(d: StoredVehicleDraft, made: CharacterInput[], salt: number): CharacterInput[] {
  if (kindOf(d) !== "person" || d.characterId || !made.length || made.length >= 2) return made;
  const words = d.design.description ?? "";
  const photo = !!d.design.referenceAssetId || (d.design.referenceAssetIds ?? []).length > 0;
  const extra = 1 + (salt % 2);
  const taken = new Set(made.map((c) => c.name));
  const more: CharacterInput[] = [];
  for (let i = 1; more.length < extra && i < 12; i += 1) {
    const p = designFromWords(words, photo, salt + i * 5);
    if (!taken.has(p.name)) {
      taken.add(p.name);
      more.push(p);
    }
  }
  return [...made, ...more];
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
    const made = morePeople(d, optionsOf(task.result, kind), store.tasks.length).map((c) => (d.name && !d.characterId ? { ...c, name: d.name } : c));
    if (!made.length) return end({ status: "failed", message: kind === "car" ? "None came back. Tap Try again." : "The helper made no character. Tap Try again." });
    return end({ status: "ready", options: d.more ? [...d.options, ...made].slice(0, MAX_OPTIONS) : made.slice(0, MAX_OPTIONS), model: task.model, effort: task.effort });
  }
  if (task.status === "failed") return end({ status: "failed", message: task.error || STOPPED, model: task.model, effort: task.effort });
  if (now - Date.parse(d.startedAt) > GIVE_UP_MS) end({ status: "failed", message: "That took too long. Tap Try again." });
}

function settleAll(store: MockStore, ws: string): void {
  for (const d of store.vehicleDrafts) if (d.workspaceId === ws) settleDraft(store, d);
}

function shown(store: MockStore, d: StoredVehicleDraft): VehicleDraft {
  const { design, more: _more, starting: _starting, stage: _stage, ...rest } = d;
  void _more;
  void _starting;
  void _stage;
  const stage = d.status === "designing" ? (d.starting ? "waiting" : stageOf(store, d)) : null;
  return clone({ ...rest, kind: kindOf(d), characterId: d.characterId ?? null, stage, words: design.description?.trim() || null });
}

function photosOf(design: DesignBody): VehicleDraft["photos"] {
  const ids = [...new Set([...(design.referenceAssetId ? [design.referenceAssetId] : []), ...(design.referenceAssetIds ?? [])])];
  const sides = design.referenceSides ?? [];
  return ids.map((assetId, i) => ({ assetId, url: picture("#26205a", "#ffc94a", "#ffd7b0"), side: sides[i] === "inside" ? ("inside" as const) : ("outside" as const) }));
}

/**
 * A job's design (§65): a new person, a new vehicle (kind left out = car), or a redesign of a saved character of this
 * workspace (characterId; its kind must match). The rest is checked by the same rules as the on-page design.
 */
function checkDesign(store: MockStore, ws: string, raw: unknown): { design: DesignBody; kind: "person" | "car"; saved: CharacterInput | null } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(400, "bad_request", "We could not read that design.");
  const d = raw as DesignBody & Record<string, unknown>;
  if (d.kind !== undefined && d.kind !== "car" && d.kind !== "person") fail(400, "bad_request", "Pick a person or a vehicle.");
  let saved: CharacterInput | null = null;
  if (d.characterId !== undefined) {
    if (typeof d.characterId !== "string" || !d.characterId) fail(400, "bad_request", "Something in that request was not right.");
    const c = store.characters.find((x) => x.workspaceId === ws && x.characterId === d.characterId);
    if (!c) fail(404, "not_found", CHARACTER_GONE);
    const savedKind = c.kind === "car" ? "car" : "person";
    if (d.kind !== undefined && d.kind !== savedKind) fail(400, "bad_request", `Keep the same kind: this character is ${savedKind === "car" ? "a car" : "a person"}.`);
    saved = c;
    return { design: { ...d, kind: savedKind, count: d.count ?? 1 }, kind: savedKind, saved };
  }
  const kind = d.kind === "person" ? "person" : "car";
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
      if (mine.length >= MAX_VEHICLE_DRAFTS) fail(409, "conflict", FULL);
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
          ...(car ? { count: d.characterId ? 1 : count } : {}),
          ...(more && car ? { avoid: d.options.slice(-8).map((o) => (o as CarInput).car) } : {}),
          ...(body?.override ? { override: body.override } : {}),
        };
        const task = await startRun(store, ws, run);
        const now = iso();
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
      // A designing one's task is ended first (§65), so nothing keeps running for a draft that is gone.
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
