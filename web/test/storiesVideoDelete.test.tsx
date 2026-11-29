// Production › delete videos (docs/CONTRACTS.md §62): every card has Delete (trash and the word) beside Move and
// Open; a sheet names the video and says it can't be got back (a posted one: it stays on the platform; one being
// made: it stops first); "Deleted" with Undo for 5 s, then the real delete; Pick several deletes many at once; a video's
// own page deletes it and goes back. Rendered with the mock's parts (fake timers).
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as drafts from "../src/stories/api/mock/drafts.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import * as series from "../src/stories/api/mock/series.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import type { StoriesApi, StoriesConfig, Workspace } from "../src/stories/api/types.ts";
import type { StoriesPage } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no canvas: the engine previews draw nothing, quietly.
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { ProductionScreen } = await import("../src/stories/screens/Production.tsx");
const { resetSeriesLists } = await import("../src/stories/studio/SeriesSwitch.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");


const WS: Workspace = {
  workspaceId: "stories",
  workspaceName: "Clips Funded",
  workspaceType: "stories",
  builtin: false,
  configuration: {
    defaultDurationSec: 45,
    captionsOn: true,
    musicOn: true,
    providers: { images: "builtin-rig", video: "builtin-2d", audio: "builtin-synth" },
    video: { resolution: "1080x1920", aspect: "9:16", quality: "high", fps: 30 },
    production: { burnCaptions: true, scenesAtOnce: 2, keepVersions: "all" },
    youtubeCategory: "1",
    youtubePrivacy: "unlisted",
    xMonthlyLimitUsd: null,
  } satisfies StoriesConfig,
  version: 1,
};

let store: MockStore;
let api: StoriesApi;
let root: Root;
let host: HTMLElement;

function makeApi(): StoriesApi {
  store = createStore();
  store.workspaces.push(structuredClone(WS));
  ideas.seed(store);
  characters.seed(store);
  stories.seed(store);
  series.seed(store);
  characters.seedCar(store);
  series.afterSeed(store);
  const impl: Partial<StoriesApi> = {
    ...ideas.api(store),
    ...characters.api(store),
    ...stories.api(store),
    ...series.api(store),
    ...drafts.api(store),
    getWorkspace: async () => store.workspaces[0]!,
    guidance: async () => ({ topics: [], checkedAt: "2026-11-24T12:00:00.000Z" }),
    getAi: async () => ({ ai: { defaultModel: "opus-5-5", defaultEffort: "high", tasks: {}, prices: {}, version: 1 }, models: LISTED_INFO.models.map((m) => ({ ...m, status: "ok", statusLine: "Ready." })), agents: [], tasks: structuredClone(LISTED_INFO.tasks) }),
    listReferences: async () => [],
  };
  return new Proxy(impl, { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => Promise.reject(new Error(`not used: ${k}`))) }) as StoriesApi;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-24T12:00:00.000Z"));
  forgetLoaded();
  resetSeriesLists();
  api = makeApi();
  setStoriesApi(api);
  history.replaceState(null, "", "/stories/production/new");
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  setStoriesApi(null);
  vi.useRealTimers();
});

async function wait(ms = 1500) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function show(node: ReactNode) {
  host = document.createElement("div");
  host.className = "stories-app";
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<ToastProvider>{node}</ToastProvider>));
  await wait();
}

const page = (p: StoriesPage) => ({ ws: "stories", page: p });
const text = () => document.body.textContent ?? "";

function control(name: string | RegExp, within: ParentNode = document): HTMLElement {
  const all = Array.from(within.querySelectorAll<HTMLElement>("button, a, label, summary"));
  const words = (el: HTMLElement) => [el.textContent?.trim() ?? "", el.getAttribute("aria-label") ?? ""];
  const hit = all.find((el) => words(el).some((w) => (typeof name === "string" ? w === name : name.test(w))));
  if (!hit) throw new Error(`no control "${String(name)}" in: ${all.map((e) => e.textContent?.trim()).join(" | ")}`);
  return hit;
}

async function click(el: HTMLElement, ms = 300) {
  await act(async () => el.click());
  await wait(ms);
}

