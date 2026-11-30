import { afterEach, describe, expect, it } from "vitest";
import * as mirror from "../src/lib/mirrorGlass.ts";
import type { LensGL } from "../src/lib/lensGL.ts";

// This file held inkBlocks' tests (§63 G13, adaptive ink: which block of words takes bone or its dark twin). Adaptive
// ink is gone (owner, 2026-11-30, the Money pane: "the font color is still white"; §63 G14): the words never change
// colour, so nothing reads blocks of words any more. These hold that in place.

describe("no adaptive ink: the mirror never reads or re-inks words (§63 G14)", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.removeAttribute("data-ws-ink");
  });
  it("has no ink or word-reading exports left", () => {
    for (const name of ["inkBlocks", "inkPairs", "pairOf", "sharedOverlayInk", "wordRects", "CLIP_INK_L", "INK_SOLID_A", "INK_WELL_A", "INK_HINT_L", "OVERLAY_DARK_L", "INK_SAMPLES", "INK_MIN_SAMPLES", "INK_STEP"]) expect(name in mirror, name).toBe(false);
  });
  it("a watcher over a page of words writes no data-ink, data-well or data-smoke anywhere, nor html[data-ws-ink]", () => {
    document.body.innerHTML = `<aside class="glass sidebar" style="width:240px;height:600px"><a aria-current="page">Home</a><p>Money</p></aside><section class="glass" style="width:600px;height:300px"><h2>Earned</h2><div class="row"><span>12 clips</span></div></section>`;
    // (a renderer that draws nothing: the watcher's own logic only)
    const fake = { transfers: false, setBackdrop: () => undefined, draw: () => undefined, lost: () => false, dispose: () => undefined } as unknown as LensGL;
    const stop = mirror.watchMirrorGlass(document.body, { selector: ".glass", renderer: () => fake, layers: () => null });
    stop();
    expect(document.querySelector("[data-ink], [data-well], [data-smoke], [data-smoke-ramp]")).toBeNull();
    expect(document.documentElement.hasAttribute("data-ws-ink")).toBe(false);
  });
});
