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
//                        clipped to its rounded box. It takes the surface's own background and
//                        inner light (inherit) and lays them above the canvas (::after the tint, ::before the inner
//                        light), the tint only where something is read or tapped (the scrim, lib/glassScrim.ts, as
//                        --lg-scrim): under every word the veil holds exactly as over the backdrop, and everywhere else
//                        the surface is clear glass, its backdrop bent and bright.
//   .lg-mirror__canvas   the bent backdrop, at up to 2 canvas px per CSS px (lower on a device that falls behind).
//
// Following the page: a surface is drawn again only when it moved, changed size or the backdrop changed. A scroll
// event comes just before its frame is drawn, so a card that scrolls is drawn where it is in that very frame; a sheet
// sliding in is followed frame by frame until its transition ends; a fixed bar is never drawn again. The living
// backdrop's slow drift is caught up every few seconds while nothing moves.
//
// The desktop behind the window (See-through in the app) is not part of the page: nothing to copy, no lens (§60 L10).
// No canvas, no WebGL, a lost context: every surface keeps its CSS glass (tint, lit bevel, no blur).

import { readPageBackdrop, layersKey, type MirrorLayer } from "./glassMirror.ts";
import { rasterBackdrop } from "./backdropRaster.ts";
import { drawScrim, insideMarks, readMarks, scrimSvg, type Mark } from "./glassScrim.ts";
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

/** The mirror's own rules (one copy on the page, shared by both apps). */
export const MIRROR_CSS = `
.lg-mirrored{isolation:isolate;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.lg-mirror{position:absolute;inset:0;z-index:-2147483647;display:block;border-radius:inherit;overflow:hidden;pointer-events:none;background:inherit;box-shadow:inherit;clip-path:border-box}
.lg-mirrored>.lg-mirror{position:absolute!important;inset:0!important;z-index:-2147483647!important;display:block!important;margin:0!important;padding:0!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;opacity:1!important;transform:none!important;animation:none!important;transition:none!important;grid-area:auto!important;flex:none!important}
.lg-mirror::before{content:"";position:absolute;inset:0;z-index:2;border-radius:inherit;box-shadow:inherit}
.lg-mirror::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;background:inherit;-webkit-mask:var(--lg-scrim,linear-gradient(#000,#000)) 0 0/100% 100% no-repeat;mask:var(--lg-scrim,linear-gradient(#000,#000)) 0 0/100% 100% no-repeat}
.lg-mirror__canvas{position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:inherit}
`;

/** Small controls keep the CSS glass in the mirror: React writes their words in place, and a lens that small shows nothing. */
export const MIRROR_MIN = 40;
/** A device that takes longer than this (ms) to draw its lenses in a frame, or whose frames come late while they
 * follow a scroll, draws them at a lower resolution. */
export const SLOW_FRAME_MS = 7;
/** A pane's scrim is drawn at most this often (ms): words that tick or stream in never redraw it every frame. */
export const SCRIM_EVERY = 150;
/** Words that change in place and grow past their plate (a count going from 9 to 10) are laid sooner, at most this
 * often (ms): a count that ticks every frame never redraws the scrim every frame. */
export const SCRIM_TEXT_EVERY = 100;
/** Longest a pane keeps its whole tint for rows that move inside it (ms), should a move's end never be heard. */
export const SCRIM_HOLD_MAX = 3000;
/** How often the living backdrop's drift is caught up while nothing moves (ms). */
export const DRIFT_EVERY = 6000;

