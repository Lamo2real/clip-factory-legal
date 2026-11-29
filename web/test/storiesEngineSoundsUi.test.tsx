// Engine sounds on the web (docs/CONTRACTS.md §45.54): the Engine sounds page's address (/stories/vehicles/engine-sounds,
// /stories/cars/engine-sounds too), a vehicle's Engine card in its Sounds part (above the car sounds, which stay):
// "Rev like" presets set the engine and its RPMs, the sliders show "10,000 RPM", a redline too close to idle says so,
// "Hear it rev" plays and a second tap stops, "Change engine" lists the engines with a family filter, "No engine sound"
// takes it off, "Save as my preset" makes a preset; and the library page: Remove / Bring back a built-in engine, send
// one's own sound (a wrong file is refused in words), Delete it after a "can't be undone" sheet, and Add, Edit and
// Delete a preset. Rendered in jsdom with the mock's own engine part (no Web Audio: the player only logs).
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api/upload.ts", async (load) => {
  const real = await load<typeof import("../src/api/upload.ts")>();
  return { ...real, putFile: async (_t: unknown, _f: Blob, onProgress?: (n: number) => void) => onProgress?.(1) };
});

import { ToastProvider } from "../src/components/Toasts.tsx";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as engineMock from "../src/stories/api/mock/engineSounds.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import type { EnginePreset, OwnEngineSound, StoriesApi } from "../src/stories/api/types.ts";
import type { CharacterVoice } from "../src/stories/engine/types.ts";
import { matchStories, storiesHref } from "../src/stories/routes.ts";
import { ACCEPT, EngineSoundsScreen, nameFromFile, setEnginePollForTests, soundFileProblem } from "../src/stories/screens/EngineSounds.tsx";
import { resetEngineForTests } from "../src/stories/studio/enginePlayer.ts";
import { resetEngineLibraryForTests } from "../src/stories/studio/EngineSoundLib.tsx";
import { SoundsPart } from "../src/stories/studio/SoundsPart.tsx";
import { SfxEditor } from "../src/stories/studio/SfxEditor.tsx";
import { gearsMaxFor, ratiosFor } from "../src/stories/studio/EngineSoundCard.tsx";
import { checkEngine, checkGearbox } from "../src/stories/engine/engineSounds.ts";
import type { Story, StoryScript } from "../src/stories/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const WS = "stories";
let store: MockStore;
let root: Root | null = null;
let host: HTMLElement;
let lastVoice: CharacterVoice | null = null;

function Harness({ start }: { start: CharacterVoice }) {
  const [voice, setVoice] = useState(start);
  lastVoice = voice;
  return <SoundsPart kind="car" name="Rosso" voice={voice} onChange={setVoice} ws={WS} />;
}

function show(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<ToastProvider>{node}</ToastProvider>));
}

/** Lets the mock answer (its delays are short timers). */
async function settle(ms = 400) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

const all = () => document.body;

