// Make more like a hit (docs/CONTRACTS.md §77): Home's hits tile words, the celebration memory, the Review mark, the
// Settings switch rule, auto-posting's order and wait reason, and the mock API's rules and sentences.
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import { mockApi } from "../src/api/mock/index.ts";
import { seed } from "../src/api/mock/fixtures.ts";
import { hitFirst, SAME_MOMENT } from "../src/api/mock/autopost.ts";
import { followUpPickedFor, pickSource, VIRAL_ALREADY, VIRAL_GONE, VIRAL_NO_VIDEO, VIRAL_UNKNOWN } from "../src/api/mock/viral.ts";
import type { Clip, Job, ViralHit } from "../src/api/types.ts";
import {
  CELEBRATED_KEY,
  CELEBRATED_MAX,
  markHit,
  multipleLine,
  NO_VIDEO_LINE,
  seenHit,
  shortCount,
  tileWords,
  whyWords,
  autoPostsHits,
} from "../src/lib/viral.ts";
import { copiesAfterOriginals, hitMark } from "../src/screens/review/Review.tsx";
import { showsViralSwitch, VIRAL_FOLD } from "../src/screens/settings/LearnedBranch.tsx";
import { NOTIFY_DEFAULTS } from "../src/screens/settings/NotifyBranch.tsx";
import { findApple } from "../src/lib/settingsTree.ts";

const hit = (over: Partial<ViralHit>): ViralHit => ({
  clipId: "HIT",
  platform: "tiktok",
  views: 1_240_000,
  multiple: 6.2,
  check: "early",
  hours: 24,
  foundAt: "2026-12-12T10:00:00.000Z",
  state: "ready",
  followUp: { jobId: "JOB", clipId: "NEW" },
  ...over,
});

describe("Home's hits tile words (§5.3)", () => {
  it("making: Making…, Watch to the job", () => {
    expect(tileWords(hit({ state: "making", followUp: { jobId: "JOB" } }))).toEqual({
      status: "Making…",
      line: "6.2x your normal.",
      button: { label: "Watch", to: "/jobs/JOB" },
    });
  });
  it("ready: Ready, See it in Review at the clip", () => {
    expect(tileWords(hit({}))).toEqual({ status: "Ready", line: "6.2x your normal.", button: { label: "See it", to: "/review#clip-NEW" } });
  });
  it("posted: Posted, See it on the clip page", () => {
    expect(tileWords(hit({ state: "posted" }))).toEqual({ status: "Posted", line: "6.2x your normal.", button: { label: "See it", to: "/clips/NEW" } });
  });
  it("waiting: Waiting, no button", () => {
    expect(tileWords(hit({ state: "waiting", followUp: undefined }))).toEqual({ status: "Waiting", line: "6.2x your normal." });
  });
  it("no_video: Waiting, the add-a-video line, Make clips to Home", () => {
    expect(tileWords(hit({ state: "no_video", followUp: undefined }))).toEqual({
      status: "Waiting",
      line: NO_VIDEO_LINE,
      button: { label: "Make clips", to: "/" },
    });
    expect(NO_VIDEO_LINE).toBe("Add a new video to make more like it.");
  });
  it("off: Off, Make one (the owner's own tap)", () => {
    expect(tileWords(hit({ state: "off", followUp: undefined }))).toEqual({ status: "Off", line: "6.2x your normal.", button: { label: "Make one", make: true } });
  });
  it("no baseline (the 50,000 floor): no multiple line", () => {
    expect(tileWords(hit({ multiple: undefined })).line).toBe("");
    expect(multipleLine(3)).toBe("3x your normal.");
    expect(multipleLine(3.04)).toBe("3x your normal.");
    expect(multipleLine(0)).toBe("");
  });
  it("the Why fold: nothing posts without him, or his own auto-posting", () => {
    expect(whyWords(false)).toBe("Same kind of moment. Same start. About the same length. Nothing posts without you.");
    expect(whyWords(true)).toBe("Same kind of moment. Same start. About the same length. It goes out with your auto-posting.");
  });
  it("never promises auto-posting for a new edit of the same moment (auto-posting never posts it)", () => {
    const same = hit({ followUp: { jobId: "J", clipId: "N", mode: "same_moment" } });
    const fresh = hit({ followUp: { jobId: "J", clipId: "N", mode: "new_moment" } });
    expect(autoPostsHits(true, [fresh])).toBe(true);
    expect(autoPostsHits(true, [hit({ state: "making", followUp: { jobId: "J" } })])).toBe(true);
    expect(autoPostsHits(true, [fresh, same])).toBe(false);
    expect(autoPostsHits(false, [fresh])).toBe(false);
    expect(whyWords(autoPostsHits(true, [same]))).toBe("Same kind of moment. Same start. About the same length. Nothing posts without you.");
  });
  it("short counts like the agent", () => {
    expect(shortCount(940)).toBe("940");
    expect(shortCount(48_210)).toBe("48.2K");
    expect(shortCount(1_240_000)).toBe("1.2M");
    expect(shortCount(2_000_000)).toBe("2M");
    expect(shortCount(999_960)).toBe("1M");
  });
});

