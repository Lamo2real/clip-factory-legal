// The maths behind the clip page's numbers over time (docs/CONTRACTS.md §91): the best hour in the owner's own clock,
// the week bars, and the compare-two-clips rows. Pure, for the tests.
import type { BestTime, ClipPerformance, NumbersView, Platform, WeekTotal } from "../../api/types.ts";

export const WEEKS_SHOWN = 8;

/** "6 pm" (or "18:00", the owner's own clock style) for a UTC hour, in the owner's time zone. */
export function localHour(hourUtc: number, now = new Date(), locale?: string): string {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  return at.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: at.getMinutes() ? "2-digit" : undefined,
  });
}

/** The API's lead of the best hour over the usual (null or missing: no real lead to show). */
export function lift(b: BestTime): number | null {
  return typeof b.lift === "number" && b.lift >= 1.1 ? b.lift : null;
}

export interface BestRow {
  platform: Platform;
  hour: string | null;
  lift: number | null;
  needed: number;
}

/** Only the apps that have posts with numbers; the ones with an answer first, in the API's app order. */
export function bestRows(view: NumbersView | null, now = new Date(), locale?: string): BestRow[] {
  if (!view) return [];
  const rows = view.bestTimes
    .filter((b) => b.measured > 0)
    .map((b) => ({
      platform: b.platform,
      hour: typeof b.hourUtc === "number" ? localHour(b.hourUtc, now, locale) : null,
      lift: lift(b),
      needed: b.needed ?? 0,
    }));
  return [...rows.filter((r) => r.hour), ...rows.filter((r) => !r.hour)];
}

export interface WeekBar {
  week: string;
  label: string;
  views: number;
  posts: number;
  /** 0 to 1 of the tallest week shown. */
  share: number;
  current: boolean;
}

/** The newest weeks (oldest on the left), each as a share of the tallest. */
export function weekBars(weeks: WeekTotal[] | undefined, now = Date.now(), locale?: string): WeekBar[] {
  const shown = (weeks ?? []).slice(0, WEEKS_SHOWN).reverse();
  // The bar heights: each week's count against the tallest one shown (counts only, never money).
  const heights = shown.map((w) => w.views);
  const top = Math.max(0, ...heights);
  return shown.map((w, i) => ({
    week: w.week,
    label: new Date(w.from).toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
    views: w.views,
    posts: w.posts,
    share: top > 0 ? heights[i]! / top : 0,
    current: Date.parse(w.from) <= now && now < Date.parse(w.to),
  }));
}

export type CompareKey = "views" | "likes" | "comments" | "shares";
export const COMPARE_ROWS: { key: CompareKey; label: string }[] = [
  { key: "views", label: "Views" },
  { key: "likes", label: "Likes" },
  { key: "comments", label: "Comments" },
  { key: "shares", label: "Shares" },
];

export interface CompareRow {
  key: CompareKey;
  label: string;
  a: number;
  b: number;
  /** Which side has more; "same" on a tie. */
  more: "a" | "b" | "same";
}

export function compareRows(a: ClipPerformance, b: ClipPerformance): CompareRow[] {
  return COMPARE_ROWS.map(({ key, label }) => {
    const x = a.totals[key] ?? 0;
    const y = b.totals[key] ?? 0;
    return { key, label, a: x, b: y, more: x > y ? "a" : y > x ? "b" : "same" };
  });
}
