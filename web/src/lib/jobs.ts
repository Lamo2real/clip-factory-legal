import type { Job } from "../api/types.ts";

/** A job still being made: queued or running. */
export const isJobWorking = (j: Pick<Job, "status">) => j.status === "running" || j.status === "queued";
