// A page's cards lift in once a visit (owner, 2026-12-17: "When switching between tabs, it's too slow"; CONTRACTS
// §107): the first time the page shows its content from the network. Back on a page shown before, or with its content
// there on the first render, the cards are simply there.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => false }));
const { forgetPages, markPageAgain, notePage, pageReturning } = await import("../src/lib/pageSeen.ts");
const { useArrival, lift, ARRIVAL_MS } = await import("../src/lib/arrival.ts");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  forgetPages();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-page-again");
});

function Card({ ready }: { ready: boolean }) {
  const arriving = useArrival(ready);
  return createElement("div", { id: "c", className: `card${lift(arriving)}` });
}
const show = (ready: boolean) => act(() => root.render(createElement(Card, { ready })));
const cls = () => host.querySelector("#c")!.className;

describe("pages shown this visit", () => {
  it("a page is new the first time, and shown before after that, whatever came between", () => {
    notePage("clips:home");
    expect(pageReturning()).toBe(false);
    notePage("clips:home");
    expect(pageReturning()).toBe(false);
    notePage("clips:jobs");
    expect(pageReturning()).toBe(false);
    notePage("clips:home");
    expect(pageReturning()).toBe(true);
    markPageAgain();
    expect(document.documentElement.hasAttribute("data-page-again")).toBe(true);
    notePage("clips:money");
    markPageAgain();
    expect(document.documentElement.hasAttribute("data-page-again")).toBe(false);
  });

  it("the first visit lifts its cards in as its content arrives, quickly, then rests", () => {
    notePage("clips:review");
    show(false);
    expect(cls()).toBe("card");
    show(true);
    expect(cls()).toBe("card lift-in page-lift");
    expect(ARRIVAL_MS).toBeLessThanOrEqual(300);
    act(() => vi.advanceTimersByTime(ARRIVAL_MS));
    expect(cls()).toBe("card");
  });

  it("back on a page shown before, nothing lifts", () => {
    notePage("clips:review");
    notePage("clips:home");
    notePage("clips:review");
    show(false);
    show(true);
    expect(cls()).toBe("card");
  });

  it("content there on the first render (kept or fetched ahead) shows at rest", () => {
    notePage("clips:library");
    show(true);
    expect(cls()).toBe("card");
  });
});
