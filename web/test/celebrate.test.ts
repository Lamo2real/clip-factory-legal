// celebrate() (lib/celebrate.ts, §79): crop marks close in, then a pixel burst of the size's amount from the element,
// then the success sound only when the owner's tap caused it; `once` plays the first time only; calm motion keeps the
// sound alone; never while Clips Funded is on screen. And <DoneTick>: drawn, then one pop; whole at once when calm.
import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calm = false;
let hidden = false;
const order: string[] = [];
const burst = vi.fn((..._args: unknown[]) => void order.push("burst"));
const play = vi.fn((..._args: unknown[]) => void order.push("sound"));
const cropMarks = vi.fn((..._args: unknown[]) => {
  order.push("marks");
  return Promise.resolve();
});
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => calm }));
vi.mock("../src/app/shell.ts", async (orig) => ({ ...(await orig<object>()), clipsHidden: () => hidden }));
vi.mock("../src/lib/confetti.ts", async (orig) => ({ ...(await orig<object>()), burst: (...a: unknown[]) => burst(...a) }));
vi.mock("../src/lib/pixel.ts", async (orig) => ({ ...(await orig<object>()), cropMarks: (...a: unknown[]) => cropMarks(...a) }));
vi.mock("../src/lib/sounds.ts", () => ({ sounds: { play: (...a: unknown[]) => play(...a) } }));

const { celebrate, CELEBRATE_AMOUNT } = await import("../src/lib/celebrate.ts");
const { DoneTick } = await import("../src/components/DoneTick.tsx");

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const button = () => {
  const el = document.createElement("button");
  el.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 60, width: 100, height: 40, x: 10, y: 20, toJSON() {} }) as DOMRect;
  document.body.append(el);
  return el;
};

beforeEach(() => {
  calm = false;
  hidden = false;
  order.length = 0;
  burst.mockClear();
  play.mockClear();
  cropMarks.mockClear();
  localStorage.clear();
});
afterEach(() => document.body.replaceChildren());

describe("celebrate", () => {
  it("throws 40, 70 or 120 pixel squares", () => {
    expect(CELEBRATE_AMOUNT).toEqual({ small: 40, medium: 70, big: 120 });
  });

  it("marks, then a pixel burst from the element's centre, then the sound for a tap", async () => {
    const el = button();
    expect(celebrate(el, { size: "big", tap: true })).toBe(true);
    expect(cropMarks).toHaveBeenCalledWith(el, "fire");
    expect(burst).not.toHaveBeenCalled();
    await flush();
    expect(order).toEqual(["marks", "burst", "sound"]);
    expect(burst).toHaveBeenCalledWith({ x: 60, y: 40 }, 120, { look: "pixel" });
    expect(play).toHaveBeenCalledWith("success", el);
  });

  it("plays no sound when nothing was tapped (a poll, a live event)", async () => {
    celebrate(button(), { size: "small" });
    await flush();
    expect(burst).toHaveBeenCalledWith(expect.anything(), 40, { look: "pixel" });
    expect(play).not.toHaveBeenCalled();
  });

  it("marks: false bursts at once", () => {
    celebrate(button(), { marks: false, tap: true });
    expect(cropMarks).not.toHaveBeenCalled();
    expect(order).toEqual(["burst", "sound"]);
  });

  it("once: plays the first time only", async () => {
    expect(celebrate(button(), { once: "goal-1" })).toBe(true);
    expect(celebrate(button(), { once: "goal-1" })).toBe(false);
    expect(celebrate(button(), { once: "goal-2" })).toBe(true);
    await flush();
    expect(burst).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem("cf.seen.goal-1")).not.toBeNull();
  });

  it("calm motion: the sound alone for a tap, no marks and no burst", async () => {
    calm = true;
    expect(celebrate(button(), { tap: true })).toBe(true);
    celebrate(button());
    await flush();
    expect(cropMarks).not.toHaveBeenCalled();
    expect(burst).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("never while Clips Funded is on screen, and it does not use up a once", async () => {
    hidden = true;
    expect(celebrate(button(), { tap: true, once: "k" })).toBe(false);
    await flush();
    expect(order).toEqual([]);
    hidden = false;
    expect(celebrate(button(), { once: "k" })).toBe(true);
  });
});

describe("DoneTick", () => {
  it("draws the checkCircle and pops once; calm shows it whole with no pop", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(DoneTick, { size: 18, delay: 120 })));
    const tick = host.querySelector(".done-tick")!;
    expect(tick.classList.contains("is-playing")).toBe(true);
    expect((tick as HTMLElement).style.getPropertyValue("--tick-delay")).toBe("720ms");
    expect(tick.getAttribute("aria-hidden")).toBe("true");
    expect(tick.querySelector("svg")!.getAttribute("width")).toBe("18");
    act(() => root.unmount());
    calm = true;
    const calmRoot = createRoot(host);
    act(() => calmRoot.render(createElement(DoneTick, {})));
    expect(host.querySelector(".done-tick")!.classList.contains("is-playing")).toBe(false);
    act(() => calmRoot.unmount());
  });
});
