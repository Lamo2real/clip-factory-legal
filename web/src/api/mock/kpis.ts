// GET /v1/stats (the Stats page) in memory. Tests and screenshots pick a scenario with
// window.__cfMock.kpis.setScenario(name) (kept in sessionStorage "cf-mock-kpis", so a reload keeps it). The numbers
// are fixtures for the pretend app only and are deterministic from `now`. Only bundled into mock builds.
import { MOMENT_LABEL } from "../../lib/format.ts";
import { ApiError } from "../errors.ts";
import type {
  Api,
  MomentType,
  Platform,
  StatsBenchmarks,
  StatsDay,
  StatsDays,
  StatsForecast,
  StatsForecastMetric,
  StatsGroup,
  StatsJourneyKey,
  StatsJourneyStep,
  StatsLengthKey,
  StatsMarkets,
  StatsViewers,
  StatsRate,
  StatsTopClip,
  StatsView,
} from "../types.ts";
import { noise } from "./statsData.ts";
import { ifMonetized } from "./statsEarn.ts";

export type KpisApi = Pick<Api, "getStats">;

export const KPI_SCENARIOS = ["owner", "start", "bare", "error"] as const;
export type KpiScenario = (typeof KPI_SCENARIOS)[number];

export interface MockKpiControls {
  setScenario(name: KpiScenario): void;
  scenario(): KpiScenario;
}

const KEY = "cf-mock-kpis";
const DAY = 86_400_000;
const ORDER: Platform[] = ["youtube", "tiktok", "instagram", "facebook", "x"];
export const STATS_DAYS: readonly StatsDays[] = [7, 28, 90];
export const DEFAULT_STATS_BENCHMARKS: StatsBenchmarks = { paidPer1000Usd: null, editMinutesPerClip: 20, paidByCountry: {} };
/** What the owner scenario uses when no benchmarks are passed: a set ads price, so every tile has a number. */
export const OWNER_BENCHMARKS: StatsBenchmarks = { paidPer1000Usd: 8, editMinutesPerClip: 20, paidByCountry: { SE: 9.5, GB: 10 } };
/** The pretend owner's audiences (one creator is left without one on purpose). */
export const OWNER_AUDIENCES: Record<string, string> = { "big-streamer": "Gamers", "night-gamer": "Students", "chess-corner": "Parents" };
const MAX_COUNTRIES = 30;
const MAX_AUDIENCES = 200;
const AUDIENCE_MAX = 40;
const MILESTONES = [1e3, 5e3, 1e4, 25e3, 5e4, 1e5, 25e4, 5e5, 1e6, 25e5, 5e6, 1e7, 25e6, 5e7, 1e8];

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
const average = (sum: number, count: number) => sum / count;
const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

function load(): KpiScenario {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw && KPI_SCENARIOS.includes(raw as KpiScenario)) return raw as KpiScenario;
  } catch {
    /* no storage: the default */
  }
  return "owner";
}

/**
 * PUT /v1/settings `statsBenchmarks`: the keys sent are merged over the stored value (or the defaults) and checked like
 * the API: an ads price above 0 and at most 100 USD per 1,000 views (null clears it), editing minutes 1 to 240.
 */
