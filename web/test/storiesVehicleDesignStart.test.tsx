// Clips Funded › Vehicles › New vehicle › Design it (the owner, 29 Nov: "why does it say started and not actually
// happen"). The draft started on the server, but the editor's "Leave without saving?" held the page change, so the
// button said "Starting…" for ever. Now: a new vehicle needs a name first (the editor's Name is marked red), the name
// goes with the draft, the page change passes the guard, the wait has a time limit with a one-line error and a retry,
// the button shows the update bar's Reload animation instead of words, and a strip's "Remove one first." shows only
// while the strip is really full. §65 (the owner, 2 Dec: "that should create a job in the characters tab"): once the
// job is made, the owner lands on Characters, where its card shows how it goes.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLeaveGuard } from "../src/lib/router.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import type { StoriesApi, VehicleDraft, VehicleDraftBody } from "../src/stories/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CarDesign, NAME_FIRST, START_LIMIT_MS, START_TOO_LONG } = await import("../src/stories/studio/Design.tsx");
const { Photos } = await import("../src/stories/studio/Photos.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");

const DRAFT_ID = "01JDRAFT0000000000000000AA";
const START = "/stories/vehicles/new";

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

function car(props: { draftName?: string; draftWords?: { description: string; personality: string; traits: string[] }; onNeedName?: () => void } = {}) {
  return <CarDesign ws="stories" info={LISTED_INFO} onDraft={() => undefined} pictures={PHOTOS} asDraft {...props} />;
}

const designIt = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.classList.contains("st-s-design__go"))!;
const text = () => host.textContent ?? "";

describe("Design it for a new vehicle", () => {
  it("with no name: nothing starts, it says to give it a name and asks the editor to mark the Name", async () => {
    const onNeedName = vi.fn();
    await show(car({ draftName: "  ", onNeedName }));
    await act(async () => designIt().click());
    await wait(50);
    expect(sent).toHaveLength(0);
    expect(text()).toContain(NAME_FIRST);
    expect(onNeedName).toHaveBeenCalledTimes(1);
  });

  it("the name line goes once the vehicle has a name", async () => {
    await show(car({ draftName: "" }));
    await act(async () => designIt().click());
    expect(text()).toContain(NAME_FIRST);
    await act(async () => root.render(car({ draftName: "Rosso" })));
    expect(text()).not.toContain(NAME_FIRST);
  });

  it("with 8 photos and a name: starts, sends the name, and lands on Characters even while the editor holds unsaved changes", async () => {
    // The editor's "Leave without saving?" (it holds every Clips Funded page change while it has changes).
    const held = vi.fn(() => true);
    unguard = setLeaveGuard(held, () => true);
    await show(car({ draftName: "  Rosso  " }));
    await act(async () => designIt().click());
    await wait(100);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.name).toBe("Rosso");
    expect(sent[0]!.design.referenceAssetIds).toHaveLength(8);
    expect(held).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/stories/characters");
  });

  it("shows the update bar's Reload animation, not Starting…, while it starts", async () => {
    answer = () => new Promise<VehicleDraft>(() => undefined);
    await show(car({ draftName: "Rosso" }));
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
    await show(car({ draftName: "Rosso" }));
    await act(async () => designIt().click());
    await wait(START_LIMIT_MS + 100);
    expect(text()).toContain(START_TOO_LONG);
    expect(designIt().textContent).toBe("Design it");
    // Tapped again while the first start is still on its way: it waits for that one, never a second draft.
    await act(async () => designIt().click());
    await wait(100);
    expect(sent).toHaveLength(1);
    expect(designIt().getAttribute("aria-busy")).toBe("true");
    // The late answer lands on Characters (one job).
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe("/stories/characters");
  });

  it("an answer that comes after the time limit still lands on Characters", async () => {
    let late: (d: VehicleDraft) => void = () => undefined;
    answer = () => new Promise<VehicleDraft>((ok) => (late = ok));
    await show(car({ draftName: "Rosso" }));
    await act(async () => designIt().click());
    await wait(START_LIMIT_MS + 100);
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe("/stories/characters");
  });

  it("a late answer after the owner left New vehicle never moves the page they are on", async () => {
    let late: (d: VehicleDraft) => void = () => undefined;
    answer = () => new Promise<VehicleDraft>((ok) => (late = ok));
    await show(car({ draftName: "Rosso" }));
    await act(async () => designIt().click());
    await act(async () => root.unmount());
    history.replaceState(null, "", "/stories/ideas");
    await act(async () => late({ draftId: DRAFT_ID } as VehicleDraft));
    await wait(100);
    expect(location.pathname).toBe("/stories/ideas");
  });

  it("what the owner typed in the editor goes with the draft's vehicles; what he left empty does not", async () => {
    const { withOwnerWords, forgetPhotos } = await import("../src/stories/studio/VehicleDrafts.tsx");
    await show(car({ draftName: "Rosso", draftWords: { description: "", personality: "Brave and calm", traits: [" fast ", ""] } }));
    await act(async () => designIt().click());
    await wait(100);
    const ai = { description: "A small red hatchback", personality: "Cheeky", traits: ["loud"] };
    expect(withOwnerWords(DRAFT_ID, ai)).toEqual({ description: "A small red hatchback", personality: "Brave and calm", traits: ["fast"] });
    forgetPhotos(DRAFT_ID);
    expect(withOwnerWords(DRAFT_ID, ai)).toEqual(ai);
  });

  it("a refused start says the server's line and lets the owner try again", async () => {
    answer = () => Promise.reject(new Error("3 designs are running. Wait for one to finish."));
    await show(car({ draftName: "Rosso" }));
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

describe("the editor when Design it needs a name", () => {
  it("opens Name and personality, marks the Name red and focuses it; the mark goes once it has a name", async () => {
    const { CharacterEditor } = await import("../src/stories/studio/CharacterEditor.tsx");
    const { newCar } = await import("../src/stories/studio/looks.ts");
    const blank = newCar();
    const editor = (askName: number) => <CharacterEditor initial={blank} saved={blank} mode="new" saving={false} onSave={() => undefined} askName={askName} />;
    await show(editor(0));
    expect(host.querySelector("#st-editor-name")).toBeNull();
    await act(async () => root.render(editor(1)));
    await wait(50);
    const name = host.querySelector<HTMLInputElement>("#st-editor-name")!;
    expect(name).not.toBeNull();
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);
    expect(text()).toContain("Give it a name first.");
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(name, "Rosso");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("#st-editor-name")!.getAttribute("aria-invalid")).toBeNull();
    expect(text()).not.toContain("Give it a name first.");
  });
});
