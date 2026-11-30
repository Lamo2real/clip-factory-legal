// Real liquid glass (owner, 2026-11-29: "exchange every single spot where we use css blur to real glass"; CONTRACTS
// §60, ADR-117). Shared by both apps: Clip Factory's surfaces (app/useLiquidGlass.ts) and Clips Funded's
// (stories/glass/lens.ts) each watch their own glass with `watchLiquidGlass`, with their own selector and tokens.
//
// A glass surface bends what is behind it like a lens: a displacement map drawn at the surface's own size and corner
// radius (a stretched map would make the corners uneven) pushes the backdrop inwards in a band at the rim, strongest at
// the very edge, as the thick rounded edge of real glass does, and magnifies the middle a little. A soft specular
// light lies along the rim (bright top left, where the key light is, faint bottom right), the colours split a little
// at the rim (the prism fringe, `fringe`), and the middle stays sharp: no blur anywhere (§63). Never animated: the map
// is a still picture, rebuilt only when the size changes.
//
// Where it works: Chromium (Chrome, Edge, the Windows app's WebView2) runs an SVG filter inside backdrop-filter.
// WebKit (Safari, the iPhone, the Mac app's WKWebView) ignores url() there: it runs the same lens on the GPU over a
// copy of the backdrop (lib/mirrorGlass.ts, ADR-122). Nothing here runs in WebKit.
//
// Cost (WebView2 had a hover lag with one turbulence filter per card, ADR-87): one filter per distinct size (rows of
// the same size share one), a still map at half resolution, three displacement passes (the fringe), no blur and no
// turbulence;
// at most `budget` surfaces and `maxArea` window areas of glass bend on a screen, in document order (never by scroll:
// a surface's filter does not change while the owner scrolls). The rest keep the CSS glass.

export interface LensShape {
  w: number;
  h: number;
  /** the corner radius in px (the surface's border-radius) */
  radius: number;
  /** how wide the bending rim is, px */
  band: number;
  /** how far the light moves at the very rim, px (at most LENS_FOLD of the band, so the picture never folds) */
  depth: number;
  /** how far the middle magnifies at the edge of the surface, px (a gentle lens across the whole pane) */
  mag: number;
  /** the magnifier (owner, 2026-11-30: "almost like a increasing glass ... the kind of thing that detectives have"):
   * the backdrop zoomed this much at the middle (1: none) ... */
  zoom?: number;
  /** ... and easing off towards the rim, so its lines bow outwards there (barrel; 0: an even zoom) */
  barrel?: number;
}

/** The deepest bend for a band: past half of it, the bent picture would fold over itself at the edge. */
export const LENS_FOLD = 0.48;
/** The map is drawn at this fraction of the surface's size (smooth everywhere, so nothing is lost; a quarter the work). */
export const MAP_SCALE = 0.5;
/** Where the key light is, seen from the surface (the top left, as every light in the app: the logic of light). */
const LIGHT = { x: -0.62, y: -0.78 };

/**
 * The map's colour at (x, y), in the surface's px: red carries x and green carries y (128 = still), blue the
 * specular light. Inside the band the backdrop is read from further in (never from outside, where there is nothing to
 * read), most at the very edge, easing to nothing at the band's inner side; the whole surface magnifies a little.
 * Rounded corners bend along their own curve.
 */