export function mergeStatsBenchmarks(stored: StatsBenchmarks | undefined, patch: unknown): StatsBenchmarks {
  const bad = (msg: string) => new ApiError(400, "bad_request", msg);
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw bad("Benchmarks must be a price and minutes.");
  const p = patch as Record<string, unknown>;
  if (Object.keys(p).some((k) => k !== "paidPer1000Usd" && k !== "editMinutesPerClip" && k !== "paidByCountry")) throw bad("statsBenchmarks has a setting Clip Factory does not know.");
  const next: StatsBenchmarks = { ...DEFAULT_STATS_BENCHMARKS, ...stored };
  if ("paidPer1000Usd" in p) {
    const v = p.paidPer1000Usd;
    if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 100))
      throw bad("Type what ads cost per 1,000 views: more than 0 and at most 100 dollars.");
    next.paidPer1000Usd = v === null ? null : r2(v);
  }
  if ("editMinutesPerClip" in p) {
    const v = p.editMinutesPerClip;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 240) throw bad("Editing minutes per clip must be a number from 1 to 240.");
    next.editMinutesPerClip = v;
  }
  if ("paidByCountry" in p) {
    const map = p.paidByCountry;
    if (typeof map !== "object" || map === null || Array.isArray(map)) throw bad("Country prices must list each country.");
    const by: Record<string, number> = { ...next.paidByCountry };
    for (const [code, v] of Object.entries(map)) {
      if (!/^[A-Z]{2}$/.test(code)) throw bad("A country is two capital letters, like SE.");
      if (v === null) delete by[code];
      else if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 100) throw bad("Type what ads cost per 1,000 views: more than 0 and at most 100 dollars.");
      else by[code] = r2(v);
    }
    if (Object.keys(by).length > MAX_COUNTRIES) throw bad(`At most ${MAX_COUNTRIES} countries.`);
    next.paidByCountry = by;
  }
  return next;
}

/** PUT /v1/settings `statsAudiences`: merged per creator, null or "" removes one, a label is 1 to 40 characters. */
export function mergeStatsAudiences(stored: Record<string, string> | undefined, patch: unknown): Record<string, string> {
  const bad = (msg: string) => new ApiError(400, "bad_request", msg);
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw bad("Audiences must list each creator.");
  const next: Record<string, string> = { ...stored };
  for (const [key, v] of Object.entries(patch)) {
    if (v !== null && typeof v !== "string") throw bad("An audience is a few words.");
    const label = (v ?? "").trim();
    if (label.length > AUDIENCE_MAX) throw bad(`An audience can be at most ${AUDIENCE_MAX} letters.`);
    if (label) next[key] = label;
    else delete next[key];
  }
  if (Object.keys(next).length > MAX_AUDIENCES) throw bad(`At most ${MAX_AUDIENCES} creators.`);
  return next;
}

// ---- The owner's pretend history: 120 days of posting, growing, with one spike 9 days ago ----

const HISTORY_DAYS = 120;
const SPIKE_AGO = 9;
/** Daily views at the start of posting and growth a week. */
const SHAPE: Record<Platform, { start: number; growth: number; likeRate: number; followRate: number; followersAtStart: number }> = {
  youtube: { start: 520, growth: 0.06, likeRate: 0.041, followRate: 0.0042, followersAtStart: 310 },
  tiktok: { start: 980, growth: 0.072, likeRate: 0.068, followRate: 0.0031, followersAtStart: 120 },
  instagram: { start: 410, growth: 0.05, likeRate: 0.055, followRate: 0.0036, followersAtStart: 240 },
  facebook: { start: 190, growth: 0.025, likeRate: 0.032, followRate: 0.0024, followersAtStart: 85 },
  x: { start: 90, growth: 0.03, likeRate: 0.021, followRate: 0.0018, followersAtStart: 40 },
};
const METHOD: Record<Platform, "linear" | "exponential"> = {
  youtube: "exponential",
  tiktok: "exponential",
  instagram: "exponential",
  facebook: "linear",
  x: "linear",
};

function spike(ago: number): number {
  if (ago === SPIKE_AGO) return 3.4;
  if (ago === SPIKE_AGO - 1) return 1.9;
  if (ago === SPIKE_AGO - 2) return 1.35;
  return 1;
}

/** Views on platform `p`, `ago` days before today (0 = today). */
function viewsOn(p: Platform, ago: number): number {
  const i = HISTORY_DAYS - 1 - ago;
  if (i < 0) return 0;
  const s = SHAPE[p];
  const wobble = 0.82 + noise(i * 7 + ORDER.indexOf(p) * 101) * 0.36;
  return Math.round(s.start * Math.pow(1 + s.growth, i / 7) * wobble * spike(ago));
}

