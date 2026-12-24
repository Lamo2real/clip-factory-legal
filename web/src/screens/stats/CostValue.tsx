// "Cost and value" (Statistics page): what 1,000 views cost us next to what ads would cost, what ads would cost for
// all our views (without an ads price there is nothing to compare: only our figure and the way to set one), views per hour of source video, clips posted of made and the editing time saved. AI cost and the ads
// price are both USD and never converted. The prices (also per country) are edited in the fold.
import type { StatsBenchmarks, StatsEfficiency } from "../../api/types.ts";
import { Button } from "../../components/ui.tsx";
import { fmtAgainst, fmtCount, fmtMinutes, fmtRate, fmtUsd } from "../../lib/statsView.ts";
import { Benchmarks } from "./Benchmarks.tsx";
import { Fold, openPrices, PRICES_ID, SectionHead } from "./parts.tsx";

export function CostValue({ eff, shareTarget, benchmarks, countries, onSaved }: { eff: StatsEfficiency; shareTarget: number; benchmarks: StatsBenchmarks; countries: readonly string[]; onSaved: () => void }) {
  const noAds = eff.paidPer1000Usd === null;
  const ours = eff.costPer1000Usd;
  const ads = eff.paidPer1000Usd;
  // The two bars "ours vs ads": both against the larger, so the shorter one shows how much cheaper.
  const top = Math.max(ours ?? 0, ads ?? 0);
  const width = (v: number) => `${top > 0 ? Math.max(0.02, v / top) * 100 : 0}%`;
  const share = ours !== null && ads !== null && ads > 0 ? ours / ads : null;
  return (
    <section className="sx-card glass sx-cost" aria-labelledby="sx-cost-h" data-help="stats-cost">
      <SectionHead id="sx-cost-h" title="Cost and value" note="In US dollars" />
      <div className="sx-cost__grid">
        <div className={`sx-tile sx-tile--vs${noAds ? " is-alone" : ""}`}>
          <span className="sx-tile__label">Per 1,000 views</span>
          {noAds ? (
            <>
              <span className="sx-tile__num">{ours === null ? "No data" : fmtUsd(ours)}</span>
              <span className="sx-tile__hint">Our AI cost</span>
              <Button size="sm" className="sx-vs__set" onClick={openPrices}>
                Set ads price
              </Button>
            </>
          ) : (
            <div className="sx-vs" role="list">
              {(
                [
                  ["Ours", "is-ours", ours],
                  ["Ads", "is-ads", ads],
                ] as const
              ).map(([name, cls, value]) => (
                <div key={name} className="sx-vs__row" role="listitem">
                  <span className="sx-vs__name">{name}</span>
                  <span className="sx-vs__track" aria-hidden="true">
                    <span className={`sx-vs__bar ${cls}`} style={{ inlineSize: value === null ? 0 : width(value) }} />
                  </span>
                  <span className="sx-vs__num">{fmtUsd(value)}</span>
                </div>
              ))}
            </div>
          )}
          {share !== null ? <span className="sx-tile__hint">{share <= 1 ? `Ours is ${fmtAgainst(share, shareTarget, "lower")} of the ads price` : "Ads are cheaper right now"}</span> : null}
        </div>
        <div className={`sx-tile sx-tile--ads${noAds ? " sx-noprint" : ""}`}>
          <span className="sx-tile__label">What ads would cost</span>
          <span className="sx-tile__num">{noAds ? "Not set" : fmtUsd(eff.paidEquivalentUsd)}</span>
          {!noAds && eff.paidEquivalentUsd !== null ? <span className="sx-tile__hint">For {fmtCount(eff.costViews)} views with a known cost</span> : null}
          <span className="sx-tile__hint">{eff.aiDollars === null ? "AI cost not known" : `We spent ${fmtUsd(eff.aiDollars)} on AI`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">Views per source hour</span>
          <span className="sx-tile__num">{fmtCount(eff.viewsPerSourceHour)}</span>
          <span className="sx-tile__hint">{eff.sourceHours === null ? "No video yet" : `${fmtCount(Math.round(eff.sourceHours * 10) / 10)} h of long video`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">New clips posted</span>
          <span className="sx-tile__num">
            {eff.clipsPublished.toLocaleString("en")} <span className="sx-tile__of">of&nbsp;{eff.clipsMade.toLocaleString("en")}</span>
          </span>
          <span className="sx-tile__hint">{eff.publishedShare === null ? "No new clips this period" : `${fmtRate(eff.publishedShare)} of clips made this period`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">Editing time saved</span>
          <span className="sx-tile__num">{fmtMinutes(eff.editingMinutesSaved)}</span>
          <span className="sx-tile__hint">About {eff.minutesPerClip} min a new clip</span>
        </div>
      </div>
      <Fold id={PRICES_ID} q="Change prices and time">
        <p>Ads price: what an ad network would charge for 1,000 views. Editing time is a guess per clip.</p>
        <Benchmarks key={JSON.stringify(benchmarks)} current={benchmarks} countries={countries} onSaved={onSaved} />
      </Fold>
    </section>
  );
}
