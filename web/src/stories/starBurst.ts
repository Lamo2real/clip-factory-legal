// Clips Funded's one star burst: every success (a Connect that worked, a saved setting, a finished check, a video
// made) draws the same stars in the same warm palette. It follows Clips Funded's own calm-motion switch, and draws
// nothing while Clip Factory is on screen (a page kept behind it never celebrates over Clip Factory).
import { storiesBehind, storiesReduceMotion } from "./prefs.ts";

/** The warm palette (glass-tokens.css): the orange accent, amber, coral, cream, mint and sky. */
const STAR_COLOURS = ["#FF8A3D", "#FFB766", "#FF7F6A", "#FFF3E4", "#6FD9A4", "#7CC6E6"];
/** One step of the motion: a 60 Hz frame (the burst was tuned at that rate). */
const STEP_MS = 1000 / 60;
/** px per step added to the fall each step, and the sideways speed kept each step */
const FALL = 0.15;
const DRAG = 0.985;
const LIFE_MS = 1300;

/** A burst of `amount` stars from a point (the middle of the page's top third without one). */
export function starBurst(origin?: { x: number; y: number }, amount = 46, className = "confetti st-burst"): void {
  if (storiesBehind() || storiesReduceMotion() || typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  ctx.scale(dpr, dpr);
  const ox = origin?.x ?? W / 2;
  const oy = origin?.y ?? H / 3;
  const count = Math.max(1, Math.round(amount));
  const stars = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.3;
    const speed = 3 + Math.random() * 6;
    return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 2, r: 4 + Math.random() * 5, spin: Math.random() * Math.PI, color: STAR_COLOURS[i % STAR_COLOURS.length]! };
  });
  const start = performance.now();
  const tick = (now: number) => {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    // From the time alone (the closed form of the 60 Hz steps), so the burst is the same on a 120 Hz screen and never
    // slows down when a frame is dropped.
    const n = Math.max(0, t / STEP_MS);
    ctx.globalAlpha = Math.max(0, 1 - t / LIFE_MS);
    for (const s of stars) {
      const x = ox + (s.vx * DRAG * (1 - DRAG ** n)) / (1 - DRAG);
      const y = oy + s.vy * n + (FALL * n * (n + 1)) / 2;
      const rot = s.spin + 0.08 * n;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rad = k % 2 === 0 ? s.r : s.r * 0.45;
        const a = rot + (k * Math.PI) / 5;
        ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
    }
    if (t < LIFE_MS) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}
