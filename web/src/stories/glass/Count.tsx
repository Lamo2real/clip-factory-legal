// A number that counts up (§79, Clips Funded's part): from 0 the first time it is on screen, then from the old value
// to each new one, slow in and slow out (stories/motion.ts useStCount). Its box holds the width of the value it is
// heading for meanwhile, so nothing beside it moves. Calm motion: the value at once.
import { roundLike, useStCount } from "../motion.ts";

export function Count({ value, ms, format = (n: number) => n.toLocaleString("en-GB"), className }: { value: number; ms?: number; format?: (n: number) => string; className?: string }) {
  const [shown, ref] = useStCount<HTMLSpanElement>(value, ms);
  return (
    <span className={className ? `st-tally ${className}` : "st-tally"} ref={ref}>
      {format(roundLike(shown, value))}
    </span>
  );
}
