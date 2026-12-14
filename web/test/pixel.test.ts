// Pixel moments (lib/pixel.ts, styles/pixel.css, docs/CONTRACTS.md §79): one shared canvas of 4 px cells, drawn with
// hard edges, removed when nothing plays, paused while the page is hidden, never reading pixels back; skipped under
// calm motion and while Clips Funded is on screen; at most one set of crop marks at a time.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let calm = false;
let hidden = false;
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => calm }));
vi.mock("../src/app/shell.ts", async (orig) => ({ ...(await orig<object>()), clipsHidden: () => hidden }));

const { PX_CELL, PX_FRAME_MS, PX_LIFE_MS, DISSOLVE_ID, cropMarks, pixelBurst, pixelDissolve, pixelReturn, pixelLayerState, resetPixelLayer } = await import(
  "../src/lib/pixel.ts"
);

const SRC = join(import.meta.dirname, "..", "src");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8");
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "");

function fakeCtx() {
  return {
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    getImageData: vi.fn(),
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    fillStyle: "",
  };
}
let ctx: ReturnType<typeof fakeCtx>;
const layer = () => document.querySelector<HTMLCanvasElement>("canvas.pixel-layer");
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** Runs frames for `ms` (16 ms each). */
const run = (ms: number) => {
  for (let t = 0; t < ms; t += 16) vi.advanceTimersByTime(16);
};
function box(x: number, y: number, w: number, h: number): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON() {} }) as DOMRect;
  document.body.append(el);
  return el;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  calm = false;
  hidden = false;
  ctx = fakeCtx();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as unknown as HTMLCanvasElement["getContext"];
  document.documentElement.classList.remove("reduce-motion");
});
afterEach(() => {
  resetPixelLayer();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the pixel layer", () => {
  it("one cell is 4 px and one frame 66 ms, as in tokens.css", () => {
    expect(PX_CELL).toBe(4);
    expect(PX_FRAME_MS).toBe(66);
    const tokens = read("styles", "tokens.css");
    expect(tokens).toContain("--px-cell: 4px;");
    expect(tokens).toContain("--px-frame: 66ms;");
    expect(tokens).toContain(`--t-celebrate: ${PX_LIFE_MS}ms;`);
  });

  it("draws on one fixed canvas, one backing pixel per cell, scaled up with hard edges", () => {
    pixelBurst({ x: 100, y: 100 }, 20);
    const c = layer()!;
    expect(c).not.toBeNull();
    expect(c.getAttribute("aria-hidden")).toBe("true");
    expect(c.width).toBe(Math.ceil(window.innerWidth / PX_CELL));
    expect(c.height).toBe(Math.ceil(window.innerHeight / PX_CELL));
    expect(c.style.width).toBe(`${c.width * PX_CELL}px`);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    const css = strip(read("styles", "pixel.css"));
    const rule = /\.pixel-layer\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(rule).toMatch(/position:\s*fixed/);
    expect(rule).toMatch(/pointer-events:\s*none/);
    expect(rule).toMatch(/image-rendering:\s*pixelated/);
    expect(rule).toMatch(/image-rendering:\s*crisp-edges/);
    // On the page itself, never inside a glass element.
    expect(c.parentElement).toBe(document.body);
  });

  it("every square is a whole cell, nothing is read back, and the canvas goes when the burst ends", () => {
    pixelBurst({ x: 101, y: 203 }, 30);
    run(300);
    expect(ctx.fillRect).toHaveBeenCalled();
    for (const [x, y, w, h] of ctx.fillRect.mock.calls) {
      for (const v of [x, y, w, h]) expect(Number.isInteger(v)).toBe(true);
      expect([1, 2]).toContain(w);
      expect([1, 2]).toContain(h);
    }
    run(PX_LIFE_MS);
    expect(layer()).toBeNull();
    expect(pixelLayerState().effects).toBe(0);
    expect(ctx.getImageData).not.toHaveBeenCalled();
    expect(read("lib", "pixel.ts")).not.toMatch(/getImageData|readPixels/);
  });

  it("holds its clock while the page is hidden", () => {
    let pageHidden = false;
    const spy = vi.spyOn(document, "hidden", "get").mockImplementation(() => pageHidden);
    pixelBurst(undefined, 10);
    run(100);
    pageHidden = true;
    run(PX_LIFE_MS * 2);
    expect(layer()).not.toBeNull();
    pageHidden = false;
    run(PX_LIFE_MS);
    expect(layer()).toBeNull();
    spy.mockRestore();
  });

  it("calm motion (the setting or the page's switch) and Clips Funded on screen make no canvas at all", async () => {
    const el = box(40, 40, 80, 40);
    for (const set of [() => (calm = true), () => document.documentElement.classList.add("reduce-motion"), () => (hidden = true)]) {
      calm = false;
      hidden = false;
      document.documentElement.classList.remove("reduce-motion");
      set();
      pixelBurst({ x: 10, y: 10 });
      await cropMarks(el, "fire");
      await pixelDissolve(el);
      pixelReturn(el);
      expect(layer()).toBeNull();
      expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
    }
  });
});

