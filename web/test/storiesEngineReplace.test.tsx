// Engine sounds round 3 (docs/CONTRACTS.md §45.56): every built-in engine and every built-in effect can be replaced by
// the owner's own file, put back, and renamed. Use my own file instead sends the file (the #249 upload and check) and
// sets ENGLIB ownFor once the check is ready ("Using your file: “…”"); Back to the built-in sound asks first and keeps
// the file in Your sounds; Rename saves ENGLIB names (Reset name takes it off); the Car sounds box lists the car's own
// effects first, then More sounds; a replaced effect plays the owner's file; deleting a sound frees its slots; and the
// mock checks ownFor's kinds. Rendered in jsdom with the mock's own engine part (no Web Audio: the players only log).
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
import type { EngineLibrary, OwnEngineSound, StoriesApi } from "../src/stories/api/types.ts";
import type { CharacterVoice } from "../src/stories/engine/types.ts";
import { EngineSoundsScreen, setEnginePollForTests } from "../src/stories/screens/EngineSounds.tsx";
import { resetEngineForTests } from "../src/stories/studio/enginePlayer.ts";
import { heardEngine, resetEngineLibraryForTests, sfxFilesOf } from "../src/stories/studio/EngineSoundLib.tsx";
import { CAR_SFX, resetSamplesForTests, sampleUrl } from "../src/stories/studio/samples.ts";
import { SoundsPart } from "../src/stories/studio/SoundsPart.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const WS = "stories";
let store: MockStore;
let root: Root | null = null;
let host: HTMLElement;

function show(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<ToastProvider>{node}</ToastProvider>));
}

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

function tap(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function type(el: HTMLInputElement, text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Taps "Use my own file instead" on a row, then picks this file in the picker it opens. */
function useMine(label: string, file: File) {
  const input = all().querySelector<HTMLInputElement>(".st-eng-replace-input")!;
  const click = vi.spyOn(input, "click").mockImplementation(() => undefined);
  tap(button(`Use my own file instead: ${label}`));
  expect(click).toHaveBeenCalled();
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const row = (slot: string) => all().querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
const lib = () => engineMock.engineState(store, WS);
const sampleLog = () => window.__cfSampleLog ?? [];
const AT = "2026-11-29T10:00:00.000Z";

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/stories/vehicles/engine-sounds");
  window.__cfEngineLog = [];
  window.__cfSampleLog = [];
  resetEngineForTests();
  resetSamplesForTests();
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

describe("replace a built-in engine", () => {
  it("Use my own file instead: checked first, then the slot uses the file (and it is in Your sounds)", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("V8 muscle", new File(["RIFF"], "my_v8.wav", { type: "audio/wav" }));
    await settle(150);
    const [s] = lib().sounds;
    expect(s).toMatchObject({ name: "my v8", like: "v8_cross" });
    expect(s!.kind).toBeUndefined();
    // not set until its check is ready
    expect(lib().ownFor["engine:v8_cross"]).toBeUndefined();
    if (s!.check?.status === "checking") expect(row("engine:v8_cross").textContent).toContain("Checking your file…");
    await settle(800);
    expect(lib().ownFor["engine:v8_cross"]).toBe(s!.soundId);
    expect(row("engine:v8_cross").textContent).toContain("Using your file: “my v8”");
    expect(button("Back to the built-in sound: V8 muscle")).toBeTruthy();
    expect(all().textContent).toContain("V8 muscle uses your file.");
    // still one of Your sounds
    expect(all().querySelector(`[data-sound-id="${s!.soundId}"]`)).toBeTruthy();
    // its play button plays (the replacement: see heardEngine)
    tap(button("Hear V8 muscle", row("engine:v8_cross")));
    expect(window.__cfEngineLog?.at(-1)).toMatchObject({ key: "sound:v8_cross", action: "play" });
  });

  it("a file with a problem says its fix on the row and leaves the built-in in place", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("V12", new File(["x"], "short.wav", { type: "audio/wav" }));
    await settle(1000);
    expect(row("engine:v12").textContent).toContain("Too short. Use 10 seconds or more.");
    expect(lib().ownFor["engine:v12"]).toBeUndefined();
  });

  it("a wrong file is refused in words", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("V12", new File(["x"], "notes.txt", { type: "text/plain" }));
    await settle(100);
    expect(all().textContent).toContain("Pick a sound or video file");
    expect(lib().sounds).toHaveLength(0);
  });

  it("Back to the built-in sound asks first; the file stays in Your sounds", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("V8 muscle", new File(["RIFF"], "mine.wav", { type: "audio/wav" }));
    await settle(1000);
    expect(lib().ownFor["engine:v8_cross"]).toBeTruthy();
    tap(button("Back to the built-in sound: V8 muscle"));
    const sheet = all().querySelector<HTMLElement>(".st-s-sheet")!;
    expect(sheet.textContent).toContain("Go back to the built-in V8 muscle?");
    expect(sheet.textContent).toContain("Your file stays in Your sounds.");
    tap(button("Keep my file"));
    expect(lib().ownFor["engine:v8_cross"]).toBeTruthy();
    tap(button("Back to the built-in sound: V8 muscle"));
    tap(button("Go back"));
    await settle(200);
    expect(lib().ownFor).toEqual({});
    expect(lib().sounds).toHaveLength(1);
    expect(row("engine:v8_cross").textContent).not.toContain("Using your file");
  });

  it("deleting the file frees the slot: the built-in plays again", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("V8 muscle", new File(["RIFF"], "mine.wav", { type: "audio/wav" }));
    await settle(1000);
    const id = lib().ownFor["engine:v8_cross"]!;
    tap(button("Delete mine"));
    tap(button("Delete", all().querySelector(".st-s-sheet")!));
    await settle(400);
    expect(lib().sounds.find((x) => x.soundId === id)).toBeUndefined();
    expect(lib().ownFor).toEqual({});
    expect(row("engine:v8_cross").textContent).not.toContain("Using your file");
  });
});

