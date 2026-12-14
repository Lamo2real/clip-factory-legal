// A list whose items close the gap when one goes (deleted, moved, filtered away): the ones that stay slide from where
// they were to where they are now, by transform alone (§79 C2; stories/motion.ts useStFlip). Mark each item with
// data-st-flip="<its id>". Calm motion: they just move.
import { useRef, type ReactNode } from "react";
import { useStFlip } from "../motion.ts";

export function FlipList({ ids, className, label, children }: { ids: readonly string[]; className?: string; label?: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  useStFlip(ref, ids.join("|"));
  return (
    <ul ref={ref} className={className} aria-label={label}>
      {children}
    </ul>
  );
}
