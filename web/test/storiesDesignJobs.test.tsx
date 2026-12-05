// Clips Funded › design jobs on Characters (docs/CONTRACTS.md §66, ADR-126; the owner, 2 Dec: "after I click design it
// I don't have to be in that page that should create a job in the characters tab and I should be able to see the
// progress until it's finished"). Every Design with AI is a job on the server: a new person and a new vehicle land on
// Characters, where "Designs" shows each job's card (its stage word and eased bar, Cancel; then Open, or Try again and
// Delete); a redesign's job shows on its character's page and, once ready (there or later through `?draft=`), what
// changes. Photos still sending when Design it is tapped are waited for, then the job starts by itself. §67: a new
// vehicle (photos only) lands on its job's own page instead, and Vehicles shows the same job card. Rendered with the
// mock's own parts (fake timers).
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
import * as vehicleDrafts from "../src/stories/api/mock/vehicleDrafts.ts";
import type { ModelInfo, StoriesApi, StoriesConfig, Workspace } from "../src/stories/api/types.ts";
import type { StoriesPage } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CharactersScreen } = await import("../src/stories/screens/Characters.tsx");
const { CarsScreen } = await import("../src/stories/screens/Cars.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");
const { KEEP_OPEN, PHOTO_FAILED } = await import("../src/stories/studio/Design.tsx");

const C = stories.SEED_IDS.characters;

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
  vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
  forgetLoaded();
  store = createStore();
  store.knobs = { vehicleSeconds: 3 };
  store.workspaces.push(structuredClone(WS));
  ideas.seed(store);
  characters.seed(store);
  stories.seed(store);
  characters.afterSeed(store);
  const impl: Partial<StoriesApi> = {
    ...ideas.api(store),
    ...characters.api(store),
    ...stories.api(store),
    ...vehicleDrafts.api(store),
    listWorkspaces: async () => store.workspaces,
    getWorkspace: async () => store.workspaces[0]!,
    getAi: async () => ({ ai: { defaultModel: "opus-5-5", defaultEffort: "high", tasks: {}, prices: {}, version: 1 }, models: structuredClone(MODELS), agents: [], tasks: structuredClone(LISTED_INFO.tasks) }),
  };
  api = new Proxy(impl, { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => Promise.reject(new Error(`not used: ${k}`))) }) as StoriesApi;
  setStoriesApi(api);
  history.replaceState(null, "", "/stories/characters/new");
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  setStoriesApi(null);
  vi.useRealTimers();
});

async function wait(ms = 1500) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Lets a job run on (the pages read it every 2 s), one short act at a time. */
async function until(seconds = 6) {
  for (let i = 0; i < seconds * 4; i += 1) await wait(250);
}

async function show(node: ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<ToastProvider>{node}</ToastProvider>));
  await wait();
}

const page = (p: StoriesPage) => ({ ws: "stories", page: p });
const text = () => document.body.textContent ?? "";

function control(name: string | RegExp, within: ParentNode = document): HTMLElement {
  const all = Array.from(within.querySelectorAll<HTMLElement>("button, a, label"));
  const words = (el: HTMLElement) => [el.textContent?.trim() ?? "", el.getAttribute("aria-label") ?? ""];
  const hit = all.find((el) => words(el).some((w) => (typeof name === "string" ? w === name : name.test(w))));
  if (!hit) throw new Error(`no control "${String(name)}" in: ${all.map((e) => e.textContent?.trim()).join(" | ")}`);
  return hit;
}

async function click(el: HTMLElement, ms = 1500) {
  await act(async () => el.click());
  await wait(ms);
}

function type(el: Element | null, value: string) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error("not a text box");
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function field(label: string | RegExp): HTMLInputElement | HTMLTextAreaElement {
  const l = Array.from(document.querySelectorAll<HTMLLabelElement>("label[for]")).find((x) => (typeof label === "string" ? x.textContent?.trim() === label : label.test(x.textContent ?? "")));
  const el = l?.htmlFor ? document.getElementById(l.htmlFor) : null;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error(`no field ${String(label)}`);
  return el;
}

