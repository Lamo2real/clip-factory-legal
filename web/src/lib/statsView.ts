// Pure helpers for the Stats page (screens/stats): the words and figures it shows, and the geometry of its two hand-
// drawn charts (views per day, the forecast lines). No React, no DOM: everything here is unit tested
// (test/statsView.test.ts). Kid-proof words: "per 1,000 views", never the ad trade's short name; status in one word.
// Money is never converted between currencies: AI cost and the ads benchmark are both USD.
import type {
  Platform,
  StatsDay,
  StatsForecast,
  StatsForecastMetric,
  StatsJourneyKey,
  StatsJourneyState,
  StatsJourneyStep,
  StatsView,
} from "../api/types.ts";
import { compact } from "./metrics.ts";

// ---------- numbers in words ----------

/** 12400 → "12.4K"; null → "–". */
export function fmtCount(n: number | null | undefined): string {
  return compact(n);
}

/** A rate 0..1 as a percent: 0.412 → "41%", under 10 % with one decimal (0.042 → "4.2%"); null → "–". */
export function fmtRate(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const pct = v * 100;
  if (pct !== 0 && Math.abs(pct) < 10) return `${trimZero(pct.toFixed(1))}%`;
  return `${Math.round(pct)}%`;
}

/** US dollars: 0.42 → "$0.42", 12.5 → "$12.50", 1234 → "$1,234", 25600 → "$25.6K"; null → "–". */
export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  if (a >= 10_000) return `${sign}$${compact(a)}`;
  if (a >= 100) return `${sign}$${Math.round(a).toLocaleString("en")}`;
  return `${sign}$${a.toFixed(2)}`;
}

/** Minutes as time: 45 → "45 min", 90 → "1.5 h", 600 → "10 h", 30000 → "500 h". */
export function fmtMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return "–";
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  return `${h < 10 ? trimZero(h.toFixed(1)) : compact(Math.round(h))} h`;
}

/** Hours: 0.5 → "30 min", 7.25 → "7.3 h", 120 → "120 h". */
export function fmtHours(h: number | null | undefined): string {
  if (h === null || h === undefined || !Number.isFinite(h)) return "–";
  return fmtMinutes(h * 60);
}

/** A lift as a signed percent: 0.24 → "+24%", -0.12 → "−12%", 0 → "0%"; null → "–". */
export function fmtLift(l: number | null | undefined): string {
  if (l === null || l === undefined || !Number.isFinite(l)) return "–";
  const pct = Math.round(l * 100);
  if (pct === 0) return "0%";
  return pct > 0 ? `+${pct}%` : `\u2212${Math.abs(pct)}%`;
}

/** Whether a lift reads as good ("up"), bad ("down") or neither. */
export function liftTone(l: number | null | undefined): "up" | "down" | "flat" {
  if (l === null || l === undefined || !Number.isFinite(l)) return "flat";
  const pct = Math.round(l * 100);
  return pct > 0 ? "up" : pct < 0 ? "down" : "flat";
}

/** Seconds as a clip length: 34 → "34 s", 75 → "1:15". */
export function fmtSeconds(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return "–";
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
}