/** Split `total` into whole parts by weight, so the parts add up exactly. */
function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}

interface GroupSeed {
  key: string;
  label: string;
  share: number;
  /** Views per clip against the overall average. */
  mult: number;
  completion: number;
  engagement: number;
  shares: number;
}

function groups(seeds: GroupSeed[], clips: number, totalViews: number): StatsGroup[] {
  const clipParts = split(clips, seeds.map((s) => s.share));
  const viewParts = split(totalViews, seeds.map((s, i) => (clipParts[i] ?? 0) * s.mult));
  const overall = clips > 0 ? totalViews / clips : 0;
  return seeds
    .map((s, i): StatsGroup => {
      const c = clipParts[i] ?? 0;
      const v = viewParts[i] ?? 0;
      const vpc = c > 0 ? Math.round(v / c) : 0;
      return {
        key: s.key,
        label: s.label,
        clips: c,
        views: v,
        viewsPerClip: vpc,
        lift: c > 0 && overall > 0 ? r4(vpc / overall - 1) : null,
        completion: c > 0 ? s.completion : null,
        // TikTok reports no watch data, so only part of a group's clips feed the finish rate.
        completionClips: c > 0 ? Math.max(1, Math.round(c * 0.6)) : 0,
        engagementRate: c > 0 ? s.engagement : null,
        shareRate: c > 0 ? s.shares : null,
      };
    })
    .filter((g) => g.clips > 0)
    .sort((a, b) => b.viewsPerClip - a.viewsPerClip);
}

const HOOKS: { key: MomentType; share: number; mult: number; completion: number }[] = [
  { key: "no_way", share: 0.18, mult: 1.62, completion: 0.36 },
  { key: "rage", share: 0.2, mult: 1.21, completion: 0.33 },
  { key: "first_reaction", share: 0.16, mult: 1.04, completion: 0.31 },
  { key: "chaos", share: 0.19, mult: 0.92, completion: 0.29 },
  { key: "hot_take", share: 0.15, mult: 0.81, completion: 0.3 },
  { key: "interaction", share: 0.12, mult: 0.66, completion: 0.27 },
];
const LENGTHS: { key: StatsLengthKey; label: string; share: number; mult: number; completion: number }[] = [
  { key: "under-20", label: "Under 20 s", share: 0.22, mult: 1.08, completion: 0.44 },
  { key: "20-30", label: "20 to 30 s", share: 0.38, mult: 1.24, completion: 0.34 },
  { key: "30-45", label: "30 to 45 s", share: 0.28, mult: 0.86, completion: 0.25 },
  { key: "over-45", label: "Over 45 s", share: 0.12, mult: 0.58, completion: 0.18 },
];
const CREATORS: { key: string; label: string; share: number; mult: number }[] = [
  { key: "big-streamer", label: "Big Streamer", share: 0.41, mult: 1.31 },
  { key: "night-gamer", label: "Night Gamer", share: 0.27, mult: 0.97 },
  { key: "chess-corner", label: "Chess Corner", share: 0.19, mult: 0.74 },
  { key: "daily-pod", label: "Daily Pod", share: 0.13, mult: 0.62 },
];
const TOP_HOOKS = [
  "He did not see that coming",
  "The chat lost it here",
  "One move, whole game over",
  "Nobody believed this call",
  "Wait for the last second",
  "The rage quit of the year",
  "First try, no way",
  "This take started a war",
];

/** Like the API: length groups run from short to long. */
function inLengthOrder(list: StatsGroup[]): StatsGroup[] {
  const at = (g: StatsGroup) => LENGTHS.findIndex((l) => l.key === g.key);
  return [...list].sort((a, b) => at(a) - at(b));
}

