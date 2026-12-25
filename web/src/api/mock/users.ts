// The People routes of docs/CONTRACTS.md §109 in memory, with the same rules as the API: owner only, a name and an
// email, one person per email, 20 invite emails a day, a pause, a resend, and a delete that shows "deleting" for a
// moment before the person is gone. `window.__cfMock.users` lets a test act as a member or make a day's cap run out.
import { ApiError } from "../errors.ts";
import type { Api, PeopleView, Person, Reviews } from "../types.ts";
import { personProblem } from "../users.ts";

export type UsersApi = Pick<Api, "listUsers" | "createUser" | "updateUser" | "resendUser" | "deleteUser" | "getReviews" | "setReview">;

/** Opens the invite page in mock mode: the email starts with "new", so Cognito's first-sign-in step is pretended. */
export const MOCK_INVITE_PATH = "/welcome#e=newsam%40example.com&c=Mock-Code-1234";
/** A paused person's invite (the calm "taking a break" page). */
export const MOCK_PAUSED_INVITE_PATH = "/welcome#e=paused%40example.com&c=Mock-Code-1234";

export interface MockUsersControls {
  /** Fills the list with the demo people (an active one, an invited one, a paused one). */
  seed(): void;
  /** How many invites are left today (default 20). */
  setInvitesLeft(n: number): void;
  /** Turns the pretend signed-in person into a member (the owner's routes then answer 403). */
  setMember(on: boolean): void;
  /** How long a delete shows "deleting" (ms, default 2500). */
  setPurgeMs(ms: number): void;
}

const DAY_CAP = 20;
const DEFAULT_LIMIT = 20;
const LEFT_WORDS = "They left the list. They have to join again themselves.";
const forbidden = () => new ApiError(403, "owner_only", "Only the owner can do that.");

export function usersApi(opts: { delay: () => Promise<void>; owner: () => { id: string; email: string } }): { api: UsersApi; controls: MockUsersControls; isMember: () => boolean; jobsUsed: () => number; subscribed: () => number } {
  // Kept for the tab, so a member stays a member through the pretend consent page's full page load.
  let member = typeof sessionStorage !== "undefined" && sessionStorage.getItem("cf-mock-member") === "1";
  let invitesLeft = DAY_CAP;
  let purgeMs = 2500;
  let n = 0;
  const people: Person[] = [];
  const now = () => new Date().toISOString();
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const mustOwner = () => {
    if (member) throw forbidden();
  };
  const ownerRow = (): Person => ({
    id: opts.owner().id,
    name: "Alex",
    email: opts.owner().email,
    role: "owner",
    status: "active",
    jobLimit: null,
    jobsThisMonth: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    lastSeenAt: now(),
  });
  const find = (id: string): Person => {
    const p = people.find((x) => x.id === id);
    if (!p) throw new ApiError(404, "not_found", "That person isn't here anymore.");
    return p;
  };
  const view = (): PeopleView => ({
    users: clone([ownerRow(), ...people]),
    defaultJobLimit: DEFAULT_LIMIT,
    invitesLeftToday: invitesLeft,
    summary: {
      total: people.length + 1,
      subscribed: people.filter((p) => p.list === "subscribed").length,
      left: people.filter((p) => p.list === "left").length,
      invited: people.filter((p) => p.source === "invited").length,
    },
  });
  const add = (name: string, email: string, status: Person["status"], jobLimit: number, used: number, source: "signup" | "invited" = "invited", list: Person["list"] = "none"): Person => {
    const p: Person = {
      id: `mock-user-${++n}`,
      name,
      email,
      role: "member",
      status,
      jobLimit,
      jobsThisMonth: used,
      createdAt: now(),
      lastSeenAt: status === "invited" ? null : now(),
      list,
      source,
      ...(source === "signup" ? { consentAt: "2026-12-12T08:30:00.000Z", consentVersion: "2026-12-18.1" } : {}),
    };
    people.push(p);
    return p;
  };

  const reviews: Reviews = { meta: "todo", google: "todo", tiktok: "todo" };
  const api: UsersApi = {
    async getReviews() {
      await opts.delay();
      mustOwner();
      return { ...reviews };
    },
    async setReview(review, state) {
      await opts.delay();
      mustOwner();
      reviews[review] = state;
      return { ...reviews };
    },
    async listUsers() {
      await opts.delay();
      mustOwner();
      return view();
    },
    async createUser(body) {
      await opts.delay();
      mustOwner();
      const wrong = personProblem({ name: body.name, email: body.email });
      if (wrong) throw new ApiError(400, "bad_request", wrong.text, wrong.field);
      if (invitesLeft <= 0) throw new ApiError(429, "daily_email_limit", "No more invites today. Try again tomorrow.");
      const email = body.email.trim().toLowerCase();
      if (email === opts.owner().email || people.some((p) => p.email === email)) throw new ApiError(409, "email_taken", "Someone already has that email.", "email");
      invitesLeft--;
      return clone(add(body.name.trim(), email, "invited", body.jobLimit ?? DEFAULT_LIMIT, 0));
    },
    async updateUser(id, body) {
      await opts.delay();
      mustOwner();
      if (id === opts.owner().id) throw new ApiError(403, "forbidden", "You cannot change yourself here.");
      const p = find(id);
      if (body.name !== undefined) p.name = body.name.trim();
      if (body.jobLimit !== undefined) p.jobLimit = body.jobLimit;
      if (body.enabled === true && p.list === "left") throw new ApiError(409, "list_left", LEFT_WORDS);
      if (body.enabled !== undefined) p.status = body.enabled ? (p.lastSeenAt ? "active" : "invited") : "paused";
      return clone(p);
    },
    async resendUser(id) {
      await opts.delay();
      mustOwner();
      const p = find(id);
      return { sent: true as const, kind: p.status === "invited" ? ("invite" as const) : ("reset" as const) };
    },
    async deleteUser(id) {
      await opts.delay();
      mustOwner();
      if (id === opts.owner().id) throw new ApiError(403, "forbidden", "You cannot delete yourself.");
      const p = find(id);
      p.status = "deleting";
      setTimeout(() => {
        const at = people.indexOf(p);
        if (at >= 0) people.splice(at, 1);
      }, purgeMs);
      return clone(p);
    },
  };

  const controls: MockUsersControls = {
    seed() {
      if (people.length) return;
      add("Maya", "maya@example.com", "active", 20, 7);
      add("Sam", "sam@example.com", "invited", 20, 0);
      add("Leo", "leo@example.com", "paused", 10, 10);
      // People who signed up by themselves (§112): one on the list, one who left it.
      add("Ivy", "ivy@example.com", "active", 5, 2, "signup", "subscribed");
      add("Noah", "noah@example.com", "active", 5, 0, "signup", "left");
    },
    setInvitesLeft: (v) => void (invitesLeft = v),
    setMember: (on) => {
      member = on;
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem("cf-mock-member", on ? "1" : "0");
    },
    setPurgeMs: (ms) => void (purgeMs = ms),
  };
  return { api, controls, isMember: () => member, jobsUsed: () => 12, subscribed: () => people.filter((p) => p.list === "subscribed").length };
}
