import { describe, expect, it } from "vitest";
import { GAME_NAME_MAX, GAMES, SPLIT_OFF, gameLabel, splitMissing, splitPayload, splitReady, type SplitState } from "../src/lib/splitScreen.ts";
import { mockApi as createMockApi } from "../src/api/mock/index.ts";

const video = { key: "uploads/mock-owner/1/game.mp4", filename: "game.mp4" };
const on = (p: Partial<SplitState> = {}): SplitState => ({ ...SPLIT_OFF, on: true, ...p });

describe("split screen", () => {
  it("is off by default and then never holds Make clips back", () => {
    expect(SPLIT_OFF.on).toBe(false);
    expect(splitReady(SPLIT_OFF)).toBe(true);
    expect(splitMissing(SPLIT_OFF)).toBeNull();
    // Off, a picked game and video are never sent.
    expect(splitPayload({ ...SPLIT_OFF, game: "subway_surfers", video })).toBeUndefined();
  });

  it("ticked, needs a game first, then the game video", () => {
    expect(splitMissing(on())).toBe("Pick a game.");
    expect(splitMissing(on({ game: "subway_surfers" }))).toBe("Add your game video.");
    expect(splitMissing(on({ game: "subway_surfers", uploading: true }))).toBe("Wait for your game video.");
    expect(splitReady(on({ game: "subway_surfers" }))).toBe(false);
    expect(splitReady(on({ game: "minecraft_parkour", video }))).toBe(true);
  });

  it("Other needs a name of 1 to 40 characters", () => {
    expect(splitMissing(on({ game: "other", video }))).toBe("Type the game's name.");
    expect(splitMissing(on({ game: "other", gameName: "   ", video }))).toBe("Type the game's name.");
    expect(splitMissing(on({ game: "other", gameName: "x".repeat(GAME_NAME_MAX + 1), video }))).toBe("Type the game's name.");
    expect(splitReady(on({ game: "other", gameName: " GTA 5 ", video }))).toBe(true);
  });

  it("sends exactly the API's shape", () => {
    expect(splitPayload(on({ game: "subway_surfers", gameName: "ignored", video }))).toEqual({ game: "subway_surfers", ...video });
    expect(splitPayload(on({ game: "other", gameName: " GTA 5 ", video }))).toEqual({ game: "other", gameName: "GTA 5", ...video });
    expect(splitPayload(on({ game: "subway_surfers" }))).toBeUndefined();
  });

  it("labels the three games", () => {
    expect(GAMES.map((g) => g.label)).toEqual(["Subway Surfers", "Minecraft parkour", "Other"]);
    expect(gameLabel({ game: "subway_surfers" })).toBe("Subway Surfers");
    expect(gameLabel({ game: "minecraft_parkour" })).toBe("Minecraft parkour");
    expect(gameLabel({ game: "other", gameName: "GTA 5" })).toBe("GTA 5");
  });
});

describe("mock API split screen", () => {
  const source = { type: "link" as const, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" };
  const clipTarget = { min: 1, max: 1 };

  it("checks it with the API's sentences and echoes it back", async () => {
    const api = createMockApi();
    const up = await api.createUpload({ filename: "game.mp4", contentType: "video/mp4", size: 1000 });
    const make = (splitScreen: unknown) => api.createJob({ source, clipTarget, splitScreen } as Parameters<typeof api.createJob>[0]);
    await expect(make({ game: "tetris", key: up.key, filename: "game.mp4" })).rejects.toThrow("Pick which game it is.");
    await expect(make({ game: "other", key: up.key, filename: "game.mp4" })).rejects.toThrow("Type the game's name.");
    await expect(make({ game: "subway_surfers", filename: "game.mp4" })).rejects.toThrow("Add your game video.");
    await expect(make({ game: "subway_surfers", key: "uploads/someone/1/x.mp4", filename: "x.mp4" })).rejects.toThrow("That video does not belong to you.");
    await expect(make({ game: "subway_surfers", key: "uploads/mock-owner/nope/x.mp4", filename: "x.mp4" })).rejects.toThrow("We could not find your game video. Add it again.");
    const job = await make({ game: "subway_surfers", key: up.key, filename: "game.mp4" });
    expect(job.splitScreen).toEqual({ game: "subway_surfers", key: up.key, filename: "game.mp4" });
    expect((await api.getJob(job.jobId)).job.splitScreen).toEqual(job.splitScreen);
    const plain = await api.createJob({ source, clipTarget });
    expect(plain.splitScreen).toBeUndefined();
  });
});