describe("rename a built-in", () => {
  it("Rename saves the owner's name, and Reset name takes it off", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    tap(button("Rename V8 muscle"));
    const field = all().querySelector<HTMLInputElement>(".st-s-sheet input")!;
    expect(field.value).toBe("V8 muscle");
    type(field, "Big Bertha");
    tap(button("Save"));
    await settle(200);
    expect(lib().names).toEqual({ "engine:v8_cross": "Big Bertha" });
    expect(row("engine:v8_cross").querySelector(".st-eng-row__name")?.textContent).toBe("Big Bertha");
    tap(button("Rename Big Bertha"));
    tap(button("Reset name"));
    await settle(200);
    expect(lib().names).toEqual({});
    expect(row("engine:v8_cross").querySelector(".st-eng-row__name")?.textContent).toBe("V8 muscle");
  });

  it("a renamed effect shows its new name on the car's sound chips", async () => {
    lib().names = { "sfx:honk": "Toot" };
    function Harness() {
      const [voice, setVoice] = useState<CharacterVoice>({ style: "none", pitch: 1, noises: [], sfx: ["honk"] });
      return <SoundsPart kind="car" name="Rosso" voice={voice} onChange={setVoice} ws={WS} />;
    }
    show(<Harness />);
    await settle();
    const chips = Array.from(host.querySelectorAll(".st-sd-chips")).map((c) => c.textContent ?? "");
    expect(chips.some((t) => t.includes("Toot") && !t.includes("Honk"))).toBe(true);
  });
});

describe("Car sounds", () => {
  it("lists the car's own effects first, then the rest under More sounds", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    const box = Array.from(all().querySelectorAll<HTMLElement>(".st-eng-box")).find((b) => b.querySelector("h2")?.textContent === "Car sounds")!;
    expect(box).toBeTruthy();
    const slots = Array.from(box.querySelectorAll<HTMLElement>("[data-slot]")).map((r) => r.dataset.slot);
    expect(slots.slice(0, CAR_SFX.length)).toEqual(CAR_SFX.map((id) => `sfx:${id}`));
    const more = box.querySelector("details")!;
    expect(more.open).toBe(false);
    expect(more.querySelector("summary")?.textContent).toBe("More sounds");
    expect(more.querySelectorAll("[data-slot]").length).toBeGreaterThan(0);
    // each row: play, Use my own file instead, Rename
    expect(button("Hear Honk", row("sfx:honk"))).toBeTruthy();
    expect(button("Rename Honk", row("sfx:honk"))).toBeTruthy();
  });

  it("a replaced effect is sent as a sound effect and then plays the owner's file", async () => {
    show(<EngineSoundsScreen ws={WS} />);
    await settle();
    useMine("Honk", new File(["RIFF"], "my horn.wav", { type: "audio/wav" }));
    await settle(1000);
    const [s] = lib().sounds;
    expect(s).toMatchObject({ kind: "sfx", name: "my horn" });
    expect(s!.check).toMatchObject({ status: "ready", seconds: 0.4 });
    expect(lib().ownFor["sfx:honk"]).toBe(s!.soundId);
    expect(row("sfx:honk").textContent).toContain("Using your file: “my horn”");
    tap(button("Hear Honk", row("sfx:honk")));
    const last = sampleLog().at(-1)!;
    expect(last).toMatchObject({ url: sampleUrl({ kind: "sfx", id: "honk" }), action: "play" });
    expect(last.file).toBe(s!.url);
    // an effect is never offered as an engine; its row in Your sounds plays it
    expect(all().querySelector(`[data-sound-id="${s!.soundId}"]`)?.textContent).toContain("Sound effect");
  });
});

