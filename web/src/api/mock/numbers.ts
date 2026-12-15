// GET /v1/numbers in the mock (docs/CONTRACTS.md §85): a few best hours and twelve weeks, with one app still short.
import type { NumbersView, Platform, WeekTotal } from "../types.ts";

const DAY = 86_400_000;

function mondayUtc(now: number): number {
  const d = new Date(now);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
}

function isoWeekId(ms: number): string {
  const d = new Date(ms + 3 * DAY); // the Thursday of this ISO week decides its year
  const year = d.getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const week = 1 + Math.round((ms - mondayUtc(jan4)) / (7 * DAY));
  return `${year}-W${String(week).padStart(2, "0")}`;
}

const SPLIT: [Platform, number][] = [
  ["tiktok", 0.46],
  ["youtube", 0.3],
  ["instagram", 0.16],
  ["facebook", 0.08],
];

export function mockNumbers(now = Date.now()): NumbersView {
  const thisWeek = mondayUtc(now);
  const weeks: WeekTotal[] = [];
  for (let i = 0; i < 12; i++) {
    const start = thisWeek - i * 7 * DAY;
    const posts = i === 0 ? 4 : 9 + ((i * 5) % 7);
    const total = Math.round((i === 0 ? 3_200 : 18_000 + ((i * 7919) % 23_000)) * (1 + (12 - i) / 18));
    const day7Views = i < 2 ? Math.round(total * (i === 0 ? 0 : 0.4)) : Math.round(total * 0.78);
    const measured = i === 0 ? 0 : i === 1 ? Math.round(posts / 2) : posts;
    const platforms: WeekTotal["platforms"] = {};
    for (const [p, share] of SPLIT) {
      platforms[p] = {
        posts: Math.max(1, Math.round(posts * share)),
        views: Math.round(total * share),
        day7Views: Math.round(day7Views * share),
        measured: Math.round(measured * share),
      };
    }
    weeks.push({
      week: isoWeekId(start),
      from: new Date(start).toISOString(),
      to: new Date(start + 7 * DAY).toISOString(),
      posts,
      views: total,
      day7Views,
      measured,
      platforms,
      final: now >= start + 38 * DAY,
    });
  }
  return {
    bestTimes: [
      {
        platform: "youtube",
        hourUtc: 16,
        views: 2_400,
        typical: 1_300,
        posts: 5,
        measured: 31,
        lift: 1.8,
      },
      {
        platform: "tiktok",
        hourUtc: 19,
        views: 5_100,
        typical: 2_900,
        posts: 7,
        measured: 44,
        lift: 1.8,
      },
      {
        platform: "instagram",
        hourUtc: 11,
        views: 900,
        typical: 640,
        posts: 3,
        measured: 18,
        lift: 1.4,
      },
      { platform: "facebook", measured: 2, needed: 4 },
    ],
    bestTimesAt: new Date(now - 3 * 3_600_000).toISOString(),
    weeks,
  };
}
