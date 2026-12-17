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
  return p.jobLimit === null ? `${p.jobsThisMonth} ${p.jobsThisMonth === 1 ? "job" : "jobs"} this month` : `${p.jobsThisMonth} of ${p.jobLimit} jobs`;
}

/** What a member reads on Home or in Settings: "12 of 20 jobs used this month". Null for the owner (no limit). */
export function usageLine(usage: { jobsThisMonth: number; jobLimit: number | null } | undefined): string | null {
  if (!usage || usage.jobLimit === null) return null;
  return `${usage.jobsThisMonth} of ${usage.jobLimit} jobs used this month`;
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
