// What the page's backdrop paints, layer by layer, for WebKit's liquid glass (lib/mirrorGlass.ts: owner, 2026-11-29,
// "exchange every single spot where we use css blur to real glass"; CONTRACTS §62, ADR-120). Both apps own what is
// behind their glass: Clip Factory's backdrop (components/Backdrop.tsx: its living colours, the owner's picture or
// colours) and Clips Funded's stage (.stories-app::before, by its neutral marker [data-own-glass]). Each layer is read
// as computed now (its gradients, the owner's picture with its veil, the shade under a phone's clock), and the living
// backdrop's glows as the pictures lib/blurredBlob.ts draws for a phone's status bar (blurred once, never again), where
// they are now in their drift. lib/backdropRaster.ts paints them into one picture.
// The desktop behind the window (See-through in the app) is not part of the page: nothing to copy (§60 L10).

import { blurredBlobField, blobPicture, BLOB_SHAPES, colourBlobShapes, type BlobShape } from "./blurredBlob.ts";

/** One painted layer of the backdrop, in window px. */
export interface MirrorLayer {
  x: number;
  y: number;
  w: number;
  h: number;
  /** CSS for the layer (its background, opacity, blend, transform), as computed on the page */
  css: Record<string, string>;
  /** a picture to show instead of a background (a living glow, blurred once) */
  img?: string;
}

const COPIED = [
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "background-repeat",
  "opacity",
  "mix-blend-mode",
  "border-radius",
] as const;

function css(cs: CSSStyleDeclaration): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of COPIED) {
    const v = cs.getPropertyValue(k);
    if (v) out[k] = v;
  }
  return out;
}

function paints(cs: CSSStyleDeclaration): boolean {
  if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
  const bg = cs.backgroundColor;
  return cs.backgroundImage !== "none" || (!!bg && bg !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(bg));
}

/** A visible own-glass page (Clips Funded's .stories-app, by its neutral marker): its stage is its ::before. */
function ownStage(doc: Document): HTMLElement | null {
  const view = doc.defaultView;
  if (!view) return null;
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-own-glass]"))) {
    if (!el.getClientRects().length) continue;
    const cs = view.getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    if (el.closest("[hidden]")) continue;
    return el;
  }
  return null;
}

const glows = new Map<string, string | null>();

/** The living glows of Clip Factory's backdrop, as pictures where they are now in their drift. */
function glowLayers(backdrop: HTMLElement, origin: DOMRect, shapes: Partial<Record<string, BlobShape>>): MirrorLayer[] {
  const view = backdrop.ownerDocument.defaultView!;
  const out: MirrorLayer[] = [];
  for (const el of Array.from(backdrop.querySelectorAll<HTMLElement>(":scope > .blob"))) {
    const name = /\bblob--([a-e])\b/.exec(el.className)?.[1];
    const shape = name ? shapes[name] : undefined;
    const cs = view.getComputedStyle(el);
    if (!shape || cs.display === "none") continue;
    const size = parseFloat(cs.width);
    if (!size) continue;
    const sigma = Number(/blur\(([\d.]+)px\)/.exec(cs.filter)?.[1] ?? 0);
    const key = `${size}|${sigma}|${shape.at}|${shape.stop}|${shape.rgb}|${shape.alpha}`;
    let src = glows.get(key);
    let reach = Math.ceil(3 * sigma);
    if (src === undefined) {
      const field = blurredBlobField(size, shape, sigma);
      reach = field.reach;
      src = blobPicture(field, shape.rgb, backdrop.ownerDocument);
      if (glows.size > 32) glows.clear();
      glows.set(key, src);
    }
    if (!src) continue;
    const left = origin.left + el.offsetLeft - reach;
    const top = origin.top + el.offsetTop - reach;
    const side = size + 2 * reach;
    out.push({ x: left, y: top, w: side, h: side, css: { transform: cs.transform, opacity: cs.opacity }, img: src });
  }
  return out;
}

