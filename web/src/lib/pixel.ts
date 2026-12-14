// Pixel moments (docs/CONTRACTS.md §79, ADR-144): the low-res look of a stream overlay, used only at a win, an
// arrival or a delete, never on chrome, scroll, hover, loading or a page change.
//
// One shared canvas (.pixel-layer, styles/pixel.css) is laid over the page while something plays and removed when
// nothing does. Its backing store is the window's size divided by one cell (4 px), scaled back up with
// `image-rendering: pixelated`, so every square it draws is a whole number of 4 px cells on the page grid. It is a
// fixed overlay on document.body, never inside a glass element, so the magnifier glass is never asked to look at it.
//
// Three things draw on it:
// - pixelBurst: squares of 1 to 2 cells fly out of a point and twinkle out cell by cell (the win).
// - cropMarks: four L-brackets, the clip maker's 9:16 crop frame, snap around an element ("arrive", "fire", "fold").
// - pixelDissolve / pixelReturn: an element crumbles into 8 px blocks while it is swept off, and steps back on Undo.
//
// Every one returns at once under calm motion (both switches) and while Clips Funded is on screen (clipsHidden). The
// time only runs while the page is visible, so a hidden tab never jumps to the end. Nothing reads pixels back.
import { clipsHidden } from "../app/shell.ts";
import { CONFETTI_COLORS, piecePlace, STEP_MS } from "./confetti.ts";
import { calmNow, easeFade, easeMove } from "./drawIn.tsx";
import { prefersReducedMotion } from "./prefs.ts";

/** One pixel cell in CSS px: the 4 px page grid (--px-cell). */
export const PX_CELL = 4;
/** One pixel-art frame (--px-frame): pixel art steps at 15 fps; UI transforms still run every frame. */
export const PX_FRAME_MS = 66;
/** The whole win beat (--t-celebrate): the burst's life. */
export const PX_LIFE_MS = 1400;
/** --t-move: the dissolve's own sweep. */
export const PX_SWEEP_MS = 360;
/** --ease-settle, for WAAPI. */
export const EASE_SETTLE = "cubic-bezier(0.16, 1, 0.3, 1)";

export type MarkMode = "arrive" | "fire" | "fold";

/** Calm motion: the app's own switch (html.reduce-motion), the saved setting or the system's. */
export function pixelCalm(): boolean {
  return calmNow() || prefersReducedMotion();
}

const off = (): boolean => typeof document === "undefined" || clipsHidden() || pixelCalm();

/* ---------- The shared layer ---------- */

/** Draws one frame at `t` ms since the effect started; returns false when it is over. */
type Effect = (ctx: CanvasRenderingContext2D, t: number) => boolean;

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

let layer: Layer | null = null;
/** Each effect with its start on the clock and what to do if the layer is dropped before it ends. */
const effects = new Map<Effect, { start: number; drop?: () => void }>();
let raf = 0;
/** The most one frame moves the clock: slow frames keep real time, a long stall does not skip to the end. */
const MAX_STEP_MS = 250;
/** A promise never waits on frames alone: it also resolves this long after it was due. */
const BACKSTOP_MS = 300;
let clock = 0;
let last = 0;

function ensureLayer(): Layer | null {
  if (layer?.canvas.isConnected) return layer;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  canvas.width = Math.max(1, Math.ceil(window.innerWidth / PX_CELL));
  canvas.height = Math.max(1, Math.ceil(window.innerHeight / PX_CELL));
  // Exactly one cell per backing pixel (never 100vw / 100vh, which a phone's toolbars stretch off the grid).
  canvas.style.width = `${canvas.width * PX_CELL}px`;
  canvas.style.height = `${canvas.height * PX_CELL}px`;
  canvas.className = "pixel-layer";
  canvas.setAttribute("aria-hidden", "true");
  ctx.imageSmoothingEnabled = false;
  document.body.appendChild(canvas);
  layer = { canvas, ctx };
  return layer;
}

