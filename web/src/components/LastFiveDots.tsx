// The 5 dots under the views number (docs/CONTRACTS.md §85): one per last posted clip, newest on the left. Bright: it
// did well (at or above the median of the last 30 days); dim: below. No posts: the row stays, empty and silent.
import type { LastFive } from "../api/types.ts";
import { lastFiveLabel } from "../lib/lastFive.ts";

export function LastFiveDots({ dots }: { dots: LastFive[] }) {
  if (!dots.length) return <span className="stat__dots" aria-hidden="true" />;
  const label = lastFiveLabel(dots);
  return (
    <span className="stat__dots" role="img" aria-label={label} title={label}>
      {dots.map((d) => (
        <span key={d.clipId} className={d.good ? undefined : "is-dim"} />
      ))}
    </span>
  );
}
