import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import { buildStats, DEFAULT_STATS_BENCHMARKS, kpisApi, mergeStatsAudiences, mergeStatsBenchmarks } from "../src/api/mock/kpis.ts";
import type { StatsDays } from "../src/api/types.ts";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const ORDER = ["youtube", "tiktok", "instagram", "facebook", "x"];

describe("buildStats owner", () => {
  for (const days of [7, 28, 90] as StatsDays[]) {
    it(`fills every section for ${days} days`, () => {
      const s = buildStats("owner", days, NOW);
      expect(s.days).toBe(days);
      expect(s.generatedAt).toBe("2026-12-21T12:00:00.000Z");
      expect(s.platforms).toEqual(ORDER);
      expect(s.daily).toHaveLength(days);
      expect(s.daily.at(-1)!.day).toBe("2026-12-21");
      expect(s.daily[0]!.day).toBe(new Date(NOW - (days - 1) * 86_400_000).toISOString().slice(0, 10));
      let running = 0;
      for (const d of s.daily) {
        const sum = Object.values(d.byPlatform).reduce((a, b) => a + (b ?? 0), 0);
        expect(d.total).toBe(sum);
        running += d.total;
        expect(d.cumulative).toBe(running);
      }
      expect(s.reach.totalViews).toBe(running);
      expect(s.reach.viewsPerClip).toBe(Math.round(running / s.reach.clipsPosted));
      for (const k of ["engagementRate", "shareRate", "linkClickRate", "hookRate", "completionRate"] as const) {
        const r = s.reach[k]!;
        expect(r.value).toBeGreaterThan(0);
        expect(r.value).toBeLessThan(1);
        expect(r.coverage.length).toBeGreaterThan(0);
      }
      expect(s.reach.hookRate!.coverage).not.toContain("tiktok");
      expect(s.reach.linkClickRate!.coverage).toEqual(["x"]);
      expect(s.efficiency.aiDollars).toBeGreaterThan(0);
      expect(s.efficiency.paidEquivalentUsd).toBeCloseTo((s.efficiency.costViews / 1000) * s.efficiency.paidPer1000Usd!, 1);
      expect(s.efficiency.editingMinutesSaved).toBe(s.efficiency.clipsPublished * s.efficiency.minutesPerClip);
      // Learn groups add up to the whole.
      for (const g of [s.learn.byHook, s.learn.byLength, s.learn.byCreator]) {
        expect(g.reduce((a, x) => a + x.clips, 0)).toBe(s.reach.clipsPosted);
        expect(g.reduce((a, x) => a + x.views, 0)).toBe(running);
      }
      expect(s.learn.byLength.map((g) => g.key).sort()).toEqual(["20-30", "30-45", "over-45", "under-20"]);
      expect(s.learn.topClips).toHaveLength(8);
      const views = s.learn.topClips.map((c) => c.views);
      expect([...views].sort((a, b) => b - a)).toEqual(views);
      expect(s.journey.map((j) => j.key)).toEqual(["onboard", "ingest", "create", "publish", "perform", "learn", "grow"]);
      expect(s.journey.every((j) => j.state !== "no_data")).toBe(true);
      expect(s.journey.some((j) => j.state === "watch")).toBe(true);
      expect(s.forecast).toHaveLength(15);
      for (const f of s.forecast) {
        expect(f.state).toBe("ok");
        expect(f.history.length).toBeLessThanOrEqual(90);
        expect(f.future).toHaveLength(90);
        expect(f.in30!).toBeGreaterThanOrEqual(f.now!);
        expect(f.in90!).toBeGreaterThanOrEqual(f.in30!);
        expect(f.low30!).toBeLessThanOrEqual(f.in30!);
        expect(f.high90!).toBeGreaterThanOrEqual(f.in90!);
        expect(f.future[0]!.day).toBe("2026-12-22");
      }
    });
  }

  it("has a spike day well above its neighbours", () => {
    const s = buildStats("owner", 28, NOW);
    const totals = s.daily.map((d) => d.total);
    const peak = Math.max(...totals);
    const median = [...totals].sort((a, b) => a - b)[14]!;
    expect(peak).toBeGreaterThan(median * 2);
  });

  it("is the same for the same clock", () => {
    expect(buildStats("owner", 28, NOW)).toEqual(buildStats("owner", 28, NOW));
  });

  it("follows the owner's benchmarks, and an empty ads price shows no comparison", () => {
    const set = buildStats("owner", 28, NOW, { paidPer1000Usd: null, editMinutesPerClip: 30 });
    expect(set.efficiency.paidPer1000Usd).toBeNull();
    expect(set.efficiency.paidEquivalentUsd).toBeNull();
    expect(set.efficiency.minutesPerClip).toBe(30);
    expect(set.journey.find((j) => j.key === "grow")!.state).toBe("no_data");
  });
});

describe("buildStats if monetized", () => {
  for (const days of [7, 28, 90] as StatsDays[]) {
    it(`counts the same views as the page for ${days} days`, () => {
      const s = buildStats("owner", days, NOW);
      const m = s.ifMonetized!;
      expect(m.rows.map((r) => r.platform)).toEqual(ORDER);
      for (const r of m.rows) {
        expect(r.views).toBe(s.daily.reduce((a, d) => a + (d.byPlatform[r.platform] ?? 0), 0));
        expect(r.paidViews + r.tooShortViews).toBe(r.views);
        expect(r.ifLongerUsd === null).toBe(r.tooShortViews === 0);
      }
      expect(m.total.typical).toBeCloseTo(m.rows.reduce((a, r) => a + r.typical, 0), 4);
      expect(m.total.low).toBeLessThan(m.total.typical);
      expect(m.total.high).toBeGreaterThan(m.total.typical);
      expect(m.allTime!.typical).toBeGreaterThanOrEqual(m.total.typical);
    });
  }

  it("has nothing to say without views", () => {
    expect(buildStats("start", 28, NOW).ifMonetized).toMatchObject({ rows: [], allTime: null, total: { low: 0, typical: 0, high: 0 } });
  });
});

