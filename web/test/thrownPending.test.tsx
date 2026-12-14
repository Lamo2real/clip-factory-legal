// The nav badge during a Throw away's Undo (docs/CONTRACTS.md §79, Review R4): the server's review count still holds a
// thrown-away clip until its decline went and the counts were read again, so useThrownPending says how many to take
// off. Undo puts it back at once; a decline that went takes it off once the caller's count read lands.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, Clip } from "../src/api/types.ts";
import type { Toaster, UndoOptions } from "../src/components/Toasts.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let fake: Partial<Api> = {};
vi.mock("../src/api/index.ts", () => ({ api: () => fake }));

const { resetThrownAway, throwAwayWithUndo, useThrownPending } = await import("../src/lib/throwAways.ts");
const { seed } = await import("../src/api/mock/fixtures.ts");

const clip: Clip = seed().clips[0]!;

let root: Root;
let host: HTMLElement;
let seen = -1;
let undo: UndoOptions | null = null;

/** A toaster that keeps the Undo's handlers, so the test plays Undo or the end of the 8 s itself. */
const toast: Toaster = {
  success: () => undefined,
  error: () => undefined,
  info: () => undefined,
  undo: (_text, options) => {
    undo = options;
  },
};

function Count() {
  seen = useThrownPending();
  return null;
}

beforeEach(() => {
  fake = {
    holdClip: vi.fn(async () => clip),
    unholdClip: vi.fn(async () => undefined),
    declineClip: vi.fn(async () => ({ ...clip, status: "declined" as const })),
    getClip: vi.fn(async () => clip),
  };
  undo = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Count />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  act(() => resetThrownAway());
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("useThrownPending", () => {
  it("counts a clip from the tap until Undo", async () => {
    expect(seen).toBe(0);
    act(() => throwAwayWithUndo(clip, toast));
    expect(seen).toBe(1);
    await settle();
    act(() => undo!.onUndo());
    expect(seen).toBe(0);
  });

  it("keeps it off after the decline until the caller has read the counts again", async () => {
    let read!: () => void;
    const counts = new Promise<void>((r) => (read = r));
    act(() => throwAwayWithUndo(clip, toast, () => counts));
    await settle();
    act(() => undo!.onCommit());
    await settle();
    expect(fake.declineClip).toHaveBeenCalledTimes(1);
    // Declined, but the counts were not read again yet: still taken off.
    expect(seen).toBe(1);
    read();
    await settle();
    expect(seen).toBe(0);
  });

  it("a caller with nothing to read lets it go as soon as the decline went", async () => {
    act(() => throwAwayWithUndo(clip, toast, () => undefined));
    await settle();
    act(() => undo!.onCommit());
    await settle();
    expect(seen).toBe(0);
  });
});
