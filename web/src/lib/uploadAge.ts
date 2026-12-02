/**
 * The upload date's colour on a Library card (§64, owner request 2026-12-02): the newest upload is a bright orange
 * and each day older fades it a step toward off-white, reaching off-white at FADE_DAYS and staying there. It goes by
 * the upload's age, not the card's place in the list, so it is right whatever sort is picked. Text colour only: never
 * a fill or a box on the glass. Every step keeps at least 4.5:1 on the grey smoke glass, even over a white backdrop.
 */
export const FADE_DAYS = 21;
/** The newest upload: the most saturated orange that still reads at 4.5:1 on the lightest smoke. */
export const AGE_NEW: readonly [number, number, number] = [255, 192, 96];
/** Three weeks old and older: the card's own off-white. */
export const AGE_OLD: readonly [number, number, number] = [242, 238, 232];

/** 0 for an upload today, 1 at FADE_DAYS whole days old or older (a step per day). Unknown or future dates count as new. */
export function uploadAgeStep(isoTime: string, now = Date.now()): number {
  const t = Date.parse(isoTime);
  if (!Number.isFinite(t)) return 1;
  const days = Math.floor(Math.max(0, now - t) / 86_400_000);
  return Math.min(days, FADE_DAYS) / FADE_DAYS;
}

/** The upload date's text colour, an rgb() string from orange (newest) to off-white (FADE_DAYS and older). */
export function uploadAgeColor(isoTime: string, now = Date.now()): string {
  const s = uploadAgeStep(isoTime, now);
  const [r, g, b] = AGE_NEW.map((c, i) => Math.round(c + (AGE_OLD[i]! - c) * s));
  return `rgb(${r}, ${g}, ${b})`;
}
