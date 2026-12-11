import { useEffect, useRef, type AnimationEvent } from "react";
import { api } from "../../api/index.ts";
import { Cover } from "../../components/Cover.tsx";
import { MEDIA_FRESH_MS } from "../../lib/media.ts";
import type { Clip, Job, Platform } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { DrawIcon } from "../../components/Icon.tsx";
import { Roll } from "../../components/Roll.tsx";
import { useFitLine } from "../../lib/fitLine.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { A, Button, ErrorPanel, LinkButton, Progress, Skeleton, Swash } from "../../components/ui.tsx";
import { count, MOMENT_LABEL, plural, timecode } from "../../lib/format.ts";
import { useLoad } from "../../lib/hooks.ts";
import { useDeletedJobs } from "../../lib/jobDeletes.ts";
import { useLiveEvents, useLivePoll } from "../../lib/live.ts";
import { applyClipEvent, applyJobEvent, withMedia } from "../../lib/liveCache.ts";
import { GetAppBanner } from "../../components/GetApp.tsx";
import { NewJobForm } from "./NewJobForm.tsx";
import { FollowersTile } from "./FollowersTile.tsx";
import { MoneyTile } from "./MoneyTile.tsx";
import { StreamersRow } from "./StreamersRow.tsx";
import { CampaignsRow } from "./CampaignsRow.tsx";
import { LiveLine } from "../jobs/LiveLine.tsx";
import { jobPercent, jobProgress } from "../../lib/jobProgress.ts";
import { lift, liftAt, useArrival } from "../../lib/arrival.ts";

const NO_SKIPS: readonly Platform[] = [];

/** The most review clips Home sends to its row; the row draws as many as fit across (screens.css, `.home-row__cards`). */
export const TEASERS_MAX = 6;

export interface HomeData {
  jobs: Job[];
  review: Clip[];
  /** Views gained in the last 48 hours (§70), or null when the numbers could not be loaded (the jobs and clips
   *  still show). */
  views: number | null;
  /** Posts that gained views in those 48 hours. */
  postsChecked: number;
}

/** Home's lists: jobs and clips must load for Home to show. */
export async function loadHomeLists(): Promise<Pick<HomeData, "jobs" | "review">> {
  const [jobs, review] = await Promise.all([api().listJobs({ limit: 6 }), api().listClips({ status: "review" })]);
  return { jobs: jobs.jobs, review };
}

/** The views card (§70): extra, so a failed numbers call only blanks the stat instead of hiding the lists. */
export async function loadViews(): Promise<Pick<HomeData, "views" | "postsChecked">> {
  const recent = await api()
    .recentViews()
    .catch(() => null);
  return { views: recent ? recent.views : null, postsChecked: recent ? recent.posts : 0 };
}

/**
 * Everything Home shows. Home itself loads the lists and the views card apart (§72), so the slower numbers never hold
 * back the jobs and covers.
 */
export async function loadHome(): Promise<HomeData> {
  const [lists, numbers] = await Promise.all([loadHomeLists(), loadViews()]);
  return { ...lists, ...numbers };
}