describe("the celebration plays once per hit", () => {
  beforeEach(() => localStorage.clear());
  it("remembers a hit once seen", () => {
    expect(seenHit("A")).toBe(false);
    markHit("A");
    expect(seenHit("A")).toBe(true);
    markHit("A");
    expect(JSON.parse(localStorage.getItem(CELEBRATED_KEY)!)).toEqual(["A"]);
  });
  it("keeps the newest 50", () => {
    for (let i = 0; i < CELEBRATED_MAX + 5; i++) markHit(`C${i}`);
    const kept = JSON.parse(localStorage.getItem(CELEBRATED_KEY)!) as string[];
    expect(kept).toHaveLength(50);
    expect(seenHit("C0")).toBe(false);
    expect(seenHit(`C${CELEBRATED_MAX + 4}`)).toBe(true);
  });
  it("bad storage is no error", () => {
    localStorage.setItem(CELEBRATED_KEY, "{not json");
    expect(seenHit("A")).toBe(false);
    markHit("A");
    expect(seenHit("A")).toBe(true);
  });
});

describe("Settings", () => {
  it("the Make more like a hit switch shows only when the API sends a boolean", () => {
    expect(showsViralSwitch({ viralFollowUp: { on: true } })).toBe(true);
    expect(showsViralSwitch({ viralFollowUp: { on: false } })).toBe(true);
    expect(showsViralSwitch({})).toBe(false);
    expect(showsViralSwitch(null)).toBe(false);
    expect(showsViralSwitch({ viralFollowUp: {} as { on: boolean } })).toBe(false);
  });
  it("its words", () => {
    const a = findApple("viral-more")!.apple;
    expect(a.name).toBe("Make more like a hit");
    expect(a.leaf).toBe("When a clip goes viral, it makes 1 more for Review.");
    expect(a.words).toEqual(expect.arrayContaining(["viral", "hit", "went viral", "similar"]));
    expect(VIRAL_FOLD).toBe("Nothing posts without you or your auto-posting. Up to 3 a day.");
    expect(findApple("notify-viral")!.apple.name).toBe("A clip is a hit");
    expect(findApple("auto-post-next")!.apple.leaf).toBe("Clips like your hits go first. Then the oldest.");
    expect(NOTIFY_DEFAULTS.viral).toBe(true);
  });
});

describe("Review's mark and order", () => {
  const clip = (clipId: string, over: Partial<Clip> = {}): Clip => ({ clipId, jobId: "J", rank: 1, ...over }) as Clip;
  const of = (mode: "new_moment" | "same_moment") => ({ clipId: "O", jobId: "J0", postId: "P", platform: "tiktok" as const, mode });
  it("Like your hit, or New edit of your hit", () => {
    expect(hitMark(clip("A"))).toBeNull();
    expect(hitMark(clip("A", { followUpOf: of("new_moment") }))).toBe("Like your hit");
    expect(hitMark(clip("A", { followUpOf: of("same_moment") }))).toBe("New edit of your hit");
  });
  it("a follow-up sits right after its original when both are in the list", () => {
    const list = [clip("F", { followUpOf: of("new_moment") }), clip("X"), clip("O"), clip("Y")];
    expect(copiesAfterOriginals(list).map((c) => c.clipId)).toEqual(["X", "O", "F", "Y"]);
    // Its original not in Review (it is posted): the list keeps its order.
    expect(copiesAfterOriginals([clip("F", { followUpOf: of("new_moment") }), clip("X")]).map((c) => c.clipId)).toEqual(["F", "X"]);
  });
});

describe("auto-posting (§46.5 amended)", () => {
  it("clips like a hit go first; a new edit of the same moment does not, and waits", () => {
    expect(hitFirst({ followUpOf: { clipId: "O", jobId: "J", postId: "P", platform: "tiktok", mode: "new_moment" } })).toBe(0);
    expect(hitFirst({ followUpOf: { clipId: "O", jobId: "J", postId: "P", platform: "tiktok", mode: "same_moment" } })).toBe(1);
    expect(hitFirst({})).toBe(1);
    expect(SAME_MOMENT).toBe("It's a new edit of a clip already up. It waits for you.");
  });
});

