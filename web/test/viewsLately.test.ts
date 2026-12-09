import { describe, expect, it } from "vitest";
import type { Post } from "../src/api/types.ts";
import { recentViews } from "../src/lib/viewsLately.ts";

// The mock's copy of the server's sum (api/tests/test_recent_views.py has the same cases). The owner (2026-12-09):
// "make sure that it is in the last 48 hours".
const NOW = Date.parse("2026-12-09T12:00:00.000Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const post = (
  postId: string,
  posted: number,
  read: number | null,
  views: number,
) =>
  ({
    postId,
    postedAt: ago(posted),
    metrics:
      read === null
        ? undefined
        : { views, metricsUpdatedAt: ago(read), checkedAt: ago(read) },
  }) as unknown as Post;

describe("recentViews", () => {
  it("counts only what was gained in the last 48 hours", () => {
    const posts = [
      post("old", 240, 1, 10_500),
      post("new", 10, 1, 700),
      post("stale", 960, 216, 90_000),
      post("none", 5, null, 0),
    ];
    const snaps = {
      old: [
        { at: ago(100), views: 8_000 },
        { at: ago(50), views: 10_000 },
        { at: ago(20), views: 10_300 },
      ],
      new: [{ at: ago(9), views: 100 }],
      stale: [{ at: ago(216), views: 90_000 }],
    };
    expect(recentViews(posts, snaps, NOW)).toEqual({
      hours: 48,
      since: ago(48),
      views: 1_200,
      posts: 2,
    });
  });
  it("a post first read late starts at its first reading; a lower count is 0", () => {
    expect(
      recentViews(
        [post("late", 72, 1, 5_000)],
        { late: [{ at: ago(30), views: 4_000 }] },
        NOW,
      ).views,
    ).toBe(1_000);
    expect(
      recentViews(
        [post("p", 120, 2, 900)],
        { p: [{ at: ago(50), views: 1_000 }] },
        NOW,
      ),
    ).toMatchObject({ views: 0, posts: 0 });
  });
  it("an It's on TikTok post starts at its first reading; a Mac post at 0", () => {
    const own = { ...post("own", 10, 1, 40_500), by: "you" } as Post;
    const mac = { ...post("mac", 10, 1, 300), by: "you", via: "mac" } as Post;
    expect(
      recentViews([own, mac], { own: [{ at: ago(9), views: 40_000 }] }, NOW),
    ).toMatchObject({ views: 800, posts: 2 });
  });
});
