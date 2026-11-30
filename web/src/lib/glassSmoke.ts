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

/** The backdrop's brightest colour per SMOKE_CELL × SMOKE_CELL CSS px cell. */
export interface LumGrid {
  cols: number;
  rows: number;
  cell: number;
  rgb: Uint8Array;
}

/** Max-pools RGBA pixels (`w` × `h`, `pxPerCell` of them across a cell of `cell` CSS px) into a grid: each cell keeps
 * its brightest pixel. */
export function poolGrid(data: ArrayLike<number>, w: number, h: number, pxPerCell: number, cell = SMOKE_CELL): LumGrid {
  const cols = Math.max(1, Math.ceil(w / pxPerCell));
  const rows = Math.max(1, Math.ceil(h / pxPerCell));
  const rgb = new Uint8Array(cols * rows * 3);
  const best = new Float32Array(cols * rows).fill(-1);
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
    }
  }
  return { cols, rows, cell, rgb };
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

/** The strongest colour stop of each layer of a CSS background-image list, bottom layer first (urls are left out). */
export function layersOf(css: string): { rgb: Rgb; a: number }[] {
  if (!css || css === "none") return [];
  const out: { rgb: Rgb; a: number }[] = [];
  for (const layer of splitTop(css).reverse()) {
    let best: { rgb: Rgb; a: number } | null = null;
    for (const m of layer.matchAll(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)/g)) {
      const a = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
      if (!best || a > best.a) best = { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a };
    }
    if (best && best.a > 0) out.push(best);
  }
  return out;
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
}

/** The lens map of a pane's samples (see SmokeProbe): under `words` when it has any, else over its content box. */
export function paneProbe(w: number, h: number, lens: SmokeLens, look: Pick<SmokeLook, "pad">, words?: readonly WordRect[]): SmokeProbe {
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
    const step = Math.max(3, Math.sqrt(area / WORD_MAX_SAMPLES));
    for (const r of rects)
      for (let sy = r.y + Math.min(step, r.b - r.y) / 2; sy < r.b; sy += step)
        for (let sx = r.x + Math.min(step, r.r - r.x) / 2; sx < r.r; sx += step) add(sx, sy);
    return { key, pts: Float32Array.from(out), n: out.length / 5, hw: step / 2, words: true };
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
  return { key, pts: Float32Array.from(out), n: out.length / 5, hw: 0, words: false };
}

/** The colours the lens shows at a probe's samples with the pane at (`x`, `y`), as the GPU draws them (before the
 * smoke). Samples drawn off screen are left out (nobody reads a word there). */
export function probeSamples(g: LumGrid | null, probe: SmokeProbe, x: number, y: number, look: Pick<SmokeLook, "sat">, view: { w: number; h: number }, onScreen = true): Rgb[] {
  if (!g) return [];
  const out: Rgb[] = [];
  const p = probe.pts;
  const reach = Math.ceil(probe.hw / g.cell);
  for (let i = 0; i < probe.n; i++) {
    const o = i * 5;
    const DX = x + p[o]!;
    const DY = y + p[o + 1]!;
    if (onScreen && (DX < 0 || DY < 0 || DX > view.w || DY > view.h)) continue;
    const X = clamp(x + p[o + 2]!, 0, view.w - 1);
    const Y = clamp(y + p[o + 3]!, 0, view.h - 1);
    const cx = Math.min(g.cols - 1, Math.floor(X / g.cell));
    const cy = Math.min(g.rows - 1, Math.floor(Y / g.cell));
    // (the brightest cell within the sample's footprint)
    let ci = (cy * g.cols + cx) * 3;
    if (reach > 0) {
      let best = -1;
      for (let yy = Math.max(0, cy - reach); yy <= Math.min(g.rows - 1, cy + reach); yy++)
        for (let xx = Math.max(0, cx - reach); xx <= Math.min(g.cols - 1, cx + reach); xx++) {
          const k = (yy * g.cols + xx) * 3;
          const L = 0.2126 * LUT[g.rgb[k]!]! + 0.7152 * LUT[g.rgb[k + 1]!]! + 0.0722 * LUT[g.rgb[k + 2]!]!;
          if (L > best) {
            best = L;
            ci = k;
          }
        }
    }
    let c: Rgb = [g.rgb[ci]!, g.rgb[ci + 1]!, g.rgb[ci + 2]!];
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
  return solveSmoke(pq, pmax, look, probe.words ? AA : SMOKE_PEAK);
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
  if (!holds(SMOKE_CAP)) return SMOKE_CAP;
  if (holds(SMOKE_FLOOR)) return SMOKE_FLOOR;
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