export function Home() {
  const loadedAt = useRef(0);
  const lists = useLoad(
    () =>
      loadHomeLists().then((d) => {
        loadedAt.current = Date.now();
        return d;
      }),
    "",
    "home",
  );
  const { error, setData, reload } = lists;
  // The views card loads on its own (§72): the lists draw as soon as they are in.
  const numbers = useLoad(loadViews, "", "home-views");
  const data: HomeData | null = lists.data
    ? { ...lists.data, views: numbers.data?.views ?? null, postsChecked: numbers.data?.postsChecked ?? 0 }
    : null;
  // Back to the app after a long while: the cover links (an hour) have expired, so load Home again (§71).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && loadedAt.current && Date.now() - loadedAt.current > MEDIA_FRESH_MS) void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);
  // The skipped places (Settings.setupSkipped): the money and followers tiles never remind him of them (rule S).
  const skipped = useSessionIfAny()?.me?.settings.setupSkipped ?? NO_SKIPS;
  // Nothing loaded and the last try failed: say so and offer Try again, instead of skeletons forever (§12.4).
  const failed = !data && error ? error : null;
  // Deleted jobs (and their Review clips, when those go too) leave at once; Undo brings them back (§34.5).
  const gone = useDeletedJobs();
  const view = data
    ? { ...data, jobs: data.jobs.filter((j) => !gone.jobs.has(j.jobId)), review: data.review.filter((c) => !gone.reviewJobs.has(c.jobId)) }
    : data;
  const working = view?.jobs.filter((j) => j.status === "running" || j.status === "queued") ?? [];
  // Nothing to fan beside Working now once Home knows (no cover yet, or it could not load): the hero is one column.
  const bare = failed !== null || (!!view && !view.review.some((c) => c.coverUrl));
  const inReview = (c: Clip) => c.status === "review";
  // The covers lift in one after another the first time they show (not on a live update).
  const arriving = useArrival(!!view);
  useLiveEvents(
    (e) => {
      if (e.type === "job") setData((d) => (d ? { ...d, jobs: applyJobEvent(d.jobs, e, 6) } : d));
      else if (e.type === "clip") {
        const missing = data ? applyClipEvent(data.review, e, inReview).needMedia : [];
        setData((d) => (d ? { ...d, review: applyClipEvent(d.review, e, inReview).clips } : d));
        for (const clipId of missing)
          void api()
            .getClip(clipId)
            .then((fresh) => setData((d) => (d ? { ...d, review: withMedia(d.review, fresh) } : d)))
            .catch(() => undefined);
      } else if (e.type === "post") void numbers.reload(); // New numbers: the views total is worked out again.
    },
    () => {
      void reload();
      void numbers.reload();
    },
  );
  useLivePoll(
    async () => {
      const jobs = await api().listJobs({ limit: 6 });
      setData((d) => (d ? { ...d, jobs: jobs.jobs } : d));
    },
    working.length > 0,
  );

  return (
    <div className="home">
      <GetAppBanner />
      <section className={`hero glass glass--green glass--refract${bare ? " hero--bare" : ""}`} aria-labelledby="hero-title">
        <div className="hero__main">
          <h1 className="hero__title" id="hero-title">
            Clips worth <Swash>posting</Swash>.
          </h1>
          <p className="hero__lede">Paste a link. Clip Factory makes short clips. You pick the best ones.</p>
          <NewJobForm />
        </div>
        <div className="hero__side">
          <WorkingCard jobs={view?.jobs ?? null} failed={failed !== null} onRetry={() => void reload()} />
          <CoverStack clips={failed ? [] : view ? view.review : null} />
        </div>
      </section>

      <section className="home-row home-row--review" aria-labelledby="ready-title">
        <div className="home-row__intro">
          <h2 className="display-2" id="ready-title">
            Ready for <em>review</em>.
          </h2>
          <p className="muted">
            {failed
              ? "Could not check for new clips."
              : view
              ? view.review.length
                ? `${plural(view.review.length, "clip")} waiting for you.`
                : "Nothing yet. Paste a link above."
              : "Checking for new clips…"}
          </p>
          <LinkButton href="/review" size="sm" icon="review" iconAfter="chevronRight">
            Go to Review
          </LinkButton>
        </div>
        <div className="home-row__cards">
          {failed ? (
            <div className="home-row__error">
              <ErrorPanel message={failed} onRetry={() => void reload()} />
            </div>
          ) : view ? (
            // Six at most: the row shows as many as its width holds (2 on a phone, up to 6 on a big screen).
            view.review.slice(0, TEASERS_MAX).map((c, i) => <ClipTeaser key={c.clipId} clip={c} arriving={arriving} i={i} />)
          ) : (
            Array.from({ length: TEASERS_MAX }, (_, i) => <Skeleton key={i} className="teaser-skel" />)
          )}
          {view && view.review.length === 0 ? (
            <div className={`teaser teaser--empty glass${lift(arriving)}`}>
              <DrawIcon name="review" size={28} delay={120} />
              <p>All done here.</p>
            </div>
          ) : null}
        </div>
        <Stat
          views={numbers.data?.views ?? null}
          posts={numbers.data?.postsChecked ?? 0}
          unavailable={numbers.data !== null && numbers.data.views === null}
          waiting={numbers.data === null}
        />
      </section>
      <MoneyTile skipped={skipped} />
      <FollowersTile skipped={skipped} />
      <StreamersRow />
      <CampaignsRow />
    </div>
  );
}

