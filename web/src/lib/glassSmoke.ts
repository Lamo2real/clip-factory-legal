// Smoked neutral glass (owner, 2026-11-30: "Why is it green behind those texts? I mean, I just said glassy ... still
// make the text visible, but also remove the green part"). Where the lens bends a copy of the backdrop
// (lib/mirrorGlass.ts), each pane gets ONE even, neutral smoke over the whole pane: no plates, no masks, no shapes
// around words. Its strength is set per pane from the backdrop the pane shows (the copy the lens already has): just
// enough that the palest word colour on glass keeps AA where the words are: sampled under each line of words and each
// icon (lib/mirrorGlass.ts wordRects), it keeps AA plus a 5% margin over the 99.5th percentile there and AA itself over
// the very brightest spot under any word (the pane's own rim-lit corner, a city light the magnifier enlarges). The
// rest of the pane does not set it, so a tall rail whose words lie over a dark part stays clear. A pane with no words
// listed falls back to its whole content box (98th percentile, 3:1 at its brightest). Over a dark photo the pane is
// light and see-through; over a white picture it is darker.
//
// Black smoke at alpha a over a colour c is c * (1 - a), which is brightness(1 - a): the pane's old dimming is folded
// into it, so a dark photo is never dimmed twice. Shared by both apps, and holds no app's names.

import { AA, luminance, mix, saturateRgb, type Rgb } from "./background.ts";
import { splitTop } from "./backdropRaster.ts";
import { lensPixel, lensReach } from "./liquidGlass.ts";

/** The smoke's colour where the page names none (the panes take --smoke-rgb, tokens.css): a neutral, never a hue. */
export const SMOKE_RGB: Rgb = [12, 12, 12];
/** The least smoke a pane keeps (it still reads as glass), and the most it ever takes. */
export const SMOKE_FLOOR = 0.12;
export const SMOKE_CAP = 0.9;
/** The percentile of what a pane shows that its words must keep AA over (the rest keep SMOKE_PEAK). */
export const SMOKE_Q = 0.98;
/** AA plus this margin over that percentile. */
export const SMOKE_MARGIN = 1.05;
/** No word below this contrast even over the single brightest spot under the pane. */
export const SMOKE_PEAK = 3;
/** The backdrop's brightness is kept per cell of this many CSS px (the brightest pixel of each: thin bright edges stay). */
export const SMOKE_CELL = 8;
/** A pane is sampled every this many CSS px at least, and at most SMOKE_MAX_SAMPLES times. */
export const SMOKE_STEP = 8;
export const SMOKE_MAX_SAMPLES = 4096;
/** A moving pane works out its smoke at most this often (ms), with one last time when it stops. */
export const SMOKE_EVERY = 120;
/** How long a lighter smoke eases in (ms); a darker one is laid at once, so no frame shows words below AA. */
export const SMOKE_LIGHTER_MS = 520;
/** A new smoke is laid only when it differs by this much (the backdrop's slow drift never twitches it). */
export const SMOKE_HYST = 0.015;
/** The brightest white lift a raised child or a hover lays inside a smoked pane: the pane's smoke pays for it. */
export const SMOKE_LIFT = 0.08;

const WHITE: Rgb = [255, 255, 255];
const LUT = new Float32Array(256).map((_, i) => {
  const s = i / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/** The backdrop's brightest colour per SMOKE_CELL × SMOKE_CELL CSS px cell (and its darkest, for dark ink). */
export interface LumGrid {
  cols: number;
  rows: number;
  cell: number;
  rgb: Uint8Array;
  /** the darkest colour per cell (dark ink keeps AA over it); missing: the brightest stands in */
  lo?: Uint8Array;
}

/** Max-pools RGBA pixels (`w` × `h`, `pxPerCell` of them across a cell of `cell` CSS px) into a grid: each cell keeps
 * its brightest pixel (and, in `lo`, its darkest). */
export function poolGrid(data: ArrayLike<number>, w: number, h: number, pxPerCell: number, cell = SMOKE_CELL): LumGrid {
  const cols = Math.max(1, Math.ceil(w / pxPerCell));
  const rows = Math.max(1, Math.ceil(h / pxPerCell));
  const rgb = new Uint8Array(cols * rows * 3);
  const lo = new Uint8Array(cols * rows * 3);
  const best = new Float32Array(cols * rows).fill(-1);
  const worst = new Float32Array(cols * rows).fill(2);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / pxPerCell) * cols;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const L = 0.2126 * LUT[r]! + 0.7152 * LUT[g]! + 0.0722 * LUT[b]!;
      const ci = row + Math.floor(x / pxPerCell);
      if (L > best[ci]!) {
        best[ci] = L;
        rgb[ci * 3] = r;
        rgb[ci * 3 + 1] = g;
        rgb[ci * 3 + 2] = b;
      }
      if (L < worst[ci]!) {
        worst[ci] = L;
        lo[ci * 3] = r;
        lo[ci * 3 + 1] = g;
        lo[ci * 3 + 2] = b;
      }
    }
  }
  return { cols, rows, cell, rgb, lo };
}

