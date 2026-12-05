// Clips Funded vehicle drafts: "Design with AI" for a new vehicle runs as a draft kept on the server, so the owner can
// go elsewhere in the app and find it under Vehicles, designing, ready or stopped. The pieces: the eased bar (monotonic,
// never 100% before ready), the polling pace, the route, the mock job (queued, running, done; a failing run; one design
// per draft at a time; 3 designing at once; 4 options), and the cards on the Vehicles list (rendered with fake timers).
// §67: Vehicles shows the same job card as Characters (DesignJobCard: its stage, its percent, Cancel), and a new
// vehicle's job page shows the big percent, the step, the photos, then the vehicle (no editor).
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import * as vd from "../src/stories/api/mock/vehicleDrafts.ts";
import type { ModelInfo, StoriesApi, StoriesConfig, VehicleDraft, Workspace } from "../src/stories/api/types.ts";
import { navigate } from "../src/lib/router.ts";
import { matchStories, storiesHref } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CarsScreen } = await import("../src/stories/screens/Cars.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");
const { DesignJobCard, draftKind, draftTitle, easedProgress, holdStopped, jobHref, jobWord, pollEvery, POLL_FAST_MS, POLL_SLOW_MS, secondsSince, STAGE_WORD, stagedProgress, turnedReady, useVehicleDrafts } = await import("../src/stories/studio/VehicleDrafts.tsx");

const WS: Workspace = {
  workspaceId: "stories",
  workspaceName: "Clips Funded",
  workspaceType: "stories",
  builtin: false,
  configuration: {
    defaultDurationSec: 50,
    captionsOn: true,
    musicOn: true,
    providers: { images: "builtin-rig", video: "builtin-2d", audio: "builtin-synth" },
    video: { resolution: "1080x1920", aspect: "9:16", quality: "high", fps: 30 },
    production: { burnCaptions: true, scenesAtOnce: 2, keepVersions: "all" },
    youtubeCategory: "27",
    youtubePrivacy: "public",
    xMonthlyLimitUsd: null,
  } satisfies StoriesConfig,
  version: 1,
};
const MODELS: ModelInfo[] = LISTED_INFO.models.map((m) => ({ ...m, status: "ok", statusLine: "Ready." }));

let store: MockStore;
let api: StoriesApi;
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-25T12:00:00.000Z"));
  forgetLoaded();
  store = createStore();
  store.knobs = { vehicleSeconds: 30 };
  store.workspaces.push(structuredClone(WS));
  ideas.seed(store);
  characters.seed(store);
  stories.seed(store);
  characters.afterSeed(store);
  const impl: Partial<StoriesApi> = {
    ...ideas.api(store),
    ...characters.api(store),
    ...stories.api(store),
    ...vd.api(store),
    listWorkspaces: async () => store.workspaces,
    getWorkspace: async () => store.workspaces[0]!,
    getAi: async () => ({ ai: { defaultModel: "opus-5-5", defaultEffort: "high", tasks: {}, prices: {}, version: 1 }, models: structuredClone(MODELS), agents: [], tasks: structuredClone(LISTED_INFO.tasks) }),
  };
  api = new Proxy(impl, { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => Promise.reject(new Error(`not used: ${k}`))) }) as StoriesApi;
  setStoriesApi(api);
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  setStoriesApi(null);
  vi.useRealTimers();
});

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function show(node: ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<ToastProvider>{node}</ToastProvider>));
  await wait(300);
}

/** A call on the practice API waits on its own pretend delay: this lets the (fake) clock run until it answers. */
async function go<T>(p: Promise<T>): Promise<T> {
  let state: { ok: T } | { err: unknown } | null = null;
  p.then(
    (ok) => (state = { ok }),
    (err) => (state = { err }),
  );
  for (let i = 0; i < 200 && !state; i += 1) await wait(20);
  if (!state) throw new Error("the call never answered");
  if ("err" in (state as object)) throw (state as { err: unknown }).err;
  return (state as { ok: T }).ok;
}
/** The API as the tests call it: each call answers by itself. */
const t = new Proxy({} as StoriesApi, { get: (_, k: string) => (...a: unknown[]) => go((api as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>)[k]!(...a)) });

const text = () => document.body.textContent ?? "";
const design = (d: object = {}) => ({ design: { kind: "car" as const, description: "a red one", count: 3, ...d } });

describe("the eased bar", () => {
  it("only goes forward, starts and ends slowly, and is never full before the draft is ready", () => {
    let last = -1;
    for (let t = 0; t <= 4000; t += 1) {
      const p = easedProgress(t);
      expect(p).toBeGreaterThanOrEqual(last);
      expect(p).toBeLessThan(1);
      last = p;
    }
    expect(easedProgress(0)).toBe(0);
    // slow at the start, quick in the middle, slow again near the expected end
    const start = easedProgress(4) - easedProgress(0);
    const middle = easedProgress(24) - easedProgress(20);
    const end = easedProgress(44) - easedProgress(40);
    expect(start).toBeLessThan(middle / 3);
    expect(end).toBeLessThan(middle / 3);
    expect(easedProgress(Number.NaN)).toBe(0);
    expect(easedProgress(-5)).toBe(0);
  });

  it("counts the seconds from the server's start time, so a reload keeps them", () => {
    const at = "2026-11-25T12:00:00.000Z";
    expect(secondsSince(at, Date.parse(at) + 12_900)).toBe(12);
    expect(secondsSince(at, Date.parse(at) - 5000)).toBe(0);
    expect(secondsSince(null)).toBe(0);
  });
});

