// "What works" (Stats page, section 5): views per clip by hook type and by length as bars, creators with their lift
// against the average (green up, red down) and the top clips, each linking to its own numbers page.
import type { StatsGroup, StatsLearn, StatsTopClip } from "../../api/types.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { A } from "../../components/ui.tsx";
import { MOMENT_LABEL, PLATFORM_LABEL } from "../../lib/format.ts";
import { fmtCount, fmtLift, fmtRate, fmtSeconds, groupShares, liftTone } from "../../lib/statsView.ts";
import { Fold, SectionHead } from "./parts.tsx";

function Lift({ value }: { value: number | null }) {
  const tone = liftTone(value);
  return <span className={`sx-lift is-${tone}`}>{fmtLift(value)}</span>;
}

function GroupBars({ title, groups, id }: { title: string; groups: readonly StatsGroup[]; id: string }) {
  const shares = groupShares(groups);
  const best = groups.reduce((b, g, i) => (g.viewsPerClip > (groups[b]?.viewsPerClip ?? -1) ? i : b), 0);
  return (
    <div className="sx-groups">
      <h3 className="sx-sub" id={id}>
        {title}
      </h3>
      {groups.length ? (
        <ul className="sx-gbars" aria-labelledby={id}>
          {groups.map((g, i) => (
            <li key={g.key} className={`sx-gbar${i === best ? " is-best" : ""}`}>
              <span className="sx-gbar__name">{g.label}</span>
              <span className="sx-gbar__track" aria-hidden="true">
                <span className="sx-gbar__fill" style={{ inlineSize: `${Math.max(2, shares[i]! * 100)}%`, ["--i" as string]: i }} />
              </span>
              <span className="sx-gbar__num">
                {fmtCount(g.viewsPerClip)}
                <span className="sr-only"> views per clip, {g.clips} clips, </span>
              </span>
              <Lift value={g.lift} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="sx-none">No clips yet</p>
      )}
    </div>
  );
}

function hookName(c: StatsTopClip): string {
  return c.momentType && c.momentType in MOMENT_LABEL ? MOMENT_LABEL[c.momentType as keyof typeof MOMENT_LABEL] : "";
}

export function LearnSection({ learn }: { learn: StatsLearn }) {
  const empty = !learn.byHook.length && !learn.byLength.length && !learn.byCreator.length && !learn.topClips.length;
  return (
    <section className="sx-card glass sx-learn" aria-labelledby="sx-learn-h" data-help="stats-learn">
      <SectionHead id="sx-learn-h" title="What works" note="Views per clip" />
      {empty ? (
        <p className="sx-none">Post a few clips and this fills in.</p>
      ) : (
        <>
          <div className="sx-learn__bars">
            <GroupBars id="sx-hook-h" title="Hook type" groups={learn.byHook} />
            <GroupBars id="sx-len-h" title="Length" groups={learn.byLength} />
          </div>
          {learn.byCreator.length ? (
            <div className="sx-table-wrap">
              <table className="sx-table">
                <caption className="sx-sub">Creators</caption>
                <thead>
                  <tr>
                    <th scope="col">Creator</th>
                    <th scope="col" className="is-num">
                      Clips
                    </th>
                    <th scope="col" className="is-num">
                      Per clip
                    </th>
                    <th scope="col" className="is-num">
                      Lift
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {learn.byCreator.map((g) => (
                    <tr key={g.key}>
                      <th scope="row">{g.label}</th>
                      <td className="is-num">{g.clips}</td>
                      <td className="is-num">{fmtCount(g.viewsPerClip)}</td>
                      <td className="is-num">
                        <Lift value={g.lift} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {learn.topClips.length ? (
            <div className="sx-table-wrap">
              <table className="sx-table sx-top">
                <caption className="sx-sub">Top clips</caption>
                <thead>
                  <tr>
                    <th scope="col">Clip</th>
                    <th scope="col" className="is-num">
                      Views
                    </th>
                    <th scope="col" className="is-num sx-hide-narrow">
                      Hook
                    </th>
                    <th scope="col" className="is-num sx-hide-narrow">
                      Finish
                    </th>
                    <th scope="col" className="is-num sx-hide-narrow">
                      Shares
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {learn.topClips.map((c) => (
                    <tr key={c.clipId}>
                      <th scope="row">
                        <A className="sx-top__link" href={`/clips/${encodeURIComponent(c.clipId)}`}>
                          <PlatformMark platform={c.platform} size={18} title={PLATFORM_LABEL[c.platform]} />
                          <span className="sx-top__text">
                            <span className="sx-top__hook">{c.hook}</span>
                            <span className="sx-top__meta">{[c.creator, hookName(c), c.durationSec !== null ? fmtSeconds(c.durationSec) : ""].filter(Boolean).join(" · ")}</span>
                          </span>
                        </A>
                      </th>
                      <td className="is-num">{fmtCount(c.views)}</td>
                      <td className="is-num sx-hide-narrow">{fmtRate(c.hookRate)}</td>
                      <td className="is-num sx-hide-narrow">{fmtRate(c.completion)}</td>
                      <td className="is-num sx-hide-narrow">{fmtCount(c.shares)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
      <Fold>
        <p>Each bar is the average views per clip for that kind of clip. Lift compares it with your overall average.</p>
        <p>There is no audience data yet: add audiences later.</p>
      </Fold>
    </section>
  );
}
