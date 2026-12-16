// §101 S15: Review's mono tag row and the account it posts from.
import { describe, expect, it } from "vitest";
import { postingHandles, timecode } from "../src/stories/screens/Review.tsx";

describe("Clips Funded Review in the reel look (§101 S15)", () => {
  it("the length is a timecode", () => {
    expect(timecode(45)).toBe("0:45");
    expect(timecode(65)).toBe("1:05");
    expect(timecode(39.6)).toBe("0:40");
    expect(timecode(-3)).toBe("0:00");
  });

  it("the Post it panel names each connected handle once, with its @", () => {
    expect(
      postingHandles([
        { handle: "clips.funded", connectionStatus: "connected" },
        { handle: "@clips.funded", connectionStatus: "connected" },
        { handle: "other", connectionStatus: "needs_reconnect" },
        { handle: null, connectionStatus: "connected" },
      ] as never),
    ).toEqual(["@clips.funded"]);
    expect(postingHandles([])).toEqual([]);
  });
});