describe("how often the list is read", () => {
  it("every 2 s while any draft designs, else every 20 s", () => {
    expect(pollEvery([])).toBe(POLL_SLOW_MS);
    expect(pollEvery([{ status: "ready" }, { status: "failed" }])).toBe(POLL_SLOW_MS);
    expect(pollEvery([{ status: "ready" }, { status: "designing" }])).toBe(POLL_FAST_MS);
    expect(POLL_FAST_MS).toBe(2000);
    expect(POLL_SLOW_MS).toBe(20_000);
  });

  it("a draft that turns ready on this screen is found once", () => {
    const d = (draftId: string, status: VehicleDraft["status"]) => ({ draftId, status }) as VehicleDraft;
    const before = new Map<string, VehicleDraft["status"]>([["a", "designing"], ["b", "ready"], ["c", "designing"]]);
    expect(turnedReady(before, [d("a", "ready"), d("b", "ready"), d("c", "failed"), d("z", "ready")])).toEqual(["a"]);
  });
});

describe("the vehicle draft address", () => {
  it("opens /stories/vehicles/draft/{id} (and the older /cars/ one) and writes it back", () => {
    expect(matchStories("/stories/vehicles/draft/abc123", "")).toEqual({ name: "car_draft", draftId: "abc123" });
    expect(matchStories("/stories/cars/draft/abc123", "")).toEqual({ name: "car_draft", draftId: "abc123" });
    expect(storiesHref({ name: "car_draft", draftId: "abc123" })).toBe("/stories/vehicles/draft/abc123");
    expect(matchStories("/stories/vehicles/draft/a/b", "")).toEqual({ name: "not_found" });
    expect(matchStories("/stories/vehicles/draft/a b", "")).toEqual({ name: "not_found" });
    expect(matchStories("/stories/vehicles/abc123", "")).toEqual({ name: "car", characterId: "abc123" });
  });
});

