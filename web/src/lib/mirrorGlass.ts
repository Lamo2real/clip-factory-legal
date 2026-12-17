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
//                        clipped to its rounded box. Above the canvas it lays the one grey smoke of every glass
//                        (::after, rgb(--smoke-rgb) at --glass-smoke: the same on every pane whatever is under it, no
//                        ramp, no plates, no masks; owner, 2026-11-30, "please keep this and implement it for any other
//                        place, every single other place", §63 G14) and the pane's inner light (::before, from each
//                        app's CSS). The words are always the light cream ink: nothing here ever changes their colour.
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
import { LensGL, tailOf } from "./lensGL.ts";
import { LIQUID_BUDGET, LIQUID_MAX_AREA, classChanges, pickLiquid, tokenShape, type LensLook, type LensShape } from "./liquidGlass.ts";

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
  /** at the end of each pass, whether every copy it wants is drawn (true) or not yet (false); false at once when the page
   * itself changes (lib/lensReady.ts) */
  onSettled?: (settled: boolean) => void;
  /** classes another watcher writes on the same surfaces (the liquid lens's): a change of these alone calls for no pass */
  quiet?: readonly string[];
  /** page changes this watcher leaves alone (the other app's page, which has its own watchers) */
  leave?: (r: MutationRecord) => boolean;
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

/** The one grey smoke of every glass (§63 G14): its alpha, the CSS token `--glass-smoke` (tokens.css), and this
 * fallback where the token is missing. The live Money pane measured 0.72; 0.80 keeps the smallest words on the
 * lightest things on a pane at AA over a white picture (lib/background.ts GLASS_SMOKE, kept in step by test). */
export const GLASS_SMOKE_FALLBACK = 0.8;
/** The mirror's own rules (one copy on the page, shared by both apps). */
export const MIRROR_CSS = `
.lg-mirrored{isolation:isolate;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.lg-mirror{position:absolute;inset:0;z-index:-2147483647;display:block;border-radius:inherit;overflow:hidden;pointer-events:none;background:none;box-shadow:inherit;clip-path:border-box}
.lg-mirrored>.lg-mirror{position:absolute!important;inset:0!important;z-index:-2147483647!important;display:block!important;margin:0!important;padding:0!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;opacity:1!important;transform:none!important;animation:none!important;transition:none!important;grid-area:auto!important;flex:none!important}
.lg-mirror::before{content:"";position:absolute;inset:0;z-index:2;border-radius:inherit;box-shadow:inherit}
.lg-mirror::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit}
.lg-mirrored>.lg-mirror::after{background:rgb(var(--smoke-rgb,44 44 44)/var(--glass-smoke,${GLASS_SMOKE_FALLBACK}))!important;-webkit-mask:none!important;mask:none!important}
.lg-mirror__canvas{position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:inherit}
.lg-mirror>.lg-mirror__canvas--fixed{position:fixed;inset:auto;left:0;top:0;border-radius:0;transform-origin:0 0;will-change:transform}
`;

/** Small controls keep the CSS glass in the mirror: React writes their words in place, and a lens that small shows nothing. */
export const MIRROR_MIN = 40;
/** The largest single pane the mirror copies (CSS px²): a tall column (an engine list, an editor panel) keeps the lens. */
export const MIRROR_MAX_ONE = 4_500_000;
/** A device that takes longer than this (ms) to draw its lenses in a frame, or whose frames come late while they
 * follow a scroll, draws them at a lower resolution. */
export const SLOW_FRAME_MS = 7;
/** How far (CSS px) a pane's window-fixed canvas reaches past its sides and its top and bottom: what a frame the
 * compositor scrolls ahead of the page shows under the pane's edge (a scroll moves up to this much in one frame). */
export const OVERSCAN = { x: 16, y: 96 };
/** The entrance animations of a page's cards (draw.css .lift-in, Clips Funded's build-in): drawn where they land. */
export const ENTRANCES = new Set(["lift-move", "lift-fade", "rise", "st-rise", "st-s-rise", "st-reel-rise", "lg-page-in"]);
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
  /** whether it is on screen (a canvas WebKit dropped while it was away is drawn again when it comes back) */
  seen: boolean;
}

