import { useRef, type ReactNode, type Ref } from "react";
import { useDrawIn } from "../lib/drawIn.tsx";

/**
 * The Ask Clip Factory mark: a chat bubble with a clip's play button inside and the brand's vermilion dot
 * on its corner (the same vermilion as the logo's record light). The dot breathes twice as the mark appears, then rests; it
 * keeps breathing only while Ask thinks or writes (`thinking`: nothing loops unless it is live, §79 G7).
 * Line weight and size match <Icon>, so it drops in where an icon goes.
 *
 * `draw`: the mark draws itself in (MOTION-SPEC: strokes before fills): the bubble's line first, then the play
 * button's line with its fill fading in after it, then the dot. Under calm motion it shows at once. Decoration only.
 */
export function AskMark({ size = 22, draw = false, delay, thinking = false }: { size?: number; draw?: boolean; delay?: number; thinking?: boolean }) {
  const svg = (ref?: Ref<SVGSVGElement>) => (
    <svg
      ref={ref}
      className={`icon ask-mark${thinking ? " ask-mark--thinking" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 17.6H6.2a2.6 2.6 0 0 1-2.6-2.6V7.4a2.6 2.6 0 0 1 2.6-2.6h8.3M20.4 10.6V15a2.6 2.6 0 0 1-2.6 2.6h-5.6L8 20.9v-3.3" />
      <path d="M10 8.6v5.2l4.3-2.6L10 8.6Z" fill="currentColor" strokeWidth={1.4} />
      <circle className="ask-mark__dot" cx="19" cy="5.2" r="2.6" fill="var(--vermilion)" stroke="none" />
    </svg>
  );
  return draw ? <DrawnAskMark delay={delay}>{svg}</DrawnAskMark> : svg();
}

function DrawnAskMark({ delay, children }: { delay?: number; children: (ref: Ref<SVGSVGElement>) => ReactNode }) {
  const ref = useRef<SVGSVGElement>(null);
  useDrawIn(ref, { delay });
  return children(ref);
}
