// Your take, edited in Review (docs/CONTRACTS.md §94 T1 to T6): Edit on a take the owner can change, one short field
// with the API's own rules, Save sends the words and the card holds the fresh clip; a take a voice says, or one made
// before its place was kept, stays the plain read-only line.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/api/errors.ts";
import type { Clip } from "../src/api/types.ts";
import { TAKE_CAPS, TAKE_RULE, takeEditable, takeProblem, tidyTake } from "../src/lib/take.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const editTake = vi.fn<(clipId: string, take: string) => Promise<Clip>>();
vi.mock("../src/api/index.ts", () => ({ api: () => ({ editTake }) }));

const { ToastProvider } = await import("../src/components/Toasts.tsx");
const { TakeEdit } = await import("../src/screens/review/TakeEdit.tsx");

const TAKE = "Give this kid the keys every single time.";
const SHOWN = { startSec: 0.4, endSec: 4.4, bottom: 1168 };
const clipOf = (over: Partial<Clip> = {}) => ({ clipId: "C1", status: "review", take: TAKE, takeShown: SHOWN, ...over }) as Clip;

let host: HTMLElement;
let root: Root;
let got: Clip | null = null;
beforeEach(() => {
  editTake.mockReset();
  got = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (clip: Clip, locked = false) =>
  act(() =>
    root.render(
      <ToastProvider>
        <TakeEdit clip={clip} onClip={(c) => (got = c)} locked={locked} />
      </ToastProvider>,
    ),
  );
const button = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === name);
const field = () => host.querySelector<HTMLInputElement>(".take-edit__field");
function type(text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(field()!, text);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the take's rules (the API's, §55 T1)", () => {
  it("4 to 16 words, 90 letters, no # or @, not all capitals; emoji and unseen characters go", () => {
    expect(takeProblem("Too short")).toBe(TAKE_RULE);
    expect(takeProblem(Array(17).fill("word").join(" "))).toBe(TAKE_RULE);
    expect(takeProblem(`${"a".repeat(50)} ${"b".repeat(45)} c d`)).toBe(TAKE_RULE);
    expect(takeProblem("Watch this #clip right now")).toBe(TAKE_RULE);
    expect(takeProblem("Hey @you look at this")).toBe(TAKE_RULE);
    expect(takeProblem("THIS IS SO GOOD")).toBe(TAKE_CAPS);
    expect(takeProblem(TAKE)).toBeNull();
    expect(tidyTake("Best \u{1F525} save​ of\nthe night ")).toBe("Best save of the night");
  });

  it("only a take drawn where we know, with no voice, on a clip in Review, can change", () => {
    expect(takeEditable(clipOf())).toBe(true);
    expect(takeEditable(clipOf({ takeSpoken: true }))).toBe(false);
    expect(takeEditable(clipOf({ takeShown: undefined }))).toBe(false);
    expect(takeEditable(clipOf({ take: undefined }))).toBe(false);
    expect(takeEditable(clipOf({ status: "posted" }))).toBe(false);
  });
});

describe("Review: Edit your take", () => {
  it("a take a voice says, or one made before its place was kept, is the plain line with nothing to tap", () => {
    for (const clip of [clipOf({ takeSpoken: true }), clipOf({ takeShown: undefined })]) {
      show(clip);
      expect(host.querySelector(".review-card__take .user-text")!.textContent).toBe(TAKE);
      expect(host.querySelector(".review-card__take button, .review-card__take input")).toBeNull();
    }
  });

  it("Edit opens the field with the words; a slip is said at once and nothing is sent", async () => {
    show(clipOf());
    expect(host.querySelector('[data-help="your-take-line"] .user-text')!.textContent).toBe(TAKE);
    act(() => button("Edit")!.click());
    expect(field()!.value).toBe(TAKE);
    expect(field()!.maxLength).toBe(90);
    type("Way too short");
    await act(async () => button("Save")!.click());
    expect(host.querySelector(".take-edit__why")!.textContent).toBe(TAKE_RULE);
    expect(editTake).not.toHaveBeenCalled();
    act(() => button("Cancel")!.click());
    expect(field()).toBeNull();
  });

  it("Save sends the tidied words and the card holds the fresh clip, which shows them while they are drawn", async () => {
    const fresh = clipOf({ takeEdit: "Nobody saw that coming, not even him", overlay: { rev: 1, status: "working", take: { text: "Nobody saw that coming, not even him", was: TAKE, ...SHOWN } } });
    editTake.mockResolvedValue(fresh);
    show(clipOf());
    act(() => button("Edit")!.click());
    type("  Nobody saw that coming,   not even him ");
    await act(async () => button("Save")!.click());
    expect(editTake).toHaveBeenCalledWith("C1", "Nobody saw that coming, not even him");
    expect(got).toBe(fresh);
    show(fresh);
    expect(host.querySelector(".user-text")!.textContent).toBe("Nobody saw that coming, not even him");
    expect(host.querySelector('[role="status"]')!.textContent).toBe("Drawing it…");
    expect(button("Edit")).toBeUndefined();
  });

  it("the server's no is said on the field, and the words stay", async () => {
    editTake.mockRejectedValue(new ApiError(409, "conflict", "A voice already says this take, so it stays as it is."));
    show(clipOf());
    act(() => button("Edit")!.click());
    type("Nobody saw that coming, not even him");
    await act(async () => button("Save")!.click());
    expect(host.querySelector(".take-edit__why")!.textContent).toBe("A voice already says this take, so it stays as it is.");
    expect(field()!.value).toBe("Nobody saw that coming, not even him");
  });

  it("the same words close the field without a call; Edit waits while the card is uploading", async () => {
    show(clipOf());
    act(() => button("Edit")!.click());
    await act(async () => button("Save")!.click());
    expect(editTake).not.toHaveBeenCalled();
    expect(field()).toBeNull();
    show(clipOf(), true);
    expect(button("Edit")!.getAttribute("aria-disabled")).toBe("true");
  });
});
