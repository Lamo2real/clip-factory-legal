// Line draw-in for small SVGs (the dimensional-drawing-motion rules; MOTION-SPEC "line draw-in recipe"). Strokes
// draw themselves in with ease-in-out (pathLength = 1, stroke-dashoffset 1 to 0), then fills and text fade in, so a
// fill never flashes over the drawing. The look lives in styles/draw.css; this file only marks the shapes and
// switches the state. Decoration only: nothing waits for it, and under calm motion it does nothing at all.
//
// Interruptible: the CSS uses transitions, so switching play off or replaying starts from wherever each line is now.
// No requestAnimationFrame loop: the browser runs the motion, React only flips an attribute.
import { createElement, useCallback, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject, type SVGProps } from "react";
import { pageReturning } from "./pageSeen.ts";
import "../styles/draw.css";

/** The shapes a drawing is made of. */
const SHAPES = "path, line, polyline, polygon, circle, ellipse, rect, text";

/** Movement and strokes: slow in, slow out. The same curve as --ease-move in draw.css. */
export const EASE_MOVE = [0.65, 0, 0.35, 1] as const;
/** Fades: the same curve as --ease-fade in draw.css. */
export const EASE_FADE = [0.16, 1, 0.3, 1] as const;
/** The draw.css timing tokens in ms (a unit test keeps them in step with the stylesheet). */
export const DRAW_TOKENS = {
  "--dur-scrim": 160,
  "--dur-fade": 200,
  "--dur-lift": 360,
  "--dur-draw": 600,
  "--dur-draw-long": 900,
  "--stagger": 50,
  "--stagger-draw": 80,
  "--stagger-max": 200,
  "--page-lift": 180,
  "--page-stagger": 30,
  "--page-stagger-max": 80,
} as const;

/** Clamps to 0..1. */
export const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : Number.isNaN(v) ? 0 : v);

/** Where `t` is inside the window [start, start + dur], 0..1 (the motion template's `seg`). */
export function seg(t: number, start: number, dur: number): number {
  if (!(dur > 0)) return t >= start ? 1 : 0;
  return clamp01((t - start) / dur);
}

/** Solves a CSS cubic-bezier(x1, y1, x2, y2) for its progress at p (0..1). */
export function bezier([x1, y1, x2, y2]: readonly [number, number, number, number], p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const at = (u: number, a: number, b: number) => 3 * u * (1 - u) * (1 - u) * a + 3 * u * u * (1 - u) * b + u * u * u;
  let lo = 0;
  let hi = 1;
  let u = p;
  for (let i = 0; i < 32; i++) {
    u = (lo + hi) / 2;
    if (at(u, x1, x2) < p) lo = u;
    else hi = u;
  }
  return at(u, y1, y2);
}

/** Ease-in-out on the --ease-move curve (the template's `eio`). Never leaves 0..1. */
export const easeMove = (p: number): number => bezier(EASE_MOVE, clamp01(p));
/** Ease-out on the --ease-fade curve (the template's `eo`). */
export const easeFade = (p: number): number => bezier(EASE_FADE, clamp01(p));

/**
 * How far a line is drawn at time `t` (any unit, the same as `start` and `dur`): 0 before `start`, 1 after
 * `start + dur`, ease-in-out between. A pure function of time, for anything frame-driven (a canvas, a film frame).
 */
export function drawProgress(t: number, start: number, dur: number): number {
  return easeMove(seg(t, start, dur));
}