export function lensPixel(x: number, y: number, { w, h, radius, band, depth, mag, zoom = 1, barrel = 0 }: LensShape): [number, number, number] {
  // (the rim bends along a corner at least as round as the band is wide: a sharper one would turn the light's way in by
  // 90 degrees at the corner's diagonal, a wedge in the bent picture)
  const r = Math.max(0, Math.min(Math.max(radius, band), w / 2, h / 2));
  // The signed distance to the rounded rectangle's edge (`inside`, positive inside) and the way out from it (n).
  const px = x - w / 2;
  const py = y - h / 2;
  const qx = Math.abs(px) - (w / 2 - r);
  const qy = Math.abs(py) - (h / 2 - r);
  let nx: number;
  let ny: number;
  let inside: number;
  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy) || 1;
    nx = (qx / len) * Math.sign(px);
    ny = (qy / len) * Math.sign(py);
    inside = r - Math.hypot(qx, qy);
  } else if (qx > qy) {
    nx = Math.sign(px);
    ny = 0;
    inside = r - qx;
  } else {
    nx = 0;
    ny = Math.sign(py);
    inside = r - qy;
  }
  const b = Math.max(1, band);
  // (outside the surface's own rounded corner, clipped away by its border radius, nothing is laid)
  const r0 = Math.max(0, Math.min(radius, w / 2, h / 2));
  const ox = Math.abs(px) - (w / 2 - r0);
  const oy = Math.abs(py) - (h / 2 - r0);
  const outside = ox > 0 && oy > 0 && Math.hypot(ox, oy) > r0 + 1;
  const t = outside || inside >= b ? 0 : 1 - Math.min(b, Math.max(0, inside)) / b;
  // The rim: a quarter-round edge bends most where it is steepest, at the very edge (t² keeps it smooth inwards).
  const bend = t * t * Math.min(depth, b * LENS_FOLD);
  // The middle: a gentle magnifier, reading from a little nearer the centre the further out a point is.
  const mx = w > 0 ? (px / (w / 2)) * mag : 0;
  const my = h > 0 ? (py / (h / 2)) * mag : 0;
  // The magnifier: read from nearer the middle by 1 / zoom, easing towards the rim (barrel): a thick convex lens.
  const [zx, zy] = zoomShift(px, py, w, h, zoom, barrel);
  // Read from inside: at the left rim (n points left) look to the right, so red goes over 128.
  const dx = -nx * bend - mx + zx;
  const dy = -ny * bend - my + zy;
  const full = lensReach({ w, h, band, depth, mag, zoom, barrel });
  // The specular light: where the rim faces the key light, strongest at the very edge; a faint second light where
  // the light leaves the glass (bottom right).
  // (the light lies towards LIGHT: a rim whose outward normal points that way faces it)
  const facing = nx * LIGHT.x + ny * LIGHT.y;
  const spec = t === 0 ? 0 : Math.pow(t, 3) * (facing > 0 ? facing : -facing * 0.35);
  return [Math.round(128 + (dx / full) * 127), Math.round(128 + (dy / full) * 127), Math.round(Math.min(1, spec) * 255)];
}

/** The magnifier's shift at (px, py) from the middle of a w × h surface: where it reads from, minus where it is. */
export function zoomShift(px: number, py: number, w: number, h: number, zoom: number, barrel: number): [number, number] {
  if (zoom === 1 && barrel === 0) return [0, 0];
  const ux = w > 0 ? px / (w / 2) : 0;
  const uy = h > 0 ? py / (h / 2) : 0;
  // (rho² 1 at a corner, 0.5 at the middle of a side)
  const k = (1 + barrel * ((ux * ux + uy * uy) / 2)) / zoom - 1;
  return [px * k, py * k];
}

/** The farthest the lens moves the backdrop anywhere on a surface (its map's full swing). */
export function lensReach(shape: Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel"> & { w?: number; h?: number }): number {
  const zoom = shape.zoom ?? 1;
  const barrel = shape.barrel ?? 0;
  const half = Math.max(shape.w ?? 0, shape.h ?? 0) / 2;
  const z = zoom === 1 && barrel === 0 ? 0 : half * Math.max(Math.abs(1 / zoom - 1), Math.abs((1 + barrel) / zoom - 1));
  return Math.max(1, Math.min(shape.depth, Math.max(1, shape.band) * LENS_FOLD) + shape.mag + z);
}

/** How far a full 0..255 swing of the map moves the backdrop, for feDisplacementMap's `scale`. */
export function lensScale(shape: Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel"> & { w?: number; h?: number }): number {
  return Number((lensReach(shape) / 0.498).toFixed(1));
}

/** The map as RGBA pixels (row by row) at `sx` × `sy` of the surface's size (MAP_SCALE). */
export function lensPixels(shape: LensShape, scale = MAP_SCALE): { data: Uint8ClampedArray<ArrayBuffer>; w: number; h: number } {
  const w = Math.max(1, Math.round(shape.w * scale));
  const h = Math.max(1, Math.round(shape.h * scale));
  const data = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  const fx = shape.w / w;
  const fy = shape.h / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = lensPixel((x + 0.5) * fx, (y + 0.5) * fy, shape);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { data, w, h };
}

/** Maps already drawn, by shape (a page the owner comes back to draws none again); the oldest go past MAP_CACHE. */
const maps = new Map<string, string>();
const MAP_CACHE = 48;

