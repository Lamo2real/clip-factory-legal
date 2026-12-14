// Home › Your money (docs/CONTRACTS.md §25.7): the money apps reported this month (one line per currency, each tagged
// as that app's estimate), or "No money yet. Here's how close you are" with the bar nearest its goal. A failed load
// simply hides it (Home's own lists still show). Celebrations play here too, once each. "Connect an app…" never stands
// for skipped places only (rule S): with nothing connected and every app skipped, there is no tile.
import { useEffect, useRef, useState } from "react";
import type { MoneyGoal, MoneyView, Platform } from "../../api/types.ts";
import { DoneTick } from "../../components/DoneTick.tsx";
import { Roll } from "../../components/Roll.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { LinkButton } from "../../components/ui.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { fraction, goalText, nearestGoal } from "../../lib/money.ts";
import { DASH_PATH } from "../../lib/moneyDash.ts";
import { useMoney } from "../../lib/useMoney.ts";
import { lift, useArrival } from "../../lib/arrival.ts";
import { MonthLines } from "../settings/MoneyBranch.tsx";

/**
 * What the tile says under its title, for the tests. null: nothing is connected and every app is skipped, so the
 * only thing to say would be a reminder of places he chose to leave out, and the tile does not show.
 */
export function moneyTileLine(view: MoneyView, skipped: readonly Platform[] = []): string | null {
  if (view.thisMonth.length) return "Money the apps reported this month.";
  if (view.platforms.every((c) => c.state === "not_connected"))
    return view.platforms.some((c) => !skipped.includes(c.platform)) ? "Connect an app to see how close you are to getting paid." : null;
  return "No money yet. Here's how close you are.";
}

const NO_SKIPS: readonly Platform[] = [];

/** The bar grows in once a session (the first Home of the visit); after that it simply stands at its value. */
export const MONEY_GREW_KEY = "cf.moneyGrew";
/** How long a goal he just reached stays on the tile, full, with its drawn tick, before the next nearest shows. */
export const GOAL_CROSSED_MS = 2400;

function growsNow(): boolean {
  try {
    if (sessionStorage.getItem(MONEY_GREW_KEY)) return false;
    sessionStorage.setItem(MONEY_GREW_KEY, "1");
  } catch {
    // No storage (a private window): it grows each time, as before.
  }
  return true;
}

type Near = { platform: Platform; goal: MoneyGoal };

/**
 * The goal the tile showed last time, when it is now reached: kept on the tile a moment, full, so the win is seen
 * where the bar was (§79 H7). Null otherwise.
 */
function useCrossed(view: MoneyView | null, near: Near | null): Near | null {
  const last = useRef<Near | null>(null);
  const [crossed, setCrossed] = useState<Near | null>(null);
  useEffect(() => {
    const was = last.current;
    if (near) last.current = near;
    if (!was || !view) return;
    const card = view.platforms.find((c) => c.platform === was.platform);
    const now = card ? [...card.goals, ...card.more].find((g) => g.key === was.goal.key) : undefined;
    if (now?.reached && !was.goal.reached) {
      setCrossed({ platform: was.platform, goal: now });
      last.current = null;
    }
  }, [view, near]);
  useEffect(() => {
    if (!crossed) return;
    const t = setTimeout(() => setCrossed(null), GOAL_CROSSED_MS);
    return () => clearTimeout(t);
  }, [crossed]);
  return crossed;
}

/** `skipped`: the skipped places (Settings.setupSkipped, Home passes them). */
export function MoneyTile({ skipped = NO_SKIPS }: { skipped?: readonly Platform[] }) {
  const { data } = useMoney();
  const line = data ? moneyTileLine(data, skipped) : null;
  // The tile's glass lifts into place the first time it shows.
  const arriving = useArrival(!!data && line !== null);
  const [grows] = useState(growsNow);
  const nearNow = data && !data.thisMonth.length ? nearestGoal(data.platforms) : null;
  const crossed = useCrossed(data, nearNow);
  const end = useRef<HTMLSpanElement>(null);
  const crossedKey = crossed ? `${crossed.platform}-${crossed.goal.key}` : null;
  useEffect(() => {
    if (crossedKey) celebrate(end.current, { size: "big", once: `money-goal-${crossedKey}` });
  }, [crossedKey]);
  if (!data || line === null) return null;
  const near = crossed ?? nearNow;
  const pct = near ? (crossed ? 100 : Math.round(fraction(near.goal) * 100)) : 0;
  return (
    <section className="home-row money-tile" aria-labelledby="money-title" data-help="home-money">
      <div className="home-row__intro">
        <h2 className="display-2" id="money-title">
          Your <em>money</em>.
        </h2>
        <p className="muted">{line}</p>
        <LinkButton href={DASH_PATH} size="sm" icon="coin" iconAfter="chevronRight">
          See money
        </LinkButton>
      </div>
      <div className={`money-tile__body glass${lift(arriving)}`}>
        {data.thisMonth.length ? (
          <MonthLines view={data} />
        ) : near ? (
          <div className="money-tile__near" data-near={near.platform}>
            <p className="money-tile__near-line">
              <span className={`money-card__mark is-${near.platform}`} aria-hidden="true">
                <PlatformMark platform={near.platform} size={16} />
              </span>
              <span>
                <strong>{PLATFORM_LABEL[near.platform]}:</strong> <Roll n={near.goal.current} text={goalText(near.goal)} pop />
              </span>
            </p>
            <span className="money-tile__track">
              <span className={`money-bar${grows ? "" : " money-bar--still"}`} role="progressbar" aria-label={goalText(near.goal)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <span className="money-bar__fill" style={{ inlineSize: `${pct}%` }} />
              </span>
              <span className="money-tile__tip" ref={end} style={{ insetInlineStart: `${pct}%` }} aria-hidden="true">
                {crossed ? <DoneTick size={20} /> : null}
              </span>
            </span>
          </div>
        ) : (
          <p className="muted">Each app's card shows where to look.</p>
        )}
      </div>
    </section>
  );
}
