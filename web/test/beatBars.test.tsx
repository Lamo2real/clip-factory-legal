// The job page's moments (CONTRACTS §100.5 J2): the beat bars come from the job's own clips only (their place in the
// video and their score), one ring per clip that can be opened, and the hidden table lists every clip.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Clip, Job } from "../src/api/types.ts";
import { barsThatFit, JobMoments, MAX_MOMENT_BARS, momentBars, MOST_MOMENT_BARS } from "../src/screens/jobs/JobDetail.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clip = (clipId: string, sourceStart: number, score: number, status: Clip["status"] = "review"): Clip =>
  ({ clipId, jobId: "J", rank: 1, status, sourceStart, sourceEnd: sourceStart + 30, score, durationSec: 30 }) as Clip;

describe("momentBars", () => {
  it("is one bar per 30 s with each clip's score, and nothing made up", () => {
    const m = momentBars(600, [clip("a", 65, 9), clip("b", 400, 6), clip("c", 410, 8, "declined")])!;
    expect(m.step).toBe(30);
    expect(m.bars).toHaveLength(20);
    // 65 s is the third bar; 400 and 410 s share the 14th, whose best clip to open is b (c was thrown away).
    expect(m.bars[2]).toMatchObject({ value: 9, beat: true, tip: "1:00 · score 9" });
    expect(m.bars[13]).toMatchObject({ value: 6, beat: true });
    expect(m.open[13]?.clipId).toBe("b");
    // Every other bar has no clip: zero, neutral, and says so.
    expect(m.bars.filter((b) => b.value > 0)).toHaveLength(2);
    expect(m.bars[0]).toMatchObject({ value: 0, beat: false, tip: "0:00 · no clip" });
    expect(m.ticks).toEqual(["0:00", "5:00", "10:00"]);
    expect(m.rows).toEqual([
      ["1:05", "9 of 10"],
      ["6:40", "6 of 10"],
      ["6:50", "8 of 10, thrown away"],
    ]);
  });

  it("a thrown-away clip alone is a neutral bar, with no ring to open", () => {
    const m = momentBars(120, [clip("c", 30, 7, "declined")])!;
    expect(m.bars[1]).toMatchObject({ value: 7, beat: false });
    expect(m.open.filter(Boolean)).toHaveLength(0);
  });

  it("a long video gets more seconds a bar, never more bars than fit", () => {
    const m = momentBars(4 * 3600 + 40 * 60, [clip("a", 1000, 9)])!;
    expect(m.bars.length).toBeLessThanOrEqual(MAX_MOMENT_BARS);
    expect(m.step % 30).toBe(0);
    expect(momentBars(4 * 3600 + 40 * 60, [clip("a", 1000, 9)], 44)!.bars.length).toBeLessThanOrEqual(44);
  });

  it("no clips with a place in the video, or no length: no chart", () => {
    expect(momentBars(600, [])).toBeNull();
    expect(momentBars(undefined, [clip("a", Number.NaN, 9)])).toBeNull();
  });

  it("fits the bars to the panel: 10 px a bar on a phone, 16 from 768", () => {
    expect(barsThatFit(316, false)).toBe(32);
    expect(barsThatFit(698, true)).toBe(44);
    expect(barsThatFit(5000, true)).toBe(MOST_MOMENT_BARS);
  });
});

describe("JobMoments", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const job = { jobId: "J", source: { durationSec: 600 } } as Job;

  it("draws one ring per clip that opens, a summary label, the caption and the hidden table", () => {
    const clips = [clip("a", 65, 9), clip("b", 300, 7, "posted"), clip("c", 500, 5, "declined")];
    act(() => root.render(<JobMoments job={job} clips={clips} />));
    expect(host.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("3 moments along the 10 min video");
    expect(host.querySelectorAll(".beat-bars__bar.is-beat")).toHaveLength(2);
    const rings = [...host.querySelectorAll(".beat-bars__ring")].map((r) => r.getAttribute("aria-label"));
    expect(rings).toEqual(["Open the clip at 1:05", "Open the clip at 5:00"]);
    expect(host.querySelector(".beat-bars__caption")?.textContent).toContain("3 moments found");
    const cells = [...host.querySelectorAll("table tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(cells).toEqual([
      ["1:05", "9 of 10"],
      ["5:00", "7 of 10"],
      ["8:20", "5 of 10, thrown away"],
    ]);
  });

  it("shows nothing while the job has no clips yet", () => {
    act(() => root.render(<JobMoments job={job} clips={[]} />));
    expect(host.querySelector(".job-moments")).toBeNull();
  });
});
