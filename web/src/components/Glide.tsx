import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../lib/prefs.ts";

/**
 * The sliding highlight behind the chosen option of a switch bar, tab row or the menu (docs/CONTRACTS.md §20.13).
 *
 * It sits as the first child of the bar (its parent element, which must be position: relative) and moves to whichever
 * child matches `active`: it slides there and stretches a little along the way, then settles without overshooting. It
 * is decoration only (aria-hidden), and the chosen item keeps its own aria state. Until the first measure the
 * container has no `has-glide` class, so the item paints its own static highlight; nothing is lost if this never runs.
 *
 * The slide is transform only (FLIP): the glide takes its new place and size at once, and one Web Animation on
 * `transform` carries it there from the old box (translate + scale, with the stretch folded in). Nothing animates its
 * width, height or position, so the browser runs the slide on the compositor (WebKit too), and a busy main thread,
 * such as a new page being drawn under the glass, cannot make it stutter. One exception: between options of clearly
 * different widths (a bar inside a page, never the menu) the same animation also carries width and height, so the
 * pill is never squashed (`unevenBoxes`).
 *
 * A glide can move on a curve of its own: its CSS sets --glide-ease (the workspace switch's lens, .glide--ws, sets the
 * app's slow-in slow-out, tokens.css --ease-in-out, as the two apps' panes slide on it), and its `ms` prop its length.
 * Then the slide's Web Animation runs on that curve itself (its effect's easing), and its keyframes move evenly
 * between the two boxes. Every other glide keeps the plain ease-out below, sampled into its keyframes.
 */

/** How long a slide takes, and its curve: a plain ease-out that never passes the target (no spring, no creep back). */
export const GLIDE_MS = 360;
export const GLIDE_EASE = [0.22, 1, 0.36, 1] as const;
/** The id of the slide's Web Animation, so tests can find it. */
export const GLIDE_ANIMATION_ID = "glide-slide";
/** Keyframes per slide: the curve is sampled this often and run linearly in between, which follows it within a pixel. */
const STEPS = 24;
/** How far ahead a new slide is started until its real start, two frames on (a window drawing no frames, hidden, still
 * lands it in the end). */
const HOLD_MS = 10_000;

export type Box = { x: number; y: number; width: number; height: number };

/**
 * Whether a slide should be skipped for calm motion. Clip Factory never sets it, so its glides always follow its own
 * setting (prefersReducedMotion). Clips Funded gives its own (docs/CONTRACTS.md §45.34: its own device preferences),
 * so Clip Factory's calm-motion choice never changes Clips Funded's slides once Clips Funded has its own.
 */
export const GlideCalm = createContext<() => boolean>(prefersReducedMotion);

/** Solves a CSS cubic-bezier(x1, y1, x2, y2) for its progress at time t (0..1). */
export function cubicBezier([x1, y1, x2, y2]: readonly number[], t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const bx = (u: number) => 3 * u * (1 - u) * (1 - u) * x1! + 3 * u * u * (1 - u) * x2! + u * u * u;
  const by = (u: number) => 3 * u * (1 - u) * (1 - u) * y1! + 3 * u * u * (1 - u) * y2! + u * u * u;
  let lo = 0;
  let hi = 1;
  let u = t;
  for (let i = 0; i < 40; i++) {
    u = (lo + hi) / 2;
    if (bx(u) < t) lo = u;
    else hi = u;
  }
  return by(u);
}

/**
 * True when two boxes differ in size by more than a tenth: a pill scaled between them would squash its round ends
 * and its shadow (the Library's All / Not posted yet / Posted bar, 50 to 134 px). Those bars animate their size
 * instead (`slideFrames(..., sized)`); the menu, the phone tab bar and the background tiles, all one size, keep the
 * transform-only slide.
 */
