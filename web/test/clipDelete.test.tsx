// Delete a kept clip (owner request 2026-11-29: "Nothing should not be deletable."): the Library card and the clip
// page have Delete (trash and the word); a sheet names the clip, says it can't be got back and, when posted, that it
// stays on those apps; "Clip deleted." with Undo for 5 s, then DELETE /v1/clips/{clipId}.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import { httpApi } from "../src/api/http.ts";
import type { Api, Clip, Post } from "../src/api/types.ts";
import type { Toaster, UndoOptions } from "../src/components/Toasts.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake: Partial<Api> = {};
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => fake as Api }));

const { busyReason, CLIP_UNDO_MS, deleteClipCopy, deleteClipWithUndo, isClipDeleted } = await import("../src/lib/clipDeletes.ts");
const { DeleteClipButton } = await import("../src/screens/library/DeleteClip.tsx");
const { ToastProvider } = await import("../src/components/Toasts.tsx");

const post = (platform: Post["platform"], status: Post["status"], extra: Partial<Post> = {}): Post => ({
  postId: `${platform}-${status}`,
  clipId: "C1",
  platform,
  status,
  ...extra,
});
const clip = { clipId: "C1", hook: "He lost it", status: "posted" } as Clip;

function toaster() {
  const undos: { text: string; options: UndoOptions }[] = [];
  const errors: string[] = [];
  const t: Toaster = {
    success: () => undefined,
    info: () => undefined,
    error: (text) => void errors.push(text),
    undo: (text, options) => void undos.push({ text, options }),
  };
  return { t, undos, errors };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  for (const k of Object.keys(fake)) delete (fake as Record<string, unknown>)[k];
});

describe("the sheet's words", () => {
  it("names the clip, says it can't be got back, and where it stays posted", () => {
    const w = deleteClipCopy(clip, [post("tiktok", "posted"), post("youtube", "posted"), post("x", "failed")]);
    expect(w.title).toBe("Delete “He lost it”?");
    expect(w.body).toBe("You can't get it back.");
    expect(w.posted).toBe("This only removes it from the app. It stays on YouTube and TikTok.");
  });

  it("a clip posted nowhere has no posted line", () => {
    expect(deleteClipCopy(clip, [post("youtube", "failed")]).posted).toBeNull();
  });

  it("while it is being posted it is refused, with the reason", () => {
    expect(busyReason({ status: "publishing" }, [])).toMatch(/being posted right now/);
    expect(busyReason({ status: "confirmed" }, [post("youtube", "queued")])).toMatch(/being posted right now/);
    const mac = post("tiktok", "mac", { mac: { state: "working", since: "2026-11-29T10:00:00Z", source: "upload" } });
    expect(busyReason({ status: "confirmed" }, [mac])).toMatch(/Your Mac/);
    expect(busyReason({ status: "posted" }, [post("youtube", "posted")])).toBeNull();
  });
});

describe("delete with Undo", () => {
  it("hides the clip, sends nothing on Undo, and brings it back", () => {
    const { t, undos } = toaster();
    fake.deleteClip = vi.fn();
    deleteClipWithUndo("U1", t);
    expect(isClipDeleted("U1")).toBe(true);
    expect(undos[0]?.text).toBe("Clip deleted.");
    expect(undos[0]?.options.ms).toBe(5000);
    undos[0]!.options.onUndo();
    expect(isClipDeleted("U1")).toBe(false);
    expect(fake.deleteClip).not.toHaveBeenCalled();
  });

  it("sends the delete when the toast ends; a failure brings it back with the error", async () => {
    const { t, undos, errors } = toaster();
    fake.deleteClip = vi.fn(async () => {
      throw new ApiError(409, "conflict", "This clip is being posted right now. Wait a minute, then try again.");
    });
    deleteClipWithUndo("U2", t);
    undos[0]!.options.onCommit();
    await flush();
    expect(fake.deleteClip).toHaveBeenCalledWith("U2");
    expect(isClipDeleted("U2")).toBe(false);
    expect(errors[0]).toMatch(/being posted right now/);
  });

  it("a clip already gone stays gone", async () => {
    const { t, undos, errors } = toaster();
    fake.deleteClip = vi.fn(async () => {
      throw new ApiError(404, "not_found", "We could not find that clip.");
    });
    deleteClipWithUndo("U3", t);
    undos[0]!.options.onCommit();
    await flush();
    expect(isClipDeleted("U3")).toBe(true);
    expect(errors).toEqual([]);
  });
});

describe("the Delete button", () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  const button = (text: string, within: ParentNode = document) =>
    [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

  it("asks first, then deletes after the Undo time", async () => {
    fake.deleteClip = vi.fn(async () => undefined);
    const deleted = vi.fn();
    const mine = { ...clip, clipId: "B1" };
    act(() =>
      root.render(
        <ToastProvider>
          <DeleteClipButton clip={mine} posts={[post("tiktok", "posted")]} onDeleted={deleted} />
        </ToastProvider>,
      ),
    );
    act(() => button("Delete", host)!.click());
    const sheet = document.querySelector("[role=dialog]")!;
    expect(sheet.textContent).toContain("Delete “He lost it”?");
    expect(sheet.textContent).toContain("You can't get it back.");
    expect(sheet.textContent).toContain("It stays on TikTok.");
    act(() => button("Delete", sheet)!.click());
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(deleted).toHaveBeenCalled();
    expect(isClipDeleted("B1")).toBe(true);
    expect(fake.deleteClip).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CLIP_UNDO_MS + 3000);
    });
    expect(fake.deleteClip).toHaveBeenCalledWith("B1");
  });
});

describe("the API call", () => {
  it("DELETE /v1/clips/{id}, kept alive past a closing page", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
    const api = httpApi({ baseUrl: "https://api.test", auth: { accessToken: vi.fn(async () => "tok") }, fetcher });
    await api.deleteClip("C9");
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/clips/C9");
    expect(init.method).toBe("DELETE");
    expect(init.keepalive).toBe(true);
  });
});
