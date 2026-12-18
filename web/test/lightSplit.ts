// The light look (CONTRACTS §114) lives in styles/light.css (and one marked block at the end of glide.css, for the
// workspace switch). The older style tests guard the dark glass system: Clips Funded's tokens (tokens-stories.css is a
// verbatim copy of tokens.css's :root block), the owner's picture, colours and window looks, and the AA maths of
// lib/background.ts. They read the sheets through `legacy`, which leaves the light look out; test/lightLook.test.ts
// holds the light look to its own rules (contrast, hairlines, radii, the tab bar's numbers, no cursor, no lens).

/** The marker the light block in glide.css starts after. */
export const LIGHT_MARK = "/*@light-look*/";
/** Sheets that belong to the light look alone. */
export const LIGHT_SHEETS = new Set([
  "light.css",
  "tokens-stories.css",
  "vm-home-jobs.css",
  "library-light.css",
  "money-light.css",
]);

/** A sheet's text as the dark system's tests read it: the light look's own sheets are empty, the marked block is cut. */
export function legacy(name: string, text: string): string {
  if (LIGHT_SHEETS.has(name)) return "";
  const i = text.indexOf(LIGHT_MARK);
  return i < 0 ? text : text.slice(0, i);
}