export function unevenBoxes(a: Box, b: Box): boolean {
  const off = (p: number, q: number) => Math.abs(p - q) / Math.max(1, p, q);
  return off(a.width, b.width) > 0.1 || off(a.height, b.height) > 0.1;
}

/**
 * The slide's keyframes from `from` to `to`, as transforms of an element that already has `to`'s size and stands at
 * `to` (transform-origin 0 0), so the last keyframe is exactly its resting transform. Along the way it stretches along
 * its path and narrows across it (at most +9% / -7%, centred on where it is), and the stretch eases back to nothing
 * before it lands. With `sized`, the size (stretch included) goes into width and height and the transform only
 * moves it, so a pill's round ends stay round between options of different widths. With `curve` null the frames are
 * evenly spaced (the animation's own easing then gives the slide its curve).
 */
export function slideFrames(from: Box, to: Box, axis: "x" | "y", sized = false, curve: readonly number[] | null = GLIDE_EASE, ms = GLIDE_MS): Keyframe[] {
  // Keep the rate of stretch steady even on the short 140 ms navigation slide (§115.4).
  const stretch = Math.hypot(to.x - from.x, to.y - from.y) > 4 ? Math.min(1, ms / GLIDE_MS) : 0;
  const f = (n: number) => Number(n.toFixed(3));
  const frames: Keyframe[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    // No curve: the animation's own easing carries it (a glide with --glide-ease), so its keyframes move evenly.
    const p = curve ? cubicBezier(curve, t) : t;
    const bump = stretch * Math.sin(Math.PI * Math.pow(t, 0.6)) ** 2;
    const along = 1 + 0.09 * bump;
    const across = 1 - 0.07 * bump;
    const w = (from.width + (to.width - from.width) * p) * (axis === "x" ? along : across);
    const h = (from.height + (to.height - from.height) * p) * (axis === "x" ? across : along);
    const cx = from.x + from.width / 2 + (to.x + to.width / 2 - (from.x + from.width / 2)) * p;
    const cy = from.y + from.height / 2 + (to.y + to.height / 2 - (from.y + from.height / 2)) * p;
    const move = `translate(${f(cx - w / 2)}px, ${f(cy - h / 2)}px)`;
    if (sized) {
      frames.push({ offset: t, transform: move, width: `${f(w)}px`, height: `${f(h)}px` });
      continue;
    }
    const sx = to.width ? w / to.width : 1;
    const sy = to.height ? h / to.height : 1;
    frames.push({ offset: t, transform: `${move} scale(${f(sx)}, ${f(sy)})` });
  }
  return frames;
}

/** Where the glide is painted right now (mid-slide included), in its container's coordinates. */
function paintedBox(glide: HTMLElement): Box | null {
  const cs = getComputedStyle(glide);
  const m = cs.transform;
  if (!m || m === "none" || typeof DOMMatrixReadOnly === "undefined") return null;
  try {
    const mx = new DOMMatrixReadOnly(m);
    return { x: mx.e, y: mx.f, width: parseFloat(cs.width) * mx.a, height: parseFloat(cs.height) * mx.d };
  } catch {
    return null;
  }
}

/** The element's layout rectangle relative to `box`'s padding edge, ignoring CSS transforms on it or its parents. */
function layoutBox(el: HTMLElement, box: HTMLElement): Box {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== box) {
    x += node.offsetLeft;
    y += node.offsetTop;
    const parent = node.offsetParent as HTMLElement | null;
    if (!parent || parent === box || !box.contains(parent)) {
      if (parent !== box) {
        // The box is not in the offset chain (not positioned): fall back to the painted offset of what we reached.
        const b = box.getBoundingClientRect();
        const p = (parent ?? document.body).getBoundingClientRect();
        x += p.left - b.left - box.clientLeft + box.scrollLeft;
        y += p.top - b.top - box.clientTop + box.scrollTop;
      }
      break;
    }
    x += parent.clientLeft;
    y += parent.clientTop;
    node = parent;
  }
  // Offsets are already in the box's scrolled coordinates, so a scrolling tab row carries the glide with it.
  return { x, y, width: el.offsetWidth, height: el.offsetHeight };
}

