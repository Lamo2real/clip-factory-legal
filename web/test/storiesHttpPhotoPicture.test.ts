// A vehicle's picture is its own photo (docs/CONTRACTS.md §68), on the practice API: the stored pick and boxes never
// show; photoPicture is worked out on every read (the pick, else the first outside photo with a box, else the first
// outside photo with no box); the pick route refuses a person and an inside or unknown photo and keeps the version;
// deleting the picked photo clears the pick; a vehicle job keeps its first picture (a Make more never replaces it)
// and the vehicle it saves by itself picks the job's best photo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import * as vd from "../src/stories/api/mock/vehicleDrafts.ts";
import type { Character, StoriesApi } from "../src/stories/api/types.ts";

let store: MockStore;
let api: StoriesApi;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-05T12:00:00.000Z"));
  store = createStore();
  store.knobs = { vehicleSeconds: 10, photoCar: true };
  store.workspaces.push({ workspaceId: "stories", workspaceType: "stories", workspaceName: "Clips Funded", configuration: {}, version: 1 } as never);
  ideas.seed(store);
  characters.seed(store);
  stories.seed(store);
  characters.afterSeed(store);
  api = { ...ideas.api(store), ...characters.api(store), ...stories.api(store), ...vd.api(store) } as StoriesApi;
});

afterEach(() => {
  vi.useRealTimers();
});

/** A call on the practice API waits on its own pretend delay: the fake clock runs until it answers. */
async function go<T>(p: Promise<T>): Promise<T> {
  let state: { ok: T } | { err: unknown } | null = null;
  p.then(
    (ok) => (state = { ok }),
    (err) => (state = { err }),
  );
  for (let i = 0; i < 200 && !state; i += 1) await vi.advanceTimersByTimeAsync(20);
  if (!state) throw new Error("the call never answered");
  if ("err" in (state as object)) throw (state as { err: unknown }).err;
  return (state as { ok: T }).ok;
}
const t = new Proxy({} as StoriesApi, { get: (_, k: string) => (...a: unknown[]) => go((api as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>)[k]!(...a)) });

const stored = (id: string) => store.characters.find((c) => c.characterId === id)! as Character & { photoPick?: string };