describe("the practice run", () => {
  it("really waits (queued, running, then done with the cars), and a read settles it", async () => {
    const made = await t.createVehicleDraft("stories", design());
    expect(made).toMatchObject({ status: "designing", options: [], words: "a red one", finishedAt: null, message: null });
    expect(made.taskId).toBeTruthy();
    await wait(10_000);
    expect((await t.getVehicleDraft("stories", made.draftId)).status).toBe("designing");
    await wait(25_000);
    const done = await t.getVehicleDraft("stories", made.draftId);
    expect(done.status).toBe("ready");
    expect(done.options).toHaveLength(3);
    expect(done.finishedAt).toBeTruthy();
    expect((await t.listVehicleDrafts("stories")).items.map((d) => d.draftId)).toEqual([made.draftId]);
  });

  it("a failing run says why, and Try again runs the stored design once more", async () => {
    store.knobs.vehicleFail = "The helper cannot reach the model.";
    const made = await t.createVehicleDraft("stories", design());
    await wait(35_000);
    const failed = await t.getVehicleDraft("stories", made.draftId);
    expect(failed).toMatchObject({ status: "failed", message: "The helper cannot reach the model.", options: [] });
    const again = await t.redesignVehicleDraft("stories", made.draftId, {});
    expect(again.status).toBe("designing");
    expect(again.taskId).not.toBe(made.taskId);
    await wait(35_000);
    expect((await t.getVehicleDraft("stories", made.draftId)).status).toBe("ready");
  });

  it("one design per draft: a second press is a 409 and never a second task", async () => {
    const made = await t.createVehicleDraft("stories", design());
    const tasks = store.tasks.length;
    await expect(t.redesignVehicleDraft("stories", made.draftId, {})).rejects.toMatchObject({ status: 409, message: vd.STILL });
    await wait(35_000);
    await t.getVehicleDraft("stories", made.draftId);
    // the same moment twice, after it is ready: one wins, the other is a 409
    const both = Promise.allSettled([api.redesignVehicleDraft("stories", made.draftId, {}), api.redesignVehicleDraft("stories", made.draftId, {})]);
    await wait(1000);
    expect((await both).filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(store.tasks.length).toBe(tasks + 1);
  });

  it("3 designing at once, up to 4 options, and a stopped task is a stopped draft", async () => {
    const a = await t.createVehicleDraft("stories", design());
    await t.createVehicleDraft("stories", design());
    await t.createVehicleDraft("stories", design());
    await expect(t.createVehicleDraft("stories", design())).rejects.toMatchObject({ status: 409, message: vd.TOO_MANY_RUNNING });
    await wait(35_000);
    expect((await t.getVehicleDraft("stories", a.draftId)).options).toHaveLength(3);
    await t.redesignVehicleDraft("stories", a.draftId, { more: true });
    await wait(35_000);
    const four = await t.getVehicleDraft("stories", a.draftId);
    expect(four.options).toHaveLength(4);
    await expect(t.redesignVehicleDraft("stories", a.draftId, { more: true })).rejects.toMatchObject({ status: 409 });
    // the task is lost: it settles to a plain sentence
    await t.redesignVehicleDraft("stories", a.draftId, {});
    store.tasks = store.tasks.filter((t) => t.taskId !== store.vehicleDrafts.find((d) => d.draftId === a.draftId)!.taskId);
    const lost = await t.getVehicleDraft("stories", a.draftId);
    expect(lost.status).toBe("failed");
    expect(lost.message).toMatch(/helper stopped/i);
    expect(lost.options).toHaveLength(4);
  });

  it("§66: a person or a vehicle, a redesign only of a character that is there and of its own kind, and the keys are checked; Delete always works", async () => {
    await expect(t.createVehicleDraft("stories", { design: { kind: "car", description: "x", characterId: "abc" } })).rejects.toMatchObject({ status: 404, message: vd.CHARACTER_GONE });
    const person = store.characters.find((c) => c.kind !== "car")!;
    const car = store.characters.find((c) => c.kind === "car")!;
    await expect(t.createVehicleDraft("stories", { design: { kind: "car", description: "x", characterId: person.characterId } })).rejects.toMatchObject({ status: 400 });
    await expect(t.createVehicleDraft("stories", { design: { kind: "person", description: "x", characterId: car.characterId } })).rejects.toMatchObject({ status: 400 });
    await expect(t.createVehicleDraft("stories", { design: { kind: "robot", description: "x" } } as never)).rejects.toMatchObject({ status: 400 });
    await expect(t.createVehicleDraft("stories", { ...design(), extra: 1 } as never)).rejects.toMatchObject({ status: 400 });
    await expect(t.createVehicleDraft("stories", { design: { kind: "car" } })).rejects.toMatchObject({ status: 400 });
    const made = await t.createVehicleDraft("stories", design());
    await t.deleteVehicleDraft("stories", made.draftId);
    await t.deleteVehicleDraft("stories", made.draftId);
    expect((await t.listVehicleDrafts("stories")).items).toEqual([]);
  });
});

describe("design jobs (§66)", () => {
  it("a new person: a person job that is named by the name typed and gives one person (the API's count for a person)", async () => {
    const made = await t.createVehicleDraft("stories", { design: { kind: "person", description: "a cheerful baker" }, name: "Pip" });
    expect(made).toMatchObject({ kind: "person", characterId: null, status: "designing", name: "Pip" });
    expect(draftTitle({ ...made, name: "" })).toBe("New character");
    await wait(35_000);
    const done = await t.getVehicleDraft("stories", made.draftId);
    expect(done).toMatchObject({ status: "ready", stage: null });
    expect(done.options).toHaveLength(1);
    expect(done.options.every((o) => o.kind !== "car" && o.name === "Pip")).toBe(true);
  });

  it("a redesign: the character's own name and kind, the API's count, and never a new name", async () => {
    const car = store.characters.find((c) => c.kind === "car")!;
    // kind left out is a car (as the API): a car redesign works without it, and a person's redesign is refused without it
    const made = await t.createVehicleDraft("stories", { design: { description: "make it blue", characterId: car.characterId }, name: "Other" });
    expect(made).toMatchObject({ kind: "car", characterId: car.characterId, name: car.name });
    const person = store.characters.find((c) => c.kind !== "car")!;
    await expect(t.createVehicleDraft("stories", { design: { description: "give them glasses", characterId: person.characterId } })).rejects.toMatchObject({ status: 400 });
    const p = await t.createVehicleDraft("stories", { design: { kind: "person", description: "give them glasses", characterId: person.characterId } });
    expect(p).toMatchObject({ kind: "person", characterId: person.characterId, name: person.name });
    const one = await t.createVehicleDraft("stories", { design: { kind: "car", description: "make it red", characterId: car.characterId, count: 1 } });
    await wait(35_000);
    const done = await t.getVehicleDraft("stories", made.draftId);
    expect(done.status).toBe("ready");
    expect(done.options).toHaveLength(3); // no count: 3 for a car
    expect((await t.getVehicleDraft("stories", p.draftId)).options).toHaveLength(1);
    expect((await t.getVehicleDraft("stories", one.draftId)).options).toHaveLength(1);
    // Try again runs the stored design again, its count too (as the API's redesign_draft)
    await t.redesignVehicleDraft("stories", made.draftId, {});
    await wait(35_000);
    expect((await t.getVehicleDraft("stories", made.draftId)).options).toHaveLength(3);
  });

  it("says its stage while it runs (waiting, looking with photos, drawing, checking), then none", async () => {
    store.knobs.vehicleSeconds = 20;
    const up = await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 });
    const made = await t.createVehicleDraft("stories", design({ referenceAssetIds: [up.assetId] }));
    expect(made.stage).toBe("waiting");
    const seen: (string | null | undefined)[] = [];
    for (let i = 0; i < 12; i += 1) {
      seen.push((await t.getVehicleDraft("stories", made.draftId)).stage);
      await wait(2000);
    }
    expect([...new Set(seen)]).toEqual(["waiting", "looking", "drawing", "checking", null]);
    // without photos there is nothing to look at
    const bare = await t.createVehicleDraft("stories", design());
    const stages: (string | null | undefined)[] = [];
    for (let i = 0; i < 12; i += 1) {
      stages.push((await t.getVehicleDraft("stories", bare.draftId)).stage);
      await wait(2000);
    }
    expect(stages).not.toContain("looking");
  });

  it("Cancel stops a running job (its task too); a job that is not running comes back as it is; a gone one is a 404", async () => {
    const made = await t.createVehicleDraft("stories", design());
    const stopped = await t.cancelVehicleDraft("stories", made.draftId);
    expect(stopped).toMatchObject({ status: "failed", message: vd.CANCELLED, stage: null });
    expect(store.tasks.find((x) => x.taskId === made.taskId)!.status).toBe("failed");
    await wait(35_000);
    expect((await t.getVehicleDraft("stories", made.draftId)).status).toBe("failed");
    expect((await t.cancelVehicleDraft("stories", made.draftId)).message).toBe(vd.CANCELLED);
    await expect(t.cancelVehicleDraft("stories", "nothing")).rejects.toMatchObject({ status: 404 });
  });

  it("Delete while it runs ends its task; words with 'fail please' stop the practice run", async () => {
    const made = await t.createVehicleDraft("stories", design());
    await t.deleteVehicleDraft("stories", made.draftId);
    expect(store.tasks.find((x) => x.taskId === made.taskId)!.status).toBe("failed");
    const bad = await t.createVehicleDraft("stories", { design: { kind: "person", description: "fail please" } });
    await wait(35_000);
    expect(await t.getVehicleDraft("stories", bad.draftId)).toMatchObject({ status: "failed", message: "The helper stopped. Tap Try again." });
  });

  it("3 running and 20 designs, of every kind, with the new words", async () => {
    await t.createVehicleDraft("stories", { design: { kind: "person", description: "a" } });
    await t.createVehicleDraft("stories", design());
    await t.createVehicleDraft("stories", { design: { kind: "person", description: "b" } });
    await expect(t.createVehicleDraft("stories", { design: { kind: "person", description: "c" } })).rejects.toMatchObject({ status: 409, message: "3 designs are running. Wait for one to finish." });
    expect(vd.FULL).toBe("You have 20 designs. Delete one first.");
  });

  it("the stage bar: each stage's floor, never back as the stages go on, never full; the words and the kind", () => {
    expect(stagedProgress("waiting", 0)).toBe(0);
    expect(stagedProgress("waiting", 400)).toBeLessThanOrEqual(0.08);
    expect(stagedProgress("looking", 0)).toBeCloseTo(0.1);
    expect(stagedProgress("drawing", 0)).toBeCloseTo(0.3);
    expect(stagedProgress("checking", 0)).toBeCloseTo(0.85);
    expect(stagedProgress("checking", 4000)).toBeLessThanOrEqual(0.95);
    expect(stagedProgress(null, 20)).toBe(easedProgress(20));
    expect(stagedProgress("something new", 5)).toBe(stagedProgress("drawing", 5));
    const order = ["waiting", "looking", "drawing", "checking"] as const;
    for (let at = 0; at < order.length; at += 1) {
      let last = -1;
      for (let sec = 0; sec <= 400; sec += 1) {
        const p = stagedProgress(order[at], sec);
        expect(p).toBeGreaterThanOrEqual(last);
        expect(p).toBeLessThan(1);
        last = p;
        // a later stage at the same moment is never lower
        for (let next = at + 1; next < order.length; next += 1) expect(stagedProgress(order[next], sec)).toBeGreaterThanOrEqual(p);
      }
    }
    expect(STAGE_WORD).toEqual({ waiting: "Waiting", looking: "Looking", drawing: "Drawing", checking: "Checking" });
    expect(jobWord({ status: "designing", stage: "drawing" })).toBe("Drawing");
    expect(jobWord({ status: "designing", stage: null })).toBe("Designing");
    expect(jobWord({ status: "ready", stage: null })).toBe("Ready");
    expect(jobWord({ status: "failed", stage: null })).toBe("Stopped");
    expect(draftKind({})).toBe("car");
    expect(draftKind({ kind: "person" })).toBe("person");
    expect(draftTitle({ name: "" })).toBe("New vehicle");
    expect(draftTitle({ name: " Zip ", kind: "person" })).toBe("Zip");
  });

  it("a stopped job stays Stopped when a read that began before the Cancel still says designing; the hold ends once the server moves on", () => {
    const off = { draftId: "d1", taskId: "t1", status: "failed", stage: null, message: "Stopped. Tap Try again." } as unknown as Parameters<typeof holdStopped>[1];
    const held = new Map([["d1", off]]);
    const stale = { ...off, status: "designing", stage: "drawing", message: null } as typeof off;
    expect(holdStopped(held, stale)).toBe(off);
    expect(held.has("d1")).toBe(true);
    // another draft is untouched
    const other = { ...stale, draftId: "d2" } as typeof off;
    expect(holdStopped(held, other)).toBe(other);
    // Try again (a new task) or the server's own failed: shown as the server says, and the hold ends
    const retried = { ...stale, taskId: "t2" } as typeof off;
    expect(holdStopped(held, retried)).toBe(retried);
    expect(held.has("d1")).toBe(false);
  });

  it("the card's address: a new one its draft page, a redesign its character's page with ?draft=, and the address reads back", () => {
    expect(jobHref({ draftId: "d1", kind: "person", characterId: null })).toBe("/stories/vehicles/draft/d1");
    expect(jobHref({ draftId: "d1", kind: "person", characterId: "c1" })).toBe("/stories/characters/c1?draft=d1");
    expect(jobHref({ draftId: "d1", characterId: "c2" })).toBe("/stories/vehicles/c2?draft=d1");
    expect(matchStories("/stories/characters/c1", "?draft=d1")).toEqual({ name: "character", characterId: "c1", draft: "d1" });
    expect(matchStories("/stories/vehicles/c2", "?draft=d1")).toEqual({ name: "car", characterId: "c2", draft: "d1" });
    expect(matchStories("/stories/characters/c1", "?draft=a%20b")).toEqual({ name: "character", characterId: "c1" });
    expect(storiesHref({ name: "character", characterId: "c1" })).toBe("/stories/characters/c1");
  });
});