/**
 * Whether something round the pane (not the page itself) clips it or scrolls it: a window-fixed canvas would escape
 * that clip (a fixed box is clipped only by its own pane's clip-path, never by an overflow round it), so such a pane
 * keeps its canvas inside it, as before.
 */
export function clippedAbove(el: HTMLElement, seen?: Map<Element, ClipBox | null>): boolean {
  const doc = el.ownerDocument;
  const box = el.getBoundingClientRect();
  for (let a = el.parentElement; a && a !== doc.body && a !== doc.documentElement; a = a.parentElement) {
    // (most panes share their ancestors, .main, .shell, .app: each is read once a pass, `seen`)
    let c = seen?.get(a);
    if (c === undefined) {
      const cs = getComputedStyle(a);
      const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible" || /paint|strict|content/.test(cs.contain);
      c = clips ? { scrolls: a.scrollHeight > a.clientHeight + 1 || a.scrollWidth > a.clientWidth + 1, r: a.getBoundingClientRect() } : null;
      seen?.set(a, c);
    }
    if (!c) continue;
    if (c.scrolls) return true;
    const r = c.r;
    if (box.left < r.left - 0.5 || box.top < r.top - 0.5 || box.right > r.right + 0.5 || box.bottom > r.bottom + 0.5) return true;
  }
  return false;
}

