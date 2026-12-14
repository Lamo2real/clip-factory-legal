// Make more like a hit (docs/CONTRACTS.md §77): the words of Home's hits tile, one word of status, one short line and
// at most one button per hit, and the memory of which hits already had their celebration. Pure, so it is unit tested.
import type { ViralHit, ViralState } from "../api/types.ts";

export interface TileButton {
  label: string;
  /** Where the button goes. Absent with `make`. */
  to?: string;
  /** "Make one": the owner's own tap starts it (POST /v1/viral/{clipId}/make). */
  make?: true;
}

export interface TileWords {
  status: string;
  line: string;
  button?: TileButton;
}

/** The one word of each state. */
export const VIRAL_STATUS: Record<ViralState, string> = {
  making: "Making…",
  ready: "Ready",
  posted: "Posted",
  waiting: "Waiting",
  no_video: "Waiting",
  off: "Off",
};

export const NO_VIDEO_LINE = "Add a new video to make more like it.";
export const WHY_LINE = "Same kind of moment. Same start. About the same length.";
export const WHY_YOU = "Nothing posts without you.";
export const WHY_AUTO = "It goes out with your auto-posting.";

/** The Why fold: the last sentence says how it goes out (the owner's own auto-posting when it is on). */
export function whyWords(autoPostOn: boolean): string {
  return `${WHY_LINE} ${autoPostOn ? WHY_AUTO : WHY_YOU}`;
}

/** True when the tile may promise auto-posting: it is on and no shown hit's follow-up is a re-edit ("same_moment"),
 * which auto-posting never posts (§77 S5). */
export function autoPostsHits(autoPostOn: boolean, hits: readonly Pick<ViralHit, "followUp">[]): boolean {
  return autoPostOn && !hits.some((h) => h.followUp?.mode === "same_moment");
}

/** 940 → "940", 48,210 → "48.2K", 1,240,000 → "1.2M" (".0" dropped), like the agent's followup.short_count. */
export function shortCount(n: number): string {
  const v = Math.max(0, Math.round(n));
  const one = (x: number) => {
    const r = Math.round(x * 10) / 10;
    return Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1);
  };
  if (v >= 1_000_000) return `${one(v / 1_000_000)}M`;
  if (v >= 1_000) {
    const k = one(v / 1_000);
    return k === "1000" ? "1M" : `${k}K`;
  }
  return String(v);
}

/** "6.2x your normal." (one decimal, ".0" dropped), or "" with no baseline yet. */
export function multipleLine(multiple: number | undefined): string {
  if (typeof multiple !== "number" || !Number.isFinite(multiple) || multiple <= 0) return "";
  const n = Math.round(multiple * 10) / 10;
  return `${Number.isInteger(n) ? n.toFixed(0) : n.toFixed(1)}x your normal.`;
}

export function tileWords(hit: ViralHit): TileWords {
  const status = VIRAL_STATUS[hit.state] ?? "Waiting";
  const line = multipleLine(hit.multiple);
  const follow = hit.followUp;
  switch (hit.state) {
    case "making":
      return follow ? { status, line, button: { label: "Watch", to: `/jobs/${follow.jobId}` } } : { status, line };
    case "ready":
      return follow?.clipId ? { status, line, button: { label: "See it", to: `/review#clip-${follow.clipId}` } } : { status, line };
    case "posted":
      return follow?.clipId ? { status, line, button: { label: "See it", to: `/clips/${follow.clipId}` } } : { status, line };
    case "no_video":
      return { status, line: NO_VIDEO_LINE, button: { label: "Make clips", to: "/" } };
    case "off":
      return { status, line, button: { label: "Make one", make: true } };
    default:
      return { status, line };
  }
}

// --- The celebration plays once per hit (on this device) ---
export const CELEBRATED_KEY = "cf.viral.celebrated";
export const CELEBRATED_MAX = 50;

function readSeen(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CELEBRATED_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** True once this hit had its celebration here. */
export function seenHit(clipId: string): boolean {
  return readSeen().includes(clipId);
}

/** Remembers the celebration (the newest 50 hits; older ones drop off the front). */
export function markHit(clipId: string): void {
  const list = readSeen().filter((x) => x !== clipId);
  list.push(clipId);
  try {
    localStorage.setItem(CELEBRATED_KEY, JSON.stringify(list.slice(-CELEBRATED_MAX)));
  } catch {
    /* no storage: it may play again, never an error */
  }
}
