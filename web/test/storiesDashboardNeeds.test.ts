// The Dashboard's Needs you (docs/CONTRACTS.md §96): one row per fix, design jobs that wait on the owner, the row's
// mark, and the setup card's one line. The mock answers as the API's dashboard.py does.
import { describe, expect, it } from "vitest";
import { draftRows, groupFixes } from "../src/stories/api/mock/dashboard.ts";
import type { StoredVehicleDraft } from "../src/stories/api/mock/store.ts";
import type { StoriesDashboard } from "../src/stories/api/types.ts";
import { needCaption, needTitle, rowIcon, sentenceShown, setupSlate } from "../src/stories/screens/Dashboard.tsx";

type Row = StoriesDashboard["needsYou"][number];
const post = (id: string, platform: Row["platform"], href: string, sentence = "It needs connecting again."): Row => ({ publishingJobId: id, storyId: `s-${id}`, title: `Video ${id}`, platform, sentence, href });

describe("one row per fix", () => {
  it("an account and the posts it stopped are one row, the account's, saying how many posts wait", () => {
    const account: Row = { publishingJobId: null, storyId: null, title: "Facebook", platform: "facebook", sentence: "This Facebook account needs connecting again.", href: "/stories/connections/facebook" };
    const other = post("3", "tiktok", "/stories/connections/tiktok");
    const rows = groupFixes([post("1", "facebook", "/stories/connections/facebook"), other, post("2", "facebook", "/stories/connections/facebook"), account]);
    expect(rows).toEqual([{ ...account, sentence: "This Facebook account needs connecting again. 2 posts wait for it.", waiting: 2 }, other]);
  });

  it("posts alone on one fix are one row named by the platform, with no Try again", () => {
    const [row, ...rest] = groupFixes([post("1", "tiktok", "/stories/connections/tiktok"), post("2", "tiktok", "/stories/connections/tiktok")]);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ publishingJobId: null, storyId: null, title: "TikTok", waiting: 2, sentence: "It needs connecting again. 2 posts wait for it." });
  });

  it("a post whose fix is its own Review page stays its own row", () => {
    const rows = [post("1", "tiktok", "/stories/review/a"), post("2", "tiktok", "/stories/review/b")];
    expect(groupFixes(rows)).toEqual(rows);
  });
});

const job = (n: number, more: Partial<StoredVehicleDraft>): StoredVehicleDraft =>
  ({ draftId: `d${n}`, workspaceId: "stories", name: "", kind: "car", status: "ready", options: [], message: null, createdAt: `2026-11-15T10:0${n}:00.000Z`, ...more }) as StoredVehicleDraft;

describe("design jobs in Needs you", () => {
  it("ready and not saved, a save problem and a job that stopped by itself; never designing, saved or cancelled", () => {
    const option = { name: "Bolt" } as StoredVehicleDraft["options"][number];
    const rows = draftRows([
      job(1, { name: "Bolt", options: [option, option] }),
      job(2, { kind: "person", options: [option] }),
      job(3, { status: "failed", message: "The helper stopped. Tap Try again." }),
      job(4, { status: "failed", message: "Stopped. Tap Try again." }),
      job(5, { options: [option], savedCharacterId: "c1" }),
      job(6, { status: "designing" }),
      job(7, { kind: "person", characterId: "c2", options: [option, option] }),
    ]);
    expect(rows.map((r) => [r.title, r.sentence, r.href, r.draftKind])).toEqual([
      ["New character", "Ready. Open it and pick one.", "/stories/characters/c2?draft=d7", "person"],
      ["New vehicle", "The helper stopped. Tap Try again.", "/stories/vehicles/draft/d3", "car"],
      ["New character", "Ready. Open it and save it.", "/stories/vehicles/draft/d2", "person"],
      ["Bolt", "Ready. Open it and pick one.", "/stories/vehicles/draft/d1", "car"],
    ]);
  });

  it("a job's row shows a person or a vehicle, a video's the screen", () => {
    expect(rowIcon({ draftKind: "person" })).toBe("face");
    expect(rowIcon({ draftKind: "car" })).toBe("car");
    expect(rowIcon({})).toBe("screen");
  });
});

