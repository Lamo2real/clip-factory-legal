// Settings › Posting › Set up posting (docs/CONTRACTS.md §17.1): a big "2 of 5 ready" ring and a card per platform
// with its own ring and one state line. Tapping a card opens that platform's steps. It is also the setup to-do list's
// home (§17.13): every platform is always here, with Skip (asked first) or Un-skip inside its card. A skipped one is
// not counted ("2 of 4 ready"); with all five skipped the title is "All skipped", with no ring.
import { useState } from "react";
import type { Platform } from "../../../api/types.ts";
import { useSession } from "../../../app/session.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { PlatformMark } from "../../../components/PlatformMark.tsx";
import { ProgressRing } from "../../../components/ProgressRing.tsx";
import { SkipConfirm } from "../../../components/SkipConfirm.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { A, Button, ErrorPanel, Skeleton } from "../../../components/ui.tsx";
import { fullyReady, progressOf, stateLine } from "../../../lib/setupProgress.ts";
import { isFinished, listCount, skippedNote, todoRows, todoVisible } from "../../../lib/setupTodo.ts";
import { GUIDES, SETUP_ORDER, timeLine } from "../../../setup/index.ts";
import { Apple, Panel } from "../parts.tsx";
import { CR_LOAD_FAILED, CR_SETUP_PATH, crCardLine, crSetupCount, crSetupDone, crSnapshot, useCr } from "../../../lib/contentRewards.ts";
import { crBridge } from "../../../lib/crConnect.ts";
import { staggerStyle } from "../../../lib/drawIn.tsx";
import { MemberList } from "./MemberList.tsx";
import { BeforeYouStart } from "./ownKeys.tsx";
import { useSetup } from "./useSetup.ts";
import { useSkips } from "./useSkips.ts";
import { PressLabel, usePressState } from "../../../lib/press.tsx";

export const setupPath = (p: Platform) => `/settings/posting/setup/${p}`;

export function SetupList() {
  const { me } = useSession();
  // A person the owner invited (§110): one Connect button per place, nothing of the owner's developer setup.
  if (me?.role === "member") return <MemberList />;
  return <OwnerSetupList />;
}

