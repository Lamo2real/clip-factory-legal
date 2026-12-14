// The 5 dots are the last 5 posts (docs/CONTRACTS.md §82). The owner (2026-12-14): "Last 5 posts".
import { describe, expect, it } from "vitest";
import type { Post } from "../src/api/types.ts";
import { lastFive, lastFiveLabel } from "../src/lib/lastFive.ts";

const NOW = Date.parse("2026-12-14T12:00:00.000Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function post(
  postId: string,
  clipId: string,
  days: number,
  views: number | null,
  extra: Partial<Post> = {},
): Post {
  return {
    postId,
    clipId,
    platform: "youtube",
    status: "posted",
    postedAt: ago(days),
    ...(views === null
      ? {}
      : { metrics: { views, metricsUpdatedAt: ago(0) } as Post["metrics"] }),
    ...extra,
  };
}

describe("lastFive (§82)", () => {
  it("one dot per clip, newest first, views summed across its apps", () => {
    const dots = lastFive(
      [
        post("a1", "A", 1, 100),
        post("a2", "A", 1, 300, { platform: "tiktok" }),
        post("b1", "B", 2, 50),
        post("c1", "C", 3, 10),
      ],
      NOW,
    );
    // Median of 400, 50 and 10 is 50: at or above did well.
    expect(dots).toEqual([
      { clipId: "A", views: 400, good: true },
      { clipId: "B", views: 50, good: true },
      { clipId: "C", views: 10, good: false },
    ]);
  });

  it("at most 5, judged against every clip of the last 30 days", () => {
    const posts = [0, 1, 2, 3, 4].map((i) => post(`n${i}`, `N${i}`, i, 5 - i));
    for (let i = 0; i < 6; i++)
      posts.push(post(`m${i}`, `M${i}`, 10 + i, 1000));
    posts.push(post("old", "OLD", 40, 0)); // older than 30 days: not in the median
    const dots = lastFive(posts, NOW);
    expect(dots.map((d) => d.clipId)).toEqual(["N0", "N1", "N2", "N3", "N4"]);
    expect(dots.every((d) => !d.good)).toBe(true);
  });

  it("an even pool takes the middle two's average, and old posts still make the five", () => {
    expect(
      lastFive([post("x", "X", 60, 10), post("y", "Y", 50, 30)], NOW),
    ).toEqual([
      { clipId: "Y", views: 30, good: true },
      { clipId: "X", views: 10, good: false },
    ]);
  });

  it("fewer than 5 give fewer dots; none give none", () => {
    expect(lastFive([post("a", "A", 1, 3)], NOW)).toEqual([
      { clipId: "A", views: 3, good: true },
    ]);
    expect(lastFive([], NOW)).toEqual([]);
  });

  it("leaves out test posts, unposted ones, posts with no time and deleted clips", () => {
    const dots = lastFive(
      [
        post("t", "TEST", 0.5, 9999, { test: "private" }),
        post("f", "FAILED", 1, null, { status: "failed" }),
        post("q", "QUEUED", 1, null, { status: "queued" }),
        post("w", "MACWAIT", 1, null, { status: "mac" }),
        post("m", "MAC", 2, 20, { status: "mac" }),
        post("nt", "NOTIME", 1, null, { postedAt: undefined }),
        post("d", "DELETED", 1, 500),
        post("p", "P", 3, null),
      ],
      NOW,
      new Set(["DELETED"]),
    );
    expect(dots).toEqual([
      { clipId: "MAC", views: 20, good: true },
      { clipId: "P", views: 0, good: false },
    ]);
  });

  it("says it in one short line", () => {
    expect(
      lastFiveLabel([
        { good: true },
        { good: false },
        { good: true },
        { good: true },
        { good: false },
      ]),
    ).toBe("Last 5 posts: 3 did well");
    expect(lastFiveLabel([{ good: false }])).toBe("Last post: 0 did well");
  });
  it("posts with no views yet are never bright", () => {
    const dots = lastFive([post("a1", "A", 1, 0), post("b1", "B", 2, 0), post("c1", "C", 3, null)], NOW);
    expect(dots.map((d) => d.good)).toEqual([false, false, false]);
  });
});
