// "Journey" (Statistics page): seven steps from the first clip to growth, each with one question, one number, its
// target and a status chip (On track, Watch, No data). Four in a row on a computer, a tidy list on a phone.
import type { RefObject } from "react";
import type { StatsJourneyStep, StatsView } from "../../api/types.ts";
import { finishShare, JOURNEY, journeyNumber, orderedJourney, shareOfAds, STATE_LABEL } from "../../lib/statsView.ts";
import { Fold, SectionHead } from "./parts.tsx";

export function JourneySteps({ view, ref }: { view: StatsView; ref?: RefObject<HTMLElement | null> }) {
  const steps: readonly StatsJourneyStep[] = view.journey;
  const exact = { perform: finishShare(view), grow: shareOfAds(view) } as Partial<Record<StatsJourneyStep["key"], number | null>>;
  const list = orderedJourney(steps);
  const onTrack = list.filter((s) => s.state === "on_track").length;
  const tally = `${onTrack} of ${list.length} on track`;
  return (
    <section ref={ref} className="sx-card glass sx-journey" aria-labelledby="sx-journey-h" data-help="stats-journey">
      <SectionHead id="sx-journey-h" title="Journey" note={tally} />
      <ol className="sx-steps">
        {list.map((s, i) => {
          const copy = JOURNEY[s.key];
          return (
            <li key={s.key} className={`sx-step is-${s.state}`} data-step={s.key}>
              <span className="sx-step__title">
                <span className="sx-step__n">{i + 1}</span> {copy.title}
              </span>
              <span className="sx-step__q">{copy.question}</span>
              <span className="sx-step__num">{journeyNumber(s, exact[s.key])}</span>
              <span className="sx-step__measure">{copy.measure}</span>
              <span className="sx-step__target">Target {copy.target(s.target)}</span>
              <span className={`sx-chip is-${s.state}`}>{STATE_LABEL[s.state]}</span>
            </li>
          );
        })}
        {/* Fills the grid's last place; a phone's list has the same words in the heading. */}
        <li className="sx-step sx-step--sum" aria-hidden="true">
          <span className="sx-step__num">
            {onTrack} of {list.length}
          </span>
          <span className="sx-step__measure">on track</span>
        </li>
      </ol>
      <Fold>
        <p>Each step checks one number against a target. Watch means it is not there yet. No data means we cannot measure it yet.</p>
        <p>The last step needs an ads price: set one under Cost and value.</p>
      </Fold>
    </section>
  );
}