/** True under calm motion: the app's own switch (html.reduce-motion, set by each app for its own pages) or the OS. */
export function calmNow(): boolean {
  try {
    if (typeof document !== "undefined" && document.documentElement.classList.contains("reduce-motion")) return true;
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Whether a shape is drawn with a solid stroke (dashed ones keep their own dash, so they only fade). */
function isSolidStroke(el: Element): boolean {
  if (el.tagName.toLowerCase() === "text") return false;
  const own = (name: string): string | null => {
    for (let at: Element | null = el; at; at = at.parentElement) {
      const v = (at as HTMLElement | SVGElement).style?.getPropertyValue(name) || at.getAttribute(name);
      if (v) return v.trim();
      if (at.tagName.toLowerCase() === "svg") break;
    }
    return null;
  };
  let stroke = own("stroke");
  let dash = own("stroke-dasharray");
  if (!stroke || !dash) {
    try {
      const cs = getComputedStyle(el);
      stroke ||= cs.getPropertyValue("stroke").trim() || null;
      dash ||= cs.getPropertyValue("stroke-dasharray").trim() || null;
    } catch {
      // No computed style: the attributes decide.
    }
  }
  const none = (v: string | null) => !v || v === "none" || v === "transparent";
  return !none(stroke) && none(dash);
}

/**
 * Marks a drawing's shapes: each solid stroke gets pathLength="1", data-draw-kind="line" and its order --i; dots,
 * dashed lines and text get data-draw-kind="fade". Returns how many lines it found. Marking twice is harmless.
 */
export function markDrawing(root: Element): number {
  let i = 0;
  for (const el of Array.from(root.querySelectorAll(SHAPES))) {
    if (el.hasAttribute("data-draw-kind")) {
      if (el.getAttribute("data-draw-kind") === "line") i++;
      continue;
    }
    if (isSolidStroke(el)) {
      el.setAttribute("pathLength", "1");
      el.setAttribute("data-draw-kind", "line");
      (el as SVGElement).style.setProperty("--i", String(i++));
    } else {
      el.setAttribute("data-draw-kind", "fade");
    }
  }
  return i;
}

export interface DrawInOptions {
  /** Wait before the first line starts, in ms. */
  delay?: number;
  /** One line's draw, in ms (default --dur-draw, 600). */
  duration?: number;
  /** Draws when true; going false fades the drawing out quickly. Default true. Flipping it is interruptible. */
  play?: boolean;
  /** Overrides the calm-motion check (Clips Funded can hand in its own, like GlideCalm). */
  calm?: () => boolean;
}

export interface DrawInHandle {
  /** Draws again from nothing: the lines are hidden at once (no motion out), then draw in. */
  replay(): void;
}

/** Reads one computed value so the browser takes in the "hold" state before "on" (one small style pass, no layout). */
function settle(root: Element): void {
  const first = root.querySelector("[data-draw-kind]");
  if (first) void getComputedStyle(first).opacity;
}

/**
 * Once every transition in a drawing that is "on" has ended, switches it to "done" (draw.css drops the dash there, so
 * closed shapes join). Listens on the root for transitionend; returns the cleanup.
 */
export function watchDrawDone(root: Element): () => void {
  const onEnd = () => {
    if (root.getAttribute("data-draw") !== "on") return;
    const running = typeof root.getAnimations === "function" ? root.getAnimations({ subtree: true }) : null;
    if (!running) return;
    if (running.some((a) => a.playState === "running" || a.pending)) return;
    root.setAttribute("data-draw", "done");
  };
  root.addEventListener("transitionend", onEnd);
  root.addEventListener("transitioncancel", onEnd);
  return () => {
    root.removeEventListener("transitionend", onEnd);
    root.removeEventListener("transitioncancel", onEnd);
  };
}

/**
 * Draws the SVG at `ref` in. Marks its shapes before the first paint (so nothing shows drawn and then vanishes),
 * then switches data-draw to "on". Under calm motion it does nothing: the drawing shows as written.
 */
export function useDrawIn(ref: RefObject<Element | null>, opts: DrawInOptions = {}): DrawInHandle {
  const { delay, duration, play = true, calm = calmNow } = opts;
  const armed = useRef(false);
  // A drawing that would draw in as its page shows, on a page this visit has shown before: drawn at once (§107).
  const still = useRef<boolean | null>(null);
  still.current ??= play && pageReturning();

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!armed.current) {
      if (calm() || still.current) return;
      const lines = markDrawing(root);
      root.classList.add("draw-in");
      const s = (root as SVGElement).style;
      if (delay != null) s.setProperty("--draw-delay", `${delay}ms`);
      if (duration != null) s.setProperty("--draw-dur", `${duration}ms`);
      s.setProperty("--draw-last", `${Math.max(0, lines - 1) * DRAW_TOKENS["--stagger-draw"]}ms`);
      root.setAttribute("data-draw", "hold");
      armed.current = true;
      if (!play) return;
      settle(root);
    }
    root.setAttribute("data-draw", play ? "on" : "off");
  }, [ref, play, delay, duration, calm]);

  // When the last line has landed, drop the dash (closed shapes join where they start).
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || calm()) return;
    return watchDrawDone(root);
  }, [ref, calm]);

  const replay = useCallback(() => {
    const root = ref.current;
    if (!root || !armed.current || calm()) return;
    root.setAttribute("data-draw", "hold");
    settle(root);
    root.setAttribute("data-draw", "on");
  }, [ref, calm]);

  return { replay };
}

type DrawInProps = Omit<SVGProps<SVGSVGElement>, "ref"> &
  DrawInOptions & {
    /** The element to render. Only "svg" and "g" draw (any SVG container works). */
    as?: "svg" | "g";
    children?: ReactNode;
  };

/** An SVG (or group) whose lines draw themselves in. `<DrawIn viewBox="0 0 24 24" delay={120}>…</DrawIn>`. */
export function DrawIn({ as = "svg", delay, duration, play, calm, children, ...rest }: DrawInProps) {
  const ref = useRef<SVGSVGElement | null>(null);
  useDrawIn(ref, { delay, duration, play, calm });
  return createElement(as, { ...rest, ref }, children);
}

/** The --i index for a child of .lift-stagger (or a hand-ordered .draw-in shape). */
export const staggerStyle = (i: number, style?: CSSProperties): CSSProperties => ({ ...style, ["--i" as string]: i });
