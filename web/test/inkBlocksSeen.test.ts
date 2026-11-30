import { afterEach, describe, expect, it, vi } from "vitest";
import { inkBlocks } from "../src/lib/mirrorGlass.ts";

// inkBlocks (§63 G13) in a page with no layout: each element's box comes from its data-box (x y w h, viewport px) and
// each line of words is its parent's box.

const boxOf = (el: Element | null) => {
  const v = (el as HTMLElement | null)?.dataset?.box?.split(" ").map(Number) ?? [0, 0, 0, 0];
  return new DOMRect(v[0], v[1], v[2], v[3]);
};

const shows = (el: Element | null): boolean => {
  if (!el) return true;
  const cs = getComputedStyle(el);
  return cs.opacity !== "0" && cs.visibility !== "hidden" && shows(el.parentElement);
};

describe("inkBlocks: only words that show, and a light from above only where it reaches", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });
  const page = (html: string) => {
    document.body.innerHTML = `<section class="pane" style="color: rgb(239, 231, 218)" data-box="0 0 600 600">${html}</section>`;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return boxOf(this);
    });
    (Range.prototype as unknown as { getClientRects: () => DOMRect[] }).getClientRects = function (this: Range) {
      const p = this.startContainer.parentElement ?? (this.startContainer as Element);
      return [boxOf(p)];
    };
    // (jsdom has no checkVisibility: as a browser answers it, opacity 0 or visibility hidden up the tree)
    (Element.prototype as unknown as { checkVisibility: (o?: object) => boolean }).checkVisibility = function (this: Element) {
      return shows(this);
    };
    return document.querySelector<HTMLElement>(".pane")!;
  };
  afterEach(() => {
    delete (Element.prototype as unknown as { checkVisibility?: unknown }).checkVisibility;
    delete (Range.prototype as unknown as { getClientRects?: unknown }).getClientRects;
  });

  it("leaves out words nobody can see (a drag hint at opacity 0, a hidden line)", () => {
    const pane = page(`<p data-box="10 10 200 20">Paste a link</p><div style="opacity: 0" data-box="10 300 200 20"><span data-box="10 300 200 20">Drop to add</span></div><p style="visibility: hidden" data-box="10 400 200 20">Gone</p>`);
    const blocks = inkBlocks(pane, { pairs: [] });
    expect(blocks.map((b) => b.el.textContent)).toEqual(["Paste a link"]);
  });

  it("pays a raised card's top sheen under the words it reaches, at its strength there, and none below it", () => {
    const card = `background-color: rgba(44, 44, 44, 0.34); background-image: linear-gradient(rgba(239, 231, 218, 0.13), rgba(239, 231, 218, 0) 48px)`;
    const sheen = (y: number) => {
      const pane = page(`<div style="${card}" data-box="0 100 600 400"><p data-box="10 ${y} 200 20">Words</p></div>`);
      const b = inkBlocks(pane, { pairs: [] })[0]!;
      // (the card's own dark veil always counts)
      expect(b.under.some((l) => l.rgb[0] === 44 && l.a === 0.34)).toBe(true);
      return b.under.find((l) => l.rgb[0] === 239)?.a ?? 0;
    };
    expect(sheen(100)).toBeCloseTo(0.13, 5);
    // (half way down its fade, less; with 2 px to spare)
    expect(sheen(126)).toBeCloseTo(0.13 * (1 - 24 / 48), 5);
    expect(sheen(300)).toBe(0);
  });

  it("still pays a flat light over the whole card under every word (the safe side)", () => {
    const card = `background-color: rgba(44, 44, 44, 0.34); background-image: linear-gradient(rgba(239, 231, 218, 0.13), rgba(239, 231, 218, 0.13))`;
    const pane = page(`<div style="${card}" data-box="0 100 600 400"><p data-box="10 300 200 20">Low</p></div>`);
    const b = inkBlocks(pane, { pairs: [] })[0]!;
    expect(b.under.find((l) => l.rgb[0] === 239)?.a).toBeCloseTo(0.13, 5);
  });
});