describe("the pieces", () => {
  const sound = (soundId: string, extra: Partial<OwnEngineSound> = {}): OwnEngineSound => ({ soundId, name: soundId, recordedRpm: 1000, like: "v8_cross", contentType: "audio/wav", bytes: 1, status: "ready", url: `u-${soundId}`, version: 1, createdAt: AT, updatedAt: AT, ...extra });
  const L = (extra: Partial<EngineLibrary>): EngineLibrary => ({ sounds: [], presets: [], hiddenSounds: [], hiddenPresets: [], version: 1, ...extra });

  it("heardEngine plays the owner's file in a replaced slot, the car's own sound first", () => {
    const l = L({ sounds: [sound("A1"), sound("B2")], ownFor: { "engine:flat6": "A1" } });
    expect(heardEngine(l, { sound: "flat6", idleRpm: 900, redlineRpm: 9000, pitch: 1 }).spec.ownSoundId).toBe("A1");
    expect(heardEngine(l, { sound: "flat6", ownSoundId: "B2", idleRpm: 900, redlineRpm: 9000, pitch: 1 }).ref?.soundId).toBe("B2");
    expect(heardEngine(l, { sound: "v12", idleRpm: 900, redlineRpm: 9000, pitch: 1 }).ref).toBeNull();
    // one still being checked is not played yet
    const checking = L({ sounds: [sound("A1", { check: { status: "checking" } })], ownFor: { "engine:flat6": "A1" } });
    expect(heardEngine(checking, { sound: "flat6", idleRpm: 900, redlineRpm: 9000, pitch: 1 }).ref).toBeNull();
  });

  it("sfxFilesOf gives the ready sound-effect files by effect", () => {
    const l = L({ sounds: [sound("S1", { kind: "sfx", check: { status: "ready", seconds: 1 } }), sound("S2", { kind: "sfx", check: { status: "checking" } })], ownFor: { "sfx:honk": "S1", "sfx:beep": "S2" } });
    expect(sfxFilesOf(l)).toEqual({ honk: "u-S1" });
  });

  it("the mock checks ownFor: known slots, this workspace's sounds, the slot's kind; names 1..40", async () => {
    const api = engineMock.api(store);
    lib().sounds.push(sound("E1"), sound("F1", { kind: "sfx" }));
    const base = { version: 0, hiddenSounds: [], hiddenPresets: [] };
    await expect(api.saveEngineLibrary(WS, { ...base, ownFor: { "engine:nope": "E1" } as never })).rejects.toThrow();
    await expect(api.saveEngineLibrary(WS, { ...base, ownFor: { "engine:v12": "F1" } })).rejects.toThrow("another kind");
    await expect(api.saveEngineLibrary(WS, { ...base, ownFor: { "sfx:honk": "E1" } })).rejects.toThrow("another kind");
    await expect(api.saveEngineLibrary(WS, { ...base, ownFor: { "engine:v12": "GONE" } })).rejects.toThrow();
    await expect(api.saveEngineLibrary(WS, { ...base, names: { "engine:v12": "x".repeat(41) } })).rejects.toThrow();
    const r = await api.saveEngineLibrary(WS, { ...base, ownFor: { "engine:v12": "E1", "sfx:honk": "F1" }, names: { "sfx:honk": "Toot" } });
    expect(r).toMatchObject({ version: 1, ownFor: { "engine:v12": "E1", "sfx:honk": "F1" }, names: { "sfx:honk": "Toot" } });
    // left out: kept; {}: cleared
    const kept = await api.saveEngineLibrary(WS, { ...base, version: 1 });
    expect(kept.ownFor).toEqual({ "engine:v12": "E1", "sfx:honk": "F1" });
    const cleared = await api.saveEngineLibrary(WS, { ...base, version: 2, ownFor: {} });
    expect(cleared.ownFor).toEqual({});
  });
});