/** The map as a PNG data URL (a canvas), or null where there is no canvas (tests, old browsers). */
export function lensMapUrl(shape: LensShape): string | null {
  if (typeof document === "undefined") return null;
  const key = `${shape.w}x${shape.h}|${shape.radius}|${shape.band}|${shape.depth}|${shape.mag}|${shape.zoom ?? 1}|${shape.barrel ?? 0}`;
  const had = maps.get(key);
  if (had) return had;
  const url = drawMap(shape);
  if (url) {
    maps.set(key, url);
    if (maps.size > MAP_CACHE) maps.delete(maps.keys().next().value!);
  }
  return url;
}

function drawMap(shape: LensShape): string | null {
  try {
    const { data, w, h } = lensPixels(shape);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.putImageData(new ImageData(data, w, h), 0, 0);
    return c.toDataURL("image/png");
  } catch {
    return null;
  }
}

export interface FilterPart {
  tag: string;
  attrs: Record<string, string>;
  children?: FilterPart[];
}

export interface LensLook {
  /** how far the colours split at the rim (the prism fringe of thick glass): red bends this much more, blue this much
   * less, as a share of the bend (0: no fringe). The middle bends nothing, so it never splits: it stays sharp. */
  fringe: number;
  /** how bright the specular rim is at its brightest, 0..1 (the top layer brightest) */
  spec: number;
}

export interface FilterBox {
  /** how many displacement passes the fringe may take: 3 (red, green, blue apart), 2 (red apart) or 1 (no fringe) */
  passes?: 1 | 2 | 3;
}

/**
 * The filter's inside: the backdrop bent by the map (rim and middle), each colour by a slightly different amount at the
 * rim (the prism fringe of thick glass; the middle bends nothing, so it stays sharp), then the specular light from the
 * map's blue laid over it in white. No blur anywhere, no turbulence.
 */
export function lensFilterParts(mapUrl: string, size: { w: number; h: number }, shape: Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel">, look: LensLook, at: FilterBox = {}): FilterPart[] {
  const k = Math.max(0, Math.min(1, look.spec)).toFixed(3);
  const scale = lensScale({ ...shape, w: size.w, h: size.h });
  const image: Record<string, string> = { href: mapUrl, x: "0", y: "0", width: String(size.w), height: String(size.h), preserveAspectRatio: "none", result: "map" };
  const parts: FilterPart[] = [{ tag: "feImage", attrs: image }];
  const fringe = Math.max(0, Math.min(0.4, look.fringe));
  const passes = fringe > 0 ? (at.passes ?? 3) : 1;
  const disp = (sc: number, result: string): FilterPart => ({ tag: "feDisplacementMap", attrs: { in: "SourceGraphic", in2: "map", scale: sc.toFixed(2), xChannelSelector: "R", yChannelSelector: "G", result } });
  const keep = (from: string, m: string, result: string): FilterPart => ({ tag: "feColorMatrix", attrs: { in: from, type: "matrix", values: m, result } });
  const add = (a: string, b: string, result: string): FilterPart => ({ tag: "feComposite", attrs: { in: a, in2: b, operator: "arithmetic", k1: "0", k2: "1", k3: "1", k4: "0", result } });
  const R = "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0";
  const G = "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0";
  const B = "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0";
  const GB = "0 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0";
  if (passes === 3) {
    parts.push(disp(scale * (1 + fringe), "dr"), keep("dr", R, "r"), disp(scale, "dg"), keep("dg", G, "g"), disp(scale * (1 - fringe), "db"), keep("db", B, "b"), add("r", "g", "rg"), add("rg", "b", "bent"));
  } else if (passes === 2) {
    parts.push(disp(scale * (1 + 2 * fringe), "dr"), keep("dr", R, "r"), disp(scale, "dm"), keep("dm", GB, "gb"), add("r", "gb", "bent"));
  } else {
    parts.push(disp(scale, "bent"));
  }
  parts.push(
    // white, as opaque as the map's blue times the rim's brightness
    { tag: "feColorMatrix", attrs: { in: "map", type: "matrix", values: `0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 ${k} 0 0`, result: "spec" } },
    { tag: "feComposite", attrs: { in: "spec", in2: "bent", operator: "over" } },
  );
  return parts;
}