function trimZero(s: string): string {
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

// ---------- dates ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayParts(day: string): { y: number; m: number; d: number; dow: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return { y, m: mo, d, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}

/** "2026-12-03" → "3 Dec". */
export function shortDay(day: string): string {
  const p = dayParts(day);
  return p ? `${p.d} ${MONTHS[p.m - 1]}` : day;
}

/** "2026-12-03" → "Thu 3 Dec". */
export function longDay(day: string): string {
  const p = dayParts(day);
  return p ? `${DAYS[p.dow]} ${p.d} ${MONTHS[p.m - 1]}` : day;
}

/** At most three dates under a chart: the first, the middle and the last. */
export function dayTicks(days: readonly string[]): string[] {
  if (!days.length) return [];
  const first = shortDay(days[0]!);
  const last = shortDay(days.at(-1)!);
  if (days.length < 3) return first === last ? [first] : [first, last];
  return [first, shortDay(days[Math.floor((days.length - 1) / 2)]!), last];
}

// ---------- the summary line ----------

/** What ads would cost for our views, as a share: our cost per 1,000 views over the ads price. null without both. */
export function shareOfAds(view: Pick<StatsView, "efficiency">): number | null {
  const { costPer1000Usd: ours, paidPer1000Usd: ads } = view.efficiency;
  if (ours === null || ads === null || !(ads > 0)) return null;
  return ours / ads;
}

/** "12.4K views in 28 days from 18 clips, 41% of what ads would cost". */
export function summaryLine(view: StatsView): string {
  const { totalViews, clipsPosted } = view.reach;
  if (clipsPosted <= 0 && totalViews <= 0) return `No clips posted in the last ${view.days} days yet.`;
  const clips = `${clipsPosted.toLocaleString("en")} ${clipsPosted === 1 ? "clip" : "clips"}`;
  const head = `${fmtCount(totalViews)} views in ${view.days} days from ${clips}`;
  const share = shareOfAds(view);
  return share === null ? `${head}.` : `${head}, ${fmtRate(share)} of what ads would cost.`;
}

// ---------- the views-per-day chart ----------

/** A round top for an axis: 0 → 0, 7 → 8, 1234 → 1500, 98000 → 100000 (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ). */
export function niceMax(n: number): number {
  if (!(n > 0) || !Number.isFinite(n)) return 0;
  const p = 10 ** Math.floor(Math.log10(n));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const f = n / p;
  const s = steps.find((x) => f <= x + 1e-9) ?? 10;
  return s * p;
}

/** At most three ticks for an axis from 0 to `max` (rounded): [0, half, top]; nothing for 0. */
export function axisTicks(max: number): number[] {
  const top = niceMax(max);
  if (top <= 0) return [];
  return [0, top / 2, top];
}

/** The platforms that really have views in these days, in the order given. */
export function platformsWithViews(platforms: readonly Platform[], days: readonly StatsDay[]): Platform[] {
  return platforms.filter((p) => days.some((d) => (d.byPlatform[p] ?? 0) > 0));
}

export interface BarSegment {
  platform: Platform;
  y: number;
  h: number;
  /** The topmost piece that is really there: only it gets the round top. */
  top: boolean;
}

export interface StackedBar {
  x: number;
  w: number;
  total: number;
  segments: BarSegment[];
}

/** Where each bar sits: `count` bars across `width` with `gap` between them (never narrower than 1 px). */
export function barSlots(count: number, width: number, gap: number): { x: number; w: number }[] {
  if (count <= 0 || width <= 0) return [];
  const g = count > 1 ? Math.min(gap, (width / count) * 0.4) : 0;
  const w = Math.max(1, (width - g * (count - 1)) / count);
  return Array.from({ length: count }, (_, i) => ({ x: i * (w + g), w }));
}

/**
 * The stacked bars: one per day, each platform's piece bottom up in `platforms` order, scaled so `max` fills
 * `height` (the bars' own axis, from `niceMax`). A day with views but a tiny share still shows 2 px.
 */
export function stackedBars(days: readonly StatsDay[], platforms: readonly Platform[], width: number, height: number, gap: number, max: number): StackedBar[] {
  const slots = barSlots(days.length, width, gap);
  return days.map((d, i) => {
    const slot = slots[i] ?? { x: 0, w: 0 };
    const total = d.total;
    const full = max > 0 && total > 0 ? Math.max(2, (total / max) * height) : 0;
    const parts = platforms.map((p) => Math.max(0, d.byPlatform[p] ?? 0));
    const whole = parts.reduce((a, v) => a + v, 0);
    let y = height;
    const segments: BarSegment[] = [];
    platforms.forEach((p, k) => {
      const h = whole > 0 ? (parts[k]! / whole) * full : 0;
      if (h <= 0) return;
      y -= h;
      segments.push({ platform: p, y, h, top: false });
    });
    if (segments.length) segments[segments.length - 1]!.top = true;
    return { x: slot.x, w: slot.w, total, segments };
  });
}

/** A bar's outline with only its top corners rounded: it stands on the baseline, so its foot is square. */
export function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const n = (v: number) => Math.round(v * 100) / 100;
  if (!(w > 0) || !(h > 0)) return "";
  const k = Math.max(0, Math.min(r, w / 2, h));
  if (k === 0) return `M${n(x)} ${n(y + h)}V${n(y)}H${n(x + w)}V${n(y + h)}Z`;
  return (
    `M${n(x)} ${n(y + h)}V${n(y + k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + k)} ${n(y)}` +
    `H${n(x + w - k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + w)} ${n(y + k)}V${n(y + h)}Z`
  );
}

