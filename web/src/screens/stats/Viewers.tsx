// "Where your viewers are" (Statistics page, §123): the country with the most viewers, the top countries over all
// platforms, then each platform's own top three. The server ranks and weighs; a platform that gives apps no countries
// says so instead of a guess.
import type { StatsViewers, StatsViewersPlatform } from "../../api/types.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { countryName, fmtRate } from "../../lib/statsView.ts";
import { Coverage, Fold, SectionHead } from "./parts.tsx";

const TOTAL_ROWS = 5;
const PLACE_ROWS = 3;

const BASIS: Record<NonNullable<StatsViewersPlatform["basis"]>, string> = {
  views: "By views",
  reached: "By people reached",
  engaged: "By people who reacted",
  watched: "By time watched",
  followers: "By followers",
};

function Place({ place }: { place: StatsViewersPlatform }) {
  const name = PLATFORM_LABEL[place.platform];
  return (
    <li className="sx-vw__place" data-platform={place.platform}>
      <span className="sx-vw__name">
        <PlatformMark platform={place.platform} size={18} />
        {name}
      </span>
      {place.state === "ok" ? (
        <>
          <ol className="sx-vw__list">
            {place.rows.slice(0, PLACE_ROWS).map((r) => (
              <li key={r.country}>
                <span>{countryName(r.country)}</span>
                <span>{fmtRate(r.share)}</span>
              </li>
            ))}
          </ol>
          {place.basis ? <span className="sx-vw__small">{BASIS[place.basis]}</span> : null}
        </>
      ) : (
        <span className="sx-vw__small">{place.state === "waiting" ? "No countries yet" : `${name} doesn't share countries`}</span>
      )}
    </li>
  );
}

export function Viewers({ data }: { data: StatsViewers }) {
  const { total, platforms } = data;
  const first = total?.rows[0];
  const top = first?.share ?? 0;
  const part = total && total.viewsCovered !== null && total.viewsCovered < 0.995 ? ` It covers ${fmtRate(total.viewsCovered)} of your views.` : "";
  // Followers are never called viewers: the total says when some, or all, of it is followers.
  const followers = platforms.filter((p) => p.basis === "followers" && total?.coverage.includes(p.platform)).length;
  const who = !total || followers === 0 ? "viewers" : followers === total.coverage.length ? "followers" : "viewers and followers";
  const shown = platforms.filter((p) => p.state === "ok");
  const onlyFollowers = shown.length > 0 && shown.every((p) => p.basis === "followers");
  return (
    <section className="sx-card glass sx-vw" aria-labelledby="sx-vw-h" data-help="stats-viewers">
      <SectionHead id="sx-vw-h" title={onlyFollowers ? "Where your followers are" : "Where your viewers are"} note={total ? <Coverage platforms={total.coverage} /> : undefined} />
      {total && first ? (
        <div className="sx-vw__grid">
          <div className="sx-vw__first">
            <span className="sx-vw__small">{who === "followers" ? "Most followers" : who === "viewers" ? "Most viewers" : "Most people"}</span>
            <p className="sx-vw__top">{countryName(first.country)}</p>
            <span className="sx-vw__small">{fmtRate(first.share)} of {who}, all platforms together</span>
          </div>
          <ol className="sx-vw__rows" aria-label="All platforms together">
            {total.rows.slice(0, TOTAL_ROWS).map((r) => (
              <li key={r.country} className="sx-vw__row">
                <span>{countryName(r.country)}</span>
                <span className="sx-vw__track" aria-hidden="true">
                  <span className="sx-vw__bar" style={{ inlineSize: `${top > 0 ? (r.share / top) * 100 : 0}%` }} />
                </span>
                <span className="sx-vw__num">{fmtRate(r.share)}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <ul className="sx-vw__places" aria-label="Each platform">
        {platforms.map((p) => (
          <Place key={p.platform} place={p} />
        ))}
      </ul>
      <Fold>
        <p>
          Read once a day, for about the last {data.days} days. All together is an estimate: each platform counts as much as its views.{part}
        </p>
        <p>Instagram and Facebook share countries only when at least 100 people are counted. For TikTok, look in TikTok Studio under Analytics.</p>
      </Fold>
    </section>
  );
}
