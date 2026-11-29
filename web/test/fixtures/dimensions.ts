// Reads web/src/styles/dimensions.css for the style tests: what a token (--s4, --r3, --t1 ...) is in pixels in Clip
// Factory (:root) or in Clips Funded (.stories-app over :root), so a test that pins a length can accept the token
// that holds it and still check the number. Only plain px values and var() chains resolve; a clamp() or a calc()
// comes back as its text.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DIMENSIONS_CSS = readFileSync(join(import.meta.dirname, "..", "..", "src", "styles", "dimensions.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first top-level block whose selector list is exactly `selector`. */
function block(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const at = DIMENSIONS_CSS.search(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (at < 0) return out;
  const body = DIMENSIONS_CSS.slice(DIMENSIONS_CSS.indexOf("{", at) + 1, DIMENSIONS_CSS.indexOf("}", at));
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out.set(m[1]!, m[2]!.trim());
  return out;
}

const ROOT = block(":root");
const STORIES = block(".stories-app");

/** A token's value in an app: its px number, or the raw text when it is not a plain length. */
export function dim(token: string, app: "cf" | "cs" = "cf"): number | string {
  const own = app === "cs" ? (STORIES.get(token) ?? ROOT.get(token)) : ROOT.get(token);
  if (own === undefined) throw new Error(`${token} is not in dimensions.css`);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(own);
  if (ref) return dim(ref[1]!, app);
  const px = /^(-?\d+(?:\.\d+)?)px$/.exec(own);
  return px ? Number(px[1]) : own;
}

/** A CSS length as written (`12px` or `var(--s2)`) in px, through dimensions.css; NaN when it is neither. */
export function px(value: string, app: "cf" | "cs" = "cf"): number {
  const v = value.trim();
  const lit = /^(-?\d+(?:\.\d+)?)px$/.exec(v);
  if (lit) return Number(lit[1]);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v);
  if (ref) {
    const n = dim(ref[1]!, app);
    return typeof n === "number" ? n : NaN;
  }
  return NaN;
}

/** Each space-separated part of a value (`0 var(--s6)`) in px; `0` is 0. */
export const pxs = (value: string, app: "cf" | "cs" = "cf"): number[] => value.trim().split(/\s+/).map((part) => (part === "0" ? 0 : px(part, app)));