/** An SVG polyline path through points ("M0 10L5 8…"); empty for none. */
export function linePath(points: readonly { x: number; y: number }[]): string {
  const n = (v: number) => Math.round(v * 10) / 10;
  return points.map((p, i) => `${i ? "L" : "M"}${n(p.x)} ${n(p.y)}`).join("");
}

/** The running-total line over the bars: one point at each bar's centre, scaled to its own (right) axis `max`. */
export function cumulativePoints(days: readonly StatsDay[], bars: readonly { x: number; w: number }[], height: number, max: number): { x: number; y: number }[] {
  return days.map((d, i) => {
    const b = bars[i] ?? { x: 0, w: 0 };
    const y = max > 0 ? height - (Math.max(0, d.cumulative) / max) * height : height;
    return { x: b.x + b.w / 2, y };
  });
}

/** The bar nearest a pointer at `x` across `width` (clamped to the ends); -1 with no bars. */
export function nearestIndex(x: number, count: number, width: number): number {
  if (count <= 0) return -1;
  const i = Math.floor((x / Math.max(1, width)) * count);
  return Math.max(0, Math.min(count - 1, i));
}

/** The next picked bar for a key (Left, Right, Home, End), or null when the key does nothing. */
export function stepPick(key: string, at: number | null, count: number): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  const now = at ?? last;
  if (key === "ArrowLeft") return at === null ? now : Math.max(0, now - 1);
  if (key === "ArrowRight") return at === null ? now : Math.min(last, now + 1);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return null;
}

// ---------- the forecast lines ----------

export interface ForecastGeometry {
  history: string;
  future: string;
  band: string;
  /** Where today sits (the join of the solid and the dashed line). */
  nowX: number;
  max: number;
}

/**
 * The forecast picture in a `w` × `h` box: the history solid, the future dashed from the last real day, and the soft
 * band (low to high) around the future. y starts at 0; the top fits the highest of history, future and band.
 */
