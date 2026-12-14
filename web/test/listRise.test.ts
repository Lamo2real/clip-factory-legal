// useListRise (lib/listRise.ts, §79): when a list changes, the items that stay slide from their old place by
// transform alone (never height), on --t-move and --ease-move; a move over 160 px snaps; nothing on first render or
// when only a re-render happened; nothing under calm motion.
import { createElement, useRef } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let calm = false;
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => calm }));
const { useListRise, LIST_RISE_ID, LIST_RISE_MS } = await import("../src/lib/listRise.ts");

const animate = vi.fn((..._a: unknown[]) => ({}) as Animation);
/** Each row is 50 px tall, laid out by its place in the list (jsdom does no layout). */
const ROW = 50;
const realTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop")!;
const realAnimate = HTMLElement.prototype.animate;

function List({ ids, k }: { ids: string[]; k: unknown }) {
  const ref = useRef<HTMLUListElement>(null);
  useListRise(ref, k);
  return createElement(
    "ul",
    { ref },
    ids.map((id) => createElement("li", { key: id, "data-rise": id }, id)),
  );
}

let host: HTMLDivElement;
let root: Root;
const show = (ids: string[], k: unknown = ids.join()) => act(() => root.render(createElement(List, { ids, k })));

beforeEach(() => {
  calm = false;
  animate.mockClear();
  Object.defineProperty(HTMLElement.prototype, "offsetTop", {
    configurable: true,
    get(this: HTMLElement) {
      return this.parentElement ? [...this.parentElement.children].indexOf(this) * ROW : 0;
    },
  });
  HTMLElement.prototype.animate = animate as unknown as HTMLElement["animate"];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Object.defineProperty(HTMLElement.prototype, "offsetTop", realTop);
  HTMLElement.prototype.animate = realAnimate;
});

describe("useListRise", () => {
  it("never moves on the first render or on a re-render with the same key", () => {
    show(["a", "b", "c"]);
    show(["a", "b", "c"]);
    expect(animate).not.toHaveBeenCalled();
  });

  it("slides the items that stay into the gap, by translate alone", () => {
    show(["a", "b", "c"]);
    show(["b", "c"]);
    expect(animate).toHaveBeenCalledTimes(2);
    for (const call of animate.mock.calls) {
      const [frames, opts] = call as [Keyframe[], KeyframeAnimationOptions];
      for (const f of frames) expect(Object.keys(f)).toEqual(["transform"]);
      expect(frames[0]!.transform).toBe(`translate(0px, ${ROW}px)`);
      expect(frames[1]!.transform).toBe("none");
      expect(opts).toMatchObject({ duration: LIST_RISE_MS, id: LIST_RISE_ID, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
      expect(opts).not.toHaveProperty("fill");
    }
  });

  it("snaps a move longer than 160 px", () => {
    show(["a", "b", "c", "d", "e"]);
    show(["e", "a", "b", "c", "d"]);
    // e moved up 200 px: snapped; the others moved 50 px.
    expect(animate).toHaveBeenCalledTimes(4);
  });

  it("does nothing under calm motion", () => {
    calm = true;
    show(["a", "b", "c"]);
    show(["c"]);
    expect(animate).not.toHaveBeenCalled();
  });
});