interface Item {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  sink: ImageBitmapRenderingContext | CanvasRenderingContext2D;
  look: string;
  draw: { radius: number; band: number; depth: number; mag: number; zoom: number; barrel: number; fringe: number; spec: number; sat: number; bright: number };
  at: string;
  dirty: boolean;
  staticPos: boolean;
  /** where the surface keeps its tint (lib/glassScrim.ts), and whether its content changed since it was drawn */
  scrim: HTMLCanvasElement | null;
  scrimDirty: boolean;
  scrimUrl: string;
  /** when the scrim was last drawn (it is drawn at most every SCRIM_EVERY ms: words that tick, a reply streaming in) */
  scrimAt: number;
  /** something in it sticks while the page scrolls (position: sticky): its scrim follows the scroll */
  sticky: boolean;
  /** the marks its scrim was last drawn for (null: its whole tint) */
  marks: Mark[] | null;
  /** words that changed in place since then */
  texts: Set<Node>;
  /** what moves inside it now (a row lifting in): while anything does, it keeps its whole tint */
  moving: Map<Element, Set<string>>;
  movingAt: number;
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
  const { selector, onClass = "lg-on", first, skip = () => false, mirrorSkip = () => false, shapeOf = (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => tokenShape(el, cs, w, h, true), budget = LIQUID_BUDGET, maxArea = LIQUID_MAX_AREA, layers = readPageBackdrop } = o;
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
  let scrimTimer = 0;

  const view = () => ({ w: window.innerWidth, h: window.innerHeight });

  const drop = (el: HTMLElement) => {
    const it = items.get(el);
    if (it) {
      items.delete(el);
      it.root.remove();
      if (it.staticPos) el.style.removeProperty("position");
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
    const draw = { radius, band: shape.band, depth: shape.depth, mag: shape.mag, zoom: shape.zoom ?? 1, barrel: shape.barrel ?? 0, fringe: shape.fringe, spec: shape.spec, sat: tail.sat, bright: tail.bright };
    const look = JSON.stringify(draw);
    let it = items.get(el);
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
      it = { root: box, canvas, sink, look: "", draw, at: "", dirty: true, staticPos, scrim: null, scrimDirty: true, scrimUrl: "", scrimAt: -Infinity, sticky: false, marks: null, texts: new Set(), moving: new Map(), movingAt: 0 };
      items.set(el, it);
    }
    // (React may rewrite the surface's words, textContent, or add a child after it: put the mirror back, last)
    if (el.lastElementChild !== it.root) el.append(it.root);
    if (!el.classList.contains("lg-mirrored")) el.classList.add("lg-mirrored");
    if (!el.classList.contains(onClass)) el.classList.add(onClass);
    const cw = Math.max(1, Math.round(el.clientWidth * scale));
    const ch = Math.max(1, Math.round(el.clientHeight * scale));
    // (a hidden surface, the other app's at rest, keeps its last picture: back on screen it is there at once)
    if (el.clientWidth && el.clientHeight && (it.canvas.width !== cw || it.canvas.height !== ch)) {
      it.canvas.width = cw;
      it.canvas.height = ch;
      it.dirty = true;
      it.scrimDirty = true;
    }
    if (it.scrimDirty && el.clientWidth && el.clientHeight) {
      const now = performance.now();
      let wait = it.scrimAt + SCRIM_EVERY - now;
      // (words that changed in place and no longer fit their plates are laid sooner, never more often than
      // SCRIM_TEXT_EVERY; words that still fit wait for the usual turn)
      if (wait > 0 && it.texts.size && !insideMarks(el, it.marks, it.texts)) wait = Math.min(wait, it.scrimAt + SCRIM_TEXT_EVERY - now);
      if (wait > 0) {
        if (!scrimTimer) scrimTimer = window.setTimeout(() => ((scrimTimer = 0), schedule()), wait);
      } else rescrim(el, it);
    }
    if (it.look !== look) {
      it.look = look;
      it.draw = draw;
      it.dirty = true;
    }
  };

  /** Where the surface keeps its tint: under what is read or tapped (lib/glassScrim.ts). */
  const rescrim = (el: HTMLElement, it: Item) => {
    it.scrimDirty = false;
    it.scrimAt = performance.now();
    it.texts.clear();
    it.sticky = Array.from(el.querySelectorAll<HTMLElement>("*")).some((c) => getComputedStyle(c).position === "sticky");
    for (const m of Array.from(it.moving.keys())) if (!m.isConnected || !el.contains(m)) it.moving.delete(m);
    if (it.moving.size && it.scrimAt - it.movingAt > SCRIM_HOLD_MAX) it.moving.clear();
    // (a pane with something sticky in it keeps its whole tint: what sticks moves under it with every scroll, and its
    // words must never land, even for a frame, on the clear glass and its rim light; so does a pane while rows move
    // inside it, a row lifting in)
    const marks = it.sticky || it.moving.size ? null : readMarks(el);
    it.marks = marks;
    const scrim = drawScrim(document, el.clientWidth, el.clientHeight, marks, it.scrim ?? undefined);
    if (!scrim) return;
    it.scrim = scrim;
    // (the tint's mask is the same scrim as an SVG picture: no PNG encoded on the page's thread for every new scrim)
    const url = scrimSvg(el.clientWidth, el.clientHeight, marks);
    if (url !== it.scrimUrl) {
      it.scrimUrl = url;
      it.root.style.setProperty("--lg-scrim", url);
    }
    it.dirty = true;
  };

  /** Draws every surface that moved, changed or is new: every box read first, then the drawing. */
  function place() {
    if (!ready || stopped || sliding()) return;
    if (gl.lost()) return remake();
    const v = view();
    const boxes: [Item, HTMLElement, DOMRect][] = [];
    for (const [el, it] of items) boxes.push([it, el, el.getBoundingClientRect()]);
    const t0 = performance.now();
    let drew = 0;
    for (const [it, el, r] of boxes) {
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > v.h || r.left > v.w) continue;
      const x = r.left + el.clientLeft;
      const y = r.top + el.clientTop;
      const at = `${x.toFixed(2)},${y.toFixed(2)},${el.clientWidth},${el.clientHeight}`;
      if (!it.dirty && at === it.at) continue;
      it.at = at;
      it.dirty = false;
      gl.draw(it.canvas, { x, y, w: el.clientWidth, h: el.clientHeight, ...it.draw }, it.sink, it.scrim);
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
      const late = (gaps.length >= 8 && gap > frameGap * 1.6) || now - t0 > SLOW_FRAME_MS;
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
  const onScroll = (e: Event) => {
    // Something scrolls inside a pane. Rows that scroll (overflow auto or scroll) lie on one plate, their box at full
    // tint (lib/glassScrim.ts): nothing to lay again. Anything else a script scrolls (a box that cuts off its overflow)
    // moved its words: its scrim is laid again at once, or a word would slide onto the clear glass.
    const t = e.target as Element | null;
    const host = t && t.nodeType === 1 ? (t.closest(".lg-mirrored") as HTMLElement | null) : null;
    const it = host && host !== t ? items.get(host) : undefined;
    if (it && !/(auto|scroll)/.test(`${getComputedStyle(t!).overflowX} ${getComputedStyle(t!).overflowY}`)) {
      it.scrimDirty = true;
      it.scrimAt = -Infinity;
      schedule();
    }
    place();
  };
  /** A row that moves into place inside a pane (a finite animation of its transform): the pane keeps its whole tint
   * until it lands, then lays its plates at once. A spinner (an endless one) or a fade never holds it. */
  const moves = (t: Element, name: string): boolean => {
    const anims = typeof t.getAnimations === "function" ? t.getAnimations() : [];
    return anims.some((a) => {
      if ((a as CSSAnimation).animationName !== name || !a.effect) return false;
      if (a.effect.getComputedTiming().iterations === Infinity) return false;
      const frames = (a.effect as KeyframeEffect).getKeyframes?.() ?? [];
      return frames.some((k) => "transform" in k || "translate" in k || "scale" in k || "rotate" in k);
    });
  };
  const onMotion = (e: Event) => {
    movingUntil = performance.now() + 900;
    const t = e.target as Element | null;
    const host = t?.closest?.(".lg-mirrored") as HTMLElement | null;
    const it = host && host !== t ? items.get(host) : undefined;
    // A row starts moving inside a pane: its whole tint at once, until the row lands.
    if (e.type === "animationstart" && it && t && moves(t, (e as AnimationEvent).animationName)) {
      if (!it.moving.size) {
        it.movingAt = performance.now();
        it.scrimDirty = true;
        it.scrimAt = -Infinity;
      }
      const names = it.moving.get(t) ?? new Set<string>();
      names.add((e as AnimationEvent).animationName);
      it.moving.set(t, names);
      schedule();
    }
    // When something has finished moving (a lift, a font, the dock unfolding), the panes around it lay their scrim again.
    if (e.type === "transitionend" || e.type === "animationend" || e.type === "animationcancel") {
      const names = it && t ? it.moving.get(t) : undefined;
      if (it && t && names?.delete((e as AnimationEvent).animationName)) {
        if (!names.size) it.moving.delete(t);
        if (!it.moving.size) it.scrimAt = -Infinity;
      }
      if (host && items.has(host)) items.get(host)!.scrimDirty = true;
      else if (t?.closest?.(".ws-dock, .ws-switch-host, .sidebar")) for (const i of items.values()) i.scrimDirty = true;
      schedule();
    }
    follow();
  };
  const onFonts = () => {
    for (const it of items.values()) it.scrimDirty = true;
    schedule();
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
    // A surface whose content changed lays its scrim again (never for the lens's own parts).
    for (const r of records) {
      const own = r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every((n) => (n as Element).classList?.contains("lg-mirror"));
      if (own) continue;
      const t = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      const host = t?.closest(".lg-mirrored") as HTMLElement | null;
      const it = host ? items.get(host) : undefined;
      if (!it) continue;
      it.scrimDirty = true;
      // (words that change in place, a counter or a status: laid sooner only when they outgrow their plates)
      if (r.type === "characterData") it.texts.add(r.target);
    }
    schedule();
  });
  changes.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  // The backdrop's look lives on <html>, on Clip Factory's backdrop and on Clips Funded's page (a new look, picture or
  // colours draws the copy again).
  const looks = new MutationObserver(schedule);
  looks.observe(document.documentElement, { attributes: true });
  for (const el of Array.from(document.querySelectorAll(".backdrop, [data-own-glass]"))) looks.observe(el, { attributes: true, childList: true });
  addEventListener("resize", schedule);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  const MOTION = ["transitionrun", "animationstart", "transitionend", "animationend", "animationcancel"] as const;
  for (const t of MOTION) document.addEventListener(t, onMotion, { capture: true, passive: true });
  document.fonts?.addEventListener?.("loadingdone", onFonts);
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
    document.fonts?.removeEventListener?.("loadingdone", onFonts);
    if (scrimTimer) clearTimeout(scrimTimer);
    for (const el of Array.from(items.keys())) drop(el);
    gl.dispose();
  }
  return stop;
}
