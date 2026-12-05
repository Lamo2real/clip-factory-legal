// Clips Funded §67: a design job's real percent. The agent writes milestones (`progress`: start 2, photos read 5..25,
// the model asked 30, the answer 85 (stage checking), a repair round 88/92, each option checked up to 97); the card and the job page ease
// only within the current band, never up to the next real milestone, show 100 only when ready, and never go back
// within a run (kept per draftId:taskId in memory and localStorage, so a reload keeps it; Try again starts over).
// An older API with no `progress` falls back to the stage bar, capped at 80 until the answer.
import { beforeEach, describe, expect, it } from "vitest";

import { vehicleDraft } from "../src/stories/api/http.ts";
import type { VehicleDraft } from "../src/stories/api/types.ts";
import {
  DRAWING_TOP,
  drawingSeconds,
  forgetPercents,
  jobHref,
  jobKindWord,
  jobPercent,
  jobStep,
  keptPercent,
  lookingAt,
  markSeenReady,
  PERCENT_KEY,
  seenReady,
  SEEN_READY_KEY,
  uniqueName,
} from "../src/stories/studio/VehicleDrafts.tsx";

const T0 = Date.parse("2026-12-04T10:00:00.000Z");
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();

function job(over: Partial<VehicleDraft> = {}): VehicleDraft {
  return {
    draftId: "d1",
    workspaceId: "stories",
    name: "",
    vehicle: "car",
    words: null,
    photos: [1, 2, 3, 4].map((i) => ({ assetId: `a${i}`, url: `https://x/${i}.png`, side: "outside" as const })),
    status: "designing",
    taskId: "t1",
    model: "sonnet-5",
    effort: "medium",
    message: null,
    options: [],
    startedAt: at(0),
    finishedAt: null,
    version: 1,
    createdAt: at(0),
    updatedAt: at(0),
    kind: "car",
    characterId: null,
    stage: "drawing",
    progress: 30,
    stageAt: at(0),
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  forgetPercents();
});