// §101 S14 (the reel look): the setup card is the slate, so its one line became the slate's title (the next step) and one
// short caption (a platform step names whose account); the same check: the next step, or that Finish closes it.
describe("the setup card", () => {
  it("says the next step as the slate's title, or that Finish closes it", () => {
    expect(setupSlate([{ step: "tiktok", label: "Connect TikTok" }, { step: "x", label: "Connect X" }])).toEqual({ title: "Connect TikTok", caption: "Clips Funded's own account" });
    expect(setupSlate([{ step: "model", label: "Pick the default model" }])).toEqual({ title: "Pick the default model", caption: "Set up Clips Funded" });
    expect(setupSlate([])).toEqual({ title: "All set", caption: "Tap Finish" });
  });
});

describe("a Needs you row's one line (§101 S14)", () => {
  const accounts: StoriesDashboard["accounts"] = [
    { platform: "tiktok", status: "needs_reconnect", accountName: "@clips.funded" },
    { platform: "youtube", status: "connected", accountName: "Clips Funded" },
  ];
  it("an account row says what to do with the platform, and names the account and how many posts wait", () => {
    const row = { href: "/stories/connections/tiktok", storyId: null, platform: "tiktok" as const, title: "TikTok", waiting: 2 };
    expect(needTitle(row, accounts)).toBe("Reconnect TikTok");
    expect(needCaption(row, accounts)).toBe("@clips.funded · 2 posts wait");
    expect(needTitle({ ...row, href: "/stories/connections/youtube", platform: "youtube" }, accounts)).toBe("Check YouTube");
  });
  it("a stopped post keeps its video's title and names where it was going, and to which account", () => {
    const row = { href: "/stories/review/s1", storyId: "s1", platform: "youtube" as const, title: "The sandwich tower" };
    expect(needTitle(row, accounts)).toBe("The sandwich tower");
    expect(needCaption(row, accounts)).toBe("YouTube · Clips Funded");
    expect(needCaption({ ...row, platform: "instagram" }, accounts)).toBe("Instagram · no account yet");
  });
  // The review (never drop which account, an error or its fix): a post an account stops names the fix; the caption
  // says "no account yet" only when there truly is none; and a post's or an account's sentence is on the row.
  it("a post an account stops is titled by the fix, and its sentence is always on the row", () => {
    const more: StoriesDashboard["accounts"] = [...accounts, { platform: "x", status: "same_as_clips", accountName: "Clip Factory" }, { platform: "facebook", status: "connected", accountName: null }];
    const post = { href: "/stories/connections/x", storyId: "s9", platform: "x" as const, title: "Bolt ties his shoes" };
    expect(needTitle(post, more)).toBe("Change the X account");
    expect(needCaption(post, more)).toBe("X · Clip Factory");
    expect(needTitle({ ...post, platform: "tiktok", href: "/stories/connections/tiktok" }, more)).toBe("Reconnect TikTok");
    expect(needCaption({ storyId: "s3", platform: "facebook" }, more)).toBe("Facebook");
    expect(needCaption({ storyId: null, platform: "facebook" }, more)).toBe("Facebook");
    expect(sentenceShown({ platform: "x", publishingJobId: "p1" })).toBe(true);
    expect(sentenceShown({ platform: "tiktok", publishingJobId: null })).toBe(true);
    expect(sentenceShown({ platform: null, publishingJobId: null })).toBe(false);
  });
  it("a video to check and a design job say what they are", () => {
    expect(needCaption({ storyId: "s2", platform: null }, accounts)).toBe("Needs a check");
    expect(needCaption({ storyId: null, platform: null, draftKind: "car" }, accounts)).toBe("Vehicle design");
  });
});