/** The creators' groups joined by the audience each creator was given. */
function audienceGroups(creators: readonly StatsGroup[], audienceOf: Record<string, string>, overall: number): StatsGroup[] {
  const out = new Map<string, StatsGroup>();
  const mix = (a: number | null, b: number | null, av: number, bv: number) => (a === null || b === null ? null : r4((a * av + b * bv) / Math.max(1, av + bv)));
  for (const c of creators) {
    const label = audienceOf[c.key];
    if (!label) continue;
    const g = out.get(label);
    if (!g) out.set(label, { ...c, key: label, label });
    else
      out.set(label, {
        ...g,
        clips: g.clips + c.clips,
        views: g.views + c.views,
        completionClips: g.completionClips + c.completionClips,
        completion: mix(g.completion, c.completion, g.views, c.views),
        engagementRate: mix(g.engagementRate, c.engagementRate, g.views, c.views),
        shareRate: mix(g.shareRate, c.shareRate, g.views, c.views),
      });
  }
  return [...out.values()]
    .map((g) => ({ ...g, viewsPerClip: Math.round(average(g.views, g.clips)), lift: overall > 0 ? r4(average(g.views, g.clips) / overall - 1) : null }))
    .sort((a, b) => b.viewsPerClip - a.viewsPerClip);
}

function judge(key: StatsJourneyKey, value: number | null, target: number, better: "lower" | "higher"): StatsJourneyStep {
  const state = value === null ? "no_data" : (better === "lower" ? value <= target : value >= target) ? "on_track" : "watch";
  return { key, value, target, better, state };
}

const JOURNEY: { key: StatsJourneyKey; target: number; better: "lower" | "higher" }[] = [
  { key: "onboard", target: 24, better: "lower" },
  { key: "ingest", target: 5, better: "higher" },
  { key: "create", target: 60, better: "higher" },
  { key: "publish", target: 6, better: "higher" },
  { key: "perform", target: 35, better: "higher" },
  { key: "learn", target: 20, better: "higher" },
  { key: "grow", target: 50, better: "lower" },
];

/** Daily gain of `metric` on `p`, `ago` days before today. */
function gainOn(p: Platform, metric: StatsForecastMetric, ago: number): number {
  const v = viewsOn(p, ago);
  if (metric === "views") return v;
  return Math.round(v * (metric === "likes" ? SHAPE[p].likeRate : SHAPE[p].followRate));
}

/** Running totals for a forecast: followers start from the count the account had before posting. */
function forecastFor(p: Platform, metric: StatsForecastMetric, todayStart: number): StatsForecast {
  const shown = Math.min(90, HISTORY_DAYS);
  let running = metric === "followers" ? SHAPE[p].followersAtStart : 0;
  for (let ago = HISTORY_DAYS - 1; ago >= shown; ago--) running += gainOn(p, metric, ago);
  const history: { day: string; value: number }[] = [];
  for (let ago = shown - 1; ago >= 0; ago--) {
    running += gainOn(p, metric, ago);
    history.push({ day: dayKey(todayStart - ago * DAY), value: running });
  }
  const last = running;
  // The fitted daily gain today: an average of the last 14 days, without the spike pulling it up.
  let recent = 0;
  for (let ago = 0; ago < 14; ago++) recent += gainOn(p, metric, ago) / spike(ago);
  const d0 = recent / 14;
  const method = METHOD[p];
  const g = method === "exponential" ? SHAPE[p].growth : 0;
  // Damped trend: the weekly growth fades by 10 % a week, so it never runs away.
  const future: StatsForecast["future"] = [];
  let value = last;
  let gain = d0;
  let lift = 0;
  for (let t = 1; t <= 90; t++) {
    const week = Math.floor((t - 1) / 7);
    gain *= Math.pow(1 + g * Math.pow(0.9, week), 1 / 7);
    value += gain;
    lift += gain;
    const spread = lift * 0.18 * Math.sqrt(t / 30) + d0 * 1.28 * Math.sqrt(t) * 0.25;
    future.push({
      day: dayKey(todayStart + t * DAY),
      value: Math.round(value),
      low: Math.max(last, Math.round(value - spread)),
      high: Math.round(value + spread),
    });
  }
  const at = (t: number) => future[t - 1]!;
  return {
    platform: p,
    metric,
    state: "ok",
    needDays: null,
    now: last,
    in30: at(30).value,
    in90: at(90).value,
    low30: at(30).low,
    high30: at(30).high,
    low90: at(90).low,
    high90: at(90).high,
    method,
    growthPerWeek: method === "exponential" ? g : r4((d0 * 7) / Math.max(1, last)),
    capped: false,
    basedOnDays: shown,
    history,
    future,
  };
}

