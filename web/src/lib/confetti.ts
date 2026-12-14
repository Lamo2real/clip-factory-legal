import { prefersReducedMotion } from "./prefs.ts";
import { clipsHidden } from "../app/shell.ts";
import { pixelBurst } from "./pixel.ts";

/**
 * Vermilion, bone and leaf for the green glass, plus one raised green (#1B4A3B) that shows when the glass is light
 * (see-through over a light desktop), where the bone and cream pieces fade. Each backdrop keeps at least three
 * colours that show.
 */
export const CONFETTI_COLORS = ["#E8392B", "#EFE7DA", "#F07A6C", "#5FA585", "#FFF8EE", "#1B4A3B"] as const;
const COLORS = CONFETTI_COLORS;

/** How long one ribbon burst lasts. */
export const CONFETTI_LIFE_MS = 1700;

/** "ribbon": the paper strips (the default); "pixel": 4 px squares on the page grid (lib/pixel.ts, §79). */
export type ConfettiLook = "ribbon" | "pixel";

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  spin: number;
  w: number;
  h: number;
  color: string;
}

/**
 * A short vermilion-and-bone burst from a point (a Confirm button, a finished job). Pointer-transparent, removed when
 * done, skipped entirely when motion is reduced. `look: "pixel"` hands the same burst to pixelBurst (§79).
 */
export function burst(origin?: { x: number; y: number }, amount = 90, opts: { look?: ConfettiLook } = {}): void {
  // Never over Clips Funded (a Clip Factory page kept behind it finished something, §45.35 D17); always false while
  // Clips Funded is switched off.
  if (clipsHidden()) return;
  if (opts.look === "pixel") {
    pixelBurst(origin, amount);
    return;
  }
  if (prefersReducedMotion() || typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.className = "confetti";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  ctx.scale(dpr, dpr);

  const ox = origin?.x ?? W / 2;
  const oy = origin?.y ?? H / 3;
  const pieces: Piece[] = Array.from({ length: amount }, () => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const speed = 6 + Math.random() * 9;
    return {
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      w: 5 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
    };
  });

  const start = performance.now();
  const LIFE = CONFETTI_LIFE_MS;
  const frame = (now: number) => {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    const fade = Math.max(0, 1 - Math.max(0, t - LIFE * 0.6) / (LIFE * 0.4));
    // Where each piece is is worked out from the time alone (piecePlace), so a 120 Hz screen and a slow one show the
    // same burst at the same moment; a dropped frame never slows it down.
    const steps = t / STEP_MS;
    for (const p of pieces) {
      const at = piecePlace(p, steps);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(at.x, at.y);
      ctx.rotate(at.r);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(at.r * 2)));
      ctx.restore();
    }
    if (t < LIFE) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

/** The burst was tuned at 60 frames a second: one step of its motion is one such frame. */
export const STEP_MS = 1000 / 60;
const GRAVITY = 0.32; // px per step, added to the fall each step
const DRAG = 0.985; // the sideways speed kept each step

/**
 * Where a piece is after `steps` steps (any real number of 60 Hz frames since the burst): the closed form of adding the
 * gravity and the drag once per frame, so it depends on the time only, never on how many frames were drawn.
 */
export function piecePlace(p: Pick<Piece, "x" | "y" | "vx" | "vy" | "r" | "spin">, steps: number): { x: number; y: number; r: number } {
  const n = Math.max(0, steps);
  return {
    x: p.x + (p.vx * DRAG * (1 - DRAG ** n)) / (1 - DRAG),
    y: p.y + p.vy * n + (GRAVITY * n * (n + 1)) / 2,
    r: p.r + p.spin * n,
  };
}

/** The centre of an element, for bursting from a button. */
export function centerOf(el: Element | null): { x: number; y: number } | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
