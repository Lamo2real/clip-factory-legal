// What each Clip Factory screen loads first, apart from the screens themselves (§73): small, so the app can start a
// screen's calls before that screen's code has arrived (app/warm.ts), and fetch the likely next screens' data ahead.
// The screens use these very functions with the same cache names, so a call started here is the one they show.
import { api } from "../api/index.ts";
import { friendlyMessage } from "../api/errors.ts";
import { dropEarly, shared, startEarly } from "../lib/hooks.ts";
import { clipPeriod, readChoice, readStored, type DashChoice } from "../lib/moneyDash.ts";
import type { Api, Clip, LastFive, MoneyView, FollowersView, Follow, Job, Learning, PeopleNumbers, Post, SetupOverview, StatsDays, StatsView, ViralList } from "../api/types.ts";

export interface HomeData {
  jobs: Job[];
  review: Clip[];
  /** Views gained in the last 48 hours (§70), or null when the numbers could not be loaded (the jobs and clips
   *  still show). */
  views: number | null;
  /** Posts that gained views in those 48 hours. */
  postsChecked: number;
  /** The 5 dots (§86): the last 5 posted clips. */
  lastFive: LastFive[];
}

/** How many jobs Home lists (its live list and its poll keep to the same number). */
export const HOME_JOBS = 6;
/** One page of the Jobs list. */
export const JOBS_PAGE = 20;

/** Home's lists: jobs and clips must load for Home to show. */
export function loadHomeLists(): Promise<Pick<HomeData, "jobs" | "review">> {
  return shared("home-lists", async () => {
    const [jobs, review] = await Promise.all([api().listJobs({ limit: HOME_JOBS }), reviewClips(null)]);
    return { jobs: jobs.jobs, review };
  });
}

/** The views card (§70): extra, so a failed numbers call only blanks the stat instead of hiding the lists. */
export function loadViews(): Promise<Pick<HomeData, "views" | "postsChecked" | "lastFive">> {
  return shared("home-views", async () => {
    const recent = await api()
      .recentViews()
      .catch(() => null);
    return {
      views: recent ? recent.views : null,
      postsChecked: recent ? recent.posts : 0,
      lastFive: recent?.lastFive ?? [],
    };
  });
}

/** Home's streamers row: a failed call shows no row (never an error card). */
export function loadFollows(): Promise<Follow[]> {
  return shared("follows", async () => {
    try {
      return (await api().listFollows()).follows;
    } catch {
      return [];
    }
  });
}

/** Home's followers tile (§43). */
export function loadFollowers(): Promise<FollowersView> {
  return shared("followers", () => api().getFollowers());
}

/** Home's hits tile (§77). */
export function loadViral(): Promise<ViralList> {
  return shared("viral", () => api().listViral());
}

/** The Jobs page's list. */
export function loadJobs(): ReturnType<Api["listJobs"]> {
  return shared(`jobs-${JOBS_PAGE}`, () => api().listJobs({ limit: JOBS_PAGE }));
}

/** The money view (§25.7): Home's money tile, the Money page's earn cards and goals. */
export function loadMoney(): Promise<MoneyView> {
  return shared("money", () => api().getMoney());
}

/** The Stats page's cache name (§117): its `useLoad` reads it with the period as the key ("28"). */
export const STATS_CACHE = "stats";
/** The period the Stats page opens with, in days. */
export const STATS_DAYS: StatsDays = 28;

/** The Stats page's numbers for one period (7, 28 or 90 days). */
export function loadStats(days: StatsDays = STATS_DAYS): Promise<StatsView> {
  return shared(`${STATS_CACHE}-${days}`, () => api().getStats(days));
}

/** The "Your users" page's numbers (§126). */
export const PEOPLE_CACHE = "people-numbers";
export function loadPeopleNumbers(): Promise<PeopleNumbers> {
  return shared(PEOPLE_CACHE, () => api().getPeopleNumbers());
}

/** The names the Money page's own first loads take their early calls by (`takeEarly`). */
export const moneyEarly = {
  summary: (c: Pick<DashChoice, "apps" | "period">) => `money-summary:${c.apps.join(",")}|${c.period}`,
  clips: (c: Pick<DashChoice, "apps" | "period" | "sort">) => `money-clips:${c.apps.join(",")}|${clipPeriod(c.period)}|${c.sort}`,
  everywhere: "money-everywhere",
};

/** PAGE in MoneyClipList: the clip list's first page. */
export const MONEY_CLIPS_PAGE = 20;