const COUNTRIES: { country: string; share: number; watched: number; engagement: number }[] = [
  { country: "SE", share: 0.31, watched: 0.64, engagement: 0.078 },
  { country: "US", share: 0.22, watched: 0.55, engagement: 0.069 },
  { country: "GB", share: 0.14, watched: 0.58, engagement: 0.072 },
  { country: "NO", share: 0.11, watched: 0.61, engagement: 0.066 },
  { country: "DE", share: 0.08, watched: 0.49, engagement: 0.054 },
  { country: "DK", share: 0.06, watched: 0.62, engagement: 0.081 },
  { country: "FI", share: 0.04, watched: 0.51, engagement: 0.059 },
];

/** YouTube's last 28 days by country, whatever window the page shows. */
function marketsFor(bench: StatsBenchmarks, todayStart: number): StatsMarkets {
  let total = 0;
  for (let ago = 0; ago < 28; ago++) total += viewsOn("youtube", ago);
  return {
    platform: "youtube",
    days: 28,
    asOf: dayKey(todayStart),
    rows: COUNTRIES.map((c) => ({
      country: c.country,
      views: Math.round(total * c.share),
      share: c.share,
      avgWatched: c.watched,
      engagementRate: c.engagement,
      paidPer1000Usd: bench.paidByCountry?.[c.country] ?? bench.paidPer1000Usd,
    })),
  };
}

/** Each platform's countries and all of them weighed by views, as the server does it (§123). */
function viewersFor(todayStart: number, bare: boolean): StatsViewers {
  const asOf = dayKey(todayStart - DAY);
  const ig = [["US", 0.38], ["SE", 0.21], ["BR", 0.12], ["GB", 0.09], ["DE", 0.05]] as const;
  const shares: Partial<Record<Platform, { country: string; share: number }[]>> = bare
    ? {}
    : { youtube: COUNTRIES.map(({ country, share }) => ({ country, share })), instagram: ig.map(([country, share]) => ({ country, share })) };
  const weight = (p: Platform) => Array.from({ length: 28 }, (_, ago) => viewsOn(p, ago)).reduce((a, b) => a + b, 0);
  const coverage = ORDER.filter((p) => shares[p]);
  const covered = coverage.reduce((n, p) => n + weight(p), 0);
  const sum = new Map<string, number>();
  for (const p of coverage) for (const r of shares[p]!) sum.set(r.country, (sum.get(r.country) ?? 0) + (r.share * weight(p)) / covered);
  return {
    days: 28,
    total: coverage.length
      ? {
          rows: [...sum].map(([country, share]) => ({ country, share: r4(share) })).sort((a, b) => b.share - a.share),
          coverage,
          viewsCovered: r4(covered / ORDER.reduce((n, p) => n + weight(p), 0)),
        }
      : null,
    platforms: ORDER.map((platform) => ({
      platform,
      state: shares[platform] ? ("ok" as const) : platform === "tiktok" || platform === "x" ? ("not_shared" as const) : ("waiting" as const),
      basis: !shares[platform] ? null : platform === "youtube" ? ("views" as const) : ("reached" as const),
      asOf: shares[platform] ? asOf : null,
      rows: shares[platform] ?? [],
    })),
  };
}

