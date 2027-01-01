// Clips Funded › Dashboard (docs/CONTRACTS.md §45.16.3): the tiles in the contract's order: Needs you, animations
// made, waiting for review, published, being made now (each with its step), connected accounts (n of m with names
// and statuses), performance (views, likes, comments, shares; "No numbers yet"; numbers until 7 days after each post)
// and recent activity (the last 10). Polled every 15 s with the Needs you bar (one shared call, §45.16.4). Until the
// setup is finished, a card above the tiles shows its ring ("4 of 11 done") and what is left (§45.29). Above both,
// "Continue: {name}" opens the idea, video, character or reference video the owner had open last (§45.34, request 2
// §2 "Each application should remember its own ... Open projects"), hidden once it is gone.
//
// The reel look (CONTRACTS §101 S14): the counts are CountStats of unequal widths (the views figure wide, the others
// compact), each Needs you row is short (an icon tile, a short title, the account in a mono caption, and a post's or an
// account's error with its fix on one line under them; a check's words in a fold), the setup card is the slate (step dots, the step number in Clips Funded's accent, the next
// step's tile and one solid Carry on with no glow), and the videos being made are slate rows (dots, 04/08, the step).
//
// The look before it (styles/st-dashboard.css, the liquid-glass contract styles/GLASS-CONTRACT.md): the page head on its backing
// plate (rule 6), every tile a smoky glass card (.st-glass), the counts as big light numerals with a small unit
// (StatNumeral), one solid cream card among them with an orange toggle (the next video's music, saved in the
// workspace's settings like Settings › Video does), the videos being made as media rows, the setup's progress on an
// arc with a white knob (ArcDial), round glass marks (.st-round-btn) with warm glyphs, and pills to pick what "What
// happened lately" shows (on the sliding highlight). One orange main action per screen: the setup's way on while it
// is open, else the empty studio's first video, else Make a video; every other button is glass.
import { useSay } from "../../lib/helperComputer.ts";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/errors.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { A } from "../../components/ui.tsx";
import { staggerStyle } from "../../lib/drawIn.tsx";
import { useFitLine } from "../../lib/fitLine.ts";
import { PressLabel, usePressState } from "../../lib/press.tsx";
import { count, relative } from "../../lib/format.ts";
import { storiesApi } from "../api/client.ts";
import { STEP_LABEL, type ErrorAccount, type Onboarding, type Platform, type ProjectRef, type StoriesApi, type StoriesDashboard, type StoryStatus } from "../api/types.ts";
import { CreamCard, GlassToggle } from "../glass/index.ts";
import { CountStat, IconTile, StepDots, two } from "../glass/reel/index.ts";
import { STEP_ORDER } from "../api/types.ts";
import { StepsDone } from "../studio/StepTrack.tsx";
import { ProgressBar } from "../studio/kit.tsx";
import { SETUP_ICON } from "./Setup.tsx";
import { useWorkspaceConfig } from "../settings/data.ts";
import { isSkippedPlatform, isSocialHref, leftOf } from "../skips.ts";
import { postToTitle, postYes } from "../studio/PublishSheet.tsx";
import { retryPost, stillStuck } from "../studio/retryPost.ts";
import { currentChoice, rememberProject } from "../workspace.ts";
import {
  celebrate,
  centerOf,
  needCaption,
  needTitle,
  PLATFORM_NAME,
  refreshDashboard,
  rowIcon,
  sentenceShown,
  splitLead,
  MetaParts,
  StButton,
  StEmpty,
  StError,
  StIcon,
  StLinkButton,
  StLoading,
  StMascot,
  StPageHead,
  StPick,
  useDashboard,
  useOnboarding,
  type StIconName,
  type StTone,
} from "../ui.tsx";
import type { StoriesScreenProps } from "./types.ts";

const ACCOUNT_WORDS: Record<StoriesDashboard["accounts"][number]["status"], { label: string; tone: StTone }> = {
  connected: { label: "Ready", tone: "mint" },
  choose_account: { label: "Pick one", tone: "sun" },
  needs_reconnect: { label: "Connect again", tone: "coral" },
  same_as_clips: { label: "Clip Factory's own", tone: "coral" },
  not_connected: { label: "Not connected", tone: "sky" },
};