describe("cropMarks", () => {
  it("keeps one set on screen: a second call waits, any more resolve at once", async () => {
    const el = box(80, 80, 120, 60);
    const done: string[] = [];
    void cropMarks(el, "arrive").then(() => done.push("a"));
    void cropMarks(el, "fire").then(() => done.push("b"));
    void cropMarks(el, "fold").then(() => done.push("c"));
    await Promise.resolve();
    expect(done).toEqual(["c"]);
    expect(pixelLayerState()).toMatchObject({ marksBusy: true, marksQueued: true });
    run(PX_FRAME_MS * 8);
    await Promise.resolve();
    expect(done).toEqual(["c", "a"]);
    run(PX_FRAME_MS * 10);
    await Promise.resolve();
    expect(done).toEqual(["c", "a", "b"]);
    run(PX_FRAME_MS * 4);
    expect(layer()).toBeNull();
    expect(pixelLayerState()).toMatchObject({ marksBusy: false, marksQueued: false });
  });

  it("draws four bone L-brackets a cell outside the element, on whole cells", () => {
    const el = box(40, 40, 40, 40);
    void cropMarks(el, "arrive");
    run(PX_FRAME_MS * 3);
    const calls = ctx.fillRect.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(8);
    for (const c of calls) for (const v of c) expect(Number.isInteger(v)).toBe(true);
    // Settled frame: 1 cell outside the 10..19 cells of the box, 3 cells long arms, 1 cell thick.
    expect(calls).toContainEqual([9, 9, 3, 1]);
    expect(calls).toContainEqual([9, 9, 1, 3]);
  });

  it("resolves at once for a missing or empty element", async () => {
    await cropMarks(null, "fire");
    await cropMarks(box(0, 0, 0, 0), "arrive");
    expect(layer()).toBeNull();
  });
});

