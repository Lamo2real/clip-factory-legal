// Clear glass with a scrim only under the words (owner, 2026-11-29, again: the right side of the reference pictures,
// glass you can clearly see through; CONTRACTS §63 G4). A glass surface's tint (its measured veil, the one every AA
// floor is worked out for) lies only where something must be read or tapped: under its words, icons, pictures, fields,
// controls and any glass or fill inside it, each padded by SCRIM_PAD and eased out over SCRIM_FEATHER. Everywhere else
// the surface is clear glass: the bent backdrop, undimmed, with only a breath of its tint (SCRIM_BASE) so a pane still
// reads as a pane. Under every word the veil and the dimming are exactly what they were, so every contrast holds.
//
// The scrim is a small picture (a quarter of the surface's size: it is soft by nature), drawn again only when the
// surface's content or size changes. It masks the tint layer above the lens (.lg-mirror::after) and tells the lens
// where to dim (lib/lensGL.ts).

/** Clear glass keeps this much of its tint (0..1): none, crystal clear (owner, 2026-11-30: no colour across the pane;
 * its rim light and bevel say where it is). */
export const SCRIM_BASE = 0;
/** Room kept around everything read or tapped, at full tint (CSS px). */
export const SCRIM_PAD = 10;
/** Over this much more (CSS px) the tint eases out to the clear glass. */
export const SCRIM_FEATHER = 22;
/** The scrim's resolution: one px for this many CSS px. */
export const SCRIM_STEP = 2;
/** Past this many marks the whole surface keeps its tint (a long list: the scrim would cost more than it shows). */
export const SCRIM_MAX = 400;

/** What must be read or tapped, besides words: these take the full tint under them. */
const SOLID = "svg, img, picture, video, canvas, input, textarea, select, button, [role=button], [role=img], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=progressbar], progress, meter, hr";

/** Glass of the shell that floats over a pane without being inside it (the workspace switch and its Live chip, on the
 * sidebar or Clips Funded's rail): its words were worked out over the pane's tint, so the pane keeps its tint there. */
const OVER = ".ws-switch, .live-dot";

export interface Mark {
  x: number;
  y: number;
  w: number;
  h: number;
}

function filled(cs: CSSStyleDeclaration): boolean {
  const bg = cs.backgroundColor;
  return cs.backgroundImage !== "none" || (!!bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg)) || (cs.borderStyle !== "none" && parseFloat(cs.borderWidth) > 0 && !/rgba\([^)]*,\s*0\)$|transparent/.test(cs.borderColor));
}

/**
 * Everything inside `el` that must be read or tapped, in the surface's padding box (CSS px): every line of words,
 * every icon, picture, field and control, and every filled box (glass inside glass, a chip, a well). Nothing of
 * another bending surface inside it (it has its own) or of the lens itself. Null past SCRIM_MAX marks.
 */
export function readMarks(el: HTMLElement): Mark[] | null {
  const box = el.getBoundingClientRect();
  const ox = box.left + el.clientLeft;
  const oy = box.top + el.clientTop;
  const out: Mark[] = [];
  const add = (r: DOMRect | DOMRectReadOnly) => {
    if (r.width < 0.5 || r.height < 0.5) return;
    out.push({ x: r.left - ox, y: r.top - oy, w: r.width, h: r.height });
  };
  const foreign = (n: Node): boolean => {
    const p = n.nodeType === 1 ? (n as Element) : n.parentElement;
    if (!p) return true;
    if (p.closest(".lg-mirror")) return true;
    const owner = p.closest(".lg-mirrored");
    return !!owner && owner !== el;
  };
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue || !n.nodeValue.trim() || foreign(n)) continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) add(r);
    if (out.length > SCRIM_MAX) return null;
  }
  const all = el.querySelectorAll<HTMLElement>("*");
  // (past this many elements the whole pane keeps its tint: a long list would cost more than its scrim shows)
  if (all.length > SCRIM_MAX * 4) return null;
  for (const c of Array.from(all)) {
    if (foreign(c)) continue;
    const cs = view.getComputedStyle(c);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    if (c.matches(SOLID) || filled(cs)) add(c.getBoundingClientRect());
    if (out.length > SCRIM_MAX) return null;
  }
  for (const o of Array.from(doc.querySelectorAll<HTMLElement>(OVER))) {
    if (el.contains(o) || o.contains(el)) continue;
    const r = o.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) continue;
    add(r);
  }
  return out;
}

/**
 * The scrim for a surface of w × h (CSS px) with these marks, as a canvas at 1 / SCRIM_STEP of its size: alpha 1 under
 * every mark and its padding, easing to SCRIM_BASE over the feather. `marks` null: the whole surface at full tint.
 */
export function drawScrim(doc: Document, w: number, h: number, marks: readonly Mark[] | null, into?: HTMLCanvasElement): HTMLCanvasElement | null {
  const c = into ?? doc.createElement("canvas");
  const cw = Math.max(1, Math.ceil(w / SCRIM_STEP));
  const ch = Math.max(1, Math.ceil(h / SCRIM_STEP));
  if (c.width !== cw) c.width = cw;
  if (c.height !== ch) c.height = ch;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.scale(1 / SCRIM_STEP, 1 / SCRIM_STEP);
  ctx.fillStyle = "#fff";
  if (!marks) {
    ctx.fillRect(0, 0, w, h);
    return c;
  }
  ctx.globalAlpha = SCRIM_BASE;
  ctx.fillRect(0, 0, w, h);
  // The feather: rings from the outside in, each a little more tint (they add up smoothly), the mark and its padding
  // at full tint.
  const RINGS = 12;
  for (let i = RINGS; i >= 0; i--) {
    const grow = SCRIM_PAD + (SCRIM_FEATHER * i) / RINGS;
    ctx.globalAlpha = i === 0 ? 1 : 0.2;
    for (const m of marks) roundRect(ctx, m.x - grow, m.y - grow, m.w + 2 * grow, m.h + 2 * grow, Math.min(grow + 4, 28));
  }
  ctx.globalAlpha = 1;
  return c;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}
