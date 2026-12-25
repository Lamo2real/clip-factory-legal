import "../../styles/vm-home-jobs.css";
import { calmNow } from "../../lib/drawIn.tsx";
import { useEffect, useLayoutEffect, useRef, useState, type AnimationEvent } from "react";
import { api } from "../../api/index.ts";
import { Cover } from "../../components/Cover.tsx";
import { MEDIA_FRESH_MS } from "../../lib/media.ts";
import type { Clip, Job, LastFive, Platform } from "../../api/types.ts";
import { LastFiveDots } from "../../components/LastFiveDots.tsx";
import { useSessionIfAny } from "../../app/session.tsx";
import { DrawIcon } from "../../components/Icon.tsx";
import { Roll } from "../../components/Roll.tsx";
import { useFitLine } from "../../lib/fitLine.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { A, Button, ErrorPanel, LinkButton, Progress, Skeleton } from "../../components/ui.tsx";
import { CountStat, IconTile, StepDots, stepPair, Tag } from "../../components/reel/index.ts";
import { SetupSlot } from "../../components/SetupTodo.tsx";
import { count, MOMENT_LABEL, plural, timecode } from "../../lib/format.ts";
import { useLoad } from "../../lib/hooks.ts";
import { useThrottled } from "../../lib/throttle.ts";
import { useDeletedJobs } from "../../lib/jobDeletes.ts";
import { useLiveEvents, useLivePoll } from "../../lib/live.ts";
import { applyClipEvent, applyJobEvent, withMedia } from "../../lib/liveCache.ts";
import { GetAppBanner } from "../../components/GetApp.tsx";
import { JobsLeft } from "./JobsLeft.tsx";
import { NewJobForm } from "./NewJobForm.tsx";
import { FollowersTile } from "./FollowersTile.tsx";
import { MoneyTile } from "./MoneyTile.tsx";
import { HitsTile } from "./HitsTile.tsx";
import { StreamersRow } from "./StreamersRow.tsx";
import { CampaignsRow } from "./CampaignsRow.tsx";
import { LiveLine } from "../jobs/LiveLine.tsx";
import { jobPercent, jobProgress } from "../../lib/jobProgress.ts";
import { lift, liftAt, useArrival } from "../../lib/arrival.ts";
import { DoneTick } from "../../components/DoneTick.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { useLeave } from "../../lib/leave.ts";
import { useListRise } from "../../lib/listRise.ts";
import { useLiveArrival } from "../../lib/liveArrival.ts";
import { cropMarks } from "../../lib/pixel.ts";

const NO_SKIPS: readonly Platform[] = [];
/** The views card is worked out again at most this often while new numbers stream in (§78). */
export const VIEWS_EVERY_MS = 30_000;

/** The most review clips Home sends to its row; the row draws as many as fit across (screens.css, `.home-row__cards`). */
export const TEASERS_MAX = 6;

