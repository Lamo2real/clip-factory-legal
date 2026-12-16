// lib/navClass.ts (§100.3, DESIGN_DIRECTION §6): the nav comes from the size AND the pointer, and follows a resize and
// a rotation.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { navClassFor, useNavClass } from "../src/lib/navClass.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("navClassFor", () => {
  it.each([
    [402, 874, true, "tabbar"], // iPhone 17, portrait
    [874, 402, true, "tabbar"], // iPhone 17 on its side
    [375, 667, true, "tabbar"],
    [320, 568, true, "tabbar"],
    [767, 1024, false, "tabbar"],
    [768, 1024, true, "rail"], // tablet
    [768, 1024, false, "rail"],
    [1023, 800, false, "rail"],
    [1440, 900, false, "sidebar"], // computer
    [1280, 800, false, "sidebar"],
    [1024, 561, false, "sidebar"],
    [1440, 540, false, "rail"], // a short computer window
    [1024, 560, false, "rail"],
  ] as const)("%i×%i coarse=%s → %s", (width, height, coarse, want) => {
    expect(navClassFor({ width, height, coarse })).toBe(want);
  });
});

describe("useNavClass", () => {
  let host: HTMLDivElement;
  let root: Root;
  let coarse = false;
  const realMatch = window.matchMedia;
  const size = (w: number, h: number) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
  };
  function Show() {
    return createElement("output", null, useNavClass());
  }
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: q === "(pointer: coarse)" && coarse, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.matchMedia = realMatch;
  });

  it("re-runs on resize and on rotation", () => {
    coarse = true;
    size(402, 874);
    act(() => root.render(createElement(Show)));
    expect(host.textContent).toBe("tabbar");
    size(874, 402);
    act(() => void window.dispatchEvent(new Event("orientationchange")));
    expect(host.textContent).toBe("tabbar");
    coarse = false;
    size(768, 1024);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(host.textContent).toBe("rail");
    size(1440, 900);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(host.textContent).toBe("sidebar");
    size(1440, 540);
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(host.textContent).toBe("rail");
  });
});
