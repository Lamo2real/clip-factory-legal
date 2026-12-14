// The toast stack (docs/CONTRACTS.md §79 S3): a success toast ends in the one "done" tick (DoneTick); every toast
// carries its id for the stack's FLIP (data-rise), and the toasts that stay slide to their new place by transform alone
// when one goes. A toast that is done still goes at once (its live region and the apps' checks read it so); calm motion
// slides nothing.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ToastProvider, useToast } = await import("../src/components/Toasts.tsx");
const { LIST_RISE_ID } = await import("../src/lib/listRise.ts");

let toaster: ReturnType<typeof useToast>;
function Probe() {
  toaster = useToast();
  return null;
}

let host: HTMLDivElement;
let root: Root;
const toasts = () => Array.from(host.querySelectorAll<HTMLElement>(".toast"));
type Call = { el: HTMLElement; frames: Keyframe[]; id: string };
let calls: Call[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  // jsdom lays nothing out: each toast stands 60 px below the one before it, and the stack's top is fixed.
  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get(this: HTMLElement) {
      if (!this.classList.contains("toast")) return 0;
      return Array.from(this.parentElement!.children).indexOf(this) * 60;
    },
  });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
    calls.push({ el: this, frames: frames as Keyframe[], id: typeof options === "object" ? (options.id ?? "") : "" });
    return { cancel() {} } as Animation;
  };
  HTMLElement.prototype.getAnimations = () => [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(ToastProvider, null, createElement(Probe))));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (HTMLElement.prototype as { offsetTop?: unknown }).offsetTop;
  vi.useRealTimers();
});

describe("the toast stack", () => {
  it("a success toast shows the done tick and carries its id", () => {
    act(() => toaster.success("Saved."));
    const [t] = toasts();
    expect(t!.querySelector(".done-tick")).not.toBeNull();
    expect(t!.dataset.rise).toMatch(/^\d+$/);
  });

  it("closing one: it goes at once, and the one below slides up by transform alone", () => {
    act(() => toaster.info("One."));
    act(() => toaster.info("Two."));
    calls = [];
    act(() => toasts()[0]!.querySelector<HTMLButtonElement>(".toast__close")!.click());
    expect(toasts()).toHaveLength(1);
    const slide = calls.filter((c) => c.id === LIST_RISE_ID);
    expect(slide).toHaveLength(1);
    expect(slide[0]!.el.textContent).toContain("Two.");
    expect(slide[0]!.frames).toEqual([{ transform: "translateY(60px)" }, { transform: "none" }]);
    for (const f of slide[0]!.frames) expect(Object.keys(f)).toEqual(["transform"]);
  });

  it("calm motion (Settings › Motion): nothing slides", () => {
    document.documentElement.classList.add("reduce-motion");
    act(() => toaster.info("One."));
    act(() => toaster.info("Two."));
    act(() => toasts()[0]!.querySelector<HTMLButtonElement>(".toast__close")!.click());
    expect(calls.filter((c) => c.id === LIST_RISE_ID)).toEqual([]);
    document.documentElement.classList.remove("reduce-motion");
  });
});
