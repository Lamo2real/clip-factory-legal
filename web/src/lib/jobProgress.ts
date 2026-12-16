import type { Job } from "../api/types.ts";

/** The most a job that is not finished shows: 100% means done, so it is kept for a ready job only. */
export const WORKING_CAP = 0.99;

/** How full a job's bar is (0..1). Only a ready job is full; any other job stays at 99% at most, even if the record
 *  says more (a run before the fix of 2026-11-20 could write 100% while steps were left). */
export function jobProgress(job: Pick<Job, "status" | "progress">): number {
  if (job.status === "ready") return 1;
  const p = Number(job.progress);
  if (!Number.isFinite(p)) return 0;
  return Math.min(WORKING_CAP, Math.max(0, p));
}

/** The same as a whole percent, for the number beside the bar. */
export function jobPercent(job: Pick<Job, "status" | "progress">): number {
  return Math.round(jobProgress(job) * 100);
}

/** The five phases a job's row and Home's Working now show as step dots (CONTRACTS §100.5 J1): the ten pipeline steps
 *  grouped in plain words. */
export const JOB_PHASES = ["Get the video", "Find moments", "Cut", "Captions", "Finish"] as const;

/** Which phase (1 to 5) each step belongs to. A step added later takes the phase of the step before it. */
export const PHASE_OF: Readonly<Record<string, number>> = {
  resolve: 1,
  download: 1,
  transcribe: 2,
  analyze: 2,
  watch: 2,
  select: 2,
  render: 3,
  checklist: 3,
  captions: 4,
  finalize: 5,
};

export interface JobPhase {
  /** 1 to 5; 6 once the job is ready (every dot done). */
  step: number;
  total: number;
  /** The current phase's name ("Cut"), or "Ready". */
  name: string;
  /** The current phase is where it stopped with an error. */
  failed: boolean;
}

/** Where a job is, in five phases: the phase of its first step that is not done (or skipped). */
export function jobPhase(job: Pick<Job, "status" | "steps">): JobPhase {
  const total = JOB_PHASES.length;
  if (job.status === "ready") return { step: total + 1, total, name: "Ready", failed: false };
  let phase = 1;
  // No steps yet (a job just queued): the first phase. Every step done but not ready yet: the last.
  let step = job.steps?.length ? total : 1;
  for (const s of job.steps ?? []) {
    phase = PHASE_OF[s.key] ?? phase;
    if (s.status !== "done" && s.status !== "skipped") {
      step = phase;
      break;
    }
  }
  return { step, total, name: JOB_PHASES[step - 1]!, failed: job.status === "failed" };
}