describe("buildStats start and error", () => {
  it("a new account is zeros, nulls and not enough data", () => {
    const s = buildStats("start", 28, NOW);
    expect(s.platforms).toEqual([]);
    expect(s.daily).toHaveLength(28);
    expect(s.daily.every((d) => d.total === 0 && d.cumulative === 0)).toBe(true);
    expect(s.reach.totalViews).toBe(0);
    expect(s.reach.viewsPerClip).toBeNull();
    expect(s.reach.hookRate).toBeNull();
    expect(s.efficiency.aiDollars).toBeNull();
    expect(s.efficiency.minutesPerClip).toBe(DEFAULT_STATS_BENCHMARKS.editMinutesPerClip);
    expect(s.learn.topClips).toEqual([]);
    expect(s.journey.every((j) => j.state === "no_data" && j.value === null)).toBe(true);
    expect(s.forecast.length).toBeGreaterThan(0);
    expect(s.forecast.every((f) => f.state === "not_enough" && f.needDays === 14 && f.future.length === 0)).toBe(true);
  });

  it("error throws like the API", () => {
    expect(() => buildStats("error", 28, NOW)).toThrow(ApiError);
  });

  it("refuses a window it does not offer", () => {
    expect(() => buildStats("owner", 14 as StatsDays, NOW)).toThrow(/7, 28 or 90/);
  });

  it("the mock api reads the scenario from sessionStorage", async () => {
    const { api, controls } = kpisApi(async () => {});
    controls.setScenario("start");
    expect(controls.scenario()).toBe("start");
    expect((await api.getStats(7)).platforms).toEqual([]);
    controls.setScenario("error");
    await expect(api.getStats(7)).rejects.toThrow(ApiError);
    controls.setScenario("owner");
    expect((await api.getStats(7)).platforms).toHaveLength(5);
  });
});

describe("mergeStatsBenchmarks", () => {
  it("merges the keys sent over the defaults", () => {
    expect(mergeStatsBenchmarks(undefined, { paidPer1000Usd: 7.5 })).toEqual({ paidPer1000Usd: 7.5, editMinutesPerClip: 20, paidByCountry: {} });
    expect(mergeStatsBenchmarks({ paidPer1000Usd: 7.5, editMinutesPerClip: 20 }, { editMinutesPerClip: 45 })).toEqual({ paidPer1000Usd: 7.5, editMinutesPerClip: 45, paidByCountry: {} });
    expect(mergeStatsBenchmarks({ paidPer1000Usd: 7.5, editMinutesPerClip: 20 }, { paidPer1000Usd: null })).toEqual({ paidPer1000Usd: null, editMinutesPerClip: 20, paidByCountry: {} });
  });

  it("refuses values out of range or unknown keys", () => {
    for (const bad of [{ paidPer1000Usd: 0 }, { paidPer1000Usd: 101 }, { paidPer1000Usd: "5" }, { editMinutesPerClip: 0 }, { editMinutesPerClip: 241 }, { editMinutesPerClip: 2.5 }, { other: 1 }, null, []]) {
      expect(() => mergeStatsBenchmarks(undefined, bad)).toThrow(ApiError);
    }
  });
});

describe("the newer fields", () => {
  it("compares, reaches a milestone and splits by audience and country", () => {
    const s = buildStats("owner", 28, NOW);
    expect(s.reach.previousViews).toBeGreaterThan(0);
    expect(buildStats("owner", 90, NOW).reach.previousViews).toBeNull();
    expect(s.daily[s.reach.milestone!.days - 1]!.cumulative).toBeGreaterThanOrEqual(s.reach.milestone!.views);
    expect(s.learn.byAudience.map((g) => g.label)).toEqual(["Gamers", "Students", "Parents"]);
    expect(s.learn.creatorsWithoutAudience).toBe(1);
    expect(s.markets!.rows.find((r) => r.country === "SE")!.paidPer1000Usd).toBe(9.5);
    expect(s.markets!.rows.find((r) => r.country === "NO")!.paidPer1000Usd).toBe(8);
  });

  it("bare: posts, but nothing set and no rates", () => {
    const s = buildStats("bare", 28, NOW);
    expect(s.reach.totalViews).toBeGreaterThan(0);
    expect([s.reach.hookRate, s.reach.completionRate, s.efficiency.paidPer1000Usd, s.markets]).toEqual([null, null, null, null]);
    expect(s.learn.byAudience).toEqual([]);
    expect(s.learn.byLength.every((g) => g.completion === null)).toBe(true);
  });

  it("merges audiences and country prices per key, and refuses bad ones", () => {
    expect(mergeStatsAudiences({ a: "Gamers", b: "Parents" }, { a: null, c: " Students " })).toEqual({ b: "Parents", c: "Students" });
    expect(() => mergeStatsAudiences({}, { a: "x".repeat(41) })).toThrow(ApiError);
    expect(mergeStatsBenchmarks({ paidPer1000Usd: 8, editMinutesPerClip: 20, paidByCountry: { SE: 9 } }, { paidByCountry: { SE: null, NO: 7 } }).paidByCountry).toEqual({ NO: 7 });
    for (const bad of [{ se: 1 }, { SE: 0 }, { SE: 101 }]) expect(() => mergeStatsBenchmarks(undefined, { paidByCountry: bad })).toThrow(ApiError);
  });
});