const { deleteWords, VIDEO_UNDO_MS } = await import("../src/stories/studio/DeleteVideos.tsx");
const S = stories.SEED_IDS.stories;
const storyOf = (id: string) => store.stories.find((s) => s.storyId === id);
const titleOf = (id: string) => storyOf(id)!.title;
const row = (title: string) => Array.from(document.querySelectorAll<HTMLElement>("li.st-s-run")).find((r) => r.querySelector(".st-s-run__title")?.textContent === title) ?? null;
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe("deleteWords", () => {
  it("names one video, says it can't be got back, and that a posted one stays where it was posted", () => {
    const w = deleteWords([{ storyId: "a", title: "Night run 2", status: "published", currentJobId: null, posted: [{ platform: "tiktok", url: "u" }, { platform: "youtube", url: "v" }] }]);
    expect(w.title).toBe("Delete “Night run 2”?");
    expect(w.lines[0]).toMatch(/can't get them back/);
    expect(w.lines).toContain("This only removes it from the app. It stays on TikTok and YouTube.");
    expect(w.toast).toBe("Deleted “Night run 2”.");
  });
  it("says a video being made stops first; many are counted", () => {
    expect(deleteWords([{ storyId: "a", title: "A", status: "producing", currentJobId: "j", posted: [] }]).lines).toContain("It stops being made first.");
    const many = deleteWords([
      { storyId: "a", title: "A", status: "review", currentJobId: null, posted: [] },
      { storyId: "b", title: "B", status: "failed", currentJobId: null, posted: [] },
    ]);
    expect(many.title).toBe("Delete 2 videos?");
    expect(many.lines.join(" ")).not.toMatch(/stays on/);
  });
});

describe("Production › Delete", () => {
  it("every card has Delete beside Move and Open (made, being made, failed, not made yet)", async () => {
    await show(<ProductionScreen {...page({ name: "production" })} />);
    for (const id of [S.review, S.published, S.failed, S.producing, S.draft]) {
      const r = row(titleOf(id));
      expect(r, titleOf(id)).not.toBeNull();
      expect(control(`Delete ${titleOf(id)}`, r!).textContent).toBe("Delete");
      expect(r!.querySelector(".st-btn svg")).not.toBeNull();
    }
  });

  it("asks first, then hides it with Undo for 5 s; Undo brings it back and nothing is deleted", async () => {
    await show(<ProductionScreen {...page({ name: "production" })} />);
    const t = titleOf(S.review);
    await click(control(`Delete ${t}`, row(t)!));
    expect(sheet()?.textContent).toContain(`Delete “${t}”?`);
    await click(control("Keep it", sheet()!));
    expect(sheet()).toBeNull();
    expect(row(t)).not.toBeNull();
    await click(control(`Delete ${t}`, row(t)!));
    await click(control(/^Delete$/, sheet()!));
    expect(row(t)).toBeNull();
    expect(text()).toContain(`Deleted “${t}”.`);
    await click(control("Undo"));
    expect(row(t)).not.toBeNull();
    await wait(VIDEO_UNDO_MS + 1000);
    expect(storyOf(S.review)).toBeDefined();
  });

  it("deletes it on the server once Undo is gone; a posted one says it stays on the platform", async () => {
    storyOf(S.published)!.posted = [{ platform: "tiktok", url: "https://www.tiktok.com/@clips.funded/video/1" }];
    await show(<ProductionScreen {...page({ name: "production" })} />);
    const t = titleOf(S.published);
    await click(control(`Delete ${t}`, row(t)!));
    expect(sheet()?.textContent).toContain("This only removes it from the app. It stays on TikTok.");
    await click(control(/^Delete$/, sheet()!));
    expect(storyOf(S.published)).toBeDefined();
    await wait(VIDEO_UNDO_MS + 1000);
    expect(storyOf(S.published)).toBeUndefined();
    expect(row(t)).toBeNull();
  });

  it("a video being made is stopped and deleted at once (no Undo while it would spend)", async () => {
    await show(<ProductionScreen {...page({ name: "production" })} />);
    const t = titleOf(S.producing);
    const before = store.jobs.find((j) => j.contentId === S.producing && (j.status === "running" || j.status === "queued"));
    await click(control(`Delete ${t}`, row(t)!));
    expect(sheet()?.textContent).toContain("It stops being made first.");
    await click(control(/^Delete$/, sheet()!), 1000);
    expect(storyOf(S.producing)).toBeUndefined();
    if (before) expect(before.status).toBe("canceled");
    expect(Array.from(document.querySelectorAll(".toast__undo"))).toHaveLength(0);
  });

  it("Pick several ticks many and deletes them together", async () => {
    await show(<ProductionScreen {...page({ name: "production" })} />);
    await click(control("Pick several"));
    // the list leaves room at its end for the floating bar
    expect(document.querySelector("section.st-studio")!.classList.contains("st-vdel-room")).toBe(true);
    const a = titleOf(S.failed);
    const b = titleOf(S.rejected);
    await click(row(a)!.querySelector("input[type=checkbox]") as HTMLElement);
    expect(row(a)!.querySelector("input")!.getAttribute("aria-label")).toBe(`Pick ${a}`);
    await click(row(b)!.querySelector("input[type=checkbox]") as HTMLElement);
    expect(text()).toContain("2 picked");
    await click(control("Delete 2"));
    expect(sheet()?.textContent).toContain("Delete 2 videos?");
    await click(control(/^Delete$/, sheet()!));
    expect(row(a)).toBeNull();
    expect(row(b)).toBeNull();
    await wait(VIDEO_UNDO_MS + 1000);
    expect(storyOf(S.failed)).toBeUndefined();
    expect(storyOf(S.rejected)).toBeUndefined();
    expect(storyOf(S.review)).toBeDefined();
  });

  it("a video's own page has Delete too", async () => {
    await show(<ProductionScreen {...page({ name: "production_story", storyId: S.failed })} />);
    await click(control("Delete"));
    expect(sheet()?.textContent).toContain(`Delete “${titleOf(S.failed)}”?`);
    await click(control(/^Delete$/, sheet()!), 1000);
    expect(storyOf(S.failed)).toBeUndefined();
  });
});
