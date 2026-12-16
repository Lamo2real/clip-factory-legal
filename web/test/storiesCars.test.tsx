// Clips Funded vehicle characters on the web (docs/CONTRACTS.md §45.42, §45.47, §67). New character is for people;
// a new vehicle (Make a vehicle, /stories/vehicles/new, or ?kind=car) is made from photos only (§67, the owner: "just
// paste or attach images, and that's it"): two strips (Outside up to 6, Inside up to 4, 8 in all; drag and drop, paste,
// Remove, one design upload and one PUT each, each photo keeping its side), the model chip and Design it, which sends
// one design of the photos alone and opens the job's own page (its percent). The server saves the vehicle by itself
// when it is ready (Open), or the page offers Keep it (when it could not, and for a job made before §67 with several to
// pick from). A vehicle's page has its big moving drawing, only Sounds (the engine first) and Name, its photos, and
// Design with AI again from its photos, whose Use this saves at once. Vehicles have their own place (Vehicles,
// /stories/vehicles; /stories/cars still opens it): the vehicles only, their design jobs, a big "Make a vehicle" and
// each vehicle's page under it; Characters lists the whole cast, each vehicle with its Vehicle tag. Rendered with the
// mock's own parts (fake timers).
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const puts = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/api/upload.ts", async (load) => {
  const real = await load<typeof import("../src/api/upload.ts")>();
  return {
    ...real,
    putFile: (...args: Parameters<typeof real.putFile>) => {
      puts.count += 1;
      return real.putFile(...args);
    },
  };
});

import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import * as vehicleDrafts from "../src/stories/api/mock/vehicleDrafts.ts";
import type { AiTask, CarInput, Character, CharacterInput, ModelInfo, StoriesApi, StoriesConfig, Workspace } from "../src/stories/api/types.ts";
import type { CarDetail, CarLook } from "../src/stories/engine/types.ts";
import { matchStories, storiesHref, type StoriesPage } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CharactersScreen } = await import("../src/stories/screens/Characters.tsx");
const { CarsScreen } = await import("../src/stories/screens/Cars.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");
const { designOf, designsOf } = await import("../src/stories/studio/Design.tsx");
const { characterProblem, newCar, showFace, seenLine, setDetail, setDetails, toonStep, classicTap, photoShape, CAR_BODY, PLAIN_CALIPER } = await import("../src/stories/studio/looks.ts");
const { changedParts } = await import("../src/stories/studio/Design.tsx");
const { mergeRedesign } = await import("../src/stories/screens/Characters.tsx");
const { resolveDetail, checkCarDetail } = await import("../src/stories/engine/carDetail.ts");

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

