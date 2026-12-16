// The iso slab (CONTRACTS §100.2): three isometric layers (video, moments, clips) for an empty state and a job
// starting. Faces are bone at 0.10 / 0.05 / 0.03 (glass greys on the stage), never an edge. Empty: still. Loading: the
// layers fade in 120 ms apart, the top one turns vermilion and its light sweeps while loading (a live loop, M8).
// Done: the sweep stops and the done tick draws (M6). The caller sets aria-busy on the region while loading.
// Calm motion: a still, lit top layer; no sweep.
import type { CSSProperties } from "react";
import { DoneTick } from "../DoneTick.tsx";

export type SlabState = "empty" | "loading" | "done";

const LABEL: Record<SlabState, string> = {
  empty: "Video, moments, clips",
  loading: "Getting your clips ready",
  done: "Your clips are ready",
};

/** One layer: a 96 × 56 rhombus at 30°, 10 thick, its top at y. */
function Layer({ y, k }: { y: number; k: number }) {
  const top = `M48 ${y} L96 ${y + 28} L48 ${y + 56} L0 ${y + 28} Z`;
  const left = `M0 ${y + 28} L48 ${y + 56} L48 ${y + 66} L0 ${y + 38} Z`;
  const right = `M96 ${y + 28} L48 ${y + 56} L48 ${y + 66} L96 ${y + 38} Z`;
  return (
    <g className={`iso-slab__layer iso-slab__layer--${k}`} style={{ "--i": k } as CSSProperties}>
      <path className="iso-slab__side" d={left} />
      <path className="iso-slab__front" d={right} />
      <path className="iso-slab__top" d={top} />
    </g>
  );
}

export function IsoSlab({ state = "empty", className }: { state?: SlabState; className?: string }) {
  return (
    <span className={`iso-slab is-${state}${className ? ` ${className}` : ""}`} role="img" aria-label={LABEL[state]}>
      <svg viewBox="0 0 96 152" aria-hidden="true">
        <Layer y={86} k={2} />
        <Layer y={43} k={1} />
        <Layer y={0} k={0} />
        <path className="iso-slab__sweep" d="M48 0 L96 28 L48 56 L0 28 Z" />
      </svg>
      {state === "done" ? <DoneTick className="iso-slab__tick" size={28} /> : null}
    </span>
  );
}
