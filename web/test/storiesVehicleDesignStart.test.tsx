// Clips Funded › Vehicles › New vehicle › Design it (the owner, 29 Nov: "why does it say started and not actually
// happen"). The draft started on the server, but the editor's "Leave without saving?" held the page change, so the
// button said "Starting…" for ever. Now the page change passes the guard, the wait has a time limit with a one-line
// error and a retry, the button shows the update bar's Reload animation instead of words, and a strip's "Remove one
// first." shows only while the strip is really full.
// §67 (the owner: "just paste or attach images, and that's it"): photos only. No name, no words, no kind: Design it
// needs a photo, sends `{kind: "car", referenceAssetIds, referenceSides?, count: 1}`, and lands on the job's own page.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLeaveGuard } from "../src/lib/router.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import type { StoriesApi, VehicleDraft, VehicleDraftBody } from "../src/stories/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CarDesign, PHOTO_FIRST, START_LIMIT_MS, START_TOO_LONG } = await import("../src/stories/studio/Design.tsx");
const { Photos } = await import("../src/stories/studio/Photos.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");

const DRAFT_ID = "01JDRAFT0000000000000000AA";
const START = "/stories/vehicles/new";
const JOB_PAGE = `/stories/vehicles/draft/${DRAFT_ID}`;

let root: Root;
let host: HTMLElement;
let sent: VehicleDraftBody[];
let answer: () => Promise<VehicleDraft>;
let unguard: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState(null, "", START);
  sent = [];
  answer = async () => ({ draftId: DRAFT_ID }) as VehicleDraft;
  const impl: Partial<StoriesApi> = {
    createVehicleDraft: async (_ws, body) => {
      sent.push(body);
      return answer();
    },
  };
  setStoriesApi(new Proxy(impl, { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => Promise.reject(new Error(`not used: ${k}`))) }) as StoriesApi);
});

afterEach(async () => {
  unguard?.();
  unguard = null;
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

async function show(node: React.ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(node));
  await wait(50);
}

const PHOTOS = Array.from({ length: 8 }, (_, i) => ({ assetId: `01JPHOTO00000000000000000${i}`, url: "", side: i < 5 ? ("outside" as const) : ("inside" as const) }));

function car(pictures = PHOTOS) {
  return <CarDesign ws="stories" info={LISTED_INFO} pictures={pictures} />;
}

const designIt = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.classList.contains("st-s-design__go"))!;
const text = () => host.textContent ?? "";

