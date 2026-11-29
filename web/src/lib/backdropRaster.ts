// The page's backdrop as one picture, for WebKit's lens (lib/lensGL.ts bends it; CONTRACTS §62, ADR-120). The layers
// come from lib/glassMirror.ts readPageBackdrop (computed CSS: the browser has already turned every vw, var() and
// keyword into px, % and rgb()), and are painted here as the browser paints them: background colour, then each
// background image from the bottom one up (linear and radial gradients, the owner's picture), each in its own box,
// size and position, with the layer's opacity and blend; the living glows as their pictures (lib/blurredBlob.ts) where
// they are in their drift. Nothing is blurred here: a glow's picture is already soft.

import type { MirrorLayer } from "./glassMirror.ts";

/** Splits a CSS list at its top-level commas (not the ones inside rgb() or a gradient). */
export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Splits at top-level spaces. */
function words(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s.trim()) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** The window, for vw, vh, vmin and vmax (Chromium keeps them in computed gradients; WebKit turns them into px). */
let viewport = { w: typeof window === "undefined" ? 0 : window.innerWidth, h: typeof window === "undefined" ? 0 : window.innerHeight };
export function setViewport(v: { w: number; h: number }) {
  viewport = v;
}

/** A length (px, %, vw, vh, vmin, vmax, or a calc() of them, as % of `of`); null when it is not one. */
export function len(v: string, of: number): number | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(px|%|vw|vh|vmin|vmax)?$/.exec(v);
  if (m) {
    const n = parseFloat(m[1]!);
    switch (m[2]) {
      case "%":
        return (n / 100) * of;
      case "vw":
        return (n / 100) * viewport.w;
      case "vh":
        return (n / 100) * viewport.h;
      case "vmin":
        return (n / 100) * Math.min(viewport.w, viewport.h);
      case "vmax":
        return (n / 100) * Math.max(viewport.w, viewport.h);
      default:
        return n;
    }
  }
  // calc(a + b - c): each term on its own (no products: the stage writes none)
  const c = /^calc\((.*)\)$/.exec(v);
  if (c) {
    let sum = 0;
    for (const [, sign, term] of c[1]!.matchAll(/([+-]?)\s*([^\s+]+(?:\([^)]*\))?)/g)) {
      const t = len(term!, of);
      if (t === null) return null;
      sum += sign === "-" ? -t : t;
    }
    return sum;
  }
  return null;
}

const POS: Record<string, string> = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" };

/** A position (`at x y`, background-position) in a box. */
export function pos(parts: string[], w: number, h: number): [number, number] {
  const p = parts.map((x) => POS[x] ?? x);
  let [x = "50%", y = "50%"] = p;
  if (p.length === 1) y = "50%";
  // (keywords may come y first: "top left")
  if ((parts[0] === "top" || parts[0] === "bottom") && parts[1]) [x, y] = [POS[parts[1]] ?? parts[1], POS[parts[0]]!];
  return [len(x, w) ?? w / 2, len(y, h) ?? h / 2];
}

interface Stop {
  color: string;
  at: number | null;
}

/** The colour stops, their positions as a share of `line` (px or % of it), the missing ones spread evenly. */
export function stops(items: string[], line: number): { color: string; at: number }[] {
  const raw: Stop[] = [];
  for (const it of items) {
    const w = words(it);
    const color = w[0]!;
    const ats = w.slice(1).map((x) => len(x, line));
    if (!ats.length) raw.push({ color, at: null });
    for (const a of ats) raw.push({ color, at: a === null ? null : line ? a / line : 0 });
  }
  if (!raw.length) return [];
  if (raw[0]!.at === null) raw[0]!.at = 0;
  if (raw[raw.length - 1]!.at === null) raw[raw.length - 1]!.at = Math.max(1, ...raw.map((r) => r.at ?? 0));
  // never backwards (CSS: a stop before the one above it sits on it)
  let last = 0;
  for (const r of raw) if (r.at !== null) last = r.at = Math.max(last, r.at);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i]!.at !== null) continue;
    let j = i;
    while (raw[j]!.at === null) j++;
    const a = raw[i - 1]!.at!;
    const b = raw[j]!.at!;
    for (let k = i; k < j; k++) raw[k]!.at = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  return raw.map((r) => ({ color: r.color, at: r.at! }));
}

const CLEAR = /^(transparent|rgba\(\s*[\d.]+,\s*[\d.]+,\s*[\d.]+,\s*0\s*\)|rgb\([^)]*\/\s*0\s*\))$/;

/** A clear stop takes its neighbour's colour (still clear): CSS fades a colour out through its own alpha (premultiplied),
 * where a canvas would fade it through black. */
