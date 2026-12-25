// Settings › App & account › People (docs/CONTRACTS.md §109.7). Owner only. One big button, "Add person", and one glass
// row per person: a round first letter, their name, one word of status ("Invited", "Active", "Paused") and "7 of 20
// jobs". A tap opens that person's sheet. The owner is the first row ("You") and cannot be changed here.
import { useEffect, useRef, useState } from "react";
import "../../styles/users.css";
import { api } from "../../api/index.ts";
import type { PeopleView, Person } from "../../api/types.ts";
import { filterPeople, initial, jobsLine, peopleCsv, rowWord, signedUpWords, summaryLine, type PeopleFilter } from "../../api/users.ts";
import { Glide } from "../../components/Glide.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button, Empty, ErrorPanel, Pill, Segmented, Skeleton, type Tone } from "../../components/ui.tsx";
import { useSessionIfAny } from "../../app/session.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { useLoad } from "../../lib/hooks.ts";
import { AddSheet } from "./users/AddSheet.tsx";
import { DeleteSheet } from "./users/DeleteSheet.tsx";
import { EditSheet } from "./users/EditSheet.tsx";
import { ReviewsFold } from "./users/ReviewWords.tsx";
import { Apple, Panel, Section } from "./parts.tsx";
import { SignupSwitch } from "./users/SignupSwitch.tsx";
import { downloadText } from "../../lib/download.ts";

const TONE: Record<Person["status"], Tone> = { invited: "neutral", active: "success", paused: "warn", deleting: "neutral" };

/** The pill's colour follows the one word: leaving the list is a warning, being on it is good. */
const toneOf = (p: Person): Tone => (p.list === "left" && p.status !== "deleting" ? "warn" : TONE[p.status]);

const FILTERS: { value: PeopleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "list", label: "On the list" },
  { value: "left", label: "Left" },
];

/** While someone is being deleted, the list asks again this often until they are gone. */
export const DELETING_POLL_MS = 3000;

type Sheet = { kind: "add" } | { kind: "edit"; id: string } | { kind: "delete"; id: string } | null;

export function UsersBranch() {
  const session = useSessionIfAny();
  // A member who opens the address by hand sees a calm note: every call here is the owner's alone.
  if (session?.me?.role === "member") {
    return <Empty icon="lock" title="Only the owner can do this">This page is for the person who runs Clip Factory.</Empty>;
  }
  return <People />;
}

function People() {
  const { data, error, reload, setData } = useLoad<PeopleView>(() => api().listUsers(), "", "people");
  const toast = useToast();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [last, setLast] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const all = data?.users ?? null;
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const users = all ? filterPeople(all, filter) : null;

  // Somebody is being deleted: ask again until they are gone.
  const deleting = all?.some((u) => u.status === "deleting") ?? false;
  useEffect(() => {
    if (!deleting) return;
    const t = setInterval(() => void reload(), DELETING_POLL_MS);
    return () => clearInterval(t);
  }, [deleting, reload]);

  const put = (p: Person) => setData((d) => (d ? { ...d, users: d.users.map((u) => (u.id === p.id ? p : u)) } : d));
  const find = (id: string) => all?.find((u) => u.id === id) ?? null;
  const person = sheet && sheet.kind !== "add" ? find(sheet.id) : null;

  return (
    <>
      <Panel>
        <Apple id="people-add">
          <Button ref={addButton} variant="primary" icon="plus" act="add" onClick={() => setSheet({ kind: "add" })} disabled={!data}>
            Add person
          </Button>
        </Apple>
      </Panel>

      <Panel>
        <Section id="people-signup" title="Sign-ups" leaf="Let people join free, in return for your emails.">
          <SignupSwitch />
        </Section>
      </Panel>

      <Panel>
        <Apple id="people-list" wide>
          {error && !users ? (
            <ErrorPanel message={error} onRetry={() => void reload()} />
          ) : !users ? (
            <div className="people" aria-busy="true">
              <Skeleton className="line-skel" />
              <Skeleton className="line-skel" />
            </div>
          ) : (
            <>
              <div className="people-filter">
                <div className="people-sum">
                  <p className="people-sum__line" role="status">
                    {data ? summaryLine(data) : ""}
                  </p>
                  <Button variant="glass" size="sm" icon="download" act="download" onClick={() => all && downloadText("clip-factory-people.csv", peopleCsv(all), "text/csv")}>
                    Export CSV
                  </Button>
                </div>
                <Segmented label="Show" value={filter} options={FILTERS} onChange={setFilter} />
              </div>
              {users.length === 0 ? (
                <p className="people-sum__line" role="status">
                  {filter === "left" ? "Nobody has left the list." : "Nobody here yet."}
                </p>
              ) : null}
            <ul className="people" aria-label="People">
              <Glide as="li" active=".person.is-on" />
              {users.map((u) => (
                <li key={u.id}>
                  <button data-press=""
                    type="button"
                    className={`person${last === u.id ? " is-on" : ""}${u.role === "owner" ? " is-owner" : ""}`}
                    disabled={u.role === "owner" || u.status === "deleting"}
                    aria-label={`${u.name}, ${rowWord(u)}, ${jobsLine(u)}`}
                    onClick={() => {
                      setLast(u.id);
                      setSheet({ kind: "edit", id: u.id });
                    }}
                  >
                    <span className="person__face" aria-hidden="true">
                      {initial(u)}
                    </span>
                    <span className="person__text">
                      <span className="person__name user-text">{u.name || u.email}</span>
                      <span className="person__line user-text">{u.email}</span>
                      {signedUpWords(u) ? <span className="person__since">{signedUpWords(u)}</span> : null}
                    </span>
                    <span className="person__side">
                      {u.role === "owner" ? <Pill tone="bone">You</Pill> : <Pill tone={toneOf(u)}>{rowWord(u)}</Pill>}
                      <span className="person__jobs">{jobsLine(u)}</span>
                    </span>
                    {u.role === "owner" || u.status === "deleting" ? null : <Icon name="chevronRight" size={18} className="icon person__go" />}
                  </button>
                </li>
              ))}
            </ul>
            </>
          )}
        </Apple>
      </Panel>

      <Panel>
        <Apple id="people-reviews" wide>
          <ReviewsFold />
        </Apple>
      </Panel>

      {sheet?.kind === "add" && data ? (
        <AddSheet
          defaultLimit={data.defaultJobLimit}
          invitesLeft={data.invitesLeftToday}
          onClose={() => setSheet(null)}
          onAdded={(p) => {
            setSheet(null);
            setLast(p.id);
            setData((d) => (d ? { ...d, users: [...d.users, p], invitesLeftToday: Math.max(0, d.invitesLeftToday - 1) } : d));
            toast.success(`Invite sent to ${p.name}.`);
            // The page's own button stays put, so the celebration goes off from it.
            celebrate(addButton.current, { size: "big", tap: true });
          }}
        />
      ) : null}
      {sheet?.kind === "edit" && person ? (
        <EditSheet person={person} defaultLimit={data?.defaultJobLimit ?? 20} onClose={() => setSheet(null)} onChanged={put} onDelete={() => setSheet({ kind: "delete", id: person.id })} />
      ) : null}
      {sheet?.kind === "delete" && person ? (
        <DeleteSheet
          person={person}
          onClose={() => setSheet(null)}
          onDeleting={(p) => {
            put(p);
            setSheet(null);
            toast.info(`Deleting ${p.name}…`);
          }}
        />
      ) : null}
    </>
  );
}
