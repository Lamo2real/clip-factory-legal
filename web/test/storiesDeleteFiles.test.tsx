// Clips Funded: deleting one Library file and one chat picture (the owner, 29 Nov: "Nothing should not be
// deletable"). A file the video still needs has no Delete; every other file has Delete (trash and the word), a sheet
// "Delete “X”?", the row leaves at once with Undo for 5 s, then the real delete; a refused one comes back with its
// reason. In the chat a sent picture has Remove (asks first, then says "Picture removed"), and Take out lets go of the
// uploaded file. Rendered with the mock's own parts.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import * as chat from "../src/stories/api/mock/chat.ts";
import * as characters from "../src/stories/api/mock/characters.ts";
import * as ideas from "../src/stories/api/mock/ideas.ts";
import * as library from "../src/stories/api/mock/library.ts";
import { createStore, type MockStore } from "../src/stories/api/mock/store.ts";
import * as stories from "../src/stories/api/mock/stories.ts";
import type { LibraryItem, StoriesApi, StoriesConfig, Workspace } from "../src/stories/api/types.ts";
import { forgetActions } from "../src/stories/chat/actions.tsx";
import { forgetVisit } from "../src/stories/chat/device.ts";
import { forgetModels } from "../src/stories/chat/models.ts";
import { forgetProjectNames } from "../src/stories/chat/project.ts";
import type { StoriesPage } from "../src/stories/routes.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { LibraryScreen } = await import("../src/stories/screens/Library.tsx");
const { ChatScreen } = await import("../src/stories/screens/Chat.tsx");
const { LISTED_INFO } = await import("../src/stories/studio/ai.tsx");
const { canDelete, fileDeleteWords, FILE_UNDO_MS } = await import("../src/stories/studio/DeleteFile.tsx");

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
    youtubePrivacy: "public",
    xMonthlyLimitUsd: null,
  } satisfies StoriesConfig,
  version: 1,
};

let store: MockStore;
let api: StoriesApi;
let root: Root;
let host: HTMLElement;

function libraryApi(): StoriesApi {
  store = createStore();
  store.knobs = {};
  store.workspaces.push(structuredClone(WS));
  ideas.seed(store);
  characters.seed(store);
  stories.seed(store);
  library.afterSeed(store);
  const impl: Partial<StoriesApi> = {
    ...characters.api(store),
    ...stories.api(store),
    ...library.api(store),
    listWorkspaces: async () => store.workspaces,
    getWorkspace: async () => store.workspaces[0]!,
    listSeries: async () => [],
    getAi: async () => ({ ai: { defaultModel: "opus-5-5", defaultEffort: "high", tasks: {}, prices: {}, version: 1 }, models: LISTED_INFO.models.map((m) => ({ ...m, status: "ok", statusLine: "Ready." })), agents: [], tasks: structuredClone(LISTED_INFO.tasks) }),
  };
  return new Proxy(impl, { get: (t, k: string) => (t as Record<string, unknown>)[k] ?? (() => Promise.reject(new Error(`not used: ${k}`))) }) as StoriesApi;
}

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
const buttons = (within: ParentNode = document) => Array.from(within.querySelectorAll<HTMLButtonElement>("button"));
const named = (re: RegExp, within: ParentNode = document) => buttons(within).filter((b) => re.test(b.getAttribute("aria-label") ?? "") || re.test(b.textContent?.trim() ?? ""));
const rows = () => Array.from(document.querySelectorAll<HTMLElement>(".st-file"));

async function click(el: HTMLElement | undefined, ms = 300) {
  expect(el).toBeTruthy();
  await act(async () => el!.click());
  await wait(ms);
}

