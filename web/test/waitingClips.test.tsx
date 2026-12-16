// Post the waiting clips (docs/CONTRACTS.md §17.6, P2-1): the When it's done card offers the tap only while clips
// wait, sends the account it was shown with, celebrates and says how many went.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, WaitingClips as Waiting, WaitingSent } from "../src/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: Partial<Api>;
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => current }));

const { ToastProvider } = await import("../src/components/Toasts.tsx");
const { WaitingClips, POST_WAITING, sentLine, waitingLine } = await import("../src/screens/settings/setup/WaitingClips.tsx");
const { mockApi } = await import("../src/api/mock/index.ts");
const { seed } = await import("../src/api/mock/fixtures.ts");

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: true, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function draw() {
  await act(async () =>
    root.render(
      <ToastProvider>
        <WaitingClips platform="instagram" name="Instagram" />
      </ToastProvider>,
    ),
  );
  for (let i = 0; i < 20; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)));
}

const button = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(POST_WAITING));

describe("Post the waiting clips", () => {
  it("offers the tap while clips wait, sends the account it was shown with and says how many went", async () => {
    let left = 3;
    const posted = vi.fn(async (): Promise<WaitingSent> => {
      left = 0;
      return { platform: "instagram", sent: 3, left: 0 };
    });
    current = {
      waitingClips: async (): Promise<Waiting> => ({ platform: "instagram", clips: left, account: "fp-1" }),
      postWaitingClips: posted,
    };
    await draw();
    expect(host.textContent).toContain("3 clips waiting");
    await act(async () => button()?.click());
    for (let i = 0; i < 20; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)));
    expect(posted).toHaveBeenCalledWith("instagram", "fp-1");
    expect(document.body.textContent).toContain("Posting 3 clips on Instagram.");
    expect(button()).toBeUndefined(); // nothing waits any more: the row goes away
  });

  it("shows nothing when no clip waits or the place is not connected", async () => {
    current = { waitingClips: async () => ({ platform: "instagram", clips: 0, account: "fp-1" }) };
    await draw();
    expect(button()).toBeUndefined();
    current = { waitingClips: async () => ({ platform: "instagram", clips: 2 }) };
    await draw();
    expect(button()).toBeUndefined();
  });

  it("says the server's sentence when the account changed", async () => {
    const { ApiError } = await import("../src/api/errors.ts");
    current = {
      waitingClips: async () => ({ platform: "instagram", clips: 1, account: "fp-1" }),
      postWaitingClips: async () => {
        throw new ApiError(409, "conflict", "The connected account changed. Look at the page again.");
      },
    };
    await draw();
    await act(async () => button()?.click());
    for (let i = 0; i < 20; i++) await act(async () => await new Promise((r) => setTimeout(r, 5)));
    expect(document.body.textContent).toContain("The connected account changed.");
  });

  it("words the counts plainly", () => {
    expect(waitingLine(1)).toBe("1 clip waiting");
    expect(waitingLine(4)).toBe("4 clips waiting");
    expect(sentLine("YouTube", 1, 0)).toBe("Posting 1 clip on YouTube.");
    expect(sentLine("YouTube", 2, 3)).toBe("Posting 2 clips on YouTube. Tap again for the other 3.");
    expect(sentLine("YouTube", 0, 0)).toBe("Nothing new to post.");
  });

  it("the pretend server answers like the API", async () => {
    const mock = mockApi(seed());
    expect(await mock.waitingClips("instagram")).toEqual({ platform: "instagram", clips: 0 });
    await expect(mock.postWaitingClips("instagram", "mock-instagram")).rejects.toThrow("Instagram is not connected.");
    (window as unknown as { __cfMock: { setup: { finish: (p: string) => void } } }).__cfMock.setup.finish("instagram");
    // Connecting released every waiting clip already (§17.6), so nothing is left for the tap.
    const after = await mock.waitingClips("instagram");
    expect(after).toEqual({ platform: "instagram", clips: 0, account: "mock-instagram" });
    expect(await mock.postWaitingClips("instagram", "mock-instagram")).toEqual({ platform: "instagram", sent: 0, left: 0 });
    await expect(mock.postWaitingClips("instagram", "someone-else")).rejects.toThrow("The connected account changed.");
  });
});
