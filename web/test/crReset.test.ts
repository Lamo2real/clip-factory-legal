// The Content Rewards store forgets everything on sign-out (lib/contentRewards.ts resetCr): an overview call still on
// its way then belongs to the session before, so its answer is dropped and never brings the owner's data back.
import { describe, expect, it, vi } from "vitest";
import type { Api, CrOverview } from "../src/api/types.ts";

let current: Partial<Api> = {};
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => current as Api }));
vi.mock("../src/lib/live.ts", () => ({ onLiveSignal: () => () => undefined, useLiveEvents: () => undefined }));

const { crSnapshot, reloadCr, resetCr, startCr } = await import("../src/lib/contentRewards.ts");

const overview = (name: string) => ({ connection: { status: name }, campaigns: [], waitingSends: [] }) as unknown as CrOverview;

describe("Content Rewards store", () => {
  it("an answer that lands after a reset is dropped, and the next session reads its own", async () => {
    let answer: (o: CrOverview) => void = () => undefined;
    current = { crOverview: () => new Promise<CrOverview>((r) => (answer = r)) };
    const before = startCr();
    resetCr();
    answer(overview("connected"));
    await before;
    expect(crSnapshot().state).toBe("loading");
    current = { crOverview: async () => overview("needs_reconnect") };
    await reloadCr();
    expect(crSnapshot().data?.connection.status).toBe("needs_reconnect");
    resetCr();
  });
});
