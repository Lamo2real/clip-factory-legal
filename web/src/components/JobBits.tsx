import type { Job, JobStatus, Step } from "../api/types.ts";
import { duration, PLATFORM_LABEL } from "../lib/format.ts";
import { DrawIcon, Icon, type IconName } from "./Icon.tsx";
import { Glide } from "./Glide.tsx";
import { PlatformMark } from "./PlatformMark.tsx";
import { Pill, type Tone } from "./ui.tsx";

/** The job status pill (UX_DESIGN_SYSTEM.md "Job status pill"): plain words, never "Failed" (§12.4). */
export const JOB_STATUS: Record<JobStatus, { label: string; tone: Tone; icon: IconName }> = {
  queued: { label: "Waiting", tone: "neutral", icon: "clock" },
  running: { label: "Working", tone: "success", icon: "bolt" },
  ready: { label: "Ready", tone: "bone", icon: "checkCircle" },
  failed: { label: "Didn't work", tone: "vermilion", icon: "alert" },
  canceled: { label: "Canceled", tone: "neutral", icon: "stop" },
};

/**
 * `draw`: the job just turned Ready while the owner watched (§79 L1): its tick draws itself in, once. A job that was
 * already Ready when the page opened, every other state and every list at rest keep the plain pill.
 */
export function JobStatusPill({ status, draw = false }: { status: JobStatus; draw?: boolean }) {
  const s = JOB_STATUS[status];
  return (
    <Pill tone={s.tone} icon={s.icon} drawDelay={draw && status === "ready" ? 120 : undefined}>
      {s.label}
    </Pill>
  );
}

export function jobTitle(job: Job): string {
  return job.source.title || job.source.filename || job.source.url || "Untitled video";
}

export function SourceThumb({ job, className = "" }: { job: Job; className?: string }) {
  return (
    <span className={`thumb ${className}`}>
      {job.source.thumbnailUrl ? <img src={job.source.thumbnailUrl} alt="" loading="lazy" /> : null}
      <span className="thumb__mark" title={PLATFORM_LABEL[job.source.platform]}>
        <PlatformMark platform={job.source.platform} size={16} />
      </span>
    </span>
  );
}

export function sourceMeta(job: Job): string {
  const parts: string[] = [PLATFORM_LABEL[job.source.platform]];
  if (job.source.channel) parts.push(job.source.channel);
  if (job.source.durationSec) parts.push(duration(job.source.durationSec));
  return parts.join(" · ");
}

const STEP_ICON: Record<Step["status"], IconName | null> = {
  done: "check",
  failed: "x",
  skipped: "minus",
  running: null,
  pending: null,
};

/** The step ticks draw one after another this far apart when a job finishes on screen (§79 L5). */
export const STEP_DRAW_STAGGER_MS = 50;

/**
 * The pipeline as a vertical timeline. The running step pulses; finished steps fill the rail.
 * `draw`: the job just finished while it was watched, so each done tick draws its own line in reading order
 * (DrawIcon, 50 ms apart; shown whole under calm motion). `fresh`: a job that has only just been started, so its first
 * step's dot pulses once to say "it started" (jobs-lib.css .timeline__step.is-fresh).
 */
export function StepTimeline({ steps, draw = false, fresh = false }: { steps: Step[]; draw?: boolean; fresh?: boolean }) {
  let done = 0;
  return (
    <>
      {/* Mirror the saved steps, including older jobs. The list below carries their names and status. */}
      {steps.length > 0 && (
        <div className="job-steps" aria-hidden="true">
          <Glide active=".is-running" />
          {steps.map((step, index) => (
            <span key={step.key} className={`job-steps__number is-${step.status}`}>
              <span className="job-steps__dot">{index + 1}</span>
            </span>
          ))}
        </div>
      )}
      <ol className="timeline">
        {steps.map((s, i) => {
          const icon = STEP_ICON[s.status];
          const at = s.status === "done" ? done++ : 0;
          return (
            <li key={s.key} aria-current={s.status === "running" ? "step" : undefined} className={`timeline__step is-${s.status}${fresh && i === 0 ? " is-fresh" : ""}`} style={{ ["--i" as string]: i }}>
              <span className="timeline__node" aria-hidden="true">
                {icon && draw && s.status === "done" ? (
                  <DrawIcon name={icon} size={14} delay={at * STEP_DRAW_STAGGER_MS} />
                ) : icon ? (
                  <Icon name={icon} size={14} />
                ) : null}
              </span>
              <span className="timeline__text">
                <span className="timeline__label">
                  {s.label}
                  <span className="sr-only">
                    {", "}
                    {s.status === "done"
                      ? "done"
                      : s.status === "running"
                        ? "in progress"
                        : s.status === "failed"
                          ? "failed"
                          : s.status === "skipped"
                            ? "skipped"
                            : "not started"}
                  </span>
                </span>
                {s.message ? <span className="timeline__msg user-text">{s.message}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
