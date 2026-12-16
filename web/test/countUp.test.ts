// lib/countUp.ts (§79, §100.1): the default tween stays --ease-move over 600 ms; `ease: "count"` is the reel's counter,
// ease-out quart over 750 ms, ending on the exact value. Calm motion: the value at once.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COUNT_MS, COUNT_UP_MS, easeCount, useCountUp, type CountEase } from "../src/lib/countUp.ts";
import { easeMove } from "../src/lib/drawIn.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
function Shown({ value, ease }: { value: number; ease?: CountEase }) {
  return createElement("output", null, String(useCountUp(value, { ease })));
}
const show = (value: number, ease?: CountEase) => act(() => root.render(createElement(Shown, { value, ease })));
const shown = () => Number(host.textContent);
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.documentElement.classList.remove("reduce-motion");
  vi.useRealTimers();
});

describe("useCountUp", () => {
  it("keeps its default: --ease-move over 600 ms", () => {
    expect(COUNT_UP_MS).toBe(600);
    show(0);
    show(100);
    tick(300);
    // (frames land every 16 ms, so the halfway frame is a touch before 300 ms)
    expect(shown()).toBeGreaterThan(easeMove(0.44) * 100);
    expect(shown()).toBeLessThanOrEqual(easeMove(0.5) * 100 + 0.01);
    tick(320);
    expect(shown()).toBe(100);
  });

  it('ease "count" is ease-out quart over 750 ms and lands on the exact value', () => {
    expect(COUNT_MS).toBe(750);
    // ease-out quart: well past half way at half the time
    expect(easeCount(0.5)).toBeGreaterThan(0.85);
    show(0, "count");
    show(4820, "count");
    tick(16 * 23); // about half of 750
    expect(shown()).toBeGreaterThan(4820 * 0.8);
    expect(shown()).toBeLessThan(4820);
    tick(400);
    expect(shown()).toBe(4820);
  });

  it("shows the value at once under calm motion", () => {
    document.documentElement.classList.add("reduce-motion");
    show(0, "count");
    show(9, "count");
    expect(shown()).toBe(9);
  });
});
