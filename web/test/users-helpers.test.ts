// Settings › People's small rules (docs/CONTRACTS.md §109.7): the one word of status, "7 of 20 jobs", the Add person
// checks, and who sees the People branch.
import { describe, expect, it } from "vitest";
import type { Person } from "../src/api/types.ts";
import { firstName, initial, jobsLine, personProblem, statusWord, usageLine } from "../src/api/users.ts";
import { findBranch, findTree, searchSettings, visibleTrees } from "../src/lib/settingsTree.ts";
import { match } from "../src/lib/router.ts";

const person = (over: Partial<Person> = {}): Person => ({
  id: "u1",
  name: "Sam Smith",
  email: "sam@example.com",
  role: "member",
  status: "active",
  jobLimit: 20,
  jobsThisMonth: 7,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: null,
  ...over,
});

describe("words", () => {
  it("says status in one word", () => {
    expect(statusWord(person({ status: "invited" }))).toBe("Invited");
    expect(statusWord(person({ status: "paused" }))).toBe("Paused");
    expect(statusWord(person({ status: "deleting" }))).toBe("Deleting…");
    expect(statusWord(person({ role: "owner" }))).toBe("You");
  });
  it("counts jobs", () => {
    expect(jobsLine(person())).toBe("7 of 20 jobs");
    expect(jobsLine(person({ jobLimit: null, jobsThisMonth: 1 }))).toBe("1 job this month");
    expect(usageLine({ jobsThisMonth: 12, jobLimit: 20 })).toBe("12 of 20 jobs this month");
    expect(usageLine({ jobsThisMonth: 7, jobLimit: 20, resetsAt: "2027-01-01" })).toBe("7 of 20 jobs · back on 1 Jan");
    expect(usageLine({ jobsThisMonth: 0, jobLimit: 0 })).toBe("Jobs are switched off for your account.");
    expect(usageLine({ jobsThisMonth: 3, jobLimit: null })).toBeNull();
    expect(usageLine(undefined)).toBeNull();
  });
  it("names the round picture and the buttons", () => {
    expect(initial(person())).toBe("S");
    expect(initial(person({ name: "  ", email: "zed@example.com" }))).toBe("Z");
    expect(firstName("Sam Smith")).toBe("Sam");
    expect(firstName("")).toBe("them");
  });
});

describe("the Add person checks", () => {
  it("asks for the name, then the email", () => {
    expect(personProblem({ name: "", email: "" })?.field).toBe("name");
    expect(personProblem({ name: "Sam", email: "" })?.field).toBe("email");
    expect(personProblem({ name: "Sam", email: "sam@" })?.field).toBe("email");
    expect(personProblem({ name: "x".repeat(61), email: "sam@example.com" })?.field).toBe("name");
    expect(personProblem({ name: "Sam", email: "sam@example.com" })).toBeNull();
  });
});

describe("who sees People", () => {
  const names = (owner: boolean) => visibleTrees(false, { owner }).flatMap((t) => t.branches.map((b) => `${t.slug}/${b.slug}`));
  it("shows it to the owner and hides it from a member", () => {
    expect(names(true)).toContain("app/users");
    expect(names(false)).not.toContain("app/users");
  });
  it("hides money from a member until the feature is on", () => {
    expect(names(false)).not.toContain("posting/money");
    expect(names(false)).not.toContain("posting/getpaid");
    const on = visibleTrees(false, { owner: false, features: { money: true } }).flatMap((t) => t.branches.map((b) => `${t.slug}/${b.slug}`));
    expect(on).toContain("posting/money");
  });
  it("keeps it out of Find a setting for a member", () => {
    expect(searchSettings("invite", false, { owner: true }).some((h) => h.branch.slug === "users")).toBe(true);
    expect(searchSettings("invite", false, { owner: false }).some((h) => h.branch.slug === "users")).toBe(false);
  });
  it("has its own address", () => {
    expect(match("/settings/app/users")).toEqual({ name: "settings", tree: "app", branch: "users" });
    expect(findBranch(findTree("app")!, "users")?.onlyOwner).toBe(true);
    expect(match("/welcome")).toEqual({ name: "welcome" });
  });
});
