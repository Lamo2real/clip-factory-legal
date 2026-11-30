// Real liquid glass for every pane on the backdrop, in every browser where WebGL runs (Safari, the iPhone, the Mac
// app's WKWebView, Firefox and Chromium): owner, 2026-11-29,
// "exchange every single spot where we use css blur to real glass like in the right side of the image"; CONTRACTS §63,
// ADR-122. WebKit cannot bend what is behind a surface, so each pane on the backdrop carries a canvas with the page's
// own backdrop in it, bent by the GPU (lib/lensGL.ts) with the same lens and tokens as Chromium's backdrop-filter lens
// (lib/liquidGlass.ts), lying exactly where the backdrop is on screen; Chromium draws its panes the same way, so the
// glass is one look everywhere, and keeps its own lens for the glass over the page.
//
//   .lg-mirror           inside the surface (its last child, so no :first-child or :nth-child rule of the page moves;
//                        a page rule for a surface's children never moves it either: .lg-mirrored > .lg-mirror), under
//                        its words (z-index -1 in the surface's own stacking context, which .lg-mirrored gives it),
//                        clipped to its rounded box. Above the canvas it lays one even, neutral smoke over the whole
//                        pane (::after, rgb(--smoke-rgb) at --lg-smoke: no plates, no masks, no shapes round the
//                        words; owner, 2026-11-30) and the pane's inner light (::before, from each app's CSS). The
//                        smoke's strength is worked out per pane from the backdrop the lens shows there
//                        (lib/glassSmoke.ts): just enough that the palest word keeps AA, light over a dark photo,
//                        darker over a white picture. The pane's dimming is folded into it (the lens draws bright=1).
//   .lg-mirror__canvas   the bent backdrop, at up to 2 canvas px per CSS px (lower on a device that falls behind). It is
//                        fixed to the window, the pane only its clip, and reaches OVERSCAN px past the pane (§63 G12).
//
// Following the page: a surface is drawn again only when it moved, changed size or the backdrop changed. A scroll
// event comes just before its frame is drawn, so a card that scrolls is drawn where it is in that very frame (and in a
// frame the browser scrolls ahead of the page, on its own thread, the pane slides over its still canvas: the picture
// stays with the backdrop, never with the card); a sheet
// sliding in is followed frame by frame until its transition ends; a fixed bar is never drawn again. The living
// backdrop's slow drift is caught up every few seconds while nothing moves.
//
// The desktop behind the window (See-through in the app) is not part of the page: nothing to copy, no lens (§60 L10).
// No canvas, no WebGL, a lost context: every surface keeps its CSS glass (tint, lit bevel, no blur).

import { readPageBackdrop, layersKey, type MirrorLayer } from "./glassMirror.ts";
import { rasterBackdrop } from "./backdropRaster.ts";
import { hexToRgb, luminance, TEXT_COLOURS, type Rgb } from "./background.ts";
import { chooseRamp, darkLayers, INK_DWELL, INK_MS, LAYER_SLACK, layersOf, lumGrid, newInkMemo, paneProbe, probeInk, probeSmoke, rgbOf, SMOKE_CAP, SMOKE_EVERY, SMOKE_FLOOR, SMOKE_HYST, SMOKE_LIFT, SMOKE_LIGHTER_MS, SMOKE_RGB, rampHolds, RAMP_STOPS, type Ink, type InkMemo, type InkNeed, type InkSpan, type LumGrid, type SmokeLook, type SmokeProbe, type WordRect } from "./glassSmoke.ts";
import { LensGL, tailOf } from "./lensGL.ts";
import { LIQUID_BUDGET, LIQUID_MAX_AREA, pickLiquid, tokenShape, type LensLook, type LensShape } from "./liquidGlass.ts";