export function Glide({
  active,
  className = "",
  as: Tag = "span",
  ms = GLIDE_MS,
}: {
  /** CSS selector for the chosen item inside the container, e.g. ".is-on". */
  active: string;
  className?: string;
  /** "li" inside a list, so the list stays valid HTML. */
  as?: "span" | "li";
  /** How long a slide takes (the workspace switch's lens: as long as the two apps' panes slide). */
  ms?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const calm = useContext(GlideCalm);

  useLayoutEffect(() => {
    // The parent, not a ref from it: a parent's ref is attached after its children's layout effects run.
    const glide = ref.current;
    const box = glide?.parentElement;
    if (!glide || !box) return;
    let last: Box | null = null;
    let lastOn: HTMLElement | null = null;
    let ready = false;
    let frame = 0;
    let slide: Animation | null = null;

    const place = () => {
      const on = box.querySelector<HTMLElement>(active);
      if (!on || on.offsetParent === null) {
        slide?.cancel();
        slide = null;
        glide.style.opacity = "0";
        lastOn = null;
        if (box.classList.contains("has-glide")) box.classList.remove("has-glide");
        last = null;
        return;
      }
      // The item's layout box inside the container, not its painted one: a tapped item is still shrunk by its press
      // effect (scale) when this runs, and measuring that made the glide aim small, then jump to the full size a
      // moment later. Layout offsets ignore transforms, so the target is right from the first frame.
      const r = layoutBox(on, box);
      if (last && last.x === r.x && last.y === r.y && last.width === r.width && last.height === r.height) return;
      // Slide when the choice changed. A resize or a layout shift moves it instantly, except while a slide is still
      // under way: then it re-aims smoothly from where it is painted, so nothing ever skips mid-travel.
      const travelling = slide !== null && slide.playState === "running";
      const moved = last !== null && ready && (on !== lastOn || travelling);
      const from = travelling && last ? (paintedBox(glide) ?? last) : last;
      last = r;
      lastOn = on;
      slide?.cancel();
      slide = null;
      if (!moved) glide.classList.add("is-still");
      // The new place and size, at once. Only the transform below animates.
      glide.style.setProperty("--glide-x", `${r.x}px`);
      glide.style.setProperty("--glide-y", `${r.y}px`);
      glide.style.width = `${r.width}px`;
      glide.style.height = `${r.height}px`;
      glide.style.opacity = "1";
      if (!box.classList.contains("has-glide")) box.classList.add("has-glide");
      if (moved && from && !calm() && typeof glide.animate === "function") {
        const axis = Math.abs(r.x - from.x) >= Math.abs(r.y - from.y) ? "x" : "y";
        glide.dataset.axis = axis;
        // A curve of its own (--glide-ease, read now: the layout above has just brought its styles up to date).
        const own = getComputedStyle(glide).getPropertyValue("--glide-ease").trim();
        const run = glide.animate(slideFrames(from, r, axis, unevenBoxes(from, r), own ? null : GLIDE_EASE, ms), {
          duration: ms,
          easing: own || "linear",
          // Both ways: before its start it holds its first keyframe (below), and in WebKit a frame drawn in the last
          // 3 ms of a slide that fills backwards only showed the glide back at its first keyframe, where it came from
          // (one frame in about ten slides: the menu's lens flashed 208 px back up, 30 Nov). Filling forwards it holds
          // its last keyframe, its resting place, until it is let go as it finishes (below).
          fill: "both",
          id: GLIDE_ANIMATION_ID,
        });
        slide = run;
        // Start it on the frame after the first one the page draws after the tap, from the moment that frame runs.
        // The first frame after a tap draws whatever the tap changed (a new page under the menu: in WebKit 60 to
        // 120 ms on a busy Mac), and a slide already running through it came out of it most of the way along its
        // curve: one jump on screen (the phone's tab bar went 197 to 67 px in its first frame, 30 Nov). So it is
        // started from a time far ahead and holds its first keyframe meanwhile (it fills both ways; a start time of its
        // own also keeps the browser from holding it "pending" until the compositor reports back, which on a busy
        // machine took several frames, and after which Chromium reported one frame at the new item before the slide
        // began: a jump ahead and a creep back). Then, two frames on, it is started from that moment. Not from the
        // tap, and not from a frame's own timestamp: after a long task both are already far behind, and the slide
        // would be used up before it was drawn. The whole app's slide (stories/pane.tsx) starts the switch's lens with
        // its panes on the same frame: a start it was given there is kept. A slide re-aimed mid-way goes on at once.
        if (!travelling && document.timeline?.currentTime != null) {
          run.startTime = performance.now() + HOLD_MS;
          // Still held: nobody started it yet (the whole app's slide may have, with its panes). A start time read back
          // as null is held too: Linux's WebKit (WPE, on CI) hands none back while it keeps a slide pending.
          const start = () => {
            if (slide !== run || run.playState === "finished" || run.playState === "idle") return;
            const t = run.currentTime;
            if (t === null || Number(t) < -1) run.startTime = performance.now();
          };
          // (on frames, never on a timer: on a busy machine the frame after a tap can come 900 ms later, and a slide
          // started by the clock meanwhile was over before it was ever drawn)
          requestAnimationFrame(() => requestAnimationFrame(start));
        }
        run.onfinish = () => {
          if (slide === run) slide = null;
          // (it stands where its last keyframe left it: let go, it never holds the glide there after a later move)
          run.cancel();
        };
      }
      if (!moved) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          glide.classList.remove("is-still");
          ready = true;
        });
      }
    };

    place();
    // Older browsers and test DOMs have no ResizeObserver: then window resizes and class changes still move it.
    const ro: Pick<ResizeObserver, "observe" | "disconnect"> =
      typeof ResizeObserver === "undefined" ? { observe: () => undefined, disconnect: () => undefined } : new ResizeObserver(place);
    ro.observe(box);
    for (const child of Array.from(box.children)) if (child !== glide) ro.observe(child);
    // A window that changes width (turned, resized) ends a slide under way: re-aimed from its old box, the glide would
    // reach past a narrower window and the page would scroll sideways until it landed. A change of height alone (a
    // phone's address bar folding) keeps the slide.
    let width = window.innerWidth;
    const resized = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        slide?.cancel();
        slide = null;
      }
      place();
    };
    // Ignore our own writes (the bar's has-glide class, the glide's classes and style), or this would feed itself.
    const mo = new MutationObserver((records) => {
      if (records.every((m) => m.type === "attributes" && (m.target === box || m.target === glide))) {
        // React wrote the bar's class again (its className changed, as the workspace switch stacks and unstacks while
        // a web font comes in), which takes has-glide with it: while the glide is shown, the chosen item must not
        // paint its own highlight under it too (a second lens, 3.7:1 for white words over a white desktop on CI).
        if (lastOn && !box.classList.contains("has-glide")) box.classList.add("has-glide");
        return;
      }
      for (const child of Array.from(box.children)) if (child !== glide) ro.observe(child);
      place();
    });
    mo.observe(box, { subtree: true, attributes: true, attributeFilter: ["class", "aria-checked", "aria-selected", "aria-current"], childList: true });
    window.addEventListener("resize", resized);
    return () => {
      ro.disconnect();
      mo.disconnect();
      cancelAnimationFrame(frame);
      slide?.cancel();
      window.removeEventListener("resize", resized);
      box.classList.remove("has-glide");
    };
  }, [active, calm, ms]);

  return <Tag ref={ref as never} className={`glide is-still ${className}`.trim()} aria-hidden="true" />;
}
