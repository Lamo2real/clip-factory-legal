// Clip page › Best time to post and Your weeks (docs/CONTRACTS.md §84). Both are the owner's whole account, not this
// clip: the best hour per app from day-7 views, and the weekly totals the daily run keeps for good. Only advice:
// auto-posting keeps the owner's own times, and the fold says so.
import { useId } from "react";
import { api } from "../../api/index.ts";
import type { NumbersView } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL, plural } from "../../lib/format.ts";
import { useLoad } from "../../lib/hooks.ts";
import { compact, full } from "../../lib/metrics.ts";
import { bestRows, weekBars } from "./numbers.ts";
import "../../styles/clip-numbers.css";

export function ClipNumbers() {
  const { data } = useLoad<NumbersView>(() => api().getNumbers(), "", "numbers");
  if (!data) return null;
  return (
    <>
      <BestTimes view={data} />
      <WeekHistory view={data} />
    </>
  );
}

export function BestTimes({ view }: { view: NumbersView }) {
  const id = useId();
  const rows = bestRows(view);
  if (!rows.length) return null;
  return (
    <section className="perf-num glass" aria-labelledby={`${id}-t`} data-help="clip-best-time">
      <h2 className="perf-num__title" id={`${id}-t`}>
        Best time to post
      </h2>
      <ul className="perf-num__list">
        {rows.map((r) => (
          <li key={r.platform} className="perf-num__row" data-platform={r.platform}>
            <span className={`money-card__mark is-${r.platform}`} aria-hidden="true">
              <PlatformMark platform={r.platform} size={16} />
            </span>
            <span className="perf-num__text">
              <strong>{PLATFORM_LABEL[r.platform]}:</strong>{" "}
              {r.hour ? (
                <>
                  <span className="perf-num__hour">about {r.hour}</span>
                  {r.lift ? <span className="perf-num__fine"> · {r.lift}× your usual views</span> : null}
                </>
              ) : (
                <span className="muted">{plural(r.needed, "more post")} to know</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <details className="cr-fold perf-num__fold">
        <summary className="cr-fold__q">
          <Icon name="info" size={18} />
          <span>How it works</span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        <div className="cr-fold__body">
          <p>The hour your clips got the most views 7 days after posting, from the last 90 days. In your own time.</p>
          <p>Only a tip. Auto-posting keeps the times you set.</p>
        </div>
      </details>
    </section>
  );
}

export function WeekHistory({ view, now = Date.now() }: { view: NumbersView; now?: number }) {
  const id = useId();
  const bars = weekBars(view.weeks, now);
  if (!bars.length) return null;
  return (
    <section className="perf-num glass" aria-labelledby={`${id}-t`} data-help="clip-weeks">
      <h2 className="perf-num__title" id={`${id}-t`}>
        Your weeks
      </h2>
      <ol className="perf-weeks" aria-label="Views of the clips posted each week">
        {bars.map((b) => (
          <li key={b.week} className={`perf-weeks__week${b.current ? " is-now" : ""}`}>
            <span className="perf-weeks__num" aria-hidden="true">
              {compact(b.views)}
            </span>
            <span className="perf-weeks__track" aria-hidden="true">
              <span
                className="perf-weeks__bar"
                style={{
                  blockSize: `${Math.max(4, Math.round(b.share * 100))}%`,
                }}
              />
            </span>
            <span className="perf-weeks__label" aria-hidden="true">
              {b.current ? "Now" : b.label}
            </span>
            <span className="sr-only">
              {b.current ? "This week" : `Week of ${b.label}`}: {full(b.views)} views from {plural(b.posts, "post")}
            </span>
          </li>
        ))}
      </ol>
      <p className="perf-num__fine">Views of the clips posted each week. Kept for good.</p>
    </section>
  );
}