describe("the mock API (word for word with the API)", () => {
  it("lists the seeded hits newest first, with the live state", async () => {
    const api = mockApi(seed());
    const list = await api.listViral();
    expect(list.on).toBe(true);
    expect(list.hits.map((h) => [h.platform, h.views, h.state])).toEqual([
      ["youtube", 84_000, "making"],
      ["tiktok", 1_240_000, "ready"],
    ]);
    const tt = list.hits[1]!;
    expect(tt.multiple).toBe(6.2);
    expect(tt.check).toBe("early");
    expect(tt.hours).toBe(24);
    const review = await api.listClips({ status: "review" });
    const follow = review.find((c) => c.clipId === tt.followUp?.clipId)!;
    expect(follow.followUpOf?.mode).toBe("new_moment");
    expect(follow.pickedFor).toBe("Like your hit: 1.2M views on TikTok");
  });

  it("Make one: refused while it is making one or the clip is gone; starts a 1-clip job when off", async () => {
    const store = seed();
    const api = mockApi(store);
    const tt = store.viral!.find((v) => v.platform === "tiktok")!;
    await expect(api.makeViral(tt.clipId)).rejects.toMatchObject({ status: 409, message: VIRAL_ALREADY });
    await expect(api.makeViral("NOPE")).rejects.toMatchObject({ status: 404, message: VIRAL_GONE });
    tt.state = "off";
    const { jobId } = await api.makeViral(tt.clipId);
    const job = store.jobs.find((j) => j.jobId === jobId)!;
    expect(job.clipTarget).toEqual({ min: 1, max: 1 });
    expect(job.followUpOf).toEqual({ clipId: tt.clipId, jobId: tt.jobId, postId: tt.postId, platform: "tiktok" });
    expect(job.campaignId).toBeUndefined();
    expect(tt.state).toBe("making");
    tt.state = "no_source";
    await expect(api.makeViral(tt.clipId)).rejects.toMatchObject({ status: 409, message: VIRAL_NO_VIDEO });
  });

  it("reads the live state like the API: a failed or canceled job waits, a posted follow-up shows posted, and the mode rides along", async () => {
    const store = seed();
    const api = mockApi(store);
    const yt = store.viral!.find((v) => v.platform === "youtube")!;
    const tt = store.viral!.find((v) => v.platform === "tiktok")!;
    const ytJob = store.jobs.find((j) => j.jobId === yt.followUpJobId)!;
    for (const status of ["failed", "canceled"] as const) {
      ytJob.status = status;
      expect((await api.listViral()).hits.find((h) => h.clipId === yt.clipId)?.state).toBe("waiting");
    }
    expect(yt.state).toBe("making"); // read only
    let shown = (await api.listViral()).hits.find((h) => h.clipId === tt.clipId)!;
    expect(shown.followUp?.mode).toBe("new_moment");
    const follow = store.clips.find((c) => c.clipId === shown.followUp?.clipId)!;
    follow.followUpOf = { ...follow.followUpOf!, mode: "same_moment" };
    follow.status = "posted";
    shown = (await api.listViral()).hits.find((h) => h.clipId === tt.clipId)!;
    expect([shown.state, shown.followUp?.mode]).toEqual(["posted", "same_moment"]);
    expect(tt.state).toBe("ready");
  });

  it("an old upload has no video left", () => {
    const now = Date.parse("2026-12-14T00:00:00Z");
    const job = (type: "link" | "upload", daysOld: number) =>
      ({ source: { type, platform: type === "link" ? "youtube" : "upload" }, createdAt: new Date(now - daysOld * 86_400_000).toISOString() }) as Job;
    expect(pickSource(job("link", 40), now)).toBe("same_video");
    expect(pickSource(job("upload", 12), now)).toBe("same_video");
    expect(pickSource(job("upload", 14), now)).toBe("no_source");
    expect(pickSource(undefined, now)).toBe("no_source");
  });

  it("the same_moment words", () => {
    expect(followUpPickedFor({ views: 48_210, platform: "youtube" }, "same_moment")).toBe("New edit of your hit: 48.2K views on YouTube");
  });

  it("settings: { on } merged; anything else refused with the API's sentence", async () => {
    const api = mockApi(seed());
    expect((await api.putSettings({ viralFollowUp: { on: false } })).viralFollowUp).toEqual({ on: false });
    expect((await api.putSettings({ notify: { ready: true, stopped: true, resumed: true, steps: false, viral: false } })).notify?.viral).toBe(false);
    const bad = await api.putSettings({ viralFollowUp: { on: true, every: 2 } as unknown as { on: boolean } }).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect((bad as ApiError).message).toBe(VIRAL_UNKNOWN);
    const notBool = await api.putSettings({ viralFollowUp: { on: "yes" } as unknown as { on: boolean } }).catch((e: unknown) => e);
    expect((notBool as ApiError).message).toBe(VIRAL_UNKNOWN);
  });
});
