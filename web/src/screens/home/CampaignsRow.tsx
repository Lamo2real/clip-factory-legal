// Home › Campaigns (docs/CONTRACTS.md §38.4, §39.1): one chip per Content Rewards campaign. A campaign ready for clips
// says "Make campaign clips" and opens the campaign way (`/?campaign={uuid}`) in one tap; every other chip shows its
// state and opens its card. With Content Rewards connected and no campaign yet, one chip "Add a campaign". Hidden when
// the API has no Content Rewards (404), while it is switched off (503) and when there is nothing to show. The
// campaign finder (§41.1) adds a first chip "3 new campaigns match" (the row shows for it alone too) and, when the
// row shows anyway, a last chip "Find campaigns"; both read the overview's `finder`, so Home makes no extra call.
import { useEffect, useState } from "react";
import type { NextStepKind } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { A, LinkButton } from "../../components/ui.tsx";
import { CAMPAIGNS_PATH, campaignPath, makeClipsPath, readyForClips, signedIn, useCr } from "../../lib/contentRewards.ts";
import { FIND_PATH, newChipText, useFinderSummary } from "../../lib/finder.ts";
import { plural } from "../../lib/format.ts";
import { ARRIVAL_MS, lift, liftAt, useArrival } from "../../lib/arrival.ts";
import { pixelCalm } from "../../lib/pixel.ts";
import { seenOnce } from "../../lib/seenOnce.ts";
import { BrandMark } from "../campaigns/bits.tsx";

const MAX_SHOWN = 8;
/** The round mark of an "add" or "find" chip: Z8, the size of a campaign's BrandMark (size={40}). */
const TILE_MARK = { width: "var(--z8)", height: "var(--z8)" } as const;
export const MAKE_CAMPAIGN_CLIPS = "Make campaign clips";
/** A joined campaign that can't make clips yet says what comes first on its chip, never only "You're in". */
export const FIRST_THING: Partial<Record<NextStepKind, string>> = {
  logo: "Add the logo first",
  rules_paste: "Rules missing",
  anyway: "Check it first",
  pick_video: "Pick a video",
};

/** The first-ever nudge (two small beats sideways) waits for the chips to land, then lasts two --t-move beats. */
export const NUDGE_MS = 720;

/**
 * The first time ever the row shows a chip to tap: once the chips have landed, the first one nudges sideways twice
 * ("tap me"), then rests for good (seenOnce "home-cr-nudge"). Off under calm motion.
 */
function useNudge(on: boolean): boolean {
  const [nudging, setNudging] = useState(false);
  useEffect(() => {
    if (!on || pixelCalm()) return;
    let stop: ReturnType<typeof setTimeout> | undefined;
    const start = setTimeout(() => {
      if (!seenOnce("home-cr-nudge")) return;
      setNudging(true);
      stop = setTimeout(() => setNudging(false), NUDGE_MS);
    }, ARRIVAL_MS);
    return () => {
      clearTimeout(start);
      if (stop) clearTimeout(stop);
    };
  }, [on]);
  return nudging;
}

export function CampaignsRow() {
  const cr = useCr();
  const finder = useFinderSummary();
  // The chips lift in one after another the first time they show (the glass chip itself lifts, never its <li>).
  const arriving = useArrival(cr.state === "ok");
  const nudging = useNudge(cr.state === "ok" && cr.data.campaigns.some(readyForClips));
  if (cr.state !== "ok") return null;
  const { campaigns, connection } = cr.data;
  // No chip and no change while he stopped it (`on: false`) or the overview has no `finder`.
  const finderOn = !!finder && finder.on;
  const fresh = finderOn && finder.started ? finder.newCount : 0;
  if (!campaigns.length && !signedIn(connection) && !fresh) return null;
  const shown = campaigns.slice(0, MAX_SHOWN);
  const anyReady = shown.some(readyForClips);
  // Each chip's place in the order, top to bottom.
  let at = 0;
  return (
    <section className="home-row cr-row" aria-labelledby="cr-row-title">
      <div className="home-row__intro">
        {/* No nowrap: the heading sits on top of its row at every width, and a narrow phone may wrap "campaigns." */}
        <h2 className="display-2" id="cr-row-title">
          Your campaigns
        </h2>
        <p className="muted">
          {anyReady ? "Tap a campaign to make clips for it." : campaigns.length ? `${plural(campaigns.length, "campaign")} on Content Rewards.` : "Get paid by brands for your clips."}
        </p>
        <LinkButton href={CAMPAIGNS_PATH} size="sm" icon="layers" iconAfter="chevronRight">
          See them all
        </LinkButton>
      </div>
      <ul className="cr-row__list" aria-label="Your campaigns">
        {fresh > 0 ? (
          <li>
            <A href={FIND_PATH} data-press="" className={`cr-row-chip glass tap is-add is-find${lift(arriving, at)}`} style={liftAt(at++)} data-help="cr-finder-entry">
              <span className="cr-brand cr-brand--letter" aria-hidden="true" style={TILE_MARK}>
                <Icon name="search" size={20} />
              </span>
              <span className="cr-row-chip__text">
                <span className="cr-row-chip__name">{newChipText(fresh)}</span>
              </span>
            </A>
          </li>
        ) : null}
        {shown.map((c) => {
          const ready = readyForClips(c);
          const joined = c.membership === "in" || c.membership === "manual";
          const first = !ready && joined && c.nextStepKind ? FIRST_THING[c.nextStepKind] : undefined;
          return (
            <li key={c.campaignId}>
              <A
                href={ready ? makeClipsPath(c.campaignId) : campaignPath(c.campaignId)}
                data-press=""
                className={`cr-row-chip glass tap${c.membership === "in" || c.membership === "manual" ? " is-in" : ""}${ready ? " is-ready" : ""}${ready && nudging && c === shown.find(readyForClips) ? " is-nudging" : ""}${lift(arriving, at)}`}
                style={liftAt(at++)}
                data-campaign={c.campaignId}
              >
                <BrandMark name={c.brand || c.name} url={c.brandPictureUrl} size={40} />
                <span className="cr-row-chip__text">
                  <span className="cr-row-chip__name user-text clamp-1">{c.name}</span>
                  <span className="cr-row-chip__state">
                    {ready ? (
                      <>
                        <Icon name="scissors" size={14} /> {MAKE_CAMPAIGN_CLIPS}
                      </>
                    ) : first ? (
                      first
                    ) : c.celebrate === "in" ? (
                      "You're in!"
                    ) : (
                      c.chip
                    )}
                  </span>
                </span>
              </A>
            </li>
          );
        })}
        {!campaigns.length && signedIn(connection) ? (
          <li>
            <A href={CAMPAIGNS_PATH} data-press="" className={`cr-row-chip glass tap is-add${lift(arriving, at)}`} style={liftAt(at++)}>
              <span className="cr-brand cr-brand--letter" aria-hidden="true" style={TILE_MARK}>
                <Icon name="plus" size={20} />
              </span>
              <span className="cr-row-chip__text">
                <span className="cr-row-chip__name">Add a campaign</span>
              </span>
            </A>
          </li>
        ) : null}
        {finderOn && !fresh && campaigns.length ? (
          <li>
            <A href={FIND_PATH} data-press="" className={`cr-row-chip glass tap is-add is-find${lift(arriving, at)}`} style={liftAt(at++)}>
              <span className="cr-brand cr-brand--letter" aria-hidden="true" style={TILE_MARK}>
                <Icon name="search" size={20} />
              </span>
              <span className="cr-row-chip__text">
                <span className="cr-row-chip__name">Find campaigns</span>
              </span>
            </A>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