describe("§68: a vehicle's picture is its own photo (the practice API)", () => {
  it("Verde joins with the knob (once), never without it; Rosso stays as it is (no photos, no picture)", async () => {
    expect(store.characters.filter((c) => c.kind === "car").map((c) => c.name)).toEqual(["Rosso", "Verde"]);
    expect((await t.getCharacter("stories", characters.SEED_CAR_ID)).photoPicture).toBeNull();
    characters.afterSeed(store);
    expect(store.characters.filter((c) => c.name === "Verde")).toHaveLength(1);
    const plain = createStore();
    characters.afterSeed(plain);
    expect(plain.characters.map((c) => c.name)).toEqual(["Rosso"]);
  });

  it("the pick shows as photoPicture (picked); the stored pick and boxes never show", async () => {
    const verde = await t.getCharacter("stories", characters.SEED_PHOTO_CAR_ID);
    expect(verde.photoPicture).toEqual({ assetId: "01JSTRF0000000000000000007", url: verde.references[1]!.url, box: { x: 0.08, y: 0.24, w: 0.86, h: 0.6 }, aspect: 1, picked: true });
    expect(verde).not.toHaveProperty("photoPick");
    for (const r of verde.references) expect(Object.keys(r).sort()).toEqual(["assetId", "contentType", "createdAt", "side", "url"]);
    // the list reads it the same way; people have none
    const all = await t.listCharacters("stories");
    expect(all.find((c) => c.characterId === characters.SEED_PHOTO_CAR_ID)!.photoPicture?.picked).toBe(true);
    for (const c of all.filter((x) => x.kind !== "car")) expect(c.photoPicture).toBeNull();
  });

  it("with no pick: the first outside photo with a box, else the first outside photo whole (an older vehicle)", async () => {
    const v = stored(characters.SEED_PHOTO_CAR_ID);
    delete v.photoPick;
    expect((await t.getCharacter("stories", v.characterId)).photoPicture).toMatchObject({ assetId: "01JSTRF0000000000000000006", picked: false, aspect: 1 });
    for (const r of v.references) delete (r as { box?: unknown }).box;
    expect((await t.getCharacter("stories", v.characterId)).photoPicture).toMatchObject({ assetId: "01JSTRF0000000000000000006", box: null, aspect: null, picked: false });
    // an inside photo is never the picture
    v.references = v.references.map((r) => ({ ...r, side: "inside" as const }));
    expect((await t.getCharacter("stories", v.characterId)).photoPicture).toBeNull();
  });

  it("setVehiclePicture picks an outside photo and keeps the version; a person, an inside or unknown photo is a 400", async () => {
    const id = characters.SEED_PHOTO_CAR_ID;
    const before = await t.getCharacter("stories", id);
    const after = await t.setVehiclePicture("stories", id, "01JSTRF0000000000000000006");
    expect(after.photoPicture).toMatchObject({ assetId: "01JSTRF0000000000000000006", picked: true, box: { x: 0.06, y: 0.22, w: 0.9, h: 0.64 } });
    expect(after.version).toBe(before.version);
    await expect(t.setVehiclePicture("stories", id, "nope")).rejects.toThrow("Pick an outside photo.");
    stored(id).references[0]!.side = "inside";
    await expect(t.setVehiclePicture("stories", id, "01JSTRF0000000000000000006")).rejects.toThrow("Pick an outside photo.");
    const pip = store.characters.find((c) => c.name === "Pip")!;
    await expect(t.setVehiclePicture("stories", pip.characterId, pip.references[0]!.assetId)).rejects.toThrow("Only vehicles have a photo picture.");
  });

  it("deleting the picked photo clears the pick: the other photo with a box takes over", async () => {
    const id = characters.SEED_PHOTO_CAR_ID;
    const after = await t.deleteReference("stories", id, "01JSTRF0000000000000000007");
    expect(stored(id).photoPick).toBeUndefined();
    expect(after.photoPicture).toMatchObject({ assetId: "01JSTRF0000000000000000006", picked: false });
  });

  it("a photos-only vehicle job gets a picture when it finishes, keeps it on Make more, and its saved vehicle picks the best photo", async () => {
    const photo = async (filename: string) => (await t.designUpload("stories", { filename, contentType: "image/png", size: 3000 })).assetId;
    const ids = [await photo("in.png"), await photo("side.png"), await photo("back.png")];
    const made = await t.createVehicleDraft("stories", { design: { kind: "car", referenceAssetIds: ids, referenceSides: ["inside", "outside", "outside"], count: 1 } });
    expect(made.photoPicture).toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
    const ready = await t.getVehicleDraft("stories", made.draftId);
    expect(ready.status).toBe("ready");
    expect(ready.photoPicture).toMatchObject({ assetId: ids[1], box: { x: 0.06, y: 0.22, w: 0.9, h: 0.64 }, aspect: 1, picked: false });
    expect(ready).not.toHaveProperty("picture");
    const saved = await t.getCharacter("stories", ready.savedCharacterId!);
    expect(saved.photoPicture).toMatchObject({ assetId: ids[1], picked: true, aspect: 1 });
    // the inside photo has no box and is never the picture
    expect(saved.references.find((r) => r.assetId === ids[0])!.side).toBe("inside");
    // a Make more never replaces the job's picture
    const draft = store.vehicleDrafts.find((d) => d.draftId === made.draftId)!;
    draft.picture = { best: ids[2]!, boxes: { [ids[2]!]: { x: 0, y: 0, w: 1, h: 1, aspect: 1.5 } } };
    await t.redesignVehicleDraft("stories", made.draftId, { more: true });
    await vi.advanceTimersByTimeAsync(15_000);
    const more = await t.getVehicleDraft("stories", made.draftId);
    expect(more.status).toBe("ready");
    expect(more.photoPicture).toMatchObject({ assetId: ids[2], aspect: 1.5 });
  });

  it("an old job with no picture saves a vehicle with no boxes and no pick: its first outside photo, whole (as the API)", async () => {
    const photo = async (filename: string) => (await t.designUpload("stories", { filename, contentType: "image/png", size: 3000 })).assetId;
    const ids = [await photo("in.png"), await photo("side.png")];
    const rosso = store.characters.find((c) => c.characterId === characters.SEED_CAR_ID)!;
    const made = characters.saveDesigned(store, "stories", { ...structuredClone(rosso), name: "Old one" } as never, [
      { assetId: ids[0]!, side: "inside" },
      { assetId: ids[1]!, side: "outside" },
    ]);
    expect((made as Character & { photoPick?: string }).photoPick).toBeUndefined();
    expect(made.references.every((r) => !("box" in r))).toBe(true);
    const got = await t.getCharacter("stories", made.characterId);
    expect(got.photoPicture).toMatchObject({ assetId: ids[1], box: null, picked: false });
  });

  it("a person's job and a words-only vehicle job have no picture", async () => {
    const person = await t.createVehicleDraft("stories", { design: { kind: "person", description: "a kind grandad" } });
    const car = await t.createVehicleDraft("stories", { design: { kind: "car", description: "a red one", count: 3 } });
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await t.getVehicleDraft("stories", person.draftId)).photoPicture).toBeNull();
    expect((await t.getVehicleDraft("stories", car.draftId)).photoPicture).toBeNull();
  });
});