export function premultiplied(list: { color: string; at: number }[]): { color: string; at: number }[] {
  const rgb = (c: string) => /rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(c);
  const clear = (c: string) => CLEAR.test(c.trim());
  const as0 = (c: string | undefined) => {
    const m = c ? rgb(c) : null;
    return m ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, 0)` : null;
  };
  return list.flatMap((s, i) => {
    if (!clear(s.color)) return [s];
    // the nearest coloured stop on each side: a clear stop between two colours is each of them, clear, at one place
    const before = list.slice(0, i).reverse().find((n) => !clear(n.color));
    const after = list.slice(i + 1).find((n) => !clear(n.color));
    const a = as0(before?.color) ?? as0(after?.color);
    const b = as0(after?.color) ?? a;
    if (!a) return [s];
    return a === b ? [{ color: a, at: s.at }] : [{ color: a, at: s.at }, { color: b!, at: s.at }];
  });
}

/** Adds stops to a canvas gradient that runs over [0, 1] of its line (stops outside it are folded onto its ends). */
function addStops(g: CanvasGradient, list: { color: string; at: number }[]) {
  for (const s of premultiplied(list)) {
    try {
      g.addColorStop(Math.max(0, Math.min(1, s.at)), s.color);
    } catch {
      /* a colour the canvas cannot read: left out */
    }
  }
}

const ANGLES: Record<string, number> = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135, "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315 };

/** Paints one gradient (linear or radial) over a box of w × h at the context's origin. */
export function paintGradient(ctx: CanvasRenderingContext2D, image: string, w: number, h: number): boolean {
  const m = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(image.trim());
  if (!m) return false;
  const kind = m[2];
  const args = splitTop(m[3]!);
  if (kind === "linear") {
    let deg = 180;
    const first = args[0]!;
    if (/^-?[\d.]+(deg|turn|rad|grad)$/.test(first)) {
      const v = parseFloat(first);
      deg = first.endsWith("turn") ? v * 360 : first.endsWith("rad") && !first.endsWith("grad") ? (v * 180) / Math.PI : first.endsWith("grad") ? v * 0.9 : v;
      args.shift();
    } else if (first.startsWith("to ")) {
      deg = ANGLES[first] ?? 180;
      // (to a corner: the line is perpendicular to the diagonal between the two other corners)
      if (first.split(" ").length === 3) {
        // (CSS: the line is perpendicular to the diagonal through the other two corners: atan(h / w) from the vertical)
        const a = (Math.atan2(h, w) * 180) / Math.PI;
        deg = deg === 45 ? 90 - (90 - a) : deg === 135 ? 180 - a : deg === 225 ? 180 + a : 360 - a;
      }
      args.shift();
    }
    const rad = (deg * Math.PI) / 180;
    const line = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
    const dx = (Math.sin(rad) * line) / 2;
    const dy = (-Math.cos(rad) * line) / 2;
    const g = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
    addStops(g, stops(args, line));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return true;
  }
  // radial: [circle|ellipse] [size] [at x y]
  let shape = "ellipse";
  const size: string[] = [];
  let at: string[] = [];
  const head = args[0]!;
  const looksLikeHead = /^(circle|ellipse|closest|farthest|at |calc\(|-?[\d.]+(px|%|vw|vh|vmin|vmax))/.test(head) && !/^(rgb|#|hsl)/.test(head);
  if (looksLikeHead) {
    args.shift();
    const parts = words(head);
    const ai = parts.indexOf("at");
    const before = ai >= 0 ? parts.slice(0, ai) : parts;
    at = ai >= 0 ? parts.slice(ai + 1) : [];
    for (const p of before) {
      if (p === "circle" || p === "ellipse") shape = p;
      else size.push(p);
    }
  }
  const [cx, cy] = pos(at.length ? at : ["center"], w, h);
  const far = (f: (a: number, b: number) => number) => [f(cx, w - cx), f(cy, h - cy)] as const;
  let rx: number;
  let ry: number;
  const kw = size[0] ?? "farthest-corner";
  if (size.length && len(size[0]!, w) !== null) {
    rx = len(size[0]!, w)!;
    ry = size[1] ? (len(size[1], h) ?? rx) : rx;
    if (shape === "circle") ry = rx;
  } else {
    const side = kw.startsWith("closest") ? Math.min : Math.max;
    const [sx, sy] = far(side);
    if (shape === "circle") {
      rx = ry = kw.endsWith("side") ? Math.min(side(sx, sy), side(sx, sy)) : Math.hypot(sx, sy);
      if (kw === "closest-side") rx = ry = Math.min(sx, sy);
      if (kw === "farthest-side") rx = ry = Math.max(sx, sy);
    } else if (kw.endsWith("side")) {
      rx = sx;
      ry = sy;
    } else {
      // a corner: the ellipse through it with the sides' ratio
      rx = sx * Math.SQRT2;
      ry = sy * Math.SQRT2;
    }
  }
  if (!(rx > 0) || !(ry > 0)) return true;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  addStops(g, stops(args, rx));
  ctx.fillStyle = g;
  const k = rx / ry;
  ctx.fillRect(-cx, -cy * k, w, h * k);
  ctx.restore();
  return true;
}

function url(image: string): string | null {
  const m = /^url\((['"]?)(.*)\1\)$/s.exec(image.trim());
  return m ? m[2]! : null;
}

const pictures = new Map<string, Promise<HTMLImageElement | null>>();
function picture(src: string): Promise<HTMLImageElement | null> {
  let p = pictures.get(src);
  if (!p) {
    p = new Promise((done) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = src;
    });
    if (pictures.size > 16) pictures.clear();
    pictures.set(src, p);
  }
  return p;
}

/** Where a background image of natural size iw × ih lies in a box (background-size, background-position). */
export function placeImage(sizeCss: string, posCss: string, w: number, h: number, iw: number, ih: number): { x: number; y: number; w: number; h: number } {
  let dw = iw;
  let dh = ih;
  const s = words(sizeCss || "auto");
  if (s[0] === "cover" || s[0] === "contain") {
    const k = (s[0] === "cover" ? Math.max : Math.min)(w / iw, h / ih);
    dw = iw * k;
    dh = ih * k;
  } else {
    const a = s[0] === "auto" ? null : len(s[0]!, w);
    const b = !s[1] || s[1] === "auto" ? null : len(s[1], h);
    if (a !== null && b !== null) [dw, dh] = [a, b];
    else if (a !== null) [dw, dh] = [a, (a / iw) * ih];
    else if (b !== null) [dw, dh] = [(b / ih) * iw, b];
  }
  const p = words(posCss || "0% 0%");
  const px = (v: string, room: number) => (/%$/.test(v) ? (parseFloat(v) / 100) * room : (len(POS[v] ?? v, room) ?? 0));
  const x = px(POS[p[0] ?? "0%"] ?? p[0] ?? "0%", w - dw);
  const y = px(POS[p[1] ?? "50%"] ?? p[1] ?? "50%", h - dh);
  return { x, y, w: dw, h: dh };
}

/** Paints one layer (its colour and its images, the bottom one first) into ctx, in window px. */
async function paintLayer(ctx: CanvasRenderingContext2D, l: MirrorLayer): Promise<void> {
  ctx.save();
  const alpha = l.css["opacity"] ? parseFloat(l.css["opacity"]) : 1;
  ctx.globalAlpha = Number.isFinite(alpha) ? alpha : 1;
  const blend = l.css["mix-blend-mode"];
  if (blend && blend !== "normal") ctx.globalCompositeOperation = blend as GlobalCompositeOperation;
  if (l.img) {
    const img = await picture(l.img);
    if (img) {
      ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
      const t = l.css["transform"];
      const mm = t && /^matrix\(([^)]*)\)$/.exec(t);
      if (mm) {
        const [a, b, c, d, e, f] = mm[1]!.split(",").map(Number) as [number, number, number, number, number, number];
        ctx.transform(a, b, c, d, e, f);
      }
      ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
    }
    ctx.restore();
    return;
  }
  ctx.translate(l.x, l.y);
  const bg = l.css["background-color"];
  if (bg && bg !== "transparent") {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, l.w, l.h);
  }
  const images = l.css["background-image"] ? splitTop(l.css["background-image"]) : [];
  const sizes = splitTop(l.css["background-size"] ?? "");
  const poses = splitTop(l.css["background-position"] ?? "");
  for (let i = images.length - 1; i >= 0; i--) {
    const im = images[i]!;
    if (im === "none") continue;
    const size = sizes[i % Math.max(1, sizes.length)] ?? "auto";
    const where = poses[i % Math.max(1, poses.length)] ?? "0% 0%";
    const src = url(im);
    if (src) {
      const img = await picture(src);
      if (!img || !img.naturalWidth) continue;
      const r = placeImage(size, where, l.w, l.h, img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, r.x, r.y, r.w, r.h);
      continue;
    }
    // A gradient: its box is the background size (auto: the layer's box), at its position.
    const sw = words(size);
    const gw = sw[0] && sw[0] !== "auto" ? (len(sw[0], l.w) ?? l.w) : l.w;
    const gh = sw[1] && sw[1] !== "auto" ? (len(sw[1], l.h) ?? l.h) : sw[0] && sw[0] !== "auto" && !sw[1] ? gw : l.h;
    if (gw <= 0 || gh <= 0) continue;
    const r = placeImage(`${gw}px ${gh}px`, where, l.w, l.h, gw, gh);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, l.w, l.h);
    ctx.clip();
    ctx.translate(r.x, r.y);
    paintGradient(ctx, im, gw, gh);
    ctx.restore();
  }
  ctx.restore();
}

/** The backdrop as the window shows it, `scale` canvas px per window px; null where nothing can draw it. */
export async function rasterBackdrop(layers: readonly MirrorLayer[], view: { w: number; h: number }, scale: number, doc: Document = document): Promise<HTMLCanvasElement | null> {
  setViewport(view);
  const c = doc.createElement("canvas");
  c.width = Math.max(1, Math.round(view.w * scale));
  c.height = Math.max(1, Math.round(view.h * scale));
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  for (const l of layers) await paintLayer(ctx, l);
  return c;
}
