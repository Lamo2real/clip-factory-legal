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
  // Never "0%" for something that did happen.
  if (pct > 0 && pct < 0.05) return "<0.1%";
  if (pct !== 0 && Math.abs(pct) < 10) return `${trimZero(pct.toFixed(1))}%`;
  return `${Math.round(pct)}%`;
}

/**
 * A rate held against its target (both 0..1). A missed target that whole percents would round onto gets one decimal,
 * rounded away from it: 34.6 % against 35 % is "34.6%", never "35%". Every place showing the number uses this.
 */
export function fmtAgainst(v: number, target: number, better: "higher" | "lower"): string {
  const text = fmtRate(v);
  const higher = better === "higher";
  const shown = Number.parseFloat(text) / 100;
  if (!(higher ? v < target && shown >= target : v > target && shown <= target)) return text;
  const tenths = higher ? Math.floor(v * 1000 + 1e-9) : Math.ceil(v * 1000 - 1e-9);
  return `${trimZero((tenths / 10).toFixed(1))}%`;
}

/** US dollars: 0.42 → "$0.42", 12.5 → "$12.50", 1234 → "$1,234", 25600 → "$25.6K"; null → "–". */
export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  // Never "$0.00" for a cost that is not nothing.
  if (a > 0 && a < 0.01) return `${sign}<$0.01`;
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

/**
 * "12.4K views in 28 days and 18 clips posted. Our cost per 1,000 views is 41% of the ads price." The views may include older
 * clips', so the two counts are said apart rather than "from 18 clips".
 */
export function summaryLine(view: StatsView): string {
  const { totalViews, clipsPosted } = view.reach;
  if (clipsPosted <= 0 && totalViews <= 0) return `No clips posted in the last ${view.days} days yet.`;
  const clips = `${clipsPosted.toLocaleString("en")} ${clipsPosted === 1 ? "clip" : "clips"} posted`;
  const head = `${fmtCount(totalViews)} views in ${view.days} days and ${clips}`;
  const share = shareOfAds(view);
  return share === null ? `${head}.` : `${head}. Our cost per 1,000 views is ${fmtAgainst(share, 0.5, "lower")} of the ads price.`;
}

// ---------- the views-per-day chart ----------

/** The day card's size and its gap to the bar. The widths match .sx-tip in stats.css. */
export const TIP_W = 232;
export const TIP_W_ABOVE = 288;
const TIP_GAP = 12;

/**
 * Where the picked day's card goes: beside the bar, towards the chart's roomier half, when the chart is wide enough for
 * that everywhere; otherwise above the chart, centred on the bar. Never past the chart's sides, nor over the bar.
 */
export function tipPlace(x: number, barW: number, width: number): { side: "right" | "left" | "above"; left: number } {
  const off = barW / 2 + TIP_GAP;
  if (width >= 2 * (TIP_W + off) + 2) {
    return x < width / 2 ? { side: "right", left: Math.round(x + off) } : { side: "left", left: Math.round(x - off - TIP_W) };
  }
  const w = Math.min(TIP_W_ABOVE, width);
  return { side: "above", left: Math.round(Math.max(0, Math.min(width - w, x - w / 2))) };
}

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
  nowY: number;
  /** The height of the last guessed day. */
  endY: number;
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
  const empty = { history: "", future: "", band: "", nowX: 0, nowY: 0, endY: 0, max: 0 };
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
    nowY: histPts.at(-1)?.y ?? h - pad,
    endY: futPts.at(-1)?.y ?? h - pad,
    max,
  };
}

