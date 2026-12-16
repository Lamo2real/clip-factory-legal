import { describe, expect, it } from "vitest";
import { PICK_WHOSE, tiktokBlockReason, USE_MINE_FIRST, type TikTokBlockFacts } from "../src/lib/tiktokChoices.ts";

const base: TikTokBlockFacts = {
  on: true,
  ready: false,
  error: false,
  asking: false,
  answered: true,
  tooLong: false,
  privacy: "PUBLIC_TO_EVERYONE",
  campaignProblem: null,
  noWhose: false,
};

describe("tiktokBlockReason", () => {
  it("says nothing when TikTok is off or ready", () => {
    expect(tiktokBlockReason({ ...base, on: false, error: true })).toBeNull();
    expect(tiktokBlockReason({ ...base, ready: true, error: true })).toBeNull();
  });

  it("checks in order: error, asking, not answered, too long, privacy, campaign, whose", () => {
    const all = { ...base, error: true, asking: true, answered: false, tooLong: true, privacy: "", campaignProblem: "Campaign.", noWhose: true };
    expect(tiktokBlockReason(all)).toBe("TikTok did not answer. Tap Ask TikTok again, or untick TikTok.");
    expect(tiktokBlockReason({ ...all, error: false })).toBe("Asking TikTok…");
    expect(tiktokBlockReason({ ...all, error: false, asking: false })).toBe(USE_MINE_FIRST);
    const answered = { ...all, error: false, asking: false, answered: true };
    expect(tiktokBlockReason(answered)).toBe("This clip is too long for TikTok. Untick TikTok to upload it to the rest.");
    expect(tiktokBlockReason({ ...answered, tooLong: false })).toBe("Pick who can see it on TikTok first.");
    expect(tiktokBlockReason({ ...answered, tooLong: false, privacy: "PUBLIC_TO_EVERYONE" })).toBe("Campaign.");
    expect(tiktokBlockReason({ ...answered, tooLong: false, privacy: "PUBLIC_TO_EVERYONE", campaignProblem: null })).toBe(
      `${PICK_WHOSE} Pick Your brand or Branded content on TikTok first.`,
    );
  });

  it("ends on Branded content's privacy rule, else asks whose", () => {
    expect(tiktokBlockReason({ ...base, privacy: "SELF_ONLY" })).toMatch(/^Branded content can't be /);
    expect(tiktokBlockReason(base)).toBe("Pick Your brand or Branded content on TikTok first.");
  });
});