describe("jobPercent: the real milestone, eased only within its band", () => {
  it("is 100 only when ready, and 0 for a stopped job (keptPercent keeps where it stopped)", () => {
    expect(jobPercent(job({ status: "ready", stage: null, progress: 100 }), T0)).toBe(100);
    expect(jobPercent(job({ status: "failed", stage: null, progress: null }), T0)).toBe(0);
    for (let s = 0; s < 3600; s += 7) expect(jobPercent(job(), T0 + s * 1000)).toBeLessThan(100);
  });

  it("waiting stays at 2 or less, whatever the time or the number", () => {
    for (let s = 0; s < 600; s += 5) {
      expect(jobPercent(job({ stage: "waiting", progress: null }), T0 + s * 1000)).toBeLessThanOrEqual(2);
      expect(jobPercent(job({ stage: "waiting", progress: 2 }), T0 + s * 1000)).toBeLessThanOrEqual(2);
    }
  });

  it("drawing eases 30 to 80 slowly in and out over the expected time, and never reaches the answer (85) by time alone", () => {
    const d = job({ stage: "drawing", progress: 30, stageAt: at(0) });
    const span = drawingSeconds(d);
    expect(jobPercent(d, T0)).toBe(30);
    let last = 0;
    for (let s = 0; s <= span * 20; s += 1) {
      const p = jobPercent(d, T0 + s * 1000);
      expect(p).toBeGreaterThanOrEqual(last);
      expect(p).toBeLessThanOrEqual(DRAWING_TOP);
      last = p;
    }
    expect(last).toBe(DRAWING_TOP);
    // slow at the start and the end, quicker in the middle
    const step = (a: number, b: number) => jobPercent(d, T0 + b * 1000) - jobPercent(d, T0 + a * 1000);
    const tenth = span / 10;
    expect(step(0, tenth)).toBeLessThan(step(span / 2 - tenth / 2, span / 2 + tenth / 2));
    expect(step(span - tenth, span)).toBeLessThan(step(span / 2 - tenth / 2, span / 2 + tenth / 2));
  });

  it("takes longer for Opus and high effort", () => {
    expect(drawingSeconds({ model: "opus-5-5", effort: "high" })).toBeGreaterThan(drawingSeconds({ model: "sonnet-5", effort: "medium" }));
    expect(drawingSeconds({ model: null, effort: null })).toBeGreaterThan(0);
  });

  it("looking: photo i of n eases towards, never to, the next photo's milestone", () => {
    // 4 photos: 5, 10, 15, 20 are the milestones; 25 when all are read
    for (const [p, next] of [
      [5, 10],
      [10, 15],
      [15, 20],
      [20, 25],
    ] as const) {
      const d = job({ stage: "looking", progress: p, stageAt: at(0) });
      expect(jobPercent(d, T0)).toBe(p);
      expect(jobPercent(d, T0 + 600_000)).toBeLessThan(next);
      expect(jobPercent(d, T0 + 600_000)).toBeGreaterThanOrEqual(p);
    }
  });

  it("checking: the answer (85) and each check hold their real number (the next one may be a single step up)", () => {
    for (const p of [85, 86, 87, 92, 95, 97]) {
      const d = job({ stage: "checking", progress: p });
      expect(jobPercent(d, T0)).toBe(p);
      expect(jobPercent(d, T0 + 3_600_000)).toBe(p);
      expect(jobPercent(d, T0 + 3_600_000, T0)).toBe(p);
    }
  });

  it("a repair round (88: the model is asked again) eases towards, never to, its answer (92)", () => {
    const d = job({ stage: "checking", progress: 88 });
    expect(jobPercent(d, T0, T0)).toBe(88);
    expect(jobPercent(d, T0 + 3_600_000, T0)).toBe(91);
  });

  it("eases from when the milestone was first seen, not from the stage's start (no jump to the top of the ease)", () => {
    // the looking stage began a minute ago; photo 1 of 4 is read just now (10): it starts at 10, not at 14
    const d = job({ stage: "looking", progress: 10, stageAt: at(0) });
    const now = T0 + 60_000;
    expect(jobPercent(d, now)).toBe(14);
    expect(jobPercent(d, now, now)).toBe(10);
    expect(jobPercent(d, now + 1000, now)).toBeLessThan(14);
    expect(jobPercent(d, now + 600_000, now)).toBe(14);
  });

  it("keptPercent eases each new milestone from when it was first seen", () => {
    const d = (p: number) => job({ stage: "looking", progress: p, stageAt: at(0) });
    expect(keptPercent(d(5), T0 + 60_000)).toBe(5);
    expect(keptPercent(d(5), T0 + 60_000 + 600_000)).toBe(9);
    // the next photo is read: it starts at its own number (10), not at the top of its ease (14)
    expect(keptPercent(d(10), T0 + 700_000)).toBe(10);
    expect(keptPercent(d(10), T0 + 700_000 + 600_000)).toBe(14);
  });

  it("the start (2) eases up to 4, before the photos are read", () => {
    expect(jobPercent(job({ stage: "looking", progress: 2 }), T0)).toBe(2);
    expect(jobPercent(job({ stage: "looking", progress: 2 }), T0 + 600_000)).toBe(4);
  });

  it("an older API (no progress): the stage bar, capped at 80 until the answer, so it never sits at 99", () => {
    for (const stage of ["waiting", "looking", "drawing", null] as const) {
      for (let s = 0; s < 3600; s += 11) {
        const p = jobPercent(job({ stage, progress: undefined, stageAt: undefined }), T0 + s * 1000);
        expect(p).toBeLessThanOrEqual(stage === "waiting" ? 2 : DRAWING_TOP);
      }
    }
    expect(jobPercent(job({ stage: "checking", progress: undefined }), T0 + 3_600_000)).toBeLessThanOrEqual(95);
  });
});