function OwnerSetupList() {
  const { data, error, reload } = useSetup();
  const { me } = useSession();
  const { skipped, skip, unskip } = useSkips();
  const [asking, setAsking] = useState<Platform | null>(null);
  // The same rows as the floating list (§17.13), so both always agree on what is skipped and what is done.
  const rows = data && me ? todoRows(data.platforms, skipped) : null;
  // Ready over the platforms that are not skipped (rule S): the same count as the floating list's.
  const count = rows ? listCount(rows) : null;
  const done = count?.ready ?? data?.ready ?? 0;
  const total = count?.total ?? 5;
  const allSkipped = count?.total === 0;
  const askingRow = asking ? rows?.find((r) => r.platform === asking) : undefined;
  // GET /v1/setup failed with nothing kept: only the error and its Try again, never a "Checking…" that never ends.
  const failed = !!error && !data;
  return (
    <>
      {failed || data?.platforms.every((p) => fullyReady(p)) ? null : <BeforeYouStart />}
      {failed ? null : (
        // One card for the count: the ring, and the floating list's state as its one short line. #setup-todo stays an
        // anchor here, so search, Ask and the settings tree still land on the list's state.
        <Panel className="setup-summary">
          <Apple
            id="setup-posting"
            wide
            title={!data ? "Checking…" : allSkipped ? "All skipped" : `${done} of ${total} ready`}
            aside={
              allSkipped ? undefined : (
                <ProgressRing value={done / total} size={58} label={`${done} of ${total} platforms ready`} className="setup-summary__ring">
                  {done}/{total}
                </ProgressRing>
              )
            }
          >
            {rows ? (
              <p className="setup-summary__list" id="setup-todo" data-help="setup-todo" tabIndex={-1}>
                <Icon name={todoVisible(rows) ? "monitor" : "checkCircle"} size={18} />
                <span>{todoVisible(rows) ? "On your screen" : "The list is gone"}</span>
              </p>
            ) : null}
          </Apple>
        </Panel>
      )}
      {failed && error ? <ErrorPanel message={error} onRetry={() => void reload()} /> : null}
      {failed ? null : (
        // The cards lift in reading order once the setups are in (not the placeholders, not on a reload).
        <ul className={`setup-cards${data ? " lift-stagger" : ""}`} aria-label="The five platforms">
          {SETUP_ORDER.map((p, i) => {
            const guide = GUIDES[p];
            const setup = data?.platforms.find((x) => x.platform === p);
            const progress = progressOf(guide, setup);
            const row = rows?.find((r) => r.platform === p);
            const isSkipped = row?.state === "skipped";
            return (
              // One glass card per platform: the link, and under a hairline its Skip or Un-skip line (§17.13).
              <li key={p} className={`setup-card-wrap${data ? " glass" : ""}`} style={staggerStyle(i)}>
                {data ? (
                  <A href={setupPath(p)} className={`setup-card${setup?.ready ? " is-ready" : ""}${isSkipped ? " is-skipped" : ""}`} data-platform={p} data-help={`setup-${p}`} data-press="">
                    <span className={`setup-card__mark is-${p}`}>
                      <PlatformMark platform={p} size={28} />
                    </span>
                    <span className="setup-card__text">
                      <span className="setup-card__name">{guide.name}</span>
                      {/* Skipped says so here too, the same word as the floating list. */}
                      <span className="setup-card__state">{isSkipped && row ? row.line : stateLine(guide, setup)}</span>
                      {/* How long it takes matters only while there is something to set up (§69). */}
                      {fullyReady(setup) ? null : <span className="setup-card__time">{timeLine(guide)}</span>}
                    </span>
                    <ProgressRing value={progress.fraction} size={48} stroke={6} label={`${guide.name} progress`}>
                      {setup?.ready ? <Icon name="check" size={18} /> : null}
                    </ProgressRing>
                    {/* What a tap does, in a word, while there is something to do (the whole card is the link). */}
                    {setup?.ready || isSkipped ? (
                      <Icon name="chevronRight" size={20} className="icon setup-card__go" />
                    ) : (
                      <span className="setup-card__go setup-card__go--word">
                        Set up
                        <Icon name="chevronRight" size={20} />
                      </span>
                    )}
                  </A>
                ) : (
                  <Skeleton className="setup-card-skel" />
                )}
                {row && isSkipped ? (
                  <p className="setup-card__skip" data-skipped={p}>
                    <span>{skippedNote(p, row.connected)}</span>
                    <Button size="sm" variant="glass" act="undo" aria-label={`Un-skip ${guide.name}`} onClick={() => unskip(p)}>
                      Un-skip
                    </Button>
                  </p>
                ) : row && !isFinished(row) ? (
                  <p className="setup-card__skip" data-skip={p}>
                    <span>Want to do it later?</span>
                    <Button size="sm" variant="ghost" aria-label={`Skip ${guide.name}`} onClick={() => setAsking(p)}>
                      Skip
                    </Button>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <CrCardPart />
      {asking ? (
        <SkipConfirm
          platform={asking}
          connected={!!askingRow?.connected}
          onKeep={() => setAsking(null)}
          onSkip={() => {
            setAsking(null);
            return skip(asking);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * "Get paid by brands" (§38.3): one glass card for Content Rewards, apart from the five platforms. It never joins the
 * "2 of 5 ready" ring, the count or the floating setup list. An API from before §38 (404): nothing here at all.
 */
export function CrCardPart() {
  const cr = useCr();
  const toast = useToast();
  const press = usePressState();
  if (cr.state === "missing" || cr.state === "loading") return null;
  // Try again shows it is trying; if it still can't load, a toast says why (the card's line alone would not change).
  async function retry() {
    await cr.reload();
    const now = crSnapshot();
    if (now.state !== "error" || now.data) return true;
    toast.error(now.error);
    return false;
  }
  const conn = cr.state === "ok" ? cr.data.connection : (cr.data?.connection ?? null);
  const n = crSetupCount(conn);
  const soon = cr.state === "soon";
  // GET /v1/contentrewards failed with nothing kept yet: say so honestly, never "Not started".
  const failed = cr.state === "error" && !conn;
  return (
    <section className="cr-part" aria-labelledby="cr-part-title">
      <h2 className="setup-part__title cr-part__title" id="cr-part-title">
        Get paid by brands
      </h2>
      <ul className="setup-cards lift-stagger" aria-label="Get paid by brands">
        <li className="setup-card-wrap glass">
          {soon ? (
            <div className="setup-card is-soon" data-help="cr-setup-card">
              <span className="setup-card__mark cr-mark" aria-hidden="true">
                <Icon name="coin" size={28} />
              </span>
              <span className="setup-card__text">
                <span className="setup-card__name">Content Rewards</span>
                <span className="setup-card__state">Coming soon</span>
              </span>
            </div>
          ) : failed ? (
            <>
              <div className="setup-card is-soon" data-cr="card" data-help="cr-setup-card">
                <span className="setup-card__mark cr-mark" aria-hidden="true">
                  <Icon name="coin" size={28} />
                </span>
                <span className="setup-card__text">
                  <span className="setup-card__name">Content Rewards</span>
                  <span className="setup-card__state" role="alert">
                    {CR_LOAD_FAILED}
                  </span>
                </span>
              </div>
              <p className="setup-card__skip" data-cr="retry">
                <Button size="md" variant="glass" icon="retry" act="retry" loading={press.state === "busy"} onClick={() => press.run(retry)}>
                  <PressLabel state={press.state}>Try again</PressLabel>
                </Button>
              </p>
            </>
          ) : (
            <A data-press="" href={CR_SETUP_PATH} className={`setup-card cr-setup-card${n === 3 ? " is-cr-ready" : ""}`} data-cr="card" data-help="cr-setup-card">
              <span className="setup-card__mark cr-mark" aria-hidden="true">
                <Icon name="coin" size={28} />
              </span>
              <span className="setup-card__text">
                <span className="setup-card__name">Content Rewards</span>
                <span className="setup-card__state">{crCardLine(conn, !!crBridge())}</span>
                {crSetupDone(conn) ? null : <span className="setup-card__time">About 10 minutes · Free</span>}
              </span>
              <ProgressRing value={n / 3} size={48} stroke={6} label="Content Rewards progress">
                {n === 3 ? <Icon name="check" size={18} /> : null}
              </ProgressRing>
              <Icon name="chevronRight" size={20} className="icon setup-card__go" />
            </A>
          )}
        </li>
      </ul>
    </section>
  );
}