function button(name: string, within: ParentNode = all()): HTMLElement {
  const found = Array.from(within.querySelectorAll<HTMLElement>("button, a, label.st-btn")).filter((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);
  expect(found, `one button "${name}"`).toHaveLength(1);
  return found[0]!;
}

function chip(label: string): HTMLButtonElement {
  const found = Array.from(all().querySelectorAll<HTMLButtonElement>("button[aria-pressed]")).filter((b) => b.textContent?.replace(/^[✓+]/, "").trim() === label);
  expect(found, `one chip "${label}"`).toHaveLength(1);
  return found[0]!;
}

function tap(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function slider(label: string): HTMLInputElement {
  const l = Array.from(all().querySelectorAll("label")).find((x) => x.textContent?.trim() === label);
  expect(l, `slider "${label}"`).toBeTruthy();
  return document.getElementById(l!.htmlFor) as HTMLInputElement;
}

function slide(el: HTMLInputElement, value: number) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, String(value));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function type(el: HTMLInputElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function pickFile(...files: File[]) {
  const input = all().querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const engineLog = () => window.__cfEngineLog ?? [];

const AT = "2026-11-29T10:00:00.000Z";
/** Puts one own sound straight into the mock (ready, or half-sent). */
function ownSound(soundId: string, name: string, status: OwnEngineSound["status"] = "ready", check?: OwnEngineSound["check"]): OwnEngineSound {
  const s: OwnEngineSound = { soundId, name, recordedRpm: 1000, like: "v8_cross", contentType: "audio/wav", bytes: 10, status, ...(status === "ready" ? { url: `mock://stories/engine-sounds/${soundId}` } : {}), ...(check ? { check } : {}), version: 2, createdAt: AT, updatedAt: AT };
  engineMock.engineState(store, WS).sounds.push(s);
  return s;
}
function ownPreset(presetId: string, name: string, extra: Partial<EnginePreset> = {}): EnginePreset {
  const p: EnginePreset = { presetId, name, sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1, version: 1, createdAt: AT, updatedAt: AT, ...extra };
  engineMock.engineState(store, WS).presets.push(p);
  return p;
}
function choose(sel: HTMLSelectElement, value: string) {
  act(() => {
    sel.value = value;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const sheet = () => all().querySelector<HTMLElement>(".st-s-sheet")!;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/stories/vehicles/new");
  window.__cfEngineLog = [];
  resetEngineForTests();
  resetEngineLibraryForTests();
  store = createStore();
  setStoriesApi(engineMock.api(store) as unknown as StoriesApi);
  engineMock.setCheckMsForTests(150);
  setEnginePollForTests(100);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  document.body.innerHTML = "";
  setStoriesApi(null);
  engineMock.setCheckMsForTests(1500);
  setEnginePollForTests(2000);
});

describe("the address", () => {
  it("is /stories/vehicles/engine-sounds, and the old /stories/cars one opens it too", () => {
    expect(matchStories("/stories/vehicles/engine-sounds", "")).toEqual({ name: "engine_sounds" });
    expect(matchStories("/stories/cars/engine-sounds", "")).toEqual({ name: "engine_sounds" });
    expect(storiesHref({ name: "engine_sounds" })).toBe("/stories/vehicles/engine-sounds");
    // a vehicle's own page is still its own
    expect(matchStories("/stories/vehicles/01HZX", "")).toEqual({ name: "car", characterId: "01HZX" });
  });
});

describe("a vehicle's Engine card", () => {
  const CAR: CharacterVoice = { style: "none", pitch: 1, noises: [], sfx: ["engine", "honk"] };

  it("sits above the car sounds, which stay, and starts with no engine sound", async () => {
    show(<Harness start={CAR} />);
    await settle();
    const text = host.textContent ?? "";
    expect(text).toContain("Engine");
    expect(text).toContain("No engine sound");
    expect(text.indexOf("Rev like")).toBeLessThan(text.indexOf("Car sounds"));
    expect(chip("Engine").getAttribute("aria-pressed")).toBe("true");
    expect(button("Pick an engine")).toBeTruthy();
    // each Rev like chip's play button says Hear, so it is not the chip that applies the preset
    expect(button("Hear Porsche 911 GT3 RS")).toBeTruthy();
    tap(button("Pick an engine"));
    expect(all().querySelector(".st-eng-list-sheet")?.textContent).toContain("Pick an engine");
  });

  it("a Rev like preset sets the engine and its RPMs, shown as 10,000 RPM", async () => {
    show(<Harness start={CAR} />);
    await settle();
    tap(chip("Porsche 911 GT3 RS"));
    expect(lastVoice?.engine).toMatchObject({ sound: "flat6", idleRpm: 950, redlineRpm: 10000, presetId: "gt3rs" });
    expect(chip("Porsche 911 GT3 RS").getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("10,000 RPM");
    expect(host.textContent).toContain("Flat 6 (boxer)");
    // the car sounds are still there
    expect(lastVoice?.sfx).toEqual(["engine", "honk"]);
  });

  it("the sliders change it (no longer the preset), and a redline too close to idle says so", async () => {
    show(<Harness start={CAR} />);
    await settle();
    tap(chip("Porsche 911 GT3 RS"));
    slide(slider("Redline RPM"), 7200);
    expect(lastVoice?.engine?.redlineRpm).toBe(7200);
    expect(lastVoice?.engine?.presetId).toBeUndefined();
    expect(host.textContent).toContain("7,200 RPM");
    slide(slider("Idle RPM"), 3000);
    slide(slider("Redline RPM"), 3500);
    expect(host.textContent).toContain("The redline must be at least 1,000 RPM above idle.");
    // letting go of a slider plays the rev
    expect(engineLog().some((e) => e.key === "card" && e.action === "play")).toBe(true);
  });

  it("Hear it rev plays, and a second tap stops it", async () => {
    show(<Harness start={{ ...CAR, engine: { sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1 } }} />);
    await settle();
    tap(button("Play V8 muscle revving"));
    expect(engineLog().at(-1)).toMatchObject({ key: "card", action: "play" });
    tap(button("Stop V8 muscle revving"));
    expect(engineLog().at(-1)).toMatchObject({ key: "card", action: "stop" });
  });

  it("Change engine lists the engines with a family filter, and Pick sets one", async () => {
    show(<Harness start={{ ...CAR, engine: { sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1 } }} />);
    await settle();
    tap(button("Change engine"));
    const sheet = all().querySelector(".st-eng-list-sheet")!;
    // it has an engine: the sheet is "Change engine"
    expect(sheet.textContent).toContain("Change engine");
    expect(sheet.textContent).not.toContain("Pick an engine");
    expect(button("Hear V12", sheet)).toBeTruthy();
    expect(sheet.textContent).toContain("V12");
    const moto = Array.from(sheet.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find((r) => r.parentElement?.textContent?.includes("Motorbikes"))!;
    act(() => moto.click());
    expect(sheet.textContent).toContain("V-twin bike");
    expect(sheet.textContent).not.toContain("V12");
    const row = Array.from(sheet.querySelectorAll(".st-eng-row")).find((r) => r.textContent?.includes("V-twin bike"))!;
    tap(button("Pick", row));
    expect(lastVoice?.engine).toMatchObject({ sound: "vtwin" });
    expect(all().querySelector(".st-eng-list-sheet")).toBeNull();
  });

  it("No engine sound takes the engine off (the old hum)", async () => {
    show(<Harness start={{ ...CAR, engine: { sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1 } }} />);
    await settle();
    tap(button("No engine sound"));
    expect(lastVoice && "engine" in lastVoice).toBe(false);
  });

  it("Save as my preset names it, saves it, and it shows as a Rev like chip", async () => {
    show(<Harness start={{ ...CAR, engine: { sound: "v10", idleRpm: 1000, redlineRpm: 8500, pitch: 1.2 } }} />);
    await settle();
    tap(button("Save as my preset"));
    const field = all().querySelector<HTMLInputElement>(".st-s-sheet input")!;
    type(field, "My Huracán");
    tap(button("Save"));
    await settle();
    expect(engineMock.engineState(store, WS).presets).toHaveLength(1);
    expect(lastVoice?.engine?.presetId).toBe(engineMock.engineState(store, WS).presets[0]!.presetId);
    // the Rev like list shows the first presets; the new one is there once all are shown
    tap(button("More presets"));
    expect(chip("My Huracán").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the Engine sounds page", () => {
  it("Remove hides a built-in engine and Bring back shows it again", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Remove V12"));
    await settle();
    expect(engineMock.engineState(store, WS).hiddenSounds).toEqual(["v12"]);
    expect(host.textContent).toContain("Removed (1)");
    tap(button("Bring back V12"));
    await settle();
    expect(engineMock.engineState(store, WS).hiddenSounds).toEqual([]);
  });

  it("refuses a file that is not a sound, in words", () => {
    expect(soundFileProblem(new File(["x"], "car.png", { type: "image/png" }))).toBe("Pick a sound or video file: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, MOV, MKV or WebM.");
    expect(soundFileProblem(new File(["x"], "rev.mp3", { type: "" }))).toBeNull();
    expect(nameFromFile(new File(["x"], "my_gt3-rs.wav"))).toBe("my gt3 rs");
  });

  it("sends one's own sound, then Delete asks first (it can't be undone) and deletes it", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    expect(host.textContent).toContain("Drop sound or video files here");
    expect(host.textContent).toContain("Use your own recordings or free ones. Not from YouTube or TV.");
    pickFile(new File(["fake"], "photo.png", { type: "image/png" }));
    expect(host.textContent).toContain("Pick a sound or video file: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, MOV, MKV or WebM.");
    pickFile(new File(["RIFF...."], "My V8.wav", { type: "audio/wav" }));
    await settle(800);
    expect(engineMock.engineState(store, WS).sounds).toHaveLength(1);
    expect(host.textContent).toContain("My V8");
    tap(button("Delete My V8"));
    expect(all().textContent).toContain("Delete “My V8”?");
    expect(all().textContent).toContain("This can't be undone. Vehicles that use it go back to the V8 muscle sound.");
    tap(button("Keep it"));
    expect(engineMock.engineState(store, WS).sounds).toHaveLength(1);
    tap(button("Delete My V8"));
    tap(button("Delete", all().querySelector(".st-s-sheet")!));
    await settle();
    expect(engineMock.engineState(store, WS).sounds).toHaveLength(0);
    expect(Array.from(host.querySelectorAll(".st-eng-row__name")).map((n) => n.textContent)).not.toContain("My V8");
  });

  it("Add, Edit and Delete one's own preset; a built-in preset can be removed", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Add"));
    type(all().querySelector<HTMLInputElement>(".st-s-sheet input:not([type])")!, "Track day");
    slide(slider("Redline RPM"), 9500);
    tap(button("Save"));
    await settle();
    const [p] = engineMock.engineState(store, WS).presets;
    expect(p).toMatchObject({ name: "Track day", sound: "v8_cross", redlineRpm: 9500 });
    tap(button("Edit Track day"));
    type(all().querySelector<HTMLInputElement>(".st-s-sheet input:not([type])")!, "Race day");
    tap(button("Save"));
    await settle();
    expect(engineMock.engineState(store, WS).presets[0]!.name).toBe("Race day");
    tap(button("Delete Race day"));
    expect(all().textContent).toContain("This can't be undone.");
    tap(button("Delete", all().querySelector(".st-s-sheet")!));
    await settle();
    expect(engineMock.engineState(store, WS).presets).toHaveLength(0);
    tap(button("Remove Porsche 911 GT3 RS"));
    await settle();
    expect(engineMock.engineState(store, WS).hiddenPresets).toEqual(["gt3rs"]);
  });

  it("with no own sounds yet, one short line says what to do", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    expect(host.textContent).toContain("No sounds yet. Drop an engine recording here.");
    expect(button("Hear V12")).toBeTruthy();
  });

  it("an edited preset that had an own sound and now has a built-in one loses the own sound", async () => {
    ownSound("S1", "My V8");
    ownPreset("P1", "Track day", { ownSoundId: "S1" });
    const api = engineMock.api(store);
    const spy = vi.fn(api.updateEnginePreset);
    setStoriesApi({ ...api, updateEnginePreset: spy } as unknown as StoriesApi);
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Edit Track day"));
    const sel = sheet().querySelector<HTMLSelectElement>("select")!;
    expect(sel.value).toBe("own:S1");
    choose(sel, "v12");
    tap(button("Save"));
    await settle();
    expect(spy.mock.calls[0]![2]).toMatchObject({ sound: "v12", ownSoundId: null });
    const p = engineMock.engineState(store, WS).presets[0]!;
    expect(p.sound).toBe("v12");
    expect("ownSoundId" in p).toBe(false);
  });

  it("a half-sent sound shows only as Sending… with Delete: no play, no pick", async () => {
    ownSound("S1", "My V8");
    ownSound("S2", "Half sent", "uploading");
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    const row = Array.from(host.querySelectorAll(".st-eng-row")).find((r) => r.textContent?.includes("Half sent"))!;
    expect(row.textContent).toContain("Sending…");
    expect(row.querySelector(".st-s-hear")).toBeNull();
    expect(button("Delete Half sent")).toBeTruthy();
    expect(button("Hear My V8")).toBeTruthy();
    // the preset sheet offers only the sent one
    tap(button("Add"));
    const labels = Array.from(sheet().querySelectorAll("option")).map((o) => o.textContent);
    expect(labels).toContain("My V8");
    expect(labels).not.toContain("Half sent");
    tap(button("Cancel"));
    // Delete still works
    tap(button("Delete Half sent"));
    tap(button("Delete", sheet()));
    await settle();
    expect(engineMock.engineState(store, WS).sounds.map((s) => s.soundId)).toEqual(["S1"]);
  });

  it("Change engine leaves a half-sent sound out", async () => {
    ownSound("S1", "My V8");
    ownSound("S2", "Half sent", "uploading");
    show(<Harness start={{ style: "none", pitch: 1, noises: [], sfx: [], engine: { sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1 } }} />);
    await settle();
    tap(button("Change engine"));
    const list = all().querySelector(".st-eng-list-sheet")!;
    expect(list.textContent).toContain("My V8");
    expect(list.textContent).not.toContain("Half sent");
  });

  it("a sound changed somewhere else (409): says so, keeps the typed name, and saves on the next tap", async () => {
    ownSound("S1", "My V8");
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Edit My V8"));
    engineMock.engineState(store, WS).sounds[0]!.version = 5; // another screen saved it
    type(sheet().querySelector<HTMLInputElement>("input:not([type])")!, "Loud V8");
    tap(button("Save"));
    await settle();
    expect(sheet().textContent).toContain("This changed somewhere else. Check it and save again.");
    expect(sheet().querySelector<HTMLInputElement>("input:not([type])")!.value).toBe("Loud V8");
    tap(button("Save"));
    await settle();
    expect(engineMock.engineState(store, WS).sounds[0]).toMatchObject({ name: "Loud V8", version: 6 });
    expect(all().querySelector(".st-eng-edit")).toBeNull();
  });

  it("a preset changed somewhere else (409): says so, keeps the edits, and saves on the next tap", async () => {
    ownPreset("P1", "Track day");
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Edit Track day"));
    engineMock.engineState(store, WS).presets[0]!.version = 4;
    type(sheet().querySelector<HTMLInputElement>("input:not([type])")!, "Race day");
    tap(button("Save"));
    await settle();
    expect(sheet().textContent).toContain("This changed somewhere else. Check it and save again.");
    expect(sheet().querySelector<HTMLInputElement>("input:not([type])")!.value).toBe("Race day");
    tap(button("Save"));
    await settle();
    expect(engineMock.engineState(store, WS).presets[0]).toMatchObject({ name: "Race day", version: 5 });
  });
});

describe("own recordings: the check (round 2)", () => {
  const row = (name: string) => Array.from(host.querySelectorAll<HTMLElement>(".st-eng-row")).find((r) => r.querySelector(".st-eng-row__name")?.textContent === name)!;

  it("upload → Checking your sound… (the Reload spark) → Ready: 900 to 6,000 RPM, with Hear the sweep", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    pickFile(new File(["RIFF...."], "My_V8.wav", { type: "audio/wav" }));
    await settle(300);
    const [s] = engineMock.engineState(store, WS).sounds;
    expect(s).toMatchObject({ name: "My V8", like: "v8_cross", source: "audio" });
    // checking until the pretend check ends (it may already have; then it is ready)
    if (s!.check?.status === "checking") {
      expect(row("My V8").textContent).toContain("Checking your sound…");
      expect(row("My V8").querySelector(".update-bar__spark.is-spinning")).toBeTruthy();
    }
    await settle(600);
    expect(row("My V8").textContent).toContain("Ready: 900 to 6,000 RPM");
    expect(button("Hear the sweep of My V8")).toBeTruthy();
    expect(all().textContent).toContain("“My V8” is ready.");
    tap(button("Hear the sweep of My V8"));
    expect(engineLog().at(-1)).toMatchObject({ key: `own:${s!.soundId}`, action: "play" });
  });

  it("the engine type and the rev hint picked above go with the upload", async () => {
    const api = engineMock.api(store);
    const spy = vi.fn(api.engineSoundUpload);
    setStoriesApi({ ...api, engineSoundUpload: spy } as unknown as StoriesApi);
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    choose(host.querySelector<HTMLSelectElement>(".st-eng-box select")!, "flat6");
    type(host.querySelector<HTMLInputElement>('input[aria-label="From RPM"]')!, "900");
    pickFile(new File(["x"], "gt3.wav", { type: "audio/wav" }));
    // only one number: says so, sends nothing
    expect(host.textContent).toContain("Fill in both numbers, the second one higher.");
    expect(spy).not.toHaveBeenCalled();
    type(host.querySelector<HTMLInputElement>('input[aria-label="To RPM"]')!, "9000");
    pickFile(new File(["x"], "gt3.wav", { type: "audio/wav" }));
    await settle(300);
    expect(spy.mock.calls[0]![1]).toMatchObject({ name: "gt3", like: "flat6", hintFromRpm: 900, hintToRpm: 9000 });
  });

  it("several files at once each become their own sound, named from the file", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    pickFile(new File(["a"], "idle.wav", { type: "audio/wav" }), new File(["b"], "launch.mp4", { type: "video/mp4" }), new File(["c"], "pass-by.mov", { type: "video/quicktime" }));
    await settle(900);
    const sounds = engineMock.engineState(store, WS).sounds;
    expect(sounds.map((s) => s.name).sort()).toEqual(["idle", "launch", "pass by"]);
    expect(sounds.find((s) => s.name === "launch")).toMatchObject({ contentType: "video/mp4", source: "video" });
  });

  it("a problem shows one line with its fix, and Check again checks it again", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    pickFile(new File(["x"], "windy day.wav", { type: "audio/wav" }));
    await settle(900);
    expect(row("windy day").textContent).toContain("Too much wind. Record out of the wind.");
    expect(button("Delete windy day")).toBeTruthy();
    tap(button("Check again windy day"));
    await settle(120);
    expect(engineMock.engineState(store, WS).sounds[0]!.check?.status).toBe("checking");
    expect(row("windy day").textContent).toContain("Checking your sound…");
  });

  it("a video with no sound track says so; the API's own sentence wins when it sends one", async () => {
    ownSound("S1", "Silent clip", "ready", { status: "problem", problem: "no_audio" });
    ownSound("S2", "Odd one", "ready", { status: "problem", problem: "not_engine", problemWords: "Our own words." });
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    expect(row("Silent clip").textContent).toContain("That video has no sound.");
    expect(row("Odd one").textContent).toContain("Our own words.");
  });

  it("a video with no sound offers only Delete (its video is gone, so no Check again)", async () => {
    const s = ownSound("S1", "Silent lap", "ready", { status: "problem", problem: "no_audio" });
    Object.assign(s, { contentType: "video/mp4", source: "video" });
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    expect(row("Silent lap").textContent).toContain("That video has no sound. Delete it and add another one.");
    expect(row("Silent lap").querySelector('[aria-label="Check again Silent lap"]')).toBeNull();
    expect(button("Delete Silent lap").classList.contains("st-btn--main")).toBe(true);
    tap(button("Delete Silent lap"));
    tap(button("Delete", sheet()));
    await settle();
    expect(engineMock.engineState(store, WS).sounds).toEqual([]);
  });

  it("a finished upload never sticks on Sending…, even when a list read during the send answers late", async () => {
    const api = engineMock.api(store);
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let completing = false;
    const list = vi.fn(async (ws: string) => {
      const slow = completing;
      const snap = structuredClone(await api.listEngineSounds(ws)); // what the server had when it was asked
      if (slow) await sleep(600); // asked mid-send, answers after the send finished
      return snap;
    });
    const complete = vi.fn(async (ws: string, id: string) => {
      completing = true;
      await sleep(300);
      const done = await api.engineSoundComplete(ws, id);
      completing = false;
      return done;
    });
    setStoriesApi({ ...api, listEngineSounds: list, engineSoundComplete: complete } as unknown as StoriesApi);
    show(<EngineSoundsScreen ws={WS} />);
    await settle(400);
    const before = list.mock.calls.length;
    pickFile(new File(["RIFF...."], "Late_V8.wav", { type: "audio/wav" }));
    await settle(250);
    expect(list.mock.calls.length).toBeGreaterThan(before); // got again while sending
    await settle(2500);
    expect(complete).toHaveBeenCalled();
    expect(row("Late V8").textContent).not.toContain("Sending…");
    expect(row("Late V8").textContent).toContain("Ready: 900 to 6,000 RPM");
  });

  it("Change engine offers only own sounds whose check is ready (and old ones with no check)", async () => {
    ownSound("S1", "Old one");
    ownSound("S2", "Checked", "ready", { status: "ready", bands: [{ rpm: 1000, seconds: 2, url: "mock://b" }], rpmMin: 1000, rpmMax: 1000, single: true });
    ownSound("S3", "Still checking", "ready", { status: "checking", taskId: "T" });
    ownSound("S4", "Windy", "ready", { status: "problem", problem: "too_windy" });
    show(<Harness start={{ style: "none", pitch: 1, noises: [], sfx: [], engine: { sound: "v8_cross", idleRpm: 700, redlineRpm: 6500, pitch: 1 } }} />);
    await settle();
    tap(button("Change engine"));
    const list = all().querySelector(".st-eng-list-sheet")!;
    expect(list.textContent).toContain("Old one");
    expect(list.textContent).toContain("Checked");
    expect(list.textContent).toContain("Ready: 1,000 to 1,000 RPM");
    expect(list.textContent).not.toContain("Still checking");
    expect(list.textContent).not.toContain("Windy");
  });

  it("one steady sound found says the other RPMs are made from it", async () => {
    ownSound("S2", "One band", "ready", { status: "ready", bands: [{ rpm: 2000, seconds: 2, url: "mock://b" }], rpmMin: 2000, rpmMax: 2000, single: true });
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    expect(row("One band").textContent).toContain("Only one steady sound found. Other RPMs are made from it.");
  });

  it("editing the engine type saves, then checks it again on its own", async () => {
    ownSound("S2", "Checked", "ready", { status: "ready", bands: [{ rpm: 1000, seconds: 2 }], rpmMin: 1000, rpmMax: 4000 });
    const api = engineMock.api(store);
    const check = vi.fn(api.checkEngineSound);
    setStoriesApi({ ...api, checkEngineSound: check } as unknown as StoriesApi);
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Edit Checked"));
    expect(sheet().textContent).toContain("Engine type");
    expect(sheet().textContent).toContain("It revs from");
    expect(sheet().textContent).not.toContain("Recorded RPM");
    choose(sheet().querySelector<HTMLSelectElement>("select")!, "v12");
    tap(button("Save"));
    await settle();
    expect(check).toHaveBeenCalledWith(WS, "S2");
    expect(engineMock.engineState(store, WS).sounds[0]).toMatchObject({ like: "v12" });
  });

  it("video files are accepted (their sound is taken); sizes are refused in words", () => {
    for (const [name, typ] of [["a.mp4", "video/mp4"], ["a.mov", "video/quicktime"], ["a.webm", "video/webm"], ["a.m4v", ""], ["a.mkv", "video/x-matroska"]] as const) expect(soundFileProblem(new File(["x"], name, { type: typ })), name).toBeNull();
    const big = (name: string, typ: string, size: number) => {
      const f = new File(["x"], name, { type: typ });
      Object.defineProperty(f, "size", { value: size });
      return f;
    };
    expect(soundFileProblem(big("a.mp4", "video/mp4", 500 * 1024 * 1024 + 1))).toBe("That file is too big. Pick one under 500 MB.");
    expect(soundFileProblem(big("a.mp4", "video/mp4", 400 * 1024 * 1024))).toBeNull();
    expect(soundFileProblem(big("a.wav", "audio/wav", 501 * 1024 * 1024))).toBe("That file is too big. Pick one under 500 MB.");
    expect(ACCEPT).toBe("audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska,.m4v,.mkv");
  });

  it("the picker takes sound and video files, several at once", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe(ACCEPT);
    expect(input.multiple).toBe(true);
  });
});

describe("round 3: this car's engine, the gearbox, a launch, and Review (§45.56)", () => {
  const CAR: CharacterVoice = { style: "none", pitch: 1, noises: [], sfx: ["engine"] };
  const GT3 = { sound: "flat6" as const, idleRpm: 950, redlineRpm: 10000, pitch: 1 };

  it("one line on top says this car's engine; a replaced built-in says (your file)", async () => {
    show(<Harness start={{ ...CAR, engine: GT3 }} />);
    await settle();
    expect(host.querySelector(".st-eng-card__this")?.textContent).toBe("This car's engine: “Flat 6 (boxer)”");
    act(() => root!.unmount());
    host.remove();
    resetEngineLibraryForTests();
    ownSound("01KZZZZZZZZZZZZZZZZZZZZZZA", "My GT3", "ready", { status: "ready", bands: [{ rpm: 900, seconds: 1, url: "mock://b0" }], rpmMin: 900, rpmMax: 900, single: true });
    engineMock.engineState(store, WS).ownFor["engine:flat6"] = "01KZZZZZZZZZZZZZZZZZZZZZZA";
    engineMock.engineState(store, WS).names["engine:flat6"] = "Boxer";
    show(<Harness start={{ ...CAR, engine: GT3 }} />);
    await settle();
    expect(host.querySelector(".st-eng-card__this")?.textContent).toBe("This car's engine: “Boxer” (your file)");
    expect(host.querySelector(".st-eng-card__line")?.textContent).toBe("Using your file: “My GT3”");
  });

  it("Hear a launch plays, and a second tap stops it", async () => {
    show(<Harness start={{ ...CAR, engine: GT3 }} />);
    await settle();
    tap(button("Play Flat 6 (boxer) launching"));
    expect(engineLog().at(-1)).toMatchObject({ key: "launch", action: "play" });
    tap(button("Stop Flat 6 (boxer) launching"));
    expect(engineLog().at(-1)).toMatchObject({ key: "launch", action: "stop" });
  });

  it("More details is closed at first and holds the gearbox; Use the usual ones takes it off", async () => {
    show(<Harness start={{ ...CAR, engine: GT3 }} />);
    await settle();
    const fold = host.querySelector<HTMLDetailsElement>(".st-eng-more")!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector("summary")?.textContent).toBe("More details");
    // the usual gearbox of a high-revving car: 7 gears
    expect(slider("Gears").value).toBe("7");
    const ratios = fold.querySelector<HTMLInputElement>(".st-eng-more__ratios")!;
    expect(ratios.value).toBe("3.9, 2.6, 1.9, 1.5, 1.2, 1, 0.85");
    slide(slider("Gears"), 5);
    expect(lastVoice?.engine?.gearbox?.ratios).toEqual([3.9, 2.6, 1.9, 1.5, 1.2]);
    slide(slider("Final drive"), 4.4);
    slide(slider("Wheel size"), 2.2);
    slide(slider("Shift at"), 8800);
    expect(lastVoice?.engine?.gearbox).toMatchObject({ finalDrive: 4.4, tyreM: 2.2, shiftRpm: 8800 });
    // letting go of a gearbox slider plays a launch
    expect(engineLog().some((e) => e.key === "launch" && e.action === "play")).toBe(true);
    // typed ratios that don't go down say so (checkEngine)
    type(ratios, "3, 3, 2");
    act(() => ratios.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(lastVoice?.engine?.gearbox?.ratios).toEqual([3, 3, 2]);
    expect(host.textContent).toContain("each smaller than the one before");
    tap(button("Use the usual ones"));
    expect(lastVoice?.engine && "gearbox" in lastVoice.engine).toBe(false);
  });

  it("a picked preset keeps the car's gearbox (a Shift at above its redline goes)", async () => {
    show(<Harness start={{ ...CAR, engine: { ...GT3, gearbox: { finalDrive: 4.1, shiftRpm: 9500 } } }} />);
    await settle();
    tap(chip("Ford Mustang GT"));
    expect(lastVoice?.engine?.gearbox).toEqual({ finalDrive: 4.1 });
  });

  it("lowering the Redline under the car's Shift at takes the Shift at off, so the car can still be saved", async () => {
    show(<Harness start={{ ...CAR, engine: { ...GT3, gearbox: { finalDrive: 4.1, shiftRpm: 9500 } } }} />);
    await settle();
    slide(slider("Redline RPM"), 9000);
    expect(lastVoice?.engine?.redlineRpm).toBe(9000);
    expect(lastVoice?.engine?.gearbox).toEqual({ finalDrive: 4.1 });
    expect(checkEngine(lastVoice!.engine!)).toBeNull();
    // a Shift at still under the new redline stays
    slide(slider("Shift at"), 8500);
    slide(slider("Redline RPM"), 8800);
    expect(lastVoice?.engine?.gearbox).toEqual({ finalDrive: 4.1, shiftRpm: 8500 });
  });

  it("more gears stay 0.3 or more and each smaller than the one before; the Gears slider stops where no more fit", () => {
    for (const r of [[3.6, 2.2, 1.5, 0.4, 0.31], [3, 0.35], [0.5], [3.9, 2.6, 1.9, 1.5, 1.2, 1.0, 0.85]]) {
      const max = gearsMaxFor(r);
      for (let n = 1; n <= 10; n += 1) {
        const out = ratiosFor(r, n);
        expect(out).toHaveLength(Math.min(n, max));
        expect(checkGearbox({ ratios: out }, 10000)).toBeNull();
      }
    }
    expect(gearsMaxFor([3.6, 2.2, 1.5, 0.4, 0.31])).toBe(6);
    expect(ratiosFor([3.6, 2.2, 1.5, 0.4, 0.31], 6)).toEqual([3.6, 2.2, 1.5, 0.4, 0.31, 0.3]);
    expect(gearsMaxFor([3, 0.35])).toBe(7);
    expect(ratiosFor([3, 0.35], 7)).toEqual([3, 0.35, 0.34, 0.33, 0.32, 0.31, 0.3]);
    // the usual way of stepping on when it fits
    expect(ratiosFor([3.6, 2.2, 1.5], 4)).toEqual([3.6, 2.2, 1.5, 1.02]);
  });

  it("Review says how each car drives: Engine: …", () => {
    const script = {
      scenes: [
        { sceneId: "s1", title: "Off the line", durationSec: 12, set: "road_day", view: "side", camera: "wide", actors: [], props: [{ propId: "car1", kind: "car", x: 0.1, y: 0.7, scale: 1, rot: 0, castId: "c3" }], beats: [], sfx: [], caption: null, note: null, drive: { c3: [{ at: 0, dur: 7, do: "launch", toKmh: 150 }, { at: 7, dur: 5, do: "brake" }] } },
        { sceneId: "s2", title: "Quiet", durationSec: 4, set: "road_day", view: "side", camera: "wide", actors: [], props: [], beats: [], sfx: [], caption: null, note: null },
      ],
      cars: { c3: { characterId: "x", name: "Zip", voice: { style: "none", pitch: 1, noises: [], sfx: [], engine: GT3 } } },
    } as unknown as StoryScript;
    show(<SfxEditor story={{ musicMood: "none" } as unknown as Story} script={script} saving={false} onSave={() => undefined} />);
    const lines = Array.from(host.querySelectorAll(".st-s-sfx__engine li")).map((l) => l.textContent);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Engine: Launch, 1st → 2nd at [\d,]+/);
    expect(host.querySelector('[aria-label="Engine in scene 2"]')).toBeNull();
  });
});