describe("§67: a real percent and a vehicle that saves itself (the practice API)", () => {
  const photo = async (filename = "front.png") => (await t.designUpload("stories", { filename, contentType: "image/png", size: 3000 })).assetId;
  const photosOnly = (ids: string[], sides?: ("outside" | "inside")[]) => ({ design: { kind: "car" as const, referenceAssetIds: ids, ...(sides ? { referenceSides: sides } : {}), count: 1 } });

  it("says the agent's milestones from its own timing (start 2, each photo 5..25, drawing 30, the answer 85 and checking, up to 97), only ever up, then 100", async () => {
    store.knobs.vehicleSeconds = 40;
    const ids = [await photo(), await photo("side.png")];
    const made = await t.createVehicleDraft("stories", photosOnly(ids));
    expect(made).toMatchObject({ progress: null, stage: "waiting", stageAt: null, autoSave: true, savedCharacterId: null, saveProblem: null });
    const seen: number[] = [];
    let last = -1;
    for (let i = 0; i < 42; i += 1) {
      const d = await t.getVehicleDraft("stories", made.draftId);
      if (d.status !== "designing") break;
      if (d.progress !== null && d.progress !== undefined) {
        expect(d.progress).toBeGreaterThanOrEqual(last);
        expect(d.progress).toBeLessThan(100);
        last = d.progress;
        seen.push(d.progress);
      }
      if (d.stage === "drawing" || d.stage === "checking" || d.stage === "looking") expect(d.stageAt).toBeTruthy();
      await wait(1000);
    }
    // one option, a first answer that passes (no repair round, so no 88): the answer 85, then 97 once taken
    expect(new Set(seen)).toEqual(new Set([2, 5, 15, 30, 85, 97]));
    const done = await t.getVehicleDraft("stories", made.draftId);
    expect(done).toMatchObject({ status: "ready", progress: 100, stage: null, stageAt: null });
  });

  it("a stopped run has no percent; a photo sent as 'fail please' stops the practice run", async () => {
    const made = await t.createVehicleDraft("stories", photosOnly([await photo("fail please.png")]));
    await wait(35_000);
    expect(await t.getVehicleDraft("stories", made.draftId)).toMatchObject({ status: "failed", progress: null, message: "The helper stopped. Tap Try again.", savedCharacterId: null });
    expect(store.characters.filter((c) => c.kind === "car")).toHaveLength(1);
  });

  it("a new vehicle from photos only is saved by itself once: one vehicle, option 1, the job's photos with their sides", async () => {
    const ids = [await photo(), await photo("seats.png")];
    const before = store.characters.length;
    const made = await t.createVehicleDraft("stories", photosOnly(ids, ["outside", "inside"]));
    await wait(35_000);
    // two reads at once (the list and the page): still one vehicle
    const both = Promise.all([api.listVehicleDrafts("stories"), api.getVehicleDraft("stories", made.draftId)]);
    await wait(1000);
    const [list, one] = await both;
    const again = await t.getVehicleDraft("stories", made.draftId);
    expect(store.characters.length).toBe(before + 1);
    const saved = store.characters.find((c) => c.characterId === one.savedCharacterId)!;
    expect(saved).toBeTruthy();
    expect(list.items[0]!.savedCharacterId).toBe(saved.characterId);
    expect(again.savedCharacterId).toBe(saved.characterId);
    expect(one).toMatchObject({ status: "ready", autoSave: true, saveProblem: null });
    expect(saved.kind).toBe("car");
    expect(saved.name).toBe(one.options[0]!.name);
    expect(saved.references.map((r) => [r.assetId, r.side ?? "outside"])).toEqual([
      [ids[0], "outside"],
      [ids[1], "inside"],
    ]);
    expect((await t.listCharacters("stories")).some((c) => c.characterId === saved.characterId)).toBe(true);
    // Make more adds options to pick by hand; it never saves a second vehicle
    await t.redesignVehicleDraft("stories", made.draftId, { more: true });
    await wait(35_000);
    expect((await t.getVehicleDraft("stories", made.draftId)).options.length).toBeGreaterThan(1);
    expect(store.characters.length).toBe(before + 1);
    // deleting the job keeps the vehicle
    await t.deleteVehicleDraft("stories", made.draftId);
    expect(store.characters.some((c) => c.characterId === saved.characterId)).toBe(true);
  });

  it("the name is made unique (' 2', ' 3'), as POST /characters would need", () => {
    expect(characters.uniqueName(store, "stories", "Pip")).toBe("Pip 2");
    expect(characters.uniqueName(store, "stories", " pip ")).toBe("pip 2");
    expect(characters.uniqueName(store, "stories", "Zippy")).toBe("Zippy");
    store.characters.push({ ...store.characters[0]!, characterId: "x2", name: "Pip 2" });
    expect(characters.uniqueName(store, "stories", "Pip")).toBe("Pip 3");
    expect(characters.uniqueName(store, "stories", "")).toBe("New vehicle");
    const long = "A".repeat(30);
    store.characters.push({ ...store.characters[0]!, characterId: "x3", name: long });
    expect(characters.uniqueName(store, "stories", long)).toBe(`${"A".repeat(28)} 2`);
  });

  it("a save that fails leaves the job ready with saveProblem (the page offers Keep it)", async () => {
    store.knobs.vehicleSaveFail = true;
    const before = store.characters.length;
    const made = await t.createVehicleDraft("stories", photosOnly([await photo()]));
    await wait(35_000);
    expect(await t.getVehicleDraft("stories", made.draftId)).toMatchObject({ status: "ready", savedCharacterId: null, saveProblem: vd.SAVE_PROBLEM });
    expect(store.characters.length).toBe(before);
  });

  it("only a new vehicle from photos only saves itself: words, 3 options, a person or a redesign do not", async () => {
    const before = store.characters.length;
    const car = store.characters.find((c) => c.kind === "car")!;
    const words = await t.createVehicleDraft("stories", { design: { kind: "car", referenceAssetIds: [await photo()], count: 1, description: "red" } });
    const three = await t.createVehicleDraft("stories", { design: { kind: "car", referenceAssetIds: [await photo()], count: 3 } });
    const person = await t.createVehicleDraft("stories", { design: { kind: "person", description: "a baker", count: 1 } });
    for (const d of [words, three, person]) expect(d.autoSave).toBe(false);
    await wait(35_000);
    const redesign = await t.createVehicleDraft("stories", { design: { kind: "car", referenceAssetIds: [await photo()], count: 1, characterId: car.characterId } });
    expect(redesign.autoSave).toBe(false);
    await wait(35_000);
    for (const d of [words, three, person, redesign]) expect((await t.getVehicleDraft("stories", d.draftId)).savedCharacterId).toBeNull();
    expect(store.characters.length).toBe(before);
  });
});