export interface MirrorWatchOptions {
  selector: string;
  /** the class put on a surface that bends (its CSS hooks: the tail, --lg-mirror-tail) */
  onClass?: string;
  first?: string;
  skip?: (el: HTMLElement) => boolean;
  /** surfaces that keep the CSS glass here (small controls: React rewrites their words in place) */
  mirrorSkip?: (el: HTMLElement) => boolean;
  shapeOf?: (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => (Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel"> & LensLook) | null;
  budget?: number;
  maxArea?: number;
  /** what the page's backdrop paints now (lib/glassMirror.ts; undefined: not on screen now, keep the copy) */
  layers?: () => MirrorLayer[] | null | undefined;
  /** the GPU renderer (tests pass their own) */
  renderer?: () => LensGL | null;
  /** the luminance of the palest word colour on this app's glass (the smoke keeps it at AA); default Clip Factory's bone */
  inkL?: number;
  /** adaptive ink (§63 G13): the app's text colours and their dark twins; without it every word stays cream */
  ink?: InkPalette;
  /**
   * Words of another glass that lie over a pane (the shell's switch and Live chip over the sidebar): they take an ink
   * too, as one more block of the pane (`ink("dark")` over a bright part, `ink(null)` for their own white), so they
   * never need a plate of their own (§45.38: the switch has no colour of its own).
   */
  overlay?: { pane: string; words: string; ink: (ink: Ink | null) => void };
  /** at the end of each pass, whether every copy it wants is drawn (true) or not yet (false); false at once when the page
   * itself changes (lib/lensReady.ts) */
  onSettled?: (settled: boolean) => void;
}

/** One text colour token and its dark twin (glass.css [data-ink="dark"] sets the twin on a block). */
export interface InkPair {
  token: string;
  light: Rgb;
  dark: Rgb;
}
/** An app's adaptive ink: its text tokens' pairs, and what carries a fill of its own (its words are never re-inked). */
export interface InkPalette {
  pairs: InkPair[];
  /** words inside these keep their own colour on their own fill: a CTA, a selected pill, a badge */
  solid?: string;
}
/** Pairs from two token maps of the same keys (light, dark). */
export function inkPairs(light: Record<string, string>, dark: Record<string, string>): InkPair[] {
  return Object.keys(light).filter((t) => dark[t]).map((token) => ({ token, light: hexToRgb(light[token]!), dark: hexToRgb(dark[token]!) }));
}

/** A block of words in a pane: the element that takes the ink (data-ink), and where its words and icons lie. */
export interface InkBlock {
  el: HTMLElement;
  rects: WordRect[];
  /** the lightest of its words' dark twins (dark ink keeps AA for it) */
  darkL: number;
  /** it must stay cream: a word colour with no dark twin, or words on a well of their own */
  fixed: boolean;
  /** the darkening fills between its words and the pane (bottom first), at their strongest: dark ink is solved over
   * them */
  layers: { rgb: Rgb; a: number }[];
  /** the same at their weakest, for the word with the least under it: cream is solved over them */
  under: { rgb: Rgb; a: number }[];
  /** the block's own colour (--ink-tone): its token (`var(--vermilion-ink)`, so its words take that token's twin), or
   * the colour itself where it has no twin (it then stays cream) */
  tone: string;
  /** the wells round it that hold other blocks too (a raised panel, a form): each goes light only while every block in
   * it is dark, so dark ink is solved without their fills, and again with them (`groupLayers`) while one stays cream */
  groups: HTMLElement[];
  groupLayers: { rgb: Rgb; a: number }[];
}

/** A fill this solid carries its words by itself (they are left out). */
export const INK_SOLID_A = 0.9;
/**
 * A box round words with a dark see-through fill at least this strong is a well (a pill, a segmented track, a link
 * field, a Skip button, a row): its words are a block of their own, and when they go dark the well's fill goes light
 * with them (glass.css [data-well][data-ink="dark"]), so a well never keeps its words cream over a bright sky. Its own
 * dark fill counts for cream only; dark ink is solved without it (its light fill only helps dark words).
 */
export const INK_WELL_A = 0.12;
/** The luminance of a field's hint words under dark ink (glass.css [data-ink="dark"] --placeholder #555555). */
export const INK_HINT_L = luminance([85, 85, 85]);
/** A well's own dark fill, as it is when its words are cream (under dark ink the page shows its light fill). */
const wellFills = new WeakMap<Element, { a: number; dark: { rgb: Rgb; a: number }[]; cream: { rgb: Rgb; a: number }[] }>();

const rgbIn = (v: string): Rgb | null => {
  const m = v.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const alphaIn = (v: string): number => {
  const m = v.match(/rgba?\(\s*[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)/);
  if (!m) return v === "transparent" || v === "" ? 0 : 1;
  return m[1] === undefined ? 1 : Number(m[1]) / (m[2] ? 100 : 1);
};

/** The pair whose light, dark or any colour between (an ink crossfading) is `c`; null: none of them. */
export function pairOf(c: Rgb, pairs: readonly InkPair[]): InkPair | null {
  let best: InkPair | null = null;
  let bestD = 6;
  for (const p of pairs) {
    const d: Rgb = [p.dark[0] - p.light[0], p.dark[1] - p.light[1], p.dark[2] - p.light[2]];
    const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
    const t = Math.max(0, Math.min(1, ((c[0] - p.light[0]) * d[0] + (c[1] - p.light[1]) * d[1] + (c[2] - p.light[2]) * d[2]) / len2));
    const dist = Math.hypot(c[0] - (p.light[0] + t * d[0]), c[1] - (p.light[1] + t * d[1]), c[2] - (p.light[2] + t * d[2]));
    if (dist < bestD) {
      bestD = dist;
      best = p;
    }
  }
  return best;
}

/**
 * The blocks of words in a pane (§63 G13): each line of text and each icon goes to the nearest box round it that is
 * not inline (a heading, a paragraph, a row, a pill), the pane itself at most. Words on a solid fill of their own (a
 * fill of INK_SOLID_A or more, or words already dark: on a bone pill, a CTA) are left out: their fill carries them.
 * Words of a colour with no dark twin, on a well, or inside `palette.solid` (a button, a badge) keep their block
 * cream, and count for the smoke as before. Read when the page changes, never per frame.
 */
export function inkBlocks(pane: HTMLElement, palette: InkPalette): InkBlock[] {
  const at = pane.getBoundingClientRect();
  const doc = pane.ownerDocument;
  const blocks = new Map<HTMLElement, InkBlock & { seen: boolean }>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const cs = (el: Element) => {
    let c = styles.get(el);
    if (!c) styles.set(el, (c = getComputedStyle(el)));
    return c;
  };
  /** a light layer under cream words; `from`..`till` (viewport px), where known, is the band a light from above lays
   * over: its strength fades to nothing at `till` (resolved per word, `reach`) */
  type Under = { rgb: Rgb; a: number; from?: number; till?: number };
  type Fill = { a: number; dark: { rgb: Rgb; a: number }[]; cream: Under[] };
  const fills = new Map<Element, Fill>();
  const fillOf = (el: Element): Fill => {
    let f = fills.get(el);
    if (!f) {
      const c = cs(el);
      const bg = rgbIn(c.backgroundColor);
      const bgA = alphaIn(c.backgroundColor);
      const base = bg && bgA > 0 ? [{ rgb: bg, a: bgA }] : [];
      const strong = layersOf(c.backgroundImage);
      const weak = layersOf(c.backgroundImage, true);
      // (cream is solved over each dark layer at its weakest, and each light one, a sheen brightest at its top above the
      // words, half way between its weakest and its strongest)
      // A light from above whose CSS says how far down it reaches (a raised card's top sheen) is paid per word at its
      // strength there instead (reach): a word below it has none of it under.
      const top = strong.some((l) => l.y1 !== undefined) ? el.getBoundingClientRect().top + ((el as HTMLElement).clientTop || 0) : 0;
      // (a fade to clear has no weakest stop: the two lists line up only when every layer has one)
      const paired = weak.length === strong.length;
      const cream: Under[] = strong.map((l, i) => (l.y1 !== undefined && luminance(l.rgb) >= 0.2 ? { rgb: l.rgb, a: l.a, from: top, till: top + l.y1 } : !paired ? { rgb: l.rgb, a: l.a } : luminance(l.rgb) < 0.2 ? weak[i]! : { rgb: l.rgb, a: (l.a + weak[i]!.a) / 2 }));
      const layers = [...base, ...strong];
      f = { a: Math.max(0, ...layers.map((l) => l.a)), dark: darkLayers(layers), cream: [...base, ...cream] };
      fills.set(el, f);
    }
    return f;
  };
  // (a well: its fill as it is with cream words, remembered while its words are dark and the page shows its light fill)
  const wellOf = (el: Element, f: Fill): Fill | null => {
    if (el instanceof HTMLElement && el.dataset.well !== undefined && el.dataset.ink === "dark") return wellFills.get(el) ?? null;
    if (Math.max(0, ...f.dark.map((l) => l.a)) < INK_WELL_A) {
      if (el instanceof HTMLElement && el.dataset.well !== undefined) delete el.dataset.well;
      return null;
    }
    wellFills.set(el, f);
    return f;
  };
  const blockOf = (p: Element): HTMLElement => {
    for (let a: Element | null = p; a && a !== pane; a = a.parentElement) {
      const d = cs(a).display;
      if (!d.startsWith("inline") && d !== "contents" && a instanceof HTMLElement) return a;
    }
    return pane;
  };
  const sum = (ls: readonly { a: number }[]) => ls.reduce((t, l) => t + l.a, 0);
  // (what a clipping box round the words lets show: a scrolled-away row, a screen-reader-only line show nothing)
  const clips = new Map<Element, { l: number; t: number; r: number; b: number }>();
  const clipOf = (a: Element) => {
    let c = clips.get(a);
    if (!c) {
      const r = a.getBoundingClientRect();
      const he = a as HTMLElement;
      c = { l: r.left + (he.clientLeft || 0), t: r.top + (he.clientTop || 0), r: r.left + (he.clientLeft || 0) + (he.clientWidth || r.width), b: r.top + (he.clientTop || 0) + (he.clientHeight || r.height) };
      clips.set(a, c);
    }
    return c;
  };
  const add = (p: Element, rects: DOMRect[] | DOMRectList, hintL = 0) => {
    if (p.closest(".lg-mirror")) return;
    // (words nobody can see, faded out or hidden: a drag hint at opacity 0, set no ink and no smoke; shown again, the
    // class or style change that shows them reads the page again)
    if (p.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return;
    // (another pane's words inside this one are that pane's)
    const own = p.closest(".lg-mirrored");
    if (own && own !== pane && pane.contains(own)) return;
    // A region with a fill of its own (palette.solid: a CTA, a selected pill, a badge): its words are one block that
    // stays cream (data-ink="light" there puts the cream back under a dark block), solved over its own fill.
    let region: HTMLElement | null = null;
    if (palette.solid) {
      const s = p.closest(palette.solid);
      if (s && s !== pane && pane.contains(s) && s instanceof HTMLElement) region = s;
    }
    const dark: { rgb: Rgb; a: number }[] = [];
    const weak: Under[] = [];
    let well: HTMLElement | null = null;
    const groups: HTMLElement[] = [];
    const groupDark: { rgb: Rgb; a: number }[] = [];
    // (a box that is not inline between the words and a well: the well holds more than these words, a group)
    let between = false;
    let box = { l: at.left, t: at.top, r: at.right, b: at.bottom };
    for (let a: Element | null = p; a && a !== pane; a = a.parentElement) {
      const ac = cs(a);
      if (ac.overflowX !== "visible" || ac.overflowY !== "visible") {
        const c = clipOf(a);
        box = { l: Math.max(box.l, c.l), t: Math.max(box.t, c.t), r: Math.min(box.r, c.r), b: Math.min(box.b, c.b) };
      }
      const f = fillOf(a);
      // (a solid fill carries its words by itself)
      if (f.a >= INK_SOLID_A) return;
      // (the nearest well round the words: its words are its block, and its own fill counts for cream only; a well
      // further out, or one with a box between, is a group: dark ink is solved without it while it goes light)
      const wf = !region && a instanceof HTMLElement ? wellOf(a, f) : null;
      if (wf) {
        if (!well && !between) well = a as HTMLElement;
        else {
          groups.push(a as HTMLElement);
          groupDark.unshift(...wf.dark);
        }
        weak.unshift(...wf.cream);
        continue;
      }
      if (!well && !cs(a).display.startsWith("inline") && cs(a).display !== "contents") between = true;
      dark.unshift(...f.dark);
      weak.unshift(...f.cream);
    }
    // (a light from above at its strength at these words' top, gone below its reach: LAYER_SLACK px to spare)
    let wordTop = Infinity;
    for (const r of Array.from(rects)) wordTop = Math.min(wordTop, r.top);
    const under: { rgb: Rgb; a: number }[] = [];
    for (const l of weak) {
      if (l.till === undefined || l.from === undefined) {
        under.push({ rgb: l.rgb, a: l.a });
        continue;
      }
      const d = Math.max(0, wordTop - l.from - LAYER_SLACK);
      const a = l.a * (1 - d / Math.max(1, l.till - l.from));
      if (a > 0) under.push({ rgb: l.rgb, a });
    }
    for (const w of well ? [well, ...groups] : groups) if (w.dataset.well === undefined) w.dataset.well = "";
    const c = rgbIn(cs(p).color);
    // (dark words that are no dark ink of ours: words on a light fill of their own, the selected pill's)
    if (c && luminance(c) < 0.25 && (region || !p.closest('[data-ink="dark"]'))) return;
    const pair = c ? pairOf(c, palette.pairs) : null;
    // (an icon in a meaning colour, a tick's green or a warning's red, is a mark, not words: it keeps its colour and
    // says nothing about the block's ink)
    if (!pair && p instanceof SVGElement && !region) return;
    const el = region ?? well ?? blockOf(p);
    let b = blocks.get(el);
    if (!b) {
      const bc = cs(el).color;
      const bp = rgbIn(bc);
      const tp = bp ? pairOf(bp, palette.pairs) : null;
      b = { el, rects: [], darkL: 0, fixed: !!region, layers: [], under: [], tone: tp ? `var(${tp.token})` : bc, groups: [], groupLayers: [], seen: false };
      blocks.set(el, b);
    }
    const had = b.rects.length;
    for (const r of Array.from(rects)) {
      const l = Math.max(r.left, box.l);
      const t = Math.max(r.top, box.t);
      const w = Math.min(r.right, box.r) - l;
      const h = Math.min(r.bottom, box.b) - t;
      if (w >= 2 && h >= 2) b.rects.push({ x: l - at.left, y: t - at.top, w, h });
    }
    // (words that show nothing here say nothing about the block's ink)
    if (b.rects.length === had) return;
    if (pair) b.darkL = Math.max(b.darkL, luminance(pair.dark), hintL);
    // (a colour with no dark twin, or a block whose own colour has none: cream)
    if (!pair || !b.tone.startsWith("var(")) b.fixed = true;
    if (sum(dark) > sum(b.layers)) b.layers = dark;
    for (const g of groups) if (!b.groups.includes(g)) b.groups.push(g);
    if (sum(groupDark) > sum(b.groupLayers)) b.groupLayers = groupDark;
    if (!b.seen || sum(under) < sum(b.under)) b.under = under;
    b.seen = true;
  };
  const walk = doc.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let n = 0;
  for (let t = walk.nextNode(); t && n < 400; t = walk.nextNode()) {
    if (!t.nodeValue?.trim() || !t.parentElement) continue;
    range.selectNodeContents(t);
    const rs = range.getClientRects();
    n += rs.length;
    add(t.parentElement, rs);
  }
  for (const svg of Array.from(pane.querySelectorAll("svg"))) if (!svg.parentElement?.closest("svg")) add(svg, [svg.getBoundingClientRect()]);
  // (a field's typed words and its hint: the hint's dark twin, the palest of them, is what dark ink must hold for)
  for (const f of Array.from(pane.querySelectorAll<HTMLElement>("input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=file], [type=color]), textarea")))
    if (f.offsetWidth && f.offsetHeight) add(f, [f.getBoundingClientRect()], INK_HINT_L);
  // (a block with nothing that shows takes no ink and sets no smoke)
  return [...blocks.values()].filter((b) => b.rects.length).map(({ seen: _, ...b }) => b);
}

/**
 * Calls `back` whenever the page is shown again (back from another tab or app, or from the back-forward cache): WebKit
 * may drop a bitmaprenderer canvas's picture while its layer is away, so the panes are drawn again then. Events only:
 * no per-frame cost. Returns the way to stop.
 */
export function whenBack(back: () => void): () => void {
  const on = () => {
    if (document.visibilityState === "visible") back();
  };
  document.addEventListener("visibilitychange", on);
  addEventListener("pageshow", on);
  return () => {
    document.removeEventListener("visibilitychange", on);
    removeEventListener("pageshow", on);
  };
}

/** Whether a batch of page changes shows or hides a part (`hidden`): WebKit rebuilds the layers under it, and a canvas
 * there loses its picture until it is drawn again. */
export function rebuildsLayers(records: readonly Pick<MutationRecord, "type" | "attributeName">[]): boolean {
  return records.some((r) => r.type === "attributes" && r.attributeName === "hidden");
}

/**
 * The shell's switch and Live chip take dark words (html[data-ws-ink="dark"], glide.css) while a pane under them
 * chooses dark ink for them (MirrorWatchOptions.overlay): one owner per watcher, so two apps' watchers never undo each
 * other.
 */
const darkOwners = new Set<string>();
export function sharedOverlayInk(owner: string, attr = "data-ws-ink"): (ink: Ink | null) => void {
  return (ink) => {
    if (ink === "dark") darkOwners.add(owner);
    else darkOwners.delete(owner);
    const want = darkOwners.size > 0 ? "dark" : null;
    const root = document.documentElement;
    if (root.getAttribute(attr) !== want) {
      if (want) root.setAttribute(attr, want);
      else root.removeAttribute(attr);
    }
  };
}
/** The switch's and the Live chip's dark words (glide.css html[data-ws-ink="dark"], --on-bone) and their glass's own
 * dimming (brightness(0.9), a black 0.1 for dark words: the safe side). */
export const OVERLAY_DARK_L = luminance([28, 28, 28]);
const OVERLAY_DIM = [{ rgb: [0, 0, 0] as Rgb, a: 0.1 }];

/** The palest word colour on Clip Factory's glass (bone, 0.806): what its panes' smoke keeps at AA. */
export const CLIP_INK_L = Math.min(...TEXT_COLOURS.map(luminance));

let gpu: boolean | null = null;
/** WebGL runs here (probed once, the probe's context given back at once): the lens can bend a copy of the backdrop. */
export function gpuGlass(): boolean {
  if (gpu === null) {
    const probe = typeof document === "undefined" ? null : LensGL.make();
    gpu = !!probe;
    probe?.dispose();
    // (said on the page, for its tests: "gpu" where the lens runs, "none" where the glass keeps its own)
    if (typeof document !== "undefined") document.documentElement.dataset.lens = gpu ? "gpu" : "none";
  }
  return gpu;
}

const GPU_KEY = "cf.lens.gpu";
/** What this browser is known to have, without probing: from this page, or from an earlier visit; null: not known yet. */
export function knownGpu(): boolean | null {
  if (gpu !== null) return gpu;
  try {
    const v = localStorage.getItem(GPU_KEY);
    if (v === "1" || v === "0") {
      gpu = v === "1";
      document.documentElement.dataset.lens = gpu ? "gpu" : "none";
      return gpu;
    }
  } catch {
    /* no storage: probed when the page is idle */
  }
  return null;
}

/**
 * Calls `known` with whether the lens can run here: at once when it is known, otherwise when the page is first idle
 * (making a WebGL context can take a moment on a machine without a GPU; the page never waits for it while it opens).
 * The answer is kept for the next visit. Returns the way to stop waiting.
 */
export function whenGpuKnown(known: (gpu: boolean) => void): () => void {
  const k = knownGpu();
  if (k !== null) {
    known(k);
    return () => undefined;
  }
  let done = false;
  const settle = (g: boolean) => {
    if (done) return;
    done = true;
    try {
      localStorage.setItem(GPU_KEY, g ? "1" : "0");
    } catch {
      /* kept for this page only */
    }
    known(g);
  };
  const run = () => {
    if (done) return;
    // Chromium bends with its own lens anyway: there the copy (clear glass) and the fringe only add, so it asks no GPU
    // at all (on a machine without one, waking the GPU process makes every frame late) and takes a capable device as
    // having one: more than 4 cores and 4 GB, no Save-Data (as Clips Funded's own Glass tier).
    if (document.documentElement.classList.contains("refract")) {
      const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
      const capable = !((nav.deviceMemory !== undefined && nav.deviceMemory <= 4) || (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency <= 4) || nav.connection?.saveData === true);
      gpu = capable;
      document.documentElement.dataset.lens = capable ? "gpu" : "none";
      return settle(capable);
    }
    // First the GPU itself, without a WebGL context (asking for one costs a machine without a GPU a long moment on
    // its main thread): WebGPU names a real adapter, or a fallback (the CPU), or none. Only on a real one is WebGL
    // made and timed (gpuGlass); where WebGPU is missing, WebGL is asked once, when the page is idle.
    const webgpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu;
    if (webgpu) {
      webgpu
        .requestAdapter()
        .then((a) => {
          if (done) return;
          const real = !!a && !a.isFallbackAdapter && !a.info?.isFallbackAdapter;
          if (!real) {
            gpu = false;
            document.documentElement.dataset.lens = "none";
            return settle(false);
          }
          settle(gpuGlass());
        })
        .catch(() => settle(false));
      return;
    }
    // No WebGPU (Safari before 26, a test runner's WebKit): no WebGL is made to find out (on a machine without a GPU
    // that alone can hold the page for seconds); the glass keeps its tint and bevel.
    gpu = false;
    document.documentElement.dataset.lens = "none";
    settle(false);
  };
  const idle = typeof window.requestIdleCallback === "function";
  const id = idle ? window.requestIdleCallback(run, { timeout: 3000 }) : window.setTimeout(run, 1200);
  return () => {
    done = true;
    if (idle) window.cancelIdleCallback(id);
    else window.clearTimeout(id);
  };
}

/** The smoke's ramp (§63 G13): what each stop adds over the even part. Plain custom properties (no @property: a
 * registered inherited property is worked out for every element on the page at every restyle, and the slide between
 * the apps restyles them all); the even part still eases, the ramp's small steps are laid at once. */
const RAMP_CSS = Array.from({ length: RAMP_STOPS }, (_, j) => `rgb(var(--smoke-rgb,12 12 12)/var(--lg-r${j},0)) ${((j * 100) / (RAMP_STOPS - 1)).toFixed(0)}%`).join(",");
/** The mirror's own rules (one copy on the page, shared by both apps). */
export const MIRROR_CSS = `
.lg-mirrored{isolation:isolate;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.lg-mirror{position:absolute;inset:0;z-index:-2147483647;display:block;border-radius:inherit;overflow:hidden;pointer-events:none;background:none;box-shadow:inherit;clip-path:border-box}
.lg-mirrored>.lg-mirror{position:absolute!important;inset:0!important;z-index:-2147483647!important;display:block!important;margin:0!important;padding:0!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;opacity:1!important;transform:none!important;animation:none!important;transition:none!important;grid-area:auto!important;flex:none!important}
.lg-mirror::before{content:"";position:absolute;inset:0;z-index:2;border-radius:inherit;box-shadow:inherit}
.lg-mirror::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit}
.lg-mirrored>.lg-mirror::after{background:linear-gradient(180deg,${RAMP_CSS}),rgb(var(--smoke-rgb,12 12 12)/var(--lg-smoke,.5))!important;-webkit-mask:none!important;mask:none!important;transition:background-color var(--lg-smoke-ms,0ms) cubic-bezier(.45,0,.55,1)}
@media (prefers-reduced-motion:reduce){.lg-mirrored>.lg-mirror::after{transition:none}}
.lg-mirror__canvas{position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:inherit}
.lg-mirror>.lg-mirror__canvas--fixed{position:fixed;inset:auto;left:0;top:0;border-radius:0;transform-origin:0 0;will-change:transform}
`;

/** Small controls keep the CSS glass in the mirror: React writes their words in place, and a lens that small shows nothing. */
export const MIRROR_MIN = 40;
/** A device that takes longer than this (ms) to draw its lenses in a frame, or whose frames come late while they
 * follow a scroll, draws them at a lower resolution. */
export const SLOW_FRAME_MS = 7;
/** How far (CSS px) a pane's window-fixed canvas reaches past its sides and its top and bottom: what a frame the
 * compositor scrolls ahead of the page shows under the pane's edge (a scroll moves up to this much in one frame). */
export const OVERSCAN = { x: 16, y: 96 };
/** Adaptive ink's samples per pane (shared out over its blocks by area, at least INK_MIN_SAMPLES each), and how far (CSS
 * px) a pane moves before its inks are worked out again while it moves (half a cell of the backdrop's grid). */
export const INK_SAMPLES = 1536;
export const INK_MIN_SAMPLES = 24;
export const INK_STEP = 4;
/** How often the living backdrop's drift is caught up while nothing moves (ms). */
export const DRIFT_EVERY = 6000;

interface Item {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  sink: ImageBitmapRenderingContext | CanvasRenderingContext2D;
  look: string;
  /** the canvas is fixed to the window (the pane only clips it), where it was put (translate, px), and its CSS size */
  fixed: boolean;
  tx: number;
  ty: number;
  size: string;
  draw: { radius: number; band: number; depth: number; mag: number; zoom: number; barrel: number; fringe: number; spec: number; sat: number; bright: number };
  at: string;
  dirty: boolean;
  staticPos: boolean;
  /** the pane's even smoke (lib/glassSmoke.ts; null: not worked out yet), when and for what it was last worked out */
  smoke: number | null;
  /** its smoke's ramp from top to foot (RAMP_STOPS stops; adaptive ink only), as laid now */
  stops: number[] | null;
  smokeAt: number;
  smokeKey: string;
  smokeLook: SmokeLook;
  /** where the pane was last drawn (window px), for a smoke worked out after a move stops */
  box: { x: number; y: number; w: number; h: number } | null;
  /** where its words and icons lie (its own px), and the lens map of the smoke's samples under them */
  words: WordRect[];
  probe: SmokeProbe | null;
  /** adaptive ink: its blocks of words, each block's lens map and ink now (§63 G13) */
  blocks: (InkBlock & { probe: SmokeProbe | null; ink: Ink | null; memo: InkMemo; gmemo: InkMemo; leftAt: number })[];
  /** the group wells round its blocks (InkBlock.groups), inked by the reink: light fill only while all inside are dark */
  groups: HTMLElement[];
  blocksKey: string;
  /** where its inks were last worked out (window px), for what look and backdrop */
  inkAt: { k: string; x: number; y: number } | null;
  /** another glass's words over it (MirrorWatchOptions.overlay), its lens map, and the ink they have now */
  over: WordRect[];
  overProbe: SmokeProbe | null;
  overInk: Ink | null;
  overMemo: InkMemo;
  /** whether it is on screen (a canvas WebKit dropped while it was away is drawn again when it comes back) */
  seen: boolean;
}

/**
 * Where a pane's words and icons lie, in its own px (its border box's top left at 0, 0): every line box of its text
 * and every icon, but none of the lens's own parts. The smoke is solved there, not over the whole pane, so a tall rail
 * whose words sit over a dark part of a photo stays light, and a bright corner under its first words is never missed.
 */
export function wordRects(el: HTMLElement): WordRect[] {
  const at = el.getBoundingClientRect();
  const out: WordRect[] = [];
  const push = (r: DOMRect) => {
    if (r.width >= 1 && r.height >= 1) out.push({ x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height });
  };
  const doc = el.ownerDocument;
  const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walk.nextNode(); n && out.length < 400; n = walk.nextNode()) {
    if (!n.nodeValue?.trim() || (n.parentElement && n.parentElement.closest(".lg-mirror"))) continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) push(r);
  }
  for (const svg of Array.from(el.querySelectorAll("svg, img"))) if (!svg.closest(".lg-mirror") && !svg.parentElement?.closest("svg")) push(svg.getBoundingClientRect());
  return out;
}

/**
 * Whether something round the pane (not the page itself) clips it or scrolls it: a window-fixed canvas would escape
 * that clip (a fixed box is clipped only by its own pane's clip-path, never by an overflow round it), so such a pane
 * keeps its canvas inside it, as before.
 */
export function clippedAbove(el: HTMLElement): boolean {
  const doc = el.ownerDocument;
  const box = el.getBoundingClientRect();
  for (let a = el.parentElement; a && a !== doc.body && a !== doc.documentElement; a = a.parentElement) {
    const cs = getComputedStyle(a);
    const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible" || /paint|strict|content/.test(cs.contain);
    if (!clips) continue;
    if (a.scrollHeight > a.clientHeight + 1 || a.scrollWidth > a.clientWidth + 1) return true;
    const r = a.getBoundingClientRect();
    if (box.left < r.left - 0.5 || box.top < r.top - 0.5 || box.right > r.right + 0.5 || box.bottom > r.bottom + 0.5) return true;
  }
  return false;
}

function injectStyle() {
  if (document.querySelector("style[data-lg-mirror]")) return;
  const style = document.createElement("style");
  style.dataset.lgMirror = "";
  style.textContent = MIRROR_CSS;
  document.head.append(style);
}

/**
 * Watches `root` for glass surfaces and gives the first ones within the budget the mirror lens. Returns the way to
 * stop, which takes everything away again (the canvases, the classes, the GPU context).
 */
export function watchMirrorGlass(root: HTMLElement, o: MirrorWatchOptions): () => void {
  const onSettled = o.onSettled ?? (() => undefined);
  // (no copy can be drawn here: nothing to wait for)
  if (typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined" || typeof document === "undefined") return onSettled(true), () => undefined;
  const makeGL = o.renderer ?? LensGL.make;
  const made = makeGL();
  if (!made) return onSettled(true), () => undefined;
  let gl: LensGL = made;
  /** when the GPU context was last made again (a lost one is made again at most every 10 s) */
  let remadeAt = -Infinity;
  const { selector, onClass = "lg-on", first, skip = () => false, mirrorSkip = () => false, shapeOf = (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => tokenShape(el, cs, w, h, true), budget = LIQUID_BUDGET, maxArea = LIQUID_MAX_AREA, layers = readPageBackdrop, inkL = CLIP_INK_L, ink } = o;
  injectStyle();
  const items = new Map<HTMLElement, Item>();
  const sizes = new Map<HTMLElement, { w: number; h: number }>();
  let scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  let ready = false;
  let stopped = false;
  let sourceKey = "";
  let driftKey = "";
  /** While the apps slide past each other, both backdrops move with their panes: every copy and picture waits. */
  const sliding = () => !!document.querySelector("[data-app-slide]");
  let generation = 0;
  /** the backdrop's picture being drawn (its generation; 0: none) */
  let inflight = 0;
  let frame = 0;
  let followFrame = 0;
  let movingUntil = 0;
  let lastMove = 0;
  let slow = 0;
  let lastDraw = 0;
  /** the last gaps between drawing passes: their median is the screen's own frame (16.7 ms, or 33 ms in Low Power Mode) */
  const gaps: number[] = [];
  /** the backdrop has glows that drift (Clip Factory's living colours): caught up every DRIFT_EVERY ms */
  let drifts = false;
  /** the backdrop's brightness per cell (lib/glassSmoke.ts), read once per picture; null: not readable (solved as white) */
  let grid: LumGrid | null = null;
  let gridGen = 0;
  let smokeTimer = 0;
  /** the apps slid past each other since the panes were last drawn */
  let slid = false;

  const view = () => ({ w: window.innerWidth, h: window.innerHeight });
  /** a block's ink and tone taken away (the pane is cream again, as without a copy) */
  const unink = (b: { el: HTMLElement }) => {
    delete b.el.dataset.ink;
    b.el.style.removeProperty("--ink-tone");
  };
  /** WebKit drops a canvas's picture when its layer is rebuilt (the pane hidden with its app, the tab away): a pane
   * that comes back on screen is drawn again (the observer only speaks when that changes: no per-frame cost). */
  const seen = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
    let back = false;
    for (const e of entries) {
      const it = items.get(e.target as HTMLElement);
      if (!it) continue;
      if (e.isIntersecting && !it.seen) {
        it.dirty = true;
        back = true;
      }
      it.seen = e.isIntersecting;
    }
    // (only drawn again: nothing on the page changed, so nothing is read again)
    if (back) redraw();
  });
  let redrawFrame = 0;
  const redraw = () => {
    if (!redrawFrame && !stopped)
      redrawFrame = requestAnimationFrame(() => {
        redrawFrame = 0;
        place();
      });
  };

  const drop = (el: HTMLElement) => {
    const it = items.get(el);
    if (it) {
      items.delete(el);
      it.root.remove();
      if (it.staticPos) el.style.removeProperty("position");
      delete el.dataset.smoke;
      for (const b of it.blocks) unink(b);
      for (const g of it.groups) unink({ el: g });
      if (it.overInk) o.overlay?.ink(null);
      seen?.unobserve(el);
    }
    if (el.classList.contains("lg-mirrored")) el.classList.remove("lg-mirrored");
    if (el.classList.contains(onClass)) el.classList.remove(onClass);
  };

  /** Reads the backdrop and, when it changed (or `force`), draws its picture for the GPU. */
  const refreshSource = (force = false) => {
    // While the apps slide past each other both backdrops are on screen: the copy waits for the slide to end (its own
    // look comes back then), so a surface never shows the other app's backdrop.
    if (sliding()) {
      setTimeout(schedule, 250);
      return;
    }
    const now = layers();
    // (the app's backdrop is not on screen now: its copy stays as it was)
    if (now === undefined) return;
    const v = view();
    const key = `${v.w}x${v.h}|${layersKey(now)}`;
    // (a forced copy, the drift caught up, only when a glow has moved: a held-still backdrop is never drawn again)
    const drift = (now ?? []).map((l) => (l.img ? `${l.css["transform"] ?? ""}` : "")).join("|");
    if (key === sourceKey && (!force || drift === driftKey)) return;
    driftKey = drift;
    sourceKey = key;
    const mine = ++generation;
    if (!now || !now.length) {
      ready = false;
      for (const el of Array.from(items.keys())) drop(el);
      return;
    }
    // Smooth colours lose nothing at one px per CSS px; a photo keeps up to two.
    const photo = now.some((l) => /url\(/.test(l.css["background-image"] ?? ""));
    drifts = now.some((l) => !!l.img);
    inflight = mine;
    const drawn = rasterBackdrop(now, v, photo ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1);
    drawn
      .finally(() => {
        if (inflight !== mine) return;
        inflight = 0;
        schedule();
      })
      .catch(() => undefined);
    void drawn.then((picture) => {
      if (stopped || mine !== generation || !picture) return;
      gl.setBackdrop(picture, v);
      // (what each pane's smoke is worked out over: once per picture, never per frame)
      grid = lumGrid(picture, v);
      gridGen++;
      ready = true;
      for (const it of items.values()) it.dirty = true;
      schedule();
      place();
    });
  };

  const ensure = (el: HTMLElement, w: number, h: number) => {
    const cs = getComputedStyle(el);
    const shape = shapeOf(el, cs, w, h);
    if (!shape) return drop(el);
    const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
    // (the copy is a clear magnifier, never a tint: no saturate(), so a sky stays the sky's own colour, ADR-122;
    // the surface's CSS tail still applies where the lens draws no copy)
    const tail = { ...tailOf(cs.getPropertyValue("--lg-mirror-tail")), sat: 1 };
    // (bright 1: the pane's dimming is folded into its smoke, black at a being brightness(1 - a); lib/glassSmoke.ts)
    const draw = { radius, band: shape.band, depth: shape.depth, mag: shape.mag, zoom: shape.zoom ?? 1, barrel: shape.barrel ?? 0, fringe: shape.fringe, spec: shape.spec, sat: tail.sat, bright: 1 };
    let it = items.get(el);
    const fresh = !it;
    if (!it) {
      const box = document.createElement("span");
      box.className = "lg-mirror";
      box.setAttribute("aria-hidden", "true");
      const canvas = document.createElement("canvas");
      canvas.className = "lg-mirror__canvas";
      box.append(canvas);
      const sink = (gl.transfers ? canvas.getContext("bitmaprenderer") : null) ?? canvas.getContext("2d", { alpha: false });
      if (!sink) return drop(el);
      const staticPos = cs.position === "static";
      if (staticPos) el.style.position = "relative";
      it = { root: box, canvas, sink, look: "", fixed: false, tx: 0, ty: 0, size: "", draw, at: "", dirty: true, staticPos, smoke: null, smokeAt: -Infinity, smokeKey: "", smokeLook: { sat: 1, inkL, layers: [], lift: SMOKE_LIFT, pad: { l: 0, t: 0, r: 0, b: 0 } }, box: null, words: [], probe: null, stops: null, groups: [], blocks: [], blocksKey: "", inkAt: null, over: [], overProbe: null, overInk: null, overMemo: newInkMemo(), seen: false };
      items.set(el, it);
      seen?.observe(el);
    }
    // (React may rewrite the surface's words, textContent, or add a child after it: put the mirror back, last)
    if (el.lastElementChild !== it.root) el.append(it.root);
    // (the classes first: each app's light for the mirror (::before) hangs on .lg-mirrored, and the smoke is worked out
    // for it; all in this one task, so no frame shows the pane without its smoke)
    if (!el.classList.contains("lg-mirrored")) el.classList.add("lg-mirrored");
    if (!el.classList.contains(onClass)) el.classList.add(onClass);
    // What lies over the smoke (the pane's light, ::before) and where its words are: what its smoke is worked out for.
    const lift = parseFloat(cs.getPropertyValue("--lg-smoke-lift"));
    const smokeLook: SmokeLook = {
      rgb: rgbOf(cs.getPropertyValue("--smoke-rgb")) ?? SMOKE_RGB,
      sat: tail.sat,
      inkL,
      layers: layersOf(getComputedStyle(it.root, "::before").backgroundImage),
      lift: Number.isFinite(lift) ? lift : SMOKE_LIFT,
      pad: { l: parseFloat(cs.paddingLeft) || 0, t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0 },
    };
    // (where its words lie: looked at again whenever the page changes, never per frame)
    if (ink) {
      // Adaptive ink (§63 G13): its blocks of words, each keeping the ink it has (a block gone loses its ink).
      const was = new Map(it.blocks.map((b) => [b.el, b] as const));
      const now = inkBlocks(el, ink);
      const keep = new Set(now.map((b) => b.el));
      // (a block gone loses its ink; while the pane's app is away, hidden or sliding, nothing shows and it keeps it)
      if (el.checkVisibility?.() !== false) for (const b of it.blocks) if (!keep.has(b.el)) unink(b);
      it.blocks = now.map((b) => {
        const w = was.get(b.el);
        const cur = b.el.dataset.ink === "dark" || b.el.dataset.ink === "light" ? b.el.dataset.ink : null;
        return { ...b, probe: null, memo: newInkMemo(), gmemo: newInkMemo(), leftAt: w?.leftAt ?? -Infinity, ink: cur ?? w?.ink ?? null };
      });
      const groups = [...new Set(it.blocks.flatMap((b) => b.groups))].filter((g) => !it!.blocks.some((b) => b.el === g));
      if (el.checkVisibility?.() !== false) for (const g of it.groups) if (!groups.includes(g)) unink({ el: g });
      it.groups = groups;
      // (each block keeps its own colour through the flip: a tone's twin, an error's words; cream where it has none)
      for (const b of it.blocks) if (b.el.style.getPropertyValue("--ink-tone") !== b.tone) b.el.style.setProperty("--ink-tone", b.tone);
      it.words = it.blocks.flatMap((b) => b.rects);
      // (the overlay's words over this pane, in its own px)
      if (o.overlay && el.matches(o.overlay.pane)) {
        const at = el.getBoundingClientRect();
        const range = document.createRange();
        it.over = [];
        for (const w of Array.from(document.querySelectorAll<HTMLElement>(o.overlay.words))) {
          if (!w.checkVisibility?.() && w.offsetParent === null) continue;
          range.selectNodeContents(w);
          for (const r of Array.from(range.getClientRects())) if (r.width >= 1 && r.height >= 1 && r.right > at.left && r.left < at.right && r.bottom > at.top && r.top < at.bottom) it.over.push({ x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height });
        }
      }
    } else it.words = wordRects(el);
    const rectsKey = (rs: readonly WordRect[]) => rs.map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`).join(";");
    const look = JSON.stringify([draw, smokeLook, ink ? [rectsKey(it.over), ...it.blocks.map((b) => `${b.fixed ? "f" : ""}${b.darkL.toFixed(3)}|${[...b.layers, { rgb: [0, 0, 0], a: -1 }, ...b.under].map((l) => `${l.rgb.join(",")}/${l.a}`).join(",")}|${b.tone}|${rectsKey(b.rects)}`)] : rectsKey(it.words)]);
    if (it.look !== look) {
      it.look = look;
      it.draw = draw;
      it.smokeLook = smokeLook;
      it.dirty = true;
    }
    // (a new pane has its smoke before it is first drawn or painted: the fallback is never seen)
    if (fresh && el.clientWidth && el.clientHeight) {
      const r = el.getBoundingClientRect();
      resmoke(it, el, { x: r.left + el.clientLeft, y: r.top + el.clientTop, w: el.clientWidth, h: el.clientHeight }, true);
    }
    // The canvas is fixed to the window, the pane its clip (§63 G12): when the browser scrolls the page on its own
    // thread, ahead of this script, the pane slides over a still picture, as a lens over a photo, instead of carrying
    // its picture along until it is drawn again. A pane inside a clip or scroller of its own keeps its canvas in it.
    const fixed = !clippedAbove(el);
    if (fixed !== it.fixed) {
      it.fixed = fixed;
      it.canvas.classList.toggle("lg-mirror__canvas--fixed", fixed);
      if (!fixed) {
        it.canvas.style.removeProperty("transform");
        it.canvas.style.removeProperty("width");
        it.canvas.style.removeProperty("height");
        it.size = "";
      }
      it.tx = it.ty = 0;
      it.at = "";
      it.dirty = true;
    }
    // (a fixed canvas lies over its pane from the start, even off screen where it is not drawn yet)
    if (fixed && el.clientWidth && el.clientHeight) {
      const r = el.getBoundingClientRect();
      putFixed(it, { x: r.left + el.clientLeft, y: r.top + el.clientTop, w: el.clientWidth, h: el.clientHeight }, it.canvas.getBoundingClientRect());
    }
    const mx = fixed ? 2 * OVERSCAN.x : 0;
    const my = fixed ? 2 * OVERSCAN.y : 0;
    const cw = Math.max(1, Math.round((el.clientWidth + mx) * scale));
    const ch = Math.max(1, Math.round((el.clientHeight + my) * scale));
    // (a hidden surface, the other app's at rest, keeps its last picture: back on screen it is there at once)
    if (el.clientWidth && el.clientHeight && (it.canvas.width !== cw || it.canvas.height !== ch)) {
      it.canvas.width = cw;
      it.canvas.height = ch;
      it.dirty = true;
    }
  };

  /**
   * Puts a pane's window-fixed canvas over the pane and its overscan (window px), by a transform from wherever its
   * containing block is (the window, or a transformed box round the pane), measured from `cr`, its box now. Returns
   * the part of the window it covers.
   */
  function putFixed(it: Item, box: { x: number; y: number; w: number; h: number }, cr: DOMRect) {
    const area = { x: box.x - OVERSCAN.x, y: box.y - OVERSCAN.y, w: box.w + 2 * OVERSCAN.x, h: box.h + 2 * OVERSCAN.y };
    const size = `${area.w}x${area.h}`;
    if (size !== it.size) {
      it.size = size;
      it.canvas.style.width = `${area.w}px`;
      it.canvas.style.height = `${area.h}px`;
    }
    const tx = area.x - (cr.left - it.tx);
    const ty = area.y - (cr.top - it.ty);
    if (tx !== it.tx || ty !== it.ty) {
      it.tx = tx;
      it.ty = ty;
      it.canvas.style.transform = `translate(${tx}px,${ty}px)`;
    }
    return area;
  }

  /**
   * The pane's one even smoke (lib/glassSmoke.ts), worked out again when it moved, changed size or look, or the
   * backdrop changed. The lens map of its samples is kept per size and look, so a moving pane costs a few grid reads
   * per frame. Darker is laid at once, in that very frame and with no easing (its words never drop below AA while it
   * scrolls onto a brighter part); lighter at most every SMOKE_EVERY ms (once more when it stops), eased over
   * SMOKE_LIGHTER_MS; and only when it changes by SMOKE_HYST or more.
   */
  function resmoke(it: Item, el: HTMLElement, box: { x: number; y: number; w: number; h: number }, force = false) {
    it.box = box;
    const key = `${box.x.toFixed(1)},${box.y.toFixed(1)},${box.w},${box.h}|${it.look}|${gridGen}`;
    if (ink && it.blocks.length) return reink(it, el, box, key, force);
    if (key === it.smokeKey) return;
    const now = performance.now();
    if (!it.probe || it.probe.key !== `${box.w}x${box.h}|${it.look}`) it.probe = { ...paneProbe(box.w, box.h, it.draw, it.smokeLook, it.words), key: `${box.w}x${box.h}|${it.look}` };
    const a = probeSmoke(grid, it.probe, box.x, box.y, it.smokeLook, view());
    if (it.smoke !== null && Math.abs(a - it.smoke) < SMOKE_HYST) {
      it.smokeKey = key;
      return;
    }
    const lighter = it.smoke !== null && a < it.smoke;
    if (lighter && !force && now - it.smokeAt < SMOKE_EVERY) {
      if (!smokeTimer) smokeTimer = window.setTimeout(catchUp, SMOKE_EVERY);
      return;
    }
    it.smokeAt = now;
    it.smokeKey = key;
    it.root.style.setProperty("--lg-smoke-ms", lighter ? `${SMOKE_LIGHTER_MS}ms` : "0ms");
    it.root.style.setProperty("--lg-smoke", a.toFixed(3));
    // (said on the pane, for its tests)
    el.dataset.smoke = a.toFixed(3);
    it.smoke = a;
  }
  /**
   * Adaptive ink (§63 G13): each block's need over the backdrop under it (cream: the least smoke; dark: the most), then
   * the least smoke at which every block holds AA with one of its inks, each block keeping its ink while it holds.
   * Nothing is written while what is there still holds and the change is small (SMOKE_HYST) or lighter and recent
   * (SMOKE_EVERY: caught up when the pane stops). A change of ink crossfades with the smoke over INK_MS (none with
   * calm motion, glass.css). Only writes here: every box was read before (place).
   */
  function reink(it: Item, el: HTMLElement, box: { x: number; y: number; w: number; h: number }, key: string, force: boolean) {
    const now = performance.now();
    const v = view();
    const pk = `${box.w}x${box.h}|${it.look}`;
    // (a pane that slid less than half a cell of the backdrop's grid since it was last worked out shows the same
    // backdrop under its words: nothing to work out)
    const lk = `${pk}|${gridGen}`;
    // (a block that lost its ink, a pane back from the other app, is worked out at once)
    const bare = it.blocks.some((b) => b.ink === null || b.el.dataset.ink !== (b.fixed ? "light" : b.ink));
    if (!force && !bare && it.inkAt && it.inkAt.k === lk && Math.abs(it.inkAt.x - box.x) < INK_STEP && Math.abs(it.inkAt.y - box.y) < INK_STEP) {
      it.smokeKey = key;
      return;
    }
    it.inkAt = { k: lk, x: box.x, y: box.y };
    if (it.blocksKey !== pk || it.blocks.some((b) => !b.probe)) {
      it.blocksKey = pk;
      // (the samples shared out over the blocks by their area, a few for the smallest)
      const area = (b: InkBlock) => b.rects.reduce((t, r) => t + r.w * r.h, 0);
      const total = it.blocks.reduce((t, b) => t + area(b), 0) || 1;
      for (const b of it.blocks) b.probe = paneProbe(box.w, box.h, it.draw, it.smokeLook, b.rects, Math.max(INK_MIN_SAMPLES, Math.round((INK_SAMPLES * area(b)) / total)));
      it.overProbe = it.over.length ? paneProbe(box.w, box.h, it.draw, it.smokeLook, it.over, 256) : null;
    }
    // (a block whose words lie outside the pane's box shows nothing: either ink holds for it)
    const needs: InkNeed[] = it.blocks.map((b) => ({ ...(b.probe!.words ? probeInk(grid, b.probe!, box.x, box.y, it.smokeLook, v, b.darkL, b.under, b.layers, b.fixed, b.memo) : { light: SMOKE_FLOOR, dark: b.fixed ? -1 : SMOKE_CAP }), cur: b.ink, fixed: b.fixed, wait: now - b.leftAt < INK_DWELL }));
    // (the overlay's words, one more block: white, or dark over a bright part; never a plate)
    const overNeed: InkNeed | null = o.overlay && it.overProbe ? { ...probeInk(grid, it.overProbe, box.x, box.y, it.smokeLook, v, OVERLAY_DARK_L, [], OVERLAY_DIM, false, it.overMemo), cur: it.overInk, fixed: false } : null;
    // (where each block lies down the pane: the smoke is a smooth ramp from top to foot, §63 G13)
    const spanOf = (rs: readonly WordRect[]): InkSpan | null => (rs.length && box.h > 0 ? { y0: Math.min(...rs.map((r) => r.y)) / box.h, y1: Math.max(...rs.map((r) => r.y + r.h)) / box.h } : null);
    const spans = it.blocks.map((b) => spanOf(b.rects));
    const allNeeds = overNeed ? [...needs, overNeed] : [...needs];
    const allSpans = overNeed ? [...spans, spanOf(it.over)] : spans;
    let res = chooseRamp(allNeeds, allSpans);
    // (a group well goes light only while every block in it is dark; one that stays dark has its blocks' dark ink solved
    // over its fill too, and a block that is such a well itself goes cream)
    const darkGroups = new Set<HTMLElement>();
    const groupEls = [...new Set(it.blocks.flatMap((b) => b.groups))];
    for (let round = 0; round < 3 && groupEls.length; round++) {
      let changed = false;
      for (const g of groupEls)
        if (!darkGroups.has(g) && it.blocks.some((b, i) => (b.groups.includes(g) || b.el === g) && res.inks[i] !== "dark")) {
          darkGroups.add(g);
          changed = true;
        }
      if (!changed) break;
      it.blocks.forEach((b, i) => {
        if (b.fixed || !b.probe!.words) return;
        if (darkGroups.has(b.el)) allNeeds[i] = { ...allNeeds[i]!, dark: -1, enter: -1 };
        else if (b.groups.some((g) => darkGroups.has(g))) {
          const n = probeInk(grid, b.probe!, box.x, box.y, it.smokeLook, v, b.darkL, b.under, [...b.layers, ...b.groupLayers], false, b.gmemo);
          allNeeds[i] = { ...allNeeds[i]!, dark: n.dark, enter: n.enter };
        }
      });
      res = chooseRamp(allNeeds, allSpans);
    }
    const { stops, inks: all } = res;
    needs.splice(0, needs.length, ...allNeeds.slice(0, needs.length));
    const inks = all.slice(0, needs.length);
    const holds = it.stops !== null && it.blocks.every((b) => b.ink !== null) && rampHolds(needs, spans, it.stops, it.blocks.map((b) => b.ink));
    const flips = it.blocks.some((b, i) => b.ink !== (b.fixed ? "light" : inks[i])) || (!!overNeed && all[needs.length] !== it.overInk);
    const moved = it.stops === null ? 1 : Math.max(...stops.map((a, j) => Math.abs(a - it.stops![j]!)));
    if (holds && !flips && moved < SMOKE_HYST) {
      it.smokeKey = key;
      return;
    }
    const lighter = it.stops !== null && stops.every((a, j) => a <= it.stops![j]! + 1e-9);
    if (holds && lighter && !force && now - it.smokeAt < SMOKE_EVERY) {
      if (!smokeTimer) smokeTimer = window.setTimeout(catchUp, SMOKE_EVERY);
      return;
    }
    it.smokeAt = now;
    it.smokeKey = key;
    const inkChanges = it.blocks.some((b, i) => b.ink !== null && b.ink !== (b.fixed ? "light" : inks[i]));
    it.root.style.setProperty("--lg-smoke-ms", inkChanges ? `${INK_MS}ms` : lighter ? `${SMOKE_LIGHTER_MS}ms` : "0ms");
    // (the even part, the least of the ramp, and above it what each stop adds: the two layers make each stop's smoke)
    const base = Math.min(...stops);
    if (it.smoke === null || Math.abs(base - it.smoke) >= 1e-4) it.root.style.setProperty("--lg-smoke", base.toFixed(3));
    stops.forEach((a, j) => {
      const add = (base >= 1 ? 0 : (a - base) / (1 - base)).toFixed(3);
      if (it.root.style.getPropertyValue(`--lg-r${j}`) !== add) it.root.style.setProperty(`--lg-r${j}`, add);
    });
    el.dataset.smoke = Math.max(...stops).toFixed(3);
    const ramp = stops.map((a) => a.toFixed(3)).join(" ");
    if (el.dataset.smokeRamp !== ramp) el.dataset.smokeRamp = ramp;
    it.smoke = base;
    it.stops = stops;
    it.blocks.forEach((b, i) => {
      // (a fixed block says light too: cream back under a dark block round it)
      const k = b.fixed ? "light" : inks[i]!;
      // (a block that had to leave dark ink waits INK_DWELL before it takes it again)
      if (b.ink === "dark" && k === "light") b.leftAt = now;
      if (b.el.dataset.ink !== k) b.el.dataset.ink = k;
      b.ink = k;
    });
    for (const g of it.groups) {
      const k = darkGroups.has(g) ? "light" : "dark";
      if (g.dataset.ink !== k) g.dataset.ink = k;
    }
    // (the overlay's words: white, or dark over a bright part; never a plate)
    if (overNeed && o.overlay) {
      const want = all[needs.length]!;
      if (want !== it.overInk) o.overlay.ink(want === "dark" ? "dark" : null);
      it.overInk = want;
    }
  }
  /** The last smoke of the panes that moved within SMOKE_EVERY ms, once they have stopped. */
  function catchUp() {
    smokeTimer = 0;
    if (stopped) return;
    for (const [el, it] of items) if (it.box) resmoke(it, el, it.box);
  }

  /** Draws every surface that moved, changed or is new: every box read first, then the drawing. */
  function place() {
    if (!ready || stopped) return;
    // (the slide between the apps rebuilds the panes' layers, and WebKit drops their pictures: all drawn again after)
    if (sliding()) {
      slid = true;
      return;
    }
    if (slid) {
      slid = false;
      for (const it of items.values()) it.dirty = true;
    }
    if (gl.lost()) return remake();
    const v = view();
    // (every box read first, the panes' and their fixed canvases', so the page is laid out once a frame)
    const boxes: [Item, HTMLElement, DOMRect, DOMRect | null][] = [];
    for (const [el, it] of items) boxes.push([it, el, el.getBoundingClientRect(), it.fixed ? it.canvas.getBoundingClientRect() : null]);
    // (only the drawing counts towards a slow frame: the smoke is a few grid reads, and is not the lens)
    let drawMs = 0;
    let drew = 0;
    for (const [it, el, r, cr] of boxes) {
      const mx = it.fixed ? OVERSCAN.x : 0;
      const my = it.fixed ? OVERSCAN.y : 0;
      if (r.width < 1 || r.height < 1 || r.bottom < -my || r.right < -mx || r.top > v.h + my || r.left > v.w + mx) continue;
      const x = r.left + el.clientLeft;
      const y = r.top + el.clientTop;
      const at = `${x.toFixed(2)},${y.toFixed(2)},${el.clientWidth},${el.clientHeight}`;
      // (a fixed canvas whose containing block moved on its own, the slide between the apps ending, is put back too)
      const off = !!cr && (Math.abs(cr.left - (x - mx)) > 0.5 || Math.abs(cr.top - (y - my)) > 0.5);
      if (!it.dirty && at === it.at && !off) continue;
      it.at = at;
      it.dirty = false;
      const box = { x, y, w: el.clientWidth, h: el.clientHeight };
      // (its smoke first, should it be new: never a frame of the lens without it)
      resmoke(it, el, box, it.smoke === null);
      let area = box;
      if (it.fixed && cr) area = putFixed(it, box, cr);
      // (the lens lights its rim everywhere and dims nowhere: the pane's dimming is its even smoke)
      const t0 = performance.now();
      gl.draw(it.canvas, { ...box, area, ...it.draw }, it.sink);
      drawMs += performance.now() - t0;
      drew++;
    }
    if (!drew) return;
    // A device that falls behind (its frames come late while the lenses follow a scroll, or drawing them takes too
    // long) draws them at a lower resolution, never below 0.75 px per CSS px: the bend stays, only detail finer than it
    // can show goes, and the frame rate holds. Late means later than the screen's own frame (never a 30 fps cap, iOS's
    // Low Power Mode, which is the device's choice, not a slow lens), and only while it follows one movement. It never
    // steps back up in a session (no lens changes back and forth).
    const now = performance.now();
    const gap = now - lastDraw;
    lastDraw = now;
    if (gap > 120) slow = 0;
    else if (gap >= 6) {
      // (two passes in one frame, a scroll event and the frame's own step, say nothing about the frame)
      gaps.push(gap);
      if (gaps.length > 30) gaps.shift();
      const frameGap = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
      const late = (gaps.length >= 8 && gap > frameGap * 1.6) || drawMs > SLOW_FRAME_MS;
      slow = late ? slow + 1 : Math.max(0, slow - 1);
    }
    if (slow >= 12 && scale > 0.75) {
      slow = 0;
      scale = Math.max(0.75, scale * 0.75);
      schedule();
    }
    lastMove = now;
  }

  const step = () => {
    followFrame = 0;
    if (stopped) return;
    place();
    if (performance.now() < movingUntil) followFrame = requestAnimationFrame(step);
  };
  const follow = () => {
    if (!followFrame && items.size) followFrame = requestAnimationFrame(step);
  };
  // (something scrolls: the panes are drawn where they are in that very frame; the smoke is even, nothing to lay again)
  const onScroll = () => place();
  const PAINT_ONLY = new Set(["color", "background-color", "border-color", "box-shadow", "text-shadow", "outline-color", "fill", "stroke", "text-decoration-color", "caret-color"]);
  const onMotion = (e: Event) => {
    const t = e.target as Element | null;
    // (the smoke's own easing and the ink's crossfade are no movement of the page: nothing to read again)
    if (t?.classList?.contains("lg-mirror")) return;
    const prop = (e as TransitionEvent).propertyName;
    // (a colour easing, a word's ink, a well's fill, a hover's light, moves nothing: nothing to read again)
    if (prop && (prop.startsWith("--") || PAINT_ONLY.has(prop))) return;
    movingUntil = performance.now() + 900;
    // When something has finished moving (a lift, a font, the dock unfolding), the panes are looked at again.
    if (e.type === "transitionend" || e.type === "animationend" || e.type === "animationcancel") schedule();
    follow();
  };

  const sizer = new ResizeObserver((entries) => {
    for (const e of entries) {
      const el = e.target as HTMLElement;
      const box = e.borderBoxSize?.[0];
      const w = Math.round(box ? box.inlineSize : el.getBoundingClientRect().width);
      const h = Math.round(box ? box.blockSize : el.getBoundingClientRect().height);
      if (w === 0 && h === 0 && sizes.has(el) && getComputedStyle(el).display !== "none") continue;
      sizes.set(el, { w, h });
    }
    onSettled(false);
    schedule();
  });

  const settle = () => {
    frame = 0;
    refreshSource();
    // (while the apps slide past each other nothing is drawn: the panes and their words are read once it ends, so the
    // slide's frames carry no reading of the page; refreshSource looks again in 250 ms)
    if (ready && sliding()) {
      slid = true;
      return onSettled(false);
    }
    // (a surface that scrolls its own content keeps its glass without a canvas: the canvas would scroll away with it)
    const scrolls = (el: HTMLElement) => {
      const cs = getComputedStyle(el);
      return /(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`);
    };
    // (and a <details>: closed, it hides every child but its summary, the canvas too)
    const all = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => !skip(el) && !mirrorSkip(el) && el.tagName !== "DETAILS" && !scrolls(el));
    const surfaces = first ? [...all.filter((el) => el.matches(first)), ...all.filter((el) => !el.matches(first))] : all;
    for (const el of surfaces) if (!sizes.has(el)) sizer.observe(el);
    for (const el of Array.from(sizes.keys()))
      if (!surfaces.includes(el) || !el.isConnected) {
        sizer.unobserve(el);
        sizes.delete(el);
        drop(el);
      }
    // (no backdrop to copy, and none being drawn: nothing to wait for)
    if (!ready) return onSettled(!inflight && !frame && !sliding() && surfaces.every((el) => sizes.has(el)));
    const listed = surfaces.filter((el) => sizes.has(el)).map((el) => ({ el, ...sizes.get(el)! }));
    const chosen = new Set(pickLiquid(listed.filter((i) => i.w >= MIRROR_MIN && i.h >= MIRROR_MIN), view(), budget, maxArea));
    for (const { el, w, h } of listed) {
      if (chosen.has(el)) ensure(el, w, h);
      else drop(el);
    }
    place();
    // (each chosen pane made or left out in this very pass, and every one on screen drawn by place: settled unless a
    // pass is to come, a picture is being drawn, the apps slide or the GPU context is lost)
    onSettled(!frame && !inflight && !stopped && ready && !sliding() && !gl.lost() && surfaces.every((el) => sizes.has(el)));
  };
  function schedule() {
    if (!frame && !stopped) frame = requestAnimationFrame(settle);
  }

  const changes = new MutationObserver((records) => {
    // New or removed surfaces, a class that changes one (never for the lens's own parts).
    // (a part shown again, an app pane coming back: WebKit rebuilt its layers and dropped the canvases' pictures)
    if (rebuildsLayers(records)) for (const it of items.values()) it.dirty = true;
    const own = (r: MutationRecord) => r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every((n) => (n as Element).classList?.contains("lg-mirror"));
    // (a part of the page added or removed, or a re-render that wrote a pane's class without its copy: not settled until
    // a pass has looked at it)
    if (records.some((r) => (r.type === "childList" ? !own(r) : r.attributeName === "class" && items.has(r.target as HTMLElement) && !(r.target as HTMLElement).classList.contains("lg-mirrored")))) onSettled(false);
    if (records.some((r) => !own(r))) schedule();
  });
  changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-checked", "aria-selected", "hidden"] });
  // The backdrop's look lives on <html>, on Clip Factory's backdrop and on Clips Funded's page (a new look, picture or
  // colours draws the copy again).
  // (the switch's own ink, set by this very watcher, is no new look)
  const looks = new MutationObserver((records) => {
    // (nor the page's own lens-ready mark, lib/lensReady.ts)
    if (records.some((r) => r.attributeName !== "data-ws-ink" && r.attributeName !== "data-lens-ready")) schedule();
  });
  looks.observe(document.documentElement, { attributes: true });
  for (const el of Array.from(document.querySelectorAll(".backdrop, [data-own-glass]"))) looks.observe(el, { attributes: true, childList: true });
  const resized = () => {
    onSettled(false);
    schedule();
  };
  addEventListener("resize", resized);
  // (back from another tab or app: WebKit may have dropped every canvas's picture while the page was away)
  const offBack = whenBack(() => {
    for (const it of items.values()) it.dirty = true;
    schedule();
  });
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  const MOTION = ["transitionrun", "animationstart", "transitionend", "animationend", "animationcancel"] as const;
  for (const t of MOTION) document.addEventListener(t, onMotion, { capture: true, passive: true });
  const drift = setInterval(() => {
    if (drifts && ready && performance.now() - lastMove > 1500 && document.visibilityState === "visible") refreshSource(true);
  }, DRIFT_EVERY);
  schedule();

  /** A lost GPU context (WebKit drops one under memory pressure) is made again, its backdrop drawn again. */
  function remake() {
    if (stopped) return;
    const t = performance.now();
    if (t - remadeAt < 10_000) {
      // (made again a moment ago: the surfaces keep their CSS glass until the next try)
      if (ready) {
        ready = false;
        for (const el of Array.from(items.keys())) drop(el);
        setTimeout(remake, 10_000 - (t - remadeAt));
      }
      return;
    }
    remadeAt = t;
    ready = false;
    gl.dispose();
    onSettled(false);
    const again = makeGL();
    // (no context to be had: the panes keep their CSS glass, nothing to wait for)
    if (!again) return stop(), onSettled(true);
    gl = again;
    // (a new context: each surface's canvas takes its pictures the way the new one hands them over)
    for (const el of Array.from(items.keys())) drop(el);
    sourceKey = "";
    schedule();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    if (followFrame) cancelAnimationFrame(followFrame);
    clearInterval(drift);
    changes.disconnect();
    looks.disconnect();
    sizer.disconnect();
    removeEventListener("resize", resized);
    offBack();
    seen?.disconnect();
    document.removeEventListener("scroll", onScroll, { capture: true });
    for (const t of MOTION) document.removeEventListener(t, onMotion, { capture: true });
    if (smokeTimer) clearTimeout(smokeTimer);
    for (const el of Array.from(items.keys())) drop(el);
    gl.dispose();
  }
  return stop;
}
