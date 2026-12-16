// The fill grid (components/reel/FillGrid.tsx, CONTRACTS §100.2 P8 and §100.7, Money's nearest goal): one cell per
// unit up to 120, otherwise each cell is 1/120 of the goal; the newest cell, the one this event added, is the accent.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FillGrid, fillCells, MAX_CELLS } from "../src/components/reel/index.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("FillGrid", () => {
  it("draws one cell per dollar up to 120 ($48 of a $60 goal: 60 cells, 48 filled)", () => {
    expect(fillCells(48, 60)).toEqual({ cells: 60, on: 48, newest: -1 });
    expect(fillCells(120, 120).cells).toBe(120);
  });

  it("above 120, each cell is 1/120 of the goal (812 of 1,000: 97 of 120)", () => {
    expect(MAX_CELLS).toBe(120);
    const f = fillCells(812, 1000);
    expect(f.cells).toBe(120);
    expect(f.on).toBe(Math.floor(812 / (1000 / 120)));
  });

  it("never fills past the goal or below nothing", () => {
    expect(fillCells(90, 60).on).toBe(60);
    expect(fillCells(-5, 60).on).toBe(0);
  });

  it("the newest cell is the accent, and only when this event added one", () => {
    expect(fillCells(48, 60, 1).newest).toBe(47);
    expect(fillCells(48, 60, 0).newest).toBe(-1);
    act(() => root.render(<FillGrid value={48} goal={60} added={1} />));
    const cells = [...host.querySelectorAll(".fill-grid__cell")];
    expect(cells).toHaveLength(60);
    expect(host.querySelectorAll(".fill-grid__cell.is-on")).toHaveLength(48);
    expect(host.querySelectorAll(".fill-grid__cell.is-new")).toHaveLength(1);
    expect(cells[47]!.classList.contains("is-new")).toBe(true);
    // The stat beside it carries the number: the grid itself is hidden from a screen reader.
    expect(host.querySelector(".fill-grid")!.getAttribute("aria-hidden")).toBe("true");
  });
});
