// The 5 dots under Home's and Library's views number: the owner's last 5 posts (docs/CONTRACTS.md §83). The owner
// (2026-12-14): "Last 5 posts". The same rule as api/src/clipfactory_api/last_five.py: posts grouped by clip (one
// clip is one post, however many apps it went to), views summed; only real posts (posted, or the Mac's with numbers,
// never a Private test run's, and one with a time); a clip's time is its first post's; newest first, at most 5. A dot is
// bright when its clip's views are at or above the median of the clips posted in the last 30 days (the 5 included).
import type { LastFive, Post } from "../api/types.ts";

export const DOTS = 5;
const POOL_MS = 30 * 86_400_000;

type PostLike = Pick<Post, "clipId" | "status" | "postedAt" | "metrics" | "test">;

function at(p: PostLike): number | null {
  for (const stamp of [p.postedAt, p.metrics?.metricsUpdatedAt, p.metrics?.checkedAt]) {
    const t = stamp ? Date.parse(stamp) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/** A real post: posted (or the Mac's with numbers), never a Private test run's. */
export function counts(p: PostLike): boolean {
  if (p.test === "private") return false;
  return p.status === "posted" || (p.status === "mac" && typeof p.metrics?.views === "number");
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

/** `RecentViews.lastFive`: newest first, at most 5. `leftOut`: clips not to count (deleted on this device). */
export function lastFive(posts: PostLike[], now: number, leftOut?: ReadonlySet<string>): LastFive[] {
  const clips = new Map<string, { at: number; views: number }>();
  for (const p of posts) {
    if (!p.clipId || leftOut?.has(p.clipId) || !counts(p)) continue;
    const t = at(p);
    if (t === null) continue;
    const views = typeof p.metrics?.views === "number" ? p.metrics.views : 0;
    const was = clips.get(p.clipId);
    clips.set(p.clipId, was ? { at: Math.min(was.at, t), views: was.views + views } : { at: t, views });
  }
  const ordered = [...clips.entries()].sort(([ia, a], [ib, b]) => b.at - a.at || (ib > ia ? 1 : ib < ia ? -1 : 0));
  const shown = ordered.slice(0, DOTS);
  if (!shown.length) return [];
  const pool = new Map(ordered.filter(([, c]) => c.at >= now - POOL_MS).map(([id, c]) => [id, c.views]));
  for (const [id, c] of shown) pool.set(id, c.views);
  const mid = median([...pool.values()]);
  return shown.map(([clipId, c]) => ({ clipId, views: c.views, good: c.views > 0 && c.views >= mid }));
}

/** The dots' one short text: "Last 5 posts: 3 did well". */
export function lastFiveLabel(dots: Pick<LastFive, "good">[]): string {
  const well = dots.filter((d) => d.good).length;
  return `${dots.length === 1 ? "Last post" : `Last ${dots.length} posts`}: ${well} did well`;
}