describe("keptPercent: only ever up within a run, and a reload keeps it", () => {
  it("a late stage read (waiting again) or an earlier clock never takes it back", () => {
    const d = job({ stage: "drawing", progress: 30 });
    const high = keptPercent(d, T0 + 40_000);
    expect(high).toBeGreaterThan(30);
    expect(keptPercent(job({ stage: "waiting", progress: null }), T0 + 41_000)).toBe(high);
    expect(keptPercent(d, T0)).toBe(high);
  });

  it("survives a reload (memory gone, localStorage stays), and Try again (a new task) starts over", () => {
    const high = keptPercent(job(), T0 + 50_000);
    expect(JSON.parse(localStorage.getItem(PERCENT_KEY)!)).toEqual({ "d1:t1": high });
    forgetPercents();
    expect(keptPercent(job({ stage: "waiting", progress: null }), T0)).toBe(high);
    expect(keptPercent(job({ taskId: "t2", stage: "waiting", progress: null }), T0)).toBe(0);
  });

  it("Ready is 100 (the run is forgotten); Stopped keeps where it stopped", () => {
    const high = keptPercent(job(), T0 + 50_000);
    expect(keptPercent(job({ status: "failed", stage: null, progress: null }), T0 + 60_000)).toBe(high);
    expect(keptPercent(job({ status: "ready", stage: null, progress: 100 }), T0 + 60_000)).toBe(100);
    expect(JSON.parse(localStorage.getItem(PERCENT_KEY)!)).toEqual({});
  });

  it("keeps only the newest runs on the device", () => {
    for (let i = 0; i < 60; i += 1) keptPercent(job({ draftId: `d${i}` }), T0 + 50_000);
    expect(Object.keys(JSON.parse(localStorage.getItem(PERCENT_KEY)!)).length).toBeLessThanOrEqual(40);
    expect(JSON.parse(localStorage.getItem(PERCENT_KEY)!)).toHaveProperty("d59:t1");
  });

  it("works with no storage at all (memory only)", () => {
    localStorage.setItem(PERCENT_KEY, "not json");
    expect(keptPercent(job(), T0 + 50_000)).toBeGreaterThan(30);
  });
});

describe("the step line and the photo being looked at", () => {
  it("says one plain line per stage, and which photo only while it really looks", () => {
    expect(jobStep(job({ stage: "waiting", progress: null }))).toBe("Waiting for the helper");
    expect(jobStep(job({ stage: "looking", progress: 10 }))).toBe("Looking at your photos (2 of 4)");
    expect(jobStep(job({ stage: "looking", progress: null }))).toBe("Looking at your photos");
    expect(jobStep(job({ stage: "drawing" }))).toBe("Drawing your car");
    expect(jobStep(job({ stage: "drawing", kind: "person" }))).toBe("Drawing your character");
    expect(jobStep(job({ stage: "checking", progress: 88 }))).toBe("Checking the details");
    expect(jobStep(job({ status: "ready", stage: null }))).toBeNull();
    expect(lookingAt(job({ stage: "looking", progress: 5 }))).toBe(0);
    expect(lookingAt(job({ stage: "looking", progress: 20 }))).toBe(3);
    expect(lookingAt(job({ stage: "looking", progress: 2 }))).toBe(0);
    expect(lookingAt(job({ stage: "drawing", progress: 30 }))).toBeNull();
    expect(lookingAt(job({ stage: "looking", progress: null }))).toBeNull();
  });

  it("follows the agent's own rule (5 + 20*i//n after photo i) for any number of photos", () => {
    const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ assetId: `a${i}`, url: `https://x/${i}.png`, side: "outside" as const }));
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const mark = (i: number) => 5 + Math.floor((20 * i) / n);
      for (let i = 0; i < n; i += 1) {
        // after photo i is read (i of n), the agent is looking at photo i + 1
        const d = job({ stage: "looking", progress: mark(i), stageAt: at(0), photos: photos(n) });
        expect(lookingAt(d)).toBe(i);
        expect(jobStep(d)).toBe(`Looking at your photos (${i + 1} of ${n})`);
        // and it eases towards the next photo's mark, never to it
        expect(jobPercent(d, T0 + 600_000, T0)).toBe(Math.max(mark(i), mark(i + 1) - 1));
      }
    }
    // 3 photos: photo 1 read is 11 (photo 2 now), photo 2 read is 18 (photo 3 now)
    expect(lookingAt(job({ stage: "looking", progress: 11, photos: photos(3) }))).toBe(1);
    expect(lookingAt(job({ stage: "looking", progress: 18, photos: photos(3) }))).toBe(2);
    // 8 photos: photo 1 read is 7
    expect(lookingAt(job({ stage: "looking", progress: 7, photos: photos(8) }))).toBe(1);
  });
});

