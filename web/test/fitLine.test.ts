import { describe, expect, it } from "vitest";
import { fitSize } from "../src/lib/fitLine.ts";

// The owner (2026-12-02): "make the 200.8K number be on one line instead of the K being under".
describe("fitSize", () => {
  it("leaves a number that fits alone", () => {
    expect(fitSize(72, 180, 220)).toBeNull();
    expect(fitSize(72, 220, 220)).toBeNull();
  });
  it("shrinks a number that is too wide until it fits", () => {
    const size = fitSize(72, 280, 220)!;
    expect(size).toBeLessThan(72);
    expect((280 * size) / 72).toBeLessThanOrEqual(220);
    expect((280 * size) / 72).toBeGreaterThan(215);
  });
  it("does nothing before the box has a size", () => {
    expect(fitSize(72, 280, 0)).toBeNull();
    expect(fitSize(0, 280, 220)).toBeNull();
  });
});