/** Each line's icon and word; a status (done, or stopped) also gets its colour, the rest a round glass mark. */
const ACTIVITY: Record<StoriesDashboard["activity"][number]["kind"], { icon: StIconName; words: string; status?: "mint" | "coral" }> = {
  made: { icon: "clapper", words: "Made" },
  approved: { icon: "check", words: "Approved", status: "mint" },
  rejected: { icon: "close", words: "Not used", status: "coral" },
  changes: { icon: "retry", words: "Changes asked for" },
  posted: { icon: "share", words: "Posted", status: "mint" },
  failed: { icon: "alert", words: "Stopped", status: "coral" },
};

/** "1.5K" → a big "1.5" and a small "K": the numeral and its unit (plain counts have no unit). */
export function splitCount(n: number): { num: string; unit?: string } {
  const s = count(n);
  const m = /^([\d.,]+)\s*([^\d\s.,]+)$/.exec(s);
  return m ? { num: m[1]!, unit: m[2]! } : { num: s };
}

/** The small unit of a count of videos: "video" for one, else "videos" (after a K or M: "K videos"). */
export function videosUnit(n: number): string {
  const { unit } = splitCount(n);
  const word = n === 1 ? "video" : "videos";
  return unit ? `${unit} ${word}` : word;
}

/**
 * A count's tile (§101 S14): a CountStat (a mono label, the figure that counts up the first time it is seen, one caption
 * line), the whole tile the way in when it opens a page. `wide`: the views figure, the row's lead. `i`: the tile's
 * place in the arrival order (it lifts in after the ones before it, .lift-stagger in st-dashboard.css).
 */
function Stat({ id, value, label, caption, href, wide, i }: { id: string; value: number; label: string; caption: string; href?: string; wide?: boolean; i: number }) {
  const cls = `st-tile st-glass st-dash-stat${wide ? " st-dash-stat--wide" : ""}${href ? " st-dash-stat--link" : ""}`;
  // The figure stays on one line inside its tile at any length (lib/fitLine.ts: it shrinks only when it must).
  const fit = useFitLine<HTMLElement>();
  const body = (
    <span className="st-dash-stat__fit" ref={(el) => fit(el?.querySelector<HTMLElement>(".st-reel-stat__fig") ?? null)}>
      <CountStat id={`dash-${id}`} label={label} value={value} format={count} change={{ text: caption }} className="st-dash-stat__figure" />
    </span>
  );
  return href ? (
    <A href={href} className={cls} style={staggerStyle(i)} data-stat={id}>
      {body}
    </A>
  ) : (
    <div className={cls} style={staggerStyle(i)} data-stat={id}>
      {body}
    </div>
  );
}

export { stillStuck } from "../studio/retryPost.ts";

/** A button that tries a post again: a ring while it asks, a tick once the server says yes, a nudge when it did not.
 * "ask": the server wants the owner's yes first (another account): the button just rests, neither tick nor nudge. */
function RetryButton({ onRetry, main = false, quiet = false, busy, icon = false, children }: { onRetry: (el: HTMLElement) => Promise<boolean | "ask">; main?: boolean; quiet?: boolean; busy: boolean; icon?: boolean; children: string }) {
  const press = usePressState();
  const [asked, setAsked] = useState(false);
  return (
    <StButton
      main={main}
      quiet={quiet}
      data-press="strong"
      aria-disabled={busy || undefined}
      onClick={(e) => {
        // Kid-proof: never disabled; a second tap while it is trying says no (the deny sound).
        const el = e.currentTarget;
        if (busy) return;
        setAsked(false);
        void press.run(async () => {
          const out = await onRetry(el);
          if (out === "ask") setAsked(true);
          return out !== false;
        });
      }}
    >
      <PressLabel state={asked ? "idle" : press.state} busy="Trying…" done="On its way">
        {icon ? <StIcon name="retry" size={18} /> : null}
        {children}
      </PressLabel>
    </StButton>
  );
}

// The Needs you row's words (§101 S14) live with the shell's bar, which says them too (ui.tsx).
export { needCaption, needTitle, rowIcon, sentenceShown } from "../ui.tsx";

type AccountRow = StoriesDashboard["accounts"][number];