describe("a finished job", () => {
  it("celebrates once per draft on this device, even when seen later", () => {
    expect(seenReady("d1")).toBe(false);
    markSeenReady("d1");
    markSeenReady("d1");
    expect(seenReady("d1")).toBe(true);
    expect(seenReady("d2")).toBe(false);
    expect(JSON.parse(localStorage.getItem(SEEN_READY_KEY)!)).toEqual(["d1"]);
  });

  it("a job saved as a vehicle by itself opens that vehicle once ready with nothing else to pick", () => {
    const one = job().options.concat([{ kind: "car" } as never]);
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: "c9", status: "ready", options: one })).toBe("/stories/vehicles/c9");
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: null, status: "ready", options: one })).toBe("/stories/vehicles/draft/d1");
  });

  it("after Make more on a saved job, its card opens the job's own page (running, or with others to pick from)", () => {
    const opts = (n: number) => Array.from({ length: n }, () => ({ kind: "car" }) as never);
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: "c9", status: "designing", options: opts(1) })).toBe("/stories/vehicles/draft/d1");
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: "c9", status: "ready", options: opts(4) })).toBe("/stories/vehicles/draft/d1");
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: "c9", status: "failed", options: opts(1) })).toBe("/stories/vehicles/draft/d1");
  });

  it("the kind tag of a vehicle from photos is its design's own family, \"Vehicle\" before there is one", () => {
    const bike = { kind: "car", name: "Zoom", car: { body: "motorbike" } } as never;
    expect(jobKindWord(job({ autoSave: true, vehicle: "car", options: [] }))).toBe("Vehicle");
    expect(jobKindWord(job({ autoSave: true, vehicle: "car", status: "ready", options: [bike] }))).toBe("Motorbike");
    expect(jobKindWord(job({ vehicle: "truck", options: [] }))).toBe("Truck");
    expect(jobKindWord(job({ kind: "person", options: [] }))).toBe("Person");
  });

  it("Keep it's name is made unique against the cast, as the API does", () => {
    expect(uniqueName("Bolt", ["Comet"])).toBe("Bolt");
    expect(uniqueName("Bolt", ["bolt"])).toBe("Bolt 2");
    expect(uniqueName(" Bolt  ", ["BOLT", "bolt 2"])).toBe("Bolt 3");
    expect(uniqueName("", [])).toBe("Vehicle");
    const long = "A".repeat(40);
    expect(uniqueName(long, ["a".repeat(30)])).toBe(`${"A".repeat(28)} 2`);
  });
});

describe("the API's percent as read", () => {
  it("is a whole 0..100 or null; an older API's draft is left as it is", () => {
    expect(vehicleDraft(job({ progress: 42.6 })).progress).toBe(43);
    expect(vehicleDraft(job({ progress: 140 })).progress).toBe(100);
    expect(vehicleDraft(job({ progress: "x" as never })).progress).toBeNull();
    const old = job();
    delete old.progress;
    expect(vehicleDraft(old)).toBe(old);
  });
});
