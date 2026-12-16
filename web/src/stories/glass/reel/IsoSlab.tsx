// The iso slab (CONTRACTS §101 S10): three isometric layers (30°) for an empty or a starting production: the script,
// the scenes, the video. Empty, it stands still in the glass's own greys (its faces, never an edge). Loading, the
// layers arrive 120 ms apart, the top one fills with Clips Funded's accent and a light sweeps across it, only while it
// is loading (calm motion: a still lit layer). Done, the sweep stops and a tick draws on the top.
import { useId } from "react";
import { cx } from "../cx.ts";

export type IsoSlabState = "empty" | "loading" | "done";

export interface IsoSlabProps {
  state?: IsoSlabState;
  /** what the picture shows, read out */
  label?: string;
  className?: string;
}

/** One layer's three faces at height y (a 96 × 56 rhombus, 10 thick). */
function faces(y: number) {
  return {
    top: `12,${y + 28} 60,${y} 108,${y + 28} 60,${y + 56}`,
    side: `60,${y + 56} 108,${y + 28} 108,${y + 38} 60,${y + 66}`,
    front: `12,${y + 28} 60,${y + 56} 60,${y + 66} 12,${y + 38}`,
  };
}

const LAYERS = [40, 20, 0] as const; // bottom to top: each 10 thick with a 10 px gap

export function IsoSlab({ state = "empty", label, className }: IsoSlabProps) {
  const clip = `st-reel-slab-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const said = label ?? (state === "loading" ? "Making your video" : state === "done" ? "Your video is made" : "Script, scenes, video");
  const top = faces(0);
  return (
    <svg className={cx("st-reel-slab", state !== "empty" && `st-reel-slab--${state}`, className)} viewBox="0 0 120 108" role="img" aria-label={said} aria-busy={state === "loading" || undefined} focusable="false">
      <defs>
        <clipPath id={clip}>
          <polygon points={top.top} />
        </clipPath>
      </defs>
      {LAYERS.map((y, i) => {
        const f = faces(y);
        return (
          <g key={y} className={cx("st-reel-slab__layer", y === 0 && "st-reel-slab__layer--top")} style={{ ["--i" as string]: String(i) }}>
            <polygon className="st-reel-slab__front" points={f.front} />
            <polygon className="st-reel-slab__side" points={f.side} />
            <polygon className="st-reel-slab__top" points={f.top} />
          </g>
        );
      })}
      <g clipPath={`url(#${clip})`}>
        <rect className="st-reel-slab__sweep" x="0" y="0" width="28" height="56" />
      </g>
      {state === "done" ? <path className="st-reel-slab__tick" d="M50 28l7 7 14-14" /> : null}
    </svg>
  );
}
