// "What works" (Statistics page): audiences, finish rate by clip length (views per clip while nothing reports a finish
// rate), views per clip by hook type, creators with their lift against the average and the top clips, each linking to
// its own numbers page.
import type { StatsGroup, StatsLearn, StatsTopClip } from "../../api/types.ts";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { A } from "../../components/ui.tsx";
import { MOMENT_LABEL, PLATFORM_LABEL } from "../../lib/format.ts";
import { fmtCount, fmtLift, fmtRate, fmtSeconds, liftTone } from "../../lib/statsView.ts";
import { Audiences } from "./Audiences.tsx";
import { SectionHead } from "./parts.tsx";

function Lift({ value }: { value: number | null }) {
  return <span className={`sx-lift is-${liftTone(value)}`}>{fmtLift(value)}</span>;
}

/** Bars for groups. `finish`: the finish rate with its clip count; else views per clip with the lift. */
function GroupBars({ title, groups, id, finish = false }: { title: string; groups: readonly StatsGroup[]; id: string; finish?: boolean }) {
  const value = (g: StatsGroup) => (finish ? g.completion : g.viewsPerClip);
  const top = Math.max(0, ...groups.map((g) => value(g) ?? 0));
  return (
    <div className="sx-block sx-groups">
      <h3 className="sx-sub" id={id}>
        {title}
      </h3>
      {groups.length ? (
        <ul className={`sx-gbars${finish ? " is-finish" : ""}`} aria-labelledby={id}>
          {groups.map((g) => {
            const v = value(g);
            return (
              <li key={g.key} className={`sx-gbar${v !== null && v === top && top > 0 ? " is-best" : ""}`}>
                <span className="sx-gbar__name">{g.label}</span>
                <span className="sx-gbar__track" aria-hidden="true">
                  <span className="sx-gbar__fill" style={{ inlineSize: v !== null && top > 0 ? `${Math.max(2, (v / top) * 100)}%` : 0 }} />
                </span>
                {finish ? (
                  <>
                    <span className="sx-gbar__num">{v === null ? "No data" : fmtRate(v)}</span>{" "}
                    <span className="sx-gbar__clips">
                      {v !== null && g.completionClips < g.clips ? `from ${g.completionClips} of ` : ""}
                      {g.clips} {g.clips === 1 ? "clip" : "clips"}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="sx-gbar__num">
                      {fmtCount(g.viewsPerClip)}
                      <span className="sr-only"> views per clip, {g.clips} clips, </span>
                    </span>
                    <Lift value={g.lift} />
                  </>
                )}
              </li>
            );
          })}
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

function TopClips({ clips }: { clips: readonly StatsTopClip[] }) {
  return (
    <div className="sx-block">
      <table className="sx-table sx-top">
        <caption className="sx-sub">Top clips</caption>
        <thead>
          <tr>
            <th scope="col">Clip</th>
            <th scope="col" className="sx-wide">
              Audience
            </th>
            <th scope="col" className="sx-xwide">
              Hook type
            </th>
            <th scope="col" className="is-num sx-xwide">
              Length
            </th>
            <th scope="col" className="is-num">
              Views
            </th>
            {["Hook rate", "Finish", "Shares", "Follows"].map((h) => (
              <th key={h} scope="col" className={`is-num ${h === "Follows" ? "sx-xwide" : "sx-wide"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {clips.map((c) => (
            <tr key={c.clipId}>
              <th scope="row">
                <A className="sx-top__link" href={`/clips/${encodeURIComponent(c.clipId)}`}>
                  <PlatformMark platform={c.platform} size={18} title={PLATFORM_LABEL[c.platform]} />
                  <span className="sx-top__text">
                    <span className="sx-top__hook">{c.hook}</span>
                    {c.creator ? <span className="sx-top__meta">{c.creator}</span> : null}
                  </span>
                </A>
              </th>
              <td className="sx-wide">{c.audience ?? "–"}</td>
              <td className="sx-xwide">{hookName(c) || "–"}</td>
              <td className="is-num sx-xwide">{fmtSeconds(c.durationSec)}</td>
              <td className="is-num">{fmtCount(c.views)}</td>
              <td className="is-num sx-wide">{fmtRate(c.hookRate)}</td>
              <td className="is-num sx-wide">{fmtRate(c.completion)}</td>
              <td className="is-num sx-wide">{fmtCount(c.shares)}</td>
              <td className="is-num sx-xwide">{fmtCount(c.followers)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LearnSection({ learn, onSaved }: { learn: StatsLearn; onSaved: () => void }) {
  const empty = !learn.byHook.length && !learn.byLength.length && !learn.byCreator.length && !learn.topClips.length;
  const finish = learn.byLength.some((g) => g.completion !== null);
  return (
    <section className="sx-card glass sx-learn" aria-labelledby="sx-learn-h" data-help="stats-learn">
      <SectionHead id="sx-learn-h" title="What works" />
      {empty ? (
        <p className="sx-none">Post a few clips and this fills in.</p>
      ) : (
        <>
          <Audiences learn={learn} onSaved={onSaved} />
          <div className="sx-learn__bars">
            <GroupBars id="sx-len-h" title={finish ? "Finish rate by clip length" : "Views per clip by length"} groups={learn.byLength} finish={finish} />
            <GroupBars id="sx-hook-h" title="Views per clip by hook type" groups={learn.byHook} />
          </div>
          {learn.byCreator.length ? (
            <div className="sx-block sx-creators-block">
              <table className="sx-table sx-stack sx-creators" role="table">
                <caption className="sx-sub">Creators</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    {["Creator", "Clips", "Views per clip", "vs average"].map((h, i) => (
                      <th key={h} scope="col" role="columnheader" className={i ? "is-num" : undefined}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {learn.byCreator.map((g) => (
                    <tr key={g.key} role="row">
                      <th scope="row" role="rowheader">
                        {g.label}
                      </th>
                      <td role="cell" className="is-num" data-label="Clips">
                        {g.clips}
                      </td>
                      <td role="cell" className="is-num" data-label="Per clip">
                        {fmtCount(g.viewsPerClip)}
                      </td>
                      <td role="cell" className={`is-num sx-lift is-${liftTone(g.lift)}`} data-label="vs average">
                        {fmtLift(g.lift)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {learn.topClips.length ? <TopClips clips={learn.topClips} /> : null}
        </>
      )}
    </section>
  );
}