function start() {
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
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T12:00:00.000Z"));
  forgetLoaded();
  puts.count = 0;
  start();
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

async function untilTask(seconds = 5) {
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

function group(name: string): HTMLElement {
  const g = Array.from(document.querySelectorAll<HTMLElement>('[role="radiogroup"]')).find((r) => document.getElementById(r.getAttribute("aria-labelledby") ?? "")?.textContent?.trim() === name);
  if (!g) throw new Error(`no pick bar ${name}`);
  return g;
}

const chosen = (name: string) => group(name).querySelector<HTMLInputElement>("input:checked")?.closest("label")?.querySelector(".st-s-pick__label")?.textContent?.trim();

async function pick(name: string, option: string) {
  const opt = Array.from(group(name).querySelectorAll("label")).find((l) => l.querySelector(".st-s-pick__label")?.textContent?.trim() === option);
  if (!opt) throw new Error(`no option ${option}`);
  await click(opt.querySelector("input") as HTMLElement, 50);
}

const png = (name: string, size = 3000) => new File([new Uint8Array(size)], name, { type: "image/png" });

async function addFiles(files: File[]) {
  const input = document.querySelector<HTMLInputElement>('.st-s-photos input[type="file"]')!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

/** Design it on a new vehicle starts a job and moves on: this opens that job's own page once its run is over. */
async function toDraft(seconds = 5) {
  const d = store.vehicleDrafts.at(-1)!;
  await untilTask(seconds);
  await act(async () => root.unmount());
  host.remove();
  await show(<CarsScreen {...page({ name: "car_draft", draftId: d.draftId })} />);
  await wait(2500);
  return store.vehicleDrafts.find((x) => x.draftId === d.draftId) ?? d;
}

/** The vehicle the server saved by itself from the newest job (§67). */
const savedFrom = (d: { savedCharacterId?: string | null }): Character => store.characters.find((c) => c.characterId === d.savedCharacterId)!;

/** The editor's parts, in order. */
const parts = () => Array.from(document.querySelectorAll(".st-s-editor__parts .st-s-pick__label")).map((l) => l.textContent);

const thumbs = () => document.querySelectorAll(".st-s-photos__item");
const cards = () => Array.from(document.querySelectorAll<HTMLElement>(".st-s-caropts .st-s-pick__opt"));

describe("New character is for people; a new vehicle is the photos-only New vehicle (§67)", () => {
  it("New character has no person-or-vehicle tiles and no photo strips: the person editor, as before", async () => {
    await show(<CharactersScreen {...page({ name: "character_new" })} />);
    expect(document.querySelector("h1")?.textContent).toBe("New character");
    expect(document.querySelector(".st-s-kind, .st-s-kindbox")).toBeNull();
    expect(text()).not.toContain("What are you making?");
    expect(document.querySelector(".st-s-photos")).toBeNull();
    expect(parts()).toEqual(["Looks", "Face", "Moves", "Sounds", "Name and personality"]);
    expect(chosen("Shape")).toBe("Bean");
  });

  it("?kind=car opens New vehicle: photos, the model chip and Design it, with no kind, no words, no name and no editor", async () => {
    await show(<CharactersScreen {...page({ name: "character_new", kind: "car" })} />);
    expect(document.querySelector("h1")?.textContent).toBe("New vehicle");
    expect(text()).toContain("Front, side, back. Up to 6.");
    expect(text()).toContain("Seats and dashboard. Up to 4.");
    expect(text()).not.toMatch(/What is it\?|What is it like/);
    expect(document.querySelector("textarea")).toBeNull();
    expect(document.querySelector(".st-s-editor")).toBeNull();
    expect(document.querySelector("#st-editor-name")).toBeNull();
    expect(document.querySelector(".st-s-ai-chip, .st-s-modelmenu, [aria-haspopup]")).not.toBeNull();
    expect(control("Design it").classList.contains("st-btn--main")).toBe(true);
  });
});

describe("the car's photos", () => {
  it("takes 6 and refuses a 7th, removes one, and sends each with one design upload and one PUT", async () => {
    const upload = vi.spyOn(api, "designUpload");
    await show(<CharactersScreen {...page({ name: "character_new", kind: "car" })} />);
    await addFiles(Array.from({ length: 7 }, (_, i) => png(`car-${i + 1}.png`)));
    expect(thumbs()).toHaveLength(6);
    expect(text()).toContain("Up to 6 photos. Remove one first.");
    await wait(5000);
    expect(upload).toHaveBeenCalledTimes(6);
    expect(puts.count).toBe(6);
    expect(upload).toHaveBeenCalledWith("stories", { filename: "car-1.png", contentType: "image/png", size: 3000 });
    expect(document.querySelectorAll(".st-s-photos__item.is-ready")).toHaveLength(6);
    // Full: the file input is never disabled, so a key or a tap on it still says why instead of opening the picker.
    const input = document.querySelector<HTMLInputElement>('.st-s-photos input[type="file"]')!;
    expect(input.disabled).toBe(false);
    expect(input.getAttribute("aria-disabled")).toBe("true");
    const pick = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => input.dispatchEvent(pick));
    expect(pick.defaultPrevented).toBe(true);
    expect(text()).toContain("Up to 6 photos. Remove one first.");
    await click(control("Remove photo 1"), 50);
    expect(thumbs()).toHaveLength(5);
    expect(control("Add photos").getAttribute("aria-disabled")).toBeNull();
  });

  it("a drop adds its pictures and refuses a file that is not one", async () => {
    await show(<CharactersScreen {...page({ name: "character_new", kind: "car" })} />);
    const zone = document.querySelector<HTMLElement>(".st-s-photos__zone")!;
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    const files = [png("front.png"), new File(["hi"], "notes.txt", { type: "text/plain" }), new File([new Uint8Array(2000)], "side.webp", { type: "image/webp" })];
    Object.defineProperty(drop, "dataTransfer", { value: { files, items: [], types: ["Files"] } });
    await act(async () => zone.dispatchEvent(drop));
    expect(thumbs()).toHaveLength(2);
    expect(text()).toContain("Pick a PNG, JPEG or WebP picture.");
    await wait(4000);
    expect(puts.count).toBe(2);
  });

  it("a photo still sending when a vehicle's Design with AI closes keeps sending, and shows ready when it opens again", async () => {
    await show(<CarsScreen {...page({ name: "car", characterId: characters.SEED_CAR_ID })} />);
    await click(control("Design with AI"), 50);
    await addFiles([png("front.png")]);
    expect(document.querySelectorAll(".st-s-photos__item.is-sending")).toHaveLength(1);
    await click(control("Close"), 50);
    expect(document.querySelector(".st-s-photos")).toBeNull();
    await click(control("Design with AI"), 50);
    await wait(3000);
    expect(document.querySelectorAll(".st-s-photos__item.is-ready")).toHaveLength(1);
    expect(text()).not.toContain("Tap to try again");
    expect(puts.count).toBe(1); // sent once, never again
  });

  it("a photo that did not send says Tap to try again, and a tap sends it again", async () => {
    const real = api.designUpload.bind(api);
    let first = true;
    vi.spyOn(api, "designUpload").mockImplementation(async (ws, f) => {
      if (first) {
        first = false;
        throw new Error("offline");
      }
      return real(ws, f);
    });
    await show(<CharactersScreen {...page({ name: "character_new", kind: "car" })} />);
    await addFiles([png("front.png")]);
    await wait(2000);
    expect(text()).toContain("That photo didn't send. Tap it to try again.");
    await click(control(/^Photo 1 didn't send/), 4000);
    expect(document.querySelectorAll(".st-s-photos__item.is-ready")).toHaveLength(1);
  });
});

describe("Vehicles: outside and inside photos, and paste (§45.47)", () => {
  const strip = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(".st-s-photos")).find((p) => p.querySelector(".st-s-field__label")?.textContent?.trim() === label)!;
  const stripThumbs = (label: string) => strip(label).querySelectorAll(".st-s-photos__item");

  async function addTo(label: string, files: File[]) {
    const input = strip(label).querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: files, configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  async function paste(target: EventTarget, files: File[]) {
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { items: [], files } });
    await act(async () => target.dispatchEvent(e));
    return e;
  }

  it("asks no What is it? (§67): the photos alone go, as one design, and the job's page opens", async () => {
    const design = vi.spyOn(api, "createVehicleDraft");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    expect(document.querySelector(".st-s-vkindbox, .st-s-vkind")).toBeNull();
    expect(text()).not.toContain("What is it?");
    expect(text()).toContain("Drop, paste or pick photos.");
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    expect(design.mock.calls[0]![1]).toEqual({ design: { kind: "car", count: 1, referenceAssetIds: [expect.any(String)] } });
    const d = store.vehicleDrafts.at(-1)!;
    expect(location.pathname).toBe(`/stories/vehicles/draft/${d.draftId}`);
    expect(d.autoSave).toBe(true);
  });

  it("has an Outside strip (up to 6) and an Inside strip (up to 4), 8 in all, and sends each photo's side", async () => {
    const design = vi.spyOn(api, "createVehicleDraft");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    expect(text()).toContain("Seats and dashboard. Up to 4.");
    await addTo("Inside", Array.from({ length: 5 }, (_, i) => png(`seat-${i + 1}.png`)));
    expect(stripThumbs("Inside")).toHaveLength(4);
    expect(text()).toContain("Up to 4 inside photos. Remove one first.");
    await addTo("Outside", Array.from({ length: 6 }, (_, i) => png(`out-${i + 1}.png`)));
    // 4 inside leave room for 4 outside: 8 in all.
    expect(stripThumbs("Outside")).toHaveLength(4);
    expect(text()).toContain("Up to 8 photos. Remove one first.");
    await wait(8000);
    expect(document.querySelectorAll(".st-s-photos__item.is-ready")).toHaveLength(8);
    await click(control("Remove inside photo 1"), 50);
    await click(control("Remove inside photo 1"), 50);
    expect(stripThumbs("Inside")).toHaveLength(2);
    await click(control("Design it"), 250);
    const body = design.mock.calls[0]![1].design;
    expect(body.referenceAssetIds).toHaveLength(6);
    // Outside first, then inside, in the same order as the ids.
    expect(body.referenceSides).toEqual(["outside", "outside", "outside", "outside", "inside", "inside"]);
    expect(body.count).toBe(1);
  });

  it("a paste adds photos: on the page to the strip last used (Outside to start), and on a strip to that strip", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    const first = await paste(document.body, [png("screenshot.png")]);
    expect(first.defaultPrevented).toBe(true);
    expect(stripThumbs("Outside")).toHaveLength(1);
    // A paste with no picture (words) is left alone.
    const words = await paste(document.body, []);
    expect(words.defaultPrevented).toBe(false);
    await act(async () => strip("Inside").dispatchEvent(new Event("pointerdown", { bubbles: true })));
    await paste(document.body, [png("dash.png")]);
    expect(stripThumbs("Inside")).toHaveLength(1);
    expect(stripThumbs("Outside")).toHaveLength(1);
    // A paste that is not a picture says so, like a drop.
    await paste(document.body, [new File(["hi"], "notes.txt", { type: "text/plain" })]);
    expect(stripThumbs("Inside")).toHaveLength(1);
    await wait(4000);
    expect(puts.count).toBe(2);
  });

  it("the vehicle saved by itself keeps each photo's side, and its page starts each strip with its own photos", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addTo("Outside", [png("front.png")]);
    await addTo("Inside", [png("seats.png")]);
    await wait(4000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    const saved = savedFrom(d);
    expect(saved.references.map((r) => r.side ?? "outside")).toEqual(["outside", "inside"]);
    expect(saved.references.map((r) => r.assetId)).toEqual(d.photos.map((p) => p.assetId));
    await act(async () => root.render(<ToastProvider><CarsScreen {...page({ name: "car", characterId: saved.characterId })} /></ToastProvider>));
    await wait();
    await click(control("Design with AI"), 50);
    expect(stripThumbs("Outside")).toHaveLength(1);
    expect(stripThumbs("Inside")).toHaveLength(1);
  });
});

describe("Design it: one vehicle from the photos, saved by itself (§67)", () => {
  it("needs a photo, sends one design, shows the job's percent while it runs, then the saved vehicle with Open", async () => {
    const design = vi.spyOn(api, "createVehicleDraft");
    const create = vi.spyOn(api, "createCharacter");
    await show(<CharactersScreen {...page({ name: "character_new", kind: "car" })} />);
    await click(control("Design it"), 50);
    expect(text()).toContain("Add a photo of your vehicle.");
    expect(design).not.toHaveBeenCalled();
    await addFiles([png("front.png"), png("side.png"), png("back.png")]);
    expect(text()).not.toContain("Add a photo of your vehicle.");
    await wait(5000);
    await click(control("Design it"), 250);
    expect(design).toHaveBeenCalledTimes(1);
    const body = design.mock.calls[0]![1];
    expect(Object.keys(body)).toEqual(["design"]);
    expect(Object.keys(body.design).sort()).toEqual(["count", "kind", "referenceAssetIds"]);
    expect(body.design).toEqual({ kind: "car", referenceAssetIds: expect.arrayContaining([expect.any(String)]), count: 1 });
    expect(body.design.referenceAssetIds).toHaveLength(3);
    // a second tap in the same moment never starts a second one
    await click(control(/^(Starting your design|Design it)$/), 50);
    expect(design).toHaveBeenCalledTimes(1);
    // The job's own page while it runs: the big percent, the step, the bar, the photos, Cancel, and that it keeps going.
    const d0 = store.vehicleDrafts.at(-1)!;
    await act(async () => root.unmount());
    host.remove();
    await show(<CarsScreen {...page({ name: "car_draft", draftId: d0.draftId })} />);
    expect(document.querySelector(".st-vdp__pct")?.textContent).toMatch(/^\d{1,2}%$/);
    expect(document.querySelector(".st-vdp__step")?.textContent).toMatch(/^(Waiting for the helper|Looking at your photos.*|Drawing your car|Checking the details)$/);
    expect(document.querySelector('.st-vjob [role="progressbar"]')).not.toBeNull();
    expect(document.querySelectorAll(".st-vdp__photos img")).toHaveLength(3);
    expect(text()).toContain("You can leave. It keeps going.");
    expect(control("Cancel")).toBeTruthy();
    // Nothing to name, no editor.
    expect(document.querySelector(".st-s-editor")).toBeNull();
    const first = Number(document.querySelector(".st-vdp__pct")!.textContent!.replace("%", ""));
    await wait(2000);
    expect(Number(document.querySelector(".st-vdp__pct")?.textContent?.replace("%", "") ?? "100")).toBeGreaterThanOrEqual(first);
    await untilTask(6);
    await wait(2500);
    // Done: the server saved it (one vehicle, its photos), the page shows it with one main button, Open.
    const d = store.vehicleDrafts.find((x) => x.draftId === d0.draftId)!;
    expect(d.savedCharacterId).toBeTruthy();
    const saved = savedFrom(d);
    expect(saved).toMatchObject({ kind: "car" });
    expect(saved.references).toHaveLength(3);
    expect(create).not.toHaveBeenCalled();
    expect(document.querySelector(".st-vdp__pct")).toBeNull();
    expect(document.querySelector("h1")?.textContent).toBe(saved.name);
    expect(document.querySelector(".st-vjob__stage canvas[role=img]")).not.toBeNull();
    const open = control(`Open ${saved.name}`);
    expect(open.getAttribute("href")).toBe(`/stories/vehicles/${saved.characterId}`);
    expect(open.classList.contains("st-btn--main")).toBe(true);
    expect(document.querySelectorAll(".st-vjob .st-btn--main")).toHaveLength(1);
    // Make more and Delete job are folded under More. No Design it again on a saved job: its new design would never
    // be saved (a job saves once) nor shown (the page shows the saved vehicle).
    const more = document.querySelector<HTMLDetailsElement>("details.st-vjob__more")!;
    expect(more.open).toBe(false);
    for (const w of ["Make more", "Delete job"]) expect(control(w, more)).toBeTruthy();
    expect(() => control("Design it again")).toThrow();
    // It celebrated once on this device: seen ready.
    const { seenReady } = await import("../src/stories/studio/VehicleDrafts.tsx");
    expect(seenReady(d.draftId)).toBe(true);
  });

  it("Make more adds others to pick from; picking another and Keep it saves that one too (its photos kept), and the first stays", async () => {
    const more = vi.spyOn(api, "redesignVehicleDraft");
    const create = vi.spyOn(api, "createCharacter");
    const keep = vi.spyOn(api, "referenceComplete");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    const first = savedFrom(d);
    await click(control("Make more", document.querySelector<HTMLElement>("details.st-vjob__more")!), 250);
    expect(more.mock.calls[0]![2]).toEqual({ more: true });
    await untilTask(6);
    await wait(2500);
    expect(cards()).toHaveLength(4);
    // Option 1 is the saved one (Open); another one is kept by hand.
    expect(control(`Open ${first.name}`)).toBeTruthy();
    await click(cards()[2]!.querySelector("input") as HTMLElement, 50);
    await click(control("Keep it"), 3000);
    await wait(4000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledTimes(1);
    const made = store.characters.find((c) => c.name === (create.mock.calls[0]![1] as CarInput).name)!;
    expect(made.references).toHaveLength(1);
    expect(location.pathname).toBe(`/stories/vehicles/${made.characterId}`);
    // the job goes with the save; the first vehicle stays
    expect(store.vehicleDrafts.find((x) => x.draftId === d.draftId)).toBeUndefined();
    expect(store.characters.some((c) => c.characterId === first.characterId)).toBe(true);
  });

  it("Delete job keeps the saved vehicle, and asks nothing", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    const saved = savedFrom(d);
    await click(control("Delete job"), 1500);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(store.vehicleDrafts.find((x) => x.draftId === d.draftId)).toBeUndefined();
    expect(store.characters.some((c) => c.characterId === saved.characterId)).toBe(true);
    expect(location.pathname).toBe("/stories/vehicles");
  });

  it("when the server could not save it, the page says so and Keep it saves it with its photos", async () => {
    store.knobs.vehicleSaveFail = true;
    const create = vi.spyOn(api, "createCharacter");
    const keep = vi.spyOn(api, "referenceComplete");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    expect(d.savedCharacterId ?? null).toBeNull();
    expect(text()).toContain(vehicleDrafts.SAVE_PROBLEM);
    const main = control("Keep it");
    expect(main.classList.contains("st-btn--main")).toBe(true);
    await click(main, 3000);
    await wait(4000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledTimes(1);
    expect(location.pathname).toMatch(/^\/stories\/vehicles\/[0-9A-Z]{26}$/);
  });

  it("a job made before §67 (3 to pick from, named) still opens: Pick one, then Keep it saves the picked one", async () => {
    const create = vi.spyOn(api, "createCharacter");
    const old = await (async () => {
      const p = api.createVehicleDraft("stories", { design: { kind: "car", count: 3, description: "a red one" }, name: "Zippy" });
      await wait(1000);
      return p;
    })();
    expect(old.autoSave).toBe(false);
    await untilTask(6);
    await show(<CarsScreen {...page({ name: "car_draft", draftId: old.draftId })} />);
    await wait(2500);
    expect(cards()).toHaveLength(3);
    expect(text()).toContain("Pick one");
    expect(document.querySelector(".st-s-editor")).toBeNull();
    await click(cards()[1]!.querySelector("input") as HTMLElement, 50);
    await click(control("Keep it"), 3000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toMatchObject({ kind: "car", name: "Zippy" });
  });

  it("Keep it on a job whose name is taken since still saves (no Name field here): the name is made unique", async () => {
    const create = vi.spyOn(api, "createCharacter");
    const old = await (async () => {
      const p = api.createVehicleDraft("stories", { design: { kind: "car", count: 3, description: "a red one" }, name: "Zippy" });
      await wait(1000);
      return p;
    })();
    await untilTask(6);
    // a character called "zippy" was made since (the page reads only the names)
    vi.spyOn(api, "listCharacters").mockResolvedValue([{ name: "zippy" } as Character]);
    await show(<CarsScreen {...page({ name: "car_draft", draftId: old.draftId })} />);
    await wait(2500);
    await click(control("Keep it"), 3000);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![1]).toMatchObject({ kind: "car", name: "Zippy 2" });
  });

  it("a saved vehicle that cannot be read just now still shows Open, never Keep it (only a 404 means it is gone)", async () => {
    const read = vi.spyOn(api, "getCharacter").mockRejectedValueOnce(new Error("network"));
    const create = vi.spyOn(api, "createCharacter");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    expect(d.savedCharacterId).toBeTruthy();
    expect(control(/^Open /).getAttribute("href")).toBe(`/stories/vehicles/${d.savedCharacterId}`);
    expect(() => control("Keep it")).toThrow();
    // it is read again a moment later
    await wait(5500);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(control(`Open ${savedFrom(d).name}`)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("ready but not saved yet (the server tries again on the next read): Saving…, never Keep it, and it keeps reading", async () => {
    const create = vi.spyOn(api, "createCharacter");
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const job = store.vehicleDrafts.at(-1)!;
    const real = api.getVehicleDraft.bind(api);
    let held = true;
    vi.spyOn(api, "getVehicleDraft").mockImplementation(async (w, id) => {
      const got = await real(w, id);
      return held && got.status === "ready" ? { ...got, savedCharacterId: null, saveProblem: null } : got;
    });
    await toDraft();
    expect(job.autoSave).toBe(true);
    expect(control("Saving…").getAttribute("aria-disabled")).toBe("true");
    expect(() => control("Keep it")).toThrow();
    held = false;
    await wait(2500);
    expect(control(/^Open /)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("a run that stops says why, with Try again and Delete (no Are you sure?)", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("fail please.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    expect(d.status).toBe("failed");
    expect(control("Try again").classList.contains("st-btn--main")).toBe(true);
    await click(control("Delete"), 1500);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(store.vehicleDrafts.find((x) => x.draftId === d.draftId)).toBeUndefined();
  });

  it("Cancel stops a running job: it says Stopped, with Try again", async () => {
    store.knobs = { vehicleSeconds: 30 };
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d0 = store.vehicleDrafts.at(-1)!;
    await act(async () => root.unmount());
    host.remove();
    await show(<CarsScreen {...page({ name: "car_draft", draftId: d0.draftId })} />);
    await click(control("Cancel"), 1500);
    expect(store.vehicleDrafts.find((x) => x.draftId === d0.draftId)!.status).toBe("failed");
    expect(control("Try again")).toBeTruthy();
    expect(document.querySelector(".st-vdp__pct")).toBeNull();
  });
});

describe("a vehicle's page (§67)", () => {
  it("has its big moving drawing, only Sounds (the engine first) and Name; Save changes renames it and keeps its looks", async () => {
    const put = vi.spyOn(api, "putCharacter");
    const before = structuredClone(store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!) as Character & CarInput;
    await show(<CarsScreen {...page({ name: "car", characterId: characters.SEED_CAR_ID })} />);
    expect(document.querySelector(".st-s-editor__preview canvas[role=img]")).not.toBeNull();
    expect(parts()).toEqual(["Sounds", "Name"]);
    expect(document.querySelector(".st-eng-card")).not.toBeNull();
    expect(text()).toContain("has no voice");
    expect(text()).not.toMatch(/Try a move|Drawing|Paint|Wheels|Eyes on the windscreen/);
    await pick("Your vehicle", "Name");
    expect(text()).not.toMatch(/Personality|What they look like|Traits/);
    type(field("Name"), "Rossa");
    await click(control("Save changes"));
    const sent = put.mock.calls[0]![2] as CarInput;
    expect(sent.name).toBe("Rossa");
    expect(sent.car).toEqual(before.car);
    // Its photos and AI picture are on the page, not inside the editor.
    expect(document.querySelector(".st-s-carpage__more section.st-s-refs--vehicle")).not.toBeNull();
    expect(document.querySelector(".st-s-editor .st-s-refs")).toBeNull();
  });

  it("a saved vehicle's page keeps pictures in Outside and Inside strips, and an inside one added there keeps its side", async () => {
    const upload = vi.spyOn(api, "referenceUpload");
    await show(<CarsScreen {...page({ name: "car", characterId: characters.SEED_CAR_ID })} />);
    const refs = document.querySelector<HTMLElement>("section.st-s-refs--vehicle")!;
    expect(refs).not.toBeNull();
    const strips = Array.from(refs.querySelectorAll<HTMLElement>(".st-s-refs__strip"));
    expect(strips.map((x) => x.querySelector(".st-s-refs__side")?.textContent)).toEqual(["Outside", "Inside"]);
    expect(strips.every((x) => x.classList.contains("st-drop-host"))).toBe(true);
    expect(refs.textContent).toContain("Seats and dashboard. Up to 4.");
    const input = strips[1]!.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [png("dash.png")], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await wait(4000);
    expect(upload.mock.calls[0]![2]).toEqual({ filename: "dash.png", contentType: "image/png", size: 3000, side: "inside" });
    const saved = store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!;
    expect(saved.references.filter((r) => r.side === "inside")).toHaveLength(1);
    const inside = Array.from(document.querySelectorAll<HTMLElement>(".st-s-refs__strip"))[1]!;
    expect(inside.querySelectorAll(".st-s-refs__item")).toHaveLength(1);
  });

  it("redesigns it from its own photos (no words), and an older link under Characters moves to Vehicles; Use this saves at once", async () => {
    const put = vi.spyOn(api, "putCharacter");
    await show(<CharactersScreen {...page({ name: "character", characterId: characters.SEED_CAR_ID })} />);
    expect(location.pathname).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}`);
    const back = control(/Vehicles$/);
    expect(back.getAttribute("href")).toBe("/stories/vehicles");
    const design = vi.spyOn(api, "createVehicleDraft");
    await click(control("Design with AI"), 50);
    expect(document.querySelector(".st-s-design textarea")).toBeNull();
    await click(control("Design it"), 50);
    expect(text()).toContain("Add a photo of your vehicle.");
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    // §66: a redesign job of this vehicle (the server names it), shown on this page while it runs.
    expect(design.mock.calls[0]![1]).toEqual({ design: { kind: "car", count: 3, referenceAssetIds: [expect.any(String)], characterId: characters.SEED_CAR_ID } });
    expect(location.pathname).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}`);
    expect(document.querySelector(".st-s-jobs__one .st-djc")?.getAttribute("data-kind")).toBe("car");
    await untilTask(6);
    expect(cards()).toHaveLength(3);
    expect(cards().every((c) => c.textContent?.includes("Rosso"))).toBe(true);
    const box = document.querySelector<HTMLElement>(".st-s-redesign")!;
    expect(box.textContent).toContain("What changes:");
    expect(box.textContent).toMatch(/Looks/);
    const was = store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!;
    const version = was.version;
    await click(control("Use this", box), 1500);
    // Saved at once (no look editor for a vehicle): the new looks, its version checked.
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![2]).toMatchObject({ kind: "car", version });
    const now = store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!;
    expect(now.version).toBe(version + 1);
    expect(document.querySelector(".st-s-redesign")).toBeNull();
    expect(text()).not.toContain("is in the editor");
  });

  it("Use this when the vehicle changed somewhere else says so with Reload", async () => {
    await show(<CarsScreen {...page({ name: "car", characterId: characters.SEED_CAR_ID })} />);
    await click(control("Design with AI"), 50);
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    await untilTask(6);
    // changed elsewhere meanwhile
    store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!.version += 1;
    await click(control("Use this", document.querySelector<HTMLElement>(".st-s-redesign")!), 1500);
    expect(text()).toContain("was changed somewhere else. Tap Reload");
    await click(control("Reload"), 1500);
    expect(text()).not.toContain("was changed somewhere else");
  });
});

describe("Vehicles: the vehicles' own place, and the vehicles in Characters", () => {
  const castCards = () => Array.from(document.querySelectorAll<HTMLAnchorElement>("a.st-s-cast__card"));
  const castNames = () => castCards().map((c) => c.querySelector(".st-s-cast__name")?.textContent);

  it("has its addresses: /stories/vehicles, /stories/vehicles/new and /stories/vehicles/{id}, and /stories/cars… still opens them", () => {
    expect(matchStories("/stories/vehicles", "")).toEqual({ name: "cars" });
    expect(matchStories("/stories/vehicles/new", "")).toEqual({ name: "car_new" });
    expect(matchStories(`/stories/vehicles/${characters.SEED_CAR_ID}`, "")).toEqual({ name: "car", characterId: characters.SEED_CAR_ID });
    expect(matchStories("/stories/cars/new/more", "").name).toBe("not_found");
    expect(matchStories("/stories/vehicles/new/more", "").name).toBe("not_found");
    // Old links: the same pages, and every link the app makes is the Vehicles address.
    expect(matchStories("/stories/cars", "")).toEqual({ name: "cars" });
    expect(matchStories("/stories/cars/new", "")).toEqual({ name: "car_new" });
    expect(matchStories(`/stories/cars/${characters.SEED_CAR_ID}`, "")).toEqual({ name: "car", characterId: characters.SEED_CAR_ID });
    expect(storiesHref(matchStories("/stories/cars", ""))).toBe("/stories/vehicles");
    for (const path of ["/stories/vehicles", "/stories/vehicles/new", `/stories/vehicles/${characters.SEED_CAR_ID}`]) expect(storiesHref(matchStories(path, ""))).toBe(path);
  });

  it("Characters lists the people and the vehicles, each with its Vehicle tag and its own page, and one Make a vehicle", async () => {
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    expect(document.querySelector("h1")?.textContent).toBe("Characters");
    expect(castNames()).toEqual(["Bolt", "Dash", "Nana Rose", "Pip", "Rosso"]);
    const card = castCards().find((c) => c.textContent?.includes("Rosso"))!;
    expect(card.getAttribute("href")).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}`);
    // §101 S15: the card's tags are the reel's mono tags; the first still says Vehicle.
    expect(card.querySelector(".st-reel-tag")?.textContent).toBe("Vehicle");
    expect(card.querySelector("canvas[role=img]")).not.toBeNull();
    expect(castCards().find((c) => c.textContent?.includes("Pip"))!.getAttribute("href")).toBe(`/stories/characters/${C.pip}`);
    const make = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).filter((a) => a.textContent?.trim() === "Make a vehicle");
    expect(make).toHaveLength(1);
    expect(make[0]!.getAttribute("href")).toBe("/stories/vehicles/new");
    expect(text()).not.toContain("in Cars");
  });

  it("Vehicles lists the vehicles only, each opening its own page, with one big Make a vehicle", async () => {
    await show(<CarsScreen {...page({ name: "cars" })} />);
    expect(document.querySelector("h1")?.textContent).toBe("Vehicles");
    expect(castNames()).toEqual(["Rosso"]);
    const card = castCards()[0]!;
    expect(card.getAttribute("href")).toBe(`/stories/vehicles/${characters.SEED_CAR_ID}`);
    // §101 S15: the card's tags are the reel's mono tags; the first still says Vehicle.
    expect(card.querySelector(".st-reel-tag")?.textContent).toBe("Vehicle");
    expect(card.querySelector("canvas[role=img]")).not.toBeNull();
    const make = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).filter((a) => a.textContent?.trim() === "Make a vehicle");
    expect(make).toHaveLength(1);
    expect(make[0]!.getAttribute("href")).toBe("/stories/vehicles/new");
  });

  it("with no vehicles Vehicles shows an empty garage with Make a vehicle", async () => {
    store.characters = store.characters.filter((c) => c.characterId !== characters.SEED_CAR_ID);
    await show(<CarsScreen {...page({ name: "cars" })} />);
    expect(text()).toContain("No vehicles yet");
    expect(text()).toContain("Add photos. Tap Make a vehicle.");
    expect(castCards()).toHaveLength(0);
    const make = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).filter((a) => a.textContent?.trim() === "Make a vehicle");
    expect(make.map((a) => a.getAttribute("href"))).toEqual(["/stories/vehicles/new"]);
  });

  it("Make a vehicle is New vehicle under Vehicles: back to Vehicles, the job on the list with its percent, then Ready opening the vehicle", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    expect(document.querySelector(".st-s-kind")).toBeNull();
    expect(document.querySelector("h1")?.textContent).toBe("New vehicle");
    expect(control(/Vehicles$/).getAttribute("href")).toBe("/stories/vehicles");
    expect(text()).toContain("Front, side, back. Up to 6.");
    await addFiles([png("front.png")]);
    await wait(3000);
    await click(control("Design it"), 250);
    const d0 = store.vehicleDrafts.at(-1)!;
    // The owner leaves: the job is on Vehicles, with the same card as Characters (its stage, its percent, Cancel).
    await act(async () => root.unmount());
    host.remove();
    await show(<CarsScreen {...page({ name: "cars" })} />);
    const card = () => document.querySelector<HTMLElement>(`.st-djc[data-kind="car"]`)!;
    expect(card()).not.toBeNull();
    expect(card().querySelector(".st-djc__pct")?.textContent).toMatch(/^\d{1,2}%$/);
    expect(control(/^Cancel /, card())).toBeTruthy();
    expect(document.querySelector(".st-vdc")).toBeNull();
    await untilTask(6);
    await wait(2500);
    const d = store.vehicleDrafts.find((x) => x.draftId === d0.draftId)!;
    const saved = savedFrom(d);
    expect(card().getAttribute("data-status")).toBe("ready");
    expect(card().textContent).toContain("Ready");
    expect(control(/^Open /, card()).getAttribute("href")).toBe(`/stories/vehicles/${saved.characterId}`);
    // The vehicle is a real character now: it is on the list too.
    await act(async () => root.unmount());
    host.remove();
    forgetLoaded();
    await show(<CarsScreen {...page({ name: "cars" })} />);
    expect(castNames()).toContain(saved.name);
    // Its page under Vehicles, back to Vehicles, and Delete goes back there too.
    await act(async () => root.render(<ToastProvider><CarsScreen {...page({ name: "car", characterId: saved.characterId })} /></ToastProvider>));
    await wait();
    expect(control(/Vehicles$/).getAttribute("href")).toBe("/stories/vehicles");
    await click(control("Delete"), 50);
    await click(control("Delete", document.querySelector<HTMLElement>('[role="dialog"]')!), 2000);
    expect(location.pathname).toBe("/stories/vehicles");
  });
});

describe("the car's words and checks", () => {
  it("designsOf reads every option, designOf the first; a car fills out with no voice", () => {
    const car = newCar();
    const task = { result: { character: { ...car, name: "A" }, characters: [{ ...car, name: "A" }, { kind: "car", name: "B", car: { paint: "#2f6fb5" }, voice: { style: "babble", noises: ["gasp"], sfx: ["honk"] } }] } } as unknown as AiTask;
    const all = designsOf(task);
    expect(all.map((c) => c.name)).toEqual(["A", "B"]);
    const b = all[1] as CarInput;
    expect(b.car).toMatchObject({ paint: "#2f6fb5", body: "hatchback", wheels: { style: "alloy" } });
    expect(b.voice).toEqual({ style: "none", pitch: 1, noises: [], sfx: ["honk"] });
    expect(b.expressions).toEqual(["neutral"]);
    expect(designOf(task)?.name).toBe("A");
    // An older answer with only `character` is one option.
    expect(designsOf({ result: { character: { ...car, name: "Solo" } } } as unknown as AiTask).map((c) => c.name)).toEqual(["Solo"]);
  });

  it("characterProblem knows a car's rules, and showFace keeps a car with no face neutral", () => {
    const car = { ...newCar(), name: "Rosso" };
    expect(characterProblem(car)).toBeNull();
    expect(characterProblem({ ...car, name: " " })).toBe("Give your vehicle a name.");
    expect(characterProblem({ ...car, expressions: ["neutral", "happy", "sad"] })).toBe("A car with no face keeps only the neutral face.");
    const eyes: CarInput = { ...car, car: { ...car.car, face: { ...car.car.face, eyes: "headlights" } }, expressions: ["neutral", "happy"] };
    expect(characterProblem(eyes)).toBe("Pick at least 3 faces.");
    expect(characterProblem({ ...eyes, expressions: ["neutral", "happy", "proud"] })).toBeNull();
    expect(characterProblem({ ...car, voice: { ...car.voice, style: "babble" } })).toBe("A car has no voice. Pick its sounds instead.");
    expect(showFace({ ...car, expressions: ["neutral", "happy"] })).toBe("neutral");
    expect(showFace({ ...eyes, expressions: ["neutral", "happy", "proud"] })).toBe("happy");
    const person: CharacterInput = store.characters.find((c) => c.characterId === C.pip)!;
    expect(characterProblem(person)).toBeNull();
  });

  it("the mock refuses what the API refuses", async () => {
    // The mock waits a little like a network: the fake clock moves it on.
    const settle = async <T,>(p: Promise<T>): Promise<T> => {
      const out = p.then((v) => ({ v }), (e: unknown) => ({ e }));
      await vi.advanceTimersByTimeAsync(1000);
      const r = await out;
      if ("e" in r) throw r.e;
      return r.v;
    };
    const refused = async (p: Promise<unknown>) => {
      try {
        await settle(p);
      } catch (e) {
        return e as { status: number; message: string };
      }
      throw new Error("not refused");
    };
    const car = { ...newCar(), name: "Zippy" };
    expect((await refused(api.createCharacter("stories", { ...car, voice: { ...car.voice, style: "hum" } }))).message).toBe("A car has no voice. Pick its sounds instead.");
    expect((await refused(api.createCharacter("stories", { ...car, expressions: ["neutral", "happy", "sad"] }))).message).toBe("A car with no face keeps only the neutral face.");
    expect((await refused(api.designCharacter("stories", { kind: "car" }))).message).toBe("Add a photo of your vehicle, or say what it is like.");
    expect((await refused(api.designCharacter("stories", { kind: "car", referenceAssetIds: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] }))).message).toBe("Pick up to 8 photos.");
    expect((await refused(api.designCharacter("stories", { kind: "car", referenceAssetIds: ["a", "b"], referenceSides: ["outside"] }))).message).toBe("referenceSides must be outside or inside, one for each photo.");
    expect(
      (await refused(api.designCharacter("stories", { kind: "car", referenceAssetIds: ["a", "b", "c", "d", "e"], referenceSides: ["inside", "inside", "inside", "inside", "inside"] }))).message,
    ).toBe("Pick up to 4 inside photos.");
    expect(
      (await refused(api.designCharacter("stories", { kind: "car", referenceAssetIds: ["a", "b", "c", "d", "e", "f", "g"], referenceSides: ["outside", "outside", "outside", "outside", "outside", "outside", "outside"] }))).message,
    ).toBe("Pick up to 6 photos.");
    expect((await refused(api.designCharacter("stories", { kind: "car", vehicle: "rocket" } as never))).message).toBe("Pick a car, truck, bus, motorbike, plane or boat.");
    expect((await refused(api.designCharacter("stories", { kind: "person", description: "x", referenceAssetIds: ["a"], referenceSides: ["inside"] }))).message).toBe("Inside photos are for a vehicle only.");
    expect((await refused(api.createCharacter("stories", { ...car, kind: "boat" } as never))).message).toBe("Pick a person or a vehicle.");
    expect((await refused(api.designCharacter("stories", { kind: "person", characterId: characters.SEED_CAR_ID, description: "x" }))).message).toBe("Keep the same kind: this character is a car.");
    expect((await refused(api.designCharacter("stories", { description: "x", count: 5 }))).message).toBe("count must be 1 to 4.");
    const made = await settle(api.createCharacter("stories", car));
    expect(made).toMatchObject({ kind: "car", name: "Zippy", voice: { style: "none", pitch: 1 } });
    expect(made.look).toBeUndefined();
  });
});

// ---------- Realistic vehicles (CONTRACTS §45.48): the detail stays; §67 takes its switch out of the editor ----------

describe("Realistic vehicles (§45.48) after §67", () => {
  const OPEN_TWO_SEATER = characters.OPEN_TWO_SEATER;
  const label = (list: { value: string; label: string }[], id: string) => list.find((o) => o.value === id)!.label;
  /** The seeded vehicle, made the owner's measured one (a saved vehicle with `detail`), or a plain one. */
  function rosso(car?: CarLook): string {
    const c = store.characters.find((x) => x.characterId === characters.SEED_CAR_ID)!;
    if (car) c.car = structuredClone(car);
    return c.characterId;
  }
  const groups = () => Array.from(document.querySelectorAll<HTMLElement>('[role="radiogroup"]')).map((r) => document.getElementById(r.getAttribute("aria-labelledby") ?? "")?.textContent?.trim());

  it("a vehicle's page has no Drawing, Roof, Cartoon, Brakes or More details; saving its name keeps its detail whole", async () => {
    rosso(OPEN_TWO_SEATER);
    const put = vi.spyOn(api, "putCharacter");
    await show(<CharactersScreen {...page({ name: "character", characterId: characters.SEED_CAR_ID })} />);
    for (const g of ["Drawing", "Roof", "Cartoon", "Brakes", "Brake colour", "Shape", "Wheels", "Try a move"]) expect(groups()).not.toContain(g);
    expect(Array.from(document.querySelectorAll("details.st-s-tech summary")).map((x) => x.textContent)).not.toContain("More details");
    await pick("Your vehicle", "Name");
    type(field("Name"), "Rossa");
    await click(control("Save changes"));
    expect((put.mock.calls[0]![2] as CarInput).car.detail).toEqual(OPEN_TWO_SEATER.detail);
  });

  it("an old vehicle with no detail stays without one when saved", async () => {
    rosso();
    const put = vi.spyOn(api, "putCharacter");
    await show(<CharactersScreen {...page({ name: "character", characterId: characters.SEED_CAR_ID })} />);
    await click(control("Save changes"));
    expect("detail" in (put.mock.calls[0]![2] as CarInput).car).toBe(false);
  });

  it("says what it saw in one soft line under the name: labels only, four items at most", async () => {
    rosso(OPEN_TWO_SEATER);
    await show(<CharactersScreen {...page({ name: "character", characterId: characters.SEED_CAR_ID })} />);
    expect(document.querySelector(".st-s-editor__seen")?.textContent).toBe("Open top · Centre stripe · Yellow brakes · 5 double spokes");
    expect(seenLine(OPEN_TWO_SEATER)).toBe("Open top · Centre stripe · Yellow brakes · 5 double spokes");
    expect(seenLine(newCar().car)).toBe("");
    expect(seenLine({ ...newCar().car, detail: { v: 1 } })).toBe("5 spokes");
    const busy: CarDetail = { v: 1, roof: { type: "targa" }, stripe: { layout: "side" }, brakes: { caliper: "#c8102e" }, wheels: { shape: "turbine", spokes: 9 }, lights: { front: { shape: "swept" } }, finish: "matte", rear: { spoiler: "wing" } };
    expect(seenLine({ ...newCar().car, detail: busy }).split(" · ")).toEqual(["Targa", "Side stripe", "Red brakes", "9 fan blades"]);
    // labels and colour names only: plain words, and a number only for the spokes
    expect(seenLine(OPEN_TWO_SEATER).split(" · ").every((item) => /^(\d+ )?[A-Za-z ]+$/.test(item))).toBe(true);
  });

  it("photoShape names the photo's outline only when the body left it", () => {
    expect(photoShape({ ...OPEN_TWO_SEATER, body: "suv" })).toBe(label(CAR_BODY, "sports"));
    expect(photoShape(OPEN_TWO_SEATER)).toBeNull();
    expect(photoShape(newCar().car)).toBeNull();
  });

  it("a redesign says Looks details and Looks inside, and Use this takes the new detail whole", () => {
    const now = { ...newCar(), name: "Rosso" };
    const next: CarInput = { ...now, car: { ...now.car, detail: OPEN_TWO_SEATER.detail, interior: { seat: "#3a3f4b", dash: "#23262e" } } };
    const { changed } = changedParts(now, next);
    expect(changed.find((c) => c.part === "looks")?.detail).toBe("details, inside");
    expect(changedParts(now, now).changed).toEqual([]);
    expect(changedParts(next, { ...next, car: { ...next.car, detail: { ...OPEN_TWO_SEATER.detail!, finish: "matte" as const } } }).changed[0]!.detail).toBe("details");
    // the owner's own unsaved paint stays; the detail goes in whole
    const mine: CarInput = { ...now, car: { ...now.car, paint: "#2f6fb5" } };
    const merged = mergeRedesign(mine, now, next) as CarInput;
    expect(merged.car.paint).toBe("#2f6fb5");
    expect(merged.car.detail).toEqual(OPEN_TWO_SEATER.detail);
    // a redesign that drops the detail takes the key away (not leaves it empty)
    const back = mergeRedesign(merged, next, now) as CarInput;
    expect("detail" in back.car).toBe(false);
    // a redesign that changes nothing in detail leaves the owner's detail alone
    const kept: CarInput = { ...next, car: { ...next.car, detail: { ...OPEN_TWO_SEATER.detail!, finish: "gloss" as const } } };
    expect((mergeRedesign(kept, next, { ...next, car: { ...next.car, paint: "#d8352a" } }) as CarInput).car.detail!.finish).toBe("gloss");
  });

  it("Use this on a redesign keeps the vehicle's engine when the redesign's voice has none", () => {
    const now = { ...newCar(), name: "Rosso" };
    const engine = { sound: "v10" as const, idleRpm: 1000, redlineRpm: 8500, pitch: 1.2 };
    const mine: CarInput = { ...now, voice: { ...now.voice, engine } };
    const next: CarInput = { ...now, voice: { ...now.voice, sfx: ["honk"] } };
    const merged = mergeRedesign(mine, now, next) as CarInput;
    expect(merged.voice.sfx).toEqual(["honk"]);
    expect(merged.voice.engine).toEqual(engine);
    // a redesign that brings its own engine wins
    const theirs = { sound: "v12" as const, idleRpm: 800, redlineRpm: 7000, pitch: 1 };
    expect((mergeRedesign(mine, now, { ...now, voice: { ...now.voice, engine: theirs } }) as CarInput).voice.engine).toEqual(theirs);
  });

  it("the practice design: photos alone give the measured vehicle first, words and Make more do not", async () => {
    const [first, second] = characters.designCars("", 3, 0, 3, [], []);
    expect(first!.car).toEqual(OPEN_TWO_SEATER);
    expect(second!.car.detail).toBeUndefined();
    expect(characters.designCars("my red hatchback", 1, 0, 3, [], [])[0]!.car.detail).toBeUndefined();
    expect(characters.designCars("", 3, 0, 3, [first!.car], [])[0]!.car.detail).toBeUndefined();
    expect(characters.designCars("", 0, 0, 3, [], [])[0]!.car.detail).toBeUndefined();
    expect(characters.designCars("", 3, 0, 3, [], [], null, "bus")[0]!.car.detail).toBeUndefined();
    const mine = { ...newCar(), name: "Rosso" };
    expect(characters.designCars("", 3, 0, 3, [], [], mine).every((c) => c.car.detail === undefined)).toBe(true);
    expect(first!.description).toBe("A grey sports car.");
    // Rosso, the seeded vehicle, stays without one
    expect(store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!.car!.detail).toBeUndefined();
    // a designed vehicle with detail is one the mock accepts, and its sentence reads fine in the editor
    const problems: string[] = [];
    checkCarDetail(first!.car.detail, "car", (m) => problems.push(m));
    expect(problems).toEqual([]);
    expect(resolveDetail(first!.car).open).toBe(true);
  });

  it("the pure helpers: setDetail prunes empty groups, toonStep is the nearest step, classicTap leaves a plain vehicle alone", () => {
    const d: CarDetail = { v: 1, wheels: { shape: "y", spokes: 7 }, stripe: { layout: "centre" } };
    expect(setDetail(d, "wheels.shape", undefined)).toEqual({ v: 1, wheels: { spokes: 7 }, stripe: { layout: "centre" } });
    expect(setDetails(d, [["wheels.shape", undefined], ["wheels.spokes", undefined]])).toEqual({ v: 1, stripe: { layout: "centre" } });
    expect(setDetail({ v: 1 }, "lights.front.shape", "swept")).toEqual({ v: 1, lights: { front: { shape: "swept" } } });
    expect(setDetail({ v: 1 }, "lights.front.shape", undefined)).toEqual({ v: 1 });
    expect(setDetail(d, "toon", 70)).toEqual({ ...d, toon: 70 });
    expect(d).toEqual({ v: 1, wheels: { shape: "y", spokes: 7 }, stripe: { layout: "centre" } });
    expect([0, 10, 14, 16, 30, 49, 51, 70, 100].map(toonStep)).toEqual(["little", "little", "little", "medium", "medium", "medium", "lot", "lot", "lot"]);
    const plain = newCar().car;
    expect(classicTap(plain, { extra: "spoiler" }, ["rear.spoiler"])).toEqual({ extra: "spoiler" });
    expect("detail" in classicTap(plain, { extra: "spoiler" }, ["rear.spoiler"])).toBe(false);
    // the dull grey the Plain brakes write is the engine's own default
    expect(resolveDetail({ ...plain, detail: { v: 1 } }).brakes.caliper).toBe(PLAIN_CALIPER);
  });

  it("the mock refuses what the API refuses about detail: an unknown key, a float, a half profile, a seventh extra", async () => {
    const settle = async <T,>(p: Promise<T>): Promise<T> => {
      const out = p.then((v) => ({ v }), (e: unknown) => ({ e }));
      await vi.advanceTimersByTimeAsync(1000);
      const r = await out;
      if ("e" in r) throw r.e;
      return r.v;
    };
    let n = 0;
    const message = async (car: unknown) => {
      try {
        await settle(api.createCharacter("stories", { ...newCar(), name: `Zippy ${(n += 1)}`, car } as CharacterInput));
      } catch (e) {
        return (e as { status: number; message: string }).message;
      }
      return "accepted";
    };
    const base = newCar().car;
    expect(await message({ ...base, detail: OPEN_TWO_SEATER.detail })).toBe("accepted");
    expect(await message({ ...base, detail: { v: 1 } })).toBe("accepted");
    expect(await message({ ...base, wings: 2 })).toBe("Unknown field: car.wings.");
    expect(await message({ ...base, detail: { v: 1, horn: "loud" } })).toBe("Unknown field: car.detail.horn.");
    expect(await message({ ...base, detail: { v: 1, toon: 1.5 } })).toMatch(/^car\.detail\.toon is 1\.5; use a whole number from 0 to 100\.$/);
    expect(await message({ ...base, detail: { v: 2 } })).toBe("accepted");
    expect(await message({ ...base, detail: { v: 1, profile: { body: "sports", lh: 379 } } })).toMatch(/needs all of its numbers/);
    expect(await message({ ...base, detail: { v: 1, extras: ["antenna", "antenna"] } })).toMatch(/^car\.detail\.extras is /);
    expect(await message({ ...base, detail: { v: 1, finish: "shiny" } })).toMatch(/^car\.detail\.finish is "shiny"; use one of /);
    expect(await message({ ...base, detail: { v: 1, stripe: { color: "#FFAA00" } } })).toMatch(/^car\.detail\.stripe\.color is /);
  });

  it("a new vehicle from photos is saved with the design's detailed drawing and its seen line", async () => {
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    await addFiles([png("front.png"), png("side.png")]);
    await wait(4000);
    await click(control("Design it"), 250);
    const d = await toDraft();
    const saved = savedFrom(d) as Character & CarInput;
    expect(saved.car).toEqual(OPEN_TWO_SEATER);
    await act(async () => root.render(<ToastProvider><CarsScreen {...page({ name: "car", characterId: saved.characterId })} /></ToastProvider>));
    await wait();
    expect(document.querySelector(".st-s-editor__seen")?.textContent).toBe("Open top · Centre stripe · Yellow brakes · 5 double spokes");
  });
});