function NeedsYou({ ws, items: sent, accounts, i }: { ws: string; items: StoriesDashboard["needsYou"]; accounts: readonly AccountRow[]; i: number }) {
  const toast = useToast();
  // A TikTok row's sentence is about the computer that posts it: "PC" when that is a Windows PC.
  const onPc = useSay();
  const items = sent.map((n) => (n.platform === "tiktok" ? { ...n, sentence: onPc(n.sentence) } : n));
  const [busy, setBusy] = useState<string | null>(null);
  // The API asks before a post goes to another account than before (error.account, §45.34): yes or not now, here.
  const [ask, setAsk] = useState<{ id: string; account: ErrorAccount; message: string; mac: boolean } | null>(null);
  const retry = async (id: string, platform: Platform | null | undefined, el: HTMLElement | null, mac: boolean, confirmAccount?: string): Promise<boolean | "ask"> => {
    setBusy(id);
    const r = await retryPost(ws, { publishingJobId: id, platform, mac }, { confirmAccount });
    setBusy(null);
    if (r.kind === "ask") {
      setAsk({ id, account: r.account, message: r.message, mac });
      return "ask";
    }
    if (r.kind === "error") {
      toast.error(platform === "tiktok" ? onPc(r.message) : r.message);
      return false;
    }
    setAsk(null);
    const stuck = stillStuck(r.job);
    // Still stuck: its reason, never confetti (it did not work).
    if (stuck) toast.error(platform === "tiktok" ? onPc(stuck) : stuck);
    else {
      celebrate(centerOf(el));
      toast.success("Trying again now.");
    }
    // Not awaited: the button shows the server's answer at once, the list catches up behind it.
    void refreshDashboard(ws).catch(() => undefined);
    return !stuck;
  };
  return (
    <section className="st-tile st-glass st-tile--wide st-tile--needs" aria-labelledby="st-dash-needs" style={staggerStyle(i)}>
      <h2 className="st-tile__title st-display" id="st-dash-needs">
        Needs you
        {items.length ? <span className="st-tile__count st-reel-num">{items.length}</span> : null}
      </h2>
      {items.length === 0 ? (
        <div className="st-calm">
          <StMascot mood="cheer" tone="mint" size={72} />
          <p>Nothing needs you right now. Nice work!</p>
        </div>
      ) : (
        <ul className="st-needs-list">
          {items.map((n, i) => {
            // One short line per row (§106, the Less text rule, as the shell's bar, §79 C7): what is wrong and which
            // account stay on the row; how to fix it waits in its one How fold, next to the button that does it.
            const { lead, rest } = sentenceShown(n) ? splitLead(n.sentence) : { lead: "", rest: "" };
            return (
            <li key={`${n.href}-${n.publishingJobId ?? n.storyId ?? n.platform ?? i}-${i}`} className="st-needs-list__item">
              <span className="st-needs-list__mark" title={n.platform ? PLATFORM_NAME[n.platform] : undefined} aria-hidden="true">
                <IconTile size={40}>{n.platform ? <PlatformMark platform={n.platform} size={20} /> : <StIcon name={rowIcon(n)} size={20} />}</IconTile>
              </span>
              <p className="st-needs-list__text">
                <strong className="st-needs-list__title">{needTitle(n, accounts)}</strong>
                {needCaption(n, accounts) ? (
                  <span className="st-reel-cap st-needs-list__who">
                    <MetaParts text={needCaption(n, accounts)} />
                  </span>
                ) : null}
                {sentenceShown(n) ? <span className="st-needs-list__line">{lead}</span> : null}
              </p>
              {/* One order on every row (§96): Open first, then Try again, and the main fix (Fix it) on the right. The
                  row's one main way is the last; the others are quiet (§101 S14). */}
              <div className="st-needs-list__actions">
                {isSocialHref(n.href) ? null : (
                  <StLinkButton href={n.href} className={n.publishingJobId && !(n.publishingStatus === "mac" && n.mac?.pressedAt) ? "st-btn--quiet" : undefined}>
                    Open
                  </StLinkButton>
                )}
                {/* A Mac post that pressed Post may be on TikTok: only Open (its Review page) for it, never Try again. */}
                {n.publishingJobId && !(n.publishingStatus === "mac" && n.mac?.pressedAt) ? (
                  <RetryButton quiet={isSocialHref(n.href)} busy={busy === n.publishingJobId} icon onRetry={(el) => retry(n.publishingJobId!, n.platform, el, n.publishingStatus === "mac")}>
                    Try again
                  </RetryButton>
                ) : null}
                {/* An account problem is fixed on Social accounts first: its way there, on the right. */}
                {isSocialHref(n.href) ? (
                  <StLinkButton href={n.href} data-press="strong">
                    Fix it
                  </StLinkButton>
                ) : null}
              </div>
              {/* A check or a design job keeps its sentence in the row's one fold; a post's or an account's first sentence is
                  on the row, and the rest of it (the how) in a How fold. */}
              {sentenceShown(n) ? (
                rest ? (
                  <details className="st-needs-list__more st-needs-list__how">
                    <summary className="st-needs-list__sum">
                      How
                      <StIcon name="chevron" size={16} />
                    </summary>
                    <p className="st-needs-list__why">{rest}</p>
                  </details>
                ) : null
              ) : (
                <details className="st-needs-list__more">
                  <summary className="st-needs-list__sum">
                    More
                    <StIcon name="chevron" size={16} />
                  </summary>
                  <p className="st-needs-list__why">{n.sentence}</p>
                </details>
              )}
              {/* The API asks first when the post would go to another account: the question under the row, full width. */}
              {ask && n.publishingJobId === ask.id && n.platform ? (
                <div className="st-needs-list__ask" role="group" aria-label={postToTitle(n.platform, ask.account)} style={{ flexBasis: "100%" }}>
                  <p className="st-needs-list__why">
                    <strong>{postToTitle(n.platform, ask.account)}</strong> {ask.message}
                  </p>
                  <div className="st-needs-list__actions">
                    <RetryButton main busy={busy === ask.id} onRetry={(el) => retry(ask.id, n.platform, el, ask.mac, ask.account.externalAccountId)}>
                      {postYes(ask.message)}
                    </RetryButton>
                    <StButton onClick={() => setAsk(null)}>Not now</StButton>
                  </div>
                </div>
              ) : null}
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A 0-to-1 progress as a whole percent, clamped. */
const pct = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 100);

/** A video's place in the eight steps, from 1 ("04/08"). */
export const stepNumber = (step: StoriesDashboard["producing"][number]["step"]): number => Math.max(0, STEP_ORDER.indexOf(step)) + 1;

function Producing({ items, i }: { items: StoriesDashboard["producing"]; i: number }) {
  return (
    <section className="st-tile st-glass st-tile--wide" aria-labelledby="st-dash-making" style={staggerStyle(i)}>
      <h2 className="st-tile__title st-display" id="st-dash-making">
        Being made now
        <span className="st-tile__count st-reel-num">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <div className="st-calm">
          <StMascot mood="sleepy" tone="sky" size={72} />
          <p>The studio is quiet. Make a video to wake it up.</p>
        </div>
      ) : (
        <ul className="st-making">
          {items.map((p) => {
            const at = stepNumber(p.step);
            return (
              <li key={p.storyId}>
                {/* The slate's row form (§101 S14): Pip at work, the title, the eight dots with 04/08 and the step. */}
                <A href={`/stories/production/${encodeURIComponent(p.storyId)}`} className="st-making__row">
                  {/* §79 C9: Pip at work on it (thinking), not a plain clapper. */}
                  <span className="st-making__thumb" aria-hidden="true">
                    <StMascot mood="think" tone="sun" size={40} />
                  </span>
                  <span className="st-making__body">
                    <span className="st-making__title">{p.title}</span>
                    <span className="st-making__line">
                      <StepDots steps={STEP_ORDER.length} at={at} label={STEP_LABEL[p.step]} of={p.title} small />
                      <span className="st-making__step" aria-hidden="true">
                        {two(at)}/{two(STEP_ORDER.length)} · {STEP_LABEL[p.step]}
                      </span>
                    </span>
                    {/* The eased bar (slow start and end) and its percent, as Production's rows have them. */}
                    <span className="st-making__bar">
                      <ProgressBar value={p.progress} label={`${p.title}: ${STEP_LABEL[p.step]}, ${pct(p.progress)}% done`} />
                      <span className="st-making__pct" aria-hidden="true">
                        {pct(p.progress)}%
                      </span>
                    </span>
                  </span>
                  <span className="st-making__word">Working</span>
                </A>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The accounts not skipped (the API leaves a skipped one out): "N of M" counts only these. */
function Accounts({ items, i }: { items: StoriesDashboard["accounts"]; i: number }) {
  const connected = items.filter((a) => a.status === "connected").length;
  return (
    <section className="st-tile st-glass" aria-labelledby="st-dash-accounts" style={staggerStyle(i)}>
      <h2 className="st-tile__title st-display" id="st-dash-accounts">
        Connected accounts
      </h2>
      {items.length ? (
        // The page's one number face (§101 S4): a count stat, "1" with its "of 5".
        <CountStat id="dash-accounts" label="Connected" value={connected} spoken={`${connected} of ${items.length}`} change={{ text: `of ${items.length}` }} className="st-tile__big" />
      ) : (
        <p className="st-tile__note">Nothing to connect.</p>
      )}
      <ul className="st-accounts">
        {items.map((a) => (
          <li key={a.platform} className="st-accounts__row">
            <IconTile size={40} className="st-accounts__mark">
              <PlatformMark platform={a.platform} size={20} />
            </IconTile>
            <span className="st-accounts__name">
              <span className="sr-only">{PLATFORM_NAME[a.platform]}: </span>
              {a.accountName ?? PLATFORM_NAME[a.platform]}
            </span>
            <span className={`st-chip st-chip--${ACCOUNT_WORDS[a.status].tone}`}>{ACCOUNT_WORDS[a.status].label}</span>
          </li>
        ))}
      </ul>
      <StLinkButton href="/stories/connections">Open Social accounts</StLinkButton>
    </section>
  );
}

function Performance({ perf, i }: { perf: StoriesDashboard["performance"]; i: number }) {
  const none = perf.posts === 0 || perf.checkedAt === null;
  // The views are the stats row's wide figure (§101 S14): here the other three, so no number shows twice.
  const nums: { icon: StIconName; label: string; value: number }[] = [
    { icon: "heart", label: "Likes", value: perf.likes },
    { icon: "comment", label: "Comments", value: perf.comments },
    { icon: "share", label: "Shares", value: perf.shares },
  ];
  return (
    <section className="st-tile st-glass" aria-labelledby="st-dash-perf" style={staggerStyle(i)}>
      <h2 className="st-tile__title st-display" id="st-dash-perf">
        How the videos do
      </h2>
      {none ? (
        <p className="st-tile__note">No numbers yet. They show up after the first post.</p>
      ) : (
        <ul className="st-perf">
          {nums.map((n) => {
            return (
              <li key={n.label} className="st-perf__item">
                <IconTile size={28} className="st-perf__icon">
                  <StIcon name={n.icon} size={16} />
                </IconTile>
                <CountStat id={`dash-${n.label}`} label={n.label} value={n.value} format={count} className="st-perf__figure" />
              </li>
            );
          })}
        </ul>
      )}
      <p className="st-tile__note">
        Numbers until 7 days after each post.
        {perf.checkedAt ? ` Checked ${relative(perf.checkedAt)}.` : ""}
        {perf.posts ? ` From ${perf.posts} ${perf.posts === 1 ? "post" : "posts"}.` : ""}
      </p>
    </section>
  );
}

type ActivityKind = StoriesDashboard["activity"][number]["kind"];
type ActivityShow = ActivityKind | "all";
const ACTIVITY_ORDER: readonly ActivityKind[] = ["made", "approved", "changes", "rejected", "posted", "failed"];

/** The pills of "What happened lately": All, then only the kinds that are in the list (never an empty choice). */
export function activityPills(items: StoriesDashboard["activity"]): { value: ActivityShow; label: string }[] {
  const kinds = ACTIVITY_ORDER.filter((k) => items.some((a) => a.kind === k));
  return kinds.length < 2 ? [] : [{ value: "all", label: "All" }, ...kinds.map((k) => ({ value: k, label: ACTIVITY[k].words }))];
}

function Activity({ items, i }: { items: StoriesDashboard["activity"]; i: number }) {
  const [pick, setPick] = useState<ActivityShow>("all");
  const pills = activityPills(items);
  // A kind that left the list (the poll brought new lines) shows everything again.
  const show: ActivityShow = pick !== "all" && pills.some((p) => p.value === pick) ? pick : "all";
  const shown = show === "all" ? items : items.filter((a) => a.kind === show);
  return (
    <section className="st-tile st-glass st-tile--wide" aria-labelledby="st-dash-activity" style={staggerStyle(i)}>
      <div className="st-tile__head">
        <h2 className="st-tile__title st-display" id="st-dash-activity">
          What happened lately
        </h2>
        {pills.length ? (
          <div className="st-dash-pills">
            <StPick label="What happened lately" value={show} options={pills} onChange={setPick} />
          </div>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="st-tile__note">Nothing yet. Your first video shows up here.</p>
      ) : (
        <ol className="st-activity">
          {shown.map((a, i) => (
            <li key={`${a.at}-${a.storyId}-${a.kind}-${i}`}>
              <A href={`/stories/review/${encodeURIComponent(a.storyId)}`} className={`st-activity__row st-activity__row--${a.kind}`}>
                <IconTile size={40} className={`st-activity__icon${ACTIVITY[a.kind].status ? ` st-activity__icon--${ACTIVITY[a.kind].status}` : ""}`}>
                  <StIcon name={ACTIVITY[a.kind].icon} size={18} />
                </IconTile>
                <span className="st-activity__text">
                  <strong>{ACTIVITY[a.kind].words}</strong> {a.title}
                  {a.platform ? ` on ${PLATFORM_NAME[a.platform]}` : ""}
                </span>
                <span className="st-activity__when st-reel-cap">{relative(a.at)}</span>
              </A>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---------- The next video: the one cream card, with an orange toggle ----------

/**
 * The settings the next video starts from (the workspace's own, as Settings › Video saves them): its length, and its
 * music on an orange toggle. Shown once the workspace has loaded; nothing when it could not load.
 */
function NextVideo({ ws }: { ws: string }) {
  const { workspace, config, save } = useWorkspaceConfig(ws);
  const id = useId();
  if (!workspace.data) return null;
  const music = config.musicOn !== false;
  return (
    <CreamCard
      className="st-dash-next"
      title="Next video"
      headingLevel={2}
      footer={
        <div className="st-dash-next__music">
          <label className="st-dash-next__label" htmlFor={`${id}-music`}>
            <StIcon name="music" size={18} />
            Music
          </label>
          <GlassToggle id={`${id}-music`} label="Music" checked={music} onChange={(v) => save({ musicOn: v })} />
        </div>
      }
    >
      <p className="st-dash-next__len">
        <span className="st-dash-next__num">{config.defaultDurationSec}</span> <span className="st-dash-next__unit">seconds</span>
      </p>
    </CreamCard>
  );
}

// ---------- Continue: the project open last ----------

interface OpenProject {
  kind: ProjectRef["kind"];
  name: string;
  href: string;
}

const PROJECT_WORDS: Record<ProjectRef["kind"], { line: string; icon: StIconName }> = {
  idea: { line: "The idea you had open", icon: "bulb" },
  story: { line: "The video you had open", icon: "clapper" },
  character: { line: "The character you had open", icon: "face" },
  reference: { line: "The reference video you had open", icon: "film" },
};

/** A video waiting for review (or done) opens in Review; one still being made, or stopped, in Production. */
const IN_REVIEW: readonly StoryStatus[] = ["review", "needs_check", "approved", "rejected", "published"];

/** A project that is not there any more (deleted): its own "could not find", never the workspace's. */
export function projectGone(e: unknown): boolean {
  return e instanceof ApiError && e.code === "not_found" && !/could not find that workspace/i.test(e.message);
}

/** The project's name and its page; null when it is gone (an idea no longer in the list), throws what the API threw. */
export async function openProject(api: StoriesApi, ws: string, ref: ProjectRef): Promise<OpenProject | null> {
  const id = encodeURIComponent(ref.id);
  switch (ref.kind) {
    case "idea": {
      const idea = (await api.listIdeas(ws, "all")).find((i) => i.ideaId === ref.id);
      return idea ? { kind: "idea", name: idea.title, href: `/stories/production/new?idea=${id}` } : null;
    }
    case "story": {
      const { story } = await api.getStory(ws, ref.id);
      return { kind: "story", name: story.title, href: `/stories/${IN_REVIEW.includes(story.status) ? "review" : "production"}/${id}` };
    }
    case "character": {
      const c = await api.getCharacter(ws, ref.id);
      return { kind: "character", name: c.name, href: `/stories/characters/${id}` };
    }
    case "reference": {
      const { reference } = await api.getReference(ws, ref.id);
      return { kind: "reference", name: reference.title, href: `/stories/references/${id}` };
    }
  }
}

/** "Continue: {name}": the project open last in this workspace (cf.workspace lastProject), hidden once it is gone. */
function ContinueCard({ ws }: { ws: string }) {
  const [open, setOpen] = useState<OpenProject | null>(null);
  useEffect(() => {
    const c = currentChoice();
    const ref = c.lastProject;
    // Another Clips Funded workspace's project is not this one's.
    if (!ref || (c.lastStoriesWorkspaceId !== null && c.lastStoriesWorkspaceId !== ws)) return;
    let live = true;
    openProject(storiesApi(), ws, ref)
      .then((p) => {
        if (!live) return;
        setOpen(p);
        if (!p) rememberProject(null);
      })
      .catch((e: unknown) => {
        // Gone: forgotten, so it is not asked for again. Offline or a hiccup: simply not shown this time.
        if (projectGone(e)) rememberProject(null);
      });
    return () => {
      live = false;
    };
  }, [ws]);
  if (!open) return null;
  const words = PROJECT_WORDS[open.kind];
  return (
    <A href={open.href} className="st-continue st-glass st-glass--hero st-lens lift-in" data-kind={open.kind}>
      <span className="st-round-btn st-dash-continue__icon" aria-hidden="true">
        <StIcon name={words.icon} size={24} />
      </span>
      <span className="st-continue__text">
        <span className="st-continue__kind">{words.line}</span>
        <span className="st-continue__name">Continue: {open.name}</span>
      </span>
      <span className="st-round-btn st-round-btn--cream st-dash-continue__go" aria-hidden="true">
        <StIcon name="chevron" size={20} />
      </span>
    </A>
  );
}

/**
 * The steps still left after Finish, as a short list with a way back to them (§45.36 E15). A platform the owner skipped
 * is not one of them: it stays only on Social accounts and in the setup.
 */
function SetupLeft({ left }: { left: { step: string; label: string }[] }) {
  return (
    <section className="st-setupcard st-setupcard--left st-glass lift-in" aria-labelledby="st-setupleft-title">
      <span className="st-round-btn st-dash-setup__mark" aria-hidden="true">
        <StIcon name="bulb" size={24} />
      </span>
      <div className="st-setupcard__text">
        <h2 className="st-setupcard__title st-display" id="st-setupleft-title">
          Finish setting up: {left.length} left
        </h2>
        <ul className="st-setupcard__list" aria-label="Still to do">
          {left.map((s) => (
            <li key={s.step}>{s.label}</li>
          ))}
        </ul>
      </div>
      <StLinkButton href="/stories/setup" className="st-setupcard__go">
        Open setup
        <StIcon name="chevron" size={18} />
      </StLinkButton>
    </section>
  );
}

/** The setup is still open: its big card shows, and its way on is the screen's one main action. */
function setupOpen(o: Onboarding | null): boolean {
  return !!o && !o.finishedAt;
}

/** The slate's title and caption (§101 S14): the next step's name, and a platform step's own account. */
export function setupSlate(left: readonly { step: string; label: string }[]): { title: string; caption: string } {
  const next = left[0];
  if (!next) return { title: "All set", caption: "Tap Finish" };
  const platform = ["instagram", "tiktok", "youtube", "facebook", "x"].includes(next.step);
  return { title: next.label, caption: platform ? "Clips Funded's own account" : "Set up Clips Funded" };
}

/**
 * The setup's card (§45.29), the slate (§101 S14): the step dots (one a counted step, each its own state), the next
 * step's number among the counted steps (03/11, as the setup's own head shows its open step), its icon tile, its name
 * and one short caption, and one solid Carry on. Shown until the setup is finished. After Finish with steps skipped, a
 * small card keeps listing them (§45.36 E15).
 */
function SetupCard({ data }: { data: Onboarding | null }) {
  // A step done while the card is on screen (the fresh answer after the kept one) ends in a star burst from the dots
  // (§79 C10). Not a tap of the owner's, so no cheer.
  const card = useRef<HTMLElement>(null);
  const was = useRef<number | null>(null);
  const done = data?.done ?? null;
  useEffect(() => {
    const before = was.current;
    was.current = done;
    if (before === null || done === null || done <= before) return;
    celebrate(centerOf(card.current?.querySelector(".st-setupcard__dots")), false);
  }, [done]);
  if (!data) return null;
  const left = leftOf(data);
  if (data.finishedAt) return left.length ? <SetupLeft left={left} /> : null;
  const total = Math.max(1, data.total);
  const words = setupSlate(left);
  const next = left[0]?.step as keyof typeof SETUP_ICON | undefined;
  const platform = next && (["instagram", "tiktok", "youtube", "facebook", "x"] as const).find((p) => p === next);
  // The steps counted (a skipped platform is not): one dot each, the next one lit, and its own number as the figure.
  const counted = data.steps.filter((s) => !isSkippedPlatform(s));
  const at = next ? counted.findIndex((s) => s.step === next) : -1;
  return (
    <section ref={card} className="st-setupcard st-glass st-glass--hero st-lens lift-in" aria-labelledby="st-setupcard-title">
      {/* The dots, the figure and the title tell one step: the next one (its own number, as the setup's "Step 3 of 11"). */}
      <StepsDone done={data.done} total={total} steps={counted} at={at} className="st-setupcard__dots" />
      <div className="st-setupcard__body">
        <span className="st-setupcard__num" aria-hidden="true">
          {two(at >= 0 ? at + 1 : counted.length)}
          <span className="st-setupcard__of">/{two(counted.length)}</span>
        </span>
        <IconTile size={44} className="st-setupcard__tile">
          {platform ? <PlatformMark platform={platform} size={22} /> : <StIcon name={next ? SETUP_ICON[next] : "check"} size={22} />}
        </IconTile>
        {/* §96: a short title and one line: the next step, and whose account (Clips Funded's own) for a platform. */}
        <div className="st-setupcard__text">
          <h2 className="st-setupcard__title" id="st-setupcard-title">
            {words.title}
          </h2>
          <p className="st-setupcard__left st-reel-cap">{words.caption}</p>
        </div>
      </div>
      {/* Carry on: the cards fly to Production, where the work goes (decoration; the tap goes on at once). */}
      <StLinkButton href="/stories/setup" main className="st-setupcard__go">
        {data.done === 0 ? "Start the setup" : left.length ? "Carry on" : "Finish"}
      </StLinkButton>
    </section>
  );
}

/** The views figure's one caption: how many posts it is from, or that there are no numbers yet. */
export function viewsCaption(perf: Pick<StoriesDashboard["performance"], "posts" | "checkedAt">): string {
  if (perf.posts === 0 || perf.checkedAt === null) return "No numbers yet";
  return `from ${perf.posts} ${perf.posts === 1 ? "post" : "posts"}`;
}

export function DashboardScreen({ ws }: StoriesScreenProps) {
  const { data, error, reload } = useDashboard(ws);
  const setup = useOnboarding(ws).data;
  const empty = !!data && data.counts.made === 0 && data.producing.length === 0 && data.needsYou.length === 0 && data.activity.length === 0;
  // One orange main action on the screen (the contract's --st-action): the setup's way on while it is open, else the
  // empty studio's first video, else Make a video.
  const settingUp = setupOpen(setup);
  return (
    <section className="st-page st-dash">
      {/* The shell's page head is the backing plate for its loose words (rule 6): nothing over Ember, a glass plate over
          a picture or the desktop. */}
      <StPageHead
        title="Dashboard"
        actions={
          <>
            <StLinkButton href="/stories/ideas?new=1" data-press="strong">
              <StIcon name="bulb" size={20} />
              New idea
            </StLinkButton>
            <StLinkButton href="/stories/production/new" main={!settingUp && !empty} data-press="strong">
              <StIcon name="clapper" size={20} />
              Make a video
            </StLinkButton>
          </>
        }
      />
      <ContinueCard ws={ws} />
      <SetupCard data={setup} />
      {!data && error ? (
        <StError message={error} onRetry={reload} />
      ) : !data ? (
        <StLoading label="Counting the videos…" />
      ) : empty ? (
        <>
          <StEmpty
            title="Your studio is ready"
            action={
              <StLinkButton href="/stories/production/new" main={!settingUp} data-press="strong">
                Make your first video
              </StLinkButton>
            }
          >
            Pick an idea and a character. Clips Funded draws it.
          </StEmpty>
          <div className="st-tiles st-tiles--start lift-stagger">
            <Accounts items={data.accounts} i={0} />
            <NextVideo ws={ws} />
          </div>
        </>
      ) : (
        // The tiles lift in reading order: i is fixed per tile, so a card that loads late never shifts the others
        // (the cream card, which takes no style, has its place in st-dashboard.css).
        <div className="st-tiles lift-stagger">
          <NeedsYou ws={ws} items={data.needsYou} accounts={data.accounts} i={0} />
          {/* §101 S14: four counts of unequal widths, the views wide (the performance's lead figure), the three counts of
              videos compact; each says what it counts in one caption. */}
          <Stat id="views" value={data.performance.views} label="Views" caption={viewsCaption(data.performance)} wide i={1} />
          <Stat id="made" value={data.counts.made} label="Made" caption={videosUnit(data.counts.made)} href="/stories/library?kind=videos" i={2} />
          <Stat id="review" value={data.counts.review + data.counts.needsCheck} label="To review" caption={videosUnit(data.counts.review + data.counts.needsCheck)} href="/stories/review" i={3} />
          <Stat id="posted" value={data.counts.published} label="Posted" caption={videosUnit(data.counts.published)} href="/stories/library" i={4} />
          <NextVideo ws={ws} />
          <Producing items={data.producing} i={6} />
          <Accounts items={data.accounts} i={7} />
          <Performance perf={data.performance} i={8} />
          <Activity items={data.activity} i={9} />
        </div>
      )}
      {error && data ? (
        <p className="st-stale st-plate" role="status">
          {error}
        </p>
      ) : null}
    </section>
  );
}
