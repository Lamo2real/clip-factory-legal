import { describe, expect, it } from "vitest";
import type { Step } from "../src/api/types.ts";
import { JOB_PHASES, jobPercent, jobPhase, jobProgress, PHASE_OF, WORKING_CAP } from "../src/lib/jobProgress.ts";

// Owner report 2026-11-20: the job page said 100% with a full bar while "Check each clip" was still running. Only a
// ready job is ever full.
describe("jobProgress", () => {
  it("never shows 100% for a job that is not ready", () => {
    for (const status of ["queued", "running", "failed", "canceled"] as const) {
      expect(jobProgress({ status, progress: 1 })).toBe(WORKING_CAP);
      expect(jobPercent({ status, progress: 1 })).toBe(99);
      expect(jobPercent({ status, progress: 0.998 })).toBe(99);
    }
  });

  it("shows 100% for a ready job", () => {
    expect(jobPercent({ status: "ready", progress: 1 })).toBe(100);
    expect(jobPercent({ status: "ready", progress: 0.4 })).toBe(100);
  });

  it("keeps a real value and handles junk", () => {
    expect(jobPercent({ status: "running", progress: 0.86 })).toBe(86);
    expect(jobProgress({ status: "running", progress: -1 })).toBe(0);
    expect(jobProgress({ status: "running", progress: Number.NaN })).toBe(0);
  });
});

// §100.5 J1: the pipeline's steps grouped into the five step dots a job's row shows. The mapping is pinned here.
describe("jobPhase", () => {
  const KEYS = ["resolve", "download", "transcribe", "analyze", "watch", "select", "render", "checklist", "captions", "finalize"] as const;
  const at = (done: number, last: Step["status"] = "running"): Step[] =>
    KEYS.map((key, i) => ({ key, label: key, status: i < done ? "done" : i === done ? last : "pending" }));

  it("groups the ten steps into five phases", () => {
    expect(JOB_PHASES).toEqual(["Get the video", "Find moments", "Cut", "Captions", "Finish"]);
    expect(KEYS.map((k) => PHASE_OF[k])).toEqual([1, 1, 2, 2, 2, 2, 3, 3, 4, 5]);
  });

  it("is the phase of the first step that is not done", () => {
    expect(KEYS.map((_, i) => jobPhase({ status: "running", steps: at(i) }).step)).toEqual([1, 1, 2, 2, 2, 2, 3, 3, 4, 5]);
    expect(jobPhase({ status: "running", steps: at(6) })).toEqual({ step: 3, total: 5, name: "Cut", failed: false });
  });

  it("a skipped step counts as passed (the mock's jobs with a step left out)", () => {
    const steps = at(5);
    steps[4] = { ...steps[4]!, status: "skipped" };
    expect(jobPhase({ status: "running", steps }).step).toBe(2);
    const nine = at(7).filter((s) => s.key !== "watch");
    expect(jobPhase({ status: "running", steps: nine }).step).toBe(3);
  });

  it("ready is every dot done; a failed job's phase is where it stopped", () => {
    expect(jobPhase({ status: "ready", steps: at(10) })).toEqual({ step: 6, total: 5, name: "Ready", failed: false });
    expect(jobPhase({ status: "failed", steps: at(1, "failed") })).toMatchObject({ step: 1, failed: true });
  });

  it("a job with no steps yet is at the first phase; a later new step takes the phase before it", () => {
    expect(jobPhase({ status: "queued", steps: [] }).step).toBe(1);
    const steps = at(7);
    steps.splice(7, 0, { key: "brand_new" as Step["key"], label: "New", status: "running" });
    steps[8] = { ...steps[8]!, status: "pending" };
    expect(jobPhase({ status: "running", steps }).step).toBe(3);
  });
});
