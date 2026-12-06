// A car character drawn live by the engine (docs/CONTRACTS.md §45.42): the car editor, the "Pick one" options and
// every cast picker. The same drawing as the videos (engine/car.ts through previewCar), looping its move.
import { useEffect, useRef } from "react";
import { previewCar, type CarMove } from "../engine/engine.ts";
import type { ArtStyle, CarLook, Expression, MovementStyle } from "../engine/types.ts";
import { useAppActive } from "../pane.tsx";
import { storiesReduceMotion } from "../prefs.ts";
import { useArt } from "./art.tsx";
import { drawPrims } from "./draw.ts";

export interface CarPreviewProps {
  car: CarLook;
  movementStyle: MovementStyle;
  expression?: Expression;
  move?: CarMove;
  /** CSS pixels (square) */
  size: number;
  /** animate (default true; reduced motion shows one still frame) */
  playing?: boolean;
  label: string;
  /** the drawing style (§45.45); left out, the nearest ArtProvider's (Bright with none) */
  art?: ArtStyle;
  /** §45.48: scale the vehicle to its own length and draw all of it (a long realistic one is not cut off) */
  fit?: boolean;
  /** §45.48: the nose ("front") or the tail ("back") head on, on plain ground; left out, the side */
  view?: "side" | "front" | "back";
}

export function CarPreview({ car, movementStyle, expression = "neutral", move = "idle", size, playing = true, label, art, fit, view }: CarPreviewProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const shared = useArt();
  const style = art ?? shared;
  // Clips Funded kept hidden behind Clip Factory: no painting at all (the last frame stays), again once it is back.
  const active = useAppActive();
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !active) return;
    const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    // Set only when it changes: setting a canvas's size clears it, and the picture would blink on coming back.
    if (canvas.width !== Math.round(size * dpr)) canvas.width = Math.round(size * dpr);
    if (canvas.height !== Math.round(size * dpr)) canvas.height = Math.round(size * dpr);
    const still = !playing || storiesReduceMotion();
    let raf = 0;
    let last = -1;
    const start = performance.now();
    const frame = (now: number) => {
      // 30 frames a second, like the videos; a still frame part-way through the move shows what it does
      const t = still ? 0.9 : Math.floor(((now - start) / 1000) * 30) / 30;
      if (t !== last) {
        last = t;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawPrims(ctx, previewCar(car, movementStyle, expression, move, t, canvas.width, style, fit || view ? { ...(fit ? { fit } : {}), ...(view ? { view } : {}) } : undefined), 1);
      }
      if (!still) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [car, movementStyle, expression, move, size, playing, active, style, fit, view]);
  return <canvas ref={ref} className="st-character-preview st-car-preview" style={{ width: size, height: size }} role="img" aria-label={label} />;
}

/** One loop of a vehicle's moves, in seconds (the engine's CAR_LOOP). */
const LOOP_SECONDS = 2.4;

/**
 * The rows of the square drawing a vehicle really uses over one whole loop of `move` (car, shadow and bounce), as
 * parts of the square (0..1), with `margin` more on each side; null where it cannot be measured (no canvas). Drawn
 * once off-screen, small, at the preview's 30 frames a second (§68: the finished job page shows only this band under
 * the photo).
 */
export function drawnBand(car: CarLook, movementStyle: MovementStyle, move: CarMove, art: ArtStyle, fit: boolean | undefined, margin = 0.04): { top: number; height: number } | null {
  if (typeof document === "undefined") return null;
  const S = 120;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  let lo = S;
  let hi = -1;
  try {
    for (let f = 0; f < LOOP_SECONDS * 30; f += 1) {
      ctx.clearRect(0, 0, S, S);
      drawPrims(ctx, previewCar(car, movementStyle, "neutral", move, f / 30, S, art, fit ? { fit } : undefined), 1);
      const d = ctx.getImageData(0, 0, S, S).data;
      for (let y = 0; y < lo; y += 1) if (rowUsed(d, y, S)) { lo = y; break; }
      for (let y = S - 1; y > hi; y -= 1) if (rowUsed(d, y, S)) { hi = y; break; }
    }
  } catch {
    return null;
  }
  if (hi < lo) return null;
  const top = Math.max(0, lo / S - margin);
  const bottom = Math.min(1, (hi + 1) / S + margin);
  return { top, height: bottom - top };
}

function rowUsed(d: Uint8ClampedArray, y: number, S: number): boolean {
  for (let x = 0; x < S; x += 1) if (d[(y * S + x) * 4 + 3]! > 8) return true;
  return false;
}