describe("the Library deletes one file", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T12:00:00.000Z"));
    forgetLoaded();
    api = libraryApi();
    setStoriesApi(api);
    history.replaceState(null, "", "/stories/library");
  });

  afterEach(async () => {
    await act(async () => root?.unmount());
    host?.remove();
    setStoriesApi(null);
    vi.useRealTimers();
  });

  it("the words and the rule: what the video needs has no Delete", () => {
    expect(fileDeleteWords({ assetId: "a", what: "Sound mix", title: "Ice test" })).toEqual({
      title: "Delete “Sound mix”?",
      line: "From “Ice test”. Only this file goes. You can't get it back.",
      toast: "Deleted the sound mix.",
    });
    expect(canDelete({ kind: "audio", inUse: false })).toBe(true);
    expect(canDelete({ kind: "final_video", inUse: true })).toBe(false);
    expect(canDelete({ kind: "design_ref" })).toBe(false);
    expect(FILE_UNDO_MS).toBe(5000);
  });

  it("a current video has no Delete; an older one does, and Undo keeps it", async () => {
    const current = store.assets.find((a) => a.kind === "final_video")!;
    const older: LibraryItem = { ...structuredClone(current), assetId: "01JSTOLD000000000000000001", version: 1, createdAt: "2026-11-01T08:00:00.000Z", meta: { current: 0 } };
    store.assets.push(older);
    const del = vi.spyOn(api, "deleteLibraryFile");
    await show(<LibraryScreen {...page({ name: "library", kind: "videos", storyId: null })} />);
    const withDelete = rows().filter((r) => named(/^Delete /, r).length);
    expect(withDelete).toHaveLength(1);
    expect(withDelete[0]!.textContent).toContain("(older)");
    const before = rows().length;
    await click(named(/^Delete /, withDelete[0])[0]);
    expect(document.querySelector(".st-vdel-sheet")?.textContent).toContain("Delete “Video”?");
    await click(named(/^Delete$/, document.querySelector(".st-vdel-sheet")!)[0]);
    expect(rows()).toHaveLength(before - 1);
    await click(named(/^Undo$/)[0]);
    expect(rows()).toHaveLength(before);
    await wait(FILE_UNDO_MS + 500);
    expect(del).not.toHaveBeenCalled();
    expect(store.assets.some((a) => a.assetId === older.assetId)).toBe(true);
  });

  it("the real delete runs when Undo is gone; a refusal brings the file back with its reason", async () => {
    const del = vi.spyOn(api, "deleteLibraryFile");
    await show(<LibraryScreen {...page({ name: "library", kind: "sounds", storyId: null })} />);
    const before = rows().length;
    expect(before).toBeGreaterThan(1);
    const first = rows()[0]!;
    const id = store.assets.filter((a) => a.kind === "audio").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!.assetId;
    await click(named(/^Delete /, first)[0]);
    await click(named(/^Delete$/, document.querySelector(".st-vdel-sheet")!)[0]);
    expect(rows()).toHaveLength(before - 1);
    expect(del).not.toHaveBeenCalled();
    await wait(FILE_UNDO_MS + 500);
    expect(del).toHaveBeenCalledWith("stories", id);
    expect(store.assets.some((a) => a.assetId === id)).toBe(false);
    expect(rows()).toHaveLength(before - 1);

    del.mockRejectedValueOnce(new ApiError(409, "conflict", "This video is being made. Try again when it is done."));
    await click(named(/^Delete /, rows()[0])[0]);
    await click(named(/^Delete$/, document.querySelector(".st-vdel-sheet")!)[0]);
    expect(rows()).toHaveLength(before - 2);
    await wait(FILE_UNDO_MS + 500);
    expect(rows()).toHaveLength(before - 1);
    expect(document.body.textContent).toContain("This video is being made. Try again when it is done.");
  });

  it("the mock refuses what the video needs, with what to do", async () => {
    vi.useRealTimers();
    const current = store.assets.find((a) => a.kind === "storyboard")!;
    await expect(api.deleteLibraryFile("stories", current.assetId)).rejects.toMatchObject({ status: 409, message: library.IN_USE });
    const listed = await api.library("stories", { kind: "storyboard" });
    expect(listed.items.length).toBeGreaterThan(0);
    expect(listed.items.every((i) => i.inUse === true)).toBe(true);
    await expect(api.deleteLibraryFile("stories", "nope")).rejects.toMatchObject({ status: 404 });
  });
});

// ---------- the chat ----------

