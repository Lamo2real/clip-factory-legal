// Clear glass with a scrim only under the words (owner, 2026-11-29, again: the right side of the reference pictures,
// glass you can clearly see through; CONTRACTS §63 G4). A glass surface's tint (its measured veil, the one every AA
// floor is worked out for) lies only where something must be read or tapped, as a small plate held tight to it: one
// per line of words (padded SCRIM_PAD), one per icon, and one under each picture, field, control and filled box, the
// shape of its own box and corners. Each plate's edge steps out over SCRIM_FEATHER px (hard-ish, never a soft wash:
// owner, 2026-11-30, "no tint across the pane"). Everywhere else the surface is clear glass: the bent backdrop,
// undimmed. Under every word the veil and the dimming are exactly what they were, so every contrast holds.
//
// The scrim is a picture at the surface's own size (one px per CSS px), drawn again only when the surface's content
// or size changes. It masks the tint layer above the lens (.lg-mirror::after) and tells the lens where to dim
// (lib/lensGL.ts). Zero blur: plates and steps only.

/** Clear glass keeps this much of its tint (0..1): none, crystal clear (owner, 2026-11-30: no colour across the pane;
 * its rim light and bevel say where it is). */
export const SCRIM_BASE = 0;
/** Room kept around each line of words, at full tint (CSS px). Large or italic words keep one more (their ink
 * overhangs the line box). */
export const SCRIM_PAD = 4;
/** Room kept around an icon, and around a filled box, a control or a field (its own fill already lies under its words). */
export const SCRIM_PAD_ICON = 3;
export const SCRIM_PAD_BOX = 2;
/** The plate's edge: it steps out to the clear glass over this many CSS px (a quarter of the tint per px). */
export const SCRIM_FEATHER = 3;
/** The scrim's resolution: one px for this many CSS px. */
export const SCRIM_STEP = 1;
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
  /** room around it at full tint (CSS px; SCRIM_PAD when left out) */
  pad?: number;
  /** its own corner radius (CSS px, before the room around it) */
  r?: number;
}

function filled(cs: CSSStyleDeclaration): boolean {
  const bg = cs.backgroundColor;
  return cs.backgroundImage !== "none" || (!!bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg)) || (cs.borderStyle !== "none" && parseFloat(cs.borderWidth) > 0 && !/rgba\([^)]*,\s*0\)$|transparent/.test(cs.borderColor));
}

