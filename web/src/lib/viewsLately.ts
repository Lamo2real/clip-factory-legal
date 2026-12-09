// Views in the last 48 hours (docs/CONTRACTS.md §70): the mock's copy of api/src/clipfactory_api/recent_views.py.
// Per post: its latest views minus the views at the window's start (the newest snapshot at or before it, else its first
// one after; a post posted inside the window starts at 0). A post not read inside the window adds 0.
import type { Post, RecentViews, SeriesPoint } from "../api/types.ts";

export const RECENT_HOURS = 48;

export function recentViews(
  posts: Post[],
  snapshots: Record<string, SeriesPoint[] | undefined>,
  now: number,
  hours = RECENT_HOURS,
): RecentViews {
  const since = now - hours * 3_600_000;
  let views = 0;
  let gainedPosts = 0;
  for (const p of posts) {
    const latest = p.metrics?.views;
    const read = Date.parse(
      p.metrics?.metricsUpdatedAt ?? p.metrics?.checkedAt ?? "",
    );
    if (typeof latest !== "number" || !(read > since)) continue;
    let start = 0;
    // A post the owner marked "It's on TikTok" has postedAt = the tap, not when it went up: its start is read.
    const own = p.by === "you" && p.via !== "mac";
    if (own || !(Date.parse(p.postedAt ?? "") > since)) {
      const points = (snapshots[p.postId] ?? []).filter(
        (s) => typeof s.views === "number",
      );
      const before = points.filter((s) => Date.parse(s.at) <= since);
      start =
        (before.length ? before[before.length - 1] : points[0])?.views ??
        latest;
    }
    const gain = Math.max(0, latest - start);
    views += gain;
    if (gain > 0) gainedPosts += 1;
  }
  return {
    hours,
    since: new Date(since).toISOString(),
    views,
    posts: gainedPosts,
  };
}