/** The same as text (to read it in a test or a bug report; the page builds it as elements, never from text). */
export function lensFilterMarkup(mapUrl: string, size: { w: number; h: number }, shape: Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel">, look: LensLook, at: FilterBox = {}): string {
  const one = (p: FilterPart): string => {
    const attrs = Object.entries(p.attrs)
      .map(([k, v]) => ` ${k}="${v}"`)
      .join("");
    return p.children ? `<${p.tag}${attrs}>${p.children.map(one).join("")}</${p.tag}>` : `<${p.tag}${attrs}/>`;
  };
  return lensFilterParts(mapUrl, size, shape, look, at).map(one).join("");
}

/** The default budget: surfaces that bend on one screen, and how many window areas of glass they may cover together
 * (off-screen glass costs nothing to paint, so the area is generous: it only stops a pathological page). Measured at 60
 * fps scrolling Home, Library, Review, Money and Clips Funded at 1440 and 390 (GPU Chromium), as the old blur. */
export const LIQUID_BUDGET = 24;
export const LIQUID_MAX_AREA = 12;
/** A surface bigger than this (px²) stays CSS glass: its filter would cost more than it shows. */
export const LIQUID_MAX_ONE = 1_400_000;

/** Which of these surfaces may bend: in document order, up to `budget` of them and `maxArea` windows of glass. */
export function pickLiquid<T>(items: readonly { el: T; w: number; h: number }[], view: { w: number; h: number }, budget = LIQUID_BUDGET, maxArea = LIQUID_MAX_AREA): T[] {
  const room = view.w * view.h * maxArea;
  let used = 0;
  const out: T[] = [];
  for (const { el, w, h } of items) {
    if (out.length >= budget) break;
    if (w < 24 || h < 24 || w * h > LIQUID_MAX_ONE) continue;
    if (used + w * h > room) continue;
    used += w * h;
    out.push(el);
  }
  return out;
}

/** At most this many new filters are drawn in one frame; the rest wait for the next (a page load never hitches). */
export const NEW_PER_FRAME = 2;

export interface WatchOptions {
  /** the glass surfaces to bend (top-level ones: the caller's selector leaves out glass inside glass) */
  selector: string;
  /** the class put on a surface that bends (its CSS swaps the plain blur for var(--lg-url)) */
  onClass?: string;
  /** the custom property that carries the filter's url() */
  urlProp?: string;
  /** these surfaces come first for the budget (the bars and floating layers, always on screen), the rest in order */
  first?: string;
  /** leave a surface out (glass inside glass, a hidden one) */
  skip?: (el: HTMLElement) => boolean;
  /** the rim, the depth, the magnifier, the fringe and the light for one surface (read from its CSS tokens) */
  shapeOf?: (el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number) => (Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel"> & LensLook) | null;
  budget?: number;
  maxArea?: number;
  makeMap?: (shape: LensShape) => string | null;
  /** waits for the map picture to be decoded before the filter is used (no frame with an empty map) */
  ready?: (url: string) => Promise<void>;
  /** displacement passes: 3 splits the colours at the rim (the fringe); 1 where no GPU draws the page (each pass is a
   * pass over every bending pixel, on the CPU there) */
  passes?: 1 | 2 | 3;
  /** the magnifier (CONTRACTS §63 G10): off where no GPU draws the page (the CPU's lens only bends at the rim) */
  zoom?: boolean;
}

const NS = "http://www.w3.org/2000/svg";
let lensIds = 0;

/** A surface's own tokens: --lg-band, --lg-depth, --lg-mag, --lg-fringe, --lg-spec (px, px, px, share, 0..1). */
export function tokenShape(_el: HTMLElement, cs: CSSStyleDeclaration, w: number, h: number, clear = false): (Pick<LensShape, "band" | "depth" | "mag" | "zoom" | "barrel"> & LensLook) | null {
  const num = (name: string, fallback: number) => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : fallback;
  };
  const small = Math.min(w, h);
  // At most half the short side: the whole pane curves like a thick lens, as in the owner's pictures (§63 G2).
  // (clear glass, a copy of the backdrop with its tint only under its words, reads its own --lg-*-clear: §63 G2)
  const pick = (name: string, fallback: number) => (clear ? num(`${name}-clear`, num(name, fallback)) : num(name, fallback));
  const band = Math.min(pick("--lg-band", 22), Math.floor(small / (clear ? 2 : 4)));
  if (band < 4) return null;
  return {
    band,
    depth: Math.min(pick("--lg-depth", 14), band * LENS_FOLD),
    mag: Math.min(pick("--lg-mag", 4), small / 8),
    // (the magnifier: 1 and 0 where a surface sets none)
    zoom: Math.max(1, Math.min(2, pick("--lg-zoom", 1))),
    barrel: Math.max(0, Math.min(1, pick("--lg-barrel", 0))),
    fringe: num("--lg-fringe", 0.14),
    spec: num("--lg-spec", 0.5),
  };
}