function WorkingCard({ jobs, failed, onRetry }: { jobs: Job[] | null; failed: boolean; onRetry: () => void }) {
  const working = jobs?.filter((j) => j.status === "running" || j.status === "queued") ?? [];
  const latest = jobs?.find((j) => j.status === "ready");
  return (
    <aside className="working glass" aria-labelledby="working-title">
      <div className="working__head">
        <h2 className="working__title" id="working-title">
          Working now
        </h2>
        <A href="/jobs" className="text-link">
          All jobs
        </A>
      </div>
      {jobs === null && failed ? (
        <div className="working__failed">
          <p className="working__idle">Could not check what is being made.</p>
          <Button size="sm" icon="retry" act="retry" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : jobs === null ? (
        <>
          <Skeleton className="line-skel" />
          <Skeleton className="line-skel" />
        </>
      ) : working.length ? (
        <ul className="working__list" aria-live="polite">
          {working.slice(0, 3).map((j) => {
            const step = j.steps.find((s) => s.status === "running");
            return (
              <li key={j.jobId}>
                <A href={`/jobs/${j.jobId}`} className="working__job">
                  <span className="working__mark">
                    <PlatformMark platform={j.source.platform} size={18} />
                  </span>
                  <span className="working__text">
                    <span className="working__name clamp-1">{j.source.title ?? j.source.url ?? "Video"}</span>
                    <LiveLine
                      job={j}
                      compact
                      className="working__step"
                      fallback={
                        <span className="working__step clamp-1">
                          {j.status === "queued" ? "Waiting to start" : (step?.message ?? step?.label ?? "Working")}
                        </span>
                      }
                    />
                  </span>
                  <span className="working__pct">{jobPercent(j)}%</span>
                </A>
                <Progress value={jobProgress(j)} label={`${j.source.title ?? "Job"} progress`} />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="working__idle">
          Nothing is being made right now.
          {latest ? (
            <>
              {" "}
              Last one: <A href={`/jobs/${latest.jobId}`}>{latest.source.title ?? "your last job"}</A>, {plural(latest.clipCount, "clip")}.
            </>
          ) : null}
        </p>
      )}
    </aside>
  );
}

/**
 * Once a cover is dealt, its entrance animation is dropped (`data-dealt`, screens.css). Chromium (the Windows app's
 * WebView2) keeps even a finished animation of transform on the element, and while it is there the hover's fan-out
 * runs on the page's main thread instead of the compositor, so it stuttered whenever the page was busy.
 */
function dealt(e: AnimationEvent<HTMLSpanElement>) {
  // The move is the deal's longer half (deal-fade ends with it): once it ends, the cover is dealt.
  if (e.animationName === "deal-move") e.currentTarget.dataset.dealt = "";
}

/** The newest covers, fanned like prints on a table: proof of what the agent makes. Decorative. */
function CoverStack({ clips }: { clips: Clip[] | null }) {
  // While Home loads (null), three blurred stand-ins are dealt; each real cover fades in sharp over its own (§71).
  // Keyed by place, not clip: when the real covers arrive the dealt cards stay and only their pictures fade in.
  const covers: { clipId?: string; src?: string }[] = clips
    ? clips
        .filter((c) => c.coverUrl)
        .slice(0, 3)
        .map((c) => ({ clipId: c.clipId, src: c.coverUrl }))
    : [{}, {}, {}];
  if (covers.length === 0) return null;
  return (
    <div className="cover-stack" aria-hidden="true">
      {covers.map((c, i) => (
        <span key={i} className="cover-stack__item" style={{ ["--n" as string]: i - (covers.length - 1) / 2 }} onAnimationEnd={dealt}>
          <Cover clipId={c.clipId} src={c.src} lazy={false} seed={i * 120} />
        </span>
      ))}
    </div>
  );
}

function ClipTeaser({ clip, arriving = false, i = 0 }: { clip: Clip; arriving?: boolean; i?: number }) {
  return (
    <A href={`/review#clip-${clip.clipId}`} className={`teaser glass${lift(arriving, i)}`} style={liftAt(i)}>
      <span className="teaser__media">
        <Cover clipId={clip.clipId} src={clip.coverUrl} />
        <span className="teaser__tag">{MOMENT_LABEL[clip.momentType]}</span>
      </span>
      <span className="teaser__body">
        <span className="teaser__hook clamp-2">{clip.hook}</span>
        <span className="teaser__meta">
          <span>{timecode(clip.durationSec)}</span>
          <span className="teaser__score" aria-label={`Score ${clip.score} out of 10`}>
            {clip.score}/10
          </span>
        </span>
      </span>
    </A>
  );
}

function Stat({ views, posts, unavailable, waiting }: { views: number | null; posts: number; unavailable: boolean; waiting: boolean }) {
  const fit = useFitLine<HTMLSpanElement>();
  return (
    <div className="stat glass">
      <span className="stat__value" ref={fit}>
        <Roll n={views} text={views === null ? "–" : count(views)} />
      </span>
      <span className="stat__dots" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} />
        ))}
      </span>
      <span className="stat__label">views in the last 48 hours</span>
      <span className="stat__sub">
        {waiting ? (
          <Skeleton className="line-skel" />
        ) : unavailable
          ? "Could not get the numbers right now. Check back later."
          : posts
            ? `across ${plural(posts, "post")}`
            : "No new views yet"}
      </span>
    </div>
  );
}