export function forecastGeometry(f: Pick<StatsForecast, "history" | "future">, w: number, h: number, pad = 4): ForecastGeometry {
  const hist = f.history;
  const fut = f.future;
  const count = hist.length + fut.length;
  const empty = { history: "", future: "", band: "", nowX: 0, max: 0 };
  if (count < 2 || w <= 0 || h <= 0) return empty;
  const top = Math.max(0, ...hist.map((p) => p.value), ...fut.map((p) => Math.max(p.value, p.high)));
  const max = niceMax(top) || 1;
  const x = (i: number) => pad + (i / (count - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - (Math.max(0, v) / max) * (h - pad * 2);
  const histPts = hist.map((p, i) => ({ x: x(i), y: y(p.value) }));
  const start = hist.length ? [histPts.at(-1)!] : [];
  const futPts = [...start, ...fut.map((p, i) => ({ x: x(hist.length + i), y: y(p.value) }))];
  let band = "";
  if (fut.length) {
    const lastHist = hist.at(-1);
    const highs = [...(lastHist ? [{ x: x(hist.length - 1), y: y(lastHist.value) }] : []), ...fut.map((p, i) => ({ x: x(hist.length + i), y: y(p.high) }))];
    const lows = [...fut.map((p, i) => ({ x: x(hist.length + i), y: y(p.low) })).reverse(), ...(lastHist ? [{ x: x(hist.length - 1), y: y(lastHist.value) }] : [])];
    band = `${linePath([...highs, ...lows])}Z`;
  }
  return {
    history: histPts.length >= 2 ? linePath(histPts) : "",
    future: futPts.length >= 2 ? linePath(futPts) : "",
    band,
    nowX: hist.length ? x(hist.length - 1) : pad,
    max,
  };
}

/** The metric's name on a platform: YouTube calls followers "Subscribers". */
export function metricLabel(metric: StatsForecastMetric, platform: Platform): string {
  if (metric === "views") return "Views";
  if (metric === "likes") return "Likes";
  return platform === "youtube" ? "Subscribers" : "Followers";
}

/** "+5% a week", "−2% a week", "Flat"; null → "". */
export function growthText(g: number | null | undefined): string {
  if (g === null || g === undefined || !Number.isFinite(g)) return "";
  const t = fmtLift(g);
  return t === "0%" ? "Flat" : `${t} a week`;
}

/** The fit in plain words. */
export function methodText(method: StatsForecast["method"]): string {
  if (method === "exponential") return "a growing curve";
  if (method === "linear") return "a straight line";
  return "no fit yet";
}

/** The folded "How we guess" line: method, growth per week, the days used. */
export function howWeGuess(f: Pick<StatsForecast, "state" | "method" | "growthPerWeek" | "basedOnDays" | "needDays">): string {
  if (f.state === "not_enough") {
    const need = f.needDays ?? 14;
    return `We need ${need} more ${need === 1 ? "day" : "days"} of numbers before we can guess.`;
  }
  const growth = growthText(f.growthPerWeek);
  const days = `${f.basedOnDays} ${f.basedOnDays === 1 ? "day" : "days"}`;
  return `Fitted with ${methodText(f.method)} on the last ${days}${growth ? `, ${growth.toLowerCase() === "flat" ? "flat" : growth}` : ""}. The band shows where 8 in 10 outcomes land. Growth is slowed over time, so it never runs away.`;
}

// ---------- the journey ----------

export interface JourneyCopy {
  title: string;
  question: string;
  /** The value in words ("5 h", "62%", "+24%"). */
  format: (v: number) => string;
  /** The target in words ("24 h or less"). */
  target: (t: number) => string;
}

const pct = (v: number) => `${Math.round(v)}%`;
const signedPct = (v: number) => (Math.round(v) > 0 ? `+${Math.round(v)}%` : Math.round(v) < 0 ? `\u2212${Math.abs(Math.round(v))}%` : "0%");

export const JOURNEY: Record<StatsJourneyKey, JourneyCopy> = {
  onboard: { title: "Start", question: "How fast does the first clip come?", format: fmtHours, target: (t) => `${fmtHours(t)} or less` },
  ingest: { title: "Feed", question: "How much video goes in?", format: fmtHours, target: (t) => `${fmtHours(t)} a month` },
  create: { title: "Make", question: "How many clips do you keep?", format: pct, target: (t) => `${pct(t)} or more` },
  publish: { title: "Post", question: "How many clips go out a week?", format: (v) => `${Math.round(v * 10) / 10}`, target: (t) => `${t} a week` },
  perform: { title: "Watch", question: "Do people watch to the end?", format: pct, target: (t) => `${pct(t)} or more` },
  learn: { title: "Learn", question: "Are new clips doing better?", format: signedPct, target: (t) => `+${Math.round(t)}% or more` },
  grow: { title: "Grow", question: "Is it cheaper than ads?", format: pct, target: (t) => `${pct(t)} of ads or less` },
};

export const JOURNEY_ORDER: readonly StatsJourneyKey[] = ["onboard", "ingest", "create", "publish", "perform", "learn", "grow"];

/** Status in one word (two for "On track"). */
export const STATE_LABEL: Record<StatsJourneyState, string> = { on_track: "On track", watch: "Watch", no_data: "No data" };

/** The journey steps in their fixed order (unknown keys dropped). */
export function orderedJourney(steps: readonly StatsJourneyStep[]): StatsJourneyStep[] {
  return JOURNEY_ORDER.map((k) => steps.find((s) => s.key === k)).filter((s): s is StatsJourneyStep => !!s);
}

/** The steps that turned on track since `before` (by key). A first load (no `before`) turns nothing. */
export function turnedOnTrack(before: ReadonlyMap<string, StatsJourneyState> | null, steps: readonly StatsJourneyStep[]): StatsJourneyKey[] {
  if (!before) return [];
  return steps.filter((s) => s.state === "on_track" && before.has(s.key) && before.get(s.key) !== "on_track").map((s) => s.key);
}

// ---------- what works ----------

/** A group's bar width as a share of the best group's views per clip (0..1). */
export function groupShares(groups: readonly { viewsPerClip: number }[]): number[] {
  const top = Math.max(0, ...groups.map((g) => g.viewsPerClip));
  return groups.map((g) => (top > 0 ? Math.max(0, g.viewsPerClip) / top : 0));
}

/** The benchmark field's text as a number, or null when it is empty or out of range. */
export function parseBenchmark(text: string, min: number, max: number, { allowEmpty = false, exclusiveMin = false } = {}): number | null | undefined {
  const t = text.trim().replace(/^\$/, "").replace(",", ".");
  if (!t) return allowEmpty ? null : undefined;
  const n = Number(t);
  if (!Number.isFinite(n)) return undefined;
  if (exclusiveMin ? n <= min : n < min) return undefined;
  if (n > max) return undefined;
  return Math.round(n * 100) / 100;
}
