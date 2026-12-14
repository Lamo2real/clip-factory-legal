// Upload waits behind Undo (docs/CONTRACTS.md §82 U1 to U5), rendered on the mock API: the tap shows "Uploading your
// clip." with Undo, the card leaves, and nothing is sent until the time is up. Undo brings the card back and sends
// nothing; leaving Review still sends it when the time is up; closing the page sends it at once, exactly once.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seed } from "../src/api/mock/fixtures.ts";
import { mockApi } from "../src/api/mock/index.ts";
import type { Api } from "../src/api/types.ts";
import { forgetLoaded } from "../src/lib/hooks.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: Api;
vi.mock("../src/api/index.ts", () => ({ api: () => current }));
vi.mock("../src/lib/config.ts", () => ({ config: () => ({ wsUrl: "ws://test" }), isMock: true }));
vi.mock("../src/lib/live.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/live.ts")>()),
  startLive: () => undefined,
  stopLive: () => undefined,
  useLiveEvents: () => undefined,
  useLivePoll: () => undefined,
}));

const { SessionProvider } = await import("../src/app/session.tsx");
const { ToastProvider } = await import("../src/components/Toasts.tsx");
const { Review } = await import("../src/screens/review/Review.tsx");
const undo = await import("../src/lib/uploadUndo.ts");

type Knobs = { setup: { finish(p: string): void } };
const knobs = () => (window as unknown as { __cfMock: Knobs }).__cfMock;
const faults = () => (window as unknown as { __cfMockFaults: { uploadUndoMs?: number } }).__cfMockFaults;

/** The wait in these tests (the app's own is 8 s; the leaving motion hides the card after 420 ms). */
const WAIT = 1500;

let root: Root;
let app: HTMLElement;
let confirms: string[] = [];
let holds: string[] = [];
let setShown: ((on: boolean) => void) | null = null;

const flush = (ms = 0) => act(async () => new Promise((r) => setTimeout(r, ms)));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 300 && !ok(); i++) await flush(10);
  expect(ok(), what).toBe(true);
}
const cardIds = () => Array.from(document.querySelectorAll<HTMLElement>(".review-list__item")).map((li) => li.id.replace("clip-", ""));
const uploadOf = (clipId: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>(`#clip-${clipId} button`)).find((b) => /^Upload( to .+)?$/.test(b.textContent?.trim() ?? ""))!;
const undoButton = () => Array.from(document.querySelectorAll<HTMLButtonElement>(".toast button")).find((b) => b.textContent?.trim() === "Undo");
const toastText = () => Array.from(document.querySelectorAll(".toast")).map((t) => t.textContent ?? "");

function Page() {
  const [shown, set] = useState(true);
  setShown = set;
  return shown ? <Review jobId={null} /> : <p>Home</p>;
}

async function mount(): Promise<string> {
  const store = seed();
  const api = mockApi(store);
  knobs().setup.finish("youtube");
  faults().uploadUndoMs = WAIT;
  localStorage.setItem("cf-upload-to", JSON.stringify(["youtube"]));
  current = {
    ...api,
    confirmClip: (clipId, ...rest) => {
      confirms.push(clipId);
      return api.confirmClip(clipId, ...rest);
    },
    holdClip: (clipId) => {
      holds.push(`hold ${clipId}`);
      return api.holdClip(clipId);
    },
    unholdClip: (clipId) => {
      holds.push(`unhold ${clipId}`);
      return api.unholdClip(clipId);
    },
  };
  app = document.createElement("div");
  document.body.append(app);
  root = createRoot(app);
  await act(async () =>
    root.render(
      <ToastProvider>
        <SessionProvider onSignOut={() => undefined}>
          <main id="main">
            <Page />
          </main>
        </SessionProvider>
      </ToastProvider>,
    ),
  );
  await until(() => cardIds().length > 0 && !!uploadOf(cardIds()[0]!) && uploadOf(cardIds()[0]!).getAttribute("aria-disabled") !== "true", "the first card, ready to upload");
  await flush(20);
  return cardIds()[0]!;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  forgetLoaded();
  undo.resetUploadsWaiting();
  confirms = [];
  holds = [];
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
  Element.prototype.scrollIntoView ??= () => undefined;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  delete (window as unknown as { __cfMockFaults?: unknown }).__cfMockFaults;
  vi.unstubAllGlobals();
});

describe("Upload's Undo window", () => {
  it("is 8 seconds in the app, and none on the mock unless a test asks for one", () => {
    expect(undo.UPLOAD_UNDO_MS).toBe(8000);
    delete (window as unknown as { __cfMockFaults?: unknown }).__cfMockFaults;
    expect(undo.uploadUndoMs()).toBe(8000);
    (window as unknown as { __cfMockFaults: object }).__cfMockFaults = {};
    expect(undo.uploadUndoMs()).toBe(0);
  });

  it("Upload, then Undo inside the wait: nothing is sent, the card comes back, and auto-posting gets it again", async () => {
    const clipId = await mount();
    await act(async () => uploadOf(clipId).click());
    await until(() => toastText().some((t) => t.includes(undo.UPLOAD_WAITING)), "the Undo toast");
    await until(() => !cardIds().includes(clipId), "the card left");
    expect(confirms).toEqual([]);
    expect(holds).toEqual([`hold ${clipId}`]);
    await act(async () => undoButton()!.click());
    await until(() => cardIds().includes(clipId), "the card is back");
    await flush(WAIT + 300);
    expect(confirms).toEqual([]);
    expect(holds).toEqual([`hold ${clipId}`, `unhold ${clipId}`]);
    expect(cardIds()[0]).toBe(clipId);
  });

  it("the time runs out: Upload is sent once and the clip stays off Review", async () => {
    const clipId = await mount();
    await act(async () => uploadOf(clipId).click());
    expect(confirms).toEqual([]);
    await until(() => confirms.length === 1, "Upload sent after the wait");
    expect(confirms).toEqual([clipId]);
    await until(() => toastText().some((t) => t.startsWith("Uploading to")), "the success toast");
    await flush(200);
    expect(cardIds()).not.toContain(clipId);
    expect(confirms).toHaveLength(1);
  });

  it("leaving Review inside the wait still uploads the clip when the time is up", async () => {
    const clipId = await mount();
    await act(async () => uploadOf(clipId).click());
    await act(async () => setShown!(false));
    expect(document.querySelector(".review-card")).toBeNull();
    expect(confirms).toEqual([]);
    await until(() => confirms.length === 1, "Upload sent from another page");
    expect(confirms).toEqual([clipId]);
    await flush(WAIT);
    expect(confirms).toHaveLength(1);
  });

  it("closing the page sends it at once, and only once", async () => {
    const clipId = await mount();
    await act(async () => uploadOf(clipId).click());
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    await until(() => confirms.length === 1, "Upload sent as the page closes");
    await flush(WAIT + 300);
    expect(confirms).toEqual([clipId]);
  });
});