function chatApi(): StoriesApi {
  store = createStore();
  store.workspaces.push({ workspaceId: "stories", workspaceName: "Clips Funded", workspaceType: "stories", builtin: false, configuration: {} as never, version: 1 });
  chat.seed(store);
  store.knobs.chatThinkMs = 0;
  store.knobs.chatChunkMs = 1;
  const c = chat.api(store);
  const reject = () => Promise.reject(new Error("Not used here."));
  return {
    ...c,
    deleteChatPicture: vi.fn(c.deleteChatPicture),
    getAi: async () => ({ ai: { defaultModel: "opus-5-5", defaultEffort: "high", tasks: {}, prices: {}, version: 1 }, models: LISTED_INFO.models.map((m) => ({ ...m, status: "ok", statusLine: "Ready." })), agents: [], tasks: structuredClone(LISTED_INFO.tasks) }),
    listReferences: async () => [],
    listIdeas: async () => [],
    listStories: async () => ({ stories: [], nextCursor: null }),
    listCharacters: async () => [],
    getStory: reject,
    getCharacter: reject,
  } as unknown as StoriesApi;
}

async function until(check: () => boolean, ms = 6000) {
  await vi.waitFor(
    () => {
      if (!check()) throw new Error("not yet");
    },
    { timeout: ms, interval: 30 },
  );
  await act(async () => undefined);
}

describe("the chat removes pictures", () => {
  beforeEach(() => {
    localStorage.clear();
    forgetVisit();
    forgetModels();
    forgetActions();
    forgetProjectNames();
    history.replaceState({}, "", "/stories/chat");
    api = chatApi();
    setStoriesApi(api);
  });

  afterEach(async () => {
    await act(async () => root?.unmount());
    host?.remove();
    setStoriesApi(null);
  });

  async function openChat(): Promise<string> {
    const convId = chat.SEED_IDS.conversations.winter;
    host = document.createElement("div");
    host.className = "stories-app";
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => root.render(<ChatScreen ws="stories" page={{ name: "chat_conv", convId }} />));
    await until(() => !!document.querySelector(".st-chat-ai__line") && !document.querySelector(".st-chat-wait"));
    return convId;
  }

  async function addPicture() {
    const input = document.querySelector('.st-chat-compose input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array(64)], "look.png", { type: "image/png" })], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await until(() => document.querySelectorAll(".st-chat-pic").length === 1 && !document.querySelector(".st-chat-pic .st-chat-progress"));
  }

  it("Take out lets go of the uploaded picture's file", async () => {
    const convId = await openChat();
    await addPicture();
    const taken = vi.mocked(api.deleteChatPicture);
    await act(async () => named(/^Take out look\.png$/)[0]!.click());
    expect(document.querySelectorAll(".st-chat-pic")).toHaveLength(0);
    expect(taken).toHaveBeenCalledTimes(1);
    expect(taken.mock.calls[0]![1]).toBe(convId);
  });

  it("a sent picture: Remove asks first, then the message says Picture removed", async () => {
    await openChat();
    await addPicture();
    const box = document.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, "Like this");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => (document.querySelector(".st-chat-send") as HTMLElement).click());
    await until(() => !document.querySelector(".st-chat-msg--user.is-local") && Array.from(document.querySelectorAll(".st-chat-msg--assistant")).at(-1)?.classList.contains("is-done") === true, 8000);
    const mine = Array.from(document.querySelectorAll<HTMLElement>(".st-chat-msg--user")).at(-1)!;
    expect(mine.querySelectorAll(".st-chat-bubble__picbox")).toHaveLength(1);
    await act(async () => named(/^Remove this picture$/, mine)[0]!.click());
    expect(document.body.textContent).toContain("Remove this picture?");
    await act(async () => named(/^Keep it$/)[0]!.click());
    expect(vi.mocked(api.deleteChatPicture)).not.toHaveBeenCalled();
    expect(mine.querySelectorAll(".st-chat-bubble__picbox")).toHaveLength(1);
    await act(async () => named(/^Remove this picture$/, mine)[0]!.click());
    await act(async () => named(/^Remove$/)[0]!.click());
    await until(() => !document.body.textContent?.includes("Remove this picture?"));
    expect(vi.mocked(api.deleteChatPicture)).toHaveBeenCalledTimes(1);
    expect(mine.querySelectorAll(".st-chat-bubble__picbox")).toHaveLength(0);
    expect(mine.textContent).toContain("Picture removed");
    expect(mine.textContent).toContain("Like this");
    const kept = store.messages.find((m) => m.role === "user" && m.text === "Like this")!;
    expect(kept.attachments).toEqual([]);
    expect(kept.picturesRemoved).toBe(1);
  });
});
