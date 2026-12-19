// The design system doc and the CSS can't drift apart (audit F055): every token the doc's tables name exists in
// web/src/styles with the same value, every :root token in tokens.css is in the doc, and corner radii come from the
// --r-* scale.
import { readdirSync, readFileSync } from "node:fs";
import { legacy } from "./lightSplit.ts";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const STYLES = join(import.meta.dirname, "..", "src", "styles");
const DOC = readFileSync(join(import.meta.dirname, "..", "..", "docs", "UX_DESIGN_SYSTEM.md"), "utf8");
const css = (name: string) => legacy(name, readFileSync(join(STYLES, name), "utf8"));
const all = readdirSync(STYLES)
  .filter((f) => f.endsWith(".css"))
  .map((f) => [f, css(f)] as const);

/** Custom properties declared on :root in tokens.css (and :root blocks elsewhere, such as --green-text). */
function rootTokens(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, text] of all)
    for (const block of text.matchAll(/(?:^|\n):root\s*\{([^}]*)\}/g))
      for (const m of block[1]!.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) out.set(m[1]!, m[2]!.trim());
  return out;
}

// Clips Funded's own tokens (--st-*, CONTRACTS §101): the doc's Clips Funded table is held to
// web/src/stories/styles the same way, each --st- name against the top-level .stories-app block that declares it.
const ST_STYLES = join(import.meta.dirname, "..", "src", "stories", "styles");
const stAll = readdirSync(ST_STYLES)
  .filter((f) => f.endsWith(".css"))
  .map((f) => readFileSync(join(ST_STYLES, f), "utf8"));
function stTokens(): Map<string, string> {
  const out = new Map<string, string>();
  for (const text of stAll)
    for (const block of text.matchAll(/(?:^|\n)\.stories-app\s*\{([^}]*)\}/g))
      for (const m of block[1]!.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--st-[a-z0-9-]+):\s*([^;]+);/g)) if (!out.has(m[1]!)) out.set(m[1]!, m[2]!.trim());
  return out;
}

/** Rows `| \`--token\` | \`value\` | ...` of the doc's token tables. */
function docRows(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of DOC.matchAll(/^\| `(--[a-z0-9-]+)` \| `([^`]+)` \|/gm)) out.set(m[1]!, m[2]!);
  return out;
}

const norm = (v: string) => v.toLowerCase().replace(/\s+/g, " ");

describe("docs/UX_DESIGN_SYSTEM.md matches tokens.css", () => {
  const tokens = rootTokens();
  const st = stTokens();
  const rows = docRows();

  it("finds the doc's token tables", () => {
    expect(rows.size).toBeGreaterThanOrEqual(12);
  });

  it("every token in a doc table exists with the same value", () => {
    const wrong: string[] = [];
    for (const [name, value] of rows) {
      const real = name.startsWith("--st-") ? st.get(name) : tokens.get(name);
      if (real === undefined) wrong.push(`${name}: in the doc but not in ${name.startsWith("--st-") ? "web/src/stories/styles" : "web/src/styles"}`);
      else if (norm(real) !== norm(value)) wrong.push(`${name}: doc ${value}, css ${real}`);
    }
    expect(wrong).toEqual([]);
  });

  it("every colour and radius token in tokens.css is in a doc table", () => {
    const tokensCss = css("tokens.css");
    const missing = [...tokensCss.matchAll(/(--(?:green|bone|vermilion|ink|on|r)(?:-[a-z0-9]+)*):/g)]
      .map((m) => m[1]!)
      .filter((n) => !n.endsWith("-rgb") && !rows.has(n));
    expect(missing).toEqual([]);
  });

  it("every --token the doc's prose names exists in the CSS", () => {
    const defined = new Set<string>();
    for (const [, text] of all) for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(m[1]!);
    // Clips Funded's own tokens (§101) are defined in its own styles.
    for (const text of stAll) for (const m of text.matchAll(/(--st-[a-z0-9-]+)\s*:/g)) defined.add(m[1]!);
    // `.glass--lead` style modifiers are class names, not tokens.
    const named = [...DOC.matchAll(/(?<![\w-])`(--[a-z][a-z0-9-]*)`/g)].map((m) => m[1]!);
    expect([...new Set(named)].filter((n) => !defined.has(n))).toEqual([]);
  });
});

describe("corner radii use the radius scale (--r1 ... --r11, --r-ws, and the older --r-* names)", () => {
  it("no border-radius is a hard-coded length of 8px or more", () => {
    const loose: string[] = [];
    // A radius token: a dimension code R1 to R11 (dimensions.css), the shell switch's --r-ws / --r-ws-in, or an older
    // name (tokens.css, now an alias of a code).
    const TOKEN = /^var\(--r(?:\d+|-ws(?:-in)?|-(?:xs|sm|md|lg|xl|pill))\)$/;
    for (const [file, text] of all) {
      if (file === "tokens.css" || file === "dimensions.css") continue;
      for (const m of text.matchAll(/border(?:-[a-z-]+)?-radius:\s*([^;]+);/g))
        // A nested corner (`calc(var(--r5) - var(--s2))`, `calc(var(--r-lg) - 6px)`: the inner radius of a padded box)
        // follows the scale too, as long as it starts from a radius token and takes away lengths or tokens only.
        for (const part of m[1]!
          .replace(/calc\(var\(--r(?:\d+|-ws(?:-in)?|-[a-z]+)\)(?:\s*-\s*(?:var\(--[a-z0-9-]+\)|\d+(?:\.\d+)?px))+\)/g, "var(--r8)")
          .split(/\s+/)) {
          if (TOKEN.test(part) || /^(0|50%|inherit)$/.test(part)) continue;
          // Hairline bars and tiny thumbs (2-6px) may stay literal: they are below the smallest token on purpose.
          const px = /^(\d+(?:\.\d+)?)px$/.exec(part);
          if (px && Number(px[1]) < 8) continue;
          loose.push(`${file}: ${m[0]}`);
        }
    }
    expect(loose).toEqual([]);
  });

  it("every radius code a stylesheet writes is defined in dimensions.css", () => {
    const dims = css("dimensions.css");
    const used = new Set<string>();
    for (const [, text] of all) for (const m of text.matchAll(/var\((--r(?:\d+|-ws(?:-in)?))\)/g)) used.add(m[1]!);
    expect([...used].filter((name) => !new RegExp(`${name}:`).test(dims))).toEqual([]);
  });
});