describe("Design it for a new vehicle", () => {
  it("has no words box, no kind to pick and no name: only the photo strips, the model chip and Design it", async () => {
    await show(car());
    expect(host.querySelector("textarea")).toBeNull();
    expect(text()).not.toMatch(/What is it/);
    expect(host.querySelector("#st-editor-name")).toBeNull();
    expect([...host.querySelectorAll(".st-s-photos__zone")]).toHaveLength(2);
    expect(designIt().textContent).toBe("Design it");
    // A new vehicle's panel never folds away (Close is for a saved vehicle's redesign).
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Close")).toBe(false);
  });

  it("with no photo: nothing starts and it says to add one", async () => {
    await show(car([]));
    await act(async () => designIt().click());
    await wait(50);
    expect(sent).toHaveLength(0);
    expect(text()).toContain(PHOTO_FIRST);
  });

  it("with 8 photos: starts one design from the photos only, and lands on the job's page even while a page holds unsaved changes", async () => {
    // A "Leave without saving?" (it holds every Clips Funded page change while it has changes).
    const held = vi.fn(() => true);
    unguard = setLeaveGuard(held, () => true);
    await show(car());
    await act(async () => designIt().click());
    await wait(100);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.name).toBeUndefined();
    const design = sent[0]!.design;
    expect(design.kind).toBe("car");
    expect(design.count).toBe(1);
    expect(design.referenceAssetIds).toHaveLength(8);
    expect(design.referenceSides).toEqual(PHOTOS.map((p) => p.side));
    expect(design.description).toBeUndefined();
    expect(design.vehicle).toBeUndefined();
    expect(design.characterId).toBeUndefined();
    expect(held).not.toHaveBeenCalled();
    expect(location.pathname).toBe(JOB_PAGE);
  });

  it("only outside photos: no sides are sent (the API's default)", async () => {
    await show(car(PHOTOS.slice(0, 3).map((p) => ({ ...p, side: "outside" as const }))));
    await act(async () => designIt().click());
    await wait(100);
    expect(sent[0]!.design.referenceSides).toBeUndefined();
    expect(sent[0]!.design.referenceAssetIds).toHaveLength(3);
  });

  it("a saved vehicle's redesign still makes 3 from its photos, with no words, and stays on its page", async () => {
    const onJob = vi.fn();
    await show(<CarDesign ws="stories" info={LISTED_INFO} pictures={PHOTOS} characterId="01JCAR00000000000000000000" name="Rosso" onJob={onJob} />);
    await act(async () => designIt().click());
    await wait(100);
    expect(sent[0]!.design).toMatchObject({ kind: "car", count: 3, characterId: "01JCAR00000000000000000000" });
    expect(sent[0]!.design.description).toBeUndefined();
    expect(onJob).toHaveBeenCalledTimes(1);
    expect(location.pathname).toBe(START);
  });

  it("shows the update bar's Reload animation, not Starting…, while it starts", async () => {
    answer = () => new Promise<VehicleDraft>(() => undefined);
    await show(car());
    await act(async () => designIt().click());
    await wait(500);
    const button = designIt();
    expect(button.textContent).not.toMatch(/Starting/);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.querySelector(".update-bar__spark.is-spinning")).not.toBeNull();
    const bar = button.querySelector<HTMLElement>('.update-bar__progress[role="progressbar"]');
    expect(bar).not.toBeNull();
    // It moves (the Reload curve), but never says done on its own.
    expect(Number(bar!.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
    await wait(20_000);
    expect(Number(designIt().querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow"))).toBeLessThan(100);
  });

  it("never waits for ever: past the time limit it says so in one line, and Design it works again without a second draft", async () => {
    let late: (d: VehicleDraft) => void = () => undefined;
    answer = () => new Promise<VehicleDraft>((ok) => (late = ok));
    await show(car());
    await act(async () => designIt().click());
    await wait(START_LIMIT_MS + 100);
    expect(text()).toContain(START_TOO_LONG);
    expect(designIt().textContent).toBe("Design it");
    // Tapped again while the first start is still on its way: it waits for that one, never a second draft.
    await act(async () => designIt().click());
    await wait(100);
    expect(sent).toHaveLength(1);
    expect(designIt().getAttribute("aria-busy")).toBe("true");
    // The late answer lands on the job's page (one job).
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe(JOB_PAGE);
  });

  it("an answer that comes after the time limit still lands on the job's page", async () => {
    let late: (d: VehicleDraft) => void = () => undefined;
    answer = () => new Promise<VehicleDraft>((ok) => (late = ok));
    await show(car());
    await act(async () => designIt().click());
    await wait(START_LIMIT_MS + 100);
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe(JOB_PAGE);
  });

  it("a late answer after the owner left New vehicle never moves the page they are on", async () => {
    let late: (d: VehicleDraft) => void = () => undefined;
    answer = () => new Promise<VehicleDraft>((ok) => (late = ok));
    await show(car());
    await act(async () => designIt().click());
    await act(async () => root.unmount());
    history.replaceState(null, "", "/stories/ideas");
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe("/stories/ideas");
  });

  it("a refused start says the server's line and lets the owner try again", async () => {
    answer = () => Promise.reject(new Error("3 designs are running. Wait for one to finish."));
    await show(car());
    await act(async () => designIt().click());
    await wait(100);
    expect(text()).toContain("3 designs are running.");
    expect(designIt().getAttribute("aria-disabled")).toBeNull();
  });
});

describe("a photo strip that is full", () => {
  const photo = (i: number) => ({ key: `p${i}`, assetId: `a${i}`, url: "", state: "ready" as const, file: new File([], "p.png") });
  const strip = (count: number, max: number) => (
    <Photos ws="stories" max={max} photos={Array.from({ length: count }, (_, i) => photo(i))} onChange={() => undefined} label="Inside" hint="Seats and dashboard. Up to 4." tooMany="Up to 8 photos. Remove one first." />
  );

  it("says 'Remove one first.' only while it is really full", async () => {
    await show(strip(3, 3));
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => input.click());
    expect(text()).toContain("Remove one first.");
    // A photo went from the other strip: there is room again, so the line goes.
    await act(async () => root.render(strip(3, 4)));
    expect(text()).not.toContain("Remove one first.");
  });

  it("is quiet at exactly its limit until a photo is refused", async () => {
    await show(strip(3, 3));
    expect(text()).not.toContain("Remove one first.");
  });
});

describe("a vehicle's editor (§67)", () => {
  it("has only Sounds and Name (no Looks, Face or Moves); a person's keeps all five parts", async () => {
    const { CharacterEditor } = await import("../src/stories/studio/CharacterEditor.tsx");
    const { newCar, newCharacter } = await import("../src/stories/studio/looks.ts");
    const parts = () => [...host.querySelectorAll(".st-s-editor__parts .st-s-pick__label")].map((l) => l.textContent);
    const car = newCar();
    await show(<CharacterEditor initial={car} saved={car} mode="edit" saving={false} onSave={() => undefined} />);
    expect(parts()).toEqual(["Sounds", "Name"]);
    // It opens on Sounds (the engine sound first, §45.54).
    expect(host.querySelector('.st-s-editor__part[aria-label="Sounds"]')).not.toBeNull();
    expect(host.querySelector(".st-eng-card")).not.toBeNull();
    expect(text()).not.toMatch(/Realistic|Paint|Wheels|Try a move/);
    await act(async () => root.unmount());
    const person = newCharacter();
    host.remove();
    await show(<CharacterEditor initial={person} saved={person} mode="new" saving={false} onSave={() => undefined} />);
    expect(parts()).toEqual(["Looks", "Face", "Moves", "Sounds", "Name and personality"]);
  });

  it("its Name part is the name alone (no words, personality or traits)", async () => {
    const { CharacterEditor } = await import("../src/stories/studio/CharacterEditor.tsx");
    const { newCar } = await import("../src/stories/studio/looks.ts");
    const car = newCar();
    await show(<CharacterEditor initial={car} saved={car} mode="edit" saving={false} onSave={() => undefined} startPart="name" />);
    expect(host.querySelector("#st-editor-name")).not.toBeNull();
    expect(text()).not.toMatch(/Personality|What they look like|Traits/);
  });
});