/** The metric's name on a platform: YouTube calls followers "Subscribers". */
export function metricLabel(metric: StatsForecastMetric, platform: Platform): string {
  // All-time running totals, unlike the hero's views in the period.
  if (metric === "views") return "Total views";
  if (metric === "likes") return "Total likes";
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
export function howWeGuess(f: Pick<StatsForecast, "state" | "method" | "growthPerWeek" | "capped" | "basedOnDays" | "needDays">): string {
  if (f.state === "not_enough") {
    const need = f.needDays ?? 14;
    return `We need ${need} more ${need === 1 ? "day" : "days"} of numbers before we can guess.`;
  }
  const growth = growthText(f.growthPerWeek);
  const days = `${f.basedOnDays} ${f.basedOnDays === 1 ? "day" : "days"}`;
  // The guess was held back to what was really seen, so no odds are claimed for its band.
  const band = f.growthPerWeek === null || f.capped ? "The band is a rough range, not a promise." : "The band shows where 8 in 10 outcomes land.";
  return `Fitted with ${methodText(f.method)} on the last ${days}${growth ? `, ${growth.toLowerCase() === "flat" ? "flat" : growth}` : ""}. ${band} Growth is slowed over time, so it never runs away.`;
}

// ---------- the journey ----------

export interface JourneyCopy {
  title: string;
  question: string;
  /** What the number counts, said right by it. */
  measure: string;
  /** The value in words ("5 h", "62%", "+24%"). */
  format: (v: number) => string;
  /** The target in words ("24 h or less"). */
  target: (t: number) => string;
}

const pct = (v: number) => `${Math.round(v)}%`;
const share = (v: number) => fmtRate(v / 100);
const signedPct = (v: number) => (Math.round(v) > 0 ? `+${Math.round(v)}%` : Math.round(v) < 0 ? `\u2212${Math.abs(Math.round(v))}%` : "0%");

export const JOURNEY: Record<StatsJourneyKey, JourneyCopy> = {
  onboard: { title: "Start", question: "How fast does the first clip come?", measure: "Hours to first clip", format: fmtHours, target: (t) => `${fmtHours(t)} or less` },
  ingest: { title: "Feed", question: "How much video goes in a month?", measure: "Video hours in 30 days", format: fmtHours, target: (t) => `${fmtHours(t)} a month` },
  create: { title: "Make", question: "How many clips do you keep?", measure: "Clips kept", format: share, target: (t) => `${pct(t)} or more` },
  publish: { title: "Post", question: "How many clips go out a week?", measure: "Clips a week", format: (v) => `${Math.round(v * 10) / 10}`, target: (t) => `${t} a week` },
  perform: { title: "Finish", question: "Do people watch to the end?", measure: "Watched to the end", format: share, target: (t) => `${pct(t)} or more` },
  learn: { title: "Learn", question: "Are new clips doing better?", measure: "Views per clip vs first 2 weeks", format: signedPct, target: (t) => `+${Math.round(t)}% or more` },
  grow: { title: "Grow", question: "Is it cheaper than ads?", measure: "Our price as % of ads", format: share, target: (t) => `${pct(t)} of ads or less` },
};

export const JOURNEY_ORDER: readonly StatsJourneyKey[] = ["onboard", "ingest", "create", "publish", "perform", "learn", "grow"];

/**
 * A step's number in words. A missed target is rounded away from it (down when more is better, up when less is), so
 * "35%" never stands under "35% or more" with a Watch chip. `exact` (0..1) is the figure shown elsewhere on the page
 * for the same thing, so a rate reads the same in both places.
 */
export function journeyNumber(step: StatsJourneyStep, exact?: number | null): string {
  const v = step.value;
  if (v === null) return "–";
  const copy = JOURNEY[step.key];
  if (step.key === "create" || step.key === "perform" || step.key === "grow") return fmtAgainst(exact ?? v / 100, step.target / 100, step.better);
  if (step.state !== "watch") return copy.format(v);
  const hours = step.key === "onboard" || step.key === "ingest";
  const places = step.key === "publish" ? 10 : hours ? (v < 1 ? 60 : v < 10 ? 10 : 1) : 1;
  const away = step.better === "higher" ? Math.floor(v * places + 1e-9) : Math.ceil(v * places - 1e-9);
  return copy.format(away / places);
}

/** The finish rate (0..1) both the big figure and the journey show; a missed target never reads as reached. */
export function finishShare(view: Pick<StatsView, "reach" | "journey">): number | null {
  const value = view.reach.completionRate?.value ?? null;
  const step = view.journey.find((s) => s.key === "perform");
  if (value === null || !step || step.state !== "watch" || step.value === null || value < step.target / 100) return value;
  return step.value / 100;
}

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

// ---------- the hero ----------

/** "+18% vs the 28 days before"; null when there is no fair number to compare with. */
export function viewsChange(total: number, previous: number | null | undefined, days: number): { text: string; tone: "up" | "down" | "flat" } | null {
  if (previous === null || previous === undefined || !(previous > 0)) return null;
  const change = total / previous - 1;
  return { text: `${fmtLift(change)} vs the ${days} days before`, tone: liftTone(change) };
}

/**
 * The hero's sentences, kept apart so a line breaks between them and never inside one. The clips are those posted in
 * the period, and the views may include older clips', so the two are said apart rather than "from 24 clips".
 */
export function heroClauses(view: Pick<StatsView, "reach" | "days">): string[] {
  const { clipsPosted, milestone, totalViews } = view.reach;
  if (clipsPosted === 0 && totalViews === 0) return [`Nothing in the last ${view.days} days.`];
  const clips = `${clipsPosted.toLocaleString("en")} ${clipsPosted === 1 ? "clip" : "clips"} posted.`;
  if (milestone) return [`${fmtCount(milestone.views)} views in ${milestone.days} ${milestone.days === 1 ? "day" : "days"}.`, clips];
  return [`${fmtCount(totalViews)} views in ${view.days} days.`, clips];
}

export function heroLine(view: Pick<StatsView, "reach" | "days">): string {
  return heroClauses(view).join(" ");
}

/** Views per clip: every digit up to 9,999 ("1,010" says more than "1K"), short above. */
export function fmtPerClip(n: number): string {
  return Math.round(n) < 10_000 ? Math.round(n).toLocaleString("en") : fmtCount(n);
}

/** How many times cheaper our 1,000 views are than the ads price, rounded down; null without a cost. */
export function timesCheaper(ours: number, ads: number): string | null {
  if (!(ours > 0)) return null;
  const r = ads / ours;
  if (r >= 10) return `${Math.floor(r).toLocaleString("en")}x cheaper`;
  if (r >= 1.1) return `${trimZero((Math.floor(r * 10) / 10).toFixed(1))}x cheaper`;
  return r >= 1 ? "About the same" : "Ads are cheaper";
}

/** The running total as a filled shape in a `w` × `h` box (the hero's quiet line); empty strings without two days. */
export function totalShape(daily: readonly StatsDay[], w: number, h: number): { line: string; area: string } {
  const top = Math.max(0, ...daily.map((d) => d.cumulative));
  if (daily.length < 2 || !(top > 0)) return { line: "", area: "" };
  const line = linePath(daily.map((d, i) => ({ x: (i / (daily.length - 1)) * w, y: h - 2 - (d.cumulative / top) * (h - 8) })));
  return { line, area: `${line}L${w} ${h}L0 ${h}Z` };
}

/** The audience that does best, in one line, when one beats the average. */
export function audienceLine(groups: readonly { label: string; lift: number | null }[]): string | null {
  const best = groups[0];
  return best && liftTone(best.lift) === "up" ? `${best.label}: ${fmtLift(best.lift)} views per clip vs the average` : null;
}

/** "SE" → "Sweden". */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