function teardown(): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  last = 0;
  // Anything still waiting (a promise, the marks queue) is let go, so a caller never waits on a dropped layer.
  const dropped = [...effects.values()];
  effects.clear();
  layer?.canvas.remove();
  layer = null;
  for (const e of dropped) e.drop?.();
}

function tick(now: number): void {
  raf = 0;
  const l = layer;
  if (!l || !l.canvas.isConnected) {
    teardown();
    return;
  }
  // A hidden page holds the clock; a long gap (coming back to the tab, a stalled frame) counts as a short one.
  const dt = last ? Math.min(now - last, MAX_STEP_MS) : 0;
  last = now;
  if (!document.hidden) clock += dt;
  l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
  for (const [effect, { start }] of effects) if (!effect(l.ctx, clock - start)) effects.delete(effect);
  if (effects.size) raf = requestAnimationFrame(tick);
  else teardown();
}

function addEffect(effect: Effect, drop?: () => void): boolean {
  if (!ensureLayer()) return false;
  effects.set(effect, { start: clock, drop });
  if (!raf) {
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  return true;
}

const cell = (px: number): number => Math.round(px / PX_CELL);
const frameOf = (t: number): number => Math.floor(t / PX_FRAME_MS);

/* ---------- pixelBurst ---------- */

interface Square {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  spin: number;
  w: number;
  h: number;
  color: string;
  /** Where in its life (0.8..1) this square twinkles out. */
  out: number;
  seed: number;
}

/**
 * A burst of pixel squares (1 to 2 cells) from a point: the same closed-form throw as the ribbon confetti, every
 * position snapped to the 4 px grid, turning in quarter turns, gone after --t-celebrate (the last fifth twinkles out
 * cell by cell). Skipped under calm motion and while Clips Funded is on screen.
 */
export function pixelBurst(origin?: { x: number; y: number }, amount = 60): void {
  if (off()) return;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const ox = origin?.x ?? W / 2;
  const oy = origin?.y ?? H / 3;
  const squares: Square[] = Array.from({ length: Math.max(0, Math.round(amount)) }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const speed = 4 + Math.random() * 8;
    const big = Math.random() < 0.35;
    return {
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: 0,
      spin: (Math.random() - 0.5) * 0.3,
      w: big ? 2 : 1,
      h: big || Math.random() < 0.5 ? 2 : 1,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
      out: 0.8 + Math.random() * 0.2,
      seed: i,
    };
  });
  addEffect((ctx, t) => {
    if (t >= PX_LIFE_MS) return false;
    const life = t / PX_LIFE_MS;
    const frame = frameOf(t);
    const steps = t / STEP_MS;
    for (const s of squares) {
      if (life >= s.out) continue;
      // The last fifth: every square blinks on its own beat before it goes.
      if (life > 0.8 && (frame + s.seed) % 2 === 1) continue;
      const at = piecePlace(s, steps);
      const quarter = Math.floor(Math.abs(at.r) / (Math.PI / 2)) % 2 === 1;
      ctx.fillStyle = s.color;
      ctx.fillRect(cell(at.x), cell(at.y), quarter ? s.h : s.w, quarter ? s.w : s.h);
    }
    return true;
  });
}

/* ---------- cropMarks ---------- */

const BONE = "rgb(239 231 218 / 0.9)";
const ARM = 3;
const OUTSET = 1;
/** How far further out "fire" starts: one arm, so the close is seen. */
const FIRE_FROM = ARM;

interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** An element's rect in whole cells, inclusive, one cell outside it. */
function boxOf(el: Element): Box | null {
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  return {
    l: Math.floor(rect.left / PX_CELL) - OUTSET,
    t: Math.floor(rect.top / PX_CELL) - OUTSET,
    r: Math.ceil(rect.right / PX_CELL) - 1 + OUTSET,
    b: Math.ceil(rect.bottom / PX_CELL) - 1 + OUTSET,
  };
}

