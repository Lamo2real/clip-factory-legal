/**
 * The upload date's colour on a Library card (§64, owner request 2026-12-02): the newest upload is a deep orange
 * and each day older fades it a step toward the page's helper grey, reaching grey at FADE_DAYS and staying there. It goes by
 * the upload's age, not the card's place in the list, so it is right whatever sort is picked. Text colour only: never
 * a fill or a box on the glass. Light look (§115): every step keeps at least 4.5:1 on a white card.
 */
export const FADE_DAYS = 21;
/** The newest upload: the most saturated orange that still reads at 4.5:1 on a white card. */
export const AGE_NEW: readonly [number, number, number] = [176, 84, 0];
/** Three weeks old and older: the helper grey (#5d5f6b). */
export const AGE_OLD: readonly [number, number, number] = [93, 95, 107];

/** 0 for an upload today, 1 at FADE_DAYS whole days old or older (a step per day). Unknown or future dates count as new. */
export function uploadAgeStep(isoTime: string, now = Date.now()): number {
  const t = Date.parse(isoTime);
  if (!Number.isFinite(t)) return 1;
  const days = Math.floor(Math.max(0, now - t) / 86_400_000);
  return Math.min(days, FADE_DAYS) / FADE_DAYS;
}

/** The upload date's text colour, an rgb() string from orange (newest) to helper grey (FADE_DAYS and older). */
export function uploadAgeColor(isoTime: string, now = Date.now()): string {
  const s = uploadAgeStep(isoTime, now);
  const [r, g, b] = AGE_NEW.map((c, i) => Math.round(c + (AGE_OLD[i]! - c) * s));
  return `rgb(${r}, ${g}, ${b})`;
}
