// Clips Funded's real liquid glass (owner, 2026-11-29: "exchange every single spot where we use css blur to real glass";
// CONTRACTS §60, §45.50). The very same lens as Clip Factory's (lib/liquidGlass.ts: one map, one filter, one look in
// both apps): a displacement map drawn at each surface's own size and corner radius bends the backdrop inwards in a
// band at the rim, strongest at the very edge, magnifies the middle a little, lays a specular light along the rim from
// the top left, splits the colours a little at the rim and keeps the middle sharp (no blur, §63). This module only says which of Clips Funded's surfaces bend, in
// which order, and keeps the names its screens, tests and style sheets use (.is-liquid, --st-lens-url).
//
// What bends: every surface that draws a blur today. The cards and heroes (.st-glass, .st-lens) bend in every look, as
// their rim did before; the rest (the plates, the notes, the panels a screen writes out with --st-filter-*, a glass
// control over a picture) only where their own backdrop-filter blurs (computed style), so a surface that draws no
// filter over the colours stays without one. Glass inside glass keeps no filter of its own (its parent's has already
// bent what is behind both), except a bar or a sheet, which keep theirs, as glass.css has it.
//
// The filter only bends and lights: each surface keeps its own tint (its measured veil and light) as its background, so
// every contrast look.ts and test/storiesLight.test.ts work out holds as it is (the old rim laid the veil inside the
// filter, middleVeil; that is gone). After the lens, the surface's own dim and saturation (glass.css): the lens's output
// is never lighter than white, so dimmed it is never lighter than the dimmed white every veil is measured over.
//
// Budget (the Windows app's WebView2): LENS_BUDGET surfaces and LENS_MAX_AREA window areas of glass per screen, the
// bars and floating layers first (always on screen), the rest in document order (never by scroll: a surface's filter
// does not change while the owner scrolls); surfaces of one size share one filter; never animated. WebKit ignores url()
// in backdrop-filter, so useStoriesBackground starts this only for data-glass="liquid" (Chromium, a capable device, no
// reduced transparency) and never over the window's own glass; everywhere else a surface keeps its CSS glass (the light
// tint and the lit bevel, no blur: glass-tokens.css).

import { readPageBackdrop } from "../../lib/glassMirror.ts";
import { INK_MIN_L, INK_TOKENS } from "../look.ts";
import { useEffect, useState } from "react";
import {
  knownGpu,
  sharedOverlayInk,
  watchMirrorGlass,
  whenGpuKnown,
  type InkPair,
  type InkPalette,
} from "../../lib/mirrorGlass.ts";
import { hexToRgb, type Rgb } from "../../lib/background.ts";
import { SWITCH_WORDS } from "../../app/useLiquidGlass.ts";

/** Whether the lens can run here (lib/mirrorGlass.ts): false until known, then the answer (the page never waits). */
export function useGpuKnown(): boolean {
  const [gpu, setGpu] = useState(() => knownGpu() ?? false);
  useEffect(() => whenGpuKnown(setGpu), []);
  return gpu;
}
import {
  LIQUID_BUDGET,
  LIQUID_MAX_AREA,
  watchLiquidGlass,
  type LensShape,
} from "../../lib/liquidGlass.ts";

export {
  LENS_FOLD,
  lensFilterMarkup,
  lensMapUrl,
  lensPixel,
  lensPixels,
  lensScale,
  pickLiquid,
  tokenShape,
  type LensShape,
} from "../../lib/liquidGlass.ts";

/** At most this many surfaces bend on one screen (Clip Factory's budget: one look, one cost); the rest keep CSS glass. */
export const LENS_BUDGET = LIQUID_BUDGET;
/** ... and together they cover at most this many window areas. */
export const LENS_MAX_AREA = LIQUID_MAX_AREA;

/** The class on a surface that bends, and the custom property with its filter's url() (glass.css reads both). */
export const LIQUID = "is-liquid";
export const LENS_URL = "--st-lens-url";