/** The four brackets of a box, `out` cells further out; arms shrink so two never meet. */
function drawMarks(ctx: CanvasRenderingContext2D, box: Box, out: number, alpha = 1): void {
  const l = box.l - out;
  const t = box.t - out;
  const r = box.r + out;
  const b = box.b + out;
  const arm = Math.max(1, Math.min(ARM, Math.floor((r - l + 1) / 2), Math.floor((b - t + 1) / 2)));
  ctx.globalAlpha = alpha;
  ctx.fillStyle = BONE;
  for (const [x, y, dx, dy] of [
    [l, t, 1, 1],
    [r, t, -1, 1],
    [l, b, 1, -1],
    [r, b, -1, -1],
  ] as const) {
    ctx.fillRect(dx > 0 ? x : x - arm + 1, y, arm, 1);
    ctx.fillRect(x, dy > 0 ? y : y - arm + 1, 1, arm);
  }
  ctx.globalAlpha = 1;
}

let marksBusy = false;
let marksQueued: (() => void) | null = null;

function marksDone(): void {
  marksBusy = false;
  const next = marksQueued;
  marksQueued = null;
  next?.();
}

/** Frames of each mode: until the promise resolves, and until the set is gone. */
const MARK_FRAMES: Record<MarkMode, { resolve: number; end: number }> = {
  arrive: { resolve: 7, end: 7 },
  fire: { resolve: 6, end: 9 },
  fold: { resolve: 8, end: 8 },
};

function playMarks(el: Element, mode: MarkMode, resolve: () => void): void {
  const first = el.isConnected ? boxOf(el) : null;
  if (!first) {
    resolve();
    marksDone();
    return;
  }
  let box: Box = first;
  marksBusy = true;
  let resolved = false;
  const { resolve: at, end } = MARK_FRAMES[mode];
  setTimeout(() => {
    if (resolved) return;
    resolved = true;
    resolve();
  }, at * PX_FRAME_MS + BACKSTOP_MS);
  const started = addEffect((ctx, t) => {
    const f = frameOf(t);
    if (f >= at && !resolved) {
      resolved = true;
      resolve();
    }
    if (f >= end) {
      marksDone();
      return false;
    }
    // "fire" follows its button while the page moves under it (Review's Upload: the card leaves and Uploaded just now
    // grows above it); once the button is gone the marks stay where it last was.
    if (mode === "fire" && el.isConnected) box = boxOf(el) ?? box;
    if (mode === "arrive") {
      // From one cell out, in over 4 frames, hold 2, a last half-lit step out, gone.
      if (f < 2) drawMarks(ctx, box, 1);
      else if (f < 6) drawMarks(ctx, box, 0);
      else drawMarks(ctx, box, 1, 0.5);
    } else if (mode === "fire") {
      // From further out, closing in on --ease-move over 6 frames; it holds while the burst goes, then blinks out.
      if (f < 6) drawMarks(ctx, box, Math.round(FIRE_FROM * (1 - easeMove(f / 5))));
      else if (f < 8) drawMarks(ctx, box, 0);
    } else {
      // Fold: the brackets slide in toward the middle while the content leaves, then blink out.
      if (f < 6) {
        const p = easeMove(f / 5) * 0.5;
        const w = box.r - box.l;
        const h = box.b - box.t;
        const dx = Math.round(w * p * 0.5);
        const dy = Math.round(h * p * 0.5);
        drawMarks(ctx, { l: box.l + dx, t: box.t + dy, r: box.r - dx, b: box.b - dy }, 0);
      } else if (f === 6) {
        const dx = Math.round((box.r - box.l) * 0.125);
        const dy = Math.round((box.b - box.t) * 0.125);
        drawMarks(ctx, { l: box.l + dx, t: box.t + dy, r: box.r - dx, b: box.b - dy }, 0, 0.5);
      }
    }
    return true;
  }, () => {
    if (!resolved) {
      resolved = true;
      resolve();
    }
    marksDone();
  });
  if (!started) {
    resolve();
    marksDone();
  }
}