async function pick(name: string, option: string) {
  const g = Array.from(document.querySelectorAll<HTMLElement>('[role="radiogroup"]')).find((r) => document.getElementById(r.getAttribute("aria-labelledby") ?? "")?.textContent?.trim() === name);
  const opt = Array.from(g?.querySelectorAll("label") ?? []).find((l) => l.querySelector(".st-s-pick__label")?.textContent?.trim() === option);
  if (!opt) throw new Error(`no option ${option} in ${name}`);
  await click(opt.querySelector("input") as HTMLElement, 50);
}

const png = (name: string, size = 3000) => new File([new Uint8Array(size)], name, { type: "image/png" });
const jobCards = () => Array.from(document.querySelectorAll<HTMLElement>(".st-s-jobs .st-djc"));
const jobOf = (title: string) => jobCards().find((c) => c.querySelector(".st-djc__name")?.textContent === title)!;
const goButton = () => document.querySelector<HTMLElement>(".st-s-design__go")!;

/** Starts a job the way the screens do (the mock answers after its small delay). */
async function startJob(design: Parameters<StoriesApi["createVehicleDraft"]>[1]) {
  const made = api.createVehicleDraft("stories", design);
  await vi.advanceTimersByTimeAsync(200);
  return made;
}

describe("Designs on Characters", () => {
  it("shows every job above the cast (persons, vehicles, redesigns) with its stage word; nothing when there is none", async () => {
    history.replaceState(null, "", "/stories/characters");
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    expect(document.querySelector(".st-s-jobs")).toBeNull();
    await act(async () => root.unmount());
    host.remove();
    await startJob({ design: { kind: "person", description: "a brave girl with a red hat" } });
    await startJob({ design: { kind: "car", description: "a red hatchback", count: 3 }, name: "Rosso Two" });
    await startJob({ design: { kind: "person", description: "a blue cap", characterId: C.pip } });
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    const section = document.querySelector(".st-s-jobs")!;
    expect(section.querySelector("h2")?.textContent).toBe("Designs");
    // Above the cast.
    expect(section.compareDocumentPosition(document.querySelector(".st-s-cast")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(jobCards().map((c) => c.querySelector(".st-djc__name")?.textContent).sort()).toEqual(["New character", "Pip", "Rosso Two"]);
    expect(jobOf("Rosso Two").dataset.kind).toBe("car");
    for (const card of jobCards()) {
      expect(card.dataset.status).toBe("designing");
      expect(card.querySelector('[role="progressbar"]')).not.toBeNull();
      expect(card.querySelector(".st-djc__tags")?.textContent).toMatch(/Waiting|Looking|Drawing|Checking/);
      expect(control(/^Cancel /, card)).toBeTruthy();
    }
    // A redesign's card opens its character's page with ?draft=; a new one its own page.
    const pipJob = store.vehicleDrafts.find((d) => d.characterId === C.pip)!;
    expect(jobOf("Pip").querySelector("a")!.getAttribute("href")).toBe(`/stories/characters/${C.pip}?draft=${pipJob.draftId}`);
    const car = store.vehicleDrafts.find((d) => d.name === "Rosso Two")!;
    expect(jobOf("Rosso Two").querySelector("a")!.getAttribute("href")).toBe(`/stories/vehicles/draft/${car.draftId}`);
    // Watched until it is finished: Ready, with Open.
    await until(6);
    expect(jobOf("Rosso Two").dataset.status).toBe("ready");
    expect(control(/^Open Rosso Two$/).getAttribute("href")).toBe(`/stories/vehicles/draft/${car.draftId}`);
    // The cast list itself is unchanged (nothing is saved yet).
    expect(document.querySelectorAll(".st-s-cast__card")).toHaveLength(store.characters.length);
  });

  it("Vehicles keeps its own vehicle jobs only (not a person's, not a redesign's)", async () => {
    await startJob({ design: { kind: "person", description: "a brave girl" } });
    await startJob({ design: { kind: "car", description: "a red hatchback", count: 3 }, name: "Rosso Two" });
    await startJob({ design: { kind: "car", description: "make it blue", characterId: characters.SEED_CAR_ID } });
    await show(<CarsScreen {...page({ name: "cars" })} />);
    // §67: the same card as on Characters (its stage word, its percent, Cancel).
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".st-djc"));
    expect(cards.map((c) => c.querySelector(".st-djc__name")?.textContent)).toEqual(["Rosso Two"]);
    expect(cards[0]!.querySelector(".st-djc__pct")?.textContent).toMatch(/^\d{1,2}%$/);
    expect(control("Cancel Rosso Two")).toBeTruthy();
  });

  it("Cancel stops a running job at once (Stopped, its line), Try again runs it again", async () => {
    const cancel = vi.spyOn(api, "cancelVehicleDraft");
    const redo = vi.spyOn(api, "redesignVehicleDraft");
    await startJob({ design: { kind: "car", description: "a red hatchback", count: 3 }, name: "Rosso Two" });
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    await click(control("Cancel Rosso Two"), 50);
    expect(jobOf("Rosso Two").dataset.status).toBe("failed");
    expect(jobOf("Rosso Two").textContent).toContain("Stopped. Tap Try again.");
    await wait(500);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(store.vehicleDrafts[0]!.status).toBe("failed");
    await click(control("Try again", jobOf("Rosso Two")), 500);
    expect(redo).toHaveBeenCalledTimes(1);
    expect(jobOf("Rosso Two").dataset.status).toBe("designing");
    await until(6);
    expect(jobOf("Rosso Two").dataset.status).toBe("ready");
  });

  it("Delete while it runs takes the card away and ends its task", async () => {
    const made = await startJob({ design: { kind: "person", description: "a brave girl" }, name: "Mia" });
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    // A failed job has Delete; a running one is stopped first (Cancel), then deleted.
    await click(control("Cancel Mia"), 500);
    await click(control("Delete Mia"), 500);
    expect(document.querySelector(".st-s-jobs")).toBeNull();
    expect(store.vehicleDrafts).toHaveLength(0);
    expect(store.tasks.find((t) => t.taskId === made.taskId)?.status).toBe("failed");
  });

  it("a job that fails says its line, with Try again and Delete", async () => {
    await startJob({ design: { kind: "person", description: "fail please" }, name: "Oops" });
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    await until(6);
    const card = jobOf("Oops");
    expect(card.dataset.status).toBe("failed");
    expect(card.querySelector(".st-djc__line--bad")?.textContent).toBe("The helper stopped. Tap Try again.");
    expect(control("Try again", card).className).toContain("st-btn--main");
    expect(control("Delete Oops", card)).toBeTruthy();
  });
});