/** Glass that bends in every look (the cards, the heroes, the rail, the bars and sheets): it always had a rim or a blur. */
export const LENS_ALWAYS = ".st-glass:not(.st-glass--control), .st-lens";
/** Surfaces with a backdrop-filter of their own that bend only where it blurs (a picture's plates, a note, a control). */
export const LENS_WHERE_BLUR = [
  ".st-glass--control",
  ".st-plate",
  ".st-drop",
  ".st-s-sheet",
  ".st-s-sheet .dropdown__list",
  ".st-s-design",
  ".st-s-redesign",
  ".st-s-actionbar--pin",
  ".st-s-sources",
  ".st-s-portrait",
  ".st-s-panel",
  ".st-s-drafts",
  ".st-s-notice",
  ".st-s-empty",
  ".st-note--coral",
  ".st-note--sun",
  ".st-note--sky",
  ".st-note--mint",
  ".st-sure",
  ".st-intended",
  ".st-stg-empty",
  ".st-stg-loading",
  ".st-stg-failed",
  ".st-ref-actions--more > .st-chat-btn",
].join(", ");
export const LENS_SURFACES = `${LENS_ALWAYS}, ${LENS_WHERE_BLUR}`;
/** Always on screen, so first in the budget: the rail, the bars, the phone's top bar, the sheets, menus and toasts. */
export const LENS_FIRST =
  ".st-rail, .st-glass--bar, .st-glass--float, .st-top, .st-s-sheet, .st-s-sheet .dropdown__list, .st-s-actionbar--pin, .st-drop";
/** Bars and sheets keep their own filter inside glass (glass.css); every other glass inside glass has none. */
const KEEPS_OWN = ".st-glass--bar, .st-glass--float";

/** Leaves out what draws no blur of its own today: glass inside glass, the shell's switch (Clip Factory's watcher). */
export function lensSkip(el: HTMLElement): boolean {
  if (el.closest(".ws-switch-host, .ws-switch, .ws-menu")) return true;
  if (el.matches(LENS_ALWAYS)) {
    if (el.matches(KEEPS_OWN)) return false;
    const parent = el.parentElement?.closest<HTMLElement>(
      ".st-glass, .st-plate",
    );
    if (!parent) return false;
    // A plate is a parent only where it has a filter of its own (a picture or the desktop): over the colours it is the page.
    return (
      parent.classList.contains("st-glass") ||
      !!parent.closest(
        '.stories-app:is([data-look="window"], [data-look="picture"])',
      )
    );
  }
  if (el.classList.contains(LIQUID) || el.classList.contains("lg-mirrored"))
    return false;
  const cs = getComputedStyle(el);
  const f = cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter");
  // (glass draws a backdrop-filter of its own, never a blur any more, §63: its saturation and dimming)
  return !f || f === "none";
}

/** What keeps its glass without a canvas in WebKit (§63 G5): small controls, and glass that lies over the page (the
 * bars it scrolls under, the floating layers, the sheets and their lists, the pinned action bar, the drop layer): the
 * canvas holds the stage only, so over the page it would hide what lies under it. */
export const MIRROR_SKIP =
  ".st-glass--control, .st-ref-actions--more > .st-chat-btn, .st-glass--bar, .st-glass--float, .st-top, .st-s-sheet, .st-s-sheet .dropdown__list, .st-s-actionbar--pin, .st-drop";

/** Words with a fill of their own keep their colour under adaptive ink: the main button, the done mark, the sliding
 * highlight and anything selected, on or pressed (a fill of 0.9 or more, or dark words, are found by themselves). */
export const INK_SOLID =
  '.st-btn--main, .st-social-row__done, .st-rail__item.is-active, .st-more__item.is-active, .st-tabbar__item.is-active, .is-active, .is-on, .is-selected, [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"], [aria-current="page"], .glide';

/**
 * Clips Funded's adaptive ink (§63 G13): each text token (look.ts INK_TOKENS) and the dark twin its style sheets
 * declare under [data-ink="dark"], read from the page once, when the first pane is inked (the sheets are loaded by
 * then). A token the sheets give no twin is left out, so its words keep their block cream: the engine never chooses an
 * ink the page would not show.
 */
