// A clip's cover never shows the broken-image "?" (the owner, 2026-12-10: "fix the images loading screen to 3 blurry
// images instead of the question mark", docs/CONTRACTS.md §71): a blurred stand-in under it, the picture hidden until
// it loads, one fresh link asked for when it fails (an expired presigned link), and the stand-in alone after that.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, Clip } from "../src/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake: Partial<Api> = {};
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => fake as Api }));
const { Cover } = await import("../src/components/Cover.tsx");

const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const cover = () => host.querySelector<HTMLElement>(".cover")!;
const img = () => host.querySelector<HTMLImageElement>(".cover__img");

describe("Cover", () => {
  it("shows the blurred stand-in while loading and the picture once it has loaded", () => {
    act(() => root.render(<Cover clipId="C" src="https://x/old.jpg" />));
    expect(host.querySelector(".cover__blur")).not.toBeNull();
    expect(cover().dataset.state).toBe("loading");
    act(() => img()!.dispatchEvent(new Event("load")));
    expect(cover().dataset.state).toBe("ready");
  });

  it("asks for a fresh link once when the picture fails, then keeps only the stand-in", async () => {
    fake.getClip = vi.fn(async () => ({ clipId: "C", coverUrl: "https://x/new.jpg" }) as Clip);
    act(() => root.render(<Cover clipId="C" src="https://x/old.jpg" />));
    act(() => img()!.dispatchEvent(new Event("error")));
    await flush();
    expect(fake.getClip).toHaveBeenCalledTimes(1);
    expect(img()!.getAttribute("src")).toBe("https://x/new.jpg");
    expect(cover().dataset.state).toBe("loading");
    act(() => img()!.dispatchEvent(new Event("error")));
    await flush();
    expect(fake.getClip).toHaveBeenCalledTimes(1);
    expect(img()).toBeNull();
    expect(cover().dataset.state).toBe("failed");
    expect(host.querySelector(".cover__blur")).not.toBeNull();
  });

  it("with no link at all (a stand-in while Home loads) draws only the blurred picture, breathing", () => {
    act(() => root.render(<Cover />));
    expect(img()).toBeNull();
    expect(cover().dataset.state).toBe("loading");
    expect(host.querySelector(".cover__blur")).not.toBeNull();
  });

  it("a new link from the screen keeps a shown picture shown, and wins over a renewal still on its way", async () => {
    act(() => root.render(<Cover clipId="C" src="https://x/a.jpg" />));
    act(() => img()!.dispatchEvent(new Event("load")));
    act(() => root.render(<Cover clipId="C" src="https://x/b.jpg" />));
    expect(cover().dataset.state).toBe("ready");
    expect(img()!.getAttribute("src")).toBe("https://x/b.jpg");

    let answer: (c: Clip) => void = () => undefined;
    fake.getClip = vi.fn(() => new Promise<Clip>((r) => (answer = r)));
    act(() => img()!.dispatchEvent(new Event("error")));
    expect(cover().dataset.state).toBe("loading");
    act(() => root.render(<Cover clipId="C" src="https://x/c.jpg" />));
    await act(async () => answer({ clipId: "C" } as Clip));
    expect(img()!.getAttribute("src")).toBe("https://x/c.jpg");
    expect(cover().dataset.state).toBe("loading");
  });
});
