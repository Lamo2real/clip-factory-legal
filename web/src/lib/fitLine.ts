// A big number stays on one line and fits its box: "200.8K" is never "200.8" over "K" (the owner, 2026-12-02: "make
// the 200.8K number be on one line instead of the K being under"). The CSS keeps the line whole (white-space: nowrap)
// and gives the size it wants; when the number is still wider than its box (a long total, a narrow card, a wide
// face), this shrinks its font just enough to fit. It works in any font and at any length because it measures the
// real drawn width, again whenever the box resizes, the words change (a Roll, a count-up) or the fonts arrive.
import { useCallback, useRef } from "react";

/** The font size (px) that makes `need` px of text fit in `room` px, from the size it was drawn at. Null: it fits. */
export function fitSize(drawnPx: number, need: number, room: number): number | null {
  if (!(room > 0) || !(need > room) || !(drawnPx > 0)) return null;
  // A hair under the exact ratio, so rounding in the browser never leaves a pixel hanging over the edge.
  return Math.floor(((drawnPx * room) / need) * 0.995 * 100) / 100;
}

/** Shrinks one element's text to fit its own width. The element must be a box (block, grid or flex item, inline-block
 *  or inline-flex) with `white-space: nowrap` and `max-width: 100%`, so its width is the room and its scroll width the
 *  need. */
export function fitElement(el: HTMLElement): void {
  // Not drawn (its app's pane hidden behind the other, display: none): it keeps the size it fits at, so it shows again
  // with no change of size (the app slides back in with nothing laid out again, §45.38). Shown, it is measured again.
  if (!el.getClientRects().length) return;
  el.style.removeProperty("font-size");
  // A few passes: a part with a size of its own (a small unit beside the numeral) does not shrink with the rest, so
  // one proportional step can leave it a little over.
  for (let pass = 0; pass < 10; pass++) {
    const size = fitSize(parseFloat(getComputedStyle(el).fontSize), el.scrollWidth, el.clientWidth);
    if (size === null) return;
    el.style.fontSize = `${size}px`;
  }
}

/** A ref for the number's element: it fits now and keeps fitting while it is on screen. */
export function useFitLine<T extends HTMLElement>(): (el: T | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((el: T | null) => {
    stop.current?.();
    stop.current = null;
    if (!el) return;
    let frame = 0;
    const fit = () => fitElement(el);
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    sizes?.observe(el.parentElement ?? el);
    const words = typeof MutationObserver === "undefined" ? null : new MutationObserver(fit);
    words?.observe(el, { childList: true, subtree: true, characterData: true });
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    stop.current = () => {
      live = false;
      cancelAnimationFrame(frame);
      sizes?.disconnect();
      words?.disconnect();
    };
  }, []);
}