/**
 * Pixel crop marks around an element. "arrive" frames a newly arrived card (~460 ms); "fire" closes in on a button
 * and resolves the moment it has closed (the caller bursts then); "fold" closes toward the middle while an item
 * leaves. At most one set is on screen: a call while one plays waits its turn, and any more are dropped (they
 * resolve at once). Resolves at once under calm motion and while Clips Funded is on screen.
 */
export function cropMarks(el: Element | null, mode: MarkMode): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!el || off()) {
      resolve();
      return;
    }
    if (!marksBusy) {
      playMarks(el, mode, resolve);
      return;
    }
    if (marksQueued) {
      resolve();
      return;
    }
    marksQueued = () => (off() ? (resolve(), marksDone()) : playMarks(el, mode, resolve));
  });
}

/* ---------- pixelDissolve / pixelReturn ---------- */

/** The 4×4 Bayer matrix: the order the blocks step out in, evenly spread at every step. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;
/** Blocks are 2×2 cells (8 px); never more than 1200 cells (300 blocks) at once. */
const BLOCK = 2;
const MAX_BLOCKS = 300;
const SMOKE = "rgb(44 44 44 / 0.9)";
const RIM = "rgb(239 231 218 / 0.55)";
const DISSOLVE_FRAMES = 7;

interface Block {
  x: number;
  y: number;
  /** 0..1: when it steps (Bayer order). */
  rank: number;
}

function blocksOf(el: Element): Block[] {
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return [];
  const x0 = Math.floor(rect.left / PX_CELL);
  const y0 = Math.floor(rect.top / PX_CELL);
  const cols = Math.max(1, Math.ceil(rect.width / PX_CELL / BLOCK));
  const rows = Math.max(1, Math.ceil(rect.height / PX_CELL / BLOCK));
  // A big card keeps an even dither of its blocks (the lowest Bayer levels, on every `step`-th block for a very big
  // one), so it never draws more than 300.
  const step = Math.max(1, Math.ceil(Math.sqrt((cols * rows) / (16 * MAX_BLOCKS))));
  const sub = Math.ceil(cols / step) * Math.ceil(rows / step);
  const levels = Math.max(1, Math.min(16, Math.floor((16 * MAX_BLOCKS) / sub)));
  const out: Block[] = [];
  for (let j = 0; j < rows; j += step)
    for (let i = 0; i < cols; i += step) {
      const b = BAYER[((j / step) % 4) * 4 + ((i / step) % 4)]!;
      if (b < levels) out.push({ x: x0 + i * BLOCK, y: y0 + j * BLOCK, rank: (b + 0.5) / levels });
    }
  return out.slice(0, MAX_BLOCKS);
}

function drawBlock(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = SMOKE;
  ctx.fillRect(x, y, BLOCK, BLOCK);
  // The light comes from above: the top-left cell is the bone rim.
  ctx.fillStyle = RIM;
  ctx.fillRect(x, y, 1, 1);
}

const SWEEP: Record<"left" | "right" | "down", { x: number; y: number; transform: string }> = {
  left: { x: -4, y: 0, transform: "translateX(calc(-1 * var(--d-sweep, 16px))) scale(0.98)" },
  right: { x: 4, y: 0, transform: "translateX(var(--d-sweep, 16px)) scale(0.98)" },
  down: { x: 0, y: 2, transform: "translateY(var(--d-drop, 8px)) scale(0.98)" },
};

/** The WAAPI id of a dissolve (pixelReturn cancels it). */
export const DISSOLVE_ID = "pixel-dissolve";

/**
 * A delete: the element is swept off (opacity to 0, scale .98, 16 px left by default, right, or 8 px down, --t-move on
 * --ease-settle) while 8 px blocks over it step in and out in Bayer order, and the crop marks fold in. Resolves when
 * both are done; the caller then removes the element. Calm (or Clips Funded on screen): resolves at once.
 */
