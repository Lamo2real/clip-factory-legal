// Your take (owner request, 2026-11-27): every clip gets one short comment that is the channel's own. The owner's
// few words on how they talk ("How you talk") are one short line; these are its rules, the same as the API's.

/** The most letters "How you talk" can hold. */
export const TAKE_STYLE_MAX = 120;

/** "How you talk" as it is stored: line breaks and runs of spaces become one space, none at the ends. */
export function tidyTakeStyle(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// ---------- Your take, edited in Review (§94): the API's rules (§55 T1), so a slip is said at once ----------

/** The most letters a take can hold. */
export const TAKE_MAX = 90;
export const TAKE_WORDS = [4, 16] as const;
export const TAKE_RULE = "Write 4 to 16 words, up to 90 letters, with no # or @.";
export const TAKE_CAPS = "Write it without all capital letters.";

/** A take as it is stored: emoji, unseen characters and line breaks gone, single spaces. */
export function tidyTake(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{FE00}-\u{FE0F}\u{20E3}\u{E0020}-\u{E007F}\p{Cf}\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Why this take can't be used (one short sentence), or null. */
export function takeProblem(text: string): string | null {
  const take = tidyTake(text);
  const words = take ? take.split(" ").length : 0;
  if (words < TAKE_WORDS[0] || words > TAKE_WORDS[1] || take.length > TAKE_MAX || /[#@]/.test(take)) return TAKE_RULE;
  const letters = take.match(/\p{L}/gu) ?? [];
  if (letters.length >= 4 && letters.every((c) => c === c.toUpperCase() && c !== c.toLowerCase())) return TAKE_CAPS;
  return null;
}

/** Whether the owner can put their own words in place of this clip's take: it is drawn where we know, and no voice says it. */
export function takeEditable(c: { take?: string; takeShown?: unknown; takeSpoken?: boolean; status?: string }): boolean {
  return !!c.take && !!c.takeShown && !c.takeSpoken && (c.status === undefined || c.status === "review");
}
