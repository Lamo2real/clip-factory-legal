// The small pure helpers of Settings › People (docs/CONTRACTS.md §109.7): the one word for each status, the "7 of 20
// jobs" line, and the checks the Add person form runs before it asks the server.
import type { Person, PersonStatus } from "./types.ts";

export const JOB_LIMIT_MIN = 0; // 0 means none at all, the same as the server (0 to 1000)
export const JOB_LIMIT_MAX = 1000;
export const NAME_MAX = 60;

/** Status in one word (the owner's rule: status is one word). */
export const STATUS_WORD: Record<PersonStatus, string> = {
  invited: "Invited",
  active: "Active",
  paused: "Paused",
  deleting: "Deleting…",
};

export function statusWord(p: Pick<Person, "role" | "status">): string {
  return p.role === "owner" ? "You" : STATUS_WORD[p.status];
}

/** "7 of 20 jobs" (a month), or "7 jobs" when there is no limit. */
export function jobsLine(p: Pick<Person, "jobsThisMonth" | "jobLimit">): string {
  return p.jobLimit === null
    ? `${p.jobsThisMonth} ${p.jobsThisMonth === 1 ? "job" : "jobs"} this month`
    : `${p.jobsThisMonth} of ${p.jobLimit} jobs`;
}

/** "1 Jan" for a yyyy-mm-dd day (the day a member's jobs come back, §110). Null when the day is not one. */
export function resetWords(day: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "");
  if (!m) return null;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const name = names[Number(m[2]) - 1];
  return name ? `${Number(m[3])} ${name}` : null;
}

/** What a member reads on New job, Home and in Settings: "7 of 20 jobs · back on 1 Jan". Null for the owner (no limit). */
export function usageLine(
  usage: { jobsThisMonth: number; jobLimit: number | null; resetsAt?: string } | undefined,
): string | null {
  if (!usage || usage.jobLimit === null) return null;
  if (usage.jobLimit <= 0) return "Jobs are switched off for your account.";
  const back = resetWords(usage.resetsAt);
  return `${usage.jobsThisMonth} of ${usage.jobLimit} jobs${back ? ` · back on ${back}` : " this month"}`;
}

/** The first letter, for the round picture ("Sam" is S; an empty name falls back to the email). */
export function initial(p: Pick<Person, "name" | "email">): string {
  const ch = (p.name.trim() || p.email.trim()).charAt(0);
  return ch ? ch.toUpperCase() : "?";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface PersonForm {
  name: string;
  email: string;
}

/** The first thing wrong with the Add person form, in plain words, or null. */
export function personProblem(f: PersonForm): { field: "name" | "email"; text: string } | null {
  const name = f.name.trim();
  if (!name) return { field: "name", text: "Type their name." };
  if (name.length > NAME_MAX) return { field: "name", text: `Use ${NAME_MAX} letters or fewer.` };
  const email = f.email.trim();
  if (!email) return { field: "email", text: "Type their email." };
  if (!EMAIL.test(email)) return { field: "email", text: "That email does not look right. Check it." };
  return null;
}

/** The first name, for buttons ("Delete Sam"). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "them";
}

// ---------- The owner's email list (docs/CONTRACTS.md §112) ----------

/** Which people the list shows. */
export type PeopleFilter = "all" | "list" | "left";

/**
 * The one word on a row. Someone who left the list says so first (the app is paused for them whatever else is true);
 * then the owner's own Paused, Invited and Deleting; then "On list" for anyone who ticked the box. Invited people who
 * were never asked are just "Active".
 */
export function rowWord(p: Pick<Person, "role" | "status" | "list">): string {
  if (p.role === "owner") return "You";
  if (p.status === "deleting") return STATUS_WORD.deleting;
  if (p.list === "left") return "Left list";
  if (p.status === "paused" || p.status === "invited") return STATUS_WORD[p.status];
  return p.list === "subscribed" ? "On list" : STATUS_WORD[p.status];
}

export function filterPeople(users: Person[], filter: PeopleFilter): Person[] {
  if (filter === "list") return users.filter((p) => p.list === "subscribed");
  if (filter === "left") return users.filter((p) => p.list === "left");
  return users;
}

/** "42 people · 38 on the list", from the server's summary or, on an old server, from the rows. */
export function summaryLine(view: { users: Person[]; summary?: { total: number; subscribed: number } }): string {
  const total = view.summary?.total ?? view.users.length;
  const on = view.summary?.subscribed ?? view.users.filter((p) => p.list === "subscribed").length;
  return `${total} ${total === 1 ? "person" : "people"} · ${on} on the list`;
}

/** "Signed up 3 Dec" for a person who joined by themselves; null for anyone the owner added. */
export function signedUpWords(p: Pick<Person, "source" | "createdAt">): string | null {
  if (p.source !== "signup") return null;
  const d = new Date(p.createdAt);
  if (Number.isNaN(d.getTime())) return null;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `Signed up ${d.getUTCDate()} ${names[d.getUTCMonth()]}`;
}

/**
 * One CSV cell. A cell that starts with = + - @ (or a tab or return) would run as a formula in a spreadsheet, so it gets a
 * leading apostrophe. Quotes, commas and line breaks are wrapped the usual way.
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_HEAD = ["email", "name", "status", "list", "signed up", "consent time", "consent version", "jobs this month"];

/** The whole list as CSV text (built in the browser; nothing is sent anywhere). */
export function peopleCsv(users: Person[]): string {
  const list = (p: Person) => (p.list === "subscribed" ? "on list" : p.list === "left" ? "left list" : "not asked");
  const rows = users.map((p) => [
    p.email,
    p.name,
    rowWord(p),
    list(p),
    p.source === "signup" ? p.createdAt : "",
    p.consentAt ?? "",
    p.consentVersion ?? "",
    p.jobsThisMonth,
  ]);
  return [CSV_HEAD, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const CAP_MIN = 0;
export const CAP_MAX = 500;
