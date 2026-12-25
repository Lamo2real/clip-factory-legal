// "If you were monetized" (Statistics page, §122): what the period's views would have made in each platform's payout
// program. A hypothetical the owner asked for: the server works it all out, this only formats it, it is always called
// an estimate, never sits beside real money and is left out of the printed handout.
import type { StatsIfMonetized, StatsIfRange, StatsIfRow } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { A } from "../../components/ui.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { Fold, SectionHead, SERIES } from "./parts.tsx";

const NOTE: Record<NonNullable<StatsIfRow["note"]>, string> = { invite_only: "Invite only", not_in_country: "Not open in Sweden" };

/** US dollars: cents under $100, whole dollars above, and never "$0.00" for something that is not nothing. */
export function fmtWould(n: number): string {
  if (n > 0 && n < 0.01) return "less than 1¢";
  if (n >= 100) return `$${Math.round(n).toLocaleString("en")}`;
  return `$${n.toFixed(2)}`;
}

/** The usual amount per 1,000 views, with the third decimal only when the second would hide it. */
function fmtPer(n: number): string {
  return `$${n.toFixed(Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 ? 3 : 2)}`;
}

/** The headline: the amount is the big thing, its period and "about" sit small above it. */
function Total({ value, days }: { value: number; days: number }) {
  const tiny = value > 0 && value < 0.01;
  return (
    <p className="sx-if__total">
      <span className="sx-if__about">{`Last ${days} days${tiny ? "" : ", about"} `}</span>
      {tiny ? "Less than 1¢" : fmtWould(value)}
    </p>
  );
}

function span({ low, high }: StatsIfRange): string | null {
  if (high < 0.01) return null;
  return low < 0.01 ? `Up to ${fmtWould(high)}` : `Between ${fmtWould(low)} and ${fmtWould(high)}`;
}

function checkedOn(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function shortest(seconds: number): string {
  if (seconds % 60) return `${seconds} seconds`;
  return seconds === 60 ? "1 minute" : `${seconds / 60} minutes`;
}

/** Why some views do not count, and what they would have made (never part of the total). */
function tooShort(r: StatsIfRow): string | null {
  if (r.tooShortViews <= 0 || !r.minClipSeconds) return null;
  const rule = `Only clips of ${shortest(r.minClipSeconds)} or more count.`;
  if (r.ifLongerUsd === null) return rule;
  // A condition, not a fact: views of unknown length are in here too.
  const amount = r.ifLongerUsd < 0.01 ? "less than 1¢" : `about ${fmtWould(r.ifLongerUsd)}${r.paidViews > 0 ? " more" : ""}`;
  return `${rule} At that length: ${amount}, not counted.`;
}

function Row({ row, top }: { row: StatsIfRow; top: number }) {
  const why = tooShort(row);
  return (
    <li className="sx-if__row" data-platform={row.platform}>
      <span className="sx-if__name">
        <PlatformMark platform={row.platform} size={18} />
        {PLATFORM_LABEL[row.platform]}
      </span>
      <span className="sx-if__track" aria-hidden="true">
        {row.typical > 0 && top > 0 ? <span className="sx-if__bar" style={{ inlineSize: `${Math.max(2, (row.typical / top) * 100)}%`, background: SERIES[row.platform] }} /> : null}
      </span>
      <strong className="sx-if__num">{fmtWould(row.typical)}</strong>
      <span className="sx-if__per">{fmtPer(row.ratePer1000)} per 1,000 views</span>
      {why ? <span className="sx-if__why">{why}</span> : null}
    </li>
  );
}

function forViews(r: StatsIfRow): string {
  if (r.paidViews <= 0) return "None of your views count yet";
  if (r.high < 0.01) return "Under 1¢ for your views";
  return `${fmtWould(r.low)} to ${fmtWould(r.high)} for your views`;
}

function Workings({ data }: { data: StatsIfMonetized }) {
  return (
    <Fold q="How we work it out" className="sx-if__fold">
      <p>Your views, divided by 1,000, times what each platform usually pays. No platform promises a rate.</p>
      {data.rows.length ? (
        <ul className="sx-if__how">
          {data.rows.map((r) => (
            <li key={r.platform}>
              <strong>{PLATFORM_LABEL[r.platform]}</strong>
              <span>{[r.program, r.note ? NOTE[r.note] : null].filter(Boolean).join(" · ")}</span>
              <span>{forViews(r)}</span>
              <span className="sx-if__links">
                {r.sources.map((url) => (
                  <a key={url} className="text-link" href={url} target="_blank" rel="noopener noreferrer">
                    {new URL(url).hostname.replace(/^www\./, "")}
                    <Icon name="external" size={14} />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p>Checked {checkedOn(data.asOf)}.</p>
      <A className="text-link" href="/money">
        Money you really earned is on Money
      </A>
    </Fold>
  );
}

export function IfMonetized({ data, days }: { data: StatsIfMonetized; days: number }) {
  const { total, allTime, rows } = data;
  const range = span(total);
  return (
    <section className="sx-card glass sx-if sx-noprint" aria-labelledby="sx-if-h" data-help="stats-monetized">
      <SectionHead id="sx-if-h" title="If you were monetized" note="An estimate, in US dollars" />
      <div className={`sx-if__grid${rows.length ? "" : " is-alone"}`}>
        <div className="sx-if__sum">
          {rows.length ? (
            <>
              <Total value={total.typical} days={days} />
              {range ? <p className="sx-if__range">{range}</p> : null}
            </>
          ) : (
            <p className="sx-none">No new views in this period.</p>
          )}
          {allTime ? <p className="sx-if__all">All posts still in the app: {allTime.typical > 0 && allTime.typical < 0.01 ? "" : "about "}{fmtWould(allTime.typical)}</p> : null}
        </div>
        {rows.length ? (
          <div className="sx-if__list">
            <ul className="sx-if__rows">
              {rows.map((r) => (
                <Row key={r.platform} row={r} top={total.typical} />
              ))}
            </ul>
            <p className="sx-if__original">These programs pay for original videos. Reused clips may earn nothing.</p>
          </div>
        ) : null}
      </div>
      <Workings data={data} />
    </section>
  );
}