/** A box whose own rows scroll (overflow auto or scroll, with more in it than it shows). */
function scroller(c: Element, cs: CSSStyleDeclaration): boolean {
  if (!/(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`)) return false;
  return c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1;
}

/** A box that cuts off what reaches past it (any overflow but visible). */
function clips(cs: CSSStyleDeclaration): boolean {
  return cs.overflowX !== "visible" || cs.overflowY !== "visible";
}

/**
 * Everything inside `el` that must be read or tapped, in the surface's padding box (CSS px): every line of words,
 * every icon, picture, field and control, and every filled box (glass inside glass, a chip, a well). Nothing of
 * another bending surface inside it (it has its own) or of the lens itself. Null past SCRIM_MAX marks.
 *
 * A box inside it whose rows scroll is one mark, its own box at full tint (its words move under the scrim with every
 * scroll, ahead of any script on WebKit's compositor: they must never land, even for a frame, on the clear glass). What
 * a box cuts off (overflow) is not read: each mark is cut to the boxes that clip it, and left out when nothing shows.
 */
export function readMarks(el: HTMLElement): Mark[] | null {
  const all = el.querySelectorAll<HTMLElement>("*");
  // (past this many elements the whole pane keeps its tint: a long list would cost more than its scrim shows)
  if (all.length > SCRIM_MAX * 4) return null;
  const box = el.getBoundingClientRect();
  const ox = box.left + el.clientLeft;
  const oy = box.top + el.clientTop;
  const out: Mark[] = [];
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const style = (c: Element) => {
    let cs = styles.get(c);
    if (!cs) styles.set(c, (cs = view.getComputedStyle(c)));
    return cs;
  };
  const foreign = (n: Node): boolean => {
    const p = n.nodeType === 1 ? (n as Element) : n.parentElement;
    if (!p) return true;
    if (p.closest(".lg-mirror")) return true;
    const owner = p.closest(".lg-mirrored");
    return !!owner && owner !== el;
  };
  // (the boxes whose rows scroll: each one mark, nothing inside it read on its own)
  const scrollers: HTMLElement[] = [];
  for (const c of Array.from(all)) if (!foreign(c) && !scrollers.some((s) => s.contains(c)) && scroller(c, style(c))) scrollers.push(c);
  const inScroller = (n: Node) => scrollers.some((s) => s.contains(n));
  // (what each element is cut to by the boxes around it, inside `el`: null, nothing cuts it)
  const cuts = new Map<Element, { l: number; t: number; r: number; b: number } | null>();
  const cutOf = (c: Element | null): { l: number; t: number; r: number; b: number } | null => {
    if (!c || c === el || !el.contains(c)) return null;
    if (cuts.has(c)) return cuts.get(c)!;
    let cut = cutOf(c.parentElement);
    const cs = style(c);
    if (clips(cs)) {
      const r = c.getBoundingClientRect();
      const own = { l: r.left + c.clientLeft, t: r.top + c.clientTop, r: r.left + c.clientLeft + c.clientWidth, b: r.top + c.clientTop + c.clientHeight };
      cut = cut ? { l: Math.max(cut.l, own.l), t: Math.max(cut.t, own.t), r: Math.min(cut.r, own.r), b: Math.min(cut.b, own.b) } : own;
    }
    cuts.set(c, cut);
    return cut;
  };
  const add = (r: DOMRect | DOMRectReadOnly, pad = SCRIM_PAD, rad = 2, cut: { l: number; t: number; r: number; b: number } | null = null) => {
    let { left, top, right, bottom } = r;
    if (cut) {
      left = Math.max(left, cut.l);
      top = Math.max(top, cut.t);
      right = Math.min(right, cut.r);
      bottom = Math.min(bottom, cut.b);
    }
    if (right - left < 0.5 || bottom - top < 0.5) return;
    out.push({ x: left - ox, y: top - oy, w: right - left, h: bottom - top, pad, r: rad });
  };
  const radius = (cs: CSSStyleDeclaration, r: DOMRect) => Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
  for (const s of scrollers) {
    const r = s.getBoundingClientRect();
    add(r, SCRIM_PAD_BOX, radius(style(s), r), cutOf(s.parentElement));
  }
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue || !n.nodeValue.trim() || foreign(n) || inScroller(n)) continue;
    range.selectNodeContents(n);
    // (large or italic words: their ink overhangs the line box, so one px more room)
    const ts = style(n.parentElement!);
    const pad = parseFloat(ts.fontSize) >= 28 || ts.fontStyle !== "normal" ? SCRIM_PAD + 1 : SCRIM_PAD;
    const cut = cutOf(n.parentElement);
    for (const r of Array.from(range.getClientRects())) add(r, pad, 2, cut);
    if (out.length > SCRIM_MAX) return null;
  }
  for (const c of Array.from(all)) {
    if (foreign(c) || inScroller(c)) continue;
    const cs = style(c);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const solid = c.matches(SOLID);
    if (!solid && !filled(cs)) continue;
    const r = c.getBoundingClientRect();
    const cut = cutOf(c.parentElement);
    // (an icon: a small plate around it; a round meter, a progress ring: a round plate; a picture: its own box; a
    // control, a field or a filled box: its own shape)
    const ring = Math.abs(r.width - r.height) < 2 && r.width >= 40 && !!c.closest("[role=progressbar], [role=meter], progress, meter");
    if (ring) add(r, SCRIM_PAD_ICON, r.width / 2, cut);
    else if (c.matches("svg, [role=img]") && !filled(cs)) add(r, SCRIM_PAD_ICON, 3, cut);
    else if (c.matches("img, picture, video, canvas")) add(r, 0, radius(cs, r), cut);
    else add(r, SCRIM_PAD_BOX, radius(cs, r), cut);
    if (out.length > SCRIM_MAX) return null;
  }
  for (const o of Array.from(doc.querySelectorAll<HTMLElement>(OVER))) {
    if (el.contains(o) || o.contains(el)) continue;
    const r = o.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= box.left || r.left >= box.right || r.bottom <= box.top || r.top >= box.bottom) continue;
    add(r, SCRIM_PAD_BOX, radius(view.getComputedStyle(o), r));
  }
  return out;
}

/** Whether every line of these words lies inside a mark and its room (words that changed in place but still fit
 * their plates, a count with tabular figures: no new scrim needed at once). */
export function insideMarks(el: HTMLElement, marks: readonly Mark[] | null, texts: Iterable<Node>): boolean {
  if (!marks) return true;
  const box = el.getBoundingClientRect();
  const ox = box.left + el.clientLeft;
  const oy = box.top + el.clientTop;
  const range = el.ownerDocument.createRange();
  for (const n of texts) {
    if (!n.isConnected || !el.contains(n)) continue;
    range.selectNodeContents(n);
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      const x = r.left - ox;
      const y = r.top - oy;
      const fits = marks.some((m) => {
        const p = m.pad ?? SCRIM_PAD;
        return x >= m.x - p && y >= m.y - p && x + r.width <= m.x + m.w + p && y + r.height <= m.y + m.h + p;
      });
      if (!fits) return false;
    }
  }
  return true;
}

/** How much of the tint lies `d` CSS px past a mark's room (0..1): all of it inside, then a step down every px. */
export function scrimAlpha(d: number): number {
  if (d <= 0) return 1;
  if (d > SCRIM_FEATHER) return SCRIM_BASE;
  return Math.max(SCRIM_BASE, 1 - Math.ceil(d) / (SCRIM_FEATHER + 1));
}

/**
 * The scrim for a surface of w × h (CSS px) with these marks, as a canvas at 1 / SCRIM_STEP of its size: alpha 1 under
 * every mark and its room, stepping down to SCRIM_BASE over SCRIM_FEATHER px. `marks` null: the whole surface at full
 * tint.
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
  // The edge: rings from the outside in, one px apart, each filled once as one shape (so plates that touch never add
  // up), each laying more tint over the last, so the steps are exact (a quarter, a half, three quarters), then every
  // mark and its room at full tint. No blur anywhere.
  for (let i = SCRIM_FEATHER; i >= 0; i--) {
    // (over what the rings outside it laid, this ring brings the tint to scrimAlpha of its own distance)
    const want = scrimAlpha(i - 0.5);
    const under = i === SCRIM_FEATHER ? SCRIM_BASE : scrimAlpha(i + 0.5);
    ctx.globalAlpha = i === 0 ? 1 : (want - under) / (1 - under);
    ctx.beginPath();
    for (const m of marks) {
      const grow = (m.pad ?? SCRIM_PAD) + i;
      shape(ctx, m.x - grow, m.y - grow, m.w + 2 * grow, m.h + 2 * grow, (m.r ?? 2) + grow);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return c;
}

/**
 * The same scrim as drawScrim, as an SVG picture for the tint layer's mask (a CSS url()): the browser draws it at the
 * screen's own resolution, and laying it costs no picture encoding on the page's thread (a PNG of a large pane took
 * 4 to 10 ms in WebKit). Each ring is one group at its own opacity, so plates that touch never add up, as on the canvas.
 */
export function scrimSvg(w: number, h: number, marks: readonly Mark[] | null): string {
  const n = (v: number) => +v.toFixed(2);
  const W = n(Math.max(1, w));
  const H = n(Math.max(1, h));
  let body = "";
  if (!marks) body = `<rect width="${W}" height="${H}"/>`;
  else {
    if (SCRIM_BASE > 0) body += `<rect width="${W}" height="${H}" opacity="${SCRIM_BASE}"/>`;
    for (let i = SCRIM_FEATHER; i >= 0; i--) {
      const want = scrimAlpha(i - 0.5);
      const under = i === SCRIM_FEATHER ? SCRIM_BASE : scrimAlpha(i + 0.5);
      const a = i === 0 ? 1 : (want - under) / (1 - under);
      if (a <= 0) continue;
      let g = "";
      for (const m of marks) {
        const grow = (m.pad ?? SCRIM_PAD) + i;
        const rw = m.w + 2 * grow;
        const rh = m.h + 2 * grow;
        const r = Math.max(0, Math.min((m.r ?? 2) + grow, rw / 2, rh / 2));
        g += `<rect x="${n(m.x - grow)}" y="${n(m.y - grow)}" width="${n(rw)}" height="${n(rh)}" rx="${n(r)}"/>`;
      }
      body += a >= 1 ? g : `<g opacity="${+a.toFixed(4)}">${g}</g>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" fill="#fff">${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function shape(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  else ctx.rect(x, y, w, h);
}
