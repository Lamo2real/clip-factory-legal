import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resumedJob } from "../src/api/mock/fixtures.ts";
import { JobNote } from "../src/screens/jobs/JobNote.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("JobNote", () => {
  it("says the job is picking up where it stopped while it is queued or running", () => {
    const job = resumedJob();
    act(() => root.render(<JobNote job={job} />));
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Picking up where it stopped…");
    act(() => root.render(<JobNote job={{ ...job, status: "running" }} />));
    expect(host.textContent).toBe("Picking up where it stopped…");
  });

  it("shows nothing once the job has ended or without a note", () => {
    const job = resumedJob();
    for (const status of ["ready", "failed", "canceled"] as const) {
      act(() => root.render(<JobNote job={{ ...job, status }} />));
      expect(host.textContent).toBe("");
    }
    act(() => root.render(<JobNote job={{ ...job, note: undefined }} />));
    expect(host.textContent).toBe("");
  });

  it("keeps the steps already done and the progress in the fixture", () => {
    const job = resumedJob();
    expect(job.progress).toBeGreaterThan(0.7);
    expect(job.steps.find((s) => s.key === "select")?.status).toBe("done");
  });
});

describe("JobShortNote (BR-04 AC2)", () => {
  it("says plainly when the video had fewer good moments than the minimum", async () => {
    const { JobShortNote, shortLine } = await import("../src/screens/jobs/JobNote.tsx");
    act(() => root.render(<JobShortNote job={{ status: "ready", clipCount: 3, shortOf: 2 }} />));
    expect(host.textContent).toBe("This video only had 3 good moments.");
    expect(shortLine(1)).toBe("This video only had 1 good moment.");
    expect(shortLine(0)).toBe("This video had no good moments.");
  });

  it("shows nothing when shortOf is missing (enough clips, or an agent from before the field) or the job is not done", async () => {
    const { JobShortNote } = await import("../src/screens/jobs/JobNote.tsx");
    act(() => root.render(<JobShortNote job={{ status: "ready", clipCount: 3 }} />));
    expect(host.textContent).toBe("");
    act(() => root.render(<JobShortNote job={{ status: "ready", clipCount: 8, shortOf: 0 }} />));
    expect(host.textContent).toBe("");
    act(() => root.render(<JobShortNote job={{ status: "running", clipCount: 3, shortOf: 2 }} />));
    expect(host.textContent).toBe("");
  });
});