/**
 * What the page's backdrop paints now, layer by layer in window px; null where there is nothing of the page's own to
 * copy (the desktop behind the window, no backdrop at all); undefined while the app's backdrop is not on screen (the
 * other app is): its copy is kept as it was, so back on screen nothing is drawn again or pops.
 * `which`: Clip Factory's backdrop ("clip"), Clips Funded's stage ("own"), or whichever is on screen ("any"). Each
 * app's watcher reads its own, so a surface never shows the other app's backdrop.
 */
export function readPageBackdrop(doc: Document = document, which: "any" | "clip" | "own" = "any"): MirrorLayer[] | null | undefined {
  const view = doc.defaultView;
  if (!view || doc.documentElement.classList.contains("see-through")) return null;
  const vw = view.innerWidth;
  const vh = view.innerHeight;
  const stage = which === "clip" ? null : ownStage(doc);
  if (which === "own" && !stage) return doc.querySelector("[data-own-glass]") ? undefined : null;
  if (stage) {
    // Clips Funded's stage: one fixed layer over the window, every light of it in its background.
    const cs = view.getComputedStyle(stage, "::before");
    if (!paints(cs)) return null;
    const base = view.getComputedStyle(stage);
    const layers: MirrorLayer[] = [];
    if (paints(base)) layers.push({ x: 0, y: 0, w: vw, h: vh, css: { "background-color": base.backgroundColor } });
    layers.push({ x: 0, y: 0, w: vw, h: vh, css: css(cs) });
    return layers;
  }
  const backdrop = doc.querySelector<HTMLElement>(".backdrop:not(.backdrop--cover):not(.backdrop--away):not(.backdrop--window)");
  if (!backdrop) return doc.querySelector(".backdrop.backdrop--away:not(.backdrop--cover)") ? undefined : null;
  const box = backdrop.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const own = view.getComputedStyle(backdrop);
  const layers: MirrorLayer[] = [];
  layers.push({ x: box.left, y: box.top, w: box.width, h: box.height, css: { ...css(own), opacity: "1" } });
  const colours = backdrop.classList.contains("backdrop--colours") ? (backdrop.dataset.colours ?? "").split(" ").filter(Boolean) : null;
  const shapes = backdrop.classList.contains("has-image") ? {} : colours ? colourBlobShapes(colours) : BLOB_SHAPES;
  layers.push(...glowLayers(backdrop, box, shapes));
  for (const el of Array.from(backdrop.children) as HTMLElement[]) {
    if (el.classList.contains("blob")) continue;
    const cs = view.getComputedStyle(el);
    if (!paints(cs)) continue;
    const r = el.getBoundingClientRect();
    // (the grain is a texture of its own, too fine to see bent, and the Frosted look's caustics a 0.06 shimmer that
    // never stops moving: both left out, so the copy is drawn again only when the look changes)
    if (el.classList.contains("backdrop__grain") || el.classList.contains("backdrop__caustic")) continue;
    layers.push({ x: r.left, y: r.top, w: r.width, h: r.height, css: css(cs) });
  }
  // The picture's veil (.backdrop.has-image::after), over everything but the shade.
  const after = view.getComputedStyle(backdrop, "::after");
  if (backdrop.classList.contains("has-image") && paints(after)) layers.push({ x: box.left, y: box.top, w: box.width, h: box.height, css: css(after) });
  return layers;
}

/** A short, stable signature of a copy (where its layers are and what they paint, not where a glow is in its drift). */
export function layersKey(layers: readonly MirrorLayer[] | null): string {
  if (!layers) return "";
  return layers
    .map((l) => (l.img ? `img:${l.img.length}:${Math.round(l.w)}` : `${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.w)},${Math.round(l.h)}|${l.css["background-image"] ?? ""}|${l.css["background-color"] ?? ""}|${l.css["opacity"] ?? ""}`))
    .join(";");
}
