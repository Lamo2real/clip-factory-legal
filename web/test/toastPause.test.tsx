// A toast's time stands still while the pointer is on it or the keyboard is in it, the Undo commit timer and its
// countdown bar too, and goes on with what it had left once both have gone (finish plan package 13).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ToastClock, ToastProvider, useToast } = await import("../src/components/Toasts.tsx");

let toaster: ReturnType<typeof useToast>;
function Probe() {
  toaster = useToast();
  return null;
}

let host: HTMLDivElement;
let root: Root;
const toasts = () => Array.from(host.querySelectorAll<HTMLElement>(".toast"));

/** A real move of the mouse over `el` (Chrome's own moves after a layout change carry no movement). */
function moveOver(el: HTMLElement, movement = 4) {
  const e = new MouseEvent("pointermove", { bubbles: true });
  Object.defineProperty(e, "movementX", { value: movement });
  Object.defineProperty(e, "movementY", { value: 0 });
  Object.defineProperty(e, "pointerType", { value: "mouse" });
  el.dispatchEvent(e);
}
function leave(el: HTMLElement) {
  // React's onPointerLeave listens for pointerout on the root.
  const e = new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body });
  Object.defineProperty(e, "pointerType", { value: "mouse" });
  el.dispatchEvent(e);
}

beforeEach(() => {
  vi.useFakeTimers();
  HTMLElement.prototype.animate = function () {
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
  vi.useRealTimers();
});

describe("ToastClock", () => {
  it("stops while paused and goes on with the time it had left", () => {
    const fire = vi.fn();
    const clock = new ToastClock(1000, fire);
    vi.advanceTimersByTime(600);
    clock.pause();
    expect(clock.paused).toBe(true);
    expect(clock.remaining()).toBe(400);
    vi.advanceTimersByTime(5000);
    expect(fire).not.toHaveBeenCalled();
    clock.resume();
    vi.advanceTimersByTime(399);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("never fires once stopped", () => {
    const fire = vi.fn();
    const clock = new ToastClock(100, fire);
    clock.stop();
    clock.resume();
    vi.advanceTimersByTime(1000);
    expect(fire).not.toHaveBeenCalled();
  });
});

describe("a toast holds its time while you read it", () => {
  it("hovering an info toast keeps it up; leaving lets the rest of its time run", () => {
    act(() => toaster.info("Hello.", { ms: 1000 }));
    act(() => vi.advanceTimersByTime(700));
    act(() => moveOver(toasts()[0]!));
    expect(toasts()[0]!.classList.contains("is-paused")).toBe(true);
    act(() => vi.advanceTimersByTime(10_000));
    expect(toasts()).toHaveLength(1);
    act(() => leave(toasts()[0]!));
    expect(toasts()[0]!.classList.contains("is-paused")).toBe(false);
    act(() => vi.advanceTimersByTime(299));
    expect(toasts()).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(toasts()).toHaveLength(0);
  });

  it("a toast that slides in under a pointer standing still is not held", () => {
    act(() => toaster.info("Hello.", { ms: 1000 }));
    act(() => moveOver(toasts()[0]!, 0));
    act(() => vi.advanceTimersByTime(1000));
    expect(toasts()).toHaveLength(0);
  });

  it("the Undo commit timer and its countdown wait while the keyboard is on Undo", () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    act(() => toaster.undo("Thrown away.", { onCommit, onUndo, ms: 8000 }));
    act(() => vi.advanceTimersByTime(5000));
    const undo = toasts()[0]!.querySelector<HTMLButtonElement>(".toast__undo")!;
    act(() => undo.focus());
    expect(toasts()[0]!.classList.contains("is-paused")).toBe(true);
    act(() => vi.advanceTimersByTime(60_000));
    expect(onCommit).not.toHaveBeenCalled();
    act(() => undo.blur());
    act(() => vi.advanceTimersByTime(2999));
    expect(onCommit).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
  });

  it("Undo tapped while held still undoes, and nothing commits later", () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    act(() => toaster.undo("Thrown away.", { onCommit, onUndo }));
    act(() => moveOver(toasts()[0]!));
    act(() => toasts()[0]!.querySelector<HTMLButtonElement>(".toast__undo")!.click());
    act(() => vi.advanceTimersByTime(60_000));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("closing the page while held still carries out the delete", () => {
    const onCommit = vi.fn();
    act(() => toaster.undo("Thrown away.", { onCommit, onUndo: () => undefined }));
    act(() => moveOver(toasts()[0]!));
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