export type { HomeData } from "../loaders.ts";
export { loadHomeLists, loadViews } from "../loaders.ts";
import { loadHomeLists, loadViews, type HomeData } from "../loaders.ts";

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
  // New numbers come in bursts while the stats refresh (each post read is a live "post" event): the views card is
  // worked out again at most every 30 seconds, and once more after the last of a burst (§78).
  const reloadViews = useThrottled(() => void numbers.reload(), VIEWS_EVERY_MS);
  const data: HomeData | null = lists.data
    ? {
        ...lists.data,
        views: numbers.data?.views ?? null,
        postsChecked: numbers.data?.postsChecked ?? 0,
        lastFive: numbers.data?.lastFive ?? [],
      }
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
  // A clip that lands while he watches lifts in on its own, framed once by the pixel crop marks (§79).
  const teaserIds = view ? view.review.slice(0, TEASERS_MAX).map((c) => c.clipId) : [];
  const arrived = useLiveArrival(teaserIds, !!view);
  const cards = useRef<HTMLDivElement>(null);
  const shownTeasers = teaserIds.join(",");
  const lastTeasers = useRef<string | null>(null);
  useEffect(() => {
    const was = lastTeasers.current;
    lastTeasers.current = shownTeasers;
    if (was === null || !shownTeasers) return;
    const before = new Set(was.split(","));
    const newest = shownTeasers.split(",").find((id) => !before.has(id));
    if (newest) void cropMarks(cards.current?.querySelector(`[data-clip="${newest}"]`) ?? null, "arrive");
  }, [shownTeasers]);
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
      } else if (e.type === "post") reloadViews(); // New numbers: the views total is worked out again.
    },
    () => {
      void reload();
      reloadViews();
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
      {/* The lead pane (§100.4). Phones, in this order: the title and the form (Make clips, the one accent), the setup
          slate, the next clip, Working now. Wider: the form beside the next clip, then Working now beside the slate. */}
      <section className={`hero glass glass--lead${bare ? " hero--bare" : ""}`} aria-labelledby="hero-title">
        <div className="hero__main">
          <h1 className="hero__title" id="hero-title">
            Clips worth posting
          </h1>
          <p className="hero__lede">Paste a link. You pick the best clips.</p>
          <LiveStrip jobs={working} />
          <JobsLeft />
          <NewJobForm />
        </div>
        <SetupSlot />
        <div className="hero__side">
          <NextClip clips={failed ? [] : view ? view.review : null} />
        </div>
        <WorkingCard jobs={view?.jobs ?? null} failed={failed !== null} onRetry={() => void reload()} />
      </section>

      <section className="home-row home-row--review" aria-labelledby="ready-title">
        <div className="home-row__intro">
          <h2 className="display-2" id="ready-title">
            Ready for review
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
        <div className="home-row__cards" ref={cards}>
          {failed ? (
            <div className="home-row__error">
              <ErrorPanel message={failed} onRetry={() => void reload()} />
            </div>
          ) : view ? (
            // Six at most: the row shows as many as its width holds (2 on a phone, up to 6 on a big screen).
            view.review.slice(0, TEASERS_MAX).map((c, i) => <ClipTeaser key={c.clipId} clip={c} arriving={arriving} fresh={arrived(c.clipId)} i={i} />)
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
          dots={numbers.data?.lastFive ?? []}
          unavailable={numbers.data !== null && numbers.data.views === null}
          waiting={numbers.data === null}
        />
      </section>
      <HitsTile />
      <MoneyTile skipped={skipped} />
      <FollowersTile skipped={skipped} />
      <StreamersRow />
      <CampaignsRow />
    </div>
  );
}

/** How long a finished job stays in Working now with its full bar and drawn tick before it is set down (§79 H3). */
export const WORKING_DONE_MS = 900;

/**
 * The jobs that just finished while Home was open: kept on screen a moment as "done" (a full leaf bar and the drawn
 * tick), then set down. A job already ready when Home first loads never shows here.
 */
function useFinishing(jobs: Job[] | null): ReadonlySet<string> {
  const was = useRef<ReadonlySet<string> | null>(null);
  const [finishing, setFinishing] = useState<ReadonlySet<string>>(() => new Set());
  const ids = jobs?.filter((j) => j.status === "running" || j.status === "queued").map((j) => j.jobId) ?? null;
  const key = ids?.join(",") ?? null;
  const readyKey = jobs?.filter((j) => j.status === "ready").map((j) => j.jobId).join(",") ?? "";
  useEffect(() => {
    if (key === null) return;
    const now = new Set(key ? key.split(",") : []);
    const ready = new Set(readyKey ? readyKey.split(",") : []);
    const before = was.current;
    was.current = now;
    if (!before) return;
    const done = [...before].filter((id) => !now.has(id) && ready.has(id));
    if (done.length) setFinishing((f) => new Set([...f, ...done]));
  }, [key, readyKey]);
  return finishing;
}

/**
 * Where a job is in its pipeline, for the slate's row (§100.4): one dot per step it has, the running step lit. Waiting
 * to start is step 0 (no dot lit, "00/08"); done is past the last. Null when the job lists no steps.
 */
export function slateOf(j: Pick<Job, "status" | "steps">): { total: number; step: number; name?: string } | null {
  const steps = j.steps ?? [];
  if (steps.length === 0) return null;
  const total = Math.min(11, steps.length);
  if (j.status === "ready") return { total, step: total + 1 };
  if (j.status === "queued") return { total, step: 0, name: "Waiting to start" };
  const at = steps.findIndex((s) => s.status === "running");
  const step = at >= 0 ? at + 1 : steps.filter((s) => s.status === "done" || s.status === "skipped").length + 1;
  return { total, step: Math.min(step, total), name: steps[Math.min(step, total) - 1]?.label };
}

/**
 * The jobs that come in while Working now is on screen (a live one, after the list first showed): each rises in once
 * (§100.2 BuildIn's arrival). The jobs that were there when the list first showed stay still (page changes stay still).
 */
function useArrived(ids: string[] | null): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  const key = ids?.join(",") ?? null;
  useEffect(() => {
    if (key === null) return;
    const now = key ? key.split(",") : [];
    if (!seen.current) {
      seen.current = new Set(now);
      return;
    }
    const fresh = now.filter((id) => !seen.current!.has(id));
    for (const id of fresh) seen.current.add(id);
    if (fresh.length && !calmNow()) setArrived((a) => new Set([...a, ...fresh]));
  }, [key]);
  return arrived;
}