export function pixelDissolve(el: HTMLElement | null, opts: { dir?: "left" | "right" | "down" } = {}): Promise<void> {
  if (!el || off()) return Promise.resolve();
  const sweep = SWEEP[opts.dir ?? "left"];
  const waits: Promise<unknown>[] = [];
  if (typeof el.animate === "function") {
    const anim = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: sweep.transform }], {
      duration: PX_SWEEP_MS,
      easing: EASE_SETTLE,
      fill: "forwards",
      id: DISSOLVE_ID,
    });
    // The sweep's end comes with a frame: where frames take seconds (a phone page painted without a GPU) the caller
    // would wait seconds to carry out the delete, so it also counts as done once its time is up.
    waits.push(Promise.race([anim.finished.catch(() => undefined), new Promise<void>((done) => setTimeout(done, PX_SWEEP_MS + BACKSTOP_MS))]));
  }
  const blocks = blocksOf(el);
  if (blocks.length)
    waits.push(
      new Promise<void>((done) => {
        setTimeout(done, DISSOLVE_FRAMES * PX_FRAME_MS + BACKSTOP_MS);
        const started = addEffect((ctx, t) => {
          const f = frameOf(t);
          if (f >= DISSOLVE_FRAMES) {
            done();
            return false;
          }
          // In over the first 3 frames (the card turns to blocks), out over the rest, both in Bayer order.
          const shown = (f + 1) / 3;
          const gone = f < 2 ? 0 : (f - 1) / (DISSOLVE_FRAMES - 2);
          const p = easeFade(Math.min(1, t / PX_SWEEP_MS));
          const dx = Math.round(sweep.x * p);
          const dy = Math.round(sweep.y * p);
          for (const b of blocks) if (b.rank < shown && b.rank >= gone) drawBlock(ctx, b.x + dx, b.y + dy);
          return true;
        }, done);
        if (!started) done();
      }),
    );
  void cropMarks(el, "fold");
  return Promise.all(waits).then(() => undefined);
}

/**
 * Undo after a dissolve: the blocks step back in over the element, then it lifts in (draw.css .lift-in) as they step
 * out. Cancels a dissolve still holding the element hidden. Calm: nothing (the element is simply back).
 */
export function pixelReturn(el: HTMLElement | null): void {
  if (!el) return;
  if (typeof el.getAnimations === "function") for (const a of el.getAnimations()) if (a.id === DISSOLVE_ID) a.cancel();
  if (off()) return;
  const blocks = blocksOf(el);
  const lift = () => {
    if (el.classList.contains("lift-in")) return;
    el.classList.add("lift-in");
    const end = () => {
      el.classList.remove("lift-in");
      el.removeEventListener("animationend", end);
    };
    el.addEventListener("animationend", end);
    setTimeout(end, PX_SWEEP_MS + 120);
  };
  if (!blocks.length) {
    lift();
    return;
  }
  let lifted = false;
  const started = addEffect((ctx, t) => {
    const f = frameOf(t);
    if (f >= 3 && !lifted) {
      lifted = true;
      lift();
    }
    if (f >= DISSOLVE_FRAMES) return false;
    // In over 3 frames (the reverse Bayer order), out over the next 4 while the element lifts in under them.
    const shown = (f + 1) / 3;
    const gone = f < 3 ? 0 : (f - 2) / (DISSOLVE_FRAMES - 3);
    for (const b of blocks) {
      const rank = 1 - b.rank;
      if (rank < shown && rank >= gone) drawBlock(ctx, b.x, b.y);
    }
    return true;
  }, () => {
    if (!lifted) lift();
  });
  if (!started) lift();
}

/** For the unit tests only: what the layer holds now. */
export function pixelLayerState(): { canvas: HTMLCanvasElement | null; effects: number; marksBusy: boolean; marksQueued: boolean } {
  return { canvas: layer?.canvas ?? null, effects: effects.size, marksBusy, marksQueued: !!marksQueued };
}

/** For the unit tests only: drops everything at once. */
export function resetPixelLayer(): void {
  teardown();
  marksBusy = false;
  marksQueued = null;
  clock = 0;
}