/** A colour as a custom property holds it (#rgb, #rrggbb or rgb()); null for anything else. */
export function colourOf(v: string): Rgb | null {
  const t = v.trim();
  if (/^#([\da-f]{3}|[\da-f]{6})$/i.test(t)) return hexToRgb(t.length === 4 ? `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}` : t);
  const m = t.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** The registered colours each block's text tokens follow (st-ink.css), so a flip of ink eases; registered once. */
export const INK_LAYERS: Readonly<Record<string, string>> = {
  "--st-dk-strong": "#fffaf2",
  "--st-dk-text": "#fff6ea",
  "--st-dk-soft": "#f2e5d4",
  "--st-dk-muted": "#dccab4",
  "--st-dk-amber": "#ffd9a8",
  "--st-dk-coral": "#ffd6cc",
  "--st-dk-mint": "#c9f2dc",
  "--st-dk-sky": "#d3ecf5",
};
let registered = false;
export function registerInkLayers(): void {
  if (registered || typeof CSS === "undefined" || !("registerProperty" in CSS)) return;
  registered = true;
  for (const [name, initialValue] of Object.entries(INK_LAYERS))
    try {
      CSS.registerProperty({ name, syntax: "<color>", inherits: true, initialValue });
    } catch {
      // (already registered: a second watcher, or a hot reload)
    }
}

export function storiesInk(root: HTMLElement): InkPalette {
  registerInkLayers();
  let pairs: InkPair[] | null = null;
  return {
    get pairs() {
      if (pairs) return pairs;
      const probe = document.createElement("div");
      probe.className = "lg-mirrored";
      probe.setAttribute("aria-hidden", "true");
      probe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
      const dark = document.createElement("div");
      dark.dataset.ink = "dark";
      const light = document.createElement("div");
      light.dataset.ink = "light";
      probe.append(dark, light);
      root.append(probe);
      const out: InkPair[] = [];
      const dcs = getComputedStyle(dark);
      const lcs = getComputedStyle(light);
      for (const token of Object.keys(INK_TOKENS)) {
        const l = colourOf(lcs.getPropertyValue(token)) ?? colourOf(getComputedStyle(root).getPropertyValue(token));
        const d = colourOf(dcs.getPropertyValue(token));
        if (l && d && Math.abs(l[0] - d[0]) + Math.abs(l[1] - d[1]) + Math.abs(l[2] - d[2]) > 60) out.push({ token, light: l, dark: d });
      }
      probe.remove();
      return (pairs = out);
    },
    solid: INK_SOLID,
  };
}

export interface LensOptions {
  /** the surfaces on the stage bend a copy of it inside them (lib/mirrorGlass.ts); by default wherever WebGL runs */
  mirror?: boolean;
  /** Chromium: the rest bend what is behind them (backdrop-filter); without `mirror`, every surface does */
  bend?: boolean;
  budget?: number;
  maxArea?: number;
  makeMap?: (shape: LensShape) => string | null;
  ready?: (url: string) => Promise<void>;
}

/**
 * Watches `root` (.stories-app) and gives the first surfaces within the budget a lens of their own size (.is-liquid and
 * --st-lens-url; the rim, depth, magnifier, fringe and light from their --lg-* tokens, glass-tokens.css). Returns the way
 * to stop, which takes everything away again (the filters, the classes, the custom property and the defs).
 */
export function watchLenses(
  root: HTMLElement,
  {
    mirror = knownGpu() ?? false,
    bend = true,
    budget,
    maxArea,
    makeMap,
    ready,
  }: LensOptions = {},
): () => void {
  const stops: (() => void)[] = [];
  if (mirror) {
    // Where WebGL runs: the surfaces on the stage bend a copy of it on the GPU, each under one even neutral smoke just
    // strong enough for its palest words (lib/mirrorGlass.ts, lib/glassSmoke.ts, §63); a phone keeps a few fewer.
    const coarse =
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches;
    stops.push(
      watchMirrorGlass(root, {
        selector: LENS_SURFACES,
        first: LENS_FIRST,
        skip: lensSkip,
        mirrorSkip: (el) => el.matches(MIRROR_SKIP),
        layers: () => readPageBackdrop(document, "own"),
        onClass: LIQUID,
        budget: budget ?? (coarse ? 16 : LENS_BUDGET),
        maxArea: maxArea ?? (coarse ? 4 : 8),
        inkL: INK_MIN_L,
        ink: storiesInk(root),
        // (the shell's switch and Live chip sit in the rail's foot: they take the rail's ink, dark where it goes light)
        overlay: { pane: ".st-rail", words: SWITCH_WORDS, ink: sharedOverlayInk("stories") },
      }),
    );
  }
  // Chromium (`bend`): the rest (the bars, sheets and controls over the page) bend the page itself.
  if (bend)
    stops.push(
      watchLiquidGlass(root, {
        selector: LENS_SURFACES,
        first: LENS_FIRST,
        skip: mirror
          ? (el) => lensSkip(el) || el.classList.contains("lg-mirrored")
          : lensSkip,
        onClass: LIQUID,
        urlProp: LENS_URL,
        budget: budget ?? LENS_BUDGET,
        maxArea: maxArea ?? LENS_MAX_AREA,
        passes: mirror ? 3 : 1,
        zoom: mirror,
        makeMap,
        ready,
      }),
    );
  return () => stops.forEach((s) => s());
}
