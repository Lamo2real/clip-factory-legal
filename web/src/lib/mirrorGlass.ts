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
import { luminance, TEXT_COLOURS } from "./background.ts";
import { layersOf, lumGrid, paneProbe, probeSmoke, rgbOf, SMOKE_EVERY, SMOKE_HYST, SMOKE_LIFT, SMOKE_LIGHTER_MS, SMOKE_RGB, type LumGrid, type SmokeLook, type SmokeProbe, type WordRect } from "./glassSmoke.ts";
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
}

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

/** The mirror's own rules (one copy on the page, shared by both apps). */
export const MIRROR_CSS = `
.lg-mirrored{isolation:isolate;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.lg-mirror{position:absolute;inset:0;z-index:-2147483647;display:block;border-radius:inherit;overflow:hidden;pointer-events:none;background:none;box-shadow:inherit;clip-path:border-box}
.lg-mirrored>.lg-mirror{position:absolute!important;inset:0!important;z-index:-2147483647!important;display:block!important;margin:0!important;padding:0!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;opacity:1!important;transform:none!important;animation:none!important;transition:none!important;grid-area:auto!important;flex:none!important}
.lg-mirror::before{content:"";position:absolute;inset:0;z-index:2;border-radius:inherit;box-shadow:inherit}
.lg-mirror::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit}
.lg-mirrored>.lg-mirror::after{background:rgb(var(--smoke-rgb,12 12 12)/var(--lg-smoke,.5))!important;-webkit-mask:none!important;mask:none!important;transition:background-color var(--lg-smoke-ms,0ms) cubic-bezier(.45,0,.55,1)}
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
  smokeAt: number;
  smokeKey: string;
  smokeLook: SmokeLook;
  /** where the pane was last drawn (window px), for a smoke worked out after a move stops */
  box: { x: number; y: number; w: number; h: number } | null;
  /** where its words and icons lie (its own px), and the lens map of the smoke's samples under them */
  words: WordRect[];
  probe: SmokeProbe | null;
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
  if (typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined" || typeof document === "undefined") return () => undefined;
  const makeGL = o.renderer ?? LensGL.make;
  const made = makeGL();
  if (!made) return () => undefined;
  let gl: LensGL = made;
  /** when the GPU context was last made again (a lost one is made again at most every 10 s) */
  let remadeAt = -Infinity;
  const { selector, onClass = "lg-on", first, skip = () => false, mirrorSkip = () => false, shapeOf = (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => tokenShape(el, cs, w, h, true), budget = LIQUID_BUDGET, maxArea = LIQUID_MAX_AREA, layers = readPageBackdrop, inkL = CLIP_INK_L } = o;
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

  const view = () => ({ w: window.innerWidth, h: window.innerHeight });

  const drop = (el: HTMLElement) => {
    const it = items.get(el);
    if (it) {
      items.delete(el);
      it.root.remove();
      if (it.staticPos) el.style.removeProperty("position");
      delete el.dataset.smoke;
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
    void rasterBackdrop(now, v, photo ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1).then((picture) => {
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
    const tail = tailOf(cs.getPropertyValue("--lg-mirror-tail"));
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
      it = { root: box, canvas, sink, look: "", fixed: false, tx: 0, ty: 0, size: "", draw, at: "", dirty: true, staticPos, smoke: null, smokeAt: -Infinity, smokeKey: "", smokeLook: { sat: 1, inkL, layers: [], lift: SMOKE_LIFT, pad: { l: 0, t: 0, r: 0, b: 0 } }, box: null, words: [], probe: null };
      items.set(el, it);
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
    it.words = wordRects(el);
    const look = JSON.stringify([draw, smokeLook, it.words.map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`).join(";")]);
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
  /** The last smoke of the panes that moved within SMOKE_EVERY ms, once they have stopped. */
  function catchUp() {
    smokeTimer = 0;
    if (stopped) return;
    for (const [el, it] of items) if (it.box) resmoke(it, el, it.box);
  }

  /** Draws every surface that moved, changed or is new: every box read first, then the drawing. */
  function place() {
    if (!ready || stopped || sliding()) return;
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
  const onMotion = (e: Event) => {
    const t = e.target as Element | null;
    // (the smoke's own easing is no movement of the page)
    if (t?.classList?.contains("lg-mirror")) return;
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
    schedule();
  });

  const settle = () => {
    frame = 0;
    refreshSource();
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
    if (!ready) return;
    const listed = surfaces.filter((el) => sizes.has(el)).map((el) => ({ el, ...sizes.get(el)! }));
    const chosen = new Set(pickLiquid(listed.filter((i) => i.w >= MIRROR_MIN && i.h >= MIRROR_MIN), view(), budget, maxArea));
    for (const { el, w, h } of listed) {
      if (chosen.has(el)) ensure(el, w, h);
      else drop(el);
    }
    place();
  };
  function schedule() {
    if (!frame && !stopped) frame = requestAnimationFrame(settle);
  }

  const changes = new MutationObserver((records) => {
    // New or removed surfaces, a class that changes one (never for the lens's own parts).
    for (const r of records) {
      const own = r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every((n) => (n as Element).classList?.contains("lg-mirror"));
      if (!own) return schedule();
    }
  });
  changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  // The backdrop's look lives on <html>, on Clip Factory's backdrop and on Clips Funded's page (a new look, picture or
  // colours draws the copy again).
  const looks = new MutationObserver(schedule);
  looks.observe(document.documentElement, { attributes: true });
  for (const el of Array.from(document.querySelectorAll(".backdrop, [data-own-glass]"))) looks.observe(el, { attributes: true, childList: true });
  addEventListener("resize", schedule);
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
    const again = makeGL();
    if (!again) return stop();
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
    removeEventListener("resize", schedule);
    document.removeEventListener("scroll", onScroll, { capture: true });
    for (const t of MOTION) document.removeEventListener(t, onMotion, { capture: true });
    if (smokeTimer) clearTimeout(smokeTimer);
    for (const el of Array.from(items.keys())) drop(el);
    gl.dispose();
  }
  return stop;
}
