// Library cards: the upload date is orange when new and fades a step a day to off-white over three weeks (§64), by
// age, not list place, and both ends stay readable (>= 4.5:1) on the grey smoke glass.
import { describe, expect, it } from "vitest";
import { AGE_NEW, AGE_OLD, FADE_DAYS, uploadAgeColor, uploadAgeStep } from "../src/lib/uploadAge.ts";

const now = Date.parse("2026-12-02T12:00:00Z");
const ago = (days: number, hours = 0) => new Date(now - days * 86_400_000 - hours * 3_600_000).toISOString();
const rgb = (s: string) => s.match(/\d+/g)!.map(Number);

const lum = ([r, g, b]: readonly number[]) => {
  const ch = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch(r!) + 0.7152 * ch(g!) + 0.0722 * ch(b!);
};
const contrast = (a: readonly number[], b: readonly number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

describe("uploadAgeColor", () => {
  it("is the brightest orange today and off-white at three weeks and after", () => {
    expect(rgb(uploadAgeColor(ago(0, 3), now))).toEqual([...AGE_NEW]);
    expect(rgb(uploadAgeColor(ago(FADE_DAYS), now))).toEqual([...AGE_OLD]);
    expect(rgb(uploadAgeColor(ago(90), now))).toEqual([...AGE_OLD]);
  });
  it("fades a step each day, never going back toward orange", () => {
    const steps = Array.from({ length: FADE_DAYS + 1 }, (_, d) => uploadAgeStep(ago(d, 1), now));
    for (let d = 1; d < steps.length; d++) expect(steps[d]!).toBeGreaterThan(steps[d - 1]!);
    expect(uploadAgeStep(ago(1, 1), now)).toBeCloseTo(1 / FADE_DAYS);
    // The blue channel climbs toward off-white with age.
    const blues = [0, 3, 7, 14, 21].map((d) => rgb(uploadAgeColor(ago(d), now))[2]!);
    expect([...blues].sort((a, b) => a - b)).toEqual(blues);
  });
  it("treats a future or unreadable date safely", () => {
    expect(uploadAgeStep(new Date(now + 3_600_000).toISOString(), now)).toBe(0);
    expect(uploadAgeColor("not a date", now)).toBe(`rgb(${AGE_OLD.join(", ")})`);
  });
  it("keeps every step readable on the grey smoke glass", () => {
    // The one smoke (ADR-124: grey 44 at 0.80) over a pure white backdrop: the lightest the glass ever gets.
    const smoke = [86, 86, 86];
    for (let d = 0; d <= FADE_DAYS; d++) expect(contrast(rgb(uploadAgeColor(ago(d), now)), smoke)).toBeGreaterThanOrEqual(4.5);
  });
});
