// "Journey" (Stats page, section 6): seven steps from the first clip to growth, each with one question, one number,
// its target and a one-word status chip (On track, Watch, No data).
import type { RefObject } from "react";
import type { StatsJourneyStep } from "../../api/types.ts";
import { JOURNEY, orderedJourney, STATE_LABEL } from "../../lib/statsView.ts";
import { Fold, SectionHead } from "./parts.tsx";

export function JourneySteps({ steps, ref }: { steps: readonly StatsJourneyStep[]; ref?: RefObject<HTMLElement | null> }) {
  const list = orderedJourney(steps);
  const onTrack = list.filter((s) => s.state === "on_track").length;
  return (
    <section ref={ref} className="sx-card glass sx-journey" aria-labelledby="sx-journey-h" data-help="stats-journey">
      <SectionHead id="sx-journey-h" title="Journey" note={`${onTrack} of ${list.length} on track`} />
      <ol className="sx-steps">
        {list.map((s, i) => {
          const copy = JOURNEY[s.key];
          return (
            <li key={s.key} className={`sx-step is-${s.state}`} data-step={s.key}>
              <span className="sx-step__n" aria-hidden="true">
                {i + 1}
              </span>
              <span className="sx-step__body">
                <span className="sx-step__title">{copy.title}</span>
                <span className="sx-step__q">{copy.question}</span>
              </span>
              <span className="sx-step__fig">
                <span className="sx-step__num">{s.value === null ? "–" : copy.format(s.value)}</span>
                <span className="sx-step__target">Target {copy.target(s.target)}</span>
              </span>
              <span className={`sx-chip is-${s.state}`}>{STATE_LABEL[s.state]}</span>
            </li>
          );
        })}
      </ol>
      <Fold>
        <p>Each step checks one number against a target. Watch means it is not there yet. No data means we cannot measure it yet.</p>
        <p>Cheaper than ads needs an ads price: set one under Cost and value.</p>
      </Fold>
    </section>
  );
}
