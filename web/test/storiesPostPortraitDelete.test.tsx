// Everything in Clips Funded can be deleted (docs/CONTRACTS.md §62): each post row on Review › Posts has Delete (or
// Cancel post for a post not sent yet) with a sheet that says what happens ("It won't be posted.", or a posted one
// stays on its platform), none while it is being sent; a character's AI picture has Remove with its own sheet. The
// mock's rules match the API's (publish.delete_job, DELETE …/portrait). Rendered with the mock (fake timers).
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/Toasts.tsx";
import { setStoriesApi } from "../src/stories/api/client.ts";
import { mockStoriesApi } from "../src/stories/api/mock/index.ts";
import { SEED_IDS } from "../src/stories/api/mock/stories.ts";
import { setMockLatency, type MockStore } from "../src/stories/api/mock/store.ts";
import type { Character, PublishingJob, StoriesApi } from "../src/stories/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { PostsPanel, postDeleteWords } = await import("../src/stories/studio/PostsPanel.tsx");
const { Portrait, PORTRAIT_WORDS } = await import("../src/stories/studio/References.tsx");

type MockWindow = Window & { __cfStoriesMock?: { knobs?: Record<string, unknown>; store?: MockStore } };

let api: StoriesApi;
let store: MockStore;
let host: HTMLElement | undefined;
let root: Root | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  setMockLatency(0);
  const w = window as MockWindow;
  w.__cfStoriesMock = { knobs: { publishMs: 60_000 } };
  api = mockStoriesApi();
  setStoriesApi(api);
  store = w.__cfStoriesMock.store!;
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
  setStoriesApi(null);
  setMockLatency(null);
  vi.useRealTimers();
});

async function wait(ms = 50) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function show(node: ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<ToastProvider>{node}</ToastProvider>));
  await wait();
}

const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
function button(name: string, within: ParentNode = document): HTMLElement {
  const hit = Array.from(within.querySelectorAll<HTMLElement>("button")).find((b) => b.textContent?.trim() === name);
  if (!hit) throw new Error(`no button "${name}"`);
  return hit;
}
async function click(el: HTMLElement) {
  await act(async () => el.click());
  await wait();
}

function job(status: PublishingJob["publishingStatus"], extra: Partial<PublishingJob> = {}): PublishingJob {
  return {
    publishingJobId: "J1",
    workspaceId: "stories",
    contentId: "S1",
    socialAccountId: "stories.tiktok",
    platform: "tiktok",
    publishingStatus: status,
    accountName: "Clips Funded",
    createdAt: "2026-11-29T10:00:00.000Z",
    updatedAt: "2026-11-29T10:00:00.000Z",
    ...extra,
  };
}

describe("postDeleteWords", () => {
  it("cancels a post not sent yet: queued, waiting for room, or waiting for the Mac", () => {
    for (const j of [job("queued"), job("publishing", { waiting: "Waiting: …" }), job("mac", { mac: { state: "waiting", since: "x" } })]) {
      const w = postDeleteWords(j);
      expect(w).toMatchObject({ cancel: true, button: "Cancel post", title: "Cancel the TikTok post?", lines: ["It won't be posted."] });
    }
  });
  it("says a posted one stays on its platform, and a stopped one just leaves the list", () => {
    expect(postDeleteWords(job("posted", { platform: "youtube" }))).toMatchObject({ cancel: false, button: "Delete", title: "Delete the YouTube post?", lines: ["This only removes it from the app. It stays on YouTube."] });
    expect(postDeleteWords(job("failed"))?.lines).toEqual(["It goes from this list."]);
    expect(postDeleteWords(job("needs_attention"))?.button).toBe("Delete");
    expect(postDeleteWords(job("mac", { mac: { state: "stopped", since: "x" } }))?.button).toBe("Delete");
  });
  it("offers nothing while it is being sent", () => {
    expect(postDeleteWords(job("publishing"))).toBeNull();
    expect(postDeleteWords(job("mac", { mac: { state: "working", since: "x" } }), { spinner: true })).toBeNull();
  });
});