/**
 * The Money page's own first calls (its summary for the filter it opens with, All your money, the clip list), started
 * before the page's code is here (§73). `search`: the address's query, which the page reads its filter from.
 */
export function startMoneyPage(search: string): Promise<unknown> {
  const c = readChoice(search, readStored());
  const period = clipPeriod(c.period);
  return Promise.allSettled([
    startEarly(moneyEarly.summary(c), () => api().getMoneySummary(c.apps, c.period)),
    startEarly(moneyEarly.everywhere, () => api().getMoneyEverywhere()),
    startEarly(moneyEarly.clips(c), () => api().getMoneyClips({ platforms: c.apps, period, sort: c.sort, limit: MONEY_CLIPS_PAGE })),
  ]);
}

/** The name a Review card's first campaign read takes its early call by. */
export const campaignEarly = (campaignId: string) => `cr-campaign:${campaignId}`;

/**
 * Each campaign clip's card on Review waits for its campaign before it offers Upload to (§38.5): those reads start as
 * soon as the clip list is here (§73), once per campaign, and each card's first read takes its campaign's.
 */
export function startCampaignCards(clips: Clip[]): void {
  for (const id of new Set(clips.flatMap((c) => (c.campaignId ? [c.campaignId] : []))).values()) {
    const name = campaignEarly(id);
    // The cards that draw with the list take it while it is on its way; once it has landed it is gone, so a card that
    // mounts later (Undo, a new clip, coming back) reads the campaign anew.
    const gone = () => void setTimeout(() => dropEarly(name), 0);
    startEarly(name, () => api().crCampaign(id)).then(gone, gone);
  }
}

/** The setup overview (Settings, the setup list and Review's platform choices). */
export function loadSetup(): Promise<SetupOverview> {
  return shared("setup", () => api().getSetup());
}

export interface LibraryData {
  clips: Clip[];
  posts: Post[];
  learnings: Learning[];
  /** The posts or the insights did not load: the numbers part says so, with its own Try again. The clips still show. */
  numbersError: string | null;
  /** False when the post list did not load: a card then never guesses that a clip's posting did not start. */
  postsKnown: boolean;
}

/** The Library lists clips the owner kept: on their way out, out, or stuck on the way. */
export const inLibrary = (c: Clip) => c.status === "confirmed" || c.status === "publishing" || c.status === "posted" || c.status === "failed";

/**
 * The clips, their posts and the insights. Only the clips are needed to show the Library: a failed post list or
 * insights call leaves the cards on screen and is said in the numbers part (numbersError).
 */
export function loadLibrary(): Promise<LibraryData> {
  return shared("library", libraryNow);
}

async function libraryNow(): Promise<LibraryData> {
  const [all, posts, insights] = await Promise.allSettled([api().listClips({ status: "all" }), api().listPosts(), api().insights()]);
  if (all.status === "rejected") throw all.reason;
  const failed = [posts, insights].find((r) => r.status === "rejected");
  const learned = insights.status === "fulfilled" ? insights.value : null;
  // Insights carry the freshest metrics; prefer them over the plain post list.
  const withMetrics = new Map((learned?.posts ?? []).map((p) => [p.postId, p]));
  return {
    clips: all.value.filter(inLibrary),
    posts: posts.status === "fulfilled" ? posts.value.map((p) => withMetrics.get(p.postId) ?? p) : [],
    learnings: learned?.learnings ?? [],
    numbersError: failed ? friendlyMessage(failed.reason) : null,
    postsKnown: posts.status === "fulfilled",
  };
}

/**
 * Review's clips: one job's (with the campaign copies made of them, §39.3: a copy is a clip of a new job, so the jobs
 * named in the `remakes` of every clip of the job are read too, at most 10: a copy stays here after its original was
 * thrown away), or every job's.
 */
export async function reviewClips(jobId: string | null): Promise<Clip[]> {
  if (!jobId) return shared("review-clips", () => api().listClips({ status: "review" }));
  const all = await api().listClips({ status: "all", jobId });
  const clips = all.filter((c) => c.status === "review");
  const jobs = [...new Set(all.flatMap((c) => Object.values(c.remakes ?? {}).map((r) => r.jobId)))].filter((j) => j !== jobId).slice(0, 10);
  if (!jobs.length) return clips;
  const copies = (
    await Promise.all(
      jobs.map((j) =>
        api()
          .listClips({ status: "review", jobId: j })
          .catch(() => [] as Clip[]),
      ),
    )
  ).flat();
  const have = new Set(clips.map((c) => c.clipId));
  return [...clips, ...copies.filter((c) => c.remakeOf?.jobId === jobId && !have.has(c.clipId))];
}
