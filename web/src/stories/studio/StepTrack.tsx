// The eight production steps of a story (docs/CONTRACTS.md §45.9, §45.16.5): Write the story, Check the facts, Draw
// the scenes, Animate, Add sounds and music, Add captions, Put it together, Ready to watch. Each shows done, now,
// waiting, skipped or stopped, with "Scene 3 of 6" while a step works through the scenes, and the eased progress bar.
// A video made from the owner's own script (§45.46) says "Your script" and "Add your words" (the job's own labels, as
// the API gives them) and "Setting up your scenes…" while it runs.
//
// The reel look (CONTRACTS §101 S14): the compact track is the slate's row form, one step dot a step and the step number
// beside it in the mono figures ("04/08"), so a video's place reads at a glance. StepsDone is the setup's twin: a dot a
// step, so many done, read as "2 of 11 done".
//
// The calm look: the full track is one long step bar. The step the video is on sits on a raised white tile that
// slides to the next one (<Glide>).
import { useState } from "react";
import { Glide } from "../../components/Glide.tsx";
import { two } from "../glass/reel/index.ts";
import { STEP_ORDER, type ProductionJob, type StepKey, type Story, type StoryStatus, type StoryStep } from "../api/types.ts";
import { ProgressBar } from "./kit.tsx";
import { stepLabel } from "./ownScript.ts";
import { DrawTick } from "./tick.tsx";
import { OWN_STEP_WORD, STEP_WORD } from "./words.ts";

/** The steps to draw: the job's own, else what the story says (stale steps still to make, the rest done). */
export function stepsOf(job: ProductionJob | null, story: Pick<Story, "stale" | "status" | "ownScript"> | null): StoryStep[] {
  const label = (key: StepKey) => stepLabel(key, story?.ownScript);
  if (job && job.contentType === "animation" && job.steps.length) {
    const byKey = new Map(job.steps.map((s) => [s.key, s]));
    return STEP_ORDER.map((key) => byKey.get(key) ?? { key, label: label(key), status: "pending" });
  }
  const stale = new Set<StepKey>(story?.stale ?? STEP_ORDER);
  return STEP_ORDER.map((key) => ({ key, label: label(key), status: stale.has(key) ? "pending" : "done" }));
}

/** The step working now, or the one that stopped. */
export function currentStep(steps: StoryStep[]): StoryStep | null {
  return steps.find((s) => s.status === "running") ?? steps.find((s) => s.status === "failed") ?? null;
}

/** One plain line: what is happening now (a rejected video's last run is never "ready to watch"); `own`: a video made
 * from the owner's own script ("Setting up your scenes…", "Adding your words…"). */
export function nowLine(job: ProductionJob | null, steps: StoryStep[], status?: StoryStatus, own = false): string {
  if (!job) return "";
  if (status === "rejected") return "Not used. It won't be posted.";
  if (job.status === "queued") return "Getting ready to start…";
  if (job.status === "failed") return job.error ?? "Making the video stopped. Tap Try again.";
  if (job.status === "canceled") return "You stopped this one.";
  if (job.status === "ready") return "All done! It's ready to watch.";
  if (job.status === "needs_check") return "Made, but some facts need checking.";
  const now = currentStep(steps);
  if (!now) return "Working…";
  const word = now.key === "portrait" ? "Drawing the picture" : ((own ? OWN_STEP_WORD[now.key as StepKey] : undefined) ?? STEP_WORD[now.key as StepKey] ?? now.label);
  return now.n && now.n > 1 ? `${word}: scene ${Math.min(now.n, (now.i ?? 0) + 1)} of ${now.n}` : `${word}…`;
}

/** The step a video is on, from 1 ("04" of "08"): the one working or stopped, else the first not done, else the last. */
export function stepAt(steps: StoryStep[]): number {
  const now = currentStep(steps);
  if (now) return steps.indexOf(now) + 1;
  const next = steps.findIndex((s) => s.status === "pending");
  return next >= 0 ? next + 1 : steps.length;
}

/**
 * The setup's progress as step dots (CONTRACTS §101 S14): one dot a step, the done ones in the light ink, the shown step
 * in Clips Funded's accent, the rest (a skipped one too) a faint fill. With `steps` each dot is that step's own state
 * and `at` (from 0) is the step shown beside them, so the dots, the figure and the title tell the same step; without,
 * the first `done` dots are done and the next one is lit. A progress bar for readers ("2 of 11 done"); the dots are
 * its picture.
 */
