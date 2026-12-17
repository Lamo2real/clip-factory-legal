// The invite email's link (docs/CONTRACTS.md §109.6): the fragment is read once and wiped; the code is everything after
// "&c="; a generated password always meets the pool's rules.
import { beforeEach, describe, expect, it } from "vitest";
import { passwordProblem } from "../src/lib/auth.ts";
import { cleanCode, forgetWelcomeLink, generatePassword, isWelcomePath, parseWelcomeHash, passwordChecks, takeWelcomeLink } from "../src/lib/welcomeLink.ts";

describe("parseWelcomeHash", () => {
  it("reads the email and the code", () => {
    expect(parseWelcomeHash("#e=sam%40example.com&c=Ab3-xY9")).toEqual({ email: "sam@example.com", code: "Ab3-xY9", altCode: null });
  });
  it("keeps everything after &c= as the code, even & and #", () => {
    const got = parseWelcomeHash("#e=sam%40example.com&c=Ab&3#x");
    expect(got.code).toBe("Ab&3#x");
  });
  it("offers the percent-decoded code second", () => {
    const got = parseWelcomeHash("#e=sam%40example.com&c=Ab%2B3");
    expect(got.code).toBe("Ab%2B3");
    expect(got.altCode).toBe("Ab+3");
  });
  it("copes with nothing, a cut-off link and a bad email", () => {
    expect(parseWelcomeHash("")).toEqual({ email: "", code: "", altCode: null });
    expect(parseWelcomeHash("#e=sam%40example.com").code).toBe("");
    expect(parseWelcomeHash("#e=nonsense&c=x").email).toBe("");
    expect(parseWelcomeHash("#e=%E0%A4%A&c=x").email).toBe("");
  });
});

describe("takeWelcomeLink", () => {
  beforeEach(() => forgetWelcomeLink());
  it("reads the address once and takes the fragment out of it", () => {
    history.replaceState(null, "", "/welcome#e=sam%40example.com&c=Secret1");
    const got = takeWelcomeLink();
    expect(got.email).toBe("sam@example.com");
    expect(got.code).toBe("Secret1");
    expect(location.hash).toBe("");
    expect(location.pathname).toBe("/welcome");
    // A second draw gets the same answer from memory.
    expect(takeWelcomeLink()).toBe(got);
  });
});

describe("small helpers", () => {
  it("knows the welcome path", () => {
    expect(isWelcomePath("/welcome")).toBe(true);
    expect(isWelcomePath("/welcome/")).toBe(true);
    expect(isWelcomePath("/")).toBe(false);
  });
  it("strips spaces and line breaks from a pasted code", () => {
    expect(cleanCode(" Ab3 \n xY9\t")).toBe("Ab3xY9");
  });
});

describe("the new password", () => {
  it("ticks each rule", () => {
    const ok = (p: string) => Object.fromEntries(passwordChecks(p).map((c) => [c.id, c.ok]));
    expect(ok("")).toEqual({ length: false, upper: false, lower: false, number: false, symbol: false });
    expect(ok("Abcdefghijk1!")).toEqual({ length: true, upper: true, lower: true, number: true, symbol: true });
  });
  it("makes passwords the pool accepts, without lookalikes", () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePassword();
      expect(p).toHaveLength(16);
      expect(passwordProblem(p)).toBeNull();
      expect(p).not.toMatch(/[0OolI1]/);
    }
  });
  it("gives a different one each time", () => {
    expect(generatePassword()).not.toBe(generatePassword());
  });
});
