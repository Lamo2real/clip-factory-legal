// A vehicle's picture is its own photo (docs/CONTRACTS.md §68, ADR-128): cropped by data (an SVG whose viewBox is the box) (a box of 0..1
// and the aspect the design model saw), on the cast cards (Characters, Vehicles), at the top of a vehicle's page (with
// Change picture when it has 2 or more outside photos) and on its finished design job, always beside the moving
// drawing, never instead of it there. A photo whose shape is not the stored aspect shows whole, never cut. People do
// not change. Rendered with the mock's own parts (fake timers).
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { ApiError } from "../src/api/errors.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import * as vehicleDrafts from "../src/stories/api/mock/vehicleDrafts.ts";
import type { ModelInfo, PhotoPicture, StoriesApi, StoriesConfig, Workspace } from "../src/stories/api/types.ts";
import type { StoriesPage } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { CharactersScreen } = await import("../src/stories/screens/Characters.tsx");
const { CarsScreen } = await import("../src/stories/screens/Cars.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");
const { VehiclePhoto, cropsTo, goodBox, photoLayout } = await import("../src/stories/preview/VehiclePhoto.tsx");

const VERDE = characters.SEED_PHOTO_CAR_ID;
const ROSSO = characters.SEED_CAR_ID;
const PIP = stories.SEED_IDS.characters.pip;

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
  vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
  forgetLoaded();
  store = createStore();
  // Verde (§68): the seeded car with two outside photos and a pick.
  store.knobs = { vehicleSeconds: 3, photoCar: true };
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
  history.replaceState(null, "", "/stories/vehicles");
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

async function show(node: ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<ToastProvider>{node}</ToastProvider>));
  await wait();
}

const page = (p: StoriesPage) => ({ ws: "stories", page: p });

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

const cardOf = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(".st-s-cast__card")).find((c) => c.querySelector(".st-s-cast__name")?.textContent === name)!;

/** The off-screen Image a boxed photo is measured with (jsdom never loads one): the latest made, by its src. */
class ProbeImage {
  static made: ProbeImage[] = [];
  onload: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  src = "";
  constructor() {
    ProbeImage.made.push(this);
  }
}
vi.stubGlobal("Image", ProbeImage);

/** Tells the photo it loaded at this natural size: the off-screen probe when it is boxed, else its own <img>. */
async function loaded(w: number, h: number) {
  const probe = ProbeImage.made.at(-1);
  if (probe?.onload) {
    probe.naturalWidth = w;
    probe.naturalHeight = h;
    await act(async () => probe.onload?.());
    return;
  }
  const img = document.querySelector<HTMLImageElement>("img.st-vphoto__img")!;
  Object.defineProperty(img, "naturalWidth", { value: w, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: h, configurable: true });
  await act(async () => img.dispatchEvent(new Event("load")));
}

/** The photo as shown: the cropped SVG or the whole <img>, by its accessible name. */
const shown = () => document.querySelector<HTMLElement>(".st-vphoto__img")!;
const nameOf = (el: Element | null | undefined) => el?.getAttribute("aria-label") ?? el?.getAttribute("alt");
/** The photo file shown: the <img>'s src, or the cropped SVG's <image> href. */
const srcOf = (el: Element | null | undefined) => el?.getAttribute("src") ?? el?.querySelector("image")?.getAttribute("href");

/** A mock read, its pretend wait played out on the fake clock. */
async function read<T>(p: Promise<T>): Promise<T> {
  await wait(500);
  return p;
}

const PIC: PhotoPicture = { assetId: "a1", url: "data:image/png;base64,AA", box: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, aspect: 1.5, picked: true };