export function StepsDone({
  done,
  total,
  steps,
  at,
  className,
}: {
  done: number;
  total: number;
  steps?: readonly { state: "done" | "skipped" | "todo" }[];
  at?: number;
  className?: string;
}) {
  const n = Math.max(1, Math.round(total));
  const d = Math.max(0, Math.min(n, Math.round(done)));
  const words = `${d} of ${n} done`;
  const state = (i: number): "done" | "now" | "skipped" | "off" => {
    if (!steps) return i < d ? "done" : i === d ? "now" : "off";
    if (i === at) return "now";
    const s = steps[i]!.state;
    return s === "done" ? "done" : s === "skipped" ? "skipped" : "off";
  };
  return (
    <span className={`st-reel-dots st-steps-done${className ? ` ${className}` : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={d} aria-valuetext={words} aria-label={words}>
      {Array.from({ length: steps ? steps.length : n }, (_, i) => {
        const st = state(i);
        return <i key={i} className={`st-reel-dot${st === "done" ? " st-reel-dot--done" : st === "now" ? " st-reel-dot--now" : ""}`} data-state={st} />;
      })}
    </span>
  );
}

// A done step shows a tick (drawn, below); the rest a mark or the step's number.
const MARK: Record<StoryStep["status"], string> = { done: "", running: "", pending: "", failed: "!", skipped: "–" };

export function StepTrack({
  job,
  story,
  compact = false,
  label = "Making the video",
  bar = true,
  line = true,
  slate = false,
}: {
  job: ProductionJob | null;
  story: Pick<Story, "stale" | "status" | "ownScript"> | null;
  compact?: boolean;
  label?: string;
  /** the eased progress bar (off where the page shows the progress itself: a video's preview dial) */
  bar?: boolean;
  /** the "what is happening now" line (off where the preview says it) */
  line?: boolean;
  /** the slate's figure beside the dots ("04/08"), in the mono figures (the compact rows) */
  slate?: boolean;
}) {
  const steps = stepsOf(job, story);
  // The steps already done when the track first showed: their ticks are there at once. A step that finishes while it
  // is on screen draws its tick in (MOTION-SPEC §7, Production: the done step's tick draws).
  const [doneAtStart] = useState(() => new Set(steps.filter((s) => s.status === "done").map((s) => s.key)));
  const live = job && (job.status === "queued" || job.status === "running");
  const progress = job ? job.progress : steps.filter((s) => s.status === "done" || s.status === "skipped").length / steps.length;
  const at = stepAt(steps) - 1;
  const list = (
    <ol className="st-s-track__steps" aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.key} className={`st-s-track__step is-${s.status}${i === at ? " is-at" : ""}`} aria-current={s.status === "running" ? "step" : undefined}>
          <span className="st-s-track__dot" aria-hidden="true">
            {slate ? null : s.status === "running" ? <span className="st-s-track__spin" /> : s.status === "done" ? <DrawTick size={compact ? 13 : 16} draw={!doneAtStart.has(s.key)} /> : MARK[s.status] || i + 1}
          </span>
          <span className={compact ? "st-s-sr" : "st-track__label"}>
            {s.label}
            <span className="st-s-sr">
              {": "}
              {s.status === "done" ? "done" : s.status === "running" ? "working on it now" : s.status === "failed" ? "stopped" : s.status === "skipped" ? "skipped" : "waiting"}
            </span>
          </span>
          {!compact && s.status === "running" && s.message ? <span className="st-s-track__msg">{s.message}</span> : null}
          {!compact && s.status === "failed" && s.message ? <span className="st-s-track__msg is-bad">{s.message}</span> : null}
        </li>
      ))}
    </ol>
  );
  return (
    <div className={`st-s-track${compact ? " st-s-track--compact" : ""}${slate ? " st-s-track--slate" : ""}${live ? " is-live" : ""}`}>
      {slate ? (
        <span className="st-s-track__slate" aria-hidden="true">
          {two(stepAt(steps))}/{two(steps.length)}
        </span>
      ) : null}
      {compact ? (
        list
      ) : (
        <div className="st-s-track__bar">
          <Glide active=".st-s-track__step.is-at" className="st-s-track__glide" />
          {list}
        </div>
      )}
      {bar ? <ProgressBar value={progress} label={`${label}: ${Math.round(progress * 100)}% done`} /> : null}
      {job && line ? <p className={`st-s-track__now${job.status === "failed" ? " is-bad" : ""}`}>{nowLine(job, steps, story?.status, !!story?.ownScript)}</p> : null}
    </div>
  );
}