const notEnough = (p: Platform, metric: StatsForecastMetric): StatsForecast => ({
  platform: p,
  metric,
  state: "not_enough",
  needDays: 14,
  now: null,
  in30: null,
  in90: null,
  low30: null,
  high30: null,
  low90: null,
  high90: null,
  method: null,
  growthPerWeek: null,
  capped: false,
  basedOnDays: 0,
  history: [],
  future: [],
});

const METRICS: StatsForecastMetric[] = ["views", "followers", "likes"];

/**
 * The whole GET /v1/stats answer for a scenario, a window and a clock. Pure, so tests call it directly. "error" throws
 * like the API would. `benchmarks` are the owner's settings (the owner scenario has an ads price by default).
 */
export function buildStats(scenario: KpiScenario, days: StatsDays, now: number, benchmarks?: StatsBenchmarks, audiences?: Record<string, string>): StatsView {
  if (scenario === "error") throw new ApiError(500, "internal", "Something went wrong. Try again.");
  if (!STATS_DAYS.includes(days)) throw new ApiError(400, "bad_request", "Pick 7, 28 or 90 days.");
  const todayStart = Math.floor(now / DAY) * DAY;
  const generatedAt = new Date(now).toISOString();
  const bench = { ...DEFAULT_STATS_BENCHMARKS, ...(benchmarks ?? (scenario === "owner" ? OWNER_BENCHMARKS : undefined)) };
  const audienceOf = audiences ?? (scenario === "owner" ? OWNER_AUDIENCES : {});
  const bare = scenario === "bare";

  if (scenario === "start") {
    const daily: StatsDay[] = [];
    for (let ago = days - 1; ago >= 0; ago--) daily.push({ day: dayKey(todayStart - ago * DAY), byPlatform: {}, total: 0, cumulative: 0 });
    return {
      generatedAt,
      days,
      platforms: [],
      cadence: { on: false, practice: false, everyHours: 5, perRun: 1, perDay: 5, places: [] },
      reach: {
        totalViews: 0,
        clipsPosted: 0,
        viewsPerClip: null,
        engagementRate: null,
        shareRate: null,
        followersGained: null,
        linkClickRate: null,
        hookRate: null,
        completionRate: null,
        previousViews: null,
        milestone: null,
      },
      daily,
      efficiency: {
        aiDollars: null,
        costViews: 0,
        costPer1000Usd: null,
        paidPer1000Usd: bench.paidPer1000Usd,
        paidEquivalentUsd: null,
        sourceHours: null,
        viewsPerSourceHour: null,
        clipsMade: 0,
        clipsPublished: 0,
        publishedShare: null,
        minutesPerClip: bench.editMinutesPerClip,
        editingMinutesSaved: 0,
      },
      learn: { byHook: [], byLength: [], byCreator: [], topClips: [], byAudience: [], creatorsWithoutAudience: 0 },
      journey: JOURNEY.map((j) => judge(j.key, null, j.target, j.better)),
      forecast: ORDER.flatMap((p) => METRICS.map((m) => notEnough(p, m))),
      markets: null,
      viewers: { days: 28, total: null, platforms: [] },
      ifMonetized: ifMonetized({}, null),
    };
  }

  // Owner: posts every 4 hours, one clip each run, to all five places.
  const perDay = 6;
  const daily: StatsDay[] = [];
  let cumulative = 0;
  const byPlatformTotal: Record<Platform, number> = { youtube: 0, tiktok: 0, instagram: 0, facebook: 0, x: 0 };
  for (let ago = days - 1; ago >= 0; ago--) {
    const byPlatform: Partial<Record<Platform, number>> = {};
    let total = 0;
    for (const p of ORDER) {
      const v = viewsOn(p, ago);
      byPlatform[p] = v;
      byPlatformTotal[p] += v;
      total += v;
    }
    cumulative += total;
    daily.push({ day: dayKey(todayStart - ago * DAY), byPlatform, total, cumulative });
  }
  const totalViews = cumulative;
  const clipsPosted = perDay * days;
  const viewsPerClip = Math.round(totalViews / clipsPosted);
  const rate = (value: number, coverage: Platform[]): StatsRate => ({
    value,
    coverage,
    views: coverage.reduce((a, p) => a + byPlatformTotal[p], 0),
  });
  const followersGained = ORDER.reduce((a, p) => a + Math.round(byPlatformTotal[p] * SHAPE[p].followRate), 0);

  const clipsMade = Math.round(clipsPosted * 1.4);
  const aiDollars = r2(clipsMade * 0.38);
  // A common unit for comparing mock production costs with the owner's paid-reach benchmark, never earnings.
  // A few views come from clips whose cost is not known: they are not set against this spend.
  const costViews = Math.round(totalViews * 0.94);
  const thousandsReached = costViews / 1000;
  const costPer1000Usd = r2(aiDollars / thousandsReached);
  const sourceHours = Math.round((clipsMade / 3.2) * 10) / 10;
  const paid = bench.paidPer1000Usd;

  // Learn: the first 14 days of posting against the last 14.
  let first = 0;
  for (let ago = HISTORY_DAYS - 1; ago > HISTORY_DAYS - 15; ago--) for (const p of ORDER) first += viewsOn(p, ago);
  let lately = 0;
  for (let ago = 13; ago >= 0; ago--) for (const p of ORDER) lately += viewsOn(p, ago);
  const learnLift = Math.round((lately / first - 1) * 100);
  const completion = 0.31;

  const topWeights = [9.5, 6.1, 4.8, 3.9, 3.3, 2.9, 2.6, 2.3];
  const topViews = split(Math.round(totalViews * 0.22), topWeights);
  const topClips: StatsTopClip[] = TOP_HOOKS.map((hook, i): StatsTopClip => {
    const h = HOOKS[i % HOOKS.length]!;
    const v = topViews[i] ?? 0;
    const platform = (["tiktok", "youtube", "tiktok", "instagram", "youtube", "tiktok", "facebook", "x"] as const)[i] ?? "tiktok";
    const watch = platform !== "tiktok";
    return {
      clipId: `kpi-clip-${i + 1}`,
      hook,
      creator: CREATORS[i % CREATORS.length]!.label,
      audience: audienceOf[CREATORS[i % CREATORS.length]!.key] ?? null,
      platform,
      momentType: h.key,
      durationSec: 18 + Math.round(noise(i + 3) * 30),
      views: v,
      hookRate: watch && platform !== "x" ? r4(0.62 + noise(i + 11) * 0.2) : null,
      completion: watch && platform !== "instagram" ? r4(h.completion + 0.05) : null,
      shares: Math.round(v * (0.01 + noise(i + 5) * 0.01)),
      followers: platform === "youtube" || platform === "facebook" ? Math.round(v * 0.004) : null,
    };
  });

  const journeyValues: Record<StatsJourneyKey, number | null> = {
    onboard: 6.5,
    ingest: r2((sourceHours * 30) / days),
    create: 71,
    publish: r2((clipsPosted / days) * 7),
    perform: bare ? null : Math.round(completion * 100),
    learn: learnLift,
    grow: paid === null ? null : Math.round((costPer1000Usd / paid) * 100),
  };

  let before = 0;
  for (let ago = days; ago < days * 2; ago++) for (const p of ORDER) before += viewsOn(p, ago);
  const reached = MILESTONES.filter((m) => m <= totalViews).at(-1);

  const byCreator = groups(
    CREATORS.map((c, i) => ({ key: c.key, label: c.label, share: c.share, mult: c.mult, completion: r4(0.27 + c.mult * 0.04), engagement: r4(0.062 + c.mult * 0.01), shares: r4(0.009 + noise(i + 41) * 0.006) })),
    clipsPosted,
    totalViews,
  );
  const byAudience = audienceGroups(byCreator, audienceOf, totalViews / clipsPosted);
  const unfinished = <T extends StatsGroup>(list: T[]): T[] => (bare ? list.map((x) => ({ ...x, completion: null, completionClips: 0 })) : list);

  const forecast = ORDER.flatMap((p) => METRICS.map((m) => forecastFor(p, m, todayStart)));
  const lifetime = Object.fromEntries(forecast.filter((f) => f.metric === "views").map((f) => [f.platform, f.now ?? 0]));

  return {
    generatedAt,
    days,
    platforms: ORDER.filter((p) => byPlatformTotal[p] > 0),
    cadence: { on: true, practice: false, everyHours: 4, perRun: 1, perDay, places: [...ORDER] },
    reach: {
      totalViews,
      clipsPosted,
      viewsPerClip,
      engagementRate: bare ? null : rate(0.0712, [...ORDER]),
      shareRate: bare ? null : rate(0.0124, [...ORDER]),
      followersGained,
      linkClickRate: bare ? null : rate(0.0091, ["x"]),
      hookRate: bare ? null : rate(0.6814, ["youtube", "instagram", "facebook"]),
      completionRate: bare ? null : rate(completion, ["youtube", "facebook", "x"]),
      previousViews: days === 90 ? null : before,
      milestone: reached === undefined ? null : { views: reached, days: daily.findIndex((d) => d.cumulative >= reached) + 1 },
    },
    daily,
    efficiency: {
      aiDollars,
      costViews,
      costPer1000Usd,
      paidPer1000Usd: paid,
      paidEquivalentUsd: paid === null ? null : r2(thousandsReached * paid),
      sourceHours,
      viewsPerSourceHour: Math.round(totalViews / sourceHours),
      clipsMade,
      clipsPublished: clipsPosted,
      publishedShare: r4(clipsPosted / clipsMade),
      minutesPerClip: bench.editMinutesPerClip,
      editingMinutesSaved: clipsPosted * bench.editMinutesPerClip,
    },
    learn: {
      byHook: unfinished(groups(
        HOOKS.map((h, i) => ({ key: h.key, label: MOMENT_LABEL[h.key], share: h.share, mult: h.mult, completion: h.completion, engagement: r4(0.06 + h.mult * 0.01), shares: r4(0.008 + noise(i + 21) * 0.008) })),
        clipsPosted,
        totalViews,
      )),
      byLength: unfinished(inLengthOrder(groups(
        LENGTHS.map((l, i) => ({ key: l.key, label: l.label, share: l.share, mult: l.mult, completion: l.completion, engagement: r4(0.058 + l.mult * 0.012), shares: r4(0.009 + noise(i + 31) * 0.007) })),
        clipsPosted,
        totalViews,
      ))),
      byCreator: unfinished(byCreator),
      topClips: bare ? topClips.map((c) => ({ ...c, hookRate: null, completion: null })) : topClips,
      byAudience: unfinished(byAudience),
      creatorsWithoutAudience: byCreator.filter((c) => !audienceOf[c.key]).length,
    },
    journey: JOURNEY.map((j) => judge(j.key, journeyValues[j.key], j.target, j.better)),
    forecast,
    markets: bare ? null : marketsFor(bench, todayStart),
    viewers: viewersFor(todayStart, bare),
    ifMonetized: ifMonetized(byPlatformTotal, lifetime),
  };
}

export function kpisApi(
  wait: () => Promise<void>,
  benchmarks: () => StatsBenchmarks | undefined = () => undefined,
  audiences: () => Record<string, string> | undefined = () => undefined,
): { api: KpisApi; controls: MockKpiControls } {
  const controls: MockKpiControls = {
    setScenario(name) {
      try {
        sessionStorage.setItem(KEY, name);
      } catch {
        /* no storage */
      }
    },
    scenario: load,
  };
  const api: KpisApi = {
    async getStats(days) {
      await wait();
      return buildStats(load(), days, Date.now(), benchmarks(), audiences());
    },
  };
  return { api, controls };
}
