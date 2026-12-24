// "What the words mean" (Statistics page): the nine words in plain English, as this app counts them. Printed in full.
import { Fold } from "./parts.tsx";

export const DEFINITIONS: readonly (readonly [string, string])[] = [
  ["Hook rate", "How many are still watching after 3 seconds. YouTube, Facebook and Instagram report it."],
  ["Finish rate", "How many watch a clip to the end. YouTube, Facebook and X report it."],
  ["Engagement", "Likes, comments, shares and saves, divided by views."],
  ["Share rate", "Shares divided by views. Shares bring new people."],
  ["Link clicks", "Clicks on a link divided by views. Only X reports it."],
  ["Cost per 1,000 views", "All AI cost of videos started or used this period, divided by the views of this period's clips, in thousands. Editing time and salaries are not in it."],
  ["What ads would cost", "Those same views, divided by 1,000, times the ads price you set."],
  ["Views per source hour", "Views of this period's clips, divided by the hours of all long video started or used this period."],
  ["vs average", "Views per clip for one audience, creator or group, compared with all clips."],
];

export function Definitions({ printing }: { printing: boolean }) {
  return (
    <section className="sx-card glass sx-words" aria-label="What the words mean">
      <h2 className="sx-head__title sx-print-only">What the words mean</h2>
      <Fold q="What the words mean" open={printing || undefined}>
        <dl className="sx-defs">
          {DEFINITIONS.map(([term, meaning]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      </Fold>
    </section>
  );
}
