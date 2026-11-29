// The frame and kit's motion (MOTION-SPEC, dimensional-drawing-motion): Pip draws itself in on an empty state and
// hands over to its loops, the setup ring and the dial draw from empty to their value, a progress fill only slides,
// and all of it shows its end state at once under Clips Funded's calm motion.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArcDial } from "../src/stories/glass/index.ts";
import { ProgressBar } from "../src/stories/studio/kit.tsx";
import { StEmpty, StLoading, StRing } from "../src/stories/ui.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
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
const render = (el: React.ReactNode) => act(() => root.render(el));
const $ = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel);

describe("Pip on an empty state", () => {
  it("draws its lines first, then hands over to its loops", () => {
    vi.useFakeTimers();
    render(<StEmpty title="Nothing yet">Make one.</StEmpty>);
    const svg = $("svg.st-mascot")!;
    expect(svg.classList.contains("draw-in")).toBe(true);
    expect(svg.getAttribute("data-draw")).toBe("on");
    const lines = svg.querySelectorAll('[data-draw-kind="line"]');
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.getAttribute("pathLength")).toBe("1");
    // its body and face are fills: they fade in after the lines
    expect(svg.querySelector('ellipse[data-draw-kind="fade"]')).not.toBeNull();
    // no shape fades its own opacity (the draw-in owns opacity): the soft parts use fill- and stroke-opacity
    expect(svg.querySelector("[opacity]:not(.st-mascot__dot)")).toBeNull();
    act(() => vi.advanceTimersByTime(3000));
    expect(svg.classList.contains("draw-in")).toBe(false);
    expect(svg.hasAttribute("data-draw")).toBe(false);
  });

  it("a short wait never draws (it may only flash by), and calm motion shows Pip at once", () => {
    render(<StLoading />);
    expect($("svg.st-mascot")!.classList.contains("draw-in")).toBe(false);
    document.documentElement.classList.add("reduce-motion");
    render(<StEmpty title="Nothing yet" />);
    expect($("svg.st-mascot")!.classList.contains("draw-in")).toBe(false);
    expect($("svg.st-mascot")!.hasAttribute("data-draw")).toBe(false);
  });
});

describe("rings and bars", () => {
  it("StRing draws from empty to its value (pathLength 1), at once under calm motion", async () => {
    render(<StRing done={2} total={4} />);
    const arc = $("circle.st-ring__arc")!;
    expect(arc.getAttribute("pathLength")).toBe("1");
    expect(arc.getAttribute("stroke-dasharray")).toBe("1 2");
    expect(arc.getAttribute("stroke-dashoffset")).toBe("1");
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    expect(arc.getAttribute("stroke-dashoffset")).toBe("0.5");
    act(() => root.unmount());
    root = createRoot(host);
    document.documentElement.classList.add("reduce-motion");
    render(<StRing done={2} total={4} />);
    expect($("circle.st-ring__arc")!.getAttribute("stroke-dashoffset")).toBe("0.5");
  });

  it("ArcDial draws its arc from empty; the knob waits at its place", async () => {
    render(<ArcDial value={3} max={5} label="Setup" />);
    expect($("circle.st-dial__arc")!.getAttribute("stroke-dasharray")).toBe("0 360");
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    expect($("circle.st-dial__arc")!.getAttribute("stroke-dasharray")).toBe("144 360");
    expect($("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("3");
  });

  it("the studio's progress fill only slides (transform), never changes width", () => {
    render(<ProgressBar value={0.3} label="Made" />);
    const fill = $<HTMLElement>(".st-s-progress__fill")!;
    expect(fill.style.width).toBe("");
    expect(fill.style.transform).toBe("translateX(-70%)");
  });
});