describe("a new person's Design it", () => {
  it("makes one job for a double tap, takes the editor's name, and lands on Characters", async () => {
    const start = vi.spyOn(api, "createVehicleDraft");
    await show(<CharactersScreen {...page({ name: "character_new" })} />);
    await click(control("Design with AI"), 50);
    type(field("What is your character like?"), "a brave girl with a red hat");
    await pick("Make your character", "Name and personality");
    type(field("Name"), "  Mia  ");
    await act(async () => {
      goButton().click();
      goButton().click();
    });
    await wait(500);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![1]).toEqual({ design: { kind: "person", description: "a brave girl with a red hat" }, name: "Mia" });
    expect(location.pathname).toBe("/stories/characters");
    expect(store.vehicleDrafts).toHaveLength(1);
  });

  it("its own page puts the person it made in the editor (one person, as the API makes for a person)", async () => {
    const made = await startJob({ design: { kind: "person", description: "a brave girl with a red hat" }, name: "Mia" });
    await until(5);
    await show(<CarsScreen {...page({ name: "car_draft", draftId: made.draftId })} />);
    expect(store.vehicleDrafts[0]!.options).toHaveLength(1);
    expect(field("Name").value).toBe("Mia");
  });
});

describe("photos still sending when Design it is tapped", () => {
  async function newVehicle() {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
  }

  async function addFiles(files: File[]) {
    const input = document.querySelector<HTMLInputElement>('.st-s-photos input[type="file"]')!;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  it("waits with the Reload animation and one line, then starts by itself", async () => {
    const start = vi.spyOn(api, "createVehicleDraft");
    await newVehicle();
    await addFiles([png("front.png"), png("side.png")]);
    await act(async () => goButton().click());
    await wait(10);
    expect(start).not.toHaveBeenCalled();
    expect(goButton().getAttribute("aria-label")).toBe("Sending photos");
    expect(goButton().querySelector(".update-bar__spark")).not.toBeNull();
    expect(text()).toContain(KEEP_OPEN);
    await wait(6000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![1].design.referenceAssetIds).toHaveLength(2);
    // The job is made (the mock answers after its small delay), then the owner lands on its own page (§67).
    await wait(500);
    expect(location.pathname).toBe(`/stories/vehicles/draft/${store.vehicleDrafts[0]!.draftId}`);
  });

  it("Close (a saved vehicle's redesign) calls the wait off: nothing starts when the photos are in", async () => {
    const start = vi.spyOn(api, "createVehicleDraft");
    history.replaceState(null, "", `/stories/vehicles/${characters.SEED_CAR_ID}`);
    await show(<CarsScreen {...page({ name: "car", characterId: characters.SEED_CAR_ID })} />);
    await click(control("Design with AI"), 50);
    await addFiles([png("front.png")]);
    await act(async () => goButton().click());
    await wait(10);
    expect(goButton().getAttribute("aria-label")).toBe("Sending photos");
    await click(control("Close"), 10);
    await wait(6000);
    expect(start).not.toHaveBeenCalled();
    expect(location.pathname).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}`);
    expect(store.vehicleDrafts).toHaveLength(0);
  });

  it("a person's picture: Close calls the wait off, and a replacement that did not send never starts with the older picture", async () => {
    const start = vi.spyOn(api, "createVehicleDraft");
    await show(<CharactersScreen {...page({ name: "character_new" })} />);
    await click(control("Design with AI"), 50);
    const pictureInput = () => document.querySelector<HTMLInputElement>("#st-design-file")!;
    const sendPicture = async (f: File) => {
      Object.defineProperty(pictureInput(), "files", { value: [f], configurable: true });
      await act(async () => pictureInput().dispatchEvent(new Event("change", { bubbles: true })));
    };
    // Close while it waits: nothing starts.
    await sendPicture(png("a.png"));
    await act(async () => goButton().click());
    await wait(10);
    expect(goButton().getAttribute("aria-label")).toBe("Sending photos");
    await click(control("Close"), 10);
    await wait(6000);
    expect(start).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/stories/characters/new");
    // Picture A is in; B is dropped on the panel and fails while Design it waits for it.
    await click(control("Design with AI"), 50);
    expect(document.querySelector(".st-s-design__pic")).not.toBeNull();
    vi.spyOn(api, "designUpload").mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error("no")), 500)));
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { files: [png("b.png")], items: [], types: ["Files"] } });
    await act(async () => document.querySelector(".st-s-design")!.dispatchEvent(drop));
    await act(async () => goButton().click());
    await wait(10);
    expect(goButton().getAttribute("aria-label")).toBe("Sending photos");
    await wait(3000);
    expect(start).not.toHaveBeenCalled();
    expect(text()).toContain(PHOTO_FAILED);
    expect(location.pathname).toBe("/stories/characters/new");
  });

  it("stops and says so when a photo did not send", async () => {
    const start = vi.spyOn(api, "createVehicleDraft");
    // The photo fails while Design it waits for it.
    vi.spyOn(api, "designUpload").mockImplementationOnce(() => new Promise((_, no) => setTimeout(() => no(new Error("no")), 500)));
    await newVehicle();
    await addFiles([png("front.png")]);
    await act(async () => goButton().click());
    await wait(10);
    expect(goButton().getAttribute("aria-label")).toBe("Sending photos");
    await wait(6000);
    expect(start).not.toHaveBeenCalled();
    expect(text()).toContain(PHOTO_FAILED);
    expect(text()).not.toContain(KEEP_OPEN);
    expect(goButton().textContent).toBe("Design it");
    // Tapped again with the failed photo still there: the same line, still no job.
    await click(goButton(), 500);
    expect(start).not.toHaveBeenCalled();
    expect(text()).toContain(PHOTO_FAILED);
  });
});

describe("a redesign's job on its character's page", () => {
  it("opened later with ?draft=, shows what changes; Keep as now drops the job", async () => {
    const made = await startJob({ design: { kind: "person", description: "a blue cap", characterId: C.pip } });
    await until(5);
    await show(<CharactersScreen {...page({ name: "character", characterId: C.pip, draft: made.draftId })} />);
    expect(text()).toContain("What changes:");
    await click(control("Keep Pip as now"), 500);
    expect(text()).not.toContain("What changes:");
    expect(store.vehicleDrafts).toHaveLength(0);
  });

  it("found again without ?draft= while it runs; its card is on the page, and Design it waits for it", async () => {
    await startJob({ design: { kind: "person", description: "a blue cap", characterId: C.pip } });
    await show(<CharactersScreen {...page({ name: "character", characterId: C.pip })} />);
    expect(document.querySelector(".st-s-jobs__one .st-djc")?.getAttribute("data-status")).toBe("designing");
    await click(control("Design with AI"), 50);
    expect(control("Designing…").getAttribute("aria-disabled")).toBe("true");
    await until(6);
    expect(text()).toContain("What changes:");
  });

  it("Design it again over a ready proposal deletes the older job (no leftover Ready card)", async () => {
    const first = await startJob({ design: { kind: "person", description: "a blue cap", characterId: C.pip } });
    await until(5);
    await show(<CharactersScreen {...page({ name: "character", characterId: C.pip, draft: first.draftId })} />);
    expect(text()).toContain("What changes:");
    await click(control("Design with AI"), 50);
    type(field(/What should Pip look like/), "a red scarf");
    await click(goButton(), 1000);
    expect(store.vehicleDrafts.map((d) => d.draftId)).not.toContain(first.draftId);
    expect(store.vehicleDrafts.filter((d) => d.characterId === C.pip)).toHaveLength(1);
  });

  it("deleting the character takes its jobs with it (a running one's task ends)", async () => {
    // A person in no story (every seeded one is in one being made, which the delete refuses).
    const free = { ...structuredClone(store.characters.find((c) => c.characterId === C.pip)!), characterId: "free-person", name: "Free" };
    store.characters.push(free);
    const made = await startJob({ design: { kind: "person", description: "a blue cap", characterId: free.characterId } });
    const other = await startJob({ design: { kind: "person", description: "a brave girl" } });
    await act(async () => {
      const gone = api.deleteCharacter("stories", free.characterId);
      await vi.advanceTimersByTimeAsync(500);
      await gone;
    });
    expect(store.vehicleDrafts.map((d) => d.draftId)).toEqual([other.draftId]);
    expect(store.tasks.find((t) => t.taskId === made.taskId)?.status).toBe("failed");
  });

  it("the job's own page sends a redesign to its character's page", async () => {
    const made = await startJob({ design: { kind: "car", description: "make it blue", characterId: characters.SEED_CAR_ID } });
    history.replaceState(null, "", `/stories/vehicles/draft/${made.draftId}`);
    await show(<CarsScreen {...page({ name: "car_draft", draftId: made.draftId })} />);
    expect(location.pathname + location.search).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}?draft=${made.draftId}`);
  });
});
