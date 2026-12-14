// Make more like a hit (docs/CONTRACTS.md §77) in memory: GET /v1/viral and POST /v1/viral/{clipId}/make with the
// API's rules and its sentences word for word. The stored items carry the API's own states (queued, making, ready,
// posted, no_source, off, stopped, expired); the list maps them the way routes/viral.py does. Nothing here posts.
// Test knobs: window.__cfMock.viral. Only bundled into mock builds.
import { ApiError } from "../errors.ts";
import type { Api, Clip, Job, Platform, Settings, ViralHit, ViralState } from "../types.ts";
import { ulid } from "./fixtures.ts";
import { shortCount } from "../../lib/viral.ts";
import { PLATFORM_LABEL } from "../../lib/format.ts";

export type ViralApi = Pick<Api, "listViral" | "makeViral">;

/** A VIRAL# item as the mock keeps it (the API's own states). */
export interface MockViral {
  clipId: string;
  jobId: string;
  postId: string;
  platform: Platform;
  check: "early" | "day7";
  hours: number;
  views?: number;
  multiple?: number;
  foundAt: string;
  state: "queued" | "making" | "ready" | "posted" | "no_source" | "off" | "stopped" | "expired";
  hook?: string;
  followUpJobId?: string;
  followUpClipId?: string;
}

export interface ViralControls {
  /** Every hit as stored (a copy). */
  items(): MockViral[];
  /** Sets one hit's stored state (the e2e and screenshots use it). */
  setState(clipId: string, state: MockViral["state"]): void;
}

// The API's sentences (§77 S6), word for word.
export const VIRAL_GONE = "That clip is gone.";
export const VIRAL_ALREADY = "It's already making one.";
export const VIRAL_NO_VIDEO = "No video left to use. Make clips.";
export const VIRAL_UNKNOWN = "viralFollowUp has a setting Clip Factory does not know.";

const DAY = 86_400_000;
/** learning_rules.VIRAL_LIST_DAYS / VIRAL_LIST_MAX. */
const LIST_DAYS = 14;
const LIST_MAX = 3;
/** learning_rules.VIRAL_SOURCE_KEPT: an uploaded video is kept 13 days. */
const SOURCE_KEPT_MS = 13 * DAY;

const SHOWN: Record<MockViral["state"], ViralState | null> = {
  queued: "waiting",
  making: "making",
  ready: "ready",
  posted: "posted",
  no_source: "no_video",
  off: "off",
  stopped: null,
  expired: null,
};

/** The Review clip's "why" line of a follow-up (the agent's followup.picked_for). */
export function followUpPickedFor(v: Pick<MockViral, "views" | "platform">, mode: "new_moment" | "same_moment" = "new_moment"): string {
  const views = `${shortCount(v.views ?? 0)} views on ${PLATFORM_LABEL[v.platform]}`;
  return mode === "same_moment" ? `New edit of your hit: ${views}` : `Like your hit: ${views}`;
}

/** viral.pick_source: a link always; an upload while its file is kept; else nothing to make it from. */
export function pickSource(job: Job | undefined, now = Date.now()): "same_video" | "no_source" {
  if (!job) return "no_source";
  if (job.source.type === "link") return "same_video";
  if (job.source.type === "upload" && now - Date.parse(job.createdAt) < SOURCE_KEPT_MS) return "same_video";
  return "no_source";
}

export interface ViralDeps {
  delay: () => Promise<void>;
  items: MockViral[];
  jobs: () => Job[];
  clips: () => Clip[];
  settings: () => Settings;
  /** Starts the follow-up job (it advances like any other mock job). */
  addJob: (job: Job) => void;
}

export function viralMockApi(deps: ViralDeps): { api: ViralApi; controls: ViralControls } {
  const { items } = deps;

  /** routes/viral.py public_hit: the shown state, derived live (a making job that is ready with a clip shows ready). */
  function shown(v: MockViral): ViralHit | null {
    let state = SHOWN[v.state];
    if (!state) return null;
    let followClip = v.followUpClipId;
    if (v.state === "making" && v.followUpJobId) {
      const job = deps.jobs().find((j) => j.jobId === v.followUpJobId);
      const clip = job?.status === "ready" ? deps.clips().find((c) => c.jobId === job.jobId) : undefined;
      if (job?.status === "failed" || job?.status === "canceled") state = "waiting";
      else if (clip) {
        state = "ready";
        followClip = clip.clipId;
      }
    }
    const follow = followClip ? deps.clips().find((c) => c.clipId === followClip) : undefined;
    if (state === "ready" && follow?.status === "posted") state = "posted";
    const mode = follow?.followUpOf?.mode;
    const original = deps.clips().find((c) => c.clipId === v.clipId);
    return {
      clipId: v.clipId,
      platform: v.platform,
      ...(typeof v.views === "number" ? { views: v.views } : {}),
      ...(typeof v.multiple === "number" ? { multiple: v.multiple } : {}),
      check: v.check,
      hours: v.hours,
      foundAt: v.foundAt,
      state,
      ...(v.hook ? { hook: v.hook } : {}),
      ...(original?.coverUrl ? { coverUrl: original.coverUrl } : {}),
      ...(v.followUpJobId
        ? { followUp: { jobId: v.followUpJobId, ...(followClip ? { clipId: followClip } : {}), ...(mode ? { mode } : {}) } }
        : {}),
    };
  }

  const api: ViralApi = {
    async listViral() {
      await deps.delay();
      const since = Date.now() - LIST_DAYS * DAY;
      const hits = items
        .filter((v) => Date.parse(v.foundAt) >= since)
        .sort((a, b) => b.foundAt.localeCompare(a.foundAt))
        .map(shown)
        .filter((h): h is ViralHit => h !== null)
        .slice(0, LIST_MAX);
      return { on: deps.settings().viralFollowUp?.on !== false, hits: structuredClone(hits) };
    },
    async makeViral(clipId) {
      await deps.delay();
      const v = items.find((x) => x.clipId === clipId);
      const original = deps.clips().find((c) => c.clipId === clipId);
      if (!v || !original) throw new ApiError(404, "not_found", VIRAL_GONE);
      if (v.state === "queued" || v.state === "making" || v.state === "ready" || v.state === "posted")
        throw new ApiError(409, "conflict", VIRAL_ALREADY);
      if (v.state === "no_source") throw new ApiError(409, "conflict", VIRAL_NO_VIDEO);
      const from = deps.jobs().find((j) => j.jobId === v.jobId);
      if (pickSource(from) === "no_source") {
        v.state = "no_source";
        throw new ApiError(409, "conflict", VIRAL_NO_VIDEO);
      }
      const now = new Date().toISOString();
      const job: Job = {
        jobId: ulid(),
        status: "queued",
        source: structuredClone(from!.source),
        clipTarget: { min: 1, max: 1 },
        steps: [],
        progress: 0,
        clipCount: 0,
        ...(from!.notes ? { notes: from!.notes } : {}),
        followUpOf: { clipId: v.clipId, jobId: v.jobId, postId: v.postId, platform: v.platform },
        ...(from!.sourceLanguage ? { sourceLanguage: from!.sourceLanguage } : {}),
        createdAt: now,
        updatedAt: now,
      };
      deps.addJob(job);
      v.state = "making";
      v.followUpJobId = job.jobId;
      delete v.followUpClipId;
      return { jobId: job.jobId };
    },
  };

  const controls: ViralControls = {
    items: () => structuredClone(items),
    setState(clipId, state) {
      const v = items.find((x) => x.clipId === clipId);
      if (v) v.state = state;
    },
  };
  return { api, controls };
}
