import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DRAW_TOKENS, DrawIn, drawProgress, easeFade, easeMove, markDrawing, seg } from "../src/lib/drawIn.tsx";

// The shared line draw-in (MOTION-SPEC): strokes draw in with ease-in-out, fills fade after, nothing overshoots,
// and calm motion (the OS or the app's own html.reduce-motion) leaves the drawing exactly as written.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CSS = readFileSync(join(import.meta.dirname, "..", "src", "styles", "draw.css"), "utf8");

describe("drawProgress", () => {
  it("is 0 before the start, 1 after the end, and a half at the middle (a symmetric ease-in-out)", () => {
    expect(drawProgress(-5, 0, 100)).toBe(0);
    expect(drawProgress(0, 0, 100)).toBe(0);
    expect(drawProgress(100, 0, 100)).toBe(1);
    expect(drawProgress(250, 0, 100)).toBe(1);
    expect(drawProgress(150, 100, 100)).toBeCloseTo(0.5, 3);
  });

  it("starts slow and ends slow, never leaves 0..1 and never goes back", () => {
    expect(drawProgress(10, 0, 100)).toBeLessThan(0.1);
    expect(drawProgress(90, 0, 100)).toBeGreaterThan(0.9);
    let last = 0;
    for (let t = 0; t <= 100; t++) {
      const p = drawProgress(t, 0, 100);
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
      last = p;
    }
  });

  it("is a pure function of time: the same t gives the same value in any order", () => {
    const a = [70, 10, 40].map((t) => drawProgress(t, 0, 100));
    const b = [10, 40, 70].map((t) => drawProgress(t, 0, 100));
    expect(a).toEqual([b[2], b[0], b[1]]);
  });

  it("handles a zero or bad duration and NaN without throwing", () => {
    expect(seg(5, 5, 0)).toBe(1);
    expect(seg(4, 5, 0)).toBe(0);
    expect(drawProgress(Number.NaN, 0, 100)).toBe(0);
    expect(easeMove(2)).toBe(1);
    expect(easeFade(-1)).toBe(0);
  });

  it("the fade curve is ahead of the move curve early on (ease-out against ease-in-out)", () => {
    expect(easeFade(0.2)).toBeGreaterThan(easeMove(0.2));
  });
});

