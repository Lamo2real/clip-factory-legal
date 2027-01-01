// A person the owner invited connects and posts without the owner (docs/CONTRACTS.md §110): the words, the Settings map
// they see, and the TikTok helper download.
import { describe, expect, it } from "vitest";
import { friendlyMessage } from "../src/api/errors.ts";
import { ApiError } from "../src/api/errors.ts";
import { appleAllowed, visibleTrees, TREES } from "../src/lib/settingsTree.ts";
import { canRunHelper, GATEKEEPER_STEPS, HELPER_MAC_ONLY, HELPER_STEPS, HELPER_ZIP_PATH } from "../src/lib/tiktokHelperDownload.ts";
import { memberResultCopy, resultCopy, RESULT_CODES, GUIDES, SETUP_ORDER } from "../src/setup/index.ts";
import { OLD_CODE, PAUSED_NOTE } from "../src/lib/auth.ts";

const MEMBER = { owner: false, features: { stories: false, money: false, contentRewards: false, follows: false, developerKeys: false } };

describe("what a member reads never sends them to the owner", () => {
  it("has no 'ask the owner' anywhere in the sentences", () => {
    const texts: string[] = [OLD_CODE, PAUSED_NOTE, friendlyMessage(new ApiError(429, "job_limit", "")), friendlyMessage(new ApiError(403, "paused", ""))];
    for (const p of SETUP_ORDER) texts.push(...Object.values(memberResultCopy(p)));
    for (const t of texts) expect(t.toLowerCase()).not.toContain("ask the owner");
  });
  it("tells a member nothing about developer keys, steps or consoles", () => {
    for (const p of SETUP_ORDER) {
      for (const [code, text] of Object.entries(memberResultCopy(p))) {
        expect(text, `${p} ${code}`).not.toMatch(/\bstep\b|\bsteps\b|key|developer|console/i);
      }
    }
  });
  it("every connect result has a sentence, account_taken included", () => {
    for (const p of SETUP_ORDER) {
      for (const code of RESULT_CODES) {
        expect(resultCopy(p)[code]).toBeTruthy();
        expect(memberResultCopy(p)[code]).toBeTruthy();
      }
      expect(resultCopy(p).account_taken).toContain(GUIDES[p].name);
    }
  });
});

describe("Settings for a member", () => {
  const apples = (access: Parameters<typeof visibleTrees>[1]) => visibleTrees(false, access).flatMap((t) => t.branches.flatMap((b) => b.apples.map((a) => a.id)));
  it("hides Content Rewards, campaigns, the streamer keys and the review words", () => {
    const seen = apples(MEMBER);
    for (const id of ["contentrewards", "campaigns", "campaign-finder", "streamer-keys", "notify-contentrewards", "money-contentrewards", "people-reviews"]) {
      expect(seen, id).not.toContain(id);
    }
  });
  it("keeps them all for the owner", () => {
    const seen = apples({ owner: true });
    for (const id of ["contentrewards", "campaigns", "campaign-finder", "streamer-keys", "people-reviews"]) expect(seen, id).toContain(id);
  });
  it("lets a member with the feature on see its apples", () => {
    const rewards = TREES.flatMap((t) => t.branches.flatMap((b) => b.apples)).find((a) => a.id === "contentrewards")!;
    expect(appleAllowed(rewards, { owner: false, features: { contentRewards: true } })).toBe(true);
    expect(appleAllowed(rewards, MEMBER)).toBe(false);
  });
});

describe("the TikTok helper download", () => {
  it("is a zip on the app's own address, in three steps", () => {
    expect(HELPER_ZIP_PATH).toBe("/helper/Clip-Factory-TikTok-Helper.zip");
    expect(HELPER_STEPS).toHaveLength(3);
    expect(GATEKEEPER_STEPS.length).toBeGreaterThan(0);
  });
  it("only a Mac or a Windows PC can run it, and the others are told kindly", () => {
    for (const os of ["mac", "windows"] as const) expect(canRunHelper(os)).toBe(true);
    for (const os of ["linux", "ios", "android", "chromeos", "unknown"] as const) expect(canRunHelper(os)).toBe(false);
    expect(HELPER_MAC_ONLY).toMatch(/Mac/);
    expect(HELPER_MAC_ONLY).toMatch(/Windows/);
  });
});