describe("the design job card (§66)", () => {
  function Jobs() {
    const { items, fresh, again, remove, cancel } = useVehicleDrafts("stories");
    return (
      <ul className="st-djc-list">
        {items.map((d) => (
          <DesignJobCard key={d.draftId} draft={d} info={LISTED_INFO} celebrateNow={fresh.has(d.draftId)} onTryAgain={() => void again(d)} onDelete={() => void remove(d)} onCancel={() => void cancel(d)} />
        ))}
      </ul>
    );
  }
  const card = () => document.querySelector<HTMLElement>(".st-djc")!;
  const buttons = () => Array.from(card().querySelectorAll("button, a.st-btn")).map((b) => b.textContent);

  it("designing: the stage word, a bar that only goes forward and the seconds, and Cancel; then Ready opens it", async () => {
    store.knobs.vehicleSeconds = 20;
    const made = await t.createVehicleDraft("stories", { design: { kind: "person", description: "a cheerful baker" } });
    await show(<Jobs />);
    expect(card().dataset.kind).toBe("person");
    expect(card().textContent).toContain("New character");
    expect(card().textContent).toContain("Person");
    expect(card().querySelector(".st-djc__mark svg")).not.toBeNull();
    expect(buttons()).toEqual(["Cancel"]);
    const bar = () => Number(card().querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow"));
    let last = bar();
    const words = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      await wait(2000);
      if (card().dataset.status !== "designing") break;
      words.add(card().dataset.stage!);
      expect(bar()).toBeGreaterThanOrEqual(last);
      expect(bar()).toBeLessThan(100);
      last = bar();
    }
    expect(words.has("drawing")).toBe(true);
    expect(card().textContent).toMatch(/\d+ s/);
    await wait(10_000);
    expect(card().dataset.status).toBe("ready");
    expect(card().textContent).toContain("Ready");
    expect(card().querySelector('[role="progressbar"]')).toBeNull();
    expect(buttons()).toEqual(["Open", "Delete"]);
    expect(card().querySelector("a.st-btn--main")!.getAttribute("href")).toBe(`/stories/vehicles/draft/${made.draftId}`);
  });

  it("Cancel says Stopped at once and the job stays, with Try again and Delete; Try again runs it again", async () => {
    await t.createVehicleDraft("stories", design());
    const cancel = vi.spyOn(api, "cancelVehicleDraft");
    await show(<Jobs />);
    await act(async () => Array.from(card().querySelectorAll("button")).find((b) => b.textContent === "Cancel")!.click());
    expect(card().dataset.status).toBe("failed");
    expect(card().textContent).toContain("Stopped");
    await wait(500);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(card().querySelector(".st-djc__line--bad")!.textContent).toBe(vd.CANCELLED);
    expect(buttons()).toEqual(["Try again", "Delete"]);
    await act(async () => Array.from(card().querySelectorAll("button")).find((b) => b.textContent === "Try again")!.click());
    await wait(500);
    expect(card().dataset.status).toBe("designing");
  });

  it("a Cancel that fails says so and reads the list again", async () => {
    await t.createVehicleDraft("stories", design());
    vi.spyOn(api, "cancelVehicleDraft").mockRejectedValueOnce(new Error("boom"));
    await show(<Jobs />);
    await act(async () => Array.from(card().querySelectorAll("button")).find((b) => b.textContent === "Cancel")!.click());
    await wait(500);
    expect(card().dataset.status).toBe("designing");
  });
});

