// "Cost and value" (Stats page, section 4): what 1,000 views cost us next to what ads would cost, what ads would cost
// for all our views, views per hour of source video, clips posted of made and the editing time saved. AI cost and the
// ads price are both USD and never converted. Without an ads price the tiles say "Set a benchmark".
import type { StatsBenchmarks, StatsEfficiency } from "../../api/types.ts";
import { fmtCount, fmtMinutes, fmtRate, fmtUsd } from "../../lib/statsView.ts";
import { Benchmarks } from "./Benchmarks.tsx";
import { Fold, SectionHead } from "./parts.tsx";

export function CostValue({ eff, benchmarks, onSaved }: { eff: StatsEfficiency; benchmarks: StatsBenchmarks; onSaved: () => void }) {
  const noAds = eff.paidPer1000Usd === null;
  const ours = eff.costPer1000Usd;
  const ads = eff.paidPer1000Usd;
  // The two bars "ours vs ads": both against the larger, so the shorter one shows how much cheaper.
  const top = Math.max(ours ?? 0, ads ?? 0);
  const oursW = top > 0 && ours !== null ? Math.max(0.02, ours / top) : 0;
  const adsW = top > 0 && ads !== null ? Math.max(0.02, ads / top) : 0;
  return (
    <section className="sx-card glass sx-cost" aria-labelledby="sx-cost-h" data-help="stats-cost">
      <SectionHead id="sx-cost-h" title="Cost and value" note="USD" />
      <div className="sx-cost__grid">
        <div className="sx-tile sx-tile--wide">
          <span className="sx-tile__label">Per 1,000 views</span>
          <div className="sx-vs" role="list">
            <div className="sx-vs__row" role="listitem">
              <span className="sx-vs__name">Ours</span>
              <span className="sx-vs__track" aria-hidden="true">
                <span className="sx-vs__bar is-ours" style={{ inlineSize: `${oursW * 100}%` }} />
              </span>
              <span className="sx-vs__num">{fmtUsd(ours)}</span>
            </div>
            <div className="sx-vs__row" role="listitem">
              <span className="sx-vs__name">Ads</span>
              <span className="sx-vs__track" aria-hidden="true">
                <span className="sx-vs__bar is-ads" style={{ inlineSize: `${adsW * 100}%` }} />
              </span>
              <span className="sx-vs__num">{noAds ? "Not set" : fmtUsd(ads)}</span>
            </div>
          </div>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">What ads would cost</span>
          <span className="sx-tile__num">{noAds ? "Set a benchmark" : fmtUsd(eff.paidEquivalentUsd)}</span>
          <span className="sx-tile__hint">{eff.aiDollars === null ? "AI cost not known" : `We spent ${fmtUsd(eff.aiDollars)}`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">Views per source hour</span>
          <span className="sx-tile__num">{fmtCount(eff.viewsPerSourceHour)}</span>
          <span className="sx-tile__hint">{eff.sourceHours === null ? "No video yet" : `${fmtCount(Math.round(eff.sourceHours * 10) / 10)} h of video`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">Clips posted</span>
          <span className="sx-tile__num">
            {eff.clipsPublished.toLocaleString("en")} <span className="sx-tile__of">of {eff.clipsMade.toLocaleString("en")}</span>
          </span>
          <span className="sx-tile__hint">{eff.publishedShare === null ? "None made yet" : `${fmtRate(eff.publishedShare)} posted`}</span>
        </div>
        <div className="sx-tile">
          <span className="sx-tile__label">Editing time saved</span>
          <span className="sx-tile__num">{fmtMinutes(eff.editingMinutesSaved)}</span>
          <span className="sx-tile__hint">About {eff.minutesPerClip} min a clip</span>
        </div>
      </div>
      <Fold q="Change the benchmarks">
        <p>Ads price: what you would pay an ad network for 1,000 views. Editing time is a guess per clip. Both are yours to set.</p>
        <Benchmarks key={`${benchmarks.paidPer1000Usd}-${benchmarks.editMinutesPerClip}`} current={benchmarks} onSaved={onSaved} />
      </Fold>
    </section>
  );
}