describe("VehiclePhoto: a plain image, cropped by data, never cut wrong", () => {
  it("crops to the box: the frame has the box's shape and the photo's viewBox is the box, nothing overflowing", async () => {
    await show(<VehiclePhoto picture={PIC} name="Verde" size={132} />);
    expect(nameOf(shown())).toBe("Verde, photo");
    expect(shown().getAttribute("role")).toBe("img");
    expect(document.querySelector("canvas")).toBeNull();
    await loaded(1500, 1000);
    const frame = document.querySelector<HTMLElement>(".st-vphoto__frame")!;
    expect(frame.dataset.crop).toBe("on");
    // The photo is drawn 1.5 wide and 1 high; the viewBox is the box on it: x 0.1 × 1.5, y 0.2, w 0.5 × 1.5, h 0.4.
    const svg = document.querySelector<SVGSVGElement>("svg.st-vphoto__img--crop")!;
    const viewBox = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(viewBox.map((n) => Math.round(n * 1e6) / 1e6)).toEqual([0.15, 0.2, 0.75, 0.4]);
    const image = svg.querySelector("image")!;
    expect(image.getAttribute("href")).toBe(PIC.url);
    expect(Number(image.getAttribute("width"))).toBeCloseTo(1.5, 5);
    expect(image.getAttribute("height")).toBe("1");
    expect(document.querySelector("img.st-vphoto__img")).toBeNull(); // no oversized, moved <img> left to overflow
    // The frame has the box's shape, (0.5 × 1500) / (0.4 × 1000) = 1.875, inside the 132 px square: as wide as it.
    const at = photoLayout(PIC, { w: 1500, h: 1000 }, 132, 280);
    expect(at.frame).toBeCloseTo(1.875, 5);
    expect(at.width).toBe(132);
    expect(frame.style.width).toBe("min(100%, 132px)");
    // A tall crop fills the square's height instead; with no size, at most `tall` high.
    expect(photoLayout({ box: { x: 0, y: 0, w: 0.25, h: 1 }, aspect: 1 }, null, 132, 280).width).toBe(33);
    expect(photoLayout(PIC, { w: 1500, h: 1000 }, undefined, 200).width).toBe(375);
  });

  it("shows the whole photo, fitted inside, when the loaded photo's shape is not the stored aspect (a turned phone photo)", async () => {
    await show(<VehiclePhoto picture={PIC} name="Verde" size={132} />);
    await loaded(1000, 1500); // portrait, where the model saw a landscape photo
    const frame = document.querySelector<HTMLElement>(".st-vphoto__frame")!;
    expect(frame.dataset.crop).toBe("off");
    expect(document.querySelector("svg.st-vphoto__img--crop")).toBeNull();
    const img = document.querySelector<HTMLImageElement>("img.st-vphoto__img")!;
    expect(img.getAttribute("alt")).toBe("Verde, photo");
    expect(img.style.width).toBe("");
    const at = photoLayout(PIC, { w: 1000, h: 1500 }, 132, 280);
    expect(at).toMatchObject({ crop: false, view: null });
    expect(at.frame).toBeCloseTo(1000 / 1500, 5);
    expect(at.width).toBe(88);
  });

  it("keeps the measurement when the same photo comes back with a fresh signed url (no flicker into a wrong crop)", async () => {
    await show(<VehiclePhoto picture={PIC} name="Verde" size={132} />);
    await loaded(1000, 1500);
    const frame = () => document.querySelector<HTMLElement>(".st-vphoto__frame")!;
    expect(frame().dataset.crop).toBe("off");
    await act(async () => root.render(<ToastProvider><VehiclePhoto picture={{ ...PIC, url: "data:image/png;base64,AB" }} name="Verde" size={132} /></ToastProvider>));
    expect(frame().dataset.crop).toBe("off"); // same asset: still measured as the turned photo
    await act(async () => root.render(<ToastProvider><VehiclePhoto picture={{ ...PIC, assetId: "a2", url: "data:image/png;base64,AC" }} name="Verde" size={132} /></ToastProvider>));
    expect(frame().dataset.crop).toBe("on"); // another photo: measured again once it loads
  });

  it("shows the whole photo with no box or no aspect, and crops only within 4%", () => {
    expect(cropsTo({ box: null, aspect: 1.5 }, null)).toBe(false);
    expect(cropsTo({ box: PIC.box, aspect: null }, null)).toBe(false);
    expect(cropsTo(PIC, { w: 1500, h: 1000 })).toBe(true);
    expect(cropsTo(PIC, { w: 1550, h: 1000 })).toBe(true); // 3.3% off
    expect(cropsTo(PIC, { w: 1600, h: 1000 })).toBe(false); // 6.7% off
    expect(goodBox({ x: 0.6, y: 0, w: 0.6, h: 1 })).toBe(false);
    expect(goodBox({ x: 0, y: 0, w: 0, h: 1 })).toBe(false);
  });
});