describe("the drafts on the Vehicles list", () => {
  it("a draft is not an empty list; it shows designing with its stage, its percent, a bar and the seconds, then Ready", async () => {
    store.characters = store.characters.filter((c) => c.kind !== "car");
    const up = await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 });
    const made = await t.createVehicleDraft("stories", design({ referenceAssetIds: [up.assetId] }));
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    expect(text()).not.toContain("No vehicles yet");
    const card = () => document.querySelector<HTMLElement>(".st-djc")!;
    expect(document.querySelector(".st-vdc")).toBeNull();
    expect(card().dataset.status).toBe("designing");
    expect(card().textContent).toContain("New vehicle");
    expect(card().textContent).toContain("Car");
    expect(card().querySelector(".st-djc__tags")?.textContent).toMatch(/Waiting|Looking|Drawing|Checking/);
    expect(card().querySelector(".st-djc__pct")?.textContent).toMatch(/^\d{1,2}%$/);
    expect(card().querySelector("img")).not.toBeNull();
    const bar = () => Number(card().querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow"));
    const first = bar();
    expect(first).toBeLessThan(100);
    await wait(10_000);
    expect(bar()).toBeGreaterThan(first);
    expect(bar()).toBeLessThan(100);
    expect(card().textContent).toMatch(/1\d s/);
    expect(card().querySelector("a")!.getAttribute("href")).toBe(`/stories/vehicles/draft/${made.draftId}`);
    await wait(25_000);
    expect(card().dataset.status).toBe("ready");
    expect(card().textContent).toContain("Ready");
    expect(card().querySelector('[role="progressbar"]')).toBeNull();
  });

  it("reads the list every 2 s while one designs and slows to every 20 s after", async () => {
    const list = vi.spyOn(api, "listVehicleDrafts");
    await t.createVehicleDraft("stories", design());
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    list.mockClear();
    await wait(10_000);
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(list.mock.calls.length).toBeLessThanOrEqual(6);
    await wait(25_000);
    list.mockClear();
    await wait(60_000);
    expect(list.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(list.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("a stopped draft says one short line with Try again and Delete, and Try again designs it once more", async () => {
    store.knobs.vehicleFail = true;
    await t.createVehicleDraft("stories", design());
    await wait(35_000);
    const again = vi.spyOn(api, "redesignVehicleDraft");
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    const card = document.querySelector<HTMLElement>(".st-djc")!;
    expect(card.dataset.status).toBe("failed");
    expect(card.textContent).toContain("Stopped");
    expect(card.querySelector(".st-djc__line--bad")!.textContent).toBe("The helper stopped. Tap Try again.");
    const buttons = Array.from(card.querySelectorAll("button")).map((b) => b.textContent);
    expect(buttons).toEqual(["Try again", "Delete"]);
    await act(async () => card.querySelector<HTMLElement>("button")!.click());
    await wait(500);
    expect(again).toHaveBeenCalledTimes(1);
    expect(document.querySelector<HTMLElement>(".st-djc")!.dataset.status).toBe("designing");
  });

  it("a first read that fails shows no stall and keeps retrying every 20 s", async () => {
    await t.createVehicleDraft("stories", design());
    vi.spyOn(api, "listVehicleDrafts").mockRejectedValueOnce(new Error("boom"));
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    expect(document.querySelector(".st-djc")).toBeNull();
    expect(text()).not.toContain("Getting your vehicles");
    await wait(21_000);
    expect(document.querySelector(".st-djc")).not.toBeNull();
  });

  it("says out loud (a polite status) when a draft turns ready", async () => {
    await t.createVehicleDraft("stories", design());
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    const status = () => document.querySelector('[role="status"][aria-live="polite"].st-s-sr')!.textContent;
    expect(status()).toBe("");
    await wait(35_000);
    expect(status()).toBe("New vehicle is ready.");
  });

  it("Try again after a failed Make more runs as more, so the options stay", async () => {
    const made = await t.createVehicleDraft("stories", design());
    await wait(35_000);
    store.knobs.vehicleFail = true;
    await t.redesignVehicleDraft("stories", made.draftId, { more: true });
    await wait(35_000);
    const again = vi.spyOn(api, "redesignVehicleDraft");
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    const card = document.querySelector<HTMLElement>(".st-djc")!;
    expect(card.dataset.status).toBe("failed");
    await act(async () => card.querySelector<HTMLElement>("button")!.click());
    await wait(500);
    expect(again).toHaveBeenCalledWith("stories", made.draftId, { more: true });
  });

  it("Delete on a ready draft with vehicles asks first; on a stopped one it goes at once", async () => {
    const ready = await t.createVehicleDraft("stories", design({ description: "ready one" }));
    await wait(35_000);
    store.knobs.vehicleFail = true;
    await t.createVehicleDraft("stories", design({ description: "stopped one" }));
    await wait(35_000);
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    expect(document.querySelectorAll(".st-djc")).toHaveLength(2);
    const del = (status: string) => Array.from(document.querySelectorAll<HTMLElement>(`.st-djc[data-status="${status}"] button`)).find((b) => b.textContent === "Delete")!;
    await act(async () => del("failed").click());
    await wait(500);
    expect(document.querySelectorAll(".st-djc")).toHaveLength(1);
    await act(async () => del("ready").click());
    await wait(300);
    const sheet = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(sheet.textContent).toContain("cartoon vehicles");
    expect(store.vehicleDrafts.map((d) => d.draftId)).toEqual([ready.draftId]);
    await act(async () => Array.from(sheet.querySelectorAll("button")).find((b) => b.textContent === "Delete")!.click());
    await wait(500);
    expect(store.vehicleDrafts).toHaveLength(0);
    expect(document.querySelectorAll(".st-djc")).toHaveLength(0);
  });

  it("a job that saves itself while the owner watches Vehicles adds the vehicle's card at once (the cast is read again)", async () => {
    const up = await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 });
    await t.createVehicleDraft("stories", { design: { kind: "car", count: 1, referenceAssetIds: [up.assetId] } });
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    const vehicles = () => document.querySelectorAll(".st-s-cast > li").length;
    const before = vehicles();
    expect(document.querySelector<HTMLElement>(".st-djc")!.dataset.status).toBe("designing");
    await wait(35_000);
    expect(document.querySelector<HTMLElement>(".st-djc")!.dataset.status).toBe("ready");
    await wait(2500);
    expect(vehicles()).toBe(before + 1);
  });

  it("a job the server saved as a vehicle (§67) says Ready, opens the vehicle, and Delete asks nothing and keeps the vehicle", async () => {
    const up = await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 });
    const made = await t.createVehicleDraft("stories", { design: { kind: "car", count: 1, referenceAssetIds: [up.assetId] } });
    await wait(35_000);
    await show(<CarsScreen ws="stories" page={{ name: "cars" }} />);
    const d = store.vehicleDrafts.find((x) => x.draftId === made.draftId)!;
    expect(d.savedCharacterId).toBeTruthy();
    const card = () => document.querySelector<HTMLElement>(".st-djc")!;
    expect(card().dataset.status).toBe("ready");
    expect(card().querySelector("a")!.getAttribute("href")).toBe(`/stories/vehicles/${d.savedCharacterId}`);
    await act(async () => Array.from(card().querySelectorAll("button")).find((b) => b.textContent === "Delete")!.click());
    await wait(500);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(store.vehicleDrafts).toHaveLength(0);
    expect(store.characters.some((c) => c.characterId === d.savedCharacterId)).toBe(true);
  });
});