/** The grid of a backdrop picture (`view` in CSS px), read back once at half the CSS size; null where it cannot be read. */
export function lumGrid(pic: CanvasImageSource, view: { w: number; h: number }, doc: Document = document): LumGrid | null {
  try {
    const w = Math.max(1, Math.ceil(view.w / 2));
    const h = Math.max(1, Math.ceil(view.h / 2));
    const c = doc.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    if (!x) return null;
    x.drawImage(pic, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    return poolGrid(d, w, h, SMOKE_CELL / 2);
  } catch {
    // (a picture the page may not read back: the pane is then solved as over white, the safe side)
    return null;
  }
}

/** What lies over the smoke inside a pane (its light, bottom layer first) and what its words are. */
export interface SmokeLook {
  /** the smoke's colour (--smoke-rgb; default SMOKE_RGB) */
  rgb?: Rgb;
  /** the pane's saturate() (its CSS tail) */
  sat: number;
  /** the luminance of the palest word colour on glass (bone in Clip Factory, sun ink in Clips Funded) */
  inkL: number;
  /** the layers above the smoke (::before, its light), bottom first, each at its strongest */
  layers: { rgb: Rgb; a: number }[];
  /** the white a raised child or hover lays inside the pane */
  lift: number;
  /** the pane's padding (words lie inside it), CSS px */
  pad: { l: number; t: number; r: number; b: number };
}

/** The lens as the pane draws it (lib/lensGL.ts, the same lens as lib/liquidGlass.ts lensPixel). */
export interface SmokeLens {
  radius: number;
  band: number;
  depth: number;
  mag: number;
  zoom: number;
  barrel: number;
  spec: number;
}

/** An `r g b` (or `r, g, b`) custom property's colour; null when it is not one. */
export function rgbOf(v: string): Rgb | null {
  const m = v.trim().match(/^([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** A layer of light over the smoke at its strongest; `y1`, where it is known, is how far down from the top (CSS px)
 * it reaches: below that it lays nothing (a pane's light from above fades out within its first few px). */
export interface LightLayer {
  rgb: Rgb;
  a: number;
  y1?: number;
}

const STOP = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)(?:\s+(-?[\d.]+)(px|%))?/g;

/**
 * How far down a top-lit layer reaches (CSS px), when its own CSS says so: a top-down linear-gradient whose stops are
 * placed in px and are clear from some px on, or a radial-gradient whose ellipse sits at the top edge (`W Hpx at X
 * Ypx`, clear at its rim). Anything else (a % stop, another direction, a colour to the end) is taken to cover the
 * whole pane: the safe side.
 */
function reachOf(layer: string): number | undefined {
  const stops = [...layer.matchAll(STOP)].map((m) => ({ a: m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1), at: m[6] === undefined ? null : { v: Number(m[6]), px: m[7] === "px" } }));
  if (!stops.length || stops[stops.length - 1]!.a > 0) return undefined;
  const lin = /^linear-gradient\(\s*(?:to bottom\s*,|180deg\s*,)?\s*rgba?\(/.exec(layer);
  if (lin) {
    // (the first stop from which it is clear to the end, placed in px)
    let k = stops.length - 1;
    while (k > 0 && stops[k - 1]!.a <= 0) k--;
    const at = stops[k]!.at;
    return at && at.px ? at.v : undefined;
  }
  const rad = /^radial-gradient\(\s*(?:ellipse\s+)?[\d.]+(?:px|%)\s+([\d.]+)px\s+at\s+[\d.]+(?:px|%)\s+([\d.]+)px\s*,/.exec(layer);
  // (its stops are the colour at the middle to clear at the ellipse's rim: only an unplaced last stop, or 100%, ends there)
  const end = stops[stops.length - 1]!.at;
  if (rad && (!end || (!end.px && end.v >= 100))) return Number(rad[2]) + Number(rad[1]);
  return undefined;
}

/** The strongest colour stop of each layer of a CSS background-image list, bottom layer first (urls are left out), and
 * how far down it reaches where its CSS says so (LightLayer.y1). */
export function layersOf(css: string, weakest = false): LightLayer[] {
  if (!css || css === "none") return [];
  const out: LightLayer[] = [];
  for (const layer of splitTop(css).reverse()) {
    let best: LightLayer | null = null;
    // (or its weakest stop: a dark fill counted for cream words only as dark as it is everywhere)
    for (const m of layer.matchAll(STOP)) {
      const a = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
      if (!best || (weakest ? a < best.a : a > best.a)) best = { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a };
    }
    if (best && best.a > 0) {
      const y1 = weakest ? undefined : reachOf(layer.trim());
      out.push(y1 === undefined ? best : { ...best, y1 });
    }
  }
  return out;
}

/** The pane's layers that reach a probe's samples (LightLayer.y1 past their top, with LAYER_SLACK px to spare). */
export const LAYER_SLACK = 2;
export function layersFor<T extends Pick<SmokeLook, "layers">>(look: T, probe: Pick<SmokeProbe, "top">): T {
  const top = probe.top ?? 0;
  const keep = look.layers.filter((l) => (l as LightLayer).y1 === undefined || (l as LightLayer).y1! + LAYER_SLACK > top);
  return keep.length === look.layers.length ? look : { ...look, layers: keep };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** What a pane shows over a backdrop colour `p` at smoke `a`: the smoke, its light, the lift. */
export function smokedLuminance(a: number, p: Rgb, look: Pick<SmokeLook, "rgb" | "layers" | "lift">): number {
  let c = mix(look.rgb ?? SMOKE_RGB, p, a);
  for (const ly of look.layers) c = mix(ly.rgb, c, ly.a);
  if (look.lift > 0) c = mix(WHITE, c, look.lift);
  return luminance(c);
}

/** A rect in the pane's own CSS px (its border box's top left at 0, 0): where a line of its words or an icon lies. */
export interface WordRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Over a pane's words the smoke holds AA plus SMOKE_MARGIN at this percentile, and AA itself at the very brightest. */
export const WORD_Q = 0.995;
/** The samples taken under a pane's words at most (the lens map is worked out once per pane size, not per frame). */
export const WORD_MAX_SAMPLES = 1024;

/**
 * Where the lens reads each sample of a pane from, worked out once for its size, lens and words (lib/liquidGlass.ts
 * lensPixel, the GPU's own map): only the backdrop under it changes while the pane moves, so the smoke of a moving
 * pane is a few grid reads per frame, never the lens again.
 */
export interface SmokeProbe {
  key: string;
  /** per sample: where it is drawn (x, y in the pane), where it reads from (x, y in the pane), its rim light */
  pts: Float32Array;
  n: number;
  /** half the footprint (CSS px) each sample stands for: the brightest cell within it counts (a magnified highlight) */
  hw: number;
  /** sampled under the pane's words (WORD_Q, AA at the brightest) or over its whole content box (SMOKE_Q, SMOKE_PEAK) */
  words: boolean;
  /** the highest point any sample stands for (its footprint's top, CSS px from the pane's top): a light layer that
   * ends above it lies under none of these words (layersFor) */
  top?: number;
}

/** The lens map of a pane's samples (see SmokeProbe): under `words` when it has any, else over its content box. */
export function paneProbe(w: number, h: number, lens: SmokeLens, look: Pick<SmokeLook, "pad">, words?: readonly WordRect[], max = WORD_MAX_SAMPLES): SmokeProbe {
  const key = `${w}x${h}|${lens.radius},${lens.band},${lens.depth},${lens.mag},${lens.zoom},${lens.barrel},${lens.spec}|${look.pad.l},${look.pad.t},${look.pad.r},${look.pad.b}|${(words ?? []).map((r) => `${r.x.toFixed(0)},${r.y.toFixed(0)},${r.w.toFixed(0)},${r.h.toFixed(0)}`).join(";")}`;
  const shape = { w, h, radius: lens.radius, band: lens.band, depth: lens.depth, mag: lens.mag, zoom: lens.zoom, barrel: lens.barrel };
  // (lensPixel is the lens's own map: where each point reads from, and its rim light; one swing of it moves `full` px)
  const full = lensReach(shape);
  const out: number[] = [];
  const add = (sx: number, sy: number) => {
    const [mr, mg, mb] = lensPixel(sx, sy, shape);
    out.push(sx, sy, sx + ((mr - 128) / 127) * full, sy + ((mg - 128) / 127) * full, clamp((mb / 255) * lens.spec, 0, 1));
  };
  // Under the words: every line and icon, inside the pane, sampled densely enough that no cell between two samples is
  // missed (each sample stands for its footprint).
  const rects = (words ?? []).map((r) => ({ x: Math.max(0, r.x), y: Math.max(0, r.y), r: Math.min(w, r.x + r.w), b: Math.min(h, r.y + r.h) })).filter((r) => r.r - r.x >= 1 && r.b - r.y >= 1);
  if (rects.length) {
    const area = rects.reduce((s, r) => s + (r.r - r.x) * (r.b - r.y), 0);
    const step = Math.max(3, Math.sqrt(area / Math.max(1, max)));
    for (const r of rects)
      for (let sy = r.y + Math.min(step, r.b - r.y) / 2; sy < r.b; sy += step)
        for (let sx = r.x + Math.min(step, r.r - r.x) / 2; sx < r.r; sx += step) add(sx, sy);
    // (the top of the highest sample's footprint, and of the highest word, whichever is higher)
    let top = Infinity;
    for (let i = 1; i < out.length; i += 5) top = Math.min(top, out[i]! - step / 2);
    for (const r of rects) top = Math.min(top, r.y);
    return { key, pts: Float32Array.from(out), n: out.length / 5, hw: step / 2, words: true, top: Math.max(0, top) };
  }
  const l = Math.min(16, Math.max(0, look.pad.l));
  const t = Math.min(16, Math.max(0, look.pad.t));
  const r = Math.min(16, Math.max(0, look.pad.r));
  const b = Math.min(16, Math.max(0, look.pad.b));
  const cw = w - l - r;
  const ch = h - t - b;
  if (cw < 1 || ch < 1) return { key, pts: new Float32Array(0), n: 0, hw: 0, words: false };
  const step = Math.max(SMOKE_STEP, Math.sqrt((cw * ch) / SMOKE_MAX_SAMPLES));
  for (let sy = t + Math.min(step, ch) / 2; sy < h - b; sy += step)
    for (let sx = l + Math.min(step, cw) / 2; sx < w - r; sx += step) add(sx, sy);
  return { key, pts: Float32Array.from(out), n: out.length / 5, hw: 0, words: false, top: 0 };
}

/** The colours the lens shows at a probe's samples with the pane at (`x`, `y`), as the GPU draws them (before the
 * smoke). Samples drawn off screen are left out (nobody reads a word there). */
export function probeSamples(g: LumGrid | null, probe: SmokeProbe, x: number, y: number, look: Pick<SmokeLook, "sat">, view: { w: number; h: number }, onScreen = true, dark = false): Rgb[] {
  if (!g) return [];
  const out: Rgb[] = [];
  const p = probe.pts;
  const reach = Math.ceil(probe.hw / g.cell);
  // (dark ink: the darkest cell within each footprint, from the darkest per cell)
  const src = dark ? (g.lo ?? g.rgb) : g.rgb;
  for (let i = 0; i < probe.n; i++) {
    const o = i * 5;
    const DX = x + p[o]!;
    const DY = y + p[o + 1]!;
    if (onScreen && (DX < 0 || DY < 0 || DX > view.w || DY > view.h)) continue;
    const X = clamp(x + p[o + 2]!, 0, view.w - 1);
    const Y = clamp(y + p[o + 3]!, 0, view.h - 1);
    const cx = Math.min(g.cols - 1, Math.floor(X / g.cell));
    const cy = Math.min(g.rows - 1, Math.floor(Y / g.cell));
    // (the brightest cell within the sample's footprint; for dark ink the darkest)
    let ci = (cy * g.cols + cx) * 3;
    if (reach > 0) {
      let best = dark ? 2 : -1;
      for (let yy = Math.max(0, cy - reach); yy <= Math.min(g.rows - 1, cy + reach); yy++)
        for (let xx = Math.max(0, cx - reach); xx <= Math.min(g.cols - 1, cx + reach); xx++) {
          const k = (yy * g.cols + xx) * 3;
          const L = 0.2126 * LUT[src[k]!]! + 0.7152 * LUT[src[k + 1]!]! + 0.0722 * LUT[src[k + 2]!]!;
          if (dark ? L < best : L > best) {
            best = L;
            ci = k;
          }
        }
    }
    let c: Rgb = [src[ci]!, src[ci + 1]!, src[ci + 2]!];
    // (the rim light, where the samples reach into a wide band: the light-facing corner where a pane's first words sit)
    const s = p[o + 4]!;
    if (s > 0) c = mix(WHITE, c, s);
    out.push(look.sat === 1 ? c : saturateRgb(c, look.sat));
  }
  return out;
}

/** The colours the lens shows under the pane's words (its content box, or `words`), as the GPU draws them. */
export function paneSamples(g: LumGrid | null, box: { x: number; y: number; w: number; h: number }, lens: SmokeLens, look: Pick<SmokeLook, "sat" | "pad">, view: { w: number; h: number }, words?: readonly WordRect[]): Rgb[] {
  return probeSamples(g, paneProbe(box.w, box.h, lens, look, words), box.x, box.y, look, view);
}

/**
 * The least smoke (SMOKE_FLOOR..SMOKE_CAP, in steps of 0.005) for a probe at (`x`, `y`). Under words: AA plus
 * SMOKE_MARGIN over their WORD_Q percentile and AA itself over the very brightest spot under any word (the pane's
 * rim-lit corner, a city light the magnifier enlarges). Over a pane with no words listed: AA plus SMOKE_MARGIN over the
 * SMOKE_Q percentile and SMOKE_PEAK over the brightest. No grid (a picture that cannot be read back): solved as over
 * white. A pane with none of its words on screen is solved over what lies at the window's edge it will come in by
 * (its samples held to the window), so it has its smoke before it scrolls in.
 */
export function probeSmoke(g: LumGrid | null, probe: SmokeProbe, x: number, y: number, look: SmokeLook, view: { w: number; h: number }): number {
  if (!probe.n) return SMOKE_FLOOR;
  let px = g ? probeSamples(g, probe, x, y, look, view) : [saturateRgb(WHITE, look.sat)];
  if (!px.length) px = probeSamples(g, probe, x, y, look, view, false);
  if (!px.length) return SMOKE_FLOOR;
  const lum = px.map(luminance);
  const order = lum.map((_, i) => i).sort((a, b) => lum[a]! - lum[b]!);
  const q = probe.words ? WORD_Q : SMOKE_Q;
  const pq = px[order[Math.min(order.length - 1, Math.floor(q * (order.length - 1)))]!]!;
  const pmax = px[order[order.length - 1]!]!;
  return solveSmoke(pq, pmax, layersFor(look, probe), probe.words ? AA : SMOKE_PEAK);
}

/** The least smoke for a pane at `box` (see probeSmoke); its words' rects in the pane's own px when it knows them. */
export function paneSmoke(g: LumGrid | null, box: { x: number; y: number; w: number; h: number }, lens: SmokeLens, look: SmokeLook, view: { w: number; h: number }, words?: readonly WordRect[]): number {
  return probeSmoke(g, paneProbe(box.w, box.h, lens, look, words), box.x, box.y, look, view);
}

/** The least smoke for a percentile colour `pq` and a brightest colour `pmax` (`peak`:1 over it; see probeSmoke). */
export function solveSmoke(pq: Rgb, pmax: Rgb, look: Pick<SmokeLook, "rgb" | "inkL" | "layers" | "lift">, peak = SMOKE_PEAK): number {
  const Lq = (look.inkL + 0.05) / (AA * SMOKE_MARGIN) - 0.05;
  const Lpk = (look.inkL + 0.05) / peak - 0.05;
  const holds = (a: number) => smokedLuminance(a, pq, look) <= Lq && smokedLuminance(a, pmax, look) <= Lpk;
  // (the floor first: over a backdrop darker than the smoke's own grey, more smoke only lightens it)
  if (holds(SMOKE_FLOOR)) return SMOKE_FLOOR;
  if (!holds(SMOKE_CAP)) return SMOKE_CAP;
  let lo = SMOKE_FLOOR;
  let hi = SMOKE_CAP;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (holds(m)) hi = m;
    else lo = m;
  }
  // (rounded up to the next 0.005, so it still holds)
  return clamp(Math.ceil(hi * 200 - 1e-9) / 200, SMOKE_FLOOR, SMOKE_CAP);
}

// ---------- Adaptive ink (owner, 2026-11-30, "I just said glassy ... still make the text visible"; §63 G13) ----------
// Like Apple's glass, the words pick their ink from what lies under them: each block of words (a heading, a line, a
// row, a pill's label) is dark ink with a light glow over a bright part of the backdrop and cream ink with a dark glow
// over a dark part, whichever lets the pane keep the lighter smoke. The pane keeps one even smoke, as light as AA allows
// for the inks chosen (its worst block decides): over a bright sky dark words on a light smoke, not cream words on a
// dark-grey card. A block takes dark ink with a margin to spare (INK_ENTER, INK_HYST) and keeps it while it holds AA,
// and one that had to leave it waits INK_DWELL before it takes it again: words never pulse while a pane scrolls.

export type Ink = "light" | "dark";
/** A cream block takes dark ink only when dark still holds with this much more smoke than the pane gets. */
export const INK_HYST = 0.04;
/** How long a block's ink crossfades (ms; none with calm motion). */
export const INK_MS = 180;
/**
 * The AA rule under a block of words over a picture (§63 G13): its ink keeps AA plus SMOKE_MARGIN over all but the
 * INK_TAIL brightest (cream) or darkest (dark ink) part of the backdrop under it (8 px cells, each its brightest or
 * darkest pixel, through the lens), and cream INK_PEAK over the very brightest cell: a hairline of silver or one dark
 * speck the magnifier enlarges never sets the whole pane's smoke (no smoke lifts a dark speck, so dark ink has no
 * peak). Over an even backdrop (a colour, a white picture) the tail is the rest of it: AA everywhere.
 */
export const INK_TAIL = 0.02;
export const INK_PEAK = 3;
/** Taking dark ink asks AA times this over the tail (keeping it, SMOKE_MARGIN): the backdrop's drift as a pane scrolls
 * never flips a block back and forth. */
export const INK_ENTER = 1.15;
/** A block that had to leave dark ink waits this long (ms) before it may take it again. */
export const INK_DWELL = 600;
/** Where keeping a cream block cream would cost the pane more than this much smoke, it takes dark ink as soon as dark
 * holds with INK_ENTER (without the INK_HYST room). */
export const INK_BAND_COST = 0.1;

/**
 * The most smoke under which dark ink of luminance `darkL` keeps AA times `margin` over the tail colour `pq` and
 * `peak`:1 over the darkest colour `pmin` (SMOKE_FLOOR..SMOKE_CAP, rounded down to 0.005); -1 when it does not hold even
 * at SMOKE_FLOOR. `look` is the light that lies over the smoke there, the darkening layers only (a light one or a hover
 * only helps dark ink, so it is left out: the safe side).
 */
export function solveDarkMax(pq: Rgb, pmin: Rgb, look: Pick<SmokeLook, "rgb" | "layers" | "lift">, darkL: number, margin = SMOKE_MARGIN, peak = AA): number {
  const Lq = AA * margin * (darkL + 0.05) - 0.05;
  const Lmn = peak * (darkL + 0.05) - 0.05;
  const holds = (a: number) => smokedLuminance(a, pq, look) >= Lq && smokedLuminance(a, pmin, look) >= Lmn;
  if (!holds(SMOKE_FLOOR)) return -1;
  if (holds(SMOKE_CAP)) return SMOKE_CAP;
  let lo = SMOKE_FLOOR;
  let hi = SMOKE_CAP;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (holds(m)) lo = m;
    else hi = m;
  }
  return clamp(Math.floor(lo * 200 + 1e-9) / 200, SMOKE_FLOOR, SMOKE_CAP);
}

/** Only the layers that darken (dark ink's worst case: see solveDarkMax). */
export function darkLayers(layers: readonly { rgb: Rgb; a: number }[]): { rgb: Rgb; a: number }[] {
  return layers.filter((l) => luminance(l.rgb) < 0.2);
}

/** What one block of words needs: the least smoke cream ink holds over, the most dark ink keeps holding under (-1:
 * never) and the most it may be taken under (INK_ENTER), its ink now (null: none yet), whether it must stay cream (a
 * colour that has no dark twin, or words on a fill of their own), and whether it left dark ink too lately to take it
 * again (INK_DWELL). */
export interface InkNeed {
  light: number;
  dark: number;
  enter?: number;
  cur: Ink | null;
  fixed: boolean;
  wait?: boolean;
}

const darkKeeps = (n: InkNeed, a: number) => !n.fixed && n.dark >= 0 && n.dark >= a - 1e-9;
const darkTakes = (n: InkNeed, a: number, room: number) => !n.fixed && !n.wait && (n.enter ?? n.dark) >= 0 && (n.enter ?? n.dark) >= a + room - 1e-9;
const lightHolds = (n: InkNeed, a: number) => n.light <= a + 1e-9;

/**
 * The pane's smoke and each block's ink: the least smoke at which every block holds AA with one of its inks (cream
 * needs at least `light`; dark keeps holding up to `dark`, and is taken up to `enter`), then each block keeps its ink
 * if that still holds there, else takes the other. A dark block keeps dark while it holds. A cream block takes dark
 * only with `hyst` of room, or without it where staying cream would cost the pane more than INK_BAND_COST of smoke. A
 * new block takes the ink with more room.
 */
export function chooseInks(needs: readonly InkNeed[], hyst = INK_HYST): { smoke: number; inks: Ink[] } {
  const cands = [...new Set([SMOKE_FLOOR, ...needs.map((n) => clamp(n.light, SMOKE_FLOOR, SMOKE_CAP))])].sort((a, b) => a - b);
  const room = (n: InkNeed, a: number) => (n.cur === "light" && n.light - a <= INK_BAND_COST ? hyst : 0);
  const darkOk = (n: InkNeed, a: number) => (n.cur === "dark" ? darkKeeps(n, a) : darkTakes(n, a, room(n, a)));
  let smoke = cands[cands.length - 1]!;
  for (const a of cands)
    if (needs.every((n) => lightHolds(n, a) || darkOk(n, a))) {
      smoke = a;
      break;
    }
  const inks = needs.map((n): Ink => {
    const d = darkOk(n, smoke);
    const l = lightHolds(n, smoke);
    if (n.cur === "dark" && d) return "dark";
    if (n.cur === "light" && l) return "light";
    if (d && l) return (n.enter ?? n.dark) - smoke > smoke - n.light ? "dark" : "light";
    return d ? "dark" : "light";
  });
  return { smoke, inks };
}

/** Whether a pane's smoke `a` with its blocks' inks now still holds AA everywhere (nothing has to change at once). */
export function inksHold(needs: readonly InkNeed[], a: number, inks: readonly (Ink | null)[]): boolean {
  return needs.every((n, i) => (inks[i] === "dark" ? darkKeeps(n, a) : lightHolds(n, a)));
}

/** The last solves of a block, by the colours they were solved over (a scrolling pane's tails change slowly). */
export interface InkMemo {
  lk: number;
  lv: number;
  dk: number;
  dv: number;
  ev: number;
}
export const newInkMemo = (): InkMemo => ({ lk: -1, lv: 0, dk: -1, dv: 0, ev: 0 });

const BINS = 512;
const binOf = (L: number) => Math.min(BINS - 1, Math.max(0, Math.floor(Math.sqrt(L) * BINS)));
const packed = (c: Rgb) => (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);
const lumRgb = (r: number, g: number, b: number) => 0.2126 * LUT[Math.round(clamp(r, 0, 255))]! + 0.7152 * LUT[Math.round(clamp(g, 0, 255))]! + 0.0722 * LUT[Math.round(clamp(b, 0, 255))]!;
/** Each cell's luminance (the brightest's and the darkest's), worked out once per grid. */
const cellL = new WeakMap<LumGrid, { hi: Float32Array; lo: Float32Array }>();
function lumsOf(g: LumGrid) {
  let c = cellL.get(g);
  if (!c) {
    const n = g.cols * g.rows;
    const lo = g.lo ?? g.rgb;
    c = { hi: new Float32Array(n), lo: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      c.hi[i] = lumRgb(g.rgb[i * 3]!, g.rgb[i * 3 + 1]!, g.rgb[i * 3 + 2]!);
      c.lo[i] = lumRgb(lo[i * 3]!, lo[i * 3 + 1]!, lo[i * 3 + 2]!);
    }
    cellL.set(g, c);
  }
  return c;
}

/**
 * A block's needs (InkNeed's light, dark and enter) over the backdrop under its words with the pane at (`x`, `y`): every
 * cell under each sample's footprint, through the lens map, its rim light and the pane's saturate(), binned by
 * brightness, so the tails (INK_TAIL) and the extremes cost one pass. Cream is solved over the pane's light and the
 * weakest fills under the block (`under`); dark ink over the darkening layers and the strongest fills (`over`). No grid
 * (a picture that cannot be read back): cream as over white, no dark ink.
 */
export function probeInk(g: LumGrid | null, probe: SmokeProbe, x: number, y: number, look: SmokeLook, view: { w: number; h: number }, darkL: number, under: readonly { rgb: Rgb; a: number }[], over: readonly { rgb: Rgb; a: number }[], fixed: boolean, memo?: InkMemo): { light: number; dark: number; enter: number } {
  // (only the pane's light that reaches these words: its light from above ends a few px down, past most words)
  const own = layersFor(look, probe);
  const lightLook = under.length ? { ...own, layers: [...own.layers, ...under] } : own;
  if (!probe.n) return { light: SMOKE_FLOOR, dark: fixed ? -1 : SMOKE_CAP, enter: fixed ? -1 : SMOKE_CAP };
  if (!g) {
    const w = saturateRgb(WHITE, look.sat);
    return { light: solveSmoke(w, w, lightLook, AA), dark: -1, enter: -1 };
  }
  const { hi: Lhi, lo: Llo } = lumsOf(g);
  const lo = g.lo ?? g.rgb;
  const p = probe.pts;
  // (each sample's own cell, and its neighbours only where the samples lie further apart than a cell: no cell is
  // counted twice over, so one speck stays one cell)
  const reach = Math.max(0, Math.ceil((probe.hw - g.cell / 2) / g.cell));
  const hiN = new Uint32Array(BINS);
  const loN = new Uint32Array(BINS);
  const hiC = new Float32Array(BINS * 3);
  const loC = new Float32Array(BINS * 3);
  let n = 0;
  const put = (N: Uint32Array, C: Float32Array, src: Uint8Array, L0: number, k: number, s: number) => {
    let r = src[k]!;
    let gg = src[k + 1]!;
    let b = src[k + 2]!;
    let L = L0;
    if (s > 0 || look.sat !== 1) {
      let c: Rgb = [r, gg, b];
      if (s > 0) c = mix(WHITE, c, s);
      if (look.sat !== 1) c = saturateRgb(c, look.sat);
      [r, gg, b] = c;
      L = lumRgb(r, gg, b);
    }
    const i = binOf(L);
    N[i]!++;
    C[i * 3] = r;
    C[i * 3 + 1] = gg;
    C[i * 3 + 2] = b;
  };
  for (let pass = 0; pass < 2 && !n; pass++) {
    for (let i = 0; i < probe.n; i++) {
      const o = i * 5;
      const DX = x + p[o]!;
      const DY = y + p[o + 1]!;
      // (samples drawn off screen are left out: nobody reads a word there; none on screen, the edge it comes in by)
      if (pass === 0 && (DX < 0 || DY < 0 || DX > view.w || DY > view.h)) continue;
      const X = clamp(x + p[o + 2]!, 0, view.w - 1);
      const Y = clamp(y + p[o + 3]!, 0, view.h - 1);
      const cx = Math.min(g.cols - 1, Math.floor(X / g.cell));
      const cy = Math.min(g.rows - 1, Math.floor(Y / g.cell));
      const s = p[o + 4]!;
      for (let yy = Math.max(0, cy - reach); yy <= Math.min(g.rows - 1, cy + reach); yy++)
        for (let xx = Math.max(0, cx - reach); xx <= Math.min(g.cols - 1, cx + reach); xx++) {
          const ci = yy * g.cols + xx;
          put(hiN, hiC, g.rgb, Lhi[ci]!, ci * 3, s);
          put(loN, loC, lo, Llo[ci]!, ci * 3, s);
          n++;
        }
    }
  }
  if (!n) return { light: SMOKE_FLOOR, dark: -1, enter: -1 };
  const colour = (C: Float32Array, i: number): Rgb => [C[i * 3]!, C[i * 3 + 1]!, C[i * 3 + 2]!];
  // (the tail: all but INK_TAIL of the cells, from the bright end for cream, from the dark end for dark ink)
  const tail = Math.floor(INK_TAIL * n);
  const from = (N: Uint32Array, top: boolean): [Rgb, Rgb] => {
    let ext = -1;
    let q = -1;
    let seen = 0;
    for (let k = 0; k < BINS; k++) {
      const i = top ? BINS - 1 - k : k;
      if (!N[i]) continue;
      if (ext < 0) ext = i;
      seen += N[i]!;
      if (seen > tail) {
        q = i;
        break;
      }
    }
    const C = top ? hiC : loC;
    return [colour(C, q), colour(C, ext)];
  };
  const [pq, pmax] = from(hiN, true);
  const lk = packed(pq) * 16777216 + packed(pmax);
  let light: number;
  if (memo && memo.lk === lk) light = memo.lv;
  else {
    light = solveSmoke(pq, pmax, lightLook, probe.words ? INK_PEAK : SMOKE_PEAK);
    if (memo) {
      memo.lk = lk;
      memo.lv = light;
    }
  }
  if (fixed) return { light, dark: -1, enter: -1 };
  // (dark ink over the dark tail only: smoke can lift no dark speck, and a speck the size of a cell under dark words
  // reads as the photo's own shadow, the light rim round the words keeps them apart)
  const [dq] = from(loN, false);
  const pmin = dq;
  const dk = packed(dq);
  if (memo && memo.dk === dk) return { light, dark: memo.dv, enter: memo.ev };
  const dl = { rgb: look.rgb, layers: darkLayers([...own.layers, ...over]), lift: 0 };
  const dark = solveDarkMax(dq, pmin, dl, darkL, SMOKE_MARGIN, INK_PEAK);
  const enter = dark < 0 ? -1 : solveDarkMax(dq, pmin, dl, darkL, INK_ENTER, INK_PEAK);
  if (memo) {
    memo.dk = dk;
    memo.dv = dark;
    memo.ev = enter;
  }
  return { light, dark, enter };
}

/**
 * A pane's smoke as a smooth vertical ramp (§63 G13): RAMP_STOPS stops evenly down the pane, joined straight, so a
 * tall pane whose top lies over a bright sky and whose foot over a dark road is light glass with dark words above and a
 * deeper smoke with cream words below. Still one neutral smoke with no edge, no plate and no box: only its strength
 * changes, slowly, from top to foot.
 */
export const RAMP_STOPS = 17;
/** Where a block of words lies down the pane (0 its top, 1 its foot), for the ramp. */
export interface InkSpan {
  y0: number;
  y1: number;
}
/** The ramp's strength at `y` (0..1 down the pane). */
export function rampAt(stops: readonly number[], y: number): number {
  const k = stops.length - 1;
  const t = clamp(y, 0, 1) * k;
  const i = Math.min(k - 1, Math.floor(t));
  return stops[i]! + (stops[i + 1]! - stops[i]!) * (t - i);
}
/** The least and the most of the ramp over a span. */
function rampSpan(stops: readonly number[], s: InkSpan): { lo: number; hi: number } {
  const k = stops.length - 1;
  let lo = Math.min(rampAt(stops, s.y0), rampAt(stops, s.y1));
  let hi = Math.max(rampAt(stops, s.y0), rampAt(stops, s.y1));
  for (let i = 0; i <= k; i++)
    if (i / k > s.y0 && i / k < s.y1) {
      lo = Math.min(lo, stops[i]!);
      hi = Math.max(hi, stops[i]!);
    }
  return { lo, hi };
}

/**
 * The pane's ramp and each block's ink: each block takes dark ink where it can (it keeps it while it holds, a cream
 * block takes it with INK_HYST of room or where staying cream would cost more than INK_BAND_COST), each stop is as
 * light as the cream blocks near it allow (a cream block lifts every stop whose stretch of the ramp it touches, so the
 * ramp never dips under it), and a dark block the ramp has grown too deep for goes cream, until nothing changes.
 * Every block then holds AA with its ink at every height it spans. Blocks with no span are treated as spanning the
 * whole pane (the even smoke of chooseInks).
 */
export function chooseRamp(needs: readonly InkNeed[], spans: readonly (InkSpan | null)[], hyst = INK_HYST): { stops: number[]; inks: Ink[] } {
  const k = RAMP_STOPS - 1;
  const span = (i: number): InkSpan => spans[i] ?? { y0: 0, y1: 1 };
  const room = (n: InkNeed) => (n.cur === "light" && n.light - SMOKE_FLOOR <= INK_BAND_COST ? hyst : 0);
  // (a block with no ink yet takes dark as a dark one keeps it; a cream one takes it only with the margin, INK_ENTER)
  const darkMax = (n: InkNeed) => (n.fixed ? -1 : n.cur !== "light" ? n.dark : n.wait ? -1 : (n.enter ?? n.dark) - room(n));
  // (dark where dark holds at the floor and it lets the smoke be lighter than cream would)
  const inks: Ink[] = needs.map((n) => (darkMax(n) >= SMOKE_FLOOR - 1e-9 && !(n.cur !== "dark" && n.light <= SMOKE_FLOOR + 1e-9) ? "dark" : "light"));
  let stops: number[] = [];
  for (let round = 0; round <= needs.length; round++) {
    stops = Array.from({ length: RAMP_STOPS }, () => SMOKE_FLOOR);
    needs.forEach((n, i) => {
      if (inks[i] !== "light") return;
      const s = span(i);
      const need = clamp(n.light, SMOKE_FLOOR, SMOKE_CAP);
      for (let j = 0; j <= k; j++) if (s.y1 > (j - 1) / k && s.y0 < (j + 1) / k) stops[j] = Math.max(stops[j]!, need);
    });
    // (the ramp kept calm: no dip between two deeper stretches and no fade at the ends past the last words, except
    // under dark words; so a pane never shows a band round its cream words, only a slow change top to foot)
    const cap = stops.map(() => SMOKE_CAP);
    needs.forEach((n, i) => {
      if (inks[i] !== "dark") return;
      const sp = span(i);
      // (a stretch under dark words is left as it is: as light as their neighbours let it be)
      for (let j = 0; j <= k; j++) if (sp.y1 > (j - 1) / k && sp.y0 < (j + 1) / k) cap[j] = Math.min(cap[j]!, stops[j]!);
    });
    const first = stops.findIndex((a) => a > SMOKE_FLOOR + 1e-9);
    if (first >= 0) {
      let last = k;
      while (stops[last]! <= SMOKE_FLOOR + 1e-9) last--;
      const was = stops.slice();
      stops = was.map((a, j) => {
        const want = j < first ? was[first]! : j > last ? was[last]! : Math.min(Math.max(...was.slice(0, j + 1)), Math.max(...was.slice(j)));
        return Math.max(a, Math.min(want, cap[j]!));
      });
    }
    let flipped = false;
    needs.forEach((n, i) => {
      if (inks[i] === "dark" && rampSpan(stops, span(i)).hi > darkMax(n) + 1e-9) {
        inks[i] = "light";
        flipped = true;
      }
    });
    if (!flipped) break;
  }
  return { stops, inks };
}

/** Whether a ramp with the blocks' inks now still holds AA everywhere (nothing has to change at once). */
export function rampHolds(needs: readonly InkNeed[], spans: readonly (InkSpan | null)[], stops: readonly number[], inks: readonly (Ink | null)[]): boolean {
  return needs.every((n, i) => {
    const r = rampSpan(stops, spans[i] ?? { y0: 0, y1: 1 });
    return inks[i] === "dark" ? !n.fixed && n.dark >= 0 && r.hi <= n.dark + 1e-9 : r.lo >= n.light - 1e-9;
  });
}