function WorkingCard({ jobs, failed, onRetry }: { jobs: Job[] | null; failed: boolean; onRetry: () => void }) {
  const finishing = useFinishing(jobs);
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const { leave, leavingClass } = useLeave<string>();
  const shown =
    jobs?.filter((j) => j.status === "running" || j.status === "queued" || (finishing.has(j.jobId) && !gone.has(j.jobId) && j.status === "ready")) ?? [];
  const working = shown.slice(0, 3);
  const arrived = useArrived(jobs === null ? null : working.map((j) => j.jobId));
  const latest = jobs?.find((j) => j.status === "ready");
  const list = useRef<HTMLUListElement>(null);
  const rowsKey = working.map((j) => j.jobId).join(",");
  // The rows under a job that was set down slide up into its place (transform only).
  useListRise(list, rowsKey);
  // Each job that finishes here: one small pixel win at its row (once, only while he is looking), then it is set down.
  const doneKey = working.filter((j) => j.status === "ready").map((j) => j.jobId).join(",");
  const played = useRef(new Set<string>());
  useEffect(() => {
    if (!doneKey) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const id of doneKey.split(",")) {
      if (played.current.has(id)) continue;
      played.current.add(id);
      const row = list.current?.querySelector(`[data-rise="${id}"]`) ?? null;
      if (document.visibilityState === "visible") celebrate(row, { size: "small", tap: false, once: `job-done-${id}` });
      timers.push(setTimeout(() => leave(id, "yes", () => setGone((g) => new Set([...g, id]))), WORKING_DONE_MS));
    }
    return () => timers.forEach(clearTimeout);
  }, [doneKey, leave]);
  return (
    <aside className="working glass" aria-labelledby="working-title">
      <div className="working__head">
        <h2 className="working__title" id="working-title">
          Working now
        </h2>
        {working.length ? <span className="working__count cap-num">{plural(working.length, "job")}</span> : null}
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
        <ul className="working__list" aria-live="polite" ref={list}>
          {working.map((j) => {
            const step = j.steps.find((s) => s.status === "running");
            const done = j.status === "ready";
            const pct = jobPercent(j);
            const slate = slateOf(j);
            return (
              <li
                key={j.jobId}
                data-rise={j.jobId}
                className={`${done ? "is-done" : ""}${leavingClass(j.jobId)}${arrived.has(j.jobId) ? " build-in__item" : ""}`}
                data-arrive={arrived.has(j.jobId) ? "" : undefined}
              >
                <A href={`/jobs/${j.jobId}`} className="working__job" data-press="">
                  <IconTile size={40} className="working__mark">
                    <PlatformMark platform={j.source.platform} size={20} />
                  </IconTile>
                  <span className="working__text">
                    <span className="working__name clamp-1">{j.source.title ?? j.source.url ?? "Video"}</span>
                    {slate ? (
                      // The slate's row form (§100.4): a dot per step of the pipeline and the step pair, "03/08".
                      <span className="working__slate">
                        <StepDots total={slate.total} step={slate.step} name={slate.name} />
                        <span className="working__pair" aria-hidden="true">
                          {stepPair(Math.min(slate.step, slate.total), slate.total)}
                        </span>
                      </span>
                    ) : null}
                    {done ? (
                      <span className="working__step clamp-1">Done</span>
                    ) : (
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
                    )}
                  </span>
                  {done ? (
                    <span className="working__pct working__pct--done">
                      <span className="sr-only">Done</span>
                      <DoneTick size={22} />
                    </span>
                  ) : (
                    <span className="working__pct">
                      <Roll n={pct} text={`${pct}%`} />
                    </span>
                  )}
                </A>
                <Progress value={done ? 1 : jobProgress(j)} label={`${j.source.title ?? "Job"} progress`} tone={done ? "success" : "primary"} />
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
 * Phones and narrow windows (under 1100 px): Working now sits far below the form, so the job being made shows as one
 * line under the hero's title: where it comes from, its name and its eased bar. Taps open the job. None: no line.
 * Only when Working now's heading really is below the first screen: that is decided once, before the line is drawn
 * (so it is measured on the page without it), and never again on scroll. A tablet that shows Working now keeps the
 * page as it was, and nothing it holds moves under the Ask launcher.
 */
function LiveStrip({ jobs }: { jobs: Job[] }) {
  const j = jobs.find((x) => x.status === "running") ?? jobs[0];
  const [show, setShow] = useState<boolean | null>(null);
  const has = j !== undefined;
  useLayoutEffect(() => {
    if (!has || show !== null) return;
    const head = document.getElementById("working-title")?.closest(".working__head") ?? null;
    if (!head) return;
    setShow(head.getBoundingClientRect().bottom + window.scrollY > window.innerHeight);
  }, [has, show]);
  if (!j || !show) return null;
  const pct = jobPercent(j);
  return (
    <A href={`/jobs/${j.jobId}`} className="live-strip tap" data-press="" aria-label={`${j.source.title ?? "Video"}: ${pct}%`}>
      <PlatformMark platform={j.source.platform} size={16} />
      <span className="live-strip__name clamp-1">{j.source.title ?? j.source.url ?? "Video"}</span>
      <span className="live-strip__bar" aria-hidden="true">
        <Progress value={jobProgress(j)} label="" />
      </span>
    </A>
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

/**
 * Under calm motion a cover is dealt from the start: its end state shows at once (§79 M7), and nothing waits for a
 * 1 ms animation's end event, which a busy WebKit could drop.
 */
function dealtIfCalm(el: HTMLSpanElement | null) {
  if (el && calmNow()) el.dataset.dealt = "";
}

/**
 * The next clip to check (§100.4), the hero's one moment: its 9:16 frame with the crop marks and where it starts in the
 * video, its score counting up once, its length and kind, and one quiet button. On a computer the frame leads the fan
 * of the newest covers (the owner's fan, home-fan.spec.ts: they still spring open under the pointer); on smaller
 * screens it stands alone. Nothing made yet, or Home could not load: no card.
 */
function NextClip({ clips }: { clips: Clip[] | null }) {
  const withCover = clips ? clips.filter((c) => c.coverUrl) : null;
  if (withCover && withCover.length === 0) return null;
  const next = withCover?.[0] ?? null;
  return (
    <div className="next-clip" aria-labelledby="next-clip-title" role="group">
      <CoverStack clips={withCover} />
      <div className="next-clip__text">
        <h2 className="next-clip__label cap-num" id="next-clip-title">
          Next to check
        </h2>
        {next ? (
          <>
            <p className="next-clip__hook clamp-2 user-text">{next.hook}</p>
            <CountStat
              className="next-clip__score"
              label="Score"
              spoken="Score"
              value={next.score}
              format={(n) => `${Math.round(n)}/10`}
              say={(n) => `${Math.round(n)} out of 10`}
              seenKey={`home-score-${next.clipId}`}
            />
            <div className="next-clip__tags">
              <Tag>{timecode(next.durationSec)}</Tag>
              <Tag>{MOMENT_LABEL[next.momentType]}</Tag>
            </div>
            <LinkButton href={`/review#clip-${next.clipId}`} variant="glass" iconAfter="chevronRight" className="next-clip__go">
              Check it
            </LinkButton>
          </>
        ) : (
          <>
            <Skeleton className="line-skel" />
            <Skeleton className="line-skel" />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The covers in the frame, the next clip in front (the middle place, which sits on top). While Home loads (null),
 * three blurred stand-ins are dealt; each real cover fades in sharp over its own (§71). Keyed by place, not clip: when
 * the real covers arrive the dealt cards stay and only their pictures fade in. Decorative: the card says it in words.
 */
function CoverStack({ clips }: { clips: Clip[] | null }) {
  const real = clips ? clips.slice(0, 3) : null;
  // The next clip goes in the middle place (on top of the fan); the next two either side of it.
  const order = real ? (real.length === 3 ? [real[1]!, real[0]!, real[2]!] : real.length === 2 ? [real[1]!, real[0]!] : real) : null;
  const covers: { clip?: Clip }[] = order ? order.map((c) => ({ clip: c })) : [{}, {}, {}];
  const front = covers.length >= 2 ? 1 : 0;
  return (
    <div className="cover-stack" aria-hidden="true">
      {covers.map((c, i) => (
        <span
          key={i}
          className={`cover-stack__item${i === front ? " is-front" : ""}`}
          style={{ ["--n" as string]: i - (covers.length - 1) / 2 }}
          onAnimationEnd={dealt}
          ref={dealtIfCalm}
        >
          <Cover clipId={c.clip?.clipId} src={c.clip?.coverUrl} lazy={false} seed={i * 120} />
          {i === front ? (
            <>
              {/* The crop marks: four drawn corner ticks (the frame itself, never an edge). */}
              <span className="clip-frame__marks" />
              {c.clip ? <span className="clip-frame__time tag-num">at {timecode(c.clip.sourceStart)}</span> : null}
            </>
          ) : null}
        </span>
      ))}
    </div>
  );
}

function ClipTeaser({ clip, arriving = false, fresh = "", i = 0 }: { clip: Clip; arriving?: boolean; fresh?: string; i?: number }) {
  return (
    <A href={`/review#clip-${clip.clipId}`} data-press="" className={`teaser glass${fresh || lift(arriving, i)}`} style={fresh ? undefined : liftAt(i)} data-clip={clip.clipId}>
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

function Stat({
  views,
  posts,
  dots,
  unavailable,
  waiting,
}: {
  views: number | null;
  posts: number;
  dots: LastFive[];
  unavailable: boolean;
  waiting: boolean;
}) {
  const fit = useFitLine<HTMLSpanElement>();
  return (
    <div className="stat glass">
      <span className="stat__value" ref={fit}>
        <Roll n={views} text={views === null ? "–" : count(views)} />
      </span>
      <LastFiveDots dots={dots} />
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