describe("one draft's page", () => {
  const open = (draftId: string) => show(<CarsScreen ws="stories" page={{ name: "car_draft", draftId }} />);

  it("while it designs: the big percent, the step, the bar, the photos (the one looked at lit), the seconds, Cancel and a calm note; no editor", async () => {
    const ups = [await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 }), await t.designUpload("stories", { filename: "side.png", contentType: "image/png", size: 3000 })];
    const made = await t.createVehicleDraft("stories", { design: { kind: "car", count: 1, referenceAssetIds: ups.map((u) => u.assetId) } });
    await wait(3500);
    await open(made.draftId);
    expect(document.querySelector("h1")!.textContent).toBe("New vehicle");
    const pct = () => Number(document.querySelector(".st-vdp__pct")!.textContent!.replace("%", ""));
    expect(document.querySelector(".st-vdp__pct")!.textContent).toMatch(/^\d{1,2}%$/);
    expect(document.querySelectorAll(".st-vdp__photos img")).toHaveLength(2);
    expect(document.querySelector(".st-s-photos")).toBeNull();
    expect(document.querySelector('.st-vjob [role="progressbar"]')).not.toBeNull();
    expect(text()).toContain("You can leave. It keeps going.");
    expect(document.querySelector('a[href="/stories/vehicles"]')).not.toBeNull();
    // the seconds come from the server's start, so they are not 0 on a fresh page
    expect(Number(/(\d+) s/.exec(document.querySelector(".st-vjob__secs")!.textContent!)![1])).toBeGreaterThanOrEqual(3);
    // While it looks at the photos, the one it is reading is lit (real, from its progress); otherwise none is.
    const seen: string[] = [];
    let last = pct();
    for (let i = 0; i < 40; i += 1) {
      const step = document.querySelector(".st-vdp__step")?.textContent ?? "";
      seen.push(step);
      const lit = document.querySelectorAll(".st-vdp__photos--looking img[data-looking]").length;
      expect(lit).toBe(step.startsWith("Looking at your photos (") ? 1 : 0);
      if (!document.querySelector(".st-vdp__pct")) break;
      expect(pct()).toBeGreaterThanOrEqual(last);
      expect(pct()).toBeLessThan(100);
      last = pct();
      await wait(1000);
    }
    expect(seen.some((x) => x === "Drawing your car")).toBe(true);
    expect(document.querySelector(".st-s-editor")).toBeNull();
    expect(text()).not.toContain("Name and personality");
  });

  it("a reload never shows a lower percent than before (kept per run)", async () => {
    const { forgetPercents } = await import("../src/stories/studio/VehicleDrafts.tsx");
    const up = await t.designUpload("stories", { filename: "front.png", contentType: "image/png", size: 3000 });
    const made = await t.createVehicleDraft("stories", { design: { kind: "car", count: 1, referenceAssetIds: [up.assetId] } });
    await wait(15_000);
    await open(made.draftId);
    const before = Number(document.querySelector(".st-vdp__pct")!.textContent!.replace("%", ""));
    await act(async () => root.unmount());
    host.remove();
    forgetPercents();
    await open(made.draftId);
    expect(Number(document.querySelector(".st-vdp__pct")!.textContent!.replace("%", ""))).toBeGreaterThanOrEqual(before);
  });

  it("when it stopped: the plain sentence, Try again and Delete (Delete goes back to Vehicles)", async () => {
    store.knobs.vehicleFail = "The helper stopped. Tap Try again.";
    const made = await t.createVehicleDraft("stories", design());
    await wait(35_000);
    await open(made.draftId);
    expect(document.querySelector(".st-s-notice--bad")!.textContent).toContain("The helper stopped. Tap Try again.");
    const labels = Array.from(document.querySelectorAll("button")).map((b) => b.textContent);
    expect(labels).toContain("Try again");
    expect(labels).toContain("Delete");
    await act(async () => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Delete")!.click());
    await wait(1000);
    expect(store.vehicleDrafts).toHaveLength(0);
  });

  it("a ready draft has nothing unsaved: leaving does not ask", async () => {
    const made = await t.createVehicleDraft("stories", design());
    await wait(35_000);
    await open(made.draftId);
    // Made before §67 (3 to pick from): Pick one, then Keep it; no editor.
    expect(document.querySelectorAll(".st-s-caropts .st-s-pick__opt")).toHaveLength(3);
    expect(Array.from(document.querySelectorAll("button")).some((b) => b.textContent === "Keep it")).toBe(true);
    expect(text()).not.toContain("Name and personality");
    await act(async () => navigate("/stories/ideas"));
    await wait(300);
    expect(document.querySelector('[role="dialog"]')?.textContent ?? "").not.toContain("Leave without saving");
  });

  it("Try again after a failed Make more runs as more", async () => {
    const made = await t.createVehicleDraft("stories", design());
    await wait(35_000);
    store.knobs.vehicleFail = true;
    await t.redesignVehicleDraft("stories", made.draftId, { more: true });
    await wait(35_000);
    const again = vi.spyOn(api, "redesignVehicleDraft");
    await open(made.draftId);
    await act(async () => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Try again")!.click());
    await wait(500);
    expect(again).toHaveBeenCalledWith("stories", made.draftId, { more: true });
  });

  it("a draft that is gone says so", async () => {
    await open("nothing");
    expect(text()).toContain("That draft is gone.");
  });
});
