// The pure parts of self sign-up and the owner's email list (docs/CONTRACTS.md §111).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Person } from "../src/api/types.ts";
import { csvCell, CSV_HEAD, filterPeople, peopleCsv, rowWord, signedUpWords, summaryLine } from "../src/api/users.ts";
import { signUpProblem, signUpRefusal } from "../src/lib/auth.ts";
import { CONSENT_CHECKBOX, CONSENT_HASH, CONSENT_STATEMENT, CONSENT_TEXT, CONSENT_VERSION, consentProof } from "../src/lib/consent.ts";
import { unsubToken } from "../src/lib/unsubLink.ts";
import { linkProblem, normalLink } from "../src/screens/settings/emails/RichText.tsx";
import { campaignLine } from "../src/screens/settings/EmailsBranch.tsx";

const golden = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "config", "signup-consent.json"), "utf8")) as Record<string, string>;

const person = (over: Partial<Person>): Person => ({
  id: "u1",
  name: "Sam",
  email: "sam@example.com",
  role: "member",
  status: "active",
  jobLimit: 5,
  jobsThisMonth: 1,
  createdAt: "2026-12-03T10:00:00.000Z",
  lastSeenAt: null,
  ...over,
});

describe("the consent words", () => {
  it("match the golden file the server is also checked against", () => {
    expect(CONSENT_VERSION).toBe(golden.version);
    expect(CONSENT_STATEMENT).toBe(golden.statement);
    expect(CONSENT_CHECKBOX).toBe(golden.checkbox);
    expect(CONSENT_TEXT).toBe(golden.text);
    expect(CONSENT_HASH).toBe(golden.textHash);
  });
  it("hash as sha256 of the shown text", () => {
    expect(createHash("sha256").update(CONSENT_TEXT, "utf8").digest("hex")).toBe(CONSENT_HASH);
  });
  it("say it is free and the price is the emails, and the box is a plain yes", () => {
    expect(CONSENT_TEXT).toContain("Clip Factory is free. The price: you get my emails.");
    expect(CONSENT_CHECKBOX).toBe("Yes, send me emails");
    expect(consentProof()).toEqual({ consent: "yes", version: CONSENT_VERSION, textHash: CONSENT_HASH });
  });
});

describe("Cognito's refusals", () => {
  it("are read from the codes in the message", () => {
    const e = (m: string) => Object.assign(new Error(m), { name: "UserLambdaValidationException" });
    expect(signUpRefusal(e("PreSignUp failed with error SIGNUP_FULL."))).toBe("full");
    expect(signUpRefusal(e("PreSignUp failed with error SIGNUP_CLOSED."))).toBe("closed");
    expect(signUpRefusal(e("PreSignUp failed with error SIGNUP_NO_CONSENT."))).toBe("no_consent");
    expect(signUpRefusal(new Error("boom"))).toBeNull();
    expect(signUpProblem(e("SIGNUP_NO_CONSENT"))).toBe("Tick the box to sign up.");
    expect(signUpProblem({ name: "UsernameExistsException" })).toMatch(/already has an account/);
  });
});

describe("the unsubscribe address", () => {
  it("gives the token, and nothing for any other address", () => {
    expect(unsubToken("/unsubscribe/v1.abc_-.def")).toBe("v1.abc_-.def");
    expect(unsubToken("/unsubscribe/v1.abc/")).toBe("v1.abc");
    expect(unsubToken("/unsubscribe/")).toBeNull();
    expect(unsubToken("/unsubscribe/a/b")).toBeNull();
    expect(unsubToken("/welcome")).toBeNull();
    expect(unsubToken("/unsubscribe/<script>")).toBeNull();
  });
});

describe("People rows", () => {
  it("say one word", () => {
    expect(rowWord(person({ role: "owner" }))).toBe("You");
    expect(rowWord(person({ list: "subscribed" }))).toBe("On list");
    expect(rowWord(person({ list: "left" }))).toBe("Left list");
    expect(rowWord(person({ list: "none" }))).toBe("Active");
    expect(rowWord(person({ status: "invited", list: "none" }))).toBe("Invited");
    expect(rowWord(person({ status: "paused", list: "subscribed" }))).toBe("Paused");
    expect(rowWord(person({ status: "deleting", list: "left" }))).toBe("Deleting…");
  });
  it("filter, count and date", () => {
    const users = [person({ id: "a", list: "subscribed" }), person({ id: "b", list: "left" }), person({ id: "c", list: "none" })];
    expect(filterPeople(users, "all")).toHaveLength(3);
    expect(filterPeople(users, "list").map((p) => p.id)).toEqual(["a"]);
    expect(filterPeople(users, "left").map((p) => p.id)).toEqual(["b"]);
    expect(summaryLine({ users, summary: { total: 42, subscribed: 38 } })).toBe("42 people · 38 on the list");
    expect(summaryLine({ users })).toBe("3 people · 1 on the list");
    expect(signedUpWords(person({ source: "signup" }))).toBe("Signed up 3 Dec");
    expect(signedUpWords(person({ source: "invited" }))).toBeNull();
  });
});

describe("the CSV export", () => {
  it("stops spreadsheet formulas and quotes what needs it", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(7)).toBe("7");
  });
  it("has the columns and one row per person", () => {
    const csv = peopleCsv([person({ name: "=bad", list: "subscribed", source: "signup", consentAt: "2026-12-03T10:01:00.000Z", consentVersion: "v1" })]);
    const [head, row] = csv.trim().split("\r\n");
    expect(head!.split(",")).toEqual(CSV_HEAD);
    expect(row).toBe("sam@example.com,'=bad,On list,on list,2026-12-03T10:00:00.000Z,2026-12-03T10:01:00.000Z,v1,1");
  });
});

describe("the email box", () => {
  it("accepts only https links", () => {
    expect(linkProblem("https://example.com/a")).toBeNull();
    expect(linkProblem("example.com")).toBeNull();
    expect(linkProblem("http://example.com")).not.toBeNull();
    expect(linkProblem("javascript:alert(1)")).not.toBeNull();
    expect(linkProblem("")).not.toBeNull();
    expect(normalLink("example.com")).toBe("https://example.com");
  });
  it("says how a send went in one line", () => {
    expect(campaignLine({ status: "done", total: 41, sent: 39, failed: 0 })).toBe("39 of 41 got it");
    expect(campaignLine({ status: "sending", total: 41, sent: 12, failed: 0 })).toBe("Sending… 12 of 41");
  });
});
