// Review's reel moments (CONTRACTS §100.6): Upload's stamp is aria-hidden, at most one on the page, never over the
// Upload button, and gone when the celebration ends (none at all under calm motion); the recap row at the end of
// Review counts only places and clips that really went up.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Post } from "../src/api/types.ts";
import { recapLine, recapPlaces, STAMP_GAP, STAMP_HOLD_MS, stampSpot, UploadStamp, type StampSpot } from "../src/screens/review/reviewReel.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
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
const render = (spot: (StampSpot & { id: number }) | null) => act(() => root.render(<UploadStamp spot={spot} />));
const stamps = () => [...document.body.querySelectorAll(".stamp-word")];

/** The corners of a box of w × h turned -8° about its centre: how far it reaches past its own box, up and down. */
const turnedReach = (w: number, h: number) => {
  const a = (8 * Math.PI) / 180;
  return (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)) - h) / 2;
};

describe("Upload's stamp", () => {
  it("is aria-hidden, says UPLOADED, and is gone when the celebration ends", () => {
    render({ x: 200, y: 600, above: true, id: 1 });
    act(() => vi.advanceTimersByTime(220));
    expect(stamps()).toHaveLength(1);
    expect(stamps()[0]!.textContent).toBe("UPLOADED");
    expect(document.querySelector(".review-stamp")!.getAttribute("aria-hidden")).toBe("true");
    act(() => vi.advanceTimersByTime(STAMP_HOLD_MS));
    expect(stamps()).toHaveLength(0);
  });

  it("is never more than one: a second upload replaces the first", () => {
    render({ x: 200, y: 600, above: true, id: 1 });
    act(() => vi.advanceTimersByTime(220));
    render({ x: 200, y: 500, above: true, id: 2 });
    act(() => vi.advanceTimersByTime(220));
    expect(stamps()).toHaveLength(1);
    expect(document.querySelectorAll(".review-stamp")).toHaveLength(1);
  });

  it("calm motion: no stamp at all", () => {
    document.documentElement.classList.add("reduce-motion");
    render({ x: 200, y: 600, above: true, id: 1 });
    act(() => vi.advanceTimersByTime(600));
    expect(stamps()).toHaveLength(0);
  });

  it("sits beside the Upload button, never over it, even turned -8°", () => {
    // A phone's Upload above the tab bar, a computer's in the card, and one at the very top of the screen.
    const buttons = [
      { left: 90, right: 380, top: 730, bottom: 786 },
      { left: 900, right: 1160, top: 520, bottom: 576 },
      { left: 40, right: 300, top: 10, bottom: 66 },
    ];
    // The stamp's largest box: UPLOADED in 28 px mono on its plate (about 190 × 44).
    const reach = turnedReach(190, 44);
    expect(reach).toBeLessThan(STAMP_GAP);
    for (const b of buttons) {
      const s = stampSpot(b, 874);
      expect(s.x).toBe((b.left + b.right) / 2);
      if (s.above) expect(s.y + reach).toBeLessThanOrEqual(b.top);
      else expect(s.y - reach).toBeGreaterThanOrEqual(b.bottom);
    }
    expect(stampSpot(buttons[2]!, 874).above).toBe(false);
  });
});

describe("the recap at the end of Review", () => {
  const post = (clipId: string, platform: Post["platform"], status: Post["status"]): Post => ({ postId: `${clipId}-${platform}`, clipId, platform, status });

  it("shows the places that really went up, in the places' order, and how many clips", () => {
    const visit = [
      [post("a", "tiktok", "queued"), post("a", "youtube", "posted")],
      [post("b", "instagram", "mac"), post("b", "facebook", "failed")],
      [post("c", "x", "pending_integration")],
    ];
    expect(recapPlaces(visit)).toEqual(["youtube", "tiktok", "instagram"]);
    expect(recapLine(visit)).toBe("3 places · 2 clips");
  });

  it("only saved for setup: nothing to recap", () => {
    expect(recapPlaces([[post("a", "tiktok", "pending_integration")]])).toEqual([]);
    expect(recapLine([[post("a", "youtube", "posted")]])).toBe("1 place · 1 clip");
  });
});