/** What clippedAbove keeps of one clipping ancestor within a pass. */
export interface ClipBox {
  scrolls: boolean;
  r: DOMRect;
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
  const { selector, onClass = "lg-on", first, skip = () => false, mirrorSkip = () => false, shapeOf = (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => tokenShape(el, cs, w, h, true), budget = LIQUID_BUDGET, maxArea = LIQUID_MAX_AREA, layers = readPageBackdrop, quiet = [], leave = () => false } = o;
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
  /** the apps slid past each other since the panes were last drawn */
  let slid = false;

  const view = () => ({ w: window.innerWidth, h: window.innerHeight });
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

  /** the surfaces this watcher put `onClass` on itself: only those lose it here (the liquid lens may share the class,
   * and taking its class away made it put it back, and that woke this one again, frame after frame: CONTRACTS §107) */
  const mine = new WeakSet<HTMLElement>();
  const drop = (el: HTMLElement) => {
    const it = items.get(el);
    if (it) {
      items.delete(el);
      it.root.remove();
      if (it.staticPos) el.style.removeProperty("position");
      seen?.unobserve(el);
    }
    if (el.classList.contains("lg-mirrored")) el.classList.remove("lg-mirrored");
    if (mine.has(el)) {
      mine.delete(el);
      if (el.classList.contains(onClass)) el.classList.remove(onClass);
    }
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
      ready = true;
      for (const it of items.values()) it.dirty = true;
      schedule();
      place();
    });
  };

  /** Everything a pass needs to know of one chosen pane, read before any write of the pass (CONTRACTS §107). */
  const look = (el: HTMLElement, w: number, h: number, clips: Map<Element, ClipBox | null>) => {
    const cs = getComputedStyle(el);
    const shape = shapeOf(el, cs, w, h);
    if (!shape) return null;
    const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
    // (the copy is a clear magnifier, never a tint: no saturate(), so a sky stays the sky's own colour, ADR-122;
    // the surface's CSS tail still applies where the lens draws no copy)
    const tail = { ...tailOf(cs.getPropertyValue("--lg-mirror-tail")), sat: 1 };
    // (bright 1: the pane's dimming is the one grey smoke over the copy, ::after, never a second dimming here)
    const draw = { radius, band: shape.band, depth: shape.depth, mag: shape.mag, zoom: shape.zoom ?? 1, barrel: shape.barrel ?? 0, fringe: shape.fringe, spec: shape.spec, sat: tail.sat, bright: 1 };
    return { draw, staticPos: cs.position === "static", fixed: !clippedAbove(el, clips), cw: el.clientWidth, ch: el.clientHeight };
  };
  type Look = NonNullable<ReturnType<typeof look>>;

  /** Writes a chosen pane's mirror (its box, classes and canvas size); returns it when its fixed canvas is to be put. */
  const ensure = (el: HTMLElement, lk: Look | null): Item | null => {
    if (!lk) return drop(el), null;
    const { draw } = lk;
    let it = items.get(el);
    if (!it) {
      const box = document.createElement("span");
      box.className = "lg-mirror";
      box.setAttribute("aria-hidden", "true");
      const canvas = document.createElement("canvas");
      canvas.className = "lg-mirror__canvas";
      box.append(canvas);
      const sink = (gl.transfers ? canvas.getContext("bitmaprenderer") : null) ?? canvas.getContext("2d", { alpha: false });
      if (!sink) return drop(el), null;
      const staticPos = lk.staticPos;
      if (staticPos) el.style.position = "relative";
      it = { root: box, canvas, sink, look: "", fixed: false, tx: 0, ty: 0, size: "", draw, at: "", dirty: true, staticPos, seen: false };
      items.set(el, it);
      seen?.observe(el);
    }
    // (React may rewrite the surface's words, textContent, or add a child after it: put the mirror back, last)
    if (el.lastElementChild !== it.root) el.append(it.root);
    // (the classes first: each app's light for the mirror (::before) and the one grey smoke (::after) hang on
    // .lg-mirrored; all in this one task, so no frame shows the pane without its smoke)
    if (!el.classList.contains("lg-mirrored")) el.classList.add("lg-mirrored");
    if (!el.classList.contains(onClass)) {
      el.classList.add(onClass);
      mine.add(el);
    }
    const lookKey = JSON.stringify(draw);
    if (it.look !== lookKey) {
      it.look = lookKey;
      it.draw = draw;
      it.dirty = true;
    }
    // The canvas is fixed to the window, the pane its clip (§63 G12): when the browser scrolls the page on its own
    // thread, ahead of this script, the pane slides over a still picture, as a lens over a photo, instead of carrying
    // its picture along until it is drawn again. A pane inside a clip or scroller of its own keeps its canvas in it.
    const fixed = lk.fixed;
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
    const mx = fixed ? 2 * OVERSCAN.x : 0;
    const my = fixed ? 2 * OVERSCAN.y : 0;
    const cw = Math.max(1, Math.round((lk.cw + mx) * scale));
    const ch = Math.max(1, Math.round((lk.ch + my) * scale));
    // (a hidden surface, the other app's at rest, keeps its last picture: back on screen it is there at once)
    if (lk.cw && lk.ch && (it.canvas.width !== cw || it.canvas.height !== ch)) {
      it.canvas.width = cw;
      it.canvas.height = ch;
      it.dirty = true;
    }
    // (a fixed canvas lies over its pane from the start, even off screen where it is not drawn yet: put after this
    // pass's writes, all in one read)
    return fixed && lk.cw && lk.ch ? it : null;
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
    // (only the drawing counts towards a slow frame)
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
      let area = box;
      if (it.fixed && cr) area = putFixed(it, box, cr);
      // (the lens lights its rim everywhere and dims nowhere: the pane's dimming is the one grey smoke)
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
  // (something scrolls: the panes are drawn where they are in that very frame; the smoke is one fixed grey, nothing to lay)
  const onScroll = () => place();
  let landTimer = 0;
  const PAINT_ONLY = new Set(["color", "background-color", "border-color", "box-shadow", "text-shadow", "outline-color", "fill", "stroke", "text-decoration-color", "caret-color"]);
  const onMotion = (e: Event) => {
    const t = e.target as Element | null;
    // (the mirror's own parts never move the page: nothing to read again)
    if (t?.classList?.contains("lg-mirror")) return;
    const prop = (e as TransitionEvent).propertyName;
    // (a colour easing, a hover's light, moves nothing: nothing to read again)
    if (prop && (prop.startsWith("--") || PAINT_ONLY.has(prop))) return;
    const ended = e.type === "transitionend" || e.type === "animationend" || e.type === "animationcancel";
    // A page's cards lifting into place are drawn once where they land, never frame by frame: the lift is short and
    // small, and following it kept the main thread busy through the whole arrival (CONTRACTS §107). Sheets, drags and
    // scrolling are still followed.
    if (ENTRANCES.has((e as AnimationEvent).animationName)) {
      // (the cards land one after another: drawn once, after the last)
      if (ended) {
        clearTimeout(landTimer);
        landTimer = window.setTimeout(redraw, 60);
      }
      return;
    }
    movingUntil = performance.now() + 900;
    // When something has finished moving (a lift, a font, the dock unfolding), the panes are looked at again.
    if (ended) schedule();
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
    // (only when it really scrolls: a column with overflow:auto whose content fits, Settings' folders, keeps the lens)
    const scrolls = (el: HTMLElement) => {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`)) return false;
      return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    };
    // (and a <details>: closed, it hides every child but its summary, the canvas too)
    // Every read of the pass first (the skips, the boxes, the clips round each pane, its tokens), then every write (the
    // classes, the canvases, their places): a write between two reads makes the browser lay the page out again, once
    // per pane, which was most of a tab change on a phone (CONTRACTS §107).
    const all = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => !skip(el) && !mirrorSkip(el) && el.tagName !== "DETAILS" && !scrolls(el));
    const surfaces = first ? [...all.filter((el) => el.matches(first)), ...all.filter((el) => !el.matches(first))] : all;
    const inList = new Set(surfaces);
    const gone = Array.from(sizes.keys()).filter((el) => !inList.has(el) || !el.isConnected);
    for (const el of gone) {
      sizer.unobserve(el);
      sizes.delete(el);
    }
    for (const el of surfaces) if (!sizes.has(el)) sizer.observe(el);
    // (no backdrop to copy, and none being drawn: nothing to wait for)
    if (!ready) {
      for (const el of gone) drop(el);
      return onSettled(!inflight && !frame && !sliding() && surfaces.every((el) => sizes.has(el)));
    }
    const listed = surfaces.filter((el) => sizes.has(el)).map((el) => ({ el, ...sizes.get(el)! }));
    // The budget goes to what is on screen first (then within a screen of it), after the `first` group, in page order
    // within each: a long list below the fold never takes the lens from a pane in view (§63 G14, one grey everywhere).
    const vh = innerHeight;
    const rank = (el: HTMLElement) => {
      if (first && el.matches(first)) return 0;
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < vh) return 1;
      return r.bottom > -vh && r.top < 2 * vh ? 2 : 3;
    };
    const ranks = new Map(listed.map((i) => [i.el, rank(i.el)]));
    const ordered = listed.map((i, n) => ({ i, n })).sort((a, b) => ranks.get(a.i.el)! - ranks.get(b.i.el)! || a.n - b.n).map((x) => x.i);
    // (a canvas copy costs far less than a CPU filter, so a tall pane is not left out by the filter's own size cap; the
    // budget and the area cap still hold)
    const chosen = new Set(pickLiquid(ordered.filter((i) => i.w >= MIRROR_MIN && i.h >= MIRROR_MIN), view(), budget, maxArea, MIRROR_MAX_ONE));
    const clips = new Map<Element, ClipBox | null>();
    const looks = new Map(listed.filter((i) => chosen.has(i.el)).map((i) => [i.el, look(i.el, i.w, i.h, clips)] as const));
    // (the writes)
    for (const el of gone) drop(el);
    const toPut: [Item, HTMLElement][] = [];
    for (const { el } of listed) {
      if (!chosen.has(el)) {
        drop(el);
        continue;
      }
      const it = ensure(el, looks.get(el) ?? null);
      if (it) toPut.push([it, el]);
    }
    // (then the new places of the fixed canvases: one read of every box, then the transforms)
    const boxes = toPut.map(([it, el]) => {
      const r = el.getBoundingClientRect();
      return [it, { x: r.left + el.clientLeft, y: r.top + el.clientTop, w: el.clientWidth, h: el.clientHeight }, it.canvas.getBoundingClientRect()] as const;
    });
    for (const [it, box, cr] of boxes) putFixed(it, box, cr);
    place();
    // (each chosen pane made or left out in this very pass, and every one on screen drawn by place: settled unless a
    // pass is to come, a picture is being drawn, the apps slide or the GPU context is lost)
    onSettled(!frame && !inflight && !stopped && ready && !sliding() && !gl.lost() && surfaces.every((el) => sizes.has(el)));
  };
  function schedule() {
    if (!frame && !stopped) frame = requestAnimationFrame(settle);
  }

  const quietSet = new Set(quiet);
  /** the lens's own parts (its box and canvas) and the liquid lens's filters: never a change of the page */
  const lensPart = (n: Node) => {
    const e = (n.nodeType === 1 ? n : n.parentElement) as Element | null;
    return !!e && (e.classList.contains("lg-mirror") || e.closest(".lg-mirror, svg.lg-defs") !== null);
  };
  /** whether added or removed nodes hold a glass surface (else only the panes' places may have moved) */
  const holdsGlass = (n: Node) => n.nodeType === 1 && ((n as Element).matches(selector) || (n as Element).querySelector(selector) !== null);
  const changes = new MutationObserver((records) => {
    // (a part shown again, an app pane coming back: WebKit rebuilt its layers and dropped the canvases' pictures)
    if (rebuildsLayers(records)) for (const it of items.values()) it.dirty = true;
    // Only what changes the page calls for a pass: never the lens's own parts and class writes, never the liquid lens's
    // (its class, its filters), so the two watchers never wake each other up frame after frame (CONTRACTS §107).
    const diffs = classChanges(records);
    const loud = records.filter((r) => {
      if (leave(r)) return false;
      if (r.type === "childList") return !lensPart(r.target) && ![...r.addedNodes, ...r.removedNodes].every(lensPart);
      if (r.attributeName !== "class") return true;
      if (lensPart(r.target)) return false;
      const d = diffs.get(r.target as Element);
      if (!d) return true;
      const held = items.has(r.target as HTMLElement);
      const own = (c: string) => quietSet.has(c) || (held && d.added.includes(c) && (c === "lg-mirrored" || c === onClass));
      return ![...d.added, ...d.removed].every(own);
    });
    if (!loud.length) return;
    // Words and parts with no glass in them (a list's rows filling in) only move the panes: they are drawn where they
    // are now, without a whole pass (CONTRACTS §107). (A pane's own children changing puts its mirror back last: a pass.)
    const glassMoved = loud.some((r) => r.type !== "childList" || items.has(r.target as HTMLElement) || [...r.addedNodes, ...r.removedNodes].some(holdsGlass));
    if (!glassMoved) return redraw();
    // (a part of the page added or removed, or a re-render that wrote a pane's class without its copy: not settled until
    // a pass has looked at it)
    if (loud.some((r) => (r.type === "childList" ? true : r.attributeName === "class" && items.has(r.target as HTMLElement) && !(r.target as HTMLElement).classList.contains("lg-mirrored")))) onSettled(false);
    schedule();
  });
  changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"], attributeOldValue: true });
  // The backdrop's look lives on <html>, on Clip Factory's backdrop and on Clips Funded's page (a new look, picture or
  // colours draws the copy again).
  const looks = new MutationObserver((records) => {
    // (the page's own lens-ready mark, lib/lensReady.ts, is no new look)
    if (records.some((r) => r.attributeName !== "data-lens-ready")) schedule();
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
    clearTimeout(landTimer);
    changes.disconnect();
    looks.disconnect();
    sizer.disconnect();
    removeEventListener("resize", resized);
    offBack();
    seen?.disconnect();
    document.removeEventListener("scroll", onScroll, { capture: true });
    for (const t of MOTION) document.removeEventListener(t, onMotion, { capture: true });
    for (const el of Array.from(items.keys())) drop(el);
    gl.dispose();
  }
  return stop;
}