describe("the mock's deletePublishing", () => {
  const add = (status: PublishingJob["publishingStatus"], extra: Partial<PublishingJob> = {}) => {
    const j = job(status, { publishingJobId: `J-${status}`, ...extra });
    store.publishing.unshift(j);
    return j.publishingJobId;
  };
  it("cancels, removes, and refuses one being sent", async () => {
    vi.useRealTimers();
    const queued = add("queued");
    const posted = add("posted", { url: "https://www.tiktok.com/@a/video/1" });
    const sending = add("publishing");
    await api.deletePublishing("stories", queued);
    await api.deletePublishing("stories", posted);
    const refused = await api.deletePublishing("stories", sending).catch((e: unknown) => e as { status: number; message: string });
    expect(refused).toMatchObject({ status: 409, message: "It is being posted right now. Wait a minute, then look again." });
    const ids = store.publishing.map((p) => p.publishingJobId);
    expect(ids).not.toContain(queued);
    expect(ids).not.toContain(posted);
    expect(ids).toContain(sending);
    expect(await api.deletePublishing("stories", "nope").catch((e: unknown) => (e as { status: number }).status)).toBe(404);
  });
});

describe("Review › Posts", () => {
  function Panel({ initial }: { initial: PublishingJob[] }) {
    const [jobs, setJobs] = useState(initial);
    return <PostsPanel jobs={jobs} onRetry={() => undefined} busyId={null} ws="stories" onDeleted={(j) => setJobs((l) => l.filter((x) => x.publishingJobId !== j.publishingJobId))} />;
  }

  it("Cancel post asks first, then the post is canceled and leaves the list", async () => {
    const j = job("queued", { publishingJobId: "J-q", platform: "instagram" });
    store.publishing.unshift(structuredClone(j));
    await show(<Panel initial={[j]} />);
    await click(button("Cancel post"));
    expect(sheet()?.textContent).toContain("Cancel the Instagram post?");
    expect(sheet()?.textContent).toContain("It won't be posted.");
    await click(button("Keep it", sheet()!));
    expect(sheet()).toBeNull();
    expect(store.publishing.some((p) => p.publishingJobId === "J-q")).toBe(true);
    await click(button("Cancel post"));
    await click(button("Cancel post", sheet()!));
    expect(store.publishing.some((p) => p.publishingJobId === "J-q")).toBe(false);
    expect(document.querySelectorAll(".st-s-post")).toHaveLength(0);
  });

  it("a posted row's Delete says it stays on the platform; a row being sent has no Delete", async () => {
    const posted = job("posted", { publishingJobId: "J-p", url: "https://www.tiktok.com/@a/video/1" });
    const sending = job("publishing", { publishingJobId: "J-s", platform: "youtube" });
    store.publishing.unshift(structuredClone(posted), structuredClone(sending));
    await show(<Panel initial={[posted, sending]} />);
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".st-s-post"));
    expect(rows[1]!.textContent).not.toMatch(/Delete|Cancel post/);
    await click(button("Delete", rows[0]!));
    expect(sheet()?.textContent).toContain("This only removes it from the app. It stays on TikTok.");
    await click(button("Delete", sheet()!));
    expect(store.publishing.some((p) => p.publishingJobId === "J-p")).toBe(false);
    expect(document.querySelectorAll(".st-s-post")).toHaveLength(1);
  });
});

describe("a character's AI picture", () => {
  it("Remove asks first, then the character has no AI picture", async () => {
    const id = SEED_IDS.characters.pip;
    const c = store.characters.find((x) => x.characterId === id)!;
    c.portrait = { assetId: "A1", url: "data:image/png;base64,AA==" };
    store.assets.push({ assetId: "A1", kind: "portrait", storyId: null, characterId: id, title: c.name, url: c.portrait.url, contentType: "image/png", bytes: 1, version: null, createdAt: "x", meta: { current: 1 } });
    let seen: Character | null = null;
    function Host() {
      const [ch, setCh] = useState<Character>(structuredClone(c));
      return (
        <Portrait
          ws="stories"
          character={ch}
          aiOn
          onChange={(n) => {
            seen = n;
            setCh(n);
          }}
        />
      );
    }
    await show(<Host />);
    await click(button(PORTRAIT_WORDS.remove));
    expect(sheet()?.textContent).toContain("Remove the AI picture?");
    expect(sheet()?.textContent).toContain("You can't get it back.");
    await click(button(PORTRAIT_WORDS.remove, sheet()!));
    expect(seen).toMatchObject({ portrait: null });
    expect(store.characters.find((x) => x.characterId === id)?.portrait).toBeNull();
    expect(store.assets.some((a) => a.kind === "portrait" && a.characterId === id)).toBe(false);
    expect(document.querySelector(".st-s-portrait__img")).toBeNull();
    expect(Array.from(document.querySelectorAll("button")).some((b) => b.textContent?.trim() === PORTRAIT_WORDS.remove)).toBe(false);
  });
});