describe("draw.css", () => {
  const strip = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

  it("has no overshoot: every cubic-bezier keeps its y values inside 0..1", () => {
    const curves = [...strip.matchAll(/cubic-bezier\(([^)]+)\)/g)].map((m) => m[1]!.split(",").map(Number));
    expect(curves.length).toBeGreaterThan(0);
    for (const [, y1, , y2] of curves) {
      expect(y1).toBeGreaterThanOrEqual(0);
      expect(y1).toBeLessThanOrEqual(1);
      expect(y2).toBeGreaterThanOrEqual(0);
      expect(y2).toBeLessThanOrEqual(1);
    }
  });

  it("keeps its timing tokens in step with DRAW_TOKENS", () => {
    for (const [token, ms] of Object.entries(DRAW_TOKENS)) expect(strip).toContain(`${token}: ${ms}ms;`);
  });

  it("moves only compositor-friendly properties and never the cursor", () => {
    const frames = [...strip.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => m[1]!);
    const props = new Set(frames.flatMap((f) => [...f.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!)));
    for (const p of props) expect(["opacity", "transform", "stroke-dashoffset", "fill-opacity"]).toContain(p);
    expect(strip).not.toMatch(/cursor\s*:/);
    expect(strip).not.toMatch(/(?:^|[\s;{])(?:width|height|top|left|filter|backdrop-filter)\s*:/m);
  });

  it("lands a sheet's last part by 560 ms like every arrival: its steps share --stagger-max (CONTRACTS M3)", () => {
    const seq = readFileSync(join(import.meta.dirname, "..", "src", "styles", "sheet-seq.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(strip).toContain("--seq-at: calc(var(--dur-scrim) * 0.75);");
    expect(strip).toContain("--seq-step: calc((var(--stagger-max) - var(--seq-at)) / 4);");
    // Every wait in the sheet's order is built from the two steps, and the buttons' wait is capped.
    const waits = [...seq.matchAll(/animation-delay:\s*([^;]+);/g)].map((m) => m[1]!);
    expect(waits.length).toBe(4);
    for (const w of waits) expect(w).not.toMatch(/--dur-lift|--stagger\)/);
    expect(waits.at(-1)).toMatch(/^min\(.*, var\(--stagger-max\)\)$/);
    const at = DRAW_TOKENS["--dur-scrim"] * 0.75;
    const step = (DRAW_TOKENS["--stagger-max"] - at) / 4;
    const last = Math.min(at + step * (3 + 2), DRAW_TOKENS["--stagger-max"]);
    expect(last + DRAW_TOKENS["--dur-lift"]).toBeLessThanOrEqual(560);
  });

  it("gives every class an end state under both calm switches", () => {
    expect(strip).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(strip).toContain(".reduce-motion .draw-in");
    expect(strip).toContain(".reduce-motion :is(.lift-in, .lift-stagger > *, .fade-in)");
  });
});

describe("DrawIn", () => {
  let host: HTMLDivElement;
  let root: Root;
  const realMatchMedia = window.matchMedia;

  const setOsCalm = (on: boolean) => {
    window.matchMedia = ((q: string) => ({ matches: on && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  };
  const icon = (props: Record<string, unknown> = {}) =>
    createElement(
      DrawIn,
      { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", ...props },
      createElement("path", { d: "M4 12l5 5L20 6" }),
      createElement("circle", { cx: 12, cy: 12, r: 9 }),
      createElement("circle", { cx: 12, cy: 4, r: 1.5, fill: "red", stroke: "none" }),
      createElement("line", { x1: 0, y1: 20, x2: 24, y2: 20, strokeDasharray: "2 2" }),
      createElement("text", { x: 2, y: 22 }, "A"),
    );
  const render = (props?: Record<string, unknown>) => act(() => root.render(icon(props)));
  const svg = () => host.querySelector("svg")!;

  beforeEach(() => {
    setOsCalm(false);
    document.documentElement.classList.remove("reduce-motion");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.matchMedia = realMatchMedia;
    document.documentElement.classList.remove("reduce-motion");
  });

  it("sets pathLength=1 and an order on solid strokes only, and starts the draw", () => {
    render({ delay: 120, duration: 500 });
    const [check, ring, dot] = Array.from(svg().querySelectorAll("path, circle"));
    expect(check!.getAttribute("pathLength")).toBe("1");
    expect(ring!.getAttribute("pathLength")).toBe("1");
    expect((check as SVGElement).style.getPropertyValue("--i")).toBe("0");
    expect((ring as SVGElement).style.getPropertyValue("--i")).toBe("1");
    // A filled dot, a dashed guide and text only fade, after the lines.
    expect(dot!.hasAttribute("pathLength")).toBe(false);
    expect(dot!.getAttribute("data-draw-kind")).toBe("fade");
    expect(svg().querySelector("line")!.getAttribute("data-draw-kind")).toBe("fade");
    expect(svg().querySelector("text")!.getAttribute("data-draw-kind")).toBe("fade");
    expect(svg().classList.contains("draw-in")).toBe(true);
    expect(svg().getAttribute("data-draw")).toBe("on");
    expect(svg().style.getPropertyValue("--draw-delay")).toBe("120ms");
    expect(svg().style.getPropertyValue("--draw-dur")).toBe("500ms");
    expect(svg().style.getPropertyValue("--draw-last")).toBe("80ms");
  });

  it("holds while play is false and draws when it turns true (interruptible both ways)", () => {
    render({ play: false });
    expect(svg().getAttribute("data-draw")).toBe("hold");
    render({ play: true });
    expect(svg().getAttribute("data-draw")).toBe("on");
    render({ play: false });
    expect(svg().getAttribute("data-draw")).toBe("off");
    // Marking again never renumbers or doubles up.
    expect(markDrawing(svg())).toBe(2);
    expect(svg().querySelectorAll("[pathLength]").length).toBe(2);
  });

  it("does nothing under the OS's reduced motion", () => {
    setOsCalm(true);
    render();
    expect(svg().querySelector("[pathLength]")).toBeNull();
    expect(svg().querySelector("[data-draw-kind]")).toBeNull();
    expect(svg().hasAttribute("data-draw")).toBe(false);
    expect(svg().classList.contains("draw-in")).toBe(false);
  });

  it("does nothing under the app's own calm switch (html.reduce-motion)", () => {
    document.documentElement.classList.add("reduce-motion");
    render();
    expect(svg().querySelector("[pathLength]")).toBeNull();
    expect(svg().hasAttribute("data-draw")).toBe(false);
  });

  it("takes a calm check of its own (Clips Funded's motion setting)", () => {
    render({ calm: () => true });
    expect(svg().querySelector("[pathLength]")).toBeNull();
  });
});