function decoded(url: string): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  const img = new Image();
  img.src = url;
  return typeof img.decode === "function" ? img.decode().catch(() => undefined) : Promise.resolve();
}

interface Shared {
  filter: SVGFilterElement;
  users: number;
  /** its map is decoded: surfaces may use it */
  ready: boolean;
}

/**
 * Watches `root` for glass surfaces (`selector`) and gives the first ones within the budget a filter of their own size
 * (`onClass` and `urlProp`). Surfaces of the same size and shape share one filter. Returns the way to stop, which
 * takes everything away again (the filters, the classes, the custom properties and the defs it put on the page).
 */
export function watchLiquidGlass(root: HTMLElement, options: WatchOptions): () => void {
  if (typeof ResizeObserver === "undefined" || typeof MutationObserver === "undefined" || typeof document === "undefined") return () => undefined;
  const {
    selector,
    onClass = "lg-on",
    urlProp = "--lg-url",
    first,
    skip = () => false,
    shapeOf = tokenShape,
    budget = LIQUID_BUDGET,
    maxArea = LIQUID_MAX_AREA,
    makeMap = lensMapUrl,
    ready = decoded,
    passes = 3,
    zoom = true,
  } = options;
  const defs = document.createElementNS(NS, "svg");
  defs.setAttribute("class", "lg-defs");
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("focusable", "false");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  document.body.append(defs);
  /** filters by their key (size, radius and look), shared by every surface of that key */
  const shared = new Map<string, Shared>();
  /** each bending surface's key */
  const keyOf = new Map<HTMLElement, string>();
  const sizes = new Map<HTMLElement, { w: number; h: number }>();
  /** the lens a surface still shows while its new one (a new size) is decoded: it never drops to plain blur between */
  const held = new Map<HTMLElement, string>();
  let stopped = false;

  const release = (key: string) => {
    const s = shared.get(key);
    if (!s) return;
    if (--s.users <= 0) {
      s.filter.remove();
      shared.delete(key);
    }
  };
  const unhold = (el: HTMLElement) => {
    const key = held.get(el);
    if (key === undefined) return;
    held.delete(el);
    release(key);
  };
  const drop = (el: HTMLElement) => {
    const key = keyOf.get(el);
    if (key !== undefined) release(key);
    keyOf.delete(el);
    unhold(el);
    // Only when there (a class write is a mutation, and the watcher listens for those).
    // (never off a surface the copy of the backdrop bends now, lib/mirrorGlass.ts: it shares the class)
    if (el.classList.contains(onClass) && !el.classList.contains("lg-mirrored")) el.classList.remove(onClass);
    if (el.style.getPropertyValue(urlProp)) el.style.removeProperty(urlProp);
  };
  /** new filters drawn in this frame (NEW_PER_FRAME) */
  let fresh = 0;
  const build = (el: HTMLElement, w: number, h: number) => {
    const cs = getComputedStyle(el);
    const found = shapeOf(el, cs, w, h);
    const shape = found && !zoom ? { ...found, zoom: 1, barrel: 0 } : found;
    if (!shape) return drop(el);
    const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
    const key = `${w}x${h}|${radius}|${shape.band}|${shape.depth}|${shape.mag}|${shape.zoom ?? 1}|${shape.barrel ?? 0}|${shape.fringe}|${shape.spec}`;
    if (keyOf.get(el) === key) {
      // Unchanged, but a re-render may have rewritten its class (React writes the whole attribute): put the lens back.
      // (on() writes only what is missing, so this never feeds the watcher's own mutation observer.)
      const same = shared.get(key);
      const showing = same?.ready ? same : shared.get(held.get(el) ?? "");
      if (showing?.ready) on(el, showing.filter.id);
      return;
    }
    let s = shared.get(key);
    if (!s) {
      // Over this frame's share: next frame (it keeps its CSS glass, or its old lens, until then).
      if (fresh >= NEW_PER_FRAME) {
        schedule();
        return;
      }
      fresh++;
      const url = makeMap({ w, h, radius, ...shape });
      if (!url) return drop(el);
      const filter = document.createElementNS(NS, "filter") as SVGFilterElement;
      filter.id = `lg-${++lensIds}`;
      filter.setAttribute("color-interpolation-filters", "sRGB");
      filter.setAttribute("filterUnits", "userSpaceOnUse");
      filter.setAttribute("primitiveUnits", "userSpaceOnUse");
      for (const [k, v] of [["x", "0"], ["y", "0"], ["width", String(w)], ["height", String(h)]] as const) filter.setAttribute(k, v);
      filter.replaceChildren(...lensFilterParts(url, { w, h }, shape, shape, { passes }).map(toElement));
      defs.append(filter);
      const made: Shared = { filter, users: 0, ready: false };
      s = made;
      shared.set(key, made);
      // Used only once its map is decoded: an empty map would shift the whole backdrop for a frame.
      void ready(url).then(() => {
        if (stopped || shared.get(key) !== made) return;
        made.ready = true;
        for (const [e, k] of keyOf)
          if (k === key) {
            on(e, made.filter.id);
            unhold(e);
          }
      });
    }
    const old = keyOf.get(el);
    s.users++;
    keyOf.set(el, key);
    if (s.ready) {
      on(el, s.filter.id);
      if (old !== undefined) release(old);
      unhold(el);
    } else if (old !== undefined && !held.has(el) && shared.get(old)?.ready) {
      // Its old lens stays on until the new one is ready (a bar that grows never flashes back to plain blur).
      held.set(el, old);
    } else {
      if (old !== undefined) release(old);
      if (!held.has(el) && el.style.getPropertyValue(urlProp)) {
        // (no lens to keep: plain CSS glass until the new one is ready)
        el.style.removeProperty(urlProp);
        el.classList.remove(onClass);
      }
    }
  };
  const on = (el: HTMLElement, id: string) => {
    if (el.style.getPropertyValue(urlProp) !== `url(#${id})`) el.style.setProperty(urlProp, `url(#${id})`);
    if (!el.classList.contains(onClass)) el.classList.add(onClass);
  };

  let frame = 0;
  const sizer = new ResizeObserver((entries) => {
    for (const e of entries) {
      const el = e.target as HTMLElement;
      const box = e.borderBoxSize?.[0];
      const w = Math.round(box ? box.inlineSize : el.getBoundingClientRect().width);
      const h = Math.round(box ? box.blockSize : el.getBoundingClientRect().height);
      // A hidden surface (the other app's pane at rest, display: none) keeps its last size and its lens: it costs
      // nothing to paint, and it is ready the moment the slide between the apps starts (no pop from blur to lens).
      // A surface hidden on its own (a card a narrower row leaves out) lets its lens go: it is no longer on screen.
      if (w === 0 && h === 0 && sizes.has(el) && getComputedStyle(el).display !== "none") continue;
      sizes.set(el, { w, h });
    }
    schedule();
  });
  const settle = () => {
    frame = 0;
    fresh = 0;
    const all = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => !skip(el));
    const surfaces = first ? [...all.filter((el) => el.matches(first)), ...all.filter((el) => !el.matches(first))] : all;
    for (const el of surfaces) if (!sizes.has(el)) sizer.observe(el);
    for (const el of Array.from(sizes.keys()))
      if (!surfaces.includes(el) || !el.isConnected) {
        sizer.unobserve(el);
        sizes.delete(el);
        drop(el);
      }
    const view = { w: window.innerWidth, h: window.innerHeight };
    const items = surfaces.filter((el) => sizes.has(el)).map((el) => ({ el, ...sizes.get(el)! }));
    const chosen = new Set(pickLiquid(items, view, budget, maxArea));
    for (const { el, w, h } of items) {
      if (chosen.has(el)) build(el, w, h);
      else drop(el);
    }
  };
  function schedule() {
    if (!frame) frame = requestAnimationFrame(settle);
  }
  const changes = new MutationObserver(schedule);
  changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", schedule);
  schedule();

  return () => {
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    changes.disconnect();
    sizer.disconnect();
    removeEventListener("resize", schedule);
    for (const el of Array.from(keyOf.keys())) drop(el);
    defs.remove();
  };
}

function toElement(p: FilterPart): SVGElement {
  const el = document.createElementNS(NS, p.tag);
  for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, v);
  for (const c of p.children ?? []) el.append(toElement(c));
  return el;
}
