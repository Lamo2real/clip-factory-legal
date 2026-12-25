// "Markets" (Statistics page): YouTube's last 28 days by country. Each bar pair shows our cost per 1,000 views (the
// same in every country, for the period picked) over that country's ads price in grey, then a table. A phone shows the
// top five of both, and drops the two prices from the table's blocks while the bars show them. Before the first numbers
// arrive it says so in one line.
import { useState } from "react";
import type { StatsMarkets } from "../../api/types.ts";
import { Button } from "../../components/ui.tsx";
import { countryName, fmtCount, fmtRate, fmtUsd, shortDay, timesCheaper } from "../../lib/statsView.ts";
import { Fold, openPrices, SectionHead } from "./parts.tsx";

/** A phone shows this many countries until "Show all". */
const MARKETS_SHORT = 5;

export function Markets({ markets, ours, days }: { markets: StatsMarkets | null | undefined; ours: number | null; days: number }) {
  const rows = markets?.rows ?? [];
  const [all, setAll] = useState(false);
  const priced = rows.filter((r) => r.paidPer1000Usd !== null);
  const top = Math.max(ours ?? 0, ...priced.map((r) => r.paidPer1000Usd ?? 0));
  // With no price anywhere, the two price columns are the owner's to-do, not a buyer's numbers: not printed.
  const priceCol = priced.length ? "" : " sx-noprint";
  const pct = (v: number) => `${top > 0 ? (v / top) * 100 : 0}%`;
  return (
    <section className={`sx-card glass sx-markets${rows.length ? "" : " is-empty"}`} aria-labelledby="sx-mk-h" data-help="stats-markets">
      <SectionHead id="sx-mk-h" title="Markets" note={markets && rows.length ? `YouTube only, last ${markets.days} days, up to ${shortDay(markets.asOf)}` : undefined} />
      {!rows.length ? (
        <p className="sx-none">Country numbers come from YouTube once a day.</p>
      ) : (
        <>
          {priced.length && ours !== null ? (
            <div className="sx-block">
              <div className="sx-block__head">
                <h3 className="sx-sub" id="sx-mkc-h">
                  Cost per 1,000 views
                </h3>
                <span className="sx-mk__key" aria-hidden="true">
                  <span className="sx-mk__keyitem">
                    <span className="sx-mk__swatch" /> Ours {fmtUsd(ours)}, last {days} days
                  </span>
                  <span className="sx-mk__keyitem">
                    <span className="sx-mk__swatch is-ads" /> Ads price
                  </span>
                </span>
              </div>
              <ul className={`sx-mk${all ? " is-all" : ""}`} aria-labelledby="sx-mkc-h">
                {priced.map((r) => {
                  const paid = r.paidPer1000Usd!;
                  return (
                    <li key={r.country} className="sx-mk__row">
                      <span className="sx-mk__name">{countryName(r.country)}</span>
                      <span className="sx-mk__plot" aria-hidden="true">
                        <span className="sx-mk__ads" style={{ inlineSize: pct(paid) }} />
                        <span className="sx-mk__bar" style={{ inlineSize: pct(ours) }} />
                      </span>
                      <span className="sx-mk__num">
                        <span className="sr-only">Ours </span>
                        {fmtUsd(ours)} vs <span className="sr-only">ads </span>
                        {fmtUsd(paid)}
                      </span>
                      <span className={`sx-mk__times${ours < paid ? " is-up" : ""}`}>{timesCheaper(ours, paid)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="sx-block__head sx-noprint">
              <p className="sx-none">{ours === null ? "No cost numbers yet." : "Set an ads price to compare."}</p>
              {ours === null ? null : (
                <Button size="sm" onClick={openPrices}>
                  Set ads price
                </Button>
              )}
            </div>
          )}
          <table className={`sx-table sx-stack sx-mktable${all ? " is-all" : ""}${priced.length && ours !== null ? " has-bars" : ""}`} role="table" aria-labelledby="sx-mk-h">
            <thead role="rowgroup">
              <tr role="row">
                {["Country", "Views", "Share", "Average watched", "Engagement", `Our cost, ${days} days`, "Ads price"].map((h, i) => (
                  <th key={h} scope="col" role="columnheader" className={i ? `is-num${i > 4 ? priceCol : ""}` : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((r) => (
                <tr key={r.country} role="row">
                  <th scope="row" role="rowheader">
                    {countryName(r.country)}
                  </th>
                  <td role="cell" className="is-num" data-label="Views">
                    {fmtCount(r.views)}
                  </td>
                  <td role="cell" className="is-num" data-label="Share">
                    {fmtRate(r.share)}
                  </td>
                  <td role="cell" className="is-num" data-label="Watched">
                    {fmtRate(r.avgWatched)}
                  </td>
                  <td role="cell" className="is-num" data-label="Engaged">
                    {fmtRate(r.engagementRate)}
                  </td>
                  <td role="cell" className={`is-num${ours !== null && r.paidPer1000Usd !== null && ours < r.paidPer1000Usd ? " sx-lift is-up" : ""}${priceCol}`} data-label={days === 28 ? "Our cost" : `Cost, ${days}d`}>
                    {fmtUsd(ours)}
                  </td>
                  <td role="cell" className={`is-num${priceCol}`} data-label="Ads price">
                    {r.paidPer1000Usd !== null ? (
                      fmtUsd(r.paidPer1000Usd)
                    ) : (
                      <>
                        <span className="sx-noprint">Not set</span>
                        <span className="sx-print-only">–</span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > MARKETS_SHORT ? (
            <Button size="sm" className="sx-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${rows.length}`}
            </Button>
          ) : null}
          <Fold>
            <p>Our cost is the same in every country and is for the period picked at the top. A country without its own ads price uses your general one. Share is of all your YouTube views.</p>
          </Fold>
        </>
      )}
    </section>
  );
}
