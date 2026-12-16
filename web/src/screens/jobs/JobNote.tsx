import { Icon } from "../../components/Icon.tsx";
import type { Job } from "../../api/types.ts";

/** The job's own short note while it is queued or running, e.g. "Picking up where it stopped…" after the app picked a
 * stopped job back up on its own (CONTRACTS §30). Nothing once the job has ended. */
export function JobNote({ job }: { job: Pick<Job, "status" | "note"> }) {
  if (!job.note || (job.status !== "running" && job.status !== "queued")) return null;
  return (
    <p className="panel__note job-note" role="status">
      <Icon name="retry" size={18} />
      <span>{job.note}</span>
    </p>
  );
}

/** The one plain sentence for a job that found fewer good moments than its minimum (BR-04 AC2). */
export function shortLine(found: number): string {
  if (found <= 0) return "This video had no good moments.";
  return found === 1 ? "This video only had 1 good moment." : `This video only had ${found} good moments.`;
}

/**
 * A finished job that made fewer clips than its minimum because the video had fewer good moments says so, once, in
 * plain words (BR-04 AC2). Nothing when `shortOf` is absent (enough clips, or an agent from before the field).
 */
export function JobShortNote({ job }: { job: Pick<Job, "status" | "clipCount"> & { shortOf?: unknown } }) {
  const short = typeof job.shortOf === "number" ? job.shortOf > 0 : job.shortOf === true;
  if (!short || job.status !== "ready") return null;
  return (
    <p className="panel__note job-short" role="note">
      <Icon name="info" size={18} />
      <span>{shortLine(job.clipCount)}</span>
    </p>
  );
}
