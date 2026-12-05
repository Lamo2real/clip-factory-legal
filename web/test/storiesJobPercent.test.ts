// Clips Funded §67: a design job's real percent. The agent writes milestones (`progress`: start 2, photos read 5..25,
// the model asked 30, the answer 85, checking 88/92, each option checked up to 97); the card and the job page ease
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
  jobPercent,
  jobStep,
  keptPercent,
  lookingAt,
  markSeenReady,
  PERCENT_KEY,
  seenReady,
  SEEN_READY_KEY,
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

  it("checking: the answer (85) and each check ease a little, never past 96 before ready", () => {
    for (const p of [85, 88, 92, 95, 97]) {
      const d = job({ stage: "checking", progress: p });
      expect(jobPercent(d, T0)).toBe(p);
      expect(jobPercent(d, T0 + 3_600_000)).toBeLessThanOrEqual(Math.max(96, p));
      expect(jobPercent(d, T0 + 3_600_000)).toBeLessThan(100);
    }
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

  it("a job saved as a vehicle by itself opens that vehicle", () => {
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: "c9" })).toBe("/stories/vehicles/c9");
    expect(jobHref({ draftId: "d1", kind: "car", characterId: null, savedCharacterId: null })).toBe("/stories/vehicles/draft/d1");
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