describe("pixelDissolve and pixelReturn", () => {
  it("sweeps the element off by transform and opacity, crumbles it in blocks, and resolves when both end", async () => {
    const el = box(20, 20, 64, 32);
    const finished = Promise.resolve();
    el.animate = vi.fn(() => ({ finished, id: DISSOLVE_ID }) as unknown as Animation);
    let resolved = false;
    void pixelDissolve(el, { dir: "right" }).then(() => (resolved = true));
    expect(el.animate).toHaveBeenCalledTimes(1);
    const [frames, opts] = (el.animate as ReturnType<typeof vi.fn>).mock.calls[0]! as [Keyframe[], KeyframeAnimationOptions];
    for (const f of frames) for (const k of Object.keys(f)) expect(["opacity", "transform"]).toContain(k);
    expect(frames.at(-1)).toMatchObject({ opacity: 0 });
    expect(String(frames.at(-1)!.transform)).toMatch(/translateX\(var\(--d-sweep, 16px\)\) scale\(0\.98\)/);
    expect(opts).toMatchObject({ duration: 360, id: DISSOLVE_ID, fill: "forwards" });
    await flush();
    expect(resolved).toBe(false);
    run(PX_FRAME_MS * 8);
    await flush();
    expect(resolved).toBe(true);
    // 8 px blocks (2 cells), never more than 1200 cells in one frame.
    const blocks = ctx.fillRect.mock.calls.filter(([, , w, h]) => w === 2 && h === 2);
    expect(blocks.length).toBeGreaterThan(0);
  });

  it("keeps a big card under 300 blocks a frame", () => {
    const el = box(0, 0, 900, 900);
    el.animate = vi.fn(() => ({ finished: Promise.resolve() }) as unknown as Animation);
    void pixelDissolve(el);
    let most = 0;
    for (let f = 0; f < 40; f++) {
      ctx.fillRect.mockClear();
      vi.advanceTimersByTime(16);
      most = Math.max(most, ctx.fillRect.mock.calls.filter(([, , w, h]) => w === 2 && h === 2).length);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(300);
  });

  it("Undo cancels the dissolve that hides the element and lifts it back in", () => {
    const el = box(20, 20, 64, 32);
    const cancel = vi.fn();
    el.getAnimations = () => [{ id: DISSOLVE_ID, cancel } as unknown as Animation];
    pixelReturn(el);
    expect(cancel).toHaveBeenCalled();
    expect(el.classList.contains("lift-in")).toBe(false);
    run(PX_FRAME_MS * 4);
    expect(el.classList.contains("lift-in")).toBe(true);
    run(600);
    expect(el.classList.contains("lift-in")).toBe(false);
  });

  it("under calm motion Undo only cancels the hiding", () => {
    calm = true;
    const el = box(20, 20, 64, 32);
    const cancel = vi.fn();
    el.getAnimations = () => [{ id: DISSOLVE_ID, cancel } as unknown as Animation];
    pixelReturn(el);
    expect(cancel).toHaveBeenCalled();
    expect(layer()).toBeNull();
    expect(el.classList.contains("lift-in")).toBe(false);
  });
});

describe("pixel.css", () => {
  const css = strip(read("styles", "pixel.css"));
  it("moves only transform, translate, opacity and an outline's colour, and never the cursor", () => {
    const frames = [...css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => m[1]!);
    expect(frames.length).toBeGreaterThan(5);
    const props = new Set(frames.flatMap((f) => [...f.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!)));
    for (const p of props) expect(["opacity", "transform", "translate", "outline-color", "animation-timing-function"]).toContain(p);
    expect(css).not.toMatch(/cursor\s*:/);
    expect(css).not.toMatch(/backdrop-filter|filter\s*:|blur\(/);
  });

  it("gives every class an end state under both calm switches", () => {
    const media = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)![1]!;
    const calmTail = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    for (const cls of [".tap", ".is-leaving--yes", ".is-leaving--no", ".is-leaving--quiet", ".is-new", ".badge-pop", ".roll--pop", ".ring.is-popping", ".is-refused", "[data-tip]", ".swap-text", ".done-sweep", ".once-3", ".done-tick"]) {
      expect(media, cls).toContain(cls);
      expect(calmTail, cls).toMatch(new RegExp(`\\.reduce-motion[^{]*${cls.replace(/[.[\]]/g, (c) => `\\${c}`)}`));
    }
  });

  it("is loaded right after draw.css", () => {
    const main = read("main.tsx");
    expect(main.indexOf('import "./styles/pixel.css";')).toBeGreaterThan(main.indexOf('import "./styles/draw.css";'));
    expect(main.indexOf('import "./styles/pixel.css";')).toBeLessThan(main.indexOf('import "./styles/layout.css";'));
  });
});