describe("the cast cards (§68)", () => {
  it("Vehicles: a vehicle with a photo picture shows its photo; one without keeps its moving drawing", async () => {
    await show(<CarsScreen {...page({ name: "cars" })} />);
    const verde = cardOf("Verde");
    expect(nameOf(verde.querySelector(".st-vphoto__img"))).toBe("Verde, photo");
    expect(verde.querySelector("canvas")).toBeNull();
    const rosso = cardOf("Rosso");
    expect(rosso.querySelector("canvas[role=img]")).not.toBeNull();
    expect(rosso.querySelector(".st-vphoto")).toBeNull();
  });

  it("Characters: the same for the vehicles, and every person keeps its moving drawing", async () => {
    await show(<CharactersScreen {...page({ name: "characters" })} />);
    expect(cardOf("Verde").querySelector(".st-vphoto__img")).not.toBeNull();
    expect(cardOf("Rosso").querySelector("canvas[role=img]")).not.toBeNull();
    for (const name of ["Pip", "Bolt", "Dash", "Nana Rose"]) {
      expect(cardOf(name).querySelector("canvas[role=img]"), name).not.toBeNull();
      expect(cardOf(name).querySelector(".st-vphoto"), name).toBeNull();
    }
  });
});

describe("a vehicle's page leads with its photo (§68)", () => {
  it("has the photo in a glass card AND the moving drawing below; a person's page has no photo card", async () => {
    await show(<CarsScreen {...page({ name: "car", characterId: VERDE })} />);
    const card = document.querySelector<HTMLElement>("section.st-vphoto-card.st-glass")!;
    expect(card).not.toBeNull();
    expect(nameOf(card.querySelector(".st-vphoto__img"))).toBe("Verde, photo");
    expect(document.querySelector(".st-s-editor__preview canvas[role=img]")).not.toBeNull();
    // The photo card comes before the editor.
    expect(card.compareDocumentPosition(document.querySelector(".st-s-editor")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Its photos and the AI picture card stay where they were.
    expect(document.querySelector(".st-s-carpage__more section.st-s-refs--vehicle")).not.toBeNull();
    await act(async () => root.unmount());
    host.remove();
    await show(<CharactersScreen {...page({ name: "character", characterId: PIP })} />);
    expect(document.querySelector(".st-vphoto-card")).toBeNull();
    expect(document.querySelector(".st-vphoto")).toBeNull();
  });

  it("Change picture unfolds the outside photos (the one in use pressed); a tap saves it, marks the pick and folds back", async () => {
    const set = vi.spyOn(api, "setVehiclePicture");
    await show(<CarsScreen {...page({ name: "car", characterId: VERDE })} />);
    const verde = store.characters.find((c) => c.characterId === VERDE)!;
    const [first, second] = verde.references;
    expect(document.querySelector(".st-vphoto-pick__list")).toBeNull();
    const change = control("Change picture");
    expect(change.getAttribute("aria-expanded")).toBe("false");
    await click(change, 50);
    expect(change.getAttribute("aria-expanded")).toBe("true");
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".st-vphoto-pick__item"));
    expect(items).toHaveLength(2);
    expect(items.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(items[1]!.querySelector("img")!.getAttribute("src")).toBe(second!.url);
    await click(items[0]!);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith("stories", VERDE, first!.assetId);
    expect(document.querySelector(".st-vphoto-pick__list")).toBeNull();
    expect(srcOf(document.querySelector(".st-vphoto-card .st-vphoto__img"))).toBe(first!.url);
    const now = await read(api.getCharacter("stories", VERDE));
    expect(now.photoPicture).toMatchObject({ assetId: first!.assetId, picked: true });
    // Its version stays: an open editor stays valid.
    expect(now.version).toBe(verde.version);
    // Unfolded again: the new one is the one pressed.
    await click(control("Change picture"), 50);
    expect(Array.from(document.querySelectorAll(".st-vphoto-pick__item")).map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
  });

  it("an error says so and keeps the photos open", async () => {
    vi.spyOn(api, "setVehiclePicture").mockRejectedValue(new ApiError(400, "bad_request", "Pick an outside photo."));
    await show(<CarsScreen {...page({ name: "car", characterId: VERDE })} />);
    await click(control("Change picture"), 50);
    await click(document.querySelectorAll<HTMLButtonElement>(".st-vphoto-pick__item")[0]!);
    expect(document.querySelector(".st-vphoto-card")?.textContent).toContain("Pick an outside photo.");
    expect(document.querySelectorAll(".st-vphoto-pick__item")).toHaveLength(2);
  });

  it("removing the photo in use takes it off the picture at once (the other photo, whole); Undo brings it back", async () => {
    const del = vi.spyOn(api, "deleteReference");
    await show(<CarsScreen {...page({ name: "car", characterId: VERDE })} />);
    const [first, second] = store.characters.find((c) => c.characterId === VERDE)!.references;
    const shownSrc = () => srcOf(document.querySelector(".st-vphoto-card .st-vphoto__img"));
    expect(shownSrc()).toBe(second!.url);
    await click(control("Remove outside photo 2"), 50);
    expect(shownSrc()).toBe(first!.url);
    expect(document.querySelector(".st-vphoto-card .st-vphoto__frame")?.getAttribute("data-crop")).toBe("off");
    expect(() => control("Change picture")).toThrow(); // one outside photo left: nothing to change to
    expect(del).not.toHaveBeenCalled();
    await click(control("Undo"), 50);
    expect(shownSrc()).toBe(second!.url);
    expect(control("Change picture")).toBeTruthy();
    // Both outside photos out: no picture card at all until Undo
    await click(control("Remove outside photo 1"), 50);
    await click(control("Remove outside photo 1"), 50); // the one left is now the first
    expect(document.querySelector(".st-vphoto-card")).toBeNull();
    expect(document.querySelector(".st-s-editor__preview canvas[role=img]")).not.toBeNull();
  });

  it("with one outside photo there is no Change picture (an inside photo is never offered)", async () => {
    const verde = store.characters.find((c) => c.characterId === VERDE)!;
    verde.references[0]!.side = "inside";
    await show(<CarsScreen {...page({ name: "car", characterId: VERDE })} />);
    expect(document.querySelector(".st-vphoto-card .st-vphoto__img")).not.toBeNull();
    expect(() => control("Change picture")).toThrow();
  });

  it("an older vehicle with no photos (Rosso) has no photo card, and its drawing as before", async () => {
    await show(<CarsScreen {...page({ name: "car", characterId: ROSSO })} />);
    expect(document.querySelector(".st-vphoto-card")).toBeNull();
    expect(document.querySelector(".st-s-editor__preview canvas[role=img]")).not.toBeNull();
  });
});

describe("the finished design job (§68)", () => {
  it("shows the saved vehicle's photo above its moving drawing, with exactly one canvas on the stage", async () => {
    const png = (name: string) => new File([new Uint8Array(3000)], name, { type: "image/png" });
    await show(<CarsScreen {...page({ name: "car_new" })} />);
    const input = document.querySelector<HTMLInputElement>('.st-s-photos input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [png("side.png"), png("front.png")], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await wait(5000);
    await click(control("Design it"), 250);
    const d0 = store.vehicleDrafts.at(-1)!;
    await act(async () => root.unmount());
    host.remove();
    await show(<CarsScreen {...page({ name: "car_draft", draftId: d0.draftId })} />);
    for (let i = 0; i < 24; i += 1) await wait(250);
    await wait(2500);
    const d = store.vehicleDrafts.find((x) => x.draftId === d0.draftId)!;
    expect(d.savedCharacterId).toBeTruthy();
    const stage = document.querySelector<HTMLElement>(".st-vjob__stage")!;
    expect(stage.querySelectorAll("canvas")).toHaveLength(1);
    const img = stage.querySelector<HTMLElement>(".st-vphoto__img")!;
    expect(img).not.toBeNull();
    const saved = await read(api.getCharacter("stories", d.savedCharacterId!));
    expect(saved.photoPicture).toBeTruthy();
    expect(srcOf(img)).toBe(saved.photoPicture!.url);
    // The photo comes first, the moving drawing under it.
    expect(img.compareDocumentPosition(stage.querySelector("canvas")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The owner then deletes the vehicle's photos: opened again, the job shows no photo (never the job's own copy of a
    // photo the vehicle no longer uses), and still its one moving drawing.
    const car = store.characters.find((c) => c.characterId === d.savedCharacterId)!;
    for (const r of [...car.references]) await read(api.deleteReference("stories", car.characterId, r.assetId));
    expect((await read(api.getCharacter("stories", car.characterId))).photoPicture).toBeNull();
    expect((await read(api.getVehicleDraft("stories", d.draftId))).photoPicture).toBeTruthy();
    await act(async () => root.unmount());
    host.remove();
    await show(<CarsScreen {...page({ name: "car_draft", draftId: d.draftId })} />);
    await wait(2500);
    const again = document.querySelector<HTMLElement>(".st-vjob__stage")!;
    expect(again.querySelectorAll("canvas")).toHaveLength(1);
    expect(again.querySelector(".st-vphoto__img")).toBeNull();
  });
});
