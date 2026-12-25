// "Your users" (/stats/people, docs/CONTRACTS.md §126): the owner's sub page of Statistics. Counts only, never a name
// or an email. Simple first: how many people use it, three figures, then new people per month, the way from sign-up to
// a posted clip, who came back, what they made, who left, and what the words mean. A share is shown as "3 of 8"; a
// percent is added only for 20 people or more.
import { useCallback } from "react";
import type { PeopleNumbers } from "../../api/types.ts";
import { CountStat } from "../../components/reel/CountStat.tsx";
import { Empty, ErrorPanel, LinkButton, Skeleton } from "../../components/ui.tsx";
import { useLoad, usePoll } from "../../lib/hooks.ts";
import { fmtCount, fmtUsd, longDay } from "../../lib/statsView.ts";
import { loadPeopleNumbers, PEOPLE_CACHE } from "../loaders.ts";
import { Fold, SectionHead } from "./parts.tsx";

const PEOPLE_PERCENT_FROM = 20;

const WORDS: readonly (readonly [string, string])[] = [
  ["Using it", "Started a video, approved a clip or posted by hand in the last 28 days. Only opening the app does not count."],
  ["Opened it", "Opened the app. This is only known from 25 Dec 2026."],
  ["Posted within 7 days", "Of the people who joined 7 to 90 days ago: who had a clip posted in their first 7 days."],
  ["Connected a place", "Has a YouTube, TikTok, Instagram, Facebook or X account connected, or has posted."],
  ["AI cost", "An estimate for your users' videos in the last 28 days. Your own videos, Ask, emails and servers are not in it."],
  ["Came back", "Of the people who joined in one month: who made something in that month and in each month after."],
  ["Stopped", "Used it in the 28 days before, not in the last 28."],
  ["Started again", "Used it in the last 28 days after not using it in the 28 before. They had used it earlier."],
  ["Deleted", "People removed in the last 12 months. Only a count is kept."],
  ["Who is counted", "Everyone except you. A deleted video is no longer in the totals."],
];

const PATH_LABEL: Record<PeopleNumbers["path"][number]["key"], string> = {
  signedUp: "Signed up",
  connected: "Connected a place",
  made: "Made a clip",
  posted: "Posted a clip",
};

const monthName = (month: string, style: "short" | "narrow" = "short") => new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: style, timeZone: "UTC" });

const people = (n: number) => `${fmtCount(n)} ${n === 1 ? "person" : "people"}`;
const share = (n: number, of: number) => (of >= PEOPLE_PERCENT_FROM ? `${Math.round((100 * n) / of)}%` : null);

function change(active: PeopleNumbers["active"]): { tone: "up" | "flat"; text: string } {
  if (active.before === null) return { tone: "flat", text: "No earlier data yet" };
  const by = active.now - active.before;
  if (by === 0) return { tone: "flat", text: "Same as the 28 days before" };
  return { tone: by > 0 ? "up" : "flat", text: `${by > 0 ? "+" : "−"}${fmtCount(Math.abs(by))} vs the 28 days before` };
}

function Tile({ id, label, value, format, hint }: { id: string; label: string; value: number | null; format: (n: number) => string; hint: string }) {
  return (
    <div className="sx-big__card glass">
      <div className="sx-kpi sx-kpi--big" data-users={id}>
        {value === null ? (
          <div className="sx-kpi__empty">
            <span className="count-stat__label">{label}</span>
            <span className="sx-kpi__none">No data yet</span>
          </div>
        ) : (
          <CountStat label={label} spoken={label} value={value} format={format} seenKey={`users-${id}`} />
        )}
        <div className="sx-kpi__foot">
          <span className="sx-kpi__hint">{hint}</span>
        </div>
      </div>
    </div>
  );
}

