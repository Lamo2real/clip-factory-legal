// The fill grid (CONTRACTS §100.2): a real count only, cell by cell (clips toward a goal, money toward a goal).
// One cell per unit up to 120; above that, each cell is 1/120 of the goal. Rows of 12 (6 on a phone), 10/12 px cells,
// a 4 px gap, radius 2, faint fills and never outlines. The newest cell (the one this event added) is vermilion.
// It fills in reading order, 10 ms a cell, at most 600 ms, starting 200 ms after its counter, the first time it is
// seen this session. aria-hidden: the stat beside it carries the number. Calm motion: filled at once.
import type { CSSProperties } from "react";
import { useFirstSight } from "../../lib/seenStat.ts";

export const MAX_CELLS = 120;
const CELL_STEP_MS = 10;
const FILL_CAP_MS = 600;

/** How many cells, how many filled, and which one is new (-1 for none). */
export function fillCells(value: number, goal: number, added = 0): { cells: number; on: number; newest: number } {
  const g = Math.max(1, Math.round(goal));
  const cells = Math.min(g, MAX_CELLS);
  const per = g / cells;
  const on = Math.max(0, Math.min(cells, Math.floor(value / per)));
  const before = Math.max(0, Math.min(cells, Math.floor((value - added) / per)));
  return { cells, on, newest: added > 0 && on > before ? on - 1 : -1 };
}

export function FillGrid({ value, goal, added = 0, seenKey, className }: { value: number; goal: number; added?: number; seenKey?: string; className?: string }) {
  const { ref, sight } = useFirstSight<HTMLDivElement>(seenKey);
  const { cells, on, newest } = fillCells(value, goal, added);
  const step = on > 0 ? Math.min(CELL_STEP_MS, FILL_CAP_MS / on) : 0;
  return (
    <div ref={ref} className={`fill-grid${className ? ` ${className}` : ""}`} data-sight={sight} aria-hidden="true">
      {Array.from({ length: cells }, (_, i) => (
        <i key={i} className={`fill-grid__cell${i < on ? " is-on" : ""}${i === newest ? " is-new" : ""}`} style={i < on ? ({ "--d": `${Math.round(i * step)}ms` } as CSSProperties) : undefined} />
      ))}
    </div>
  );
}
