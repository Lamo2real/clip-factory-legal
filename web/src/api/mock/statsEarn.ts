// The mock's copy of the server's "If you were monetized" sums (api ifmonetized.py, §122). A hypothetical for the
// Statistics page only, never money a platform reported. Only bundled into mock builds.
import type { Platform, StatsIfMonetized, StatsIfRange, StatsIfRow } from "../types.ts";

const AS_OF = "2026-12-24";
const ORDER: Platform[] = ["youtube", "tiktok", "instagram", "facebook", "x"];

interface Rate {
  program: string;
  /** USD per 1,000 views: low, usual, high. */
  usd: [number, number, number];
  minClipSeconds: number | null;
  note: StatsIfRow["note"];
  sources: string[];
}

const RATES: Record<Platform, Rate> = {
  youtube: {
    program: "YouTube Partner Program",
    usd: [0.01, 0.05, 0.1],
    minClipSeconds: null,
    note: null,
    sources: ["https://support.google.com/youtube/answer/12504220", "https://air.io/en/air-data-findings/youtube-shorts-rpm-vs-long-form-how-much-do-shorts-earn-in-2026"],
  },
  tiktok: {
    program: "Creator Rewards",
    usd: [0.15, 0.34, 0.85],
    minClipSeconds: 60,
    note: "not_in_country",
    sources: ["https://www.tiktok.com/legal/page/global/tiktok-creator-rewards-program-eea/en", "https://www.vidpal.ai/blog/tiktok-creator-rewards-rpm-how-much-per-1000-views-2026"],
  },
  instagram: {
    program: "Reels bonus",
    usd: [0.01, 0.03, 0.15],
    minClipSeconds: null,
    note: "invite_only",
    sources: ["https://creators.instagram.com/bonuses", "https://abondy.app/guides/instagram-monetization-countries"],
  },
  facebook: {
    program: "Content Monetization",
    usd: [0.01, 0.05, 0.3],
    minClipSeconds: 10,
    note: "invite_only",
    sources: ["https://creators.facebook.com/blog/new-tips-to-help-you-earn-on-facebook-content-monetization/", "https://insighthive.app/blog/how-much-do-facebook-reels-pay/"],
  },
  x: {
    program: "Original Content Rewards",
    usd: [0.003, 0.01, 0.1],
    minClipSeconds: null,
    note: null,
    sources: ["https://help.x.com/en/using-x/original-content-rewards", "https://climbx.so/blog/x-original-content-rewards-3m-impressions"],
  },
};

const money = (views: number, usd: number) => Math.round((views / 1000) * usd * 1e6) / 1e6;

function row(platform: Platform, views: number): StatsIfRow {
  const r = RATES[platform];
  // The pretend clips are all under a minute, so TikTok would count none of them.
  const paidViews = (r.minClipSeconds ?? 0) >= 60 ? 0 : views;
  const tooShortViews = views - paidViews;
  const [low, typical, high] = r.usd.map((usd) => money(paidViews, usd)) as [number, number, number];
  return {
    platform,
    views,
    paidViews,
    low,
    typical,
    high,
    ratePer1000: r.usd[1],
    minClipSeconds: r.minClipSeconds,
    tooShortViews,
    ifLongerUsd: tooShortViews > 0 ? money(tooShortViews, r.usd[1]) : null,
    program: r.program,
    note: r.note,
    sources: [...r.sources],
  };
}

const rows = (by: Partial<Record<Platform, number>>) => ORDER.filter((p) => (by[p] ?? 0) > 0).map((p) => row(p, by[p]!));

function total(list: readonly StatsIfRow[]): StatsIfRange {
  const add = (k: keyof StatsIfRange) => Math.round(list.reduce((a, r) => a + r[k], 0) * 1e6) / 1e6;
  return { low: add("low"), typical: add("typical"), high: add("high") };
}

/** `gained`: the window's views per platform. `lifetime`: every stored post's views, or null when not known. */
export function ifMonetized(gained: Partial<Record<Platform, number>>, lifetime: Partial<Record<Platform, number>> | null): StatsIfMonetized {
  const list = rows(gained);
  return { asOf: AS_OF, currency: "USD", total: total(list), allTime: lifetime ? total(rows(lifetime)) : null, rows: list };
}