function Months({ months }: { months: PeopleNumbers["months"] }) {
  const max = Math.max(1, ...months.map((m) => m.count));
  return (
    <section className="sx-card glass" aria-labelledby="sx-new-h">
      <SectionHead id="sx-new-h" title="New users per month" note="This month so far" />
      <ol className="sx-months">
        {months.map((m) => (
          <li key={m.month} className={m.count ? "" : "is-zero"}>
            <span className="sx-months__n" aria-hidden="true">
              {fmtCount(m.count)}
            </span>
            <span className="sx-months__track" aria-hidden="true">
              <span className="sx-months__bar" style={{ height: `${(100 * m.count) / max}%` }} />
            </span>
            <span aria-hidden="true">
              <span className="sx-months__short">{monthName(m.month, "narrow")}</span>
              <span className="sx-months__long">{monthName(m.month)}</span>
            </span>
            <span className="sr-only">{`${monthName(m.month)} ${m.month.slice(0, 4)}: ${people(m.count)}`}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Path({ path }: { path: PeopleNumbers["path"] }) {
  const all = path[0]?.count ?? 0;
  const drops = path.map((s, i) => (i ? path[i - 1]!.count - s.count : 0));
  const worst = drops.indexOf(Math.max(...drops));
  return (
    <section className="sx-card glass" aria-labelledby="sx-path-h">
      <SectionHead id="sx-path-h" title="From joining to first post" />
      <ol className="sx-path">
        {path.map((s, i) => (
          <li key={s.key}>
            <span>
              {PATH_LABEL[s.key]}
              {drops[worst]! > 0 && i === worst ? <span className="sx-path__drop">Biggest drop</span> : null}
            </span>
            <span className="sx-path__num">
              {fmtCount(s.count)}
              {i && share(s.count, all) ? <small> · {share(s.count, all)}</small> : null}
            </span>
            <span className="sx-path__track" aria-hidden="true">
              <span className="sx-path__bar" style={{ width: `${all ? (100 * s.count) / all : 0}%` }} />
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Cohorts({ cohorts }: { cohorts: PeopleNumbers["cohorts"] }) {
  return (
    <section className="sx-card glass" aria-labelledby="sx-back-h">
      <SectionHead id="sx-back-h" title="Came back" note="Made something that month" />
      <ul className="sx-cohorts">
        {cohorts.map((c) => (
          <li key={c.month}>
            <h3 className="sx-sub">
              Joined in {monthName(c.month)}: {people(c.size)}
            </h3>
            <ol className="sx-cohorts__cells">
              {c.cells.map((n, i) => {
                const [y, m] = c.month.split("-").map(Number);
                const at = new Date(Date.UTC(y!, m! - 1 + i, 1)).toISOString().slice(0, 7);
                const now = i === c.cells.length - 1;
                return (
                  <li key={at} style={{ ["--share" as string]: c.size ? n / c.size : 0 }}>
                    <span>{monthName(at)}</span>
                    <strong>
                      {n} of {c.size}
                    </strong>
                    {now ? <span>so far</span> : null}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Facts({ id, title, note, facts }: { id: string; title: string; note?: string; facts: readonly (readonly [string, number | null])[] }) {
  return (
    <section className="sx-card glass" aria-labelledby={id}>
      <SectionHead id={id} title={title} note={note} />
      <dl className="sx-facts">
        {facts.map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={n === null ? "is-none" : undefined}>{n === null ? "No earlier data yet" : fmtCount(n)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Numbers({ data }: { data: PeopleNumbers }) {
  const moved = change(data.active);
  const { activated, aiCost, results, changes } = data;
  const since = new Date(data.generatedAt).getTime() - new Date(`${data.trackedSince}T00:00:00Z`).getTime() < 28 * 86_400_000;
  const quick = share(activated.done, activated.of);
  return (
    <>
      <section className="sx-hero sx-hero--users glass glass--lead" aria-label="People using it">
        <div className="sx-hero__text">
          <CountStat className="sx-hero__stat" label="People using it, last 28 days" spoken="People using it in the last 28 days" value={data.active.now} format={fmtCount} seenKey="users-active" />
          <p className={`sx-change is-${moved.tone}`}>{moved.text}</p>
          <p className="sx-hero__say">
            <span className="sx-nowrap">
              {fmtCount(data.accounts)} {data.accounts === 1 ? "account" : "accounts"} in total.
            </span>{" "}
            <span className="sx-nowrap">
              {fmtCount(data.opened)} opened it{since ? ` since ${longDay(data.trackedSince).slice(4)}` : ""}.
            </span>
          </p>
        </div>
      </section>
      <section className="sx-big sx-users__tiles" aria-label="Key numbers">
        <Tile id="new" label="New this month" value={data.newThisMonth} format={fmtCount} hint={`So far. ${fmtCount(data.newLastMonth)} last month`} />
        <Tile
          id="quick"
          label="Posted within 7 days"
          value={activated.of ? activated.done : null}
          format={(n) => `${fmtCount(n)} of ${fmtCount(activated.of)}`}
          hint={quick ? `${quick} of new people` : "Of new people"}
        />
        <Tile id="cost" label="AI cost, 28 days" value={aiCost.dollars} format={fmtUsd} hint={aiCost.perActive === null ? "Nobody used it yet" : `${fmtUsd(aiCost.perActive)} per person using it`} />
      </section>
      <Months months={data.months} />
      <Path path={data.path} />
      {data.cohorts.length ? <Cohorts cohorts={data.cohorts} /> : null}
      <Facts
        id="sx-made-h"
        title="What they made"
        note="All time"
        facts={[
          ["Videos", results.videos],
          ["Clips", results.clips],
          ["Posts", results.posts],
          ["Views", results.views],
          ["Videos that failed", results.failed],
        ]}
      />
      <Facts
        id="sx-left-h"
        title="Coming and going"
        facts={[
          ["Stopped", changes.stopped],
          ["Started again", changes.cameBack],
          ["Left the email list", changes.leftList],
          ["Deleted", changes.deleted],
        ]}
      />
      <section className="sx-card glass sx-words" aria-label="What the words mean">
        <Fold q="What the words mean">
          <dl className="sx-defs">
            {WORDS.map(([term, meaning]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </Fold>
      </section>
    </>
  );
}

export function PeopleNumbersPage() {
  const load = useCallback(() => loadPeopleNumbers(), []);
  const { data, error, reload } = useLoad<PeopleNumbers>(load, "", PEOPLE_CACHE);
  usePoll(reload, data !== null, 5 * 60_000);
  return (
    <div className="page stats">
      <header className="sx-users__head">
        <LinkButton href="/stats" size="sm" variant="ghost" icon="chevronLeft" className="sx-back">
          Statistics
        </LinkButton>
        <h1 className="page-head__title">Your users</h1>
      </header>
      {error && !data ? (
        <ErrorPanel message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <div className="sx-skel" aria-hidden="true">
          <div className="sx-hero sx-hero--users glass">
            <div className="sx-hero__text">
              <Skeleton className="sx-skel__line" />
              <Skeleton className="sx-skel__fig" />
            </div>
          </div>
        </div>
      ) : data.accounts === 0 && !data.unread && !data.changes.deleted ? (
        <Empty icon="users" title="No users yet" action={<LinkButton href="/settings/app/users" variant="primary" icon="users">Open People</LinkButton>}>
          Turn on sign-ups in People to get started.
        </Empty>
      ) : (
        <>
          {data.unread ? (
            <p className="sx-note" role="status">
              {people(data.unread)} could not be read just now.
            </p>
          ) : null}
          <Numbers data={data} />
        </>
      )}
    </div>
  );
}
