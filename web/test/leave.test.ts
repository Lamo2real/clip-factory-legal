// useLeave (lib/leave.ts, §79): a yes drops, a no is swept off, a quiet close fades; the class plays for LEAVE_MS and
// then `done` unmounts the item; calm motion calls `done` at once; an unmount mid-leave still runs `done`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calm = false;
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => calm }));
const { useLeave, LEAVE_MS } = await import("../src/lib/leave.ts");
type Handle = ReturnType<typeof useLeave<string>>;

let handle: Handle;
function Probe() {
  handle = useLeave<string>();
  return createElement("span", { className: `item${handle.leavingClass("a")}` });
}

let host: HTMLDivElement;
let root: Root;
const item = () => host.querySelector(".item")!;

beforeEach(() => {
  vi.useFakeTimers();
  calm = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(Probe)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("useLeave", () => {
  it("times each kind: 360, 360 and 200 ms", () => {
    expect(LEAVE_MS).toEqual({ yes: 360, no: 360, quiet: 200 });
  });

  for (const kind of ["yes", "no", "quiet"] as const)
    it(`plays .is-leaving--${kind} for LEAVE_MS, then calls done`, () => {
      const done = vi.fn();
      act(() => handle.leave("a", kind, done));
      expect(item().className).toBe(`item is-leaving is-leaving--${kind}`);
      expect(handle.isLeaving("a")).toBe(true);
      act(() => vi.advanceTimersByTime(LEAVE_MS[kind] - 1));
      expect(done).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(done).toHaveBeenCalledTimes(1);
      expect(item().className).toBe("item");
    });

  it("ignores a second leave while one plays", () => {
    const done = vi.fn();
    act(() => handle.leave("a", "no", done));
    act(() => handle.leave("a", "yes", done));
    expect(item().className).toContain("is-leaving--no");
    act(() => vi.advanceTimersByTime(LEAVE_MS.no));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("calm motion: done at once, no class", () => {
    calm = true;
    const done = vi.fn();
    act(() => handle.leave("a", "yes", done));
    expect(done).toHaveBeenCalledTimes(1);
    expect(item().className).toBe("item");
  });

  it("an unmount mid-leave still runs done, once", () => {
    const done = vi.fn();
    act(() => handle.leave("a", "yes", done));
    act(() => root.unmount());
    expect(done).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(done).toHaveBeenCalledTimes(1);
    root = createRoot(host);
  });
});

describe("the leave classes in pixel.css", () => {
  const css = readFileSync(join(import.meta.dirname, "..", "src", "styles", "pixel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const frames = (name: string) => new RegExp(`@keyframes ${name}\\s*\\{\\s*to\\s*\\{([^}]*)\\}`).exec(css)![1]!.replace(/\s+/g, " ").trim();
  it("a yes drops, a no is swept off, a quiet close shrinks a touch; all fade on --ease-settle", () => {
    expect(frames("leave-yes")).toBe("opacity: 0; transform: translateY(var(--d-drop));");
    expect(frames("leave-no")).toBe("opacity: 0; transform: translateX(calc(-1 * var(--d-sweep))) scale(0.98);");
    expect(frames("leave-quiet")).toBe("opacity: 0; transform: scale(0.98);");
    expect(css).toMatch(/\.is-leaving\.is-leaving--yes \{\s*animation: leave-yes var\(--t-move\) var\(--ease-settle\) forwards;/);
    expect(css).toMatch(/\.is-leaving\.is-leaving--no \{\s*animation: leave-no var\(--t-move\) var\(--ease-settle\) forwards;/);
    expect(css).toMatch(/\.is-leaving\.is-leaving--quiet \{\s*animation: leave-quiet var\(--t-quick\) var\(--ease-settle\) forwards;/);
  });
});
